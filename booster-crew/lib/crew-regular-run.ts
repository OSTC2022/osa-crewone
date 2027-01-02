/**
 * 크루원(CrewOne) — 매주 정기런 고정(주간 반복) 공용 순수 로직 (클라이언트·서버 공용)
 *
 *  · 저장 위치: crew_site_settings key = "crew_regular_run_schedule:<crewId>" (value = JSON)
 *      → 새 테이블·마이그레이션 없이 크루별로 격리 저장한다 (크루 id 가 key 에 들어간다).
 *  · 설계: DB 에 매주 행을 복제하지 않고 **조회 시점(가상 전개 / projection)** 으로 매주 계산해 보여 준다.
 *      - 고정 요일(weekdays[]) · 기본 시간(time) · 장소(location) · 정기런 이름(title) · 메모(memo)
 *      - "매주 같은 훈련 반복"(repeatTraining) 이 켜져 있으면 훈련 내용/거리/페이스도 매주 똑같이 채운다
 *      - 그 주 하루만 "이번 주 휴런" 은 skippedDates[] 에 날짜를 넣어 건너뛴다
 *      - 그 주만 운영진이 직접 고친 날은 crew_training_days 의 실제 행이 생기고, 그 날짜는 실제 행이 우선한다
 *  · 주간 훈련표(loadTrainingWeekBundle) · 크루 캘린더(loadCrewCalendarMonth) · 크루 카드 D-Day 가
 *    모두 이 모듈의 같은 규칙(decideRegularRunDay)을 쓴다.
 */
import { addDaysToDateKey, diffDateKeys, isDateKey, weekdayOfDateKey } from "./kst";
import {
  TRAINING_WEEKDAY_LABELS,
  TRAINING_WEEKDAY_LABELS_EN,
  addDays,
  normalizeTrainingTime,
  serializeTrainingTimes,
  type TrainingWeekday,
} from "./training-shared";

/** crew_site_settings key 접두사 — key = `${prefix}${crewId}` 로 크루별 격리 */
export const CREW_REGULAR_RUN_SETTING_PREFIX = "crew_regular_run_schedule:";

export const CREW_REGULAR_RUN_DEFAULT_TITLE = "정기런";
export const CREW_REGULAR_RUN_TITLE_MAX = 40;
export const CREW_REGULAR_RUN_LOCATION_MAX = 80;
export const CREW_REGULAR_RUN_MEMO_MAX = 200;
export const CREW_REGULAR_RUN_SUMMARY_MAX = 600;
export const CREW_REGULAR_RUN_DISTANCE_MAX = 40;
export const CREW_REGULAR_RUN_PACE_MAX = 40;
export const CREW_REGULAR_RUN_MAP_MAX = 500;

export function crewRegularRunSettingKey(crewId: string): string {
  return `${CREW_REGULAR_RUN_SETTING_PREFIX}${String(crewId ?? "").trim()}`;
}

export type CrewRegularRunSchedule = {
  /** 매주 정기런 자동 표시 ON/OFF */
  enabled: boolean;
  /** 고정 요일 — 0=월 … 6=일 (주간 훈련표 weekday 와 같은 번호) */
  weekdays: TrainingWeekday[];
  /** 기본 시작 시간 HH:MM (선택) */
  time: string | null;
  /** 기본 장소 (선택) */
  location: string;
  /** 장소 지도/주소 링크 (선택 · https://...) */
  mapUrl: string;
  /** 정기런 이름 (비우면 "정기런") */
  title: string;
  /** 정기런 메모 (선택) */
  memo: string;
  /** 매주 같은 훈련 반복 — 켜면 아래 훈련 프로그램(내용·거리·페이스)도 매주 똑같이 채워진다 */
  repeatTraining: boolean;
  /** 훈련 내용 (훈련 구성) */
  trainingSummary: string;
  /** 목표 거리 (예: 10km) */
  targetDistance: string;
  /** 목표 페이스 (예: 5'30"/km) */
  targetPace: string;
  /** 이번 주만 휴런 — 이 날짜들에는 매주 정기런을 건너뛴다 (YYYY-MM-DD) */
  skippedDates: string[];
  /** 참여 신청 때 처음 만들어진(자동 채움) 실제 행 날짜 — 설정을 바꾸면 이 날짜의 행을 새 기본값으로 맞춘다 */
  autoCreatedDates: string[];
};

