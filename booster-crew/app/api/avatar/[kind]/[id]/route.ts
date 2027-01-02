import { NextResponse } from "next/server";

import { hasUsableAvatar, type AvatarKind } from "@/lib/avatar-proxy";
import { getDb, isDbConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 경량 아바타 프록시 — GET /api/avatar/{member|crew}/{id}?v=<updated_at>
 *
 *  · DB 의 avatar_url(base64 data URL 또는 https 주소)을 여기서만 읽어 실제 이미지로 내려준다.
 *  · 화면 조회(`select *`·`crews(*)` 임베드)는 이 주소만 쓰므로 요청마다 수십 KB 가 실리지 않는다.
 *  · URL 에 ?v=<updated_at> 이 붙어 값이 바뀌면 새 주소가 되고, 브라우저·CDN 은 오래 캐시한다.
 *  · 로그인 없이 보이는 공개 화면(광장·공유 캘린더·초대 링크)에서도 쓰이므로 인증은 요구하지 않는다.
 */

const TABLE_BY_KIND: Record<AvatarKind, string> = {
  member: "crew_members",
  crew: "crews",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,([\s\S]+)$/i;
const MIME_BY_SUB: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

type ImageEntry = {
  status: number;
  contentType: string | null;
  body: BodyInit | null;
  location: string | null;
  etag: string | null;
  expiresAt: number;
};

/** 디코딩한 이미지 바이트 서버 메모리 캐시 (최대 80개 · TTL 5분) */
const IMAGE_CACHE_TTL_MS = 5 * 60_000;
const MAX_IMAGE_ENTRIES = 80;
const imageCache = new Map<string, ImageEntry>();

function readImageCache(key: string): ImageEntry | null {
  const hit = imageCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    imageCache.delete(key);
    return null;
  }
  return hit;
}

function writeImageCache(key: string, entry: ImageEntry): void {
  imageCache.delete(key);
  imageCache.set(key, entry);
  if (imageCache.size > MAX_IMAGE_ENTRIES) {
    const excess = imageCache.size - MAX_IMAGE_ENTRIES;
    let removed = 0;
    for (const k of imageCache.keys()) {
      imageCache.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function emptyResponse(status: number, cacheControl: string): Response {
  return new NextResponse(null, { status, headers: { "Cache-Control": cacheControl } });
}

async function loadAvatar(kind: AvatarKind, id: string): Promise<ImageEntry> {
  const cacheKey = `${kind}:${id}`;
  const cached = readImageCache(cacheKey);
  if (cached) return cached;
  if (!isDbConfigured()) return { status: 404, contentType: null, body: null, location: null, etag: null, expiresAt: 0 };

  try {
    const db = getDb();
    const { data, error } = await db
      .from(TABLE_BY_KIND[kind])
      .select("id, avatar_url, updated_at")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) {
      return { status: 404, contentType: null, body: null, location: null, etag: null, expiresAt: 0 };
    }
    const raw = (data as { avatar_url?: unknown; updated_at?: string | null }).avatar_url;
    if (!hasUsableAvatar(raw)) {
      return { status: 404, contentType: null, body: null, location: null, etag: null, expiresAt: 0 };
    }
    const value = raw.trim();
    const version = (data as { updated_at?: string | null }).updated_at ?? "";
    const etag = `"${kind}-${id}-${version ? Date.parse(version) || version : "v"}"`;

    if (value.startsWith("http://") || value.startsWith("https://")) {
      const entry: ImageEntry = {
        status: 302,
        contentType: null,
        body: null,
        location: value,
        etag,
        expiresAt: Date.now() + IMAGE_CACHE_TTL_MS,
      };
      writeImageCache(cacheKey, entry);
      return entry;
    }

    const match = DATA_URL_RE.exec(value);
    if (!match) {
      return { status: 404, contentType: null, body: null, location: null, etag: null, expiresAt: 0 };
    }
    const contentType = MIME_BY_SUB[match[1].toLowerCase()] ?? "application/octet-stream";
    const bytes = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (!bytes.length) {
      return { status: 404, contentType: null, body: null, location: null, etag: null, expiresAt: 0 };
    }
    const entry: ImageEntry = {
      status: 200,
      contentType,
      body: new Uint8Array(bytes),
      location: null,
      etag,
      expiresAt: Date.now() + IMAGE_CACHE_TTL_MS,
    };
    writeImageCache(cacheKey, entry);
    return entry;
  } catch {
    return { status: 404, contentType: null, body: null, location: null, etag: null, expiresAt: 0 };
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ kind: string; id: string }> },
) {
  const { kind: rawKind, id } = await params;
  if (rawKind !== "member" && rawKind !== "crew") return emptyResponse(404, "no-store");
  if (!UUID_RE.test(id)) return emptyResponse(404, "no-store");
  const kind: AvatarKind = rawKind;

  const entry = await loadAvatar(kind, id);
  if (entry.status === 404) {
    // 아바타가 없거나 곧 생길 수 있으니 길게 캐시하지 않는다
    return emptyResponse(404, "public, max-age=60");
  }
  const ifNoneMatch = request.headers.get("if-none-match");
  if (entry.etag && ifNoneMatch && ifNoneMatch.split(",").map((v) => v.trim()).includes(entry.etag)) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: entry.etag, "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" },
    });
  }

  if (entry.status === 302 && entry.location) {
    return new NextResponse(null, {
      status: 302,
      headers: {
        Location: entry.location,
        ...(entry.etag ? { ETag: entry.etag } : {}),
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      },
    });
  }

  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800",
    "X-Content-Type-Options": "nosniff",
  };
  if (entry.contentType) headers["Content-Type"] = entry.contentType;
  if (entry.etag) headers.ETag = entry.etag;
  return new NextResponse(entry.body, { status: 200, headers });
}
