/**
 * 069 — 관리자 맞춤 훈련 배정 모달의 회원 선택기 순수 필터 (클라이언트 · 단위 테스트 공용)
 *  · 크루 필터: 전체 크루(''), 특정 크루 이름, 무소속('__none__')
 *  · 특정 크루를 고르면 그 크루 소속(승인 멤버십 기준으로 이미 만들어진 crews) 회원만 남긴다
 *  · 검색어는 이름 · 소속 크루 · 이메일을 대소문자 무시로 매칭
 */
export const ALL_CREW_KEY = "";
export const NO_CREW_KEY = "__none__";

export type AssignMemberLike = {
  id: string;
  name: string;
  crews: string[];
  email?: string | null;
};

export type CrewChip = { key: string; name: string; count: number };

/** 크루 필터 칩 목록 — 인원 많은 순 → 이름순, 무소속은 있을 때만 맨 뒤 */
export function listAssignableCrewChips<T extends AssignMemberLike>(members: T[]): CrewChip[] {
  const counts = new Map<string, number>();
  let noCrew = 0;
  for (const m of members) {
    if (m.crews.length === 0) noCrew += 1;
    for (const c of m.crews) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const list: CrewChip[] = Array.from(counts.entries())
    .map(([name, count]) => ({ key: name, name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"));
  if (noCrew > 0) list.push({ key: NO_CREW_KEY, name: "무소속", count: noCrew });
  return list;
}

/** 크루 필터 + 검색어(이름 · 크루 · 이메일) 적용 */
export function filterAssignableMembers<T extends AssignMemberLike>(
  members: T[],
  opts: { crew?: string; query?: string }
): T[] {
  const crew = opts.crew ?? ALL_CREW_KEY;
  const q = (opts.query ?? "").trim().toLowerCase();
  return members.filter((m) => {
    if (crew === NO_CREW_KEY) {
      if (m.crews.length !== 0) return false;
    } else if (crew !== ALL_CREW_KEY) {
      if (!m.crews.includes(crew)) return false;
    }
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.crews.some((c) => c.toLowerCase().includes(q)) ||
      (m.email ?? "").toLowerCase().includes(q)
    );
  });
}

/** 크루 필터 라벨 (전체 크루 / 무소속 / 크루 이름) */
export function crewFilterLabel(crew: string): string {
  if (crew === ALL_CREW_KEY) return "전체 크루";
  if (crew === NO_CREW_KEY) return "무소속";
  return crew;
}