export const EMPTY_CREW_REGULAR_RUN_SCHEDULE: CrewRegularRunSchedule = {
  enabled: false,
  weekdays: [],
  time: null,
  location: "",
  mapUrl: "",
  title: "",
  memo: "",
  repeatTraining: false,
  trainingSummary: "",
  targetDistance: "",
  targetPace: "",
  skippedDates: [],
  autoCreatedDates: [],
};

function asRecord(raw: unknown): Record<string, unknown> | null {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function clampText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, max);
}

/** 요일 번호 배열 정리 — 0~6 정수만, 중복 제거, 월→일 순 정렬 */
export function parseRegularRunWeekdays(raw: unknown): TrainingWeekday[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const item of raw) {
    const n = typeof item === "string" ? Number(item) : item;
    if (typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 6) set.add(n);
  }
  return [...set].sort((a, b) => a - b) as TrainingWeekday[];
}

function isValidCalendarDate(key: string): boolean {
  if (!isDateKey(key)) return false;
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseDateList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const key = item.trim().slice(0, 10);
    if (isValidCalendarDate(key)) set.add(key);
  }
  return [...set].sort();
}

/** 저장된 값(JSONB · JSON 문자열 · 알 수 없는 값) → 안전한 정규화 설정 */
export function normalizeCrewRegularRunSetting(raw: unknown): CrewRegularRunSchedule {
  const rec = asRecord(raw);
  if (!rec) return { ...EMPTY_CREW_REGULAR_RUN_SCHEDULE, weekdays: [], skippedDates: [], autoCreatedDates: [] };
  const weekdays = parseRegularRunWeekdays(rec.weekdays);
  const time = normalizeTrainingTime(typeof rec.time === "string" ? rec.time : null);
  return {
    enabled: rec.enabled === true,
    weekdays,
    time,
    location: clampText(rec.location, CREW_REGULAR_RUN_LOCATION_MAX),
    mapUrl: clampText(rec.mapUrl ?? rec.map_url, CREW_REGULAR_RUN_MAP_MAX),
    title: clampText(rec.title, CREW_REGULAR_RUN_TITLE_MAX),
    memo: clampText(rec.memo, CREW_REGULAR_RUN_MEMO_MAX),
    repeatTraining: rec.repeatTraining === true,
    trainingSummary: clampText(rec.trainingSummary, CREW_REGULAR_RUN_SUMMARY_MAX),
    targetDistance: clampText(rec.targetDistance, CREW_REGULAR_RUN_DISTANCE_MAX),
    targetPace: clampText(rec.targetPace, CREW_REGULAR_RUN_PACE_MAX),
    skippedDates: parseDateList(rec.skippedDates),
    autoCreatedDates: parseDateList(rec.autoCreatedDates),
  };
}

/** 저장용 값 — 내부 관리 필드(autoCreatedDates)까지 그대로 JSON 으로 보관 */
export function crewRegularRunSettingValue(schedule: CrewRegularRunSchedule): Record<string, unknown> {
  return {
    enabled: schedule.enabled,
    weekdays: schedule.weekdays,
    time: schedule.time,
    location: schedule.location,
    mapUrl: schedule.mapUrl,
    title: schedule.title,
    memo: schedule.memo,
    repeatTraining: schedule.repeatTraining,
    trainingSummary: schedule.trainingSummary,
    targetDistance: schedule.targetDistance,
    targetPace: schedule.targetPace,
    skippedDates: schedule.skippedDates,
    autoCreatedDates: schedule.autoCreatedDates,
  };
}

/** 매주 정기런이 실제로 켜져 있는지 (ON + 요일 1개 이상) */
export function hasRecurringRegularRun(schedule: CrewRegularRunSchedule | null | undefined): boolean {
  return Boolean(schedule && schedule.enabled && schedule.weekdays.length > 0);
}

/** YYYY-MM-DD → 주간 훈련표 요일 번호 (0=월 … 6=일) */
export function trainingWeekdayOfDateKey(dateKey: string): TrainingWeekday {
  const sunFirst = weekdayOfDateKey(dateKey); // 0=일 … 6=토
  return ((sunFirst + 6) % 7) as TrainingWeekday;
}

