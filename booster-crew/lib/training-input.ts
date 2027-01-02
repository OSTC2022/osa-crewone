/**
 * 크루원(CrewOne) — 주간 훈련표·정기런 입력 편의 순수 유틸 (클라이언트·서버 공용)
 *
 *  1) 스마트 시간 포맷 — 숫자만 쳐도 HH:MM 으로 변환
 *       "1730" → "17:30" · "930" → "09:30" · "0700" → "07:00" · "19" → "19:00"
 *       "17:30" / "9:05" / "17.30" / "17시 30분" 도 같은 규칙으로 정규화
 *       여러 개("1730,2100")는 쉼표로 합쳐 정렬·중복 제거
 *  2) 지도 링크 검증 — https:// 주소(네이버·카카오·구글 지도 포함)만 허용,
 *       스킴 없는 도메인은 https:// 를 붙이고, 예전부터 쓰던 '장소 검색어'도 그대로 허용
 *       javascript: 등 허용되지 않는 스킴은 거부
 *  3) 훈련 프리셋(내용·스케줄) — crew_training_snapshots.days(JSONB)에 마커 객체로 저장/복원
 *       · 주간 훈련 하루 내용(day) · 정기런(regular)
 *       · 주간 세트(templates)와 같은 테이블을 재사용한다(새 테이블·컬럼 없음)
 */
import type { TrainingDayInput, TrainingWeekday } from "./training-shared";

/* ─────────────────────────── 1. 스마트 시간 ─────────────────────────── */

export type SmartTimeErrorCode = "format" | "range";

export type SmartTimeTokenResult =
  | { ok: true; value: string }
  | { ok: false; code: SmartTimeErrorCode; raw: string };

export type SmartTimeListResult =
  | { ok: true; times: string[]; value: string | null }
  | { ok: false; code: SmartTimeErrorCode; raw: string };

function hhmm(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * 시간 한 토큰을 HH:MM 으로 변환.
 *  · 콜론/점/시·분 표기 → 시:분 (분이 한 자리면 앞에 0)
 *  · 숫자만: 1~2자리=시(→ :00), 3자리=H:MM, 4자리=HH:MM
 *  · 00:00~23:59 밖이면 code "range", 숫자로 읽을 수 없으면 code "format"
 */
export function normalizeSmartTimeToken(raw: string): SmartTimeTokenResult {
  const original = typeof raw === "string" ? raw.trim() : "";
  const cleaned = original
    .replace(/시/g, ":")
    .replace(/분/g, "")
    .replace(/\s+/g, "")
    .replace(/\./g, ":");
  if (!cleaned) return { ok: false, code: "format", raw: original };

  let hour: number;
  let minute: number;

  const colon = /^(\d{1,2}):(\d{1,2})$/.exec(cleaned);
  if (colon) {
    hour = Number(colon[1]);
    minute = Number(colon[2]);
  } else if (/^\d+$/.test(cleaned)) {
    const digits = cleaned;
    if (digits.length <= 2) {
      hour = Number(digits);
      minute = 0;
    } else if (digits.length === 3) {
      hour = Number(digits.slice(0, 1));
      minute = Number(digits.slice(1));
    } else if (digits.length === 4) {
      hour = Number(digits.slice(0, 2));
      minute = Number(digits.slice(2));
    } else {
      return { ok: false, code: "format", raw: original };
    }
  } else {
    return { ok: false, code: "format", raw: original };
  }

  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { ok: false, code: "range", raw: original };
  }
  return { ok: true, value: hhmm(hour, minute) };
}

/** "1730" · "17:30, 2100" → { ok, value: "17:30,21:00" | null } (빈 값은 null) */
export function parseSmartTrainingTimes(raw: string | null | undefined): SmartTimeListResult {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: true, times: [], value: null };
  const seen = new Set<string>();
  const times: string[] = [];
  for (const part of text.split(/[,，\n/|·]+/)) {
    const piece = part.trim();
    if (!piece) continue;
    const result = normalizeSmartTimeToken(piece);
    if (!result.ok) return { ok: false, code: result.code, raw: result.raw };
    if (seen.has(result.value)) continue;
    seen.add(result.value);
    times.push(result.value);
  }
  times.sort((a, b) => a.localeCompare(b));
  return { ok: true, times, value: times.length > 0 ? times.join(",") : null };
}

/** 실패하면 null — 저장용 정규화("1730" → "17:30") */
export function normalizeSmartTrainingTime(raw: string | null | undefined): string | null {
  const parsed = parseSmartTrainingTimes(raw);
  return parsed.ok ? parsed.value : null;
}

