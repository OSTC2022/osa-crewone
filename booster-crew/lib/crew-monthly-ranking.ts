/**
 * 크루방 월간 랭킹 — 달 전환 전용 API · 클라이언트 패널 · 서버 페이지가 함께 쓰는 순수 모듈
 *
 *  · `GET /api/crews/[id]/monthly-ranking?month=YYYY-MM` 응답(Payload)과 그 계산을 한 곳에 모아
 *    기존 크루방 SSR(room/page.tsx)과 숫자·정렬·권한 결과가 100% 같도록 한다.
 *  · 달력 ◀ ▶ 전환은 이 Payload 를 클라이언트에서 즉시 바꿔 끼운다(전체 페이지 SSR 재로딩 없음).
 *  · 이 파일은 서버·클라이언트·단위 테스트(node 타입 스트리핑)가 함께 쓰는 순수 모듈
 *    — DB·next·React import 금지.
 */
import {
  aggregateCrewAttendance,
  rankAttendanceMembers,
  sortMileageRanking,
  type AttendanceRankingEntry,
  type AttendanceRecordLite,
  type CrewRankingMember,
  type CrewRankingPrizes,
} from "@/lib/crew-ranking";

/* -------------------------------------------------------------------------- */
/*  달(YYYY-MM) 계산                                                            */
/* -------------------------------------------------------------------------- */

const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** YYYY-MM (01~12) 형식인지 */
export function isMonthKey(value: unknown): value is string {
  return typeof value === "string" && MONTH_KEY_PATTERN.test(value);
}

