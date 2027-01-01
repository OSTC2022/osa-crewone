/**
 * 크루원(CrewOne) 대회 라이브 트래킹 & 응원방 — 클라이언트·서버 공용 순수 로직
 *
 *  · 위치·ETA 계산 원리:
 *      1) 가장 최근 '실측' 구간 통과 기록(live_splits)의 구간 페이스(직전 통과 → 이번 통과, 첫 통과는 출발 → 통과)
 *      2) 실측 기록이 없으면 러너의 목표 페이스(target_pace_sec_per_km)
 *      을 기준으로 현재 예상 통과 km · 다음 체크포인트 ETA · 예상 완주 시각을 계산한다.
 *  · 화면에서는 실측(계측 매트 통과 기록)과 예상(페이스 추정)을 반드시 배지로 구분해 표시한다.
 *  · 휴대폰 GPS 실시간 추적은 아직 없으며, 공식 기록 조회 URL은 계측사 공식 API 연동 전까지 참고 링크로만 둔다.
 */

import { diffDateKeys, todayKstDateKey } from "@/lib/kst";

export type LiveRoomStatus = "upcoming" | "live" | "ended";
export type LiveSplitSource = "manual" | "official" | "gps";
/** 단순화된 코스 좌표 [lat, lng, km] */
export type CoursePoint = [number, number, number];

export type LiveRoom = {
  id: string;
  race_id: string | null;
  crew_id: string | null;
  title: string;
  /** YYYY-MM-DD (한국 날짜) */
  race_date: string;
  /** HH:MM (한국 시간 출발 시각) */
  start_time: string;
  distance_km: number;
  status: LiveRoomStatus;
  course_gpx_json: CoursePoint[] | null;
  share_code: string;
  official_results_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string | null;
};

export type LiveRunner = {
  id: string;
  room_id: string;
  member_id: string | null;
  display_name: string;
  bib_number: string;
  target_pace_sec_per_km: number | null;
  start_offset_sec: number;
  color: string;
  created_at: string;
};

export type LiveSplit = {
  id: string;
  runner_id: string;
  checkpoint_km: number;
  passed_at: string;
  source: LiveSplitSource;
  note: string | null;
  created_at: string;
};

export type LiveCheer = {
  id: string;
  room_id: string;
  runner_id: string | null;
  author_name: string;
  message: string | null;
  emoji: string | null;
  created_at: string;
};

export type LiveRoomBundle = {
  room: LiveRoom;
  runners: LiveRunner[];
  splits: LiveSplit[];
  cheers: LiveCheer[];
};

export type LiveRoomListItem = {
  room: LiveRoom;
  runnerCount: number;
  cheerCount: number;
  /** 연결된 공용 대회 일정(crew_shared_marathons)의 지역 · 장소 — 목록 지역 필터·지역 배지용 (없으면 null) */
  raceRegion?: string | null;
  raceLocation?: string | null;
};

/** 응원방 만들기에서 선택할 수 있는 기존 대회 일정(crew_shared_marathons) 항목 */
export type LiveRaceOption = {
  id: string;
  title: string;
  eventDate: string;
  distances: string[];
  locationLabel: string | null;
};

export const LIVE_ROOM_STATUSES: LiveRoomStatus[] = ["upcoming", "live", "ended"];
export const LIVE_SPLIT_SOURCES: LiveSplitSource[] = ["manual", "official", "gps"];

export const LIVE_RUNNER_COLORS = [
  "#2563eb",
  "#0ea5e9",
  "#8b5cf6",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#6366f1",
] as const;

/**
 * 응원 반응 원클릭 버튼 — 비로그인도 이름만 입력해 바로 남길 수 있다
 *  · label/message = 한국어(ko) · labelEn/messageEn = 영문(en) — 화면에서는 liveCheerReactionText() 로 로케일을 골라 쓴다.
 */
