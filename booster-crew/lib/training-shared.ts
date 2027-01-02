/**
 * 크루 주간 훈련표 — 클라이언트·서버 공용 순수 타입/헬퍼
 * (OneStep-Coach 주간 러닝 훈련 스케줄 구조를 크루원 크루 단위로 이식)
 */
import type { CrewRegularRunSchedule } from "./crew-regular-run";
import {
  normalizeMapLinkInput,
  normalizeSmartTrainingTime,
  parseSmartTrainingTimes,
  type TrainingPresetView,
} from "./training-input";

export type { TrainingPresetFields, TrainingPresetKind, TrainingPresetView } from "./training-input";

export const TRAINING_WEEKDAY_LABELS = ["월", "화", "수", "목", "금", "토", "일"] as const;
/** 영문 요일 약어 — MON=0 … SUN=6 (trainingWeekdayLabels("en") 로 고른다 · 기본 ko 무회귀) */
export const TRAINING_WEEKDAY_LABELS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** 로케일별 요일 라벨 배열 — locale 이 "en" 이면 영문, 아니면 기존 한국어 그대로 */
export function trainingWeekdayLabels(locale: string | null | undefined = "ko"): readonly string[] {
  return locale === "en" ? TRAINING_WEEKDAY_LABELS_EN : TRAINING_WEEKDAY_LABELS;
}

/** 요일 번호(0=월 … 6=일) → 로케일별 라벨 (기본 ko) */
export function trainingWeekdayLabel(weekday: number, locale: string | null | undefined = "ko"): string {
  return trainingWeekdayLabels(locale)[weekday] ?? "";
}

const DAY_OF_WEEK_LABELS_KO = ["일", "월", "화", "수", "목", "금", "토"];
const DAY_OF_WEEK_LABELS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayOfWeekLabel(wd: number, locale: string | null | undefined): string {
  return (locale === "en" ? DAY_OF_WEEK_LABELS_EN : DAY_OF_WEEK_LABELS_KO)[wd] ?? "";
}
export type TrainingWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type TrainingSignup = {
  member_id: string;
  member_name: string;
  signed_at: string;
};

export type TrainingDayInput = {
  weekday: TrainingWeekday;
  schedule_date: string | null;
  training_summary: string;
  /** "19:00" 또는 "19:00,21:00" (쉼표 구분) */
  training_time: string | null;
  target_distance: string;
  target_pace: string;
  location_label: string;
  map_url: string;
  is_hidden: boolean;
  /** 정기런 여부 — 정기런 일정 카드에 🏃 정기런 배지 강조 */
  is_regular_run: boolean;
  /** 매주 정기런 가상 전개(조회 시점에 채운 정기런 · 저장된 행 없음) — 이번 주만 수정하면 실제 행이 된다 */
  is_projected_regular_run?: boolean;
  /** 이번 주만 휴런 — 매주 정기런 요일이지만 이 주는 건너뛴 날 */
  regular_run_skipped?: boolean;
  /** 같은 날 일반 훈련이 있어도 매주 정기런이 함께 있음 — 훈련 내용을 덮지 않고 병기 */
  regular_run_alongside?: { title: string; time: string | null; location: string } | null;
  /** 실제 정기런 행이 매주 반복 기본값과 다름 — 이번 주만 수정됨 */
  regular_run_customized?: boolean;
};

export type TrainingDayView = TrainingDayInput & {
  /** 저장된 행이 없으면 null */
  id: string | null;
  weekday_label: string;
  schedule_date_label: string | null;
  map_href: string | null;
  signup_count: number;
  signups: TrainingSignup[];
  is_signed_up: boolean;
  /** 출석 인정된 크루원 id 목록 (크루장·운영진이 승인) */
  attended_member_ids: string[];
};

export type TrainingPlaceView = {
  id: string;
  location_label: string;
  map_url: string;
  saved_at: string;
};

export type TrainingSnapshotView = {
  id: string;
  name: string;
  week_start_date: string | null;
  is_template: boolean;
  days: TrainingDayInput[];
  saved_at: string;
};

export type TrainingMemberOption = {
  id: string;
  name: string;
  crew_role: string;
};

export type TrainingRecentWeek = {
  weekStart: string;
  weekLabel: string;
  days: TrainingDayInput[];
};

