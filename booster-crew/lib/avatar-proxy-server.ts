/**
 * 아바타 경량 프록시 — 서버 전용.
 *
 * Hot 경로(getSession·멤버십·크루원 목록·크루 목록)에서 avatar_url(base64 17~56KB)을 빼고
 * `/api/avatar/{kind}/{id}?v=<updated_at>` 주소만 채워 넣는다.
 *
 *  · 아바타 보유 여부는 (id, updated_at)만 받는 초소형 필터 조회로 확인한다(avatar_url 은 읽지 않음).
 *  · 결과는 함수 인스턴스 메모리에 60초 TTL 로 캐시 → 요청마다 DB 를 왕복하지 않는다.
 *  · 아바타 업로드/삭제 라우트는 invalidateAvatarPresence() 로 같은 인스턴스 캐시를 즉시 비운다.
 */
import { getDb, isDbConfigured } from "@/lib/supabase";
import {
  crewAvatarProxyPath,
  hasUsableAvatar,
  memberAvatarProxyPath,
  type AvatarKind,
} from "@/lib/avatar-proxy";

const TABLES: Record<AvatarKind, string> = {
  member: "crew_members",
  crew: "crews",
};

/** 아바타 보유 여부 캐시 TTL — 60초 (업로드 직후 invalidate 로 즉시 반영) */
export const AVATAR_PRESENCE_TTL_MS = 60_000;
/** 서버 메모리 캐시 최대 항목 수 (넘으면 오래된 항목부터 정리) */
const MAX_PRESENCE_ENTRIES = 4_000;

type PresenceEntry = { url: string | null; expiresAt: number };
const presenceCache = new Map<string, PresenceEntry>();

function cacheKey(kind: AvatarKind, id: string): string {
  return `${kind}:${id}`;
}

function readCached(kind: AvatarKind, id: string, now: number): PresenceEntry | null {
  const key = cacheKey(kind, id);
  const hit = presenceCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= now) {
    presenceCache.delete(key);
    return null;
  }
  return hit;
}