export const LIVE_CHEER_REACTIONS = [
  { id: "clap", emoji: "👏", label: "박수", message: "박수!", labelEn: "Clap", messageEn: "Clap!" },
  { id: "fire", emoji: "🔥", label: "불꽃", message: "불꽃!", labelEn: "Fire", messageEn: "Fire!" },
  { id: "fighting", emoji: "💪", label: "화이팅", message: "화이팅!", labelEn: "Let's go", messageEn: "Let's go!" },
] as const;

export type LiveCheerReaction = (typeof LIVE_CHEER_REACTIONS)[number];

/** 응원 반응 버튼 라벨·전송 메시지 — 영문(en) 로케일이면 영문 문구, 그 외에는 기존 한국어 원문 */
export function liveCheerReactionText(
  reaction: LiveCheerReaction,
  locale: string | null | undefined,
): { label: string; message: string } {
  return locale === "en" ? { label: reaction.labelEn, message: reaction.messageEn } : { label: reaction.label, message: reaction.message };
}

export const LIVE_CHEER_EMOJIS = ["👏", "🔥", "💪", "❤️", "🎉"] as const;

export const LIVE_DISTANCE_PRESETS = [
  { id: "5k", label: "5K", km: 5 },
  { id: "10k", label: "10K", km: 10 },
  { id: "half", label: "하프", km: 21.0975 },
  { id: "full", label: "풀", km: 42.195 },
] as const;

export const LIVE_MAX_RUNNERS_PER_ROOM = 200;
export const LIVE_MAX_CHEERS_RETURNED = 100;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function normalizeLiveRoomStatus(value: unknown): LiveRoomStatus {
  return value === "live" || value === "ended" || value === "upcoming" ? value : "upcoming";
}

export function normalizeSplitSource(value: unknown): LiveSplitSource {
  return value === "official" || value === "gps" || value === "manual" ? value : "manual";
}

export function normalizeStartTime(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
  if (!m) return "09:00";
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(h) || h < 0 || h > 23 || mm < 0 || mm > 59) return "09:00";
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function normalizeDistanceKm(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 500) return null;
  return Math.round(n * 10000) / 10000;
}

export function trimNumber(value: number, digits = 1): string {
  const fixed = value.toFixed(digits);
  if (!fixed.includes(".")) return fixed;
  return fixed.replace(/0+$/, "").replace(/\.$/, "");
}

export function distancePresetId(distanceKm: number): (typeof LIVE_DISTANCE_PRESETS)[number]["id"] | "custom" {
  for (const p of LIVE_DISTANCE_PRESETS) {
    if (Math.abs(distanceKm - p.km) < 0.02) return p.id;
  }
  return "custom";
}

/** 거리 짧은 표기 — 5K / 10K / 하프 / 풀 / 그 외 12.5K·100K */
export function distanceShortLabel(distanceKm: number, locale: string = "ko"): string {
  const preset = distancePresetId(distanceKm);
  if (preset !== "custom") {
    const label = LIVE_DISTANCE_PRESETS.find((p) => p.id === preset)!.label;
    if (locale === "en") return label === "하프" ? "Half" : label === "풀" ? "Full" : label;
    return label;
  }
  return `${trimNumber(distanceKm, distanceKm % 1 === 0 ? 0 : 1)}K`;
}

/** km 눈금 표기 — 5 → 5K, 21.1 → 21.1K, 골인 지점은 호출부에서 isFinish 로 구분 */
export function checkpointKmLabel(km: number): string {
  return `${trimNumber(km, km % 1 === 0 ? 0 : 1)}K`;
}

/** HH:MM(KST) + 날짜(YYYY-MM-DD) → UTC epoch ms */
export function roomStartMs(room: Pick<LiveRoom, "race_date" | "start_time">): number {
  return Date.parse(`${room.race_date}T${normalizeStartTime(room.start_time)}:00+09:00`);
}

export type CheckpointOption = { km: number; label: string; isFinish: boolean };

const STANDARD_CHECKPOINTS = [5, 10, 15, 21.1, 30, 35];