export type TrainingWeekBundle = {
  crewId: string;
  crewName: string;
  /** 크루 공유 코드(초대 코드) — 주간 훈련표 공유 링크 /t/{crewCode}/{weekStart} 에 사용 */
  crewCode: string;
  weekStart: string;
  weekLabel: string;
  currentWeekStart: string;
  isCurrentWeek: boolean;
  days: TrainingDayView[];
  /** 직전에 작성된 주(이전 주차) — [지난 훈련 불러오기] 호환용 */
  previousWritten: { weekStart: string; weekLabel: string; days: TrainingDayInput[] } | null;
  /** 최근 작성된 훈련 주차 목록 (최신 날짜순) — [지난 훈련 불러오기] 모달에서 선택 */
  recentWeeks: TrainingRecentWeek[];
  library: {
    weekSnapshots: TrainingSnapshotView[];
    templates: TrainingSnapshotView[];
    places: TrainingPlaceView[];
    /** 훈련 프리셋(내용·스케줄) — 주간 훈련 하루 내용(day) · 정기런(regular) */
    presets: TrainingPresetView[];
  };
  canEdit: boolean;
  members: TrainingMemberOption[];
  viewerMemberId: string;
  viewerName: string;
  /** 매주 정기런 고정 설정(요일·시간·장소·정기런 이름·매주 같은 훈련 반복) — 꺼져 있으면 enabled=false */
  regularRun: CrewRegularRunSchedule;
};

export function normalizeDateKey(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

/** YYYY-MM-DD → 그 주의 월요일 (한국 날짜 기준, 요일 계산은 UTC 정오 안전 방식) */
export function getMondayKeyForDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=일 … 6=토
  const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  return addDays(dateKey, offsetToMonday);
}

export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.slice(0, 10).split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** MM/DD */
export function formatDateShort(dateKey: string | null | undefined): string | null {
  const raw = normalizeDateKey(dateKey ?? "");
  if (!raw) return null;
  const [, mm, dd] = raw.split("-");
  return `${mm}/${dd}`;
}

/** MM/DD(월) — locale 이 "en" 이면 MM/DD(Mon) */
export function formatDateWithWeekdayLabel(
  dateKey: string | null | undefined,
  locale: string | null | undefined = "ko",
): string | null {
  const raw = normalizeDateKey(dateKey ?? "");
  if (!raw) return null;
  const short = formatDateShort(raw);
  const [y, m, d] = raw.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${short}(${dayOfWeekLabel(wd, locale)})`;
}

/** 예: 12.21(월) ~ 12.27(일) — locale 이 "en" 이면 12.21(Mon) ~ 12.27(Sun) */
export function formatWeekRangeLabel(weekStart: string, locale: string | null | undefined = "ko"): string {
  const sunday = addDays(weekStart, 6);
  const [sy, sm, sd] = weekStart.split("-").map(Number);
  const [, em, ed] = sunday.split("-").map(Number);
  const startWd = new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay();
  const endWd = new Date(Date.UTC(Number(sunday.slice(0, 4)), em - 1, ed)).getUTCDay();
  const wdLabel = (w: number) => dayOfWeekLabel(w, locale);
  const startText = `${sm}.${String(sd).padStart(2, "0")}(${wdLabel(startWd)})`;
  const endText =
    sy !== Number(sunday.slice(0, 4))
      ? `${sunday.slice(0, 4)}.${em}.${String(ed).padStart(2, "0")}(${wdLabel(endWd)})`
      : `${em}.${String(ed).padStart(2, "0")}(${wdLabel(endWd)})`;
  return `${startText} ~ ${endText}`;
}

/**
 * HH:MM 정규화 — 숫자만 입력해도 스마트 변환("1730"→"17:30" · "930"→"09:30" · "19"→"19:00")
 *  · "17:30" · "9:05" · "17:30:00" 같은 기존 표기도 그대로 받는다
 *  · 범위 밖(25:00 등)·형식 오류는 null
 */
export function normalizeTrainingTime(value: string | null | undefined): string | null {
  const raw = value?.trim() ?? "";
  if (!raw) return null;
  const withSeconds = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
  if (withSeconds) {
    const hour = Number(withSeconds[1]);
    const minute = Number(withSeconds[2]);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
    if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
    return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }
  return normalizeSmartTrainingTime(raw);
}

export function parseTrainingTimeList(value: string | null | undefined): string[] {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return [];
  const parsed = parseSmartTrainingTimes(raw);
  if (parsed.ok) return parsed.times;
  // 스마트 변환 실패(예: "25:00") — 기존 방식대로 유효한 토큰만 남긴다
  const seen = new Set<string>();
  const times: string[] = [];
  for (const part of raw.split(/[,，\n/|·]+/)) {
    const normalized = normalizeTrainingTime(part);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    times.push(normalized);
  }
  return times.sort((a, b) => a.localeCompare(b));
}

/** "19:00" / "19:00, 21:00" → "19:00,21:00" (비면 null) */
export function serializeTrainingTimes(value: string | null | undefined): string | null {
  const times = parseTrainingTimeList(value);
  return times.length > 0 ? times.join(",") : null;
}

/** "19:00,21:00" → "19:00 · 21:00" */
export function formatTrainingTimesLabel(value: string | null | undefined): string {
  return parseTrainingTimeList(value).join(" · ");
}

export function buildNaverMapSearchUrl(query: string): string | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  return `https://map.naver.com/v5/search/${encodeURIComponent(trimmed)}`;
}