function writeCached(kind: AvatarKind, id: string, url: string | null, now: number): void {
  const key = cacheKey(kind, id);
  presenceCache.delete(key);
  presenceCache.set(key, { url, expiresAt: now + AVATAR_PRESENCE_TTL_MS });
  if (presenceCache.size > MAX_PRESENCE_ENTRIES) {
    const excess = presenceCache.size - MAX_PRESENCE_ENTRIES;
    let removed = 0;
    for (const k of presenceCache.keys()) {
      presenceCache.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

/** 같은 인스턴스의 아바타 보유 캐시를 즉시 무효화 (아바타 저장·삭제 라우트에서 호출) */
export function invalidateAvatarPresence(kind?: AvatarKind, id?: string): void {
  if (!kind) {
    presenceCache.clear();
    return;
  }
  if (id) {
    presenceCache.delete(cacheKey(kind, id));
    return;
  }
  for (const key of presenceCache.keys()) {
    if (key.startsWith(`${kind}:`)) presenceCache.delete(key);
  }
}

function proxyUrl(kind: AvatarKind, id: string, updatedAt: string | null | undefined): string {
  return kind === "member"
    ? memberAvatarProxyPath(id, updatedAt ?? undefined)
    : crewAvatarProxyPath(id, updatedAt ?? undefined);
}

/**
 * 여러 id 의 경량 아바타 주소를 한 번에 해석한다.
 *  · 캐시 적중분은 그대로, 빠진 id 만 `select=id,updated_at&avatar_url=not.is.null` 로 확인.
 *  · 실패해도 throw 하지 않고 null(아바타 없음 취급) 로 안전 폴백 — 화면은 이니셜 아바타를 그린다.
 *  · 단, 조회 실패는 캐시에 저장하지 않는다(다음 요청에서 재시도).
 */
export async function resolveAvatarUrls(
  kind: AvatarKind,
  ids: Array<string | null | undefined>,
): Promise<Map<string, string | null>> {
  const unique = Array.from(new Set(ids.filter((v): v is string => typeof v === "string" && v.length > 0)));
  const out = new Map<string, string | null>();
  if (unique.length === 0) return out;
  const now = Date.now();
  const missing: string[] = [];
  for (const id of unique) {
    const cached = readCached(kind, id, now);
    if (cached) out.set(id, cached.url);
    else missing.push(id);
  }
  if (missing.length === 0) return out;

  if (!isDbConfigured()) {
    for (const id of missing) out.set(id, null);
    return out;
  }

  try {
    const db = getDb();
    const { data, error } = await db
      .from(TABLES[kind])
      .select("id, updated_at")
      .in("id", missing)
      .not("avatar_url", "is", null)
      .neq("avatar_url", "");
    if (error) {
      for (const id of missing) out.set(id, null);
      return out;
    }
    const found = new Map<string, string>();
    for (const row of (data ?? []) as { id: string; updated_at?: string | null }[]) {
      if (!row?.id) continue;
      found.set(row.id, proxyUrl(kind, row.id, row.updated_at));
    }
    for (const id of missing) {
      const url = found.get(id) ?? null;
      out.set(id, url);
      writeCached(kind, id, url, now);
    }
    return out;
  } catch {
    for (const id of missing) out.set(id, null);
    return out;
  }
}

export async function resolveMemberAvatarUrls(
  ids: Array<string | null | undefined>,
): Promise<Map<string, string | null>> {
  return resolveAvatarUrls("member", ids);
}

export async function resolveCrewAvatarUrls(
  ids: Array<string | null | undefined>,
): Promise<Map<string, string | null>> {
  return resolveAvatarUrls("crew", ids);
}

export async function resolveMemberAvatarUrl(id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const map = await resolveMemberAvatarUrls([id]);
  return map.get(id) ?? null;
}

export async function resolveCrewAvatarUrl(id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const map = await resolveCrewAvatarUrls([id]);
  return map.get(id) ?? null;
}

type AvatarRow = { id?: string | null; avatar_url?: string | null };

/** 행 배열의 avatar_url 을 경량 프록시 주소로 교체한 새 배열 반환 */
export async function withMemberAvatarProxy<T extends AvatarRow>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const urls = await resolveMemberAvatarUrls(rows.map((r) => r.id ?? null));
  return rows.map((row) => {
    const id = row.id;
    const url = id ? (urls.get(id) ?? null) : null;
    return { ...row, avatar_url: url };
  });
}

export async function withCrewAvatarProxy<T extends AvatarRow>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const urls = await resolveCrewAvatarUrls(rows.map((r) => r.id ?? null));
  return rows.map((row) => {
    const id = row.id;
    const url = id ? (urls.get(id) ?? null) : null;
    return { ...row, avatar_url: url };
  });
}

export async function withCrewAvatarProxyOne<T extends AvatarRow>(row: T | null | undefined): Promise<T | null> {
  if (!row) return null;
  const [out] = await withCrewAvatarProxy([row]);
  return out ?? null;
}

export async function withMemberAvatarProxyOne<T extends AvatarRow>(row: T | null | undefined): Promise<T | null> {
  if (!row) return null;
  const [out] = await withMemberAvatarProxy([row]);
  return out ?? null;
}

/**
 * 원본 avatar_url 값이 꼭 필요한 서버 경로 전용(Satori OG 엠블럼 렌더링 등) —
 * 프록시 주소에서 kind/id 를 받아 DB 원본(data URL 또는 https 주소)을 읽는다.
 */
export async function loadRawAvatarUrl(kind: AvatarKind, id: string): Promise<string | null> {
  if (!id || !isDbConfigured()) return null;
  try {
    const db = getDb();
    const { data, error } = await db.from(TABLES[kind]).select("avatar_url").eq("id", id).maybeSingle();
    if (error || !data) return null;
    const raw = (data as { avatar_url?: unknown }).avatar_url;
    return hasUsableAvatar(raw) ? raw.trim() : null;
  } catch {
    return null;
  }
}
