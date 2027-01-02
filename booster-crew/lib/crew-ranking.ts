/**
 * 크루방 메인(월간 랭킹) — 마일리지 랭킹 ↔ 출석 랭킹 카드 · 이달의 상품 순수 로직
 *
 *  · 출석 랭킹: crew_attendance_records 중 (이 크루 crew_id · 이 크루 승인 크루원 · 기간 내 · status='attended')만 집계
 *      → 다른 크루 기록·탈퇴 크루원·기간 밖 기록은 절대 섞이지 않는다 (크루별 격리)
 *  · 상품: 새 테이블·SQL 없이 기존 플랫폼 설정 테이블(crew_site_settings · key/value JSONB)에
 *      key = `crew_ranking_prizes:<crewId>` · value = { mileage, attendance } 로 크루별 독립 저장
 *  · 이 파일은 서버 컴포넌트·클라이언트 컴포넌트·단위 테스트가 함께 쓰는 순수 모듈 (DB·next import 금지)
 */

export const RANKING_PRIZE_MAX_LEN = 100;
export const RANKING_PRIZE_SETTING_KEY_PREFIX = "crew_ranking_prizes:";

export type RankingKind = "mileage" | "attendance";

export type CrewRankingPrizes = {
  /** 🎁 이달의 마일리지 상품 문구 — null 이면 미등록 */
  mileage: string | null;
  /** 🎁 이달의 출석 상품 문구 — null 이면 미등록 */
  attendance: string | null;
};

export const EMPTY_CREW_RANKING_PRIZES: CrewRankingPrizes = { mileage: null, attendance: null };

export function isRankingKind(value: unknown): value is RankingKind {
  return value === "mileage" || value === "attendance";
}

/** crew_site_settings 에 저장하는 이 크루 전용 키 — 크루가 다르면 키도 달라 서로 덮어쓰지 않는다 */
export function rankingPrizeSettingKey(crewId: string): string {
  return `${RANKING_PRIZE_SETTING_KEY_PREFIX}${String(crewId ?? "").trim()}`;
}

/** 저장·표시용 상품 문구 정리 — 줄바꿈·연속 공백을 한 칸으로, 앞뒤 공백 제거, 빈 값은 null, 최대 길이로 자름 */
export function sanitizeRankingPrizeText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > RANKING_PRIZE_MAX_LEN ? text.slice(0, RANKING_PRIZE_MAX_LEN).trim() : text;
}

export type RankingPrizeValidation =
  | { ok: true; kind: RankingKind; text: string | null }
  | { ok: false; error: string };

/**
 * 상품 입력 검증 (API · 클라이언트 공용)
 *  · kind: "mileage" | "attendance" 만 허용
 *  · text: 빈 문자열·공백·null → 삭제(null) · 최대 100자 · 문자열이 아니면 거절
 */
export function validateRankingPrizeInput(kindInput: unknown, textInput: unknown): RankingPrizeValidation {
  if (!isRankingKind(kindInput)) return { ok: false, error: "상품 종류를 확인해 주세요." };
  if (textInput === null || textInput === undefined) return { ok: true, kind: kindInput, text: null };
  if (typeof textInput !== "string") return { ok: false, error: "상품 문구를 확인해 주세요." };
  const text = textInput.replace(/\s+/g, " ").trim();
  if (text.length > RANKING_PRIZE_MAX_LEN) {
    return { ok: false, error: `상품 문구는 ${RANKING_PRIZE_MAX_LEN}자 이내로 입력해 주세요.` };
  }
  return { ok: true, kind: kindInput, text: text.length > 0 ? text : null };
}

/** DB(crew_site_settings.value)에 저장된 값 → 정규화된 상품. 어떤 모양이 와도 throw 없이 빈 값으로 안전 처리 */
export function parseCrewRankingPrizes(value: unknown): CrewRankingPrizes {
  let source: unknown = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return { ...EMPTY_CREW_RANKING_PRIZES };
  }
  const rec = source as Record<string, unknown>;
  return {
    mileage: sanitizeRankingPrizeText(rec.mileage),
    attendance: sanitizeRankingPrizeText(rec.attendance),
  };
}

/** crew_site_settings.value 로 저장할 JSON 값 */
export function crewRankingPrizesValue(prizes: CrewRankingPrizes): { mileage: string | null; attendance: string | null } {
  return {
    mileage: sanitizeRankingPrizeText(prizes.mileage),
    attendance: sanitizeRankingPrizeText(prizes.attendance),
  };
}

