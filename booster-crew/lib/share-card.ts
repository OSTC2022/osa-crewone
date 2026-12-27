/**
 * 크루원 러닝 공유 카드 스튜디오 — 클라이언트·서버 공용 순수 헬퍼
 *  · 템플릿/비율 메타데이터, 기록 → 카드 데이터 변환, 가민 raw_payload 에서 심박·랩타임 추출
 *  · 사진은 브라우저 로컬 ObjectURL 로만 다루고 서버에 저장하지 않는다 (Canvas 2D 로 PNG 렌더)
 */

import { formatKoreanDate } from "@/lib/kst";
import { CATEGORY_EMOJI, CATEGORY_LABELS, isActivityCategory } from "@/lib/rules";

export type ShareCardRatioId = "9:16" | "4:5" | "1:1";

export const SHARE_RATIOS: ReadonlyArray<{
  id: ShareCardRatioId;
  name: string;
  w: number;
  h: number;
}> = [
  { id: "9:16", name: "스토리", w: 1080, h: 1920 },
  { id: "4:5", name: "피드", w: 1080, h: 1350 },
  { id: "1:1", name: "정사각", w: 1080, h: 1080 },
];

export function shareRatioSize(ratio: ShareCardRatioId): { w: number; h: number } {
  const found = SHARE_RATIOS.find((r) => r.id === ratio) ?? SHARE_RATIOS[1];
  return { w: found.w, h: found.h };
}

export type ShareTemplateId =
  | "clean"
  | "classic"
  | "cinematic"
  | "editorial"
  | "laps"
  | "ice100"
  | "gold200"
  | "obsidian300";

export type ShareTemplateKind = "free" | "laps" | "unlock";

export type ShareTemplateDef = {
  id: ShareTemplateId;
  name: string;
  /** 한 줄 소개 */
  sub: string;
  kind: ShareTemplateKind;
  /** 월간 마일리지 해금 템플릿의 기준 km */
  unlockKm?: 100 | 200 | 300;
  /** 템플릿 선택 타일 썸네일용 CSS 그라데이션 */
  swatch: string;
  accent: string;
};

/** 스트라바 감성 공유 카드 템플릿 8종 (무료 4 + 구간 페이스 스플릿 1 + 월간 마일리지 해금 3) */
export const SHARE_TEMPLATES: readonly ShareTemplateDef[] = [
  {
    id: "clean",
    name: "트랜스페어런트 클린",
    sub: "스트라바 시그니처 · 사진 위 화이트 타이포",
    kind: "free",
    swatch: "linear-gradient(135deg,#0f172a 0%,#334155 55%,#64748b 100%)",
    accent: "#ffffff",
  },
  {
    id: "classic",
    name: "스트라바 클래식",
    sub: "오렌지 × 로열 블루 3단 지표 바",
    kind: "free",
    swatch: "linear-gradient(135deg,#1e3a8a 0%,#1d4ed8 58%,#f95d1f 100%)",
    accent: "#f95d1f",
  },
  {
    id: "cinematic",
    name: "다크 시네마틱",
    sub: "하단 그라데이션 페이드 · 매거진 감성",
    kind: "free",
    swatch: "linear-gradient(180deg,#0b1020 0%,#1e293b 55%,#020617 100%)",
    accent: "#f8fafc",
  },
  {
    id: "editorial",
    name: "에디토리얼 화이트",
    sub: "매거진 프레임 · 클린 블랙 타이포",
    kind: "free",
    swatch: "linear-gradient(135deg,#ffffff 0%,#e2e8f0 100%)",
    accent: "#0f172a",
  },
  {
    id: "laps",
    name: "트랙 스플릿 · 구간 페이스",
    sub: "구간별 페이스 그래프 + km 스플릿 표",
    kind: "laps",
    swatch: "linear-gradient(135deg,#082f49 0%,#0e7490 58%,#22d3ee 100%)",
    accent: "#22d3ee",
  },
  {
    id: "ice100",
    name: "100km 클럽 · 아이스 크롬",
    sub: "이번 달 100km 달성 시 해금",
    kind: "unlock",
    unlockKm: 100,
    swatch: "linear-gradient(135deg,#e0f2fe 0%,#7dd3fc 55%,#f8fafc 100%)",
    accent: "#0ea5e9",
  },
  {
    id: "gold200",
    name: "200km 클럽 · 골드 에디션",
    sub: "이번 달 200km 달성 시 해금",
    kind: "unlock",
    unlockKm: 200,
    swatch: "linear-gradient(135deg,#1c1917 0%,#a16207 55%,#fde68a 100%)",
    accent: "#f5c04d",
  },
  {
    id: "obsidian300",
    name: "300km 클럽 · 옵시디언 엘리트",
    sub: "이번 달 300km 달성 시 해금",
    kind: "unlock",
    unlockKm: 300,
    swatch: "linear-gradient(135deg,#020617 0%,#111827 55%,#6d28d9 100%)",
    accent: "#a78bfa",
  },
];

