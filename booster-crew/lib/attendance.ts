/**
 * 출석체크 탭 — 월별/분기별 기간 계산 (KST 날짜 키 기준, 순수 함수)
 */
export type AttendanceMode = "month" | "quarter";

export type AttendancePeriod = {
  mode: AttendanceMode;
  /** 정규화된 기간 키 — 월별 YYYY-MM · 분기별 YYYY-Qn */
  key: string;
  label: string;
  /** 기간 시작일 (YYYY-MM-DD) */
  start: string;
  /** 기간 종료일 (YYYY-MM-DD) */
  end: string;
  prevKey: string;
  nextKey: string;
  canNext: boolean;
  /** 기간 모드를 바꿀 때 이어서 볼 기간 키 (월→그 달의 분기, 분기→분기 중간 달) */
  otherModeKey: string;
  year: number;
  month?: number;
  quarter?: number;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthRange(year: number, month: number): { start: string; end: string } {
  return {
    start: `${year}-${pad2(month)}-01`,
    end: `${year}-${pad2(month)}-${pad2(lastDayOfMonth(year, month))}`,
  };
}

function quarterOfMonth(month: number): number {
  return Math.floor((month - 1) / 3) + 1;
}

function quarterRange(year: number, quarter: number): { start: string; end: string } {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = quarter * 3;
  return {
    start: `${year}-${pad2(startMonth)}-01`,
    end: `${year}-${pad2(endMonth)}-${pad2(lastDayOfMonth(year, endMonth))}`,
  };
}

function quarterKey(year: number, quarter: number): string {
  return `${year}-Q${quarter}`;
}

function currentMonthKey(todayKey: string): string {
  return todayKey.slice(0, 7);
}

function currentQuarterKey(todayKey: string): string {
  const [y, m] = todayKey.split("-").map(Number);
  return quarterKey(y, quarterOfMonth(m));
}

export function resolveAttendancePeriod(
  modeInput: string | undefined,
  rawKey: string | undefined,
  todayKey: string,
): AttendancePeriod {
  const mode: AttendanceMode = modeInput === "quarter" ? "quarter" : "month";
  const currentMonth = currentMonthKey(todayKey);
  const currentQuarter = currentQuarterKey(todayKey);

  if (mode === "quarter") {
    const m = (rawKey ?? "").match(/^(\d{4})-Q([1-4])$/);
    const key = m ? `${m[1]}-Q${m[2]}` : currentQuarter;
    const [yStr, qStr] = key.split("-Q");
    const year = Number(yStr);
    const quarter = Number(qStr);
    const { start, end } = quarterRange(year, quarter);
    const prevYear = quarter === 1 ? year - 1 : year;
    const prevQuarter = quarter === 1 ? 4 : quarter - 1;
    const nextYear = quarter === 4 ? year + 1 : year;
    const nextQuarter = quarter === 4 ? 1 : quarter + 1;
    const nextKey = quarterKey(nextYear, nextQuarter);
    const startMonth = (quarter - 1) * 3 + 1;
    return {
      mode,
      key,
      label: `${year}년 ${quarter}분기`,
      start,
      end,
      prevKey: quarterKey(prevYear, prevQuarter),
      nextKey,
      canNext: nextKey <= currentQuarter,
      otherModeKey: `${year}-${pad2(startMonth + 1)}`,
      year,
      quarter,
    };
  }

  const m = (rawKey ?? "").match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  const key = m ? `${m[1]}-${m[2]}` : currentMonth;
  const [yStr, mStr] = key.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const { start, end } = monthRange(year, month);
  const prevDate = new Date(Date.UTC(year, month - 2, 1));
  const nextDate = new Date(Date.UTC(year, month, 1));
  const prevKey = `${prevDate.getUTCFullYear()}-${pad2(prevDate.getUTCMonth() + 1)}`;
  const nextKey = `${nextDate.getUTCFullYear()}-${pad2(nextDate.getUTCMonth() + 1)}`;
  return {
    mode,
    key,
    label: `${year}년 ${month}월`,
    start,
    end,
    prevKey,
    nextKey,
    canNext: nextKey <= currentMonth,
    otherModeKey: quarterKey(year, quarterOfMonth(month)),
    year,
    month,
  };
}

export function isDateKeyInRange(dateKey: string, start: string, end: string): boolean {
  const d = (dateKey ?? "").slice(0, 10);
  return d >= start && d <= end;
}

/** 탭에서 쓰는 짧은 날짜 라벨 — 예) 12/22 (화) */
export function attendanceDateLabel(dateKey: string, locale?: string | null): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wk = (locale === "en" ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["일", "월", "화", "수", "목", "금", "토"])[
    dt.getUTCDay()
  ];
  return `${m}/${d} (${wk})`;
}