/** 구간 통과 기록 빠른 입력·상세 스플릿에 쓰는 체크포인트 목록 (대회 거리 기준, 항상 골인 포함) */
export function checkpointOptions(distanceKm: number, locale: string = "ko"): CheckpointOption[] {
  const distance = Math.round(distanceKm * 100) / 100;
  const options: CheckpointOption[] = STANDARD_CHECKPOINTS.filter((km) => km < distance - 0.05).map((km) => ({
    km,
    label: checkpointKmLabel(km),
    isFinish: false,
  }));
  options.push({ km: distance, label: locale === "en" ? "Finish" : "골인", isFinish: true });
  return options;
}

export function isFinishCheckpoint(checkpointKm: number, distanceKm: number): boolean {
  return Math.abs(checkpointKm - distanceKm) <= 0.05 || checkpointKm >= distanceKm - 0.05;
}

export function checkpointLabelFor(checkpointKm: number, distanceKm: number, locale: string = "ko"): string {
  if (isFinishCheckpoint(checkpointKm, distanceKm)) return locale === "en" ? "Finish" : "골인";
  return checkpointKmLabel(checkpointKm);
}

/** 초/km → 5'25" */
export function formatPace(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "-";
  const rounded = Math.round(secPerKm);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}'${String(s).padStart(2, "0")}"`;
}

