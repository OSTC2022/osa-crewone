import {
  applyRankingPrize,
  crewRankingPrizesValue,
  EMPTY_CREW_RANKING_PRIZES,
  parseCrewRankingPrizes,
  rankingPrizeSettingKey,
  type CrewRankingPrizes,
  type RankingKind,
} from "@/lib/crew-ranking";
import { getDb, isDbConfigured } from "@/lib/supabase";

/**
 * 크루방 「이달의 마일리지 상품 · 출석 상품」 — 서버 저장소 (서버 전용)
 *
 *  · 저장 위치: 이미 운영 중인 플랫폼 설정 테이블 crew_site_settings
 *      key = `crew_ranking_prizes:<crewId>` · value = { mileage: string|null, attendance: string|null }
 *    → 새 테이블·마이그레이션(SQL) 없이 크루별 독립 저장. crew_site_settings 는 RLS ON + anon/authenticated
 *      권한 회수 상태라 서버(service role)만 읽고 쓴다 (lib/strength-guide-overrides-server.ts 와 같은 방식).
 *  · 저장소가 없거나(환경변수 없음 · 네트워크 오류) 읽지 못하면 throw 하지 않고 빈 상품으로 내려간다 — 화면은 그대로 동작.
 */

/** crew_site_settings 에서 이 크루의 랭킹 상품을 읽는다 — 실패해도 절대 throw 하지 않는다 */
export async function loadCrewRankingPrizes(crewId: string): Promise<CrewRankingPrizes> {
  const id = String(crewId ?? "").trim();
  if (!id || !isDbConfigured()) return { ...EMPTY_CREW_RANKING_PRIZES };
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_site_settings")
      .select("value")
      .eq("key", rankingPrizeSettingKey(id))
      .maybeSingle();
    if (error) {
      console.error("[crew-ranking-prizes] load failed", error.code, error.message);
      return { ...EMPTY_CREW_RANKING_PRIZES };
    }
    return parseCrewRankingPrizes((data as { value?: unknown } | null)?.value);
  } catch (error) {
    console.error("[crew-ranking-prizes] load failed", error instanceof Error ? error.message : error);
    return { ...EMPTY_CREW_RANKING_PRIZES };
  }
}

const STORAGE_UNAVAILABLE_MESSAGE = "상품 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

export type SaveCrewRankingPrizeResult =
  | { ok: true; prizes: CrewRankingPrizes }
  | { ok: false; error: string; status: number };

/**
 * 이 크루의 마일리지/출석 상품 저장 (한쪽만 바꿔도 다른 쪽 상품은 유지) — API 가 호출
 *  · text = null 이면 그 상품 삭제
 *  · 이 크루 키(crew_ranking_prizes:<crewId>)에만 쓴다 — 다른 크루 상품은 건드리지 않는다
 */
export async function saveCrewRankingPrize(input: {
  crewId: string;
  kind: RankingKind;
  text: string | null;
}): Promise<SaveCrewRankingPrizeResult> {
  const crewId = String(input.crewId ?? "").trim();
  if (!crewId || !isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const db = getDb();
    const key = rankingPrizeSettingKey(crewId);
    const { data, error } = await db.from("crew_site_settings").select("value").eq("key", key).maybeSingle();
    if (error) {
      console.error("[crew-ranking-prizes] read before save failed", error.code, error.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    const current = parseCrewRankingPrizes((data as { value?: unknown } | null)?.value);
    const next = applyRankingPrize(current, input.kind, input.text);
    const { error: upsertError } = await db.from("crew_site_settings").upsert(
      {
        key,
        value: crewRankingPrizesValue(next),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (upsertError) {
      console.error("[crew-ranking-prizes] save failed", upsertError.code, upsertError.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    return { ok: true, prizes: next };
  } catch (error) {
    console.error("[crew-ranking-prizes] save failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}