/* ─────────────────────────── 2. 지도 링크 ─────────────────────────── */

export type MapLinkProvider = "naver" | "kakao" | "google" | "other";

export type MapLinkResult =
  | { ok: true; value: string; kind: "empty" | "url" | "search"; provider: MapLinkProvider | null }
  | { ok: false; code: "protocol" | "format" };

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** 지도 링크 제공자 판별 — 네이버·카카오·구글(지도 포함), 그 밖의 https 주소는 other */
export function detectMapLinkProvider(url: string): MapLinkProvider | null {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!host) return null;
  if (host === "naver.me" || hostMatches(host, "naver.com") || hostMatches(host, "naver.net")) {
    return "naver";
  }
  if (
    host === "kko.to" ||
    hostMatches(host, "kakao.com") ||
    hostMatches(host, "kakao.co.kr") ||
    hostMatches(host, "daum.net") ||
    hostMatches(host, "daumcorp.com")
  ) {
    return "kakao";
  }
  if (
    hostMatches(host, "goo.gl") ||
    host === "g.co" ||
    hostMatches(host, "google.com") ||
    hostMatches(host, "google.co.kr") ||
    hostMatches(host, "googleapis.com")
  ) {
    return "google";
  }
  return "other";
}

/**
 * 지도 링크 입력 정규화·검증
 *  · 빈 값 → ok(empty)
 *  · http(s):// 주소 → https 로 올리고 URL 검증(호스트에 점 필요) → ok(url, provider)
 *  · 스킴 없는 도메인("map.naver.com/…") → https:// 를 붙여 검증
 *  · javascript:·ftp: 등 다른 스킴 → 거부(protocol)
 *  · 주소가 아닌 '장소 검색어'(예: 여의도 한강공원) → 예전처럼 검색어로 허용(ok search)
 */
export function normalizeMapLinkInput(raw: string | null | undefined): MapLinkResult {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: true, value: "", kind: "empty", provider: null };

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase() ?? null;
  if (scheme && scheme !== "http" && scheme !== "https") return { ok: false, code: "protocol" };
  if (text.startsWith("//")) return { ok: false, code: "format" };

  const hasScheme = /^https?:\/\//i.test(text);
  const hasWhitespace = /\s/.test(text);
  if (!hasScheme) {
    // 공백이 있거나 도메인 모양이 아니면 예전의 장소 검색어로 본다
    const domainLike = !hasWhitespace && /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(text);
    if (!domainLike) return { ok: true, value: text, kind: "search", provider: null };
  } else if (hasWhitespace) {
    return { ok: false, code: "format" };
  }

  const candidate = (hasScheme ? text : `https://${text}`).replace(/^http:\/\//i, "https://");
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, code: "format" };
  }
  if (!parsed.hostname || !parsed.hostname.includes(".") || !/^[a-z0-9.-]+$/i.test(parsed.hostname)) {
    return { ok: false, code: "format" };
  }
  if (parsed.username || parsed.password) return { ok: false, code: "format" };
  return { ok: true, value: parsed.toString(), kind: "url", provider: detectMapLinkProvider(parsed.toString()) };
}

export function isValidMapLink(raw: string | null | undefined): boolean {
  const result = normalizeMapLinkInput(raw);
  if (!result.ok) return false;
  return result.kind !== "search" || result.value.length > 0;
}

/* ─────────────────────────── 3. 훈련 프리셋 ─────────────────────────── */

export const TRAINING_PRESET_MARKER = "__crewone_training_preset";

export type TrainingPresetKind = "day" | "regular";

export type TrainingPresetFields = {
  /** 제목 — 주간 훈련은 상세 내용 첫 줄, 정기런은 정기런 이름 */
  title: string;
  /** 상세 내용(스케줄) */
  training_summary: string;
  /** "17:30" 또는 "17:30,21:00" (없으면 null) */
  training_time: string | null;
  target_distance: string;
  target_pace: string;
  location_label: string;
  map_url: string;
  memo: string;
  repeat_training: boolean;
};

export type TrainingPresetView = TrainingPresetFields & {
  id: string;
  kind: TrainingPresetKind;
  name: string;
  saved_at: string;
};

export type TrainingPresetInput = TrainingPresetFields & {
  name: string;
  kind: TrainingPresetKind;
};

export const TRAINING_PRESET_LIMITS = {
  name: 40,
  title: 80,
  training_summary: 600,
  target_distance: 40,
  target_pace: 40,
  location_label: 80,
  map_url: 500,
  memo: 200,
} as const;

