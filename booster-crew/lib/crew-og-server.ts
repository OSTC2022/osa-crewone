/**
 * 크루원(CrewOne) — 크루별 OG 이미지 서버 전용 도우미
 *  · 엠블럼(avatar_url)을 Satori(next/og)가 확실히 그릴 수 있는 PNG 데이터 URL 로 변환한다.
 *      - crews.avatar_url 은 "data:image/jpeg;base64,..." (≤600KB, png/jpeg/webp) 또는 https 이미지 주소
 *      - Satori 는 WebP 를 그리지 못한다(투명하게 비어 나옴) → sharp 로 480×480 PNG 통일
 *      - 원격 https 이미지는 짧은 타임아웃으로 받아오고, 실패하면 null → 모노그램 폴백
 *  · 한글 폰트(Pretendard OTF 2종)를 public/fonts/crew-og/ 에서 읽는다(서버 파일 → 없으면 같은 배포 주소에서 fetch).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { isAvatarProxyPath, type AvatarKind } from "@/lib/avatar-proxy";
import { loadRawAvatarUrl } from "@/lib/avatar-proxy-server";
import { isPublicImageUrl } from "@/lib/crew-og";

export type CrewOgFont = {
  name: string;
  data: Buffer;
  style: "normal";
  weight: 700 | 800;
};

export const CREW_OG_EMBLEM_PX = 480;
const MAX_EMBLEM_BYTES = 6 * 1024 * 1024;
const REMOTE_TIMEOUT_MS = 3500;
const FONT_FILES = [
  { file: "Pretendard-ExtraBold.otf", weight: 800 as const },
  { file: "Pretendard-Bold.otf", weight: 700 as const },
];

function originOf(raw: string | null | undefined): string {
  const value = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(value) ? value : "";
}

async function readPublicFile(relativePath: string, origin?: string | null): Promise<Buffer> {
  const local = path.join(process.cwd(), "public", ...relativePath.split("/"));
  try {
    return await readFile(local);
  } catch (error) {
    // 서버리스 번들에 public 파일이 빠졌을 때를 대비 — 같은 배포 주소(CDN)에서 한 번 더 시도한다
    const base = originOf(origin);
    if (!base) throw error;
    const res = await fetch(`${base}/${relativePath}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) throw new Error(`[crew-og] public fetch ${relativePath} ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

/* ─────────────────────────── 한글 폰트 ─────────────────────────── */

let fontsPromise: Promise<CrewOgFont[]> | null = null;

/** 크루 OG 카드용 Pretendard 800 · 700 — 한 번 읽으면 프로세스가 사는 동안 재사용 */
export function loadCrewOgFonts(origin?: string | null): Promise<CrewOgFont[]> {
  if (!fontsPromise) {
    fontsPromise = (async () => {
      const fonts = await Promise.all(
        FONT_FILES.map(async ({ file, weight }) => ({
          name: "Pretendard",
          data: await readPublicFile(`fonts/crew-og/${file}`, origin),
          style: "normal" as const,
          weight,
        })),
      );
      return fonts;
    })().catch((error) => {
      fontsPromise = null;
      throw error;
    });
  }
  return fontsPromise;
}

/* ─────────────────────────── 엠블럼 → PNG 데이터 URL ─────────────────────────── */

const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif|avif);base64,/i;

async function readEmblemBytes(avatarUrl: string): Promise<Buffer | null> {
  if (DATA_IMAGE_RE.test(avatarUrl)) {
    const comma = avatarUrl.indexOf(",");
    const base64 = avatarUrl.slice(comma + 1).replace(/\s+/g, "");
    if (!base64 || !/^[A-Za-z0-9+/=]+$/.test(base64)) return null;
    try {
      const bytes = Buffer.from(base64, "base64");
      return bytes.length > 0 ? bytes : null;
    } catch {
      return null;
    }
  }
  if (!isPublicImageUrl(avatarUrl)) return null;
  try {
    const res = await fetch(avatarUrl, {
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
      redirect: "follow",
      headers: { Accept: "image/png,image/jpeg,image/webp,image/*;q=0.8" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_EMBLEM_BYTES) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0 || buffer.length > MAX_EMBLEM_BYTES) return null;
    return buffer;
  } catch {
    return null;
  }
}

/**
 * 크루 엠블럼(avatar_url)을 Satori 가 그릴 수 있는 480×480 PNG 데이터 URL 로 변환.
 *  · 비어 있거나 읽지 못하면 null — 호출부는 크루 이니셜 모노그램으로 그린다.
 */
export async function loadCrewEmblemDataUrl(avatarUrl: string | null | undefined): Promise<string | null> {
  let raw = typeof avatarUrl === "string" ? avatarUrl.trim() : "";
  // 화면용 경량 프록시 주소(/api/avatar/crew/{id}?v=…)면 DB 원본(data URL·https)을 읽어 온다
  if (isAvatarProxyPath(raw)) {
    const match = /^\/api\/avatar\/(member|crew)\/([^/?#]+)/.exec(raw);
    if (!match) return null;
    raw = (await loadRawAvatarUrl(match[1] as AvatarKind, decodeURIComponent(match[2]))) ?? "";
  }
  if (!raw) return null;
  const bytes = await readEmblemBytes(raw);
  if (!bytes) return null;
  try {
    const png = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false })
      .rotate()
      .resize(CREW_OG_EMBLEM_PX, CREW_OG_EMBLEM_PX, { fit: "cover", position: "centre" })
      .png({ compressionLevel: 9 })
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch (error) {
    console.error("[crew-og] emblem convert", error instanceof Error ? error.message : error);
    return null;
  }
}

/* ─────────────────────────── 최후 폴백 배너 ─────────────────────────── */

/** OG 이미지를 끝내 그리지 못했을 때 200 OK 로 내려줄 기본 배너 PNG (public/brand/crewone-og.png) */
export async function loadFallbackOgPng(origin?: string | null): Promise<Buffer | null> {
  try {
    return await readPublicFile("brand/crewone-og.png", origin);
  } catch (error) {
    console.error("[crew-og] fallback banner", error instanceof Error ? error.message : error);
    return null;
  }
}