/** 지도 URL이 있으면 그대로(또는 검색어 변환), 없으면 장소명으로 네이버 지도 검색 */
export function resolveTrainingMapHref(input: {
  map_url?: string | null;
  location_label?: string | null;
}): string | null {
  const custom = input.map_url?.trim() ?? "";
  if (custom) {
    if (/^https?:\/\//i.test(custom)) return custom;
    return buildNaverMapSearchUrl(custom);
  }
  return buildNaverMapSearchUrl(input.location_label ?? "");
}

export function createEmptyTrainingDays(weekStart: string): TrainingDayInput[] {
  return TRAINING_WEEKDAY_LABELS.map((_, weekday) => ({
    weekday: weekday as TrainingWeekday,
    schedule_date: addDays(weekStart, weekday),
    training_summary: "",
    training_time: null,
    target_distance: "",
    target_pace: "",
    location_label: "",
    map_url: "",
    is_hidden: false,
    is_regular_run: false,
  }));
}

/** 훈련 내용이 하나라도 있는 요일인지 */
export function trainingDayHasContent(day: {
  training_summary?: string | null;
  training_time?: string | null;
  target_distance?: string | null;
  target_pace?: string | null;
  location_label?: string | null;
  map_url?: string | null;
}): boolean {
  return Boolean(
    (day.training_summary ?? "").trim() ||
      (day.training_time ?? "").trim() ||
      (day.target_distance ?? "").trim() ||
      (day.target_pace ?? "").trim() ||
      (day.location_label ?? "").trim() ||
      (day.map_url ?? "").trim(),
  );
}

/** 크루원 화면에 보여줄(= 참여 가능한) 요일인지 */
export function isTrainingDayVotable(day: {
  is_hidden?: boolean | null;
  training_summary?: string | null;
}): boolean {
  return !day.is_hidden && (day.training_summary ?? "").trim().length > 0;
}

export function normalizeSnapshotDays(raw: unknown): TrainingDayInput[] {
  if (!Array.isArray(raw)) return [];
  const out: TrainingDayInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const weekday = Number(row.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue;
    out.push({
      weekday: weekday as TrainingWeekday,
      schedule_date: normalizeDateKey(typeof row.schedule_date === "string" ? row.schedule_date : null),
      training_summary: String(row.training_summary ?? ""),
      training_time: serializeTrainingTimes(typeof row.training_time === "string" ? row.training_time : null),
      target_distance: String(row.target_distance ?? ""),
      target_pace: String(row.target_pace ?? ""),
      location_label: String(row.location_label ?? ""),
      map_url: (() => {
        const rawMap = String(row.map_url ?? "");
        const checked = normalizeMapLinkInput(rawMap);
        return checked.ok ? checked.value : rawMap;
      })(),
      is_hidden: Boolean(row.is_hidden),
      is_regular_run: Boolean(row.is_regular_run),
    });
  }
  return out.sort((a, b) => a.weekday - b.weekday);
}

/** 불러온 요일들을 지정한 주차의 7일(월~일) 초안으로 병합 — 날짜는 대상 주차 날짜로 재배치 */
export function mergeDaysIntoWeek(loaded: TrainingDayInput[], weekStart: string): TrainingDayInput[] {
  const byWeekday = new Map(loaded.map((day) => [day.weekday, day]));
  return createEmptyTrainingDays(weekStart).map((empty) => {
    const found = byWeekday.get(empty.weekday);
    if (!found) return empty;
    return {
      ...empty,
      training_summary: found.training_summary ?? "",
      training_time: found.training_time ?? null,
      target_distance: found.target_distance ?? "",
      target_pace: found.target_pace ?? "",
      location_label: found.location_label ?? "",
      map_url: found.map_url ?? "",
      is_hidden: Boolean(found.is_hidden),
      is_regular_run: Boolean(found.is_regular_run),
    };
  });
}

/** 저장 시 서버로 보낼 요일 초안 정리 */
export function buildWeekPayload(days: TrainingDayInput[]): TrainingDayInput[] {
  return TRAINING_WEEKDAY_LABELS.map((_, weekday) => {
    const found = days.find((day) => day.weekday === weekday);
    return {
      weekday: weekday as TrainingWeekday,
      schedule_date: found?.schedule_date ?? null,
      training_summary: (found?.training_summary ?? "").trim(),
      training_time: serializeTrainingTimes(found?.training_time ?? null),
      target_distance: (found?.target_distance ?? "").trim(),
      target_pace: (found?.target_pace ?? "").trim(),
      location_label: (found?.location_label ?? "").trim(),
      map_url: (found?.map_url ?? "").trim(),
      is_hidden: Boolean(found?.is_hidden),
      is_regular_run: Boolean(found?.is_regular_run),
    };
  });
}