/** 달 더하기 — "2026-01" - 1 → "2025-12" · "2026-12" + 1 → "2027-01" */
export function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** 그 달의 첫날 ~ 마지막날 (YYYY-MM-DD) — 윤년 2월 포함 */
export function monthRange(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${monthKey}-01`, end: `${monthKey}-${String(lastDay).padStart(2, "0")}` };
}

const MONTH_SHORT_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 달력 라벨 — ko "2026년 12월" · en "Dec 2026" */
export function monthLabel(monthKey: string, locale?: string | null): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (locale === "en") return `${MONTH_SHORT_EN[Math.max(0, Math.min(11, m - 1))]} ${y}`;
  return `${y}년 ${m}월`;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/* -------------------------------------------------------------------------- */
/*  응답 Payload — 계산(기존 SSR 과 동일)                                        */
/* -------------------------------------------------------------------------- */

export type CrewMonthlyRouletteFlags = {
  mileage: boolean;
  attendance: boolean;
};

export type CrewMonthlyRankingPayload = {
  /** 지금 보고 있는 달 (YYYY-MM) */
  monthKey: string;
  /** ◀ 버튼이 가는 달 */
  prevMonth: string;
  /** ▶ 버튼이 가는 달 */
  nextMonth: string;
  /** 오늘(한국 시간) 기준 이번 달 — ▶ 는 nextMonth <= currentMonthKey 일 때만 활성 */
  currentMonthKey: string;
  /** 🏅 마일리지 랭킹 — 월간 km ↓ · 달린 횟수 ↓ · 출석 ↓ · 이름 가나다 */
  ranked: CrewRankingMember[];
  /** ✅ 출석 랭킹 — 출석 1회 이상 · 출석 횟수 ↓ · 공동 순위 */
  attendanceRanking: AttendanceRankingEntry<CrewRankingMember>[];
  /** 🎁 이달의 마일리지 · 출석 상품 */
  rankingPrizes: CrewRankingPrizes;
  /** 🎡 종목별 룰렛 추첨 사용 여부 */
  rouletteEnabled: CrewMonthlyRouletteFlags;
};

export type CrewMonthlyRankingMemberSeed = {
  id: string;
  name: string;
  avatarUrl: string | null;
  avatarFrame?: string | null;
  crewRole: string;
  /** Sub-3 주자(풀코스 3:00:00 미만) — sub3MemberIds 와 합쳐 판정 */
  sub3?: boolean;
};

export type CrewMonthlyRankingMileageLog = {
  member_id: string;
  distance_km: number | string;
  activity_date?: string | null;
};

export type BuildCrewMonthlyRankingInput = {
  crewId: string;
  monthKey: string;
  currentMonthKey: string;
  members: CrewMonthlyRankingMemberSeed[];
  mileageLogs?: CrewMonthlyRankingMileageLog[] | null;
  attendanceRecords?: AttendanceRecordLite[] | null;
  garminMemberIds?: Iterable<string>;
  rankingPrizes?: CrewRankingPrizes | null;
  rouletteEnabled?: Partial<CrewMonthlyRouletteFlags> | null;
  /** Sub-3 주자 member id — 「👑 Sub-3 vs 크루원」 카드용 (기준: lib/crew-sub3.ts) */
  sub3MemberIds?: Iterable<string> | null;
};

/**
 * 월간 랭킹 Payload 계산 — room/page.tsx 가 SSR 로 계산하던 것과 같은 식을 그대로 쓴다.
 *  · 마일리지: 크루원별 그 달 기록 합계(소수 1자리 반올림) · 달린 횟수
 *  · 출석: 이 크루(crew_id) · 승인 크루원 · 그 달 · attended 만 (aggregateCrewAttendance 가 한 번 더 확인)
 *  · 잘못된 monthKey 가 들어오면 currentMonthKey 로 안전 폴백
 */
export function buildCrewMonthlyRankingPayload(input: BuildCrewMonthlyRankingInput): CrewMonthlyRankingPayload {
  const monthKey = isMonthKey(input.monthKey) ? input.monthKey : input.currentMonthKey;
  const { start: monthStart, end: monthEnd } = monthRange(monthKey);
  const membersList = input.members ?? [];
  const memberIds = membersList.map((m) => m.id);

  const kmByMember = new Map<string, number>();
  const runsByMember = new Map<string, number>();
  for (const log of input.mileageLogs ?? []) {
    if (!log) continue;
    const km = Number(log.distance_km ?? 0);
    kmByMember.set(log.member_id, (kmByMember.get(log.member_id) ?? 0) + km);
    runsByMember.set(log.member_id, (runsByMember.get(log.member_id) ?? 0) + 1);
  }

  const attendanceByMember = aggregateCrewAttendance(input.attendanceRecords ?? [], {
    crewId: input.crewId,
    memberIds,
    start: monthStart,
    end: monthEnd,
  });

  const garminIds = new Set<string>();
  for (const id of input.garminMemberIds ?? []) garminIds.add(id);

  const sub3Ids = new Set<string>();
  for (const id of input.sub3MemberIds ?? []) {
    if (typeof id === "string" && id.length > 0) sub3Ids.add(id);
  }

  const rankingMembers: CrewRankingMember[] = membersList.map((m) => ({
    id: m.id,
    name: m.name,
    avatarUrl: m.avatarUrl ?? null,
    avatarFrame: m.avatarFrame ?? null,
    crewRole: m.crewRole ?? "member",
    monthlyKm: round1(kmByMember.get(m.id) ?? 0),
    runCount: runsByMember.get(m.id) ?? 0,
    attendanceCount: attendanceByMember.get(m.id) ?? 0,
    garminConnected: garminIds.has(m.id),
    sub3: m.sub3 === true || sub3Ids.has(m.id),
  }));

  const ranked = sortMileageRanking(rankingMembers);
  const attendanceRanking = rankAttendanceMembers(rankingMembers);
  const prizes = input.rankingPrizes ?? { mileage: null, attendance: null };

  return {
    monthKey,
    prevMonth: shiftMonth(monthKey, -1),
    nextMonth: shiftMonth(monthKey, 1),
    currentMonthKey: input.currentMonthKey,
    ranked,
    attendanceRanking,
    rankingPrizes: {
      mileage: typeof prizes.mileage === "string" ? prizes.mileage : null,
      attendance: typeof prizes.attendance === "string" ? prizes.attendance : null,
    },
    rouletteEnabled: {
      mileage: Boolean(input.rouletteEnabled?.mileage),
      attendance: Boolean(input.rouletteEnabled?.attendance),
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  API 접근 권한 — room/page.tsx 의 게이트와 같은 기준                           */
/* -------------------------------------------------------------------------- */

export type MonthlyRankingSessionLite = {
  member: {
    id: string;
    platform_role?: string | null;
  };
  crew: { id: string; approval_status?: string | null } | null;
  memberships?: {
    crewId: string;
    role?: string | null;
    joinStatus?: string | null;
  }[];
};

export type MonthlyRankingAccess =
  | { ok: true; viewerMemberId: string; crewRole: string; canManage: boolean }
  | { ok: false; status: 400 | 401 | 403 | 404; error: string };

/**
 * 로그인 세션 + 크루 행 → 월간 랭킹 API 접근 권한
 *  · 비로그인 → 401 · 크루 없음 → 404
 *  · 승인 대기 크루(활성 크루가 개설 승인 전) → 403 (페이지는 /home 으로 보낸다)
 *  · 이 크루의 승인된 크루원이 아님(비멤버 · 가입 승인 대기/거절 · 타 크루원) → 403 (플랫폼 총관리자 예외)
 *  · canManage: 크루장·운영진 또는 플랫폼 총관리자 (상품 입력/수정 버튼 자격)
 */
export function resolveMonthlyRankingAccess(
  session: MonthlyRankingSessionLite | null | undefined,
  crew: { id: string; approval_status?: string | null } | null | undefined,
): MonthlyRankingAccess {
  if (!session?.member?.id) return { ok: false, status: 401, error: "로그인이 필요합니다." };
  if (!crew?.id) return { ok: false, status: 404, error: "크루를 찾을 수 없습니다." };
  const platformAdmin = session.member.platform_role === "admin";
  const activeCrewPending =
    session.crew?.id === crew.id && (session.crew?.approval_status ?? "approved") !== "approved";
  if (activeCrewPending && !platformAdmin) {
    return { ok: false, status: 403, error: "승인된 크루에서만 랭킹을 볼 수 있습니다." };
  }
  const membership = (session.memberships ?? []).find((m) => m.crewId === crew.id) ?? null;
  const approved = membership && (membership.joinStatus ?? "approved") === "approved" ? membership : null;
  if (!approved && !platformAdmin) {
    return { ok: false, status: 403, error: "이 크루의 승인된 크루원만 랭킹을 볼 수 있습니다." };
  }
  const crewRole = approved?.role ?? "member";
  const canManage = crewRole === "owner" || crewRole === "manager" || platformAdmin;
  return { ok: true, viewerMemberId: session.member.id, crewRole, canManage };
}

/* -------------------------------------------------------------------------- */
/*  API 요청 주소 · 응답 검증                                                   */
/* -------------------------------------------------------------------------- */

export function monthlyRankingApiUrl(crewId: string, monthKey: string): string {
  return `/api/crews/${encodeURIComponent(crewId)}/monthly-ranking?month=${encodeURIComponent(monthKey)}`;
}

function normalizeRankedMember(raw: unknown): CrewRankingMember | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== "string" || typeof m.name !== "string") return null;
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    id: m.id,
    name: m.name,
    avatarUrl: typeof m.avatarUrl === "string" ? m.avatarUrl : null,
    avatarFrame: typeof m.avatarFrame === "string" ? m.avatarFrame : null,
    crewRole: typeof m.crewRole === "string" ? m.crewRole : "member",
    monthlyKm: num(m.monthlyKm),
    runCount: num(m.runCount),
    attendanceCount: num(m.attendanceCount),
    garminConnected: m.garminConnected === true,
    sub3: m.sub3 === true,
  };
}

function normalizeAttendanceEntry(raw: unknown): AttendanceRankingEntry<CrewRankingMember> | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const member = normalizeRankedMember(e.member);
  if (!member) return null;
  const rank = Number(e.rank);
  const attendanceCount = Number.isFinite(Number(e.attendanceCount))
    ? Number(e.attendanceCount)
    : member.attendanceCount;
  return {
    member,
    rank: Number.isFinite(rank) && rank > 0 ? rank : 1,
    attendanceCount,
  };
}

/**
 * `GET /api/crews/[id]/monthly-ranking` 응답 JSON → Payload.
 *  · { ok: true, ...payload } 가 아니거나 달 형식이 깨졌으면 null (호출부가 오류로 처리)
 *  · expectedMonth 를 주면 응답의 monthKey 가 그 달과 같을 때만 인정 (늦게 온 다른 달 응답 차단)
 *  · 목록 항목은 모양이 깨진 것만 걸러내고 나머지는 그대로 살린다
 */
export function parseCrewMonthlyRankingApiResponse(
  raw: unknown,
  expectedMonth?: string,
): CrewMonthlyRankingPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (body.ok !== true) return null;
  const monthKey = body.monthKey;
  if (!isMonthKey(monthKey)) return null;
  if (expectedMonth && monthKey !== expectedMonth) return null;
  const prevMonth = isMonthKey(body.prevMonth) ? body.prevMonth : shiftMonth(monthKey, -1);
  const nextMonth = isMonthKey(body.nextMonth) ? body.nextMonth : shiftMonth(monthKey, 1);
  const currentMonthKey = isMonthKey(body.currentMonthKey) ? body.currentMonthKey : monthKey;

  const ranked = (Array.isArray(body.ranked) ? body.ranked : [])
    .map(normalizeRankedMember)
    .filter((m): m is CrewRankingMember => m !== null);
  const attendanceRanking = (Array.isArray(body.attendanceRanking) ? body.attendanceRanking : [])
    .map(normalizeAttendanceEntry)
    .filter((e): e is AttendanceRankingEntry<CrewRankingMember> => e !== null);

  const prizesRaw = body.rankingPrizes && typeof body.rankingPrizes === "object" ? (body.rankingPrizes as Record<string, unknown>) : {};
  const rouletteRaw = body.rouletteEnabled && typeof body.rouletteEnabled === "object" ? (body.rouletteEnabled as Record<string, unknown>) : {};

  return {
    monthKey,
    prevMonth,
    nextMonth,
    currentMonthKey,
    ranked,
    attendanceRanking,
    rankingPrizes: {
      mileage: typeof prizesRaw.mileage === "string" ? prizesRaw.mileage : null,
      attendance: typeof prizesRaw.attendance === "string" ? prizesRaw.attendance : null,
    },
    rouletteEnabled: {
      mileage: rouletteRaw.mileage === true,
      attendance: rouletteRaw.attendance === true,
    },
  };
}

/** 달 전환 API 호출 — 실패(비 2xx · 깨진 응답)는 Error 로 던진다 */
export async function fetchCrewMonthlyRankingPayload(
  crewId: string,
  monthKey: string,
  signal?: AbortSignal,
): Promise<CrewMonthlyRankingPayload> {
  const res = await fetch(monthlyRankingApiUrl(crewId, monthKey), {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const serverError =
      data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : null;
    throw new Error(serverError ?? `HTTP ${res.status}`);
  }
  const payload = parseCrewMonthlyRankingApiResponse(data, monthKey);
  if (!payload) throw new Error("월간 랭킹 응답 형식이 올바르지 않습니다.");
  return payload;
}

/* -------------------------------------------------------------------------- */
/*  인메모리 캐시 (클라이언트) — 한 번 본 달은 0ms 로 즉시 전환                    */
/* -------------------------------------------------------------------------- */

export const MONTHLY_RANKING_CACHE_LIMIT = 12;

export type CrewMonthlyRankingCache = {
  get(monthKey: string): CrewMonthlyRankingPayload | undefined;
  set(payload: CrewMonthlyRankingPayload): void;
  has(monthKey: string): boolean;
  delete(monthKey: string): boolean;
  clear(): void;
  keys(): string[];
  readonly size: number;
};

/**
 * 달별 Payload LRU 캐시 — 최근에 본 달을 뒤로 옮기고, 상한을 넘으면 가장 오래 안 본 달부터 버린다.
 *  · prefetch 로 미리 받아 둔 달도 여기 들어가 ◀ ▶ 첫 클릭이 즉시 전환된다.
 */
export function createCrewMonthlyRankingCache(
  initial?: CrewMonthlyRankingPayload | null,
  limit: number = MONTHLY_RANKING_CACHE_LIMIT,
): CrewMonthlyRankingCache {
  const store = new Map<string, CrewMonthlyRankingPayload>();
  const max = Math.max(1, Math.floor(limit));
  const cache: CrewMonthlyRankingCache = {
    get(monthKey) {
      const found = store.get(monthKey);
      if (found) {
        store.delete(monthKey);
        store.set(monthKey, found);
      }
      return found;
    },
    set(payload) {
      if (!payload || !isMonthKey(payload.monthKey)) return;
      if (store.has(payload.monthKey)) store.delete(payload.monthKey);
      store.set(payload.monthKey, payload);
      while (store.size > max) {
        const oldest = store.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
    },
    has(monthKey) {
      return store.has(monthKey);
    },
    delete(monthKey) {
      return store.delete(monthKey);
    },
    clear() {
      store.clear();
    },
    keys() {
      return Array.from(store.keys());
    },
    get size() {
      return store.size;
    },
  };
  if (initial) cache.set(initial);
  return cache;
}

/**
 * 달과 무관한 크루 설정(이달의 상품 · 룰렛 사용 여부)을 캐시의 모든 달에 맞춘다.
 *  · 상품 저장 → router.refresh() 로 새 SSR 값이 오거나, 다른 달을 다시 받아 최신 설정을 얻었을 때
 *    캐시에 남아 있던 다른 달이 옛 상품·룰렛 문구를 보여 주지 않게 한다.
 *  · 바꿀 달이 없으면 아무것도 다시 쓰지 않는다 (LRU 순서 유지).
 */
export function syncCrewMonthlyRankingSharedSettings(
  cache: CrewMonthlyRankingCache,
  source: CrewMonthlyRankingPayload,
): void {
  if (!source) return;
  for (const key of cache.keys()) {
    const entry = cache.get(key);
    if (!entry) continue;
    const samePrizes =
      entry.rankingPrizes.mileage === source.rankingPrizes.mileage &&
      entry.rankingPrizes.attendance === source.rankingPrizes.attendance;
    const sameRoulette =
      entry.rouletteEnabled.mileage === source.rouletteEnabled.mileage &&
      entry.rouletteEnabled.attendance === source.rouletteEnabled.attendance;
    if (samePrizes && sameRoulette) continue;
    cache.set({
      ...entry,
      rankingPrizes: { ...source.rankingPrizes },
      rouletteEnabled: { ...source.rouletteEnabled },
    });
  }
}

/** 백그라운드 프리페치 대상 — 이전 달과, 이번 달을 넘지 않는 선에서 다음 달 */
export function monthlyRankingNeighborMonths(monthKey: string, currentMonthKey: string): string[] {
  if (!isMonthKey(monthKey)) return [];
  const prev = shiftMonth(monthKey, -1);
  const next = shiftMonth(monthKey, 1);
  return next <= currentMonthKey ? [prev, next] : [prev];
}