export function shareTemplateById(id: ShareTemplateId): ShareTemplateDef {
  return SHARE_TEMPLATES.find((t) => t.id === id) ?? SHARE_TEMPLATES[0];
}

/* ── 랩타임 · 심박 추출 (가민 raw_payload) ─────────────────────────── */

export type ShareLap = {
  index: number;
  distanceKm: number;
  durationSeconds: number;
  paceSecPerKm: number;
  avgHr: number | null;
  /** 랩 최고 심박 (가민 랩 데이터에 있을 때만 — 없으면 null) */
  maxHr?: number | null;
  /** 랩 고도 변화(m) (랩 데이터에 있을 때만 — 없으면 null) */
  elevationDiffM?: number | null;
};

function toNum(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.includes(":")) {
      const parts = trimmed.split(":").map(Number);
      if (parts.some((n) => !Number.isFinite(n))) return null;
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
    }
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function pickNum(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) {
      const n = toNum(obj[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

/** 가민 activity 요약(raw_payload)에서 평균 심박을 꺼낸다 */
export function extractAvgHrFromRaw(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const direct = pickNum(obj, [
    "averageHR",
    "avgHr",
    "avg_hr",
    "averageHeartRateInBeatsPerMinute",
    "averageHeartRate",
    "heartRate",
  ]);
  if (direct !== null && direct > 30 && direct < 260) return Math.round(direct);
  const nested = obj.summary ?? obj.activitySummary;
  if (nested && typeof nested === "object") return extractAvgHrFromRaw(nested);
  return null;
}

/** 가민 activity 요약(raw_payload)에서 최대 심박을 꺼낸다 (스티커 심박 템플릿용) */
export function extractMaxHrFromRaw(raw: unknown): number | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const direct = pickNum(obj, [
    "maxHR",
    "maxHr",
    "max_hr",
    "maxHeartRateInBeatsPerMinute",
    "maxHeartRate",
  ]);
  if (direct !== null && direct > 30 && direct < 260) return Math.round(direct);
  const nested = obj.summary ?? obj.activitySummary;
  if (nested && typeof nested === "object") return extractMaxHrFromRaw(nested);
  return null;
}

const LAP_ARRAY_KEYS = [
  "laps",
  "lapDTOs",
  "lapSummaries",
  "activityLaps",
  "splits",
  "splitSummaries",
  "lap_dtos",
];

function normalizeLapItem(item: unknown, i: number): ShareLap | null {
  if (!item || typeof item !== "object") return null;
  const obj = item as Record<string, unknown>;

  let distanceKm = pickNum(obj, ["distanceKm", "distance_km"]);
  if (distanceKm === null) {
    const meters = pickNum(obj, [
      "distanceInMeters",
      "distanceMeters",
      "distance_meters",
      "distance",
    ]);
    // 가민 lapDTOs.distance / activity summary distance 는 미터 단위
    if (meters !== null) distanceKm = meters / 1000;
  }
  if (distanceKm === null || distanceKm <= 0) return null;

  const durationSeconds =
    pickNum(obj, [
      "durationSeconds",
      "durationInSeconds",
      "duration_seconds",
      "elapsedDuration",
      "duration",
      "elapsedTime",
      "time",
    ]) ?? null;
  if (durationSeconds === null || durationSeconds <= 0) return null;

  let avgHr = pickNum(obj, [
    "averageHR",
    "avgHr",
    "avg_hr",
    "averageHeartRateInBeatsPerMinute",
    "averageHeartRate",
    "heartRate",
  ]);
  if (avgHr === null) {
    const hrObj = obj.avgHeartRate ?? obj.heartRate;
    if (hrObj && typeof hrObj === "object") {
      avgHr = pickNum(hrObj as Record<string, unknown>, ["value", "avg", "average"]);
    }
  }

  const maxHr = pickNum(obj, [
    "maxHR",
    "maxHr",
    "max_hr",
    "maxHeartRateInBeatsPerMinute",
    "maxHeartRate",
  ]);
  const elevationDiffM = pickNum(obj, [
    "elevationDiffInMeters",
    "elevationDiffM",
    "elevationChangeInMeters",
    "elevationChangeM",
    "netElevationChange",
    "elevationGainInMeters",
  ]);

  const index = pickNum(obj, ["lapIndex", "index", "lap", "lapNumber", "order"]) ?? i + 1;
  return {
    index: Math.max(1, Math.round(index)),
    distanceKm: Math.round(distanceKm * 1000) / 1000,
    durationSeconds: Math.max(1, Math.round(durationSeconds)),
    paceSecPerKm: durationSeconds / distanceKm,
    avgHr: avgHr !== null && avgHr > 30 && avgHr < 260 ? Math.round(avgHr) : null,
    maxHr: maxHr !== null && maxHr > 30 && maxHr < 260 ? Math.round(maxHr) : null,
    elevationDiffM: elevationDiffM !== null ? Math.round(elevationDiffM) : null,
  };
}

/**
 * raw_payload 에서 랩타임/스플릿 배열을 정규화해 꺼낸다.
 * 현재 크루원 DB(crew_mileage_logs · garmin_activities.raw_payload)는 가민 활동 요약만 저장하므로
 * 랩타임 배열이 없으면 빈 배열을 돌려준다. (저장되기 시작하면 이 함수가 그대로 자동 인식)
 */
export function extractLapsFromRaw(raw: unknown): ShareLap[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  for (const key of LAP_ARRAY_KEYS) {
    const arr = obj[key];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const laps = arr
      .map((item, i) => normalizeLapItem(item, i))
      .filter((lap): lap is ShareLap => lap !== null)
      .sort((a, b) => a.index - b.index);
    if (laps.length > 0) return laps.map((lap, i) => ({ ...lap, index: i + 1 }));
  }
  // 중첩: raw.activity.laps 등
  for (const nestedKey of ["activity", "summary", "detail", "activityDetail"]) {
    const nested = obj[nestedKey];
    if (nested && typeof nested === "object") {
      const found = extractLapsFromRaw(nested);
      if (found.length > 0) return found;
    }
  }
  return [];
}

/* ── 기록 → 공유 카드 데이터 ─────────────────────────────────────── */

export type ShareRecord = {
  id: string;
  dateKey: string;
  /** "2026.12.21 (월)" */
  dateLabel: string;
  distanceKm: number;
  durationSeconds: number | null;
  paceSecPerKm: number | null;
  activityRaw: string;
  activityLabel: string;
  activityEmoji: string;
  source: "garmin" | "manual" | "suunto" | "coros" | "file_upload";
  avgHr: number | null;
  memo: string | null;
  laps: ShareLap[];
};

export type ShareRecordLogInput = {
  id: string;
  activity_date: string;
  distance_km: number | string | null;
  duration_seconds?: number | null;
  activity_type?: string | null;
  source?: string | null;
  memo?: string | null;
  avg_hr?: number | null;
  laps?: ShareLap[] | null;
};

export function buildShareRecord(log: ShareRecordLogInput): ShareRecord {
  const distanceKm = Number(log.distance_km ?? 0);
  const durationSeconds =
    log.duration_seconds && Number(log.duration_seconds) > 0 ? Math.round(Number(log.duration_seconds)) : null;
  const paceSecPerKm =
    durationSeconds && distanceKm > 0 ? durationSeconds / distanceKm : null;
  const activityRaw = String(log.activity_type ?? "");
  const activityLabel = isActivityCategory(activityRaw)
    ? CATEGORY_LABELS[activityRaw]
    : "러닝";
  const activityEmoji = isActivityCategory(activityRaw) ? CATEGORY_EMOJI[activityRaw] : "🏃";
  return {
    id: log.id,
    dateKey: String(log.activity_date ?? "").slice(0, 10),
    dateLabel: formatKoreanDate(String(log.activity_date ?? "").slice(0, 10)),
    distanceKm,
    durationSeconds,
    paceSecPerKm,
    activityRaw,
    activityLabel,
    activityEmoji,
    source:
      log.source === "manual"
        ? "manual"
        : log.source === "suunto"
          ? "suunto"
          : log.source === "coros"
            ? "coros"
            : log.source === "file_upload"
              ? "file_upload"
              : "garmin",
    avgHr: log.avg_hr ?? null,
    memo: log.memo ?? null,
    laps: log.laps ?? [],
  };
}

export function formatSharePace(secPerKm: number | null | undefined): string {
  if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0) return "-";
  const total = Math.round(secPerKm);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}'${String(s).padStart(2, "0")}"`;
}

