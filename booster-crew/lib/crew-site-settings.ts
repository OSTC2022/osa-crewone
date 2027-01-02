/**
 * crew_site_settings 읽기 경량 캐시 — 서버 전용.
 *
 *  · 공유 캘린더 설정(60초 폴링) · 정기런 고정 설정 · 랭킹 상품 · 강도/보강 설정처럼
 *    거의 바뀌지 않는 key/value 설정을 요청마다 DB 에서 다시 읽지 않는다.
 *  · 함수 인스턴스 메모리에 TTL 60초 로 캐시하고, 같은 key 동시 조회는 진행 중 Promise 를 공유한다.
 *  · 설정을 저장하는 쪽은 성공 직후 invalidateCrewSiteSetting(key) 를 호출해 같은 인스턴스에서는
 *    즉시 새 값이 반영되게 한다. (다른 인스턴스는 최대 TTL 60초 안에 반영)
 *  · 오류 응답은 캐시하지 않는다 — 일시적 장애가 60초 동안 고정되지 않게.
 */
import { getDb, isDbConfigured } from "@/lib/supabase";

/** crew_site_settings 캐시 TTL — 60초 */
export const CREW_SITE_SETTINGS_TTL_MS = 60_000;

export type SiteSettingDbError = { code?: string | null; message?: string | null } | null;

export type SiteSettingReadResult =
  | { ok: true; value: unknown }
  | { ok: false; error: SiteSettingDbError };

type CacheEntry = { value: unknown; expiresAt: number };

const MAX_SETTING_ENTRIES = 500;
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<SiteSettingReadResult>>();

function writeCache(key: string, value: unknown, ttlMs: number): void {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (cache.size > MAX_SETTING_ENTRIES) {
    const excess = cache.size - MAX_SETTING_ENTRIES;
    let removed = 0;
    for (const k of cache.keys()) {
      cache.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export async function readCrewSiteSetting(
  key: string,
  opts?: { ttlMs?: number },
): Promise<SiteSettingReadResult> {
  if (!key || !isDbConfigured()) return { ok: false, error: null };
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return { ok: true, value: hit.value };

  const pending = inflight.get(key);
  if (pending) return pending;

  const ttlMs = opts?.ttlMs ?? CREW_SITE_SETTINGS_TTL_MS;
  const promise = (async (): Promise<SiteSettingReadResult> => {
    try {
      const db = getDb();
      const { data, error } = await db
        .from("crew_site_settings")
        .select("value")
        .eq("key", key)
        .maybeSingle();
      if (error) return { ok: false, error };
      const value = (data as { value?: unknown } | null)?.value ?? null;
      writeCache(key, value, ttlMs);
      return { ok: true, value };
    } catch (error) {
      return {
        ok: false,
        error: { message: error instanceof Error ? error.message : String(error ?? "") },
      };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
}

/** key 지정 시 그 key 만, 생략 시 전체 crew_site_settings 캐시를 비운다 */
export function invalidateCrewSiteSetting(key?: string): void {
  if (!key) {
    cache.clear();
    inflight.clear();
    return;
  }
  cache.delete(key);
  inflight.delete(key);
}

/** 테스트 격리용 */
export function clearCrewSiteSettingCacheForTest(): void {
  cache.clear();
  inflight.clear();
}
