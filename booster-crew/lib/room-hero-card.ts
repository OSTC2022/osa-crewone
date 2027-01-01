/**
 * 크루방 MY CREW CARD 하단 3장 슬라이드(마일리지 · 출석 · 크루 메인 대회)용 — 순수 집계/정리 로직
 *  · DB · 브라우저에 의존하지 않는다 — 서버 로더(lib/room-hero.ts)와 단위 테스트가 같은 함수를 쓴다.
 *  · 가짜 수치 금지: 이번 달(KST) crew_attendance_records(status=attended) 실제 행만 집계하고,
 *    대회는 크루가 ⭐ 상단 고정한(crew_pinned_marathons) 실제 대회 중 오늘 이후·취소/숨김 아닌 것만 고른다.
 */
import { diffDateKeys, todayKstDateKey, weekdayOfDateKey } from "@/lib/kst";

export type RoomAttendanceRecordLite = {
  member_id: string | null;
  attended_date?: string | null;
};

export type RoomMonthlyAttendanceSummary = {
  /** 이번 달(KST) 정기런 출석 인정 총 횟수 (중복 행 포함 합계 — 헤더 「이달 출석」 지표와 같은 기준) */
  count: number;
  /** 이번 달에 한 번 이상 출석한 고유 크루원 수 */
  memberCount: number;
  /** 참여 크루원 비율(0~100, 크루원 수 기준 반올림) */
  ratePct: number;
};

/**
 * 이번 달 출석 집계 — attended_date 가 [monthStart, monthEnd] 안인 행만 센다.
 *  · crewMemberCount 는 승인 크루원 수 (0 이면 ratePct 는 0)
 */
export function summarizeMonthlyAttendance(
  rows: readonly RoomAttendanceRecordLite[],
  monthStart: string,
  monthEnd: string,
  crewMemberCount: number,
): RoomMonthlyAttendanceSummary {
  let count = 0;
  const members = new Set<string>();
  for (const row of rows) {
    const dateKey = String(row?.attended_date ?? "").slice(0, 10);
    if (!dateKey || dateKey < monthStart || dateKey > monthEnd) continue;
    count += 1;
    if (row.member_id) members.add(row.member_id);
  }
  const total = Number.isFinite(crewMemberCount) && crewMemberCount > 0 ? Math.trunc(crewMemberCount) : 0;
  const ratePct = total > 0 ? Math.min(100, Math.round((members.size / total) * 100)) : 0;
  return { count, memberCount: members.size, ratePct };
}

export type RoomMainRaceRow = {
  id: string;
  title?: string | null;
  event_date?: string | null;
  location_label?: string | null;
  status?: string | null;
  is_hidden?: boolean | null;
};

export type RoomMainRace = {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  eventDate: string;
  /** MM.DD */
  dateShort: string;
  /** 일·월·화 … */
  weekdayLabel: string;
  daysUntil: number;
  /** D-DAY · D-3 */
  ddayLabel: string;
  locationLabel: string | null;
};

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/**
 * 크루 메인 대회 목록 — 크루가 상단 고정한 대회 행 중
 *  · 숨김(is_hidden) · 취소(status=cancelled) · 제목 없음 · 날짜 없음 제외
 *  · 오늘(todayKey) 이후 대회만 날짜 오름차순으로 최대 limit 개
 *  · 오늘 대회는 daysUntil 0 → "D-DAY"
 */
export function pickUpcomingMainRaces(
  rows: readonly RoomMainRaceRow[],
  todayKey: string,
  limit: number = 3,
): RoomMainRace[] {
  const max = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : 0;
  if (max === 0) return [];
  const out: { race: RoomMainRace; sortDate: string }[] = [];
  for (const row of rows) {
    if (!row || row.is_hidden === true) continue;
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    if (String(row.status ?? "").toLowerCase() === "cancelled") continue;
    const eventDate = String(row.event_date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) continue;
    const daysUntil = diffDateKeys(todayKey, eventDate);
    if (daysUntil < 0) continue;
    const [, mm, dd] = eventDate.split("-");
    const location = String(row.location_label ?? "").trim() || null;
    out.push({
      sortDate: eventDate,
      race: {
        id: row.id,
        title,
        eventDate,
        dateShort: `${mm}.${dd}`,
        weekdayLabel: WEEKDAY_LABELS[weekdayOfDateKey(eventDate)] ?? "",
        daysUntil,
        ddayLabel: daysUntil === 0 ? "D-DAY" : `D-${daysUntil}`,
        locationLabel: location,
      },
    });
  }
  out.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.race.title.localeCompare(b.race.title, "ko"));
  return out.slice(0, max).map((item) => item.race);
}

/** 이번 달(KST) 1일~말일 키 — 오늘 날짜 키에서 계산 */
export function monthRangeKeys(todayKey: string = todayKstDateKey()): { monthStart: string; monthEnd: string; monthKey: string } {
  const monthKey = todayKey.slice(0, 7);
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { monthKey, monthStart: `${monthKey}-01`, monthEnd: `${monthKey}-${String(lastDay).padStart(2, "0")}` };
}