export function isRegularRunWeekday(schedule: CrewRegularRunSchedule, weekday: number): boolean {
  return schedule.weekdays.includes(weekday as TrainingWeekday);
}

export function isRegularRunSkippedOn(schedule: CrewRegularRunSchedule, dateKey: string): boolean {
  return schedule.skippedDates.includes(dateKey);
}

/** 이 날짜에 매주 정기런이 잡혀 있는지 (ON · 요일 포함 · 휴런 아님) */
export function isRegularRunScheduledOn(schedule: CrewRegularRunSchedule | null | undefined, dateKey: string): boolean {
  if (!hasRecurringRegularRun(schedule)) return false;
  if (!isDateKey(dateKey)) return false;
  const s = schedule as CrewRegularRunSchedule;
  if (!isRegularRunWeekday(s, trainingWeekdayOfDateKey(dateKey))) return false;
  return !isRegularRunSkippedOn(s, dateKey);
}

/** 영문 기본 정기런 이름 — 저장 값(title)이 비었을 때 en 화면에서만 쓴다 */
export const CREW_REGULAR_RUN_DEFAULT_TITLE_EN = "Regular run";

export function regularRunDisplayTitle(schedule: CrewRegularRunSchedule, locale: string | null | undefined = "ko"): string {
  return schedule.title.trim() || (locale === "en" ? CREW_REGULAR_RUN_DEFAULT_TITLE_EN : CREW_REGULAR_RUN_DEFAULT_TITLE);
}

/** 예: "화·목" / "월·수·금" / "매일" — locale 이 "en" 이면 "Tue·Thu" / "Every day" */
export function formatRegularRunWeekdaysLabel(
  weekdays: TrainingWeekday[],
  locale: string | null | undefined = "ko",
): string {
  if (weekdays.length === 0) return "";
  if (weekdays.length === 7) return locale === "en" ? "Every day" : "매일";
  const labels = locale === "en" ? TRAINING_WEEKDAY_LABELS_EN : TRAINING_WEEKDAY_LABELS;
  return weekdays
    .slice()
    .sort((a, b) => a - b)
    .map((w) => labels[w] ?? "")
    .join("·");
}

/** 설정 카드 요약 — "매주 화·목 · 19:00 · 올림픽공원" (en: "Every Tue·Thu · 19:00 · Olympic Park") */
export function describeRegularRunSchedule(
  schedule: CrewRegularRunSchedule,
  locale: string | null | undefined = "ko",
): string {
  const parts: string[] = [];
  if (schedule.weekdays.length > 0) {
    if (locale === "en") {
      parts.push(
        schedule.weekdays.length === 7
          ? "Every day"
          : `Every ${formatRegularRunWeekdaysLabel(schedule.weekdays, locale)}`,
      );
    } else {
      parts.push(`매주 ${formatRegularRunWeekdaysLabel(schedule.weekdays, locale)}`);
    }
  }
  if (schedule.time) parts.push(schedule.time);
  if (schedule.location) parts.push(schedule.location);
  return parts.join(" · ");
}

export type RegularRunDayContent = {
  training_summary: string;
  training_time: string | null;
  target_distance: string;
  target_pace: string;
  location_label: string;
  map_url: string;
};

/**
 * 가상 정기런 하루의 기본 내용 — 설정에서 계산한다.
 *  · repeatTraining ON : 훈련 내용(비면 정기런 이름) + 메모, 거리·페이스도 함께 채운다
 *  · repeatTraining OFF: 정기런 이름 + 메모 (훈련 프로그램은 채우지 않는다 — 운영진이 그 주에 직접 입력)
 */
export function regularRunDefaultContent(schedule: CrewRegularRunSchedule): RegularRunDayContent {
  const title = regularRunDisplayTitle(schedule);
  const lines: string[] = [];
  if (schedule.repeatTraining) {
    lines.push(schedule.trainingSummary.trim() || title);
  } else {
    lines.push(title);
  }
  if (schedule.memo.trim()) lines.push(schedule.memo.trim());
  return {
    training_summary: lines.join("\n"),
    training_time: schedule.time,
    target_distance: schedule.repeatTraining ? schedule.targetDistance.trim() : "",
    target_pace: schedule.repeatTraining ? schedule.targetPace.trim() : "",
    location_label: schedule.location.trim(),
    map_url: schedule.mapUrl.trim(),
  };
}

