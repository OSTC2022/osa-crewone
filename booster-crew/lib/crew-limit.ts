/**
 * 크루 가입 한도(최대 2개) 계산 — 순수 함수만 모은 모듈(외부 의존성 0).
 *  · 승인(approval) 판정: 실제 가입된(approved) 크루만 센다.
 *    pending(승인 대기)·rejected·left·현재 승인하려는 크루(자기 자신)는 카운트에서 제외한다.
 *  · 가입 신청(apply)·개설(create) 슬롯: 승인 + 승인 대기(멤버십 pending + 추가 신청 pending) 합계.
 *  · 단위 테스트: scripts/crew-limit.test.mjs (node --test)
 */

/** 한 회원이 가입할 수 있는 최대 크루 수 */
export const MAX_CREWS_PER_MEMBER = 2;
export const MAX_CREWS_ERROR = "크루는 최대 2개까지 가입할 수 있어요.";
export const MAX_CREWS_ERROR_EN = "MAX_CREWS_REACHED";

export type CrewMembershipLike = {
  crew_id?: string | null;
  join_status?: string | null;
};

function normalizeMembershipStatus(status: string | null | undefined): string {
  const s = String(status ?? "").trim().toLowerCase();
  // join_status 가 비어 있는 레거시 행은 approved 로 취급
  return s || "approved";
}

/** 승인된(정식 크루원) 소속인지 */
export function isApprovedCrewMembership(m: CrewMembershipLike | null | undefined): boolean {
  if (!m) return false;
  return normalizeMembershipStatus(m.join_status) === "approved";
}

/** 승인 대기 중인 소속인지 */
export function isPendingCrewMembership(m: CrewMembershipLike | null | undefined): boolean {
  if (!m) return false;
  return normalizeMembershipStatus(m.join_status) === "pending";
}

/**
 * 실제 가입(승인)된 크루 수.
 *  · approved 가 아닌 행(pending·rejected·left 등)과 같은 crew_id 중복은 세지 않는다.
 *  · excludeCrewId 를 주면 그 크루(현재 승인하려는 행)는 카운트에서 뺀다.
 */
export function countApprovedMemberCrews(
  memberships: ReadonlyArray<CrewMembershipLike> | null | undefined,
  excludeCrewId?: string | null,
): number {
  const crewIds = new Set<string>();
  for (const m of memberships ?? []) {
    const crewId = m?.crew_id;
    if (!crewId || crewId === excludeCrewId) continue;
    if (!isApprovedCrewMembership(m)) continue;
    crewIds.add(crewId);
  }
  return crewIds.size;
}

/**
 * 가입 신청·개설 화면이 쓰는 슬롯 수 — 승인 + 승인 대기 합계.
 *  · 멤버십(approved·pending) + crew_join_applications(pending) 의 서로 다른 crew_id 수
 *  · rejected·left·기타 상태는 세지 않는다.
 */
export function countMemberCrewSlots(
  memberships: ReadonlyArray<CrewMembershipLike> | null | undefined,
  pendingApplicationCrewIds?: ReadonlyArray<string | null | undefined> | null,
): number {
  const crewIds = new Set<string>();
  for (const m of memberships ?? []) {
    const crewId = m?.crew_id;
    if (!crewId) continue;
    const status = normalizeMembershipStatus(m.join_status);
    if (status !== "approved" && status !== "pending") continue;
    crewIds.add(crewId);
  }
  for (const crewId of pendingApplicationCrewIds ?? []) {
    if (!crewId) continue;
    crewIds.add(crewId);
  }
  return crewIds.size;
}

export type CrewApprovalEvaluation = {
  allowed: boolean;
  /** 실제 가입(승인)된 크루 수 — targetCrewId 제외 */
  approvedCount: number;
  error: string | null;
  limitReached: boolean;
};

/**
 * 승인 처리 직전 한도 판정.
 *  · 실제 가입(approved)된 크루만 센다 — 승인 대기 신청(crew_join_applications.pending),
 *    pending·rejected·left 멤버십, 현재 승인하려는 크루 자신(targetCrewId)은 제외.
 *  · 이미 그 크루에 승인 소속이 있으면 멱등 허용.
 */
export function evaluateCrewApproval(input: {
  memberships: ReadonlyArray<CrewMembershipLike> | null | undefined;
  targetCrewId?: string | null;
  max?: number;
}): CrewApprovalEvaluation {
  const max = Number.isFinite(input.max) ? Number(input.max) : MAX_CREWS_PER_MEMBER;
  const targetCrewId = input.targetCrewId ?? null;
  const memberships = input.memberships ?? [];

  if (
    targetCrewId &&
    memberships.some((m) => m?.crew_id === targetCrewId && isApprovedCrewMembership(m))
  ) {
    return {
      allowed: true,
      approvedCount: countApprovedMemberCrews(memberships, targetCrewId),
      error: null,
      limitReached: false,
    };
  }

  const approvedCount = countApprovedMemberCrews(memberships, targetCrewId);
  if (approvedCount >= max) {
    return { allowed: false, approvedCount, error: MAX_CREWS_ERROR, limitReached: true };
  }
  return { allowed: true, approvedCount, error: null, limitReached: false };
}