function clampPresetText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, max);
}

export type PresetNormalizeResult =
  | { ok: true; preset: TrainingPresetInput }
  | { ok: false; code: "name" | "time_format" | "time_range" | "map_protocol" | "map_format" };

/** 입력값 검증·정규화 (저장 전 서버·클라이언트 공용) */
export function normalizeTrainingPresetInput(raw: unknown): PresetNormalizeResult {
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const name = clampPresetText(rec.name, TRAINING_PRESET_LIMITS.name);
  if (!name) return { ok: false, code: "name" };
  const kind: TrainingPresetKind = rec.kind === "regular" ? "regular" : "day";
  const timeParsed = parseSmartTrainingTimes(typeof rec.training_time === "string" ? rec.training_time : null);
  if (!timeParsed.ok) return { ok: false, code: timeParsed.code === "range" ? "time_range" : "time_format" };
  const mapCheck = normalizeMapLinkInput(typeof rec.map_url === "string" ? rec.map_url : "");
  if (!mapCheck.ok) return { ok: false, code: mapCheck.code === "protocol" ? "map_protocol" : "map_format" };
  return {
    ok: true,
    preset: {
      name,
      kind,
      title: clampPresetText(rec.title, TRAINING_PRESET_LIMITS.title),
      training_summary: clampPresetText(rec.training_summary, TRAINING_PRESET_LIMITS.training_summary),
      training_time: timeParsed.value,
      target_distance: clampPresetText(rec.target_distance, TRAINING_PRESET_LIMITS.target_distance),
      target_pace: clampPresetText(rec.target_pace, TRAINING_PRESET_LIMITS.target_pace),
      location_label: clampPresetText(rec.location_label, TRAINING_PRESET_LIMITS.location_label),
      map_url: (mapCheck.value || "").slice(0, TRAINING_PRESET_LIMITS.map_url),
      memo: clampPresetText(rec.memo, TRAINING_PRESET_LIMITS.memo),
      repeat_training: rec.repeat_training === true,
    },
  };
}

/** crew_training_snapshots.days(JSONB) 에 넣을 마커 객체 배열 */
export function encodePresetSnapshotDays(preset: TrainingPresetInput): Record<string, unknown>[] {
  return [
    {
      [TRAINING_PRESET_MARKER]: 1,
      kind: preset.kind,
      name: preset.name,
      title: preset.title,
      training_summary: preset.training_summary,
      training_time: preset.training_time,
      target_distance: preset.target_distance,
      target_pace: preset.target_pace,
      location_label: preset.location_label,
      map_url: preset.map_url,
      memo: preset.memo,
      repeat_training: preset.repeat_training,
    },
  ];
}

/** days JSONB 가 프리셋 행인지 (주간 세트/주차 스냅샷과 구분) */
export function isPresetSnapshotDays(raw: unknown): boolean {
  if (!Array.isArray(raw) || raw.length === 0) return false;
  const first = raw[0];
  if (!first || typeof first !== "object") return false;
  return (first as Record<string, unknown>)[TRAINING_PRESET_MARKER] === 1;
}

/** days JSONB → 저장된 프리셋 내용 (마커가 없으면 null) */
export function decodePresetSnapshotDays(raw: unknown): TrainingPresetInput | null {
  if (!isPresetSnapshotDays(raw)) return null;
  const first = (raw as unknown[])[0] as Record<string, unknown>;
  const normalized = normalizeTrainingPresetInput({
    ...first,
    name: typeof first.name === "string" && first.name.trim() ? first.name : "프리셋",
  });
  if (!normalized.ok) return null;
  return normalized.preset;
}

/** 주간 훈련 하루 초안 → 프리셋 필드 */
export function presetFieldsFromDay(
  day: Pick<
    TrainingDayInput,
    | "training_summary"
    | "training_time"
    | "target_distance"
    | "target_pace"
    | "location_label"
    | "map_url"
  >,
): TrainingPresetFields {
  const summary = (day.training_summary ?? "").trim();
  const title = summary.split("\n")[0]?.trim().slice(0, TRAINING_PRESET_LIMITS.title) ?? "";
  const timeParsed = parseSmartTrainingTimes(day.training_time ?? null);
  const mapCheck = normalizeMapLinkInput(day.map_url ?? "");
  return {
    title,
    training_summary: summary.slice(0, TRAINING_PRESET_LIMITS.training_summary),
    training_time: timeParsed.ok ? timeParsed.value : null,
    target_distance: (day.target_distance ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.target_distance),
    target_pace: (day.target_pace ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.target_pace),
    location_label: (day.location_label ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.location_label),
    map_url: (mapCheck.ok ? mapCheck.value : (day.map_url ?? "").trim()).slice(0, TRAINING_PRESET_LIMITS.map_url),
    memo: "",
    repeat_training: false,
  };
}