/** 캘린더·D-Day 에 보여 줄 한 줄 요약 — "인터벌 800m×6" 또는 "정기런" (첫 줄만) */
export function regularRunHeadline(schedule: CrewRegularRunSchedule): string {
  const content = regularRunDefaultContent(schedule);
  const first = content.training_summary.split("\n")[0]?.trim() ?? "";
  return first || regularRunDisplayTitle(schedule);
}

export type RegularRunExistingRow = {
  is_regular_run?: boolean | null;
  is_hidden?: boolean | null;
  training_summary?: string | null;
  training_time?: string | null;
  target_distance?: string | null;
  target_pace?: string | null;
  location_label?: string | null;
  map_url?: string | null;
};

function rowHasContent(row: RegularRunExistingRow): boolean {
  return Boolean(
    (row.training_summary ?? "").trim() ||
      (row.training_time ?? "").trim() ||
      (row.target_distance ?? "").trim() ||
      (row.target_pace ?? "").trim() ||
      (row.location_label ?? "").trim() ||
      (row.map_url ?? "").trim(),
  );
}

/**
 * 실제 정기런 행(참여 신청 때 만들어졌거나 · 이번 주만 수정으로 저장된 행)의 **빈 칸만**
 * 매주 정기런 설정 기본값으로 보충한 내용을 돌려준다.
 *
 *  · 설정에 기본 시간(20:00)·장소·지도 링크·메모가 있는데도 예전 행이 비어 있어
 *    "설정엔 20:00 인데 훈련표·편집기엔 시간이 안 보이는" 문제를 막는다.
 *  · 사용자가 그 주에 직접 넣은 값(비어 있지 않은 칸)은 그대로 존중한다 — 이번 주만 다른 시간도 유지.
 *  · training_summary 는 비었으면 기본 내용으로 채우고, 제목 한 줄만 저장돼 있고 설정 메모가 빠졌으면 메모를 덧붙인다.
 *  · "매주 같은 훈련 반복"이 켜져 있고 거리·페이스가 비었으면 그 기본값도 채운다 (설정 값이 있을 때만).
 */
export function resolveRegularRunDayContent(
  day: RegularRunExistingRow,
  schedule: CrewRegularRunSchedule,
): RegularRunDayContent {
  const base = regularRunDefaultContent(schedule);
  const summary = (day.training_summary ?? "").trim();
  const memo = schedule.memo.trim();
  const baseFirstLine = base.training_summary.split("\n")[0]?.trim() ?? "";
  let nextSummary = summary;
  if (!summary) {
    nextSummary = base.training_summary;
  } else if (memo && base.training_summary.includes(memo) && summary === baseFirstLine && !summary.includes(memo)) {
    // 제목(또는 반복 훈련 첫 줄)만 있고 설정 메모가 빠진 예전 기본 행 → 기본 내용으로 맞춘다
    nextSummary = base.training_summary;
  }
  const dayTime = typeof day.training_time === "string" ? day.training_time.trim() : "";
  const dayLocation = (day.location_label ?? "").trim();
  const dayMap = (day.map_url ?? "").trim();
  const dayDistance = (day.target_distance ?? "").trim();
  const dayPace = (day.target_pace ?? "").trim();
  return {
    training_summary: nextSummary,
    training_time: dayTime ? dayTime : base.training_time,
    target_distance: dayDistance || base.target_distance,
    target_pace: dayPace || base.target_pace,
    location_label: dayLocation || base.location_label,
    map_url: dayMap || base.map_url,
  };
}

/** 저장된 실제 정기런 행이 비어 있는 기본값(시간·장소·지도 링크·메모 등)을 갖고 있어 보충이 필요한지 */
export function needsRegularRunDefaults(day: RegularRunExistingRow, schedule: CrewRegularRunSchedule): boolean {
  if (day.is_regular_run !== true) return false;
  const resolved = resolveRegularRunDayContent(day, schedule);
  return (
    (day.training_summary ?? "").trim() !== resolved.training_summary.trim() ||
    serializeTrainingTimes(day.training_time ?? null) !== serializeTrainingTimes(resolved.training_time) ||
    (day.target_distance ?? "").trim() !== resolved.target_distance ||
    (day.target_pace ?? "").trim() !== resolved.target_pace ||
    (day.location_label ?? "").trim() !== resolved.location_label ||
    (day.map_url ?? "").trim() !== resolved.map_url
  );
}

