/**
 * 단순 크루 마일리지 반영 범위 (멀티 크루 가입자 — 최대 2개 크루).
 *
 *  · 마일리지 기록은 대항전 메인 크루(is_competition_crew) 1곳의 crew_mileage_logs 에만 1행 저장된다
 *    (가민·순토·코로스 웹훅, 수동 기록 모두 대표 크루 1곳) — 개인 기록 중복 0건.
 *  · 단순 크루 마일리지(크루방 월간 랭킹 · MY CREW 이번 달 게이지 · 최근 28일 통계 · 크루 뱃지 ·
 *    크루 탐색 활성 점수 등)는 기록의 member_id 가 승인된 크루 전부에 반영한다.
 *      → 2개 크루에 가입한 회원의 한 번의 러닝이 양쪽 크루 단순 마일리지에 모두 잡히고, 과거 기록도 소급 반영.
 *  · 기록의 원래 crew_id 도 항상 포함한다 — 크루를 떠난 뒤에도 그 크루의 과거 누적이 줄지 않도록.
 *  · 공식 크루대항전·시즌·챌린지 집계(getSeasonLogs · buildCrewStats · getChallengeSourceLogs)는
 *    이 헬퍼를 쓰지 않고 기존처럼 crew_id(= 대항전 메인 크루) 1곳 기준을 유지한다 — 이중 집계 방지.
 */

export type MemberCrewPair = { id?: string | null; member_id?: string | null; crew_id: string };

/** 회원 id → 승인된 크루 id 목록 (memberships 또는 crew_members 행에서 생성) */
export function buildMemberCrewsMap(rows: MemberCrewPair[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const memberId = row.member_id ?? row.id;
    if (!memberId || !row.crew_id) continue;
    const list = map.get(memberId) ?? [];
    if (!list.includes(row.crew_id)) list.push(row.crew_id);
    map.set(memberId, list);
  }
  return map;
}

/** 기록 1건이 단순 마일리지로 반영될 크루 id 집합 (기록의 crew_id ∪ 회원이 승인된 크루들) */
export function simpleMileageCrewIds(
  memberId: string | null | undefined,
  logCrewId: string | null | undefined,
  memberCrews: Map<string, string[]>,
): string[] {
  // 무소속 시절의 개인 기록(crew_id NULL)은 어느 크루의 단순 마일리지에도 반영하지 않는다.
  //  · 개인 기록은 본인 화면에만 남고, 크루 집계는 크루에 귀속된 기록(crew_id 있음)부터 시작한다.
  if (!logCrewId) return [];
  const ids = new Set<string>([logCrewId]);
  if (memberId) {
    for (const crewId of memberCrews.get(memberId) ?? []) ids.add(crewId);
  }
  return [...ids];
}

/** PostgREST or 필터 — 이 크루의 단순 마일리지 로그(crew_id = 이 크루 ∪ member_id ∈ 이 크루 승인 크루원) */
export function simpleMileageCrewFilter(crewId: string, memberIds: string[]): string {
  const base = `crew_id.eq.${crewId}`;
  if (memberIds.length === 0) return base;
  return `${base},member_id.in.(${memberIds.join(",")})`;
}
