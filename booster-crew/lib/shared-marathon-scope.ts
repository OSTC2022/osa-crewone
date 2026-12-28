/**
 * 전역 공용 대회(대회 일정) 참가 신청의 '참여 스코프' — 어느 크루방(또는 광장·무소속)의 참여인지.
 *  · 스코프 = crew_id(문자열) 또는 null(= 광장/무소속 참여)
 *  · 지금 DB `crew_shared_marathon_signups` 에는 crew_id 컬럼이 없다.
 *    → crew_id 컬럼이 없을 때는 기존 `distances text[]` 끝에 스코프 토큰을 함께 저장한다.
 *        - "@crew:<uuid>" : 그 크루 소속 참여
 *        - "@square"      : 광장(무소속) 참여
 *      읽기 쪽(표시·집계·알림)은 항상 토큰을 걷어낸 종목 목록만 사용한다.
 *    → `crew_id` 컬럼이 생기면(마이그레이션 067) 행의 crew_id 값을 그대로 스코프로 읽는다.
 *  · 외부 의존성 0 — 단위 테스트(node --test)에서 바로 import 한다.
 */

export const SHARED_SCOPE_CREW_PREFIX = "@crew:";
export const SHARED_SCOPE_SQUARE_TOKEN = "@square";
/** 클라이언트가 '광장(무소속) 참여'를 요청할 때 보내는 값 */
export const SHARED_SCOPE_SQUARE_VALUE = "square";

export function isSharedScopeToken(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim();
  return text === SHARED_SCOPE_SQUARE_TOKEN || text.startsWith(SHARED_SCOPE_CREW_PREFIX);
}

function toList(distances: unknown): unknown[] {
  if (Array.isArray(distances)) return distances;
  if (typeof distances === "string") {
    const trimmed = distances.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : [trimmed];
    } catch {
      return [trimmed];
    }
  }
  return [];
}

export type ExtractedSharedScope = { hasToken: boolean; crewId: string | null };

/** distances 안의 스코프 토큰을 읽는다. hasToken=false 면 토큰 없는 기존(레거시) 행. */
export function extractSharedScope(distances: unknown): ExtractedSharedScope {
  for (const raw of toList(distances)) {
    if (typeof raw !== "string") continue;
    const text = raw.trim();
    if (text === SHARED_SCOPE_SQUARE_TOKEN) return { hasToken: true, crewId: null };
    if (text.startsWith(SHARED_SCOPE_CREW_PREFIX)) {
      const id = text.slice(SHARED_SCOPE_CREW_PREFIX.length).trim();
      return { hasToken: true, crewId: id || null };
    }
  }
  return { hasToken: false, crewId: null };
}

/** 종목 목록에서 스코프 토큰만 걷어낸다(종목 정규화는 normalizeSharedDistances 가 담당). */
export function stripSharedScopeTokens(distances: unknown): string[] {
  return toList(distances).filter((d): d is string => typeof d === "string" && !isSharedScopeToken(d));
}

/** 종목 목록 + 스코프 토큰 한 개로 distances 배열을 만든다(기존 토큰은 교체). */
export function withSharedScopeToken(distances: unknown, crewId: string | null): string[] {
  const base = stripSharedScopeTokens(distances);
  return [...base, crewId ? `${SHARED_SCOPE_CREW_PREFIX}${crewId}` : SHARED_SCOPE_SQUARE_TOKEN];
}

/**
 * 신청 행 하나의 스코프(crew id | null=광장·무소속)를 판정한다.
 *  1) crew_id 컬럼이 있으면(값이 undefined 가 아니면) 그 값 — null 이면 광장(무소속)
 *  2) 없으면 distances 의 스코프 토큰
 *  3) 토큰도 없는 기존 행은 회원의 대표 크루(legacyPrimaryCrewId, 없으면 광장·무소속)
 */
export function resolveSharedSignupScope(
  row: { crew_id?: string | null; distances?: unknown },
  legacyPrimaryCrewId: string | null = null,
): string | null {
  if (row.crew_id !== undefined) return row.crew_id ? String(row.crew_id) : null;
  const extracted = extractSharedScope(row.distances);
  if (extracted.hasToken) return extracted.crewId;
  return legacyPrimaryCrewId ?? null;
}

export type SharedScopeViewer =
  | { kind: "crew"; crewId: string } // 크루방 — 그 크루 참여자만
  | { kind: "lounge"; crewIds: string[] } // 광장 — 내 승인 크루 전부(없으면 광장·무소속만)
  | { kind: "guest" }; // 비로그인 — 명단·카운트 비노출

export type SharedScopePolicy = { canView: boolean; crewIds: string[]; includeSquare: boolean };

export function visibleScopePolicy(viewer: SharedScopeViewer): SharedScopePolicy {
  if (viewer.kind === "crew") {
    return { canView: true, crewIds: viewer.crewId ? [viewer.crewId] : [], includeSquare: false };
  }
  if (viewer.kind === "guest") return { canView: false, crewIds: [], includeSquare: false };
  const ids = Array.from(new Set((viewer.crewIds ?? []).filter((id) => typeof id === "string" && id.trim())));
  if (ids.length > 0) return { canView: true, crewIds: ids, includeSquare: false };
  // 무소속 회원 — 광장(무소속) 참여자만
  return { canView: true, crewIds: [], includeSquare: true };
}

export function isScopeVisibleToViewer(scopeCrewId: string | null, viewer: SharedScopeViewer): boolean {
  const policy = visibleScopePolicy(viewer);
  if (!policy.canView) return false;
  if (scopeCrewId == null) return policy.includeSquare;
  return policy.crewIds.includes(scopeCrewId);
}

export function filterSignupsForViewer<T extends { scope_crew_id: string | null }>(
  signups: T[],
  viewer: SharedScopeViewer,
): T[] {
  return signups.filter((s) => isScopeVisibleToViewer(s.scope_crew_id, viewer));
}

export type SharedViewerCrew = { id: string; name: string; color: string | null; isPrimary: boolean };

/** 광장 참여의 기본 스코프 — 대표 크루(없으면 광장·무소속=null) */
export function defaultLoungeSignupCrewId(crews: SharedViewerCrew[]): string | null {
  if (!crews || crews.length === 0) return null;
  return (crews.find((c) => c.isPrimary) ?? crews[0]).id;
}