/** 한쪽 상품만 바꾼 새 값 (반대쪽 상품은 그대로 유지) — 원본 불변 */
export function applyRankingPrize(
  prizes: CrewRankingPrizes,
  kind: RankingKind,
  text: string | null,
): CrewRankingPrizes {
  return {
    mileage: kind === "mileage" ? text : prizes.mileage,
    attendance: kind === "attendance" ? text : prizes.attendance,
  };
}

/* -------------------------------------------------------------------------- */
/*  랭킹 멤버 · 출석 집계                                                       */
/* -------------------------------------------------------------------------- */

export type CrewRankingMember = {
  id: string;
  name: string;
  avatarUrl: string | null;
  avatarFrame?: string | null;
  crewRole: string;
  /** 이번 달 인정 마일리지 (km, 소수 1자리) */
  monthlyKm: number;
  /** 이번 달 러닝 기록 횟수 */
  runCount: number;
  /** 이번 달 정기런 출석 인정 횟수 */
  attendanceCount: number;
  garminConnected: boolean;
  /** Sub-3 주자(풀코스 PB/공식 기록 3:00:00 미만) — 「Sub-3 vs 크루원」 카드용 (기준: lib/crew-sub3.ts) */
  sub3?: boolean;
};

export type AttendanceRecordLite = {
  crew_id?: string | null;
  member_id: string;
  status?: string | null;
  attended_date?: string | null;
};

/**
 * 출석 기록 → 크루원별 출석 횟수 Map
 *  · crew_id 가 이 크루와 같은 기록만
 *  · status === "attended" 만
 *  · 이 크루 승인 크루원(memberIds)만
 *  · attended_date 가 start ~ end (YYYY-MM-DD, 양끝 포함) 안만
 */
export function aggregateCrewAttendance(
  records: AttendanceRecordLite[],
  opts: { crewId: string; memberIds: Iterable<string>; start: string; end: string },
): Map<string, number> {
  const counts = new Map<string, number>();
  const crewId = String(opts.crewId ?? "").trim();
  if (!crewId) return counts;
  const memberSet = new Set<string>();
  for (const id of opts.memberIds) memberSet.add(String(id));
  const start = String(opts.start ?? "").slice(0, 10);
  const end = String(opts.end ?? "").slice(0, 10);
  if (!start || !end) return counts;
  for (const record of records ?? []) {
    if (!record) continue;
    if (String(record.crew_id ?? "") !== crewId) continue;
    if (String(record.status ?? "") !== "attended") continue;
    const memberId = String(record.member_id ?? "");
    if (!memberSet.has(memberId)) continue;
    const dateKey = String(record.attended_date ?? "").slice(0, 10);
    if (!dateKey || dateKey < start || dateKey > end) continue;
    counts.set(memberId, (counts.get(memberId) ?? 0) + 1);
  }
  return counts;
}

/** 마일리지 랭킹 정렬 — 월간 km ↓ · 달린 횟수 ↓ · 출석 ↓ · 이름 가나다 (기존 크루방 랭킹과 같은 기준) */
export function sortMileageRanking<T extends CrewRankingMember>(members: T[]): T[] {
  return [...members].sort(
    (a, b) =>
      b.monthlyKm - a.monthlyKm ||
      b.runCount - a.runCount ||
      b.attendanceCount - a.attendanceCount ||
      a.name.localeCompare(b.name, "ko"),
  );
}

export type AttendanceRankingEntry<T extends CrewRankingMember = CrewRankingMember> = {
  member: T;
  /** 공동 순위(1, 2, 2, 4 …) — 같은 출석 횟수는 같은 순위 */
  rank: number;
  attendanceCount: number;
};

/**
 * 출석 랭킹 — 출석 1회 이상인 크루원만
 *  · 정렬: 출석 횟수 ↓ · (동점) 월간 km ↓ · 달린 횟수 ↓ · 이름 가나다
 *  · 순위: 같은 출석 횟수는 공동 순위 (1, 2, 2, 4 …)
 */
export function rankAttendanceMembers<T extends CrewRankingMember>(members: T[]): AttendanceRankingEntry<T>[] {
  const sorted = (members ?? [])
    .filter((m) => m.attendanceCount > 0)
    .sort(
      (a, b) =>
        b.attendanceCount - a.attendanceCount ||
        b.monthlyKm - a.monthlyKm ||
        b.runCount - a.runCount ||
        a.name.localeCompare(b.name, "ko"),
    );
  const out: AttendanceRankingEntry<T>[] = [];
  let prevCount = -1;
  let prevRank = 0;
  sorted.forEach((member, idx) => {
    const rank = member.attendanceCount === prevCount ? prevRank : idx + 1;
    prevCount = member.attendanceCount;
    prevRank = rank;
    out.push({ member, rank, attendanceCount: member.attendanceCount });
  });
  return out;
}