/** 훈련 내용이 가상 정기런 기본값과 같은지 (이번 주만 수정됨 / 그대로 인지 구분) — 빈 칸은 기본값으로 보충해 비교 */
export function isRegularRunDefaultContent(
  day: RegularRunExistingRow & { is_regular_run?: boolean | null; is_hidden?: boolean | null },
  schedule: CrewRegularRunSchedule,
): boolean {
  if (day.is_regular_run !== true) return false;
  if (day.is_hidden === true) return false;
  const base = regularRunDefaultContent(schedule);
  const resolved = resolveRegularRunDayContent(day, schedule);
  return (
    resolved.training_summary.trim() === base.training_summary &&
    serializeTrainingTimes(resolved.training_time ?? null) === serializeTrainingTimes(base.training_time) &&
    resolved.target_distance === base.target_distance &&
    resolved.target_pace === base.target_pace &&
    resolved.location_label === base.location_label &&
    resolved.map_url === base.map_url
  );
}

export type RegularRunAlongsideHint = {
  title: string;
  time: string | null;
  location: string;
};

export type RegularRunDayDecision =
  /** 이 날짜에는 매주 정기런과 무관 (요일 아님 · 꺼짐) */
  | { kind: "none" }
  /** 이번 주만 휴런 — 매주 정기런을 건너뛴다 */
  | { kind: "skip"; dateKey: string }
  /** 저장된 행 없이 조회 시점에 채우는 가상 정기런 */
  | { kind: "virtual"; dateKey: string; weekday: TrainingWeekday; content: RegularRunDayContent }
  /** 실제 정기런 행이 있음(이번 주만 수정 · 이미 저장된 정기런) — 실제 행이 우선 */
  | { kind: "override"; dateKey: string; customized: boolean }
  /** 실제 훈련 행(일반 훈련)이 있고 정기런도 같은 날 — 덮지 않고 병기 */
  | { kind: "alongside"; dateKey: string; hint: RegularRunAlongsideHint };

/**
 * 하루에 대한 매주 정기런 전개 규칙 (주간 훈련표 · 캘린더 공용)
 *  1) 정기런 요일이 아니거나 꺼져 있으면 none
 *  2) 이번 주 휴런(skippedDates)이면 skip
 *  3) 실제 행이 숨김이면 none (운영진이 그 날을 숨김)
 *  4) 실제 정기런 행이 있으면 override (그 행이 이 날의 정기런)
 *  5) 실제 일반 훈련 행만 있으면 alongside (훈련 내용 유지 + 정기런 안내 병기)
 *  6) 저장된 행이 없으면 virtual (설정 기본값으로 가상 전개)
 */
export function decideRegularRunDay(
  schedule: CrewRegularRunSchedule | null | undefined,
  dateKey: string,
  row: RegularRunExistingRow | null | undefined,
): RegularRunDayDecision {
  if (!hasRecurringRegularRun(schedule)) return { kind: "none" };
  if (!isDateKey(dateKey)) return { kind: "none" };
  const s = schedule as CrewRegularRunSchedule;
  const weekday = trainingWeekdayOfDateKey(dateKey);
  if (!isRegularRunWeekday(s, weekday)) return { kind: "none" };
  if (isRegularRunSkippedOn(s, dateKey)) return { kind: "skip", dateKey };
  if (row && row.is_hidden === true) return { kind: "none" };
  if (row && row.is_regular_run === true && rowHasContent(row)) {
    return { kind: "override", dateKey, customized: !isRegularRunDefaultContent(row, s) };
  }
  if (row && rowHasContent(row)) {
    return {
      kind: "alongside",
      dateKey,
      hint: { title: regularRunDisplayTitle(s), time: s.time, location: s.location },
    };
  }
  return { kind: "virtual", dateKey, weekday, content: regularRunDefaultContent(s) };
}