/** 날짜 키(YYYY-MM-DD) 더하기 — 출석 날짜 선택기 ◀ ▶ 이동용 (UTC 정오 기준 시프트) */
export function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = (dateKey ?? "").slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/* ─────────────────────────── 기간 출석 통계 · 출석률 ─────────────────────────── */

export type AttendanceStatsMember = {
  id: string;
  name: string;
  role: string;
  avatarUrl: string | null;
};

export type AttendanceStatsRun = {
  id: string;
  schedule_date: string;
};

export type AttendanceStatsRecord = {
  schedule_id: string;
  member_id: string;
  attended_date?: string | null;
  status?: string | null;
  crew_id?: string | null;
};

export type AttendanceStatsRow = {
  id: string;
  name: string;
  role: string;
  avatarUrl: string | null;
  attended: number;
  total: number;
  rate: number;
  lastAttended: string | null;
};

export type AttendancePeriodStats = {
  rows: AttendanceStatsRow[];
  /** 이 기간의 정기런 횟수 */
  regularRunCount: number;
  totalAttendance: number;
  avgRate: number;
  topAttender: { name: string; count: number } | null;
};

/**
 * 기간(월/분기) 출석 통계 계산 — 출석체크 탭 대시보드 · 단위 테스트 공용 순수 함수.
 *  · crew_attendance_records(status='attended') 중 '이 기간의 정기런 일정(schedule_id)'에 연결된 기록만 센다.
 *    → 참여 신청 자동 출석(rsvp) · 운영진 수동 출석(manual) 모두 같은 레코드라 즉시 함께 반영된다.
 *  · crew_id 가 주어지면 같은 크루 기록만, status 가 있으면 'attended' 만.
 *  · 출석률(rate) = 그 기간 출석 인정 횟수 ÷ 그 기간 정기런 횟수 (%).
 */
export function buildAttendancePeriodStats(input: {
  members: AttendanceStatsMember[];
  runs: AttendanceStatsRun[];
  records: AttendanceStatsRecord[];
  crewId?: string | null;
  period: { start: string; end: string };
}): AttendancePeriodStats {
  const members = input.members ?? [];
  const crewId = String(input.crewId ?? "").trim();
  const runIds = new Set(
    (input.runs ?? []).map((r) => String(r.id ?? "")).filter(Boolean),
  );
  const memberIds = new Set(members.map((m) => String(m.id)));
  const attendedCountByMember = new Map<string, number>();
  const lastAttendedByMember = new Map<string, string>();
  for (const row of input.records ?? []) {
    if (!row) continue;
    if (crewId && String(row.crew_id ?? "") !== crewId) continue;
    if (row.status !== undefined && row.status !== null && String(row.status) !== "attended") continue;
    const scheduleId = String(row.schedule_id ?? "");
    if (!runIds.has(scheduleId)) continue;
    const memberId = String(row.member_id ?? "");
    if (!memberIds.has(memberId)) continue;
    attendedCountByMember.set(memberId, (attendedCountByMember.get(memberId) ?? 0) + 1);
    const d = String(row.attended_date ?? "").slice(0, 10);
    if (d && isDateKeyInRange(d, input.period.start, input.period.end)) {
      const prev = lastAttendedByMember.get(memberId);
      if (!prev || d > prev) lastAttendedByMember.set(memberId, d);
    }
  }
  const regularRunCount = runIds.size;
  const rows: AttendanceStatsRow[] = members.map((m) => {
    const attended = attendedCountByMember.get(m.id) ?? 0;
    return {
      id: m.id,
      name: m.name,
      role: m.role,
      avatarUrl: m.avatarUrl,
      attended,
      total: regularRunCount,
      rate: regularRunCount > 0 ? Math.round((attended / regularRunCount) * 100) : 0,
      lastAttended: lastAttendedByMember.get(m.id) ?? null,
    };
  });
  const totalAttendance = rows.reduce((sum, r) => sum + r.attended, 0);
  const avgRate =
    regularRunCount > 0 && members.length > 0
      ? Math.round((totalAttendance / (regularRunCount * members.length)) * 100)
      : 0;
  const topRow = [...rows].sort((a, b) => b.attended - a.attended || a.name.localeCompare(b.name, "ko"))[0] ?? null;
  const topAttender = topRow && topRow.attended > 0 ? { name: topRow.name, count: topRow.attended } : null;
  return { rows, regularRunCount, totalAttendance, avgRate, topAttender };
}