export type RegularScheduleLike = {
  time?: string | null;
  location?: string;
  mapUrl?: string;
  map_url?: string;
  title?: string;
  memo?: string;
  repeatTraining?: boolean;
  trainingSummary?: string;
  targetDistance?: string;
  targetPace?: string;
};

/** 매주 정기런 설정 → 프리셋 필드 */
export function presetFieldsFromRegularSchedule(schedule: RegularScheduleLike): TrainingPresetFields {
  const timeParsed = parseSmartTrainingTimes(schedule.time ?? null);
  const mapCheck = normalizeMapLinkInput(schedule.mapUrl ?? schedule.map_url ?? "");
  return {
    title: (schedule.title ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.title),
    training_summary: (schedule.trainingSummary ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.training_summary),
    training_time: timeParsed.ok ? timeParsed.value : null,
    target_distance: (schedule.targetDistance ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.target_distance),
    target_pace: (schedule.targetPace ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.target_pace),
    location_label: (schedule.location ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.location_label),
    map_url: (mapCheck.ok ? mapCheck.value : "").slice(0, TRAINING_PRESET_LIMITS.map_url),
    memo: (schedule.memo ?? "").trim().slice(0, TRAINING_PRESET_LIMITS.memo),
    repeat_training: schedule.repeatTraining === true,
  };
}

/** 프리셋 → 주간 훈련 하루 초안에 채울 값 (다른 칸·정기런/숨김 플래그는 그대로) */
export function presetDayPatch(
  preset: Pick<
    TrainingPresetFields,
    "title" | "training_summary" | "training_time" | "target_distance" | "target_pace" | "location_label" | "map_url"
  >,
): Pick<
  TrainingDayInput,
  "training_summary" | "training_time" | "target_distance" | "target_pace" | "location_label" | "map_url"
> {
  const summary = (preset.training_summary || preset.title || "").trim();
  return {
    training_summary: summary,
    training_time: preset.training_time,
    target_distance: (preset.target_distance ?? "").trim(),
    target_pace: (preset.target_pace ?? "").trim(),
    location_label: (preset.location_label ?? "").trim(),
    map_url: (preset.map_url ?? "").trim(),
  };
}

/* ─────────────────────────── 4. 저장 전 초안 검사 ─────────────────────────── */

export type TrainingDaySanitizeError = {
  weekday: number;
  field: "time" | "map_url";
  code: SmartTimeErrorCode | "protocol" | "format";
  raw: string;
};

export type TrainingDaySanitizeResult<T> = { ok: true; days: T[] } | { ok: false; error: TrainingDaySanitizeError };

/**
 * 주간 훈련 초안 저장 전 검사 — 시간은 스마트 포맷("1730"→"17:30")으로 바꾸고,
 * 시간 범위 밖·잘못된 지도 링크는 어느 요일 어느 칸인지 돌려준다.
 */
export function sanitizeTrainingDayInputs<
  T extends { weekday: number; training_time: string | null; map_url: string },
>(days: T[]): TrainingDaySanitizeResult<T> {
  const out: T[] = [];
  for (const day of days) {
    const timeParsed = parseSmartTrainingTimes(day.training_time ?? null);
    if (!timeParsed.ok) {
      return { ok: false, error: { weekday: day.weekday, field: "time", code: timeParsed.code, raw: timeParsed.raw } };
    }
    const mapCheck = normalizeMapLinkInput(day.map_url ?? "");
    if (!mapCheck.ok) {
      return {
        ok: false,
        error: { weekday: day.weekday, field: "map_url", code: mapCheck.code, raw: (day.map_url ?? "").trim() },
      };
    }
    out.push({ ...day, training_time: timeParsed.value, map_url: mapCheck.value });
  }
  return { ok: true, days: out };
}

/** 요일 번호 → 프리셋 적용 안내 등에서 쓰는 타입 가드용 (weekday 0~6) */
export function asTrainingWeekday(value: number): TrainingWeekday | null {
  return Number.isInteger(value) && value >= 0 && value <= 6 ? (value as TrainingWeekday) : null;
}