/** "5:30" / "5'30\"" / "5.5"(분) → 초/km. 유효 범위(2:00~30:00/km) 밖이면 null */
export function parsePaceInput(value: string): number | null {
  const raw = value.trim().replace(/["”]/g, '"').replace(/[′’]/g, "'");
  if (!raw) return null;
  let sec: number | null = null;
  const colon = /^(\d{1,2})[:'](\d{1,2})$/.exec(raw);
  if (colon) {
    sec = Number(colon[1]) * 60 + Number(colon[2]);
  } else if (/^\d{1,2}(\.\d+)?$/.test(raw)) {
    sec = Math.round(Number(raw) * 60);
  }
  if (sec == null || !Number.isFinite(sec)) return null;
  if (sec < 120 || sec > 1800) return null;
  return sec;
}

export function formatSecPerKmInput(secPerKm: number | null | undefined): string {
  if (secPerKm == null || !Number.isFinite(secPerKm)) return "";
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

const KST_TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** epoch ms → KST "HH:mm" */
export function formatKstClock(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "-";
  return KST_TIME_FMT.format(new Date(ms));
}

/** epoch ms → KST "M/D HH:mm" (날짜가 다를 때만 함께 표시) */
export function formatKstClockWithDate(ms: number | null | undefined, baseMs?: number): string {
  if (ms == null || !Number.isFinite(ms)) return "-";
  const clock = formatKstClock(ms);
  if (baseMs != null && Math.abs(ms - baseMs) < 20 * 60 * 60 * 1000) return clock;
  if (baseMs != null) {
    const dayMs = 24 * 60 * 60 * 1000;
    const a = Math.floor((ms + 9 * 3600 * 1000) / dayMs);
    const b = Math.floor((baseMs + 9 * 3600 * 1000) / dayMs);
    if (a === b) return clock;
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${Number(get("month"))}/${Number(get("day"))} ${hour}:${get("minute")}`;
}

/** 경과 시간 사람이 읽는 형식 — 1시간 23분 / 45분 12초 */
export function formatElapsedKorean(seconds: number | null | undefined, locale: string = "ko"): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "-";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (locale === "en") {
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분 ${s}초`;
  return `${s}초`;
}

export function formatRelativeTime(iso: string, nowMs: number, locale: string = "ko"): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  const min = Math.floor(diffSec / 60);
  const hour = Math.floor(min / 60);
  if (locale === "en") {
    if (diffSec < 45) return "just now";
    if (min < 60) return `${Math.max(1, min)}m ago`;
    if (hour < 24) return `${hour}h ago`;
    return formatKstClockWithDate(ms, nowMs);
  }
  if (diffSec < 45) return "방금 전";
  if (min < 60) return `${Math.max(1, min)}분 전`;
  if (hour < 24) return `${hour}시간 전`;
  return formatKstClockWithDate(ms, nowMs);
}

export type LiveRoomBadge = {
  kind: "live" | "dday" | "ddaySoon" | "upcoming" | "ended" | "past";
  label: string;
};

/** 목록 카드·방 상단의 D-Day / LIVE / 종료 알약 배지 */
export function getRoomBadge(
  room: Pick<LiveRoom, "status" | "race_date">,
  todayKey = todayKstDateKey(),
  locale: string = "ko",
): LiveRoomBadge {
  if (room.status === "live") return { kind: "live", label: "LIVE" };
  if (room.status === "ended") return { kind: "ended", label: locale === "en" ? "Ended" : "종료" };
  const diff = diffDateKeys(todayKey, room.race_date);
  if (diff === 0) return { kind: "dday", label: "D-Day" };
  if (diff > 0) return { kind: diff <= 7 ? "ddaySoon" : "upcoming", label: `D-${diff}` };
  return { kind: "past", label: `D+${-diff}` };
}

export function roomStatusLabel(status: LiveRoomStatus, locale: string = "ko"): string {
  if (locale === "en") return status === "live" ? "Live" : status === "ended" ? "Ended" : "Upcoming";
  return status === "live" ? "진행 중" : status === "ended" ? "종료" : "준비중";
}

/* ------------------------------------------------------------------ */
/* 통과 기록 → 스플릿 · 예상 위치 · ETA                                  */
/* ------------------------------------------------------------------ */

export type RunnerSplitView = {
  id: string;
  checkpointKm: number;
  checkpointLabel: string;
  isFinish: boolean;
  passedAt: string;
  passedAtMs: number;
  source: LiveSplitSource;
  note: string | null;
  /** 직전 통과 지점(첫 통과는 출발) → 이번 통과 지점 구간 페이스(초/km) */
  segmentPaceSecPerKm: number | null;
  /** 러너 출발 시각부터 이번 통과까지 경과(초) */
  elapsedSec: number;
};

export type NextCheckpointProjection = {
  km: number;
  label: string;
  isFinish: boolean;
  etaMs: number;
  /** 예상 통과 시각이 이미 지났는데 실측 기록이 아직 없음 */
  overdue: boolean;
};

export type RunnerProjection = {
  runnerId: string;
  splits: RunnerSplitView[];
  lastActual: RunnerSplitView | null;
  finished: boolean;
  finishedAtMs: number | null;
  /** 현재 예상 통과 km (0 ~ distance) */
  progressKm: number;
  /** 현재 위치가 실측 지점 그대로인지(예: 완주·페이스 정보 없음) vs 페이스 추정인지 */
  progressIsActual: boolean;
  usesActualPosition: boolean;
  paceSecPerKm: number | null;
  paceSource: "measured" | "target" | "none";
  nextCheckpoint: NextCheckpointProjection | null;
  /** 완주 예상(또는 완주 실측) 시각 epoch ms */
  finishEtaMs: number | null;
  finishEtaIsActual: boolean;
  startMs: number;
  started: boolean;
  /** 마지막 실측 통과 이후 경과(초) */
  sinceLastSplitSec: number | null;
};

export function projectRunner(
  room: Pick<LiveRoom, "race_date" | "start_time" | "distance_km">,
  runner: Pick<LiveRunner, "id" | "start_offset_sec" | "target_pace_sec_per_km">,
  allSplits: Pick<LiveSplit, "id" | "runner_id" | "checkpoint_km" | "passed_at" | "source" | "note">[],
  nowMs: number,
): RunnerProjection {
  const distance = room.distance_km;
  const startMs = roomStartMs(room) + Math.max(0, runner.start_offset_sec || 0) * 1000;
  const started = nowMs >= startMs;

  const own = allSplits
    .filter((s) => s.runner_id === runner.id)
    .map((s) => ({
      ...s,
      checkpoint_km: Number(s.checkpoint_km),
      passedMs: Date.parse(s.passed_at),
    }))
    .filter((s) => Number.isFinite(s.checkpoint_km) && Number.isFinite(s.passedMs))
    .sort((a, b) => a.checkpoint_km - b.checkpoint_km || a.passedMs - b.passedMs);

  const views: RunnerSplitView[] = [];
  for (let i = 0; i < own.length; i++) {
    const cur = own[i];
    const prev = i > 0 ? own[i - 1] : null;
    const elapsedSec = Math.max(0, (cur.passedMs - startMs) / 1000);
    let segmentPace: number | null = null;
    if (prev) {
      const dk = cur.checkpoint_km - prev.checkpoint_km;
      const dt = (cur.passedMs - prev.passedMs) / 1000;
      if (dk > 0.001 && dt >= 0) segmentPace = dt / dk;
    } else if (cur.checkpoint_km > 0.001 && elapsedSec >= 0) {
      segmentPace = elapsedSec / cur.checkpoint_km;
    }
    if (segmentPace != null && (!Number.isFinite(segmentPace) || segmentPace <= 0)) segmentPace = null;
    views.push({
      id: cur.id,
      checkpointKm: Math.round(cur.checkpoint_km * 100) / 100,
      checkpointLabel: checkpointLabelFor(cur.checkpoint_km, distance),
      isFinish: isFinishCheckpoint(cur.checkpoint_km, distance),
      passedAt: cur.passed_at,
      passedAtMs: cur.passedMs,
      source: normalizeSplitSource(cur.source),
      note: cur.note ?? null,
      segmentPaceSecPerKm: segmentPace,
      elapsedSec,
    });
  }

  const finishView = [...views].reverse().find((v) => v.isFinish) ?? null;
  const nonFinish = views.filter((v) => !v.isFinish);
  const lastActual = nonFinish.length > 0 ? nonFinish[nonFinish.length - 1] : null;

  if (finishView) {
    const overallPace = finishView.elapsedSec > 0 && distance > 0 ? finishView.elapsedSec / distance : null;
    return {
      runnerId: runner.id,
      splits: views,
      lastActual: finishView,
      finished: true,
      finishedAtMs: finishView.passedAtMs,
      progressKm: distance,
      progressIsActual: true,
      usesActualPosition: true,
      paceSecPerKm: overallPace,
      paceSource: overallPace != null ? "measured" : "none",
      nextCheckpoint: null,
      finishEtaMs: finishView.passedAtMs,
      finishEtaIsActual: true,
      startMs,
      started,
      sinceLastSplitSec: Math.max(0, (nowMs - finishView.passedAtMs) / 1000),
    };
  }

  // 페이스 결정: 최근 실측 구간 페이스 → 목표 페이스 → 없음
  let paceSecPerKm: number | null = null;
  let paceSource: RunnerProjection["paceSource"] = "none";
  if (lastActual && lastActual.segmentPaceSecPerKm != null) {
    paceSecPerKm = lastActual.segmentPaceSecPerKm;
    paceSource = "measured";
  } else if (runner.target_pace_sec_per_km != null && runner.target_pace_sec_per_km > 0) {
    paceSecPerKm = runner.target_pace_sec_per_km;
    paceSource = "target";
  }

  const lastKm = lastActual?.checkpointKm ?? 0;
  const refMs = lastActual?.passedAtMs ?? startMs;
  const checkpoints = checkpointOptions(distance);
  const nextBase = checkpoints.find((c) => c.km > lastKm + 0.001) ?? null;

  if (paceSecPerKm == null || !Number.isFinite(paceSecPerKm) || paceSecPerKm <= 0) {
    return {
      runnerId: runner.id,
      splits: views,
      lastActual,
      finished: false,
      finishedAtMs: null,
      progressKm: lastActual ? Math.min(distance, lastKm) : 0,
      progressIsActual: Boolean(lastActual),
      usesActualPosition: Boolean(lastActual),
      paceSecPerKm: null,
      paceSource: "none",
      nextCheckpoint: nextBase
        ? {
            km: nextBase.km,
            label: nextBase.label,
            isFinish: nextBase.isFinish,
            etaMs: Number.NaN,
            overdue: false,
          }
        : null,
      finishEtaMs: null,
      finishEtaIsActual: false,
      startMs,
      started,
      sinceLastSplitSec: lastActual ? Math.max(0, (nowMs - lastActual.passedAtMs) / 1000) : null,
    };
  }

  const elapsedSinceRefSec = started ? Math.max(0, (nowMs - refMs) / 1000) : 0;
  const projectedKm = lastKm + elapsedSinceRefSec / paceSecPerKm;
  const progressKm = Math.min(distance, Math.max(lastKm, projectedKm));
  const progressIsActual = lastActual != null && Math.abs(progressKm - lastKm) < 0.005;
  const nextCheckpoint: NextCheckpointProjection | null = nextBase
    ? {
        km: nextBase.km,
        label: nextBase.label,
        isFinish: nextBase.isFinish,
        etaMs: refMs + (nextBase.km - lastKm) * paceSecPerKm * 1000,
        overdue: started && nowMs > refMs + (nextBase.km - lastKm) * paceSecPerKm * 1000,
      }
    : null;
  const finishEtaMs = refMs + (distance - lastKm) * paceSecPerKm * 1000;

  return {
    runnerId: runner.id,
    splits: views,
    lastActual,
    finished: false,
    finishedAtMs: null,
    progressKm,
    progressIsActual,
    usesActualPosition: false,
    paceSecPerKm,
    paceSource,
    nextCheckpoint,
    finishEtaMs,
    finishEtaIsActual: false,
    startMs,
    started,
    sinceLastSplitSec: lastActual ? Math.max(0, (nowMs - lastActual.passedAtMs) / 1000) : null,
  };
}

/* ------------------------------------------------------------------ */
/* 코스 좌표 (간단 GPX JSON)                                            */
/* ------------------------------------------------------------------ */

/** DB의 course_gpx_json → 정규화된 [lat, lng, km][] (2개 이상 유효 좌표일 때만) */
export function normalizeCoursePoints(raw: unknown): CoursePoint[] | null {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(value)) return null;
  const points: CoursePoint[] = [];
  for (const item of value) {
    let lat: number, lng: number, km: number;
    if (Array.isArray(item) && item.length >= 3) {
      lat = Number(item[0]);
      lng = Number(item[1]);
      km = Number(item[2]);
    } else if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      lat = Number(o.lat);
      lng = Number(o.lng);
      km = Number(o.km);
    } else {
      continue;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(km)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || km < 0) continue;
    points.push([Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6, Math.round(km * 1000) / 1000]);
  }
  if (points.length < 2) return null;
  points.sort((a, b) => a[2] - b[2]);
  if (points.length > 600) {
    const step = (points.length - 1) / 599;
    const sampled: CoursePoint[] = [];
    for (let i = 0; i < 599; i++) sampled.push(points[Math.round(i * step)]);
    sampled.push(points[points.length - 1]);
    return sampled;
  }
  return points;
}

/** 코스 위 km 지점의 [lat, lng] 선형 보간 */
export function interpolateCoursePoint(points: CoursePoint[] | null | undefined, km: number): { lat: number; lng: number } | null {
  if (!points || points.length === 0) return null;
  if (points.length === 1) return { lat: points[0][0], lng: points[0][1] };
  if (km <= points[0][2]) return { lat: points[0][0], lng: points[0][1] };
  const last = points[points.length - 1];
  if (km >= last[2]) return { lat: last[0], lng: last[1] };
  for (let i = 1; i < points.length; i++) {
    const b = points[i];
    if (km > b[2]) continue;
    const a = points[i - 1];
    const span = b[2] - a[2];
    const t = span > 0 ? (km - a[2]) / span : 0;
    return { lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t };
  }
  return { lat: last[0], lng: last[1] };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * GPX XML → 단순화된 코스 좌표 [lat, lng, km][]
 *  · <trkpt> 우선, 없으면 <rtept> 사용 · 누적 거리(km) 계산 · 최대 300개 지점으로 균등 샘플링
 *  · DOMParser 없이 동작하는 정규식 파서(서버·클라이언트 공용)
 */
export function parseGpxToCourse(
  xml: string,
): { ok: true; points: CoursePoint[]; totalKm: number; rawPointCount: number } | { ok: false; error: string } {
  if (typeof xml !== "string" || xml.length < 20) return { ok: false, error: "GPX 파일 내용이 비어 있어요." };
  if (xml.length > 2_500_000) return { ok: false, error: "GPX 파일이 너무 커요(2.5MB 이하)." };

  let tags = xml.match(/<trkpt\b[^>]*>/g) ?? [];
  if (tags.length < 2) tags = xml.match(/<rtept\b[^>]*>/g) ?? [];
  if (tags.length < 2) return { ok: false, error: "GPX 파일에서 경로 좌표(trkpt)를 찾지 못했어요." };

  const raw: Array<[number, number]> = [];
  for (const tag of tags) {
    const latM = /\blat\s*=\s*["']([+-]?\d+(?:\.\d+)?)["']/i.exec(tag);
    const lonM = /\blon\s*=\s*["']([+-]?\d+(?:\.\d+)?)["']/i.exec(tag);
    if (!latM || !lonM) continue;
    const lat = Number(latM[1]);
    const lng = Number(lonM[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    raw.push([lat, lng]);
  }
  if (raw.length < 2) return { ok: false, error: "GPX 파일에서 유효한 좌표를 찾지 못했어요." };

  const full: CoursePoint[] = [[raw[0][0], raw[0][1], 0]];
  let total = 0;
  for (let i = 1; i < raw.length; i++) {
    const [lat, lng] = raw[i];
    const [pLat, pLng] = raw[i - 1];
    const step = haversineKm(pLat, pLng, lat, lng);
    if (step < 0.0005) continue; // 같은 지점 중복 제거
    total += step;
    full.push([lat, lng, Math.round(total * 1000) / 1000]);
  }
  if (full.length < 2 || total < 0.1) return { ok: false, error: "코스 거리가 너무 짧아요." };

  let sampled = full;
  const MAX = 300;
  if (full.length > MAX) {
    sampled = [];
    const step = (full.length - 1) / (MAX - 1);
    for (let i = 0; i < MAX; i++) sampled.push(full[Math.round(i * step)]);
    sampled[0] = full[0];
    sampled[sampled.length - 1] = full[full.length - 1];
  }

  return {
    ok: true,
    points: sampled.map((p) => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6, Math.round(p[2] * 1000) / 1000]),
    totalKm: Math.round(total * 100) / 100,
    rawPointCount: raw.length,
  };
}

/** datetime-local("2026-12-23T09:30") 또는 ISO 문자열 → ISO UTC 문자열. 해석 불가면 null */
export function parsePassedAtInput(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  let ms: number;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    ms = Date.parse(`${raw.length === 16 ? `${raw}:00` : raw}+09:00`);
  } else {
    ms = Date.parse(raw);
  }
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

/** ISO 시각 → KST datetime-local 입력값("YYYY-MM-DDTHH:mm") */
export function isoToKstInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

/** 응원 한 줄 정리 — 공백 정리 + 최대 길이 제한 */
export function cleanCheerText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

/** 공유 링크 경로 — share_code 기준(짧고 기억하기 쉬움) */
export function liveSharePath(shareCode: string): string {
  return `/live/${shareCode}`;
}

/**
 * /api/live 공개 GET 응답(응원방 목록·상태) 전용 CDN 엣지 캐시 지시어.
 *  · 15초 폴링 트래픽을 Vercel 엣지 캐시에서 흡수한다(추가 비용 0).
 *  · 세션·개인 데이터가 없는 공개 응답에만 붙인다 — 회원 전용 응답·쓰기 응답에 절대 사용 금지.
 */
export const LIVE_PUBLIC_CACHE_CONTROL = "public, s-maxage=3, stale-while-revalidate=10";
/**
 * 응원·배번 등록 직후 클라이언트가 즉시 최신 상태를 가져올 때(?fresh=1) — CDN 캐시를 거치지 않고
 * 서버에서 바로 읽는다. 캐시하면 안 되는 응답이라 no-store 로 내려보낸다.
 */
export const LIVE_FRESH_CACHE_CONTROL = "private, no-store, max-age=0, must-revalidate";