/** [from, to] 기간 중 매주 정기런 요일 날짜들 (휴런 날짜도 포함 — 호출부에서 skip 처리) */
export function listRegularRunWeekdayDates(
  schedule: CrewRegularRunSchedule | null | undefined,
  from: string,
  to: string,
): string[] {
  if (!hasRecurringRegularRun(schedule)) return [];
  if (!isDateKey(from) || !isDateKey(to)) return [];
  const s = schedule as CrewRegularRunSchedule;
  const span = diffDateKeys(from, to);
  if (span < 0) return [];
  const out: string[] = [];
  const limit = Math.min(span, 400);
  for (let i = 0; i <= limit; i += 1) {
    const dateKey = addDaysToDateKey(from, i);
    if (isRegularRunWeekday(s, trainingWeekdayOfDateKey(dateKey))) out.push(dateKey);
  }
  return out;
}

/** fromDateKey(포함) 이후 첫 매주 정기런 날짜 — 휴런 날짜는 건너뛴다 (D-Day·다음 정기런용) */
export function nextRegularRunDateOnOrAfter(
  schedule: CrewRegularRunSchedule | null | undefined,
  fromDateKey: string,
): string | null {
  if (!hasRecurringRegularRun(schedule)) return null;
  if (!isDateKey(fromDateKey)) return null;
  const s = schedule as CrewRegularRunSchedule;
  // 최대 1년(366일)까지 휴런이 이어져도 찾아낸다
  for (let i = 0; i <= 366; i += 1) {
    const dateKey = addDaysToDateKey(fromDateKey, i);
    if (!isRegularRunWeekday(s, trainingWeekdayOfDateKey(dateKey))) continue;
    if (isRegularRunSkippedOn(s, dateKey)) continue;
    return dateKey;
  }
  return null;
}

/** 휴런 날짜 추가/제거한 새 설정 (배열 참조 공유 없이) */
export function withSkippedDate(
  schedule: CrewRegularRunSchedule,
  dateKey: string,
  skip: boolean,
): CrewRegularRunSchedule {
  const next = new Set(schedule.skippedDates.filter((d) => isDateKey(d)));
  if (skip) next.add(dateKey);
  else next.delete(dateKey);
  return { ...schedule, skippedDates: [...next].sort() };
}

/** 자동 생성 날짜 목록 갱신 (추가/제거) */
export function withAutoCreatedDates(
  schedule: CrewRegularRunSchedule,
  dateKey: string,
  created: boolean,
): CrewRegularRunSchedule {
  const next = new Set(schedule.autoCreatedDates.filter((d) => isDateKey(d)));
  if (created) next.add(dateKey);
  else next.delete(dateKey);
  return { ...schedule, autoCreatedDates: [...next].sort() };
}

/** 1주(월~일)의 가상 정기런 날짜 목록 — weekStart(월요일) 기준 */
export function regularRunDatesInWeek(
  schedule: CrewRegularRunSchedule | null | undefined,
  weekStart: string,
): string[] {
  const sunday = addDays(weekStart, 6);
  return listRegularRunWeekdayDates(schedule, weekStart, sunday);
}

/**
 * 캘린더에 가상으로 띄울 매주 정기런 날짜들 — [from, to] 기간 (조회 시점 전개 · 중복 방지)
 *  · 휴런(skippedDates) 날짜는 뺸다
 *  · 이미 실제 정기런 행(realRegularDates)이나 '정기런' 체크된 크루 일정(regularEventDates)이 있는 날은
 *    같은 날 두 번 띄우지 않도록 뺸다
 */
export function projectRegularRunCalendarDates(
  schedule: CrewRegularRunSchedule | null | undefined,
  from: string,
  to: string,
  existing: { realRegularDates?: Iterable<string>; regularEventDates?: Iterable<string> } = {},
): string[] {
  if (!hasRecurringRegularRun(schedule)) return [];
  const s = schedule as CrewRegularRunSchedule;
  const realSet = new Set(existing.realRegularDates ?? []);
  const eventSet = new Set(existing.regularEventDates ?? []);
  return listRegularRunWeekdayDates(s, from, to).filter(
    (dateKey) =>
      !isRegularRunSkippedOn(s, dateKey) && !realSet.has(dateKey) && !eventSet.has(dateKey),
  );
}
