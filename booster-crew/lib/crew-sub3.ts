/**
 * Sub-3 주자 판정 — 순수 모듈 (DB · next · React import 금지)
 *
 *  · 크루 뱃지(loadCrewBadges) · 크루 디렉터리(sub3Count) 와 같은 기준을 쓴다:
 *      ① 승인 크루원 프로필 풀코스 PB(pb_full) 가 3:00:00 미만
 *      ② crew_official_records 의 활성(active) 풀코스 기록이 3:00:00(10800초) 미만
 *  · 크루방 랭킹 「👑 Sub-3 vs 크루원」 카드 · 월간 랭킹 로더 · 단위 테스트가 함께 쓴다.
 */

/** Sub-3 기준 — 풀코스(42.195km) 3시간(180분 · 10800초) */
export const SUB3_MAX_MINUTES = 180;
export const SUB3_MAX_SECONDS = 10800;

/**
 * 풀코스 PB 문자열을 분(minute)으로 변환 — "02:55:00", "2:55:00", "2:55", "2시 55분" 등
 *  · 시간·분·초(초는 소수 가능) 순서. 분이 60 이상이면 형식 오류로 null.
 */
export function parseFullMarathonMinutes(raw: string | null | undefined): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const hms = text.match(/^(\d{1,2})\s*[:시간]\s*(\d{1,2})\s*(?:[:분]\s*(\d{1,2})(?:\.\d+)?\s*초?)?/);
  if (hms) {
    const h = Number(hms[1]);
    const m = Number(hms[2]);
    const s = Number(hms[3] ?? 0);
    if (m >= 60) return null;
    return h * 60 + m + s / 60;
  }
  return null;
}

/** 공식 기록의 종목 값이 풀코스(42.195km)인지 */
export function isFullMarathonDistance(raw: unknown): boolean {
  const v = String(raw ?? "").trim().toLowerCase();
  return v === "full" || v === "42k" || v === "42km" || v === "풀" || v === "marathon";
}

export type Sub3PbMember = { id: string; pb_full?: string | null };
export type Sub3OfficialRecord = {
  member_id?: string | null;
  distance?: string | null;
  record_seconds?: number | string | null;
};

/**
 * 이 크루의 Sub-3 주자 member id 집합(정렬된 배열) — 프로필 PB ∪ 공식 풀코스 기록(3시간 미만).
 *  · 크루원이 아닌 기록(다른 크루원 · 탈퇴자)은 제외한다(공식 기록은 member_id 로만 판정).
 */
export function collectSub3MemberIds(
  members: readonly Sub3PbMember[],
  officialRecords: readonly Sub3OfficialRecord[] = [],
): string[] {
  const roster = new Set<string>();
  const sub3 = new Set<string>();
  for (const m of members) {
    if (!m || typeof m.id !== "string" || m.id.length === 0) continue;
    roster.add(m.id);
    const min = parseFullMarathonMinutes(m.pb_full);
    if (min !== null && min > 0 && min < SUB3_MAX_MINUTES) sub3.add(m.id);
  }
  for (const row of officialRecords) {
    const memberId = typeof row?.member_id === "string" ? row.member_id : "";
    if (!memberId || !roster.has(memberId)) continue;
    if (!isFullMarathonDistance(row.distance)) continue;
    const sec = Number(row.record_seconds ?? 0);
    if (Number.isFinite(sec) && sec > 0 && sec < SUB3_MAX_SECONDS) sub3.add(memberId);
  }
  return Array.from(sub3).sort();
}