export function formatShareClock(seconds: number | null | undefined): string {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return "-";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatShareKm(km: number | null | undefined): string {
  const n = Number(km ?? 0);
  if (!Number.isFinite(n)) return "0";
  if (n >= 100) return String(Math.round(n * 10) / 10);
  return String(Math.round(n * 100) / 100);
}

/** 템플릿 사용 가능 여부 — 무료는 항상, 랩타임은 랩 데이터 필요, 해금은 이번 달 마일리지 기준 */
export function isTemplateAvailable(input: {
  template: ShareTemplateDef;
  hasLaps: boolean;
  monthKm: number;
  adminPreview: boolean;
}): { usable: boolean; unlocked: boolean; reason: string | null } {
  const { template, hasLaps, monthKm, adminPreview } = input;
  if (template.kind === "laps") {
    return hasLaps
      ? { usable: true, unlocked: true, reason: null }
      : { usable: false, unlocked: false, reason: "스플릿 데이터가 있는 기록에서 활성화됩니다" };
  }
  if (template.kind === "unlock") {
    const target = template.unlockKm ?? 100;
    const unlocked = monthKm >= target || adminPreview;
    return {
      usable: true,
      unlocked,
      reason: unlocked ? null : `이번 달 ${target}km 달성 시 해금`,
    };
  }
  return { usable: true, unlocked: true, reason: null };
}
