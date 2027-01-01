"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import {
  localizeRaceKeyLabel,
  localizeRunActivityLabel,
  localizeVdotHint,
  localizeVdotLevel,
  localizeVdotLowSampleBadge,
  localizeVo2MaxDate,
} from "@/lib/i18n/labels";

import type { VdotChecklistData, VdotDetailRun, VdotPbSummary, VdotSourceInfo } from "@/lib/vdot-detail-data";
import { canUseStrengthLibraryTools } from "@/lib/strength-library-access";
import { formatVo2MaxValue, type GarminVo2Max } from "@/lib/garmin-vo2max";
import { todayKstDateKey } from "@/lib/kst";
import {
  KARVONEN_DEFAULT_HR_REST,
  computeKarvonenVdotEstimate,
  type KarvonenEstimate,
  type KarvonenHrMaxSource,
  type KarvonenHrRestSource,
  type KarvonenRun,
} from "@/lib/vdot-karvonen";
import {
  DEFAULT_HR_MAX,
  DEFAULT_SESSION_TAB,
  HR_MAX_MAX,
  HR_MAX_MIN,
  HR_REST_MAX,
  HR_REST_MIN,
  buildHrZones,
  buildLtRanges,
  buildSessionForTab,
  buildSessionShareText,
  clampHrMax,
  computeRunIntensity,
  estimateZoneLabel,
  estimateZonePhrase,
  formatMinuteLabel,
  formatPaceMinSec,
  formatPaceRange,
  getSessionTab,
  getSessionTabs,
  hrSettingsStorageKey,
  isValidHrRest,
  karvonenActive,
  normalizeGarminMaxHr,
  parseStoredHrSettings,
  serializeHrSettings,
  type ChecklistState,
  type SessionPaces,
  type SessionTabKey,
  type StoredHrSettings,
} from "@/lib/vdot-hr-zones";
import { buildVdotResultFromVdot, formatRaceTime, type RaceDistanceKey } from "@/lib/vdot";
import { PaceTopCircularCarousel } from "@/components/pace-top-circular-carousel";
import {
  PaceHrLtCard,
  PaceRecentRunCard,
  PaceWeeklyScheduleCard,
  PaceZonesCard,
} from "@/components/pace-top-slide-cards";
import { RunStickerModal } from "@/components/run-sticker-modal";
import { getPaceTopMessages } from "@/lib/pace-top-carousel";
import type { PaceWeeklyScheduleModel } from "@/lib/pace-weekly-schedule";
import { buildStickerRecord } from "@/lib/run-sticker";
import { STRENGTH_VIDEO_IDS } from "@/lib/strength-video-assets";

export type VdotDetailViewProps = {
  /** 로그인한 회원 id — localStorage 심박 설정을 계정별로 분리하는 데 쓴다 */
  memberId: string;
  /** 플랫폼 관리자(platform_admin)일 때만 상단에 「맞춤 훈련 생성기」 버튼을 노출한다 */
  isPlatformAdmin?: boolean;
  runs: VdotDetailRun[];
  vdot: number | null;
  vdotHint: string | null;
  /** 최근 가민 기준 VDOT 메타 — 표본 부족 배지 표시용 */
  vdotSource?: VdotSourceInfo | null;
  /** 수기 PB 기준 VDOT 예상 완주 기록 (PB 기준 탭) */
  pbVdot?: VdotPbSummary | null;
  checklist: VdotChecklistData;
  defaultRunId: string | null;
  defaultHrMax?: number;
  /** 사용자가 직접 입력한 심박 설정이 없을 때의 기본 최대심박 출처 */
  defaultHrMaxSource?: KarvonenHrMaxSource;
  /** birth_date6 기반 나이(세) — 최대심박 나이 추정 라벨용 */
  ageYears?: number | null;
  /** 본인 가민 기록 중 최고 심박수 — HRmax 1탭 제안용 */
  garminMaxHr?: number | null;
  /** 가민 웰니스에 저장된 안정시 심박 — 없으면 null */
  garminRestingHr?: number | null;
  /** 카르보넨(%HRR) VDOT 추정용 최근 90일 러닝 기록 */
  predictionRuns?: KarvonenRun[];
  /** 로그인한 본인이 가민 연동을 마쳤는지 (연동 완료 + 기록 0건이면 대기 안내 배지) */
  isGarminConnected?: boolean;
  /** 카카오톡 인앱 브라우저(KAKAOTALK UA)로 열렸는지 — 짧은 브라우저 열기 안내 1줄 */
  isKakaoTalk?: boolean;
  /** 가민 연동 복귀 결과 (?garmin=connected | error) */
  garminResult?: "connected" | "error" | null;
  /** 실제 가민 VO2 Max (가민이 기록한 값만 · 없으면 null → 표시하지 않음) */
  garminVo2Max?: GarminVo2Max | null;
  /** 상단 슬라이드 ① 이번 주 주간 러닝 스케줄 (loadMemberAssignedPlan → buildPaceWeeklySchedule, 플랜 없으면 { state: "empty" }) */
  weeklySchedule?: PaceWeeklyScheduleModel | null;
};

/** localStorage 는 외부 저장소 — 구독 이벤트 없이 하이드레이션 후 스냅샷만 읽는다 */
const subscribeHrStorage = () => () => {};

function readStoredHrSettingsRaw(key: string | null): string | null {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 클립보드 복사 — navigator.clipboard 실패 시 textarea + execCommand (구형·삼성 인터넷 폴백) */
async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** 가민 기록이 없는 로그인 회원의 직접 입력 시작값 — 예시값 그대로 두고 거리·시간·심박수를 바로 수정할 수 있다 */
const SAMPLE_MANUAL_INPUT = { dist: "10.01", min: "46", sec: "13", hr: "121" } as const;
/** 「전 국가대표 · 현장 코칭 노하우 설계」 참고 팝업 — 문구는 messages.pace.p1~p4 에서 가져온다 */

type PaceInfo = { fast: number; slow: number; name: string; purpose: string };

function fmtKm(value: number): string {
  return value.toFixed(2).replace(/\.?0+$/, "");
}

/** 코치 팁 문자열의 **굵게** 마크업을 <b> 로 바꾼다 */
function renderEmphasis(text: string): React.ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <b key={i} className="font-extrabold text-slate-800">
          {part.slice(2, -2)}
        </b>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
}

/** 운동 시간 — 초 2자리 고정 (예: "46분 08초" · en: "46m 08s") */
function formatRunDuration(seconds: number, pm: Messages["pace"]): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return formatMessage(pm.durationHm, { h, m: String(m).padStart(2, "0") });
  if (m > 0) {
    return s > 0
      ? formatMessage(pm.durationMs, { m, s: String(s).padStart(2, "0") })
      : formatMessage(pm.durationM, { m });
  }
  return formatMessage(pm.durationS, { s });
}

function SectionTitle({
  no,
  title,
  children,
}: {
  no: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <h2 className="flex items-start gap-2 text-[17px] font-extrabold leading-snug tracking-tight text-slate-900">
        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-600 text-[11px] font-extrabold text-white">
          {no}
        </span>
        <span>{title}</span>
      </h2>
      {children ? <div className="mt-1.5 text-[13px] leading-[1.7] text-slate-600">{children}</div> : null}
    </div>
  );
}

function Stat({
  label,
  value,
  testId,
}: {
  label: string;
  value: React.ReactNode;
  testId?: string;
}) {
  return (
    <div>
      <div className="text-[11px] font-bold text-slate-400">{label}</div>
      <div className="mt-1 text-[21px] font-extrabold leading-tight tracking-tight text-slate-900 tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

/** 강도 % 위치를 표시하는 색상 구간 위 마커 */
function intensityColor(pct: number): string {
  if (pct < 55) return "#94a3b8";
  if (pct < 65) return "#94a3b8";
  if (pct < 75) return "#3b82f6";
  if (pct < 82) return "#22c55e";
  if (pct < 88) return "#a3b018";
  if (pct < 92) return "#f59e0b";
  if (pct < 95) return "#f97316";
  return "#ef4444";
}

const STATE_META: Record<ChecklistState, { chip: string; dot: string }> = {
  ok: {
    chip: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    dot: "bg-emerald-500",
  },
  partial: {
    chip: "bg-amber-50 text-amber-700 ring-amber-200",
    dot: "bg-amber-500",
  },
  missing: {
    chip: "bg-slate-100 text-slate-500 ring-slate-200",
    dot: "bg-slate-300",
  },
};

function stateLabel(pm: Messages["pace"], state: ChecklistState): string {
  if (state === "ok") return pm.stateOk;
  if (state === "partial") return pm.statePartial;
  return pm.stateMissing;
}

export function VdotDetailView({
  memberId,
  isPlatformAdmin = false,
  runs,
  vdot,
  vdotHint,
  vdotSource = null,
  pbVdot = null,
  checklist,
  defaultRunId,
  defaultHrMax = DEFAULT_HR_MAX,
  defaultHrMaxSource = "default",
  ageYears = null,
  garminMaxHr = null,
  garminRestingHr = null,
  predictionRuns = [],
  isGarminConnected = false,
  isKakaoTalk = false,
  garminResult = null,
  garminVo2Max = null,
  weeklySchedule = null,
}: VdotDetailViewProps) {
  const { locale, m } = useI18n();
  const pm = m.pace;
  const pt = getPaceTopMessages(locale);
  const sessionTabs = getSessionTabs(locale);
  const initialRun = runs.find((r) => r.id === defaultRunId) ?? runs.find((r) => r.avgHr != null) ?? runs[0] ?? null;
  // 가민 기록이 없는 회원은 「직접 입력」 탭을 기본으로 열고 예시값(10.01km · 46:13 · 121bpm)으로 시작한다
  const hasGarminRuns = runs.length > 0;
  // 연동은 돼 있는데 아직 러닝 기록이 0건 — "연동이 안 됐다"고 오해하지 않도록 대기 안내 배지를 띄운다
  const garminConnectedWaiting = isGarminConnected && !hasGarminRuns;

  const [mode, setMode] = useState<"garmin" | "manual">(hasGarminRuns ? "garmin" : "manual");
  // 예상 완주 기록 기준 탭 — 가민 기록이 있으면 「최근 가민 기준」부터, 없으면 「PB 기준」
  const [predictionSource, setPredictionSource] = useState<"garmin" | "pb">(vdot != null ? "garmin" : "pb");
  const [runId, setRunId] = useState<string>(initialRun?.id ?? "");
  const [manualDist, setManualDist] = useState<string>(initialRun ? String(initialRun.distanceKm) : SAMPLE_MANUAL_INPUT.dist);
  const [manualMin, setManualMin] = useState<string>(initialRun ? String(Math.floor(initialRun.durationSec / 60)) : SAMPLE_MANUAL_INPUT.min);
  const [manualSec, setManualSec] = useState<string>(initialRun ? String(initialRun.durationSec % 60) : SAMPLE_MANUAL_INPUT.sec);
  const [manualHr, setManualHr] = useState<string>(initialRun?.avgHr != null ? String(initialRun.avgHr) : SAMPLE_MANUAL_INPUT.hr);

  // 3번 섹션 E·M·T·I·R 가로 탭 — 기본은 기존 T(역치) 탭
  const [sessionTab, setSessionTab] = useState<SessionTabKey>(DEFAULT_SESSION_TAB);
  const [sessionOptions, setSessionOptions] = useState<Record<SessionTabKey, number>>(
    () => Object.fromEntries(sessionTabs.map((t) => [t.key, t.defaultValue])) as Record<SessionTabKey, number>,
  );

  // 내 심박 설정(HRmax·HRrest·카르보넨) — 회원 id 별 localStorage 에 자동 저장/복원.
  // · 서버·하이드레이션 첫 렌더는 기본값(175) → 하이드레이션 후 저장값 스냅샷으로 전환(불일치 없음)
  // · 사용자가 값을 바꾸면 override 에 반영하고 그 자리에서 localStorage 에 저장한다
  const memberStorageKey = hrSettingsStorageKey(memberId);
  const storedHrRaw = useSyncExternalStore(
    subscribeHrStorage,
    () => readStoredHrSettingsRaw(memberStorageKey),
    () => null,
  );
  const storedHrSettings = useMemo(() => parseStoredHrSettings(storedHrRaw), [storedHrRaw]);
  const [hrSettingsOverride, setHrSettingsOverride] = useState<StoredHrSettings | null>(null);
  const userHrSettings = hrSettingsOverride ?? storedHrSettings;
  const hrSettings: StoredHrSettings = userHrSettings ??
    { hrMax: clampHrMax(defaultHrMax), hrRestStr: "", useKarvonen: false };
  const hrMax = hrSettings.hrMax;
  const hrRestStr = hrSettings.hrRestStr;
  const useKarvonen = hrSettings.useKarvonen;
  const persistHrSettings = (next: StoredHrSettings) => {
    setHrSettingsOverride(next);
    if (!memberStorageKey) return;
    try {
      window.localStorage.setItem(memberStorageKey, serializeHrSettings(next));
    } catch {
      // 저장 실패는 무시 — 이번 세션 입력값은 그대로 동작한다
    }
  };
  const handleHrMaxChange = (value: number) => {
    const nextHrMax = clampHrMax(value);
    persistHrSettings({
      hrMax: nextHrMax,
      hrRestStr,
      useKarvonen: isValidHrRest(hrRest, nextHrMax) ? useKarvonen : false,
    });
  };
  const handleHrRestChange = (value: string) => {
    const nextRest = value.trim() === "" ? null : Number(value);
    persistHrSettings({
      hrMax,
      hrRestStr: value,
      useKarvonen: isValidHrRest(nextRest, hrMax) ? useKarvonen : false,
    });
  };
  const handleKarvonenToggle = () => {
    persistHrSettings({ hrMax, hrRestStr, useKarvonen: !useKarvonen });
  };
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  // 투명 PNG 스티커 공유 모달 — 지금 선택한 가민 러닝 기록 기준
  const [stickerOpen, setStickerOpen] = useState(false);
  const closeSticker = useCallback(() => setStickerOpen(false), [setStickerOpen]);
  // 「전 국가대표 · 현장 코칭 노하우 설계」 배지 버튼 → 설계 참고 팝업 (✕ · 배경 · Esc 닫기)
  const [coachModalOpen, setCoachModalOpen] = useState(false);
  const closeCoachModal = useCallback(() => setCoachModalOpen(false), [setCoachModalOpen]);
  useEffect(() => {
    if (!coachModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCoachModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [coachModalOpen]);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const garminMaxHrSuggest = normalizeGarminMaxHr(garminMaxHr);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const hrRest = hrRestStr.trim() === "" ? null : Number(hrRestStr);
  const hrRestValid = isValidHrRest(hrRest, hrMax);
  const karv = karvonenActive(hrMax, hrRest, useKarvonen);

  // 카르보넨(%HRR) VDOT 추정에 쓰는 유효 심박 설정
  //  · 최대심박: 사용자가 입력·변경한 설정값이 있으면 그것, 없으면 서버 기본값(가민 실측 최고 또는 나이 추정)
  //  · 안정시심박: 입력값(유효) → 가민 웰니스 저장값 → 기본 추정 60 · 출처는 karvonen 추정 로직에 그대로 넘긴다
  const userHrRest = hrRestValid && hrRest != null ? Number(hrRestStr) : null;
  const garminRestingValid = garminRestingHr != null && isValidHrRest(garminRestingHr, hrMax);
  const effectiveHrRest = userHrRest ?? (garminRestingValid && garminRestingHr != null ? garminRestingHr : KARVONEN_DEFAULT_HR_REST);
  const effectiveHrRestSource: KarvonenHrRestSource =
    userHrRest != null ? "user" : garminRestingValid ? "garmin_wellness" : "default";
  const effectiveHrMaxSource: KarvonenHrMaxSource = userHrSettings ? "user" : defaultHrMaxSource;
  const karvonen = useMemo<KarvonenEstimate | null>(() => {
    if (!predictionRuns || predictionRuns.length === 0) return null;
    return computeKarvonenVdotEstimate({
      runs: predictionRuns,
      today: todayKstDateKey(),
      hrMax,
      hrMaxSource: effectiveHrMaxSource,
      hrRest: effectiveHrRest,
      hrRestSource: effectiveHrRestSource,
      garminVo2Max: garminVo2Max?.value ?? null,
      ageYears,
    });
  }, [predictionRuns, hrMax, effectiveHrMaxSource, effectiveHrRest, effectiveHrRestSource, garminVo2Max, ageYears]);

  const garminRun = mode === "garmin" ? (runs.find((r) => r.id === runId) ?? null) : null;
  const stickerRecord = useMemo(
    () =>
      garminRun
        ? buildStickerRecord({
            id: garminRun.id,
            dateKey: garminRun.dateKey,
            distanceKm: garminRun.distanceKm,
            durationSec: garminRun.durationSec,
            paceSecPerKm: garminRun.paceSecPerKm,
            avgHr: garminRun.avgHr,
            maxHr: garminRun.maxHr,
            cadenceSpm: garminRun.cadenceSpm ?? null,
            caloriesKcal: garminRun.caloriesKcal ?? null,
            elevationGainM: garminRun.elevationGainM ?? null,
            elevationLossM: garminRun.elevationLossM ?? null,
            activityLabel: garminRun.activityLabel,
            laps: garminRun.laps ?? [],
            routePoints: garminRun.routePoints ?? [],
          })
        : null,
    [garminRun],
  );

  const manualDistNum = Number(manualDist);
  const manualDistValid =
    manualDist.trim() !== "" && Number.isFinite(manualDistNum) && manualDistNum >= 0.1 && manualDistNum <= 300;
  const manualMinNum = manualMin.trim() === "" ? 0 : Number(manualMin);
  const manualSecNum = manualSec.trim() === "" ? 0 : Number(manualSec);
  const manualDurationSec =
    Number.isFinite(manualMinNum) && Number.isFinite(manualSecNum) && manualMinNum >= 0 && manualSecNum >= 0 && manualSecNum < 60
      ? Math.round(manualMinNum) * 60 + Math.round(manualSecNum)
      : 0;
  const manualDurationValid = manualDurationSec > 0;
  const manualHrNum = manualHr.trim() === "" ? null : Number(manualHr);
  const manualHrValid = manualHrNum != null && Number.isFinite(manualHrNum) && manualHrNum >= 40 && manualHrNum <= 250;

  const activeRun: {
    label: string;
    distanceKm: number | null;
    durationSec: number | null;
    paceSecPerKm: number | null;
    avgHr: number | null;
    maxHr: number | null;
    deviceName: string | null;
  } =
    mode === "garmin"
      ? garminRun
        ? {
            label: `${garminRun.dateLabel} · ${localizeRunActivityLabel(garminRun.activityLabel, locale)}`,
            distanceKm: garminRun.distanceKm,
            durationSec: garminRun.durationSec,
            paceSecPerKm: garminRun.paceSecPerKm,
            avgHr: garminRun.avgHr,
            maxHr: garminRun.maxHr,
            deviceName: garminRun.deviceName,
          }
        : { label: pm.noRunsOption, distanceKm: null, durationSec: null, paceSecPerKm: null, avgHr: null, maxHr: null, deviceName: null }
      : {
          label: pm.modeManual,
          distanceKm: manualDistValid ? manualDistNum : null,
          durationSec: manualDurationValid ? manualDurationSec : null,
          paceSecPerKm: manualDistValid && manualDurationValid ? manualDurationSec / manualDistNum : null,
          avgHr: manualHrValid ? Math.round(Number(manualHrNum)) : null,
          maxHr: null,
          deviceName: null,
        };

  const zones = useMemo(
    () => buildHrZones({ hrMax, hrRest, useKarvonen: karv, locale }),
    [hrMax, hrRest, karv, locale],
  );
  const lt = useMemo(() => buildLtRanges({ hrMax, hrRest, useKarvonen: karv }), [hrMax, hrRest, karv]);
  const intensity = computeRunIntensity({ avgHr: activeRun.avgHr, hrMax, hrRest, useKarvonen: karv });

  // 최근 가민 기준 VDOT — 카르보넨(%HRR) 추정이 있으면 그것을 쓰고, 없으면 기존 최고 기록 기준 VDOT 로 폴백
  const effectiveVdot = karvonen?.vdot ?? vdot;
  const vdotResult = useMemo(
    () => (effectiveVdot != null ? buildVdotResultFromVdot(effectiveVdot) : null),
    [effectiveVdot],
  );
  const paceMap: Record<string, PaceInfo> = {};
  if (vdotResult) {
    for (const z of vdotResult.zones) {
      paceMap[z.key] = { fast: z.fastSecPerKm, slow: z.slowSecPerKm, name: z.name, purpose: z.purpose };
    }
  }

  // 본인 VDOT 참고 페이스(E·M·T·I·R)를 선택 탭 세션에 실시간 연동
  const sessionPaces: SessionPaces = {};
  for (const key of ["E", "M", "T", "I", "R"] as const) {
    const info = paceMap[key];
    if (info) sessionPaces[key] = { fast: info.fast, slow: info.slow };
  }
  const sessionTabDef = getSessionTab(sessionTab, locale);
  const sessionOption = sessionOptions[sessionTab];
  const session = buildSessionForTab(sessionTab, {
    hrMax,
    hrRest,
    useKarvonen: karv,
    value: sessionOption,
    paces: sessionPaces,
    locale,
  });
  // Sub-Threshold 빌드업 세션은 3번 섹션의 T 탭에서 그대로 볼 수 있다
  // 이 VDOT 기준 예상 완주 기록 4종 (5K · 10K · 하프 · 풀) — 기존 buildVdotResultFromVdot.predictions 재사용
  const racePredictions = vdotResult
    ? vdotResult.predictions.map((p) => ({
        key: p.key,
        label: localizeRaceKeyLabel(p.key, locale, p.key === "full" ? "풀" : p.label),
        time: formatRaceTime(p.seconds),
      }))
    : [];
  const karvonenPredictions = karvonen
    ? karvonen.predictions.map((p) => ({
        key: p.key,
        label: localizeRaceKeyLabel(p.key, locale, p.key === "full" ? "풀" : p.label),
        time: p.time,
        rangeLow: p.rangeLow,
        rangeHigh: p.rangeHigh,
        penaltyPct: p.penaltyPct,
      }))
    : [];
  const pbPredictions = pbVdot
    ? pbVdot.predictions.map((p) => ({
        key: p.key,
        label: localizeRaceKeyLabel(p.key, locale, p.label),
        time: p.time ?? "",
      }))
    : [];
  const hasGarminVdot = vdotResult != null;
  const hasPbVdot = pbVdot != null;
  // 선택한 기준이 없으면 있는 쪽으로 자동 폴백
  const activePredictionSource: "garmin" | "pb" =
    predictionSource === "pb"
      ? hasPbVdot
        ? "pb"
        : "garmin"
      : hasGarminVdot
        ? "garmin"
        : "pb";
  const garminTabActive = activePredictionSource === "garmin";
  const karvonenActiveForCard = garminTabActive && karvonen != null;
  const activePredictions: Array<{
    key: RaceDistanceKey;
    label: string;
    time: string;
    rangeLow?: string;
    rangeHigh?: string;
    penaltyPct?: number;
  }> =
    activePredictionSource === "pb" && pbVdot
      ? pbPredictions
      : karvonen
        ? karvonenPredictions
        : racePredictions;
  const activeVdotLabel =
    activePredictionSource === "pb" ? (pbVdot?.vdotLabel ?? null) : (vdotResult?.vdotLabel ?? null);
  const activeLowSample = !karvonenActiveForCard && garminTabActive && Boolean(vdotSource?.lowSample);

  const handleCopySession = async () => {
    const text = buildSessionShareText({
      tab: sessionTab,
      session,
      hrMax,
      hrRest,
      useKarvonen: karv,
      locale,
    });
    const copied = await copyTextToClipboard(text);
    setCopyState(copied ? "copied" : "failed");
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopyState("idle");
      copyTimerRef.current = null;
    }, 2000);
  };

  const applyGarminMaxHr = (value: number) => {
    handleHrMaxChange(value);
  };

  const paceText = activeRun.paceSecPerKm != null ? `${formatPaceMinSec(activeRun.paceSecPerKm)}/km` : "—";
  const durationText = activeRun.durationSec != null ? formatRunDuration(activeRun.durationSec, pm) : "—";
  const distanceText = activeRun.distanceKm != null ? `${fmtKm(activeRun.distanceKm)} km` : "—";
  const hrText = activeRun.avgHr != null ? `${activeRun.avgHr} bpm` : "—";
  const intensityPercentText = intensity ? `${intensity.percent.toFixed(1)}%` : "—";
  const zoneLabelText = intensity ? estimateZoneLabel(intensity.clamped, locale) : pm.zoneUnknown;
  const intensityZoneColor = intensity ? intensityColor(intensity.clamped) : "#cbd5e1";

  const coachZonePhrase = intensity ? estimateZonePhrase(intensity.clamped, locale) : "";
  const coachNote =
    activeRun.avgHr != null && activeRun.paceSecPerKm != null && activeRun.durationSec != null && intensity
      ? formatMessage(pm.coachNote, {
          pace: formatPaceMinSec(activeRun.paceSecPerKm),
          duration: formatRunDuration(activeRun.durationSec, pm),
          hr: activeRun.avgHr,
          hrr: intensity.mode === "hrr" ? formatMessage(pm.coachNoteHrr, { pct: intensity.percent.toFixed(1) }) : "",
          zone: coachZonePhrase,
        })
      : null;

  const checklistItems: Array<{ label: string; purpose: string; state: ChecklistState; note: string }> = [
    {
      label: pm.checkHrMax,
      purpose: pm.checkHrMaxPurpose,
      state: "missing",
      note:
        checklist.maxObservedHr != null
          ? formatMessage(pm.checkHrMaxNoteObs, { obs: checklist.maxObservedHr, hrMax })
          : formatMessage(pm.checkHrMaxNote, { hrMax }),
    },
    {
      label: pm.checkHrRest,
      purpose: pm.checkHrRestPurpose,
      state: hrRestValid ? "ok" : "missing",
      note: hrRestValid ? formatMessage(pm.checkHrRestNoteOk, { hrRest: hrRest ?? "" }) : pm.checkHrRestNote,
    },
    {
      label: pm.checkPb,
      purpose: pm.checkPbPurpose,
      state: checklist.pb5k || checklist.pb10k ? "ok" : "missing",
      note:
        checklist.pb5k || checklist.pb10k
          ? formatMessage(pm.checkPbNote, { pb5k: checklist.pb5k ?? "—", pb10k: checklist.pb10k ?? "—" })
          : pm.checkPbNoteNone,
    },
    {
      label: pm.checkLong,
      purpose: pm.checkLongPurpose,
      state: checklist.longRunCount > 0 ? "partial" : "missing",
      note:
        checklist.longRunCount > 0 && checklist.longRunSummary
          ? formatMessage(pm.checkLongNote, { count: checklist.longRunCount, summary: checklist.longRunSummary })
          : pm.checkLongNoteNone,
    },
    {
      label: pm.checkLactate,
      purpose: pm.checkLactatePurpose,
      state: checklist.hasGarminLactate ? "ok" : "missing",
      note: checklist.hasGarminLactate ? pm.checkLactateNoteOk : pm.checkLactateNote,
    },
    {
      label: pm.checkTreadmill,
      purpose: pm.checkTreadmillPurpose,
      state: checklist.hasTreadmillSlope ? "ok" : "missing",
      note:
        checklist.treadmillRunCount > 0
          ? formatMessage(pm.checkTreadmillNote, { count: checklist.treadmillRunCount })
          : pm.checkTreadmillNoteNone,
    },
  ];

  const paceOrder: Array<{ key: "E" | "M" | "T" | "I" | "R"; label: string }> = [
    { key: "E", label: pm.paceLabelE },
    { key: "M", label: pm.paceLabelM },
    { key: "T", label: pm.paceLabelT },
    { key: "I", label: pm.paceLabelI },
    { key: "R", label: pm.paceLabelR },
  ];

  // 상단 슬라이드 ② 최근 러닝 기록 목록(최신 3건) · ③ VDOT 페이스 존 요약 데이터
  const recentRunItems = runs.slice(0, 3).map((r) => ({
    id: r.id,
    shortDateLabel: r.shortDateLabel,
    distanceLabel: `${fmtKm(r.distanceKm)} km`,
    paceLabel: r.paceSecPerKm != null && r.paceSecPerKm > 0 ? `${formatPaceMinSec(r.paceSecPerKm)}/km` : "—",
    hrLabel: r.avgHr != null ? `${r.avgHr} bpm` : "—",
  }));
  // ③ 은 기존 가민 기준 VDOT 결과를 우선 쓰고, 없으면 PB 기준 VDOT(예상 완주 기록 탭과 같은 값)로 계산한다
  const zoneVdotResult = vdotResult ?? (pbVdot ? buildVdotResultFromVdot(pbVdot.vdot) : null);
  const zoneVdotSource: "garmin" | "pb" | null = vdotResult ? "garmin" : pbVdot ? "pb" : null;
  const zoneVdotLabel = zoneVdotResult?.vdotLabel ?? null;
  const zoneLevelText = zoneVdotResult ? localizeVdotLevel(zoneVdotResult.level, locale) : null;
  const zonePaceRows = zoneVdotResult
    ? paceOrder
        .map((p) => {
          const info = zoneVdotResult.zones.find((z) => z.key === p.key);
          if (!info) return null;
          return {
            key: p.key,
            label: p.label,
            range: `${formatPaceRange(info.fastSecPerKm, info.slowSecPerKm)}/km`,
          };
        })
        .filter((row): row is { key: "E" | "M" | "T" | "I" | "R"; label: string; range: string } => row != null)
    : [];

  const coachPrinciples = [
    { label: pm.p1Label, note: pm.p1Note },
    { label: pm.p2Label, note: pm.p2Note },
    { label: pm.p3Label, note: pm.p3Note },
    { label: pm.p4Label, note: pm.p4Note },
  ];

  return (
    <div className="mx-auto w-full max-w-[560px] space-y-6 pb-4" data-testid="vdot-detail">
      {/* ── 헤더 — CrewOne 트레이닝 랩 브랜딩 (핵심 강조가 VDOT보다 먼저) ── */}
      <header className="space-y-2" data-testid="vdot-header">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700 ring-1 ring-blue-100 transition-colors hover:bg-blue-100 active:bg-blue-200"
            data-testid="vdot-coach-badge"
            aria-haspopup="dialog"
            aria-label={pm.badgeAria}
            onClick={() => setCoachModalOpen(true)}
          >
            {pm.badge}
            <span aria-hidden="true" className="ml-0.5 text-[10px] font-extrabold text-blue-400">
              ⓘ
            </span>
          </button>
          {isPlatformAdmin ? (
            <Link
              href="/pace/planner"
              data-testid="vdot-admin-planner-link"
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-600 px-3 py-1.5 text-[11.5px] font-extrabold leading-none text-white shadow-[var(--shadow-soft)] transition-colors hover:bg-blue-700"
            >
              <span aria-hidden="true">🔒</span>
              {pm.adminPlanner}
            </Link>
          ) : null}
          <Link
            href="/my-plan"
            data-testid="vdot-my-plan-link"
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-3 py-1.5 text-[11.5px] font-extrabold leading-none text-sky-700 shadow-[var(--shadow-soft)] transition-colors hover:bg-sky-50"
          >
            {pm.myTrainingPlanCta}
          </Link>
        </div>
        <div className="space-y-0.5">
          <h1 className="text-[24px] font-extrabold leading-tight tracking-tight text-slate-900" data-testid="vdot-title">
            {pm.title}
          </h1>
          <p className="text-[14px] font-extrabold text-blue-600" data-testid="vdot-subtitle">
            {pm.subtitle}
          </p>
        </div>
        {canUseStrengthLibraryTools(isPlatformAdmin) ? (
          <Link
            href="/strength"
            data-testid="vdot-strength-library-link"
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-2 text-[11.5px] leading-none font-extrabold text-blue-700 shadow-[var(--shadow-soft)] transition-colors hover:bg-blue-50"
          >
            {pm.strengthLink}
            <span className="font-bold text-slate-400 tabular-nums">
              {formatMessage(pm.strengthCount, { count: STRENGTH_VIDEO_IDS.length })}
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        ) : null}
      </header>

      {/* ── 가민 연동 복귀 결과 (연동 후 /pace 로 돌아왔을 때) ── */}
      {garminResult === "connected" ? (
        <p
          data-testid="vdot-garmin-result"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[12px] font-bold text-emerald-700"
        >
          {pm.garminConnected}
          <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-emerald-700/80" data-testid="garmin-policy-note">
            {pm.garminPolicyNote}
          </span>
        </p>
      ) : garminResult === "error" ? (
        <p
          data-testid="vdot-garmin-result"
          className="rounded-xl border border-red-200 bg-red-50/70 px-3 py-2 text-[12px] font-bold text-red-600"
        >
          {pm.garminError}
        </p>
      ) : null}

      {/* ── 카카오톡 인앱 브라우저 보조 안내 (KAKAOTALK UA 에서만 · 1줄) ── */}
      {isKakaoTalk ? (
        <p
          data-testid="vdot-kakaotalk-hint"
          className="rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2 text-[11.5px] leading-snug font-semibold text-slate-600"
        >
          {pm.kakaoHint}
        </p>
      ) : null}

      {/* ── 상단 4장 무한 순환 슬라이드 — ① 주간 스케줄·예상 완주 기록 → ② 최근 러닝 분석 → ③ 훈련 페이스 존 → ④ 심박·LT 존 ── */}
      <PaceTopCircularCarousel
        slides={[
          {
            id: "weekly",
            label: pt.slideWeekly,
            content: (
              <div className="space-y-3">
                <PaceWeeklyScheduleCard weekly={weeklySchedule} />
                {/* 이 VDOT 기준 예상 완주 기록 — 최근 가민 기준 ↔ PB 기준 (기존 카드 그대로) */}
                {hasGarminVdot || hasPbVdot ? (
          <div
            className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]"
            data-testid="vdot-race-predictions"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[13.5px] font-extrabold text-slate-900">{pm.predTitle}</h3>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-400">
                  {pm.predSubtitle}
                </p>
              </div>
              <span
                className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 ring-1 ring-emerald-100"
                data-testid="vdot-race-basis"
              >
                {garminTabActive && karvonenActiveForCard
                  ? formatMessage(pm.predBasisEstimated, { vdot: activeVdotLabel ?? "-" })
                  : formatMessage(pm.predBasis, { vdot: activeVdotLabel ?? "-" })}
              </span>
            </div>

            {hasGarminVdot && hasPbVdot ? (
              <div
                className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-sky-50 p-1"
                data-testid="vdot-prediction-tabs"
                role="tablist"
                aria-label={pm.predTabsAria}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activePredictionSource === "garmin"}
                  data-testid="vdot-prediction-tab-garmin"
                  onClick={() => setPredictionSource("garmin")}
                  className={
                    activePredictionSource === "garmin"
                      ? "rounded-lg bg-blue-600 px-2 py-1.5 text-[12px] font-extrabold text-white shadow-sm transition-colors"
                      : "rounded-lg px-2 py-1.5 text-[12px] font-extrabold text-slate-500 transition-colors hover:text-blue-700"
                  }
                >
                  {pm.predTabGarmin}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activePredictionSource === "pb"}
                  data-testid="vdot-prediction-tab-pb"
                  onClick={() => setPredictionSource("pb")}
                  className={
                    activePredictionSource === "pb"
                      ? "rounded-lg bg-blue-600 px-2 py-1.5 text-[12px] font-extrabold text-white shadow-sm transition-colors"
                      : "rounded-lg px-2 py-1.5 text-[12px] font-extrabold text-slate-500 transition-colors hover:text-blue-700"
                  }
                >
                  {pm.predTabPb}
                </button>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="vdot-prediction-single">
                <span
                  className="inline-flex items-center rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white"
                  data-testid={`vdot-prediction-single-${hasGarminVdot ? "garmin" : "pb"}`}
                >
                  {hasGarminVdot ? pm.predTabGarmin : pm.predTabPb}
                </span>
                {hasGarminVdot ? (
                  <span className="text-[11px] font-semibold text-slate-400" data-testid="vdot-pb-missing-note">
                    {pm.predPbMissing}
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-400" data-testid="vdot-garmin-missing-note">
                    {pm.predGarminMissing}
                  </span>
                )}
              </div>
            )}

            {activeLowSample ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5" data-testid="vdot-race-low-sample">
                <span
                  className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-700 ring-1 ring-amber-200"
                  data-testid="vdot-race-low-sample-badge"
                >
                  {localizeVdotLowSampleBadge(vdotSource?.lowSampleBadge, locale) || pm.lowSampleBadge}
                </span>
                <span className="text-[11px] font-semibold text-amber-600">{pm.lowSampleNote}</span>
              </div>
            ) : null}

            <div className="mt-3 grid grid-cols-4 gap-1.5" data-testid="vdot-race-grid">
              {activePredictions.map((p) => (
                <div
                  key={p.key}
                  className="min-w-0 rounded-xl bg-sky-50/70 px-1 py-2 text-center"
                  data-testid={`vdot-race-pred-${p.key}`}
                >
                  <div className="text-[10.5px] font-bold text-slate-500">{p.label}</div>
                  <div
                    className="mt-0.5 whitespace-nowrap text-[13px] font-extrabold leading-tight tracking-tight tabular-nums text-slate-900"
                    data-testid={`vdot-race-time-${p.key}`}
                  >
                    {p.time}
                  </div>
                  {karvonenActiveForCard && p.rangeLow && p.rangeHigh ? (
                    <div
                      className="mt-0.5 whitespace-nowrap text-[9px] font-semibold leading-tight tabular-nums text-slate-400"
                      data-testid={`vdot-race-range-${p.key}`}
                    >
                      {p.rangeLow}~{p.rangeHigh}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
              {pm.predFootnote}
            </p>
          </div>
      ) : (
        <div
          className="rounded-2xl border border-dashed border-sky-200 bg-white/60 px-4 py-3"
          data-testid="vdot-race-predictions-empty"
        >
          <div className="text-[12.5px] font-extrabold text-slate-700">{pm.predTitle}</div>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-500" data-testid="vdot-race-empty-note">
            {pm.predEmptyNote}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            {pm.predEmptyNote2}
          </p>
        </div>
      )}
              </div>
            ),
          },
          {
            id: "recent-run",
            label: pt.slideRecentRun,
            content: (
              <PaceRecentRunCard
                hasAnalysis={hasGarminRuns}
                runsCount={runs.length}
                runLabel={activeRun.label}
                distanceText={distanceText}
                durationText={durationText}
                paceText={paceText}
                hrText={hrText}
                intensityPercent={intensity ? intensity.percent : 0}
                intensityPercentText={intensityPercentText}
                zoneLabelText={zoneLabelText}
                zoneColor={intensityZoneColor}
                coachNote={coachNote}
                recentRuns={recentRunItems}
              />
            ),
          },
          {
            id: "pace-zones",
            label: pt.slidePaceZones,
            content: (
              <PaceZonesCard
                vdotLabel={zoneVdotLabel}
                levelText={zoneLevelText}
                source={zoneVdotSource}
                rows={zonePaceRows}
                lowSampleText={
                  vdotResult && vdotSource?.lowSample
                    ? localizeVdotLowSampleBadge(vdotSource.lowSampleBadge, locale) || pm.lowSampleBadge
                    : null
                }
              />
            ),
          },
          {
            id: "hr-lt",
            label: pt.slideHrLt,
            content: (
              <PaceHrLtCard
                hrMax={hrMax}
                hrRest={effectiveHrRest}
                karv={karv}
                lt1={lt.lt1}
                lt2={lt.lt2}
                zones={zones.map((z) => ({
                  key: z.key,
                  name: z.name,
                  low: z.low,
                  high: z.high,
                  color: z.color,
                  leftPct: z.leftPct,
                  widthPct: z.widthPct,
                }))}
              />
            ),
          },
        ]}
      />

      {/* ── 1. 최근 러닝 기록 분석 ───────────────────────────── */}
      <section id="vdot-section-run" className="scroll-mt-24 space-y-2.5" data-testid="vdot-section-run">
        <SectionTitle no="1" title={pm.s1Title} />

        <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[12px] font-bold" role="tablist" aria-label={pm.modeAria}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "garmin"}
                data-testid="vdot-mode-garmin"
                disabled={runs.length === 0}
                onClick={() => setMode("garmin")}
                className={`rounded-[10px] px-3 py-1.5 transition-colors disabled:opacity-40 ${
                  mode === "garmin" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {pm.modeGarmin}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "manual"}
                data-testid="vdot-mode-manual"
                onClick={() => setMode("manual")}
                className={`rounded-[10px] px-3 py-1.5 transition-colors ${
                  mode === "manual" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {pm.modeManual}
              </button>
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              {mode === "garmin" ? formatMessage(pm.runsCount, { count: runs.length }) : pm.manualBasis}
            </span>
          </div>

          {!hasGarminRuns && isGarminConnected ? (
            <div
              className="mt-2.5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5"
              data-testid="vdot-garmin-connected-badge"
            >
              <span aria-hidden="true" className="mt-[1px] text-[12px] font-extrabold text-emerald-600">
                ✓
              </span>
              <p className="min-w-0 text-[11.5px] leading-snug font-bold text-emerald-800">
                {pm.connectedTitle}
                <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-emerald-700/80" data-testid="garmin-policy-note">
                  {pm.garminPolicyNoteShort}
                </span>
              </p>
            </div>
          ) : null}

          {!hasGarminRuns && !isGarminConnected ? (
            <div
              className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
              data-testid="vdot-garmin-cta"
            >
              <p className="min-w-0 text-[11.5px] leading-snug font-semibold text-slate-600">
                {pm.garminCtaTitle}
                <span className="mt-0.5 block text-[10.5px] font-semibold text-slate-400">
                  {pm.garminCtaSub}
                </span>
              </p>
              <a
                href="/api/me/garmin/start?next=%2Fpace"
                className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
              >
                {pm.garminCtaBtn}
              </a>
            </div>
          ) : null}

          {mode === "garmin" ? (
            <div className="mt-2.5">
              <label htmlFor="vdot-run-select" className="sr-only">
                {pm.runSelectLabel}
              </label>
              <select
                id="vdot-run-select"
                data-testid="vdot-run-select"
                value={runId}
                onChange={(e) => setRunId(e.target.value)}
                className="w-full rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5 text-[13px] font-bold text-slate-800 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
              >
                {runs.length === 0 ? <option value="">{pm.noRunsOption}</option> : null}
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.shortDateLabel} ·{" "}
                    {localizeRunActivityLabel(r.activityLabel, locale).replace(locale === "en" ? " run" : " 러닝", "")}{" "}
                    {fmtKm(r.distanceKm)} km ·{r.avgHr != null ? ` ${r.avgHr}bpm` : ` ${pm.noHr}`}
                  </option>
                ))}
              </select>
              {garminRun ? (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 text-[11px] font-semibold text-slate-400" data-testid="vdot-run-meta">
                    {garminRun.dateLabel}
                    {garminRun.deviceName ? ` · ${garminRun.deviceName}` : ""}
                  </div>
                  {stickerRecord ? (
                    <button
                      type="button"
                      data-testid="vdot-sticker-button"
                      onClick={() => setStickerOpen(true)}
                      aria-label={pm.stickerAria}
                      className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] leading-none font-extrabold text-blue-600 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50"
                    >
                      {pm.stickerBtn}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-2.5 grid grid-cols-2 gap-2" data-testid="vdot-manual-inputs">
              {!hasGarminRuns ? (
                <p className="col-span-2 rounded-lg bg-blue-50/70 px-2.5 py-1.5 text-[11px] leading-snug font-semibold text-blue-700" data-testid="vdot-manual-sample-note">
                  {garminConnectedWaiting ? pm.sampleWaiting : pm.sampleNote}
                </p>
              ) : null}
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">{pm.labelDistance}</span>
                <input
                  data-testid="vdot-manual-distance"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.1"
                  value={manualDist}
                  onChange={(e) => setManualDist(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2 text-[14px] font-extrabold tabular-nums text-slate-900 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">{pm.labelHr}</span>
                <input
                  data-testid="vdot-manual-hr"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="40"
                  max="250"
                  placeholder={pm.placeholderHr}
                  value={manualHr}
                  onChange={(e) => setManualHr(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2 text-[14px] font-extrabold tabular-nums text-slate-900 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">{pm.labelMin}</span>
                <input
                  data-testid="vdot-manual-min"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  value={manualMin}
                  onChange={(e) => setManualMin(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2 text-[14px] font-extrabold tabular-nums text-slate-900 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">{pm.labelSec}</span>
                <input
                  data-testid="vdot-manual-sec"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  max="59"
                  value={manualSec}
                  onChange={(e) => setManualSec(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2 text-[14px] font-extrabold tabular-nums text-slate-900 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
              </label>
            </div>
          )}

          <div className="mt-4 border-t border-sky-50 pt-4">
            {garminVo2Max ? (
              <div
                className="mb-3.5 flex items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5"
                data-testid="vdot-vo2max"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-extrabold text-blue-700">VO₂ Max</span>
                    <span className="rounded-full bg-white px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-blue-600 ring-1 ring-blue-100">
                      {pm.vo2Badge}
                    </span>
                  </div>
                  <div className="mt-1 text-[10.5px] font-semibold text-slate-500" data-testid="vdot-vo2max-date">
                    {formatMessage(pm.vo2Date, { date: localizeVo2MaxDate(garminVo2Max.dateKey, locale) })}
                  </div>
                </div>
                <div className="shrink-0 text-right leading-none">
                  <span className="text-[22px] font-extrabold tabular-nums text-blue-700" data-testid="vdot-vo2max-value">
                    {formatVo2MaxValue(garminVo2Max.value)}
                  </span>
                  <span className="ml-1 text-[10px] font-bold text-slate-400">ml/kg/min</span>
                </div>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
              <Stat label={pm.statPace} value={paceText} testId="vdot-stat-pace" />
              <Stat label={pm.statHr} value={hrText} testId="vdot-stat-hr" />
              <Stat label={pm.statDistance} value={distanceText} testId="vdot-stat-distance" />
              <Stat label={pm.statDuration} value={durationText} testId="vdot-stat-duration" />
            </div>
          </div>

          <div className="mt-4 border-t border-sky-50 pt-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12px] font-bold text-slate-500" data-testid="vdot-intensity-basis">
                {karv
                  ? formatMessage(pm.intensityBasisKarv, { hrMax, hrRest: hrRest ?? "" })
                  : formatMessage(pm.intensityBasis, { hrMax })}
              </span>
              <span className="text-[15px] font-extrabold tabular-nums text-slate-900" data-testid="vdot-intensity-percent">
                {intensityPercentText}
              </span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100" data-testid="vdot-intensity-bar">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${intensity ? Math.max(0, Math.min(100, intensity.percent)) : 0}%`,
                  background: intensity
                    ? "linear-gradient(90deg,#93c5fd 0%,#2563eb 100%)"
                    : undefined,
                }}
              />
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-600" data-testid="vdot-intensity-zone">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: intensityZoneColor }} aria-hidden="true" />
              {zoneLabelText}
            </p>
          </div>
        </div>

        {coachNote ? (
          <p className="px-1 text-[13.5px] leading-[1.7] text-slate-700" data-testid="vdot-coach-note">
            {coachNote}
          </p>
        ) : (
          <p className="px-1 text-[12.5px] leading-relaxed text-slate-400">
            {pm.coachNoteFallback}
          </p>
        )}
      </section>

      {/* ── 2. 심박수 기준 훈련 구간 설정 ─────────────────────── */}
      <section id="vdot-section-zones" className="scroll-mt-24 space-y-2.5" data-testid="vdot-section-zones">
        <SectionTitle no="2" title={pm.s2Title}>
          {pm.s2Subtitle}
        </SectionTitle>

        <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="vdot-hrmax" className="text-[13.5px] font-extrabold text-slate-900">
              {pm.hrMaxLabel}
            </label>
            <span className="text-[20px] font-extrabold leading-none tabular-nums text-slate-900">
              <span data-testid="vdot-hrmax-value">{hrMax}</span>{" "}
              <span className="text-[12px] font-bold text-slate-400">bpm</span>
            </span>
          </div>
          <input
            id="vdot-hrmax"
            data-testid="vdot-hrmax-slider"
            type="range"
            min={HR_MAX_MIN}
            max={HR_MAX_MAX}
            step={1}
            value={hrMax}
            onChange={(e) => {
              handleHrMaxChange(Number(e.target.value));
            }}
            className="mt-3 h-2 w-full cursor-pointer accent-blue-600"
          />
          <div className="mt-0.5 flex justify-between text-[10.5px] font-semibold text-slate-400">
            <span>{HR_MAX_MIN}</span>
            <span>{HR_MAX_MAX}</span>
          </div>

          {garminMaxHrSuggest != null ? (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2"
              data-testid="vdot-garmin-hrmax-box"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold text-blue-700">{pm.garminMaxTitle}</div>
                <div className="text-[10.5px] font-semibold text-slate-500">{pm.garminMaxSub}</div>
              </div>
              <button
                type="button"
                data-testid="vdot-garmin-hrmax-apply"
                aria-pressed={hrMax === garminMaxHrSuggest}
                onClick={() => applyGarminMaxHr(garminMaxHrSuggest)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold tabular-nums transition-colors ${
                  hrMax === garminMaxHrSuggest
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "bg-blue-600 text-white hover:bg-blue-700"
                }`}
              >
                {hrMax === garminMaxHrSuggest
                  ? pm.garminMaxApplied.replace("{hr}", String(garminMaxHrSuggest))
                  : pm.garminMaxApply.replace("{hr}", String(garminMaxHrSuggest))}
              </button>
            </div>
          ) : null}

          <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vdot-hrrest" className="text-[12.5px] font-extrabold text-slate-700">
                {pm.hrRestLabel} <span className="font-semibold text-slate-400">{pm.optional}</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="vdot-hrrest"
                  data-testid="vdot-hrrest-input"
                  type="number"
                  inputMode="numeric"
                  min={HR_REST_MIN}
                  max={HR_REST_MAX}
                  placeholder={pm.hrRestPlaceholder}
                  value={hrRestStr}
                  onChange={(e) => {
                    handleHrRestChange(e.target.value);
                  }}
                  className="w-[78px] rounded-lg border border-sky-100 bg-white px-2 py-1.5 text-right text-[13px] font-extrabold tabular-nums text-slate-900 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
                <span className="text-[11px] font-bold text-slate-400">bpm</span>
              </div>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[11.5px] leading-snug text-slate-500">
                {pm.hrRestHintPre}
                <b className="font-bold text-slate-700">{pm.hrRestHintBold}</b>
                {pm.hrRestHintPost}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={karv}
                disabled={!hrRestValid}
                data-testid="vdot-karvonen-toggle"
                onClick={handleKarvonenToggle}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  karv ? "bg-blue-600 text-white" : "bg-white text-slate-500 ring-1 ring-sky-200"
                }`}
              >
                {formatMessage(pm.karvonenToggle, { state: karv ? "ON" : "OFF" })}
              </button>
            </div>
            {hrRestStr.trim() !== "" && !hrRestValid ? (
              <p className="mt-1.5 text-[11px] font-semibold text-amber-600" data-testid="vdot-hrrest-error">
                {formatMessage(pm.hrRestError, { min: HR_REST_MIN, max: HR_REST_MAX })}
              </p>
            ) : null}
          </div>

          <div className="mt-4 space-y-3">
            {zones.map((z) => {
              const pace = paceMap[z.paceKey];
              return (
                <div key={z.key} data-testid={`vdot-zone-${z.key}`} data-low={z.low} data-high={z.high}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[12.5px] font-extrabold text-slate-800">{z.name}</span>
                    <span className="shrink-0 text-[12.5px] font-extrabold tabular-nums text-slate-900">
                      {z.low}~{z.high}
                    </span>
                  </div>
                  <div className="relative mt-1.5 h-1.5 w-full rounded-full bg-slate-100">
                    <div
                      className="absolute top-0 h-full rounded-full transition-[left,width] duration-200"
                      style={{ left: `${z.leftPct}%`, width: `${z.widthPct}%`, background: z.color }}
                    />
                  </div>
                  {pace ? (
                    <div
                      className="mt-1 text-right text-[10.5px] font-bold tabular-nums text-blue-600/80"
                      data-testid={`vdot-zone-pace-${z.key}`}
                    >
                      VDOT {z.paceKey} {z.paceName} · {formatPaceRange(pace.fast, pace.slow)}/km
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-sky-50 pt-3.5">
            <div>
              <div className="text-[11px] font-bold text-slate-500">{pm.ltSummary}</div>
              <div className="mt-0.5 text-[20px] font-extrabold leading-tight tabular-nums text-amber-600" data-testid="vdot-lt-summary">
                {lt.lt2.low}~{lt.lt2.high}
              </div>
              <div className="text-[11px] font-bold text-slate-400">bpm</div>
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-500">{pm.intensitySummary}</div>
              <div className="mt-0.5 text-[20px] font-extrabold leading-tight tabular-nums text-blue-600" data-testid="vdot-intensity-summary">
                {intensityPercentText}
              </div>
              <div className="text-[11px] font-bold text-slate-400">
                {intensity?.mode === "hrr" ? pm.intensityVsHrr : pm.intensityVsHrmax}
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-400" data-testid="vdot-zone-note">
            {pm.zoneNote}
          </p>
        </div>

        {/* VDOT 페이스 매칭 — 최근 가민 기준 VDOT로 계산 (기존 계산 유지) */}
        {vdotResult ? (
            <div id="vdot-pace-card" className="scroll-mt-24 rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]" data-testid="vdot-pace-card">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[13.5px] font-extrabold text-slate-900">{pm.paceCardTitle}</h3>
                <span
                  className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 ring-1 ring-emerald-100"
                  data-testid="vdot-badge"
                >
                  <span data-testid="vdot-pace-vdot">
                    VDOT {vdotResult.vdotLabel} · {localizeVdotLevel(vdotResult.level, locale)}
                  </span>
                </span>
              </div>
              {vdotSource?.lowSample ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-700 ring-1 ring-amber-200"
                    data-testid="vdot-pace-low-sample-badge"
                  >
                    {localizeVdotLowSampleBadge(vdotSource.lowSampleBadge, locale) || pm.lowSampleBadge}
                  </span>
                  <span className="text-[11px] font-semibold text-amber-600">{pm.lowSampleNote}</span>
                </div>
              ) : null}
              <div className="mt-3 space-y-2">
                {paceOrder.map((p) => {
                  const info = paceMap[p.key];
                  if (!info) return null;
                  const range = `${formatPaceRange(info.fast, info.slow)}/km`;
                  return (
                    <div key={p.key} className="flex items-center gap-2.5" data-testid={`vdot-pace-row-${p.key}`}>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[11px] font-extrabold text-blue-700">
                        {p.key}
                      </span>
                      <span className="text-[12px] font-extrabold text-slate-800">{p.label}</span>
                      <span
                        className="ml-auto shrink-0 text-right text-[12px] font-extrabold tabular-nums text-slate-900"
                        data-testid={`vdot-pace-value-${p.key}`}
                      >
                        {range}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                {pm.paceFootnote}
                {vdotHint ? ` ${localizeVdotHint(vdotHint, locale)}.` : ""}
              </p>
            </div>
        ) : null}
      </section>

      {/* ── 3. 실전 훈련 세션 처방 (E·M·T·I·R 가로 탭) ───────── */}
      <section className="space-y-2.5" data-testid="vdot-section-session">
        <SectionTitle no="3" title={pm.s3Title}>
          <span data-testid="vdot-session-subtitle">{sessionTabDef.sectionSubtitle}</span>
        </SectionTitle>

        {/* E · M · T · I · R 가로 카테고리 탭 — 한 줄 가로 스크롤 */}
        <div className="rounded-2xl border border-sky-100 bg-sky-100/70 p-1" data-testid="vdot-session-tabs-wrap">
          <div
            role="tablist"
            aria-label={pm.sessionTabsAria}
            data-testid="vdot-session-tabs"
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const idx = sessionTabs.findIndex((t) => t.key === sessionTab);
              const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : sessionTabs.length - 1)) % sessionTabs.length;
              const next = sessionTabs[nextIdx];
              setSessionTab(next.key);
              document.getElementById(`vdot-session-tab-btn-${next.key}`)?.focus();
            }}
            className="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {sessionTabs.map((tab) => {
              const selected = tab.key === sessionTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`vdot-session-tab-btn-${tab.key}`}
                  aria-selected={selected}
                  aria-controls="vdot-session-panel"
                  tabIndex={selected ? 0 : -1}
                  data-testid={`vdot-session-tab-${tab.key}`}
                  onClick={() => setSessionTab(tab.key)}
                  className={`shrink-0 rounded-xl px-2 py-2 text-[11.5px] font-extrabold whitespace-nowrap transition-all ${
                    selected
                      ? "bg-white text-blue-700 shadow-[0_6px_16px_-12px_rgba(37,99,235,0.65)]"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="px-1 text-[12.5px] font-extrabold text-slate-800" data-testid="vdot-session-hrmax-note">
          {formatMessage(pm.hrmaxNote, { hrMax })}
        </p>

        <div
          id="vdot-session-panel"
          role="tabpanel"
          aria-labelledby={`vdot-session-tab-btn-${sessionTab}`}
          className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]"
          data-testid="vdot-session-card"
          data-tab={sessionTab}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-extrabold tracking-tight text-blue-600" data-testid="vdot-session-tagline">
                {sessionTabDef.tagline}
              </p>
              <h3 className="mt-0.5 text-[15.5px] font-extrabold tracking-tight text-slate-900" data-testid="vdot-session-title">
                {session.title}
              </h3>
              <p className="mt-0.5 text-[11.5px] font-semibold text-slate-400" data-testid="vdot-session-card-subtitle">
                {session.subtitle}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <span className="text-[10.5px] font-bold text-slate-400">{sessionTabDef.optionLabel}</span>
              <div
                className="flex items-center gap-1 rounded-xl bg-slate-100 p-0.5"
                role="group"
                aria-label={formatMessage(pm.optionAria, { label: sessionTabDef.optionLabel })}
                data-testid="vdot-session-options"
              >
                {sessionTabDef.options.map((n) => (
                  <button
                    key={n}
                    type="button"
                    data-testid={sessionTab === "T" ? `vdot-set-count-${n}` : `vdot-session-opt-${sessionTab}-${n}`}
                    aria-pressed={sessionOption === n}
                    onClick={() => setSessionOptions((prev) => ({ ...prev, [sessionTab]: n }))}
                    className={`rounded-[10px] px-2 py-1 text-[11.5px] font-extrabold transition-colors ${
                      sessionOption === n ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {session.banner ? (
            <p
              className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed font-semibold text-amber-800 ring-1 ring-amber-100"
              data-testid="vdot-session-banner"
            >
              {renderEmphasis(session.banner)}
            </p>
          ) : null}

          <div className="mt-3.5 space-y-3">
            {session.blocks.map((b) => (
              <div key={b.id} className="flex items-stretch gap-3" data-testid={`vdot-session-block-${b.id}`}>
                <span className="w-1 shrink-0 rounded-full" style={{ background: b.color }} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-extrabold leading-tight text-slate-900">{b.name}</div>
                  <div className="mt-1 text-[11.5px] font-semibold tabular-nums text-slate-500">{b.detail}</div>
                  {b.paceLabel ? (
                    <div
                      className="mt-1 inline-flex items-center rounded-lg bg-blue-50 px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-blue-700"
                      data-testid={`vdot-session-pace-${b.id}`}
                    >
                      {b.paceLabel}
                    </div>
                  ) : null}
                  {b.note ? (
                    <div
                      className="mt-1 text-[11px] leading-snug font-semibold text-slate-400"
                      data-testid={`vdot-session-note-${b.id}`}
                    >
                      {b.note}
                    </div>
                  ) : null}
                </div>
                <div className="ml-auto shrink-0 self-center text-right text-[13.5px] font-extrabold tabular-nums text-slate-900">
                  {b.timeLabel}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-sky-50 pt-3.5">
            <div>
              <div className="text-[11px] font-bold text-slate-500">{pm.totalTime}</div>
              <div className="mt-0.5 text-[20px] font-extrabold tabular-nums text-slate-900" data-testid="vdot-session-total">
                {formatMinuteLabel(session.totalMinutes)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-500" data-testid="vdot-session-main-label">
                {session.mainLabelText}
              </div>
              <div className="mt-0.5 text-[20px] font-extrabold tabular-nums text-slate-900" data-testid="vdot-session-main">
                {session.mainValue}
              </div>
              {session.mainCaption ? (
                <div className="mt-0.5 text-[10.5px] font-semibold text-slate-400" data-testid="vdot-session-main-caption">
                  {session.mainCaption}
                </div>
              ) : null}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sky-50 pt-3.5">
            <span className="text-[11px] leading-snug font-semibold text-slate-400">{pm.pasteHint}</span>
            <button
              type="button"
              data-testid="vdot-session-copy"
              onClick={handleCopySession}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-2 text-[12px] font-extrabold transition-colors ${
                copyState === "copied"
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  : "bg-blue-50 text-blue-700 ring-1 ring-blue-100 hover:bg-blue-100"
              }`}
            >
              {copyState === "copied" ? pm.copyCopied : copyState === "failed" ? pm.copyFailed : pm.copyBtn}
            </button>
            <span role="status" aria-live="polite" className="sr-only">
              {copyState === "copied" ? pm.copySrDone : ""}
            </span>
          </div>
        </div>

        {session.coachTips.length > 0 ? (
          <div className="space-y-2 px-1 text-[13px] leading-[1.7] text-slate-600" data-testid="vdot-session-tips">
            {session.coachTips.map((tip, i) => (
              <p key={i} data-testid={`vdot-session-tip-${i + 1}`}>
                {renderEmphasis(tip)}
              </p>
            ))}
          </div>
        ) : null}
      </section>

      {/* ── 4. 정확한 개인 역치 자료 체크리스트 ───────────────── */}
      <section className="space-y-2.5" data-testid="vdot-section-checklist">
        <SectionTitle no="4" title={pm.s4Title}>
          {pm.s4Subtitle}
        </SectionTitle>

        <div className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[var(--shadow-soft)]">
          <table className="w-full border-collapse text-left align-top" data-testid="vdot-checklist-table">
            <thead>
              <tr className="border-b border-sky-100 bg-sky-50/40 text-[11.5px] font-extrabold text-slate-500">
                <th className="px-3 py-2.5">{pm.thData}</th>
                <th className="w-[84px] px-3 py-2.5">{pm.thPurpose}</th>
              </tr>
            </thead>
            <tbody className="[&_td]:px-3 [&_td]:py-2.5 [&_td]:align-top [&_tr]:border-b [&_tr]:border-sky-50 [&_tr:last-child]:border-b-0">
              {checklistItems.map((item, i) => {
                const meta = STATE_META[item.state];
                return (
                  <tr key={item.label} data-testid={`vdot-check-row-${i}`} data-state={item.state}>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-extrabold text-slate-800">{item.label}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ring-1 ${meta.chip}`} data-testid={`vdot-check-state-${i}`}>
                          {stateLabel(pm, item.state)}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] leading-snug text-slate-400" data-testid={`vdot-check-note-${i}`}>
                        {item.note}
                      </div>
                    </td>
                    <td className="text-[11.5px] font-bold leading-snug text-slate-600">{item.purpose}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4">
          <p className="text-[12.5px] leading-[1.7] text-slate-600">
            {pm.s4InfoPre}
            <b className="font-extrabold text-slate-800">{pm.s4InfoBoldHr}</b>
            {pm.s4InfoMid}
            <b className="font-extrabold text-slate-800">{pm.s4InfoBoldPace}</b>
            {pm.s4InfoPost}
          </p>
        </div>
      </section>

      {/* ── 상표권 안전 고지 ───────────────────────────────── */}
      <footer
        className="space-y-1.5 border-t border-sky-100 px-1 pt-4 text-center"
        data-testid="vdot-trademark-notice"
      >
        <p className="text-[11px] leading-relaxed text-slate-400">
          {pm.trademark}
        </p>
        <p className="text-[10.5px] leading-relaxed text-slate-400">
          {pm.privacyNote}
        </p>
      </footer>

      {/* ── 「전 국가대표 · 현장 코칭 노하우 설계」 참고 팝업 — 화면 상단 고정 · 배경 탭 / ✕ 닫기 / Esc ── */}
      {coachModalOpen ? (
        <div
          className="fixed inset-0 z-[130] !m-0 flex items-start justify-center overflow-y-auto bg-slate-900/40 px-4 pt-4 pb-8 backdrop-blur-[2px]"
          data-testid="vdot-coach-modal-backdrop"
          role="presentation"
          onClick={closeCoachModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vdot-coach-modal-title"
            data-testid="vdot-coach-modal"
            className="w-full max-w-[420px] rounded-2xl border border-sky-100 bg-white p-4 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.45)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold tracking-tight text-blue-600">{pm.modalEyebrow}</p>
                <h2
                  id="vdot-coach-modal-title"
                  className="mt-0.5 text-[16px] font-extrabold tracking-tight text-slate-900"
                  data-testid="vdot-coach-modal-title"
                >
                  {pm.modalTitle}
                </h2>
              </div>
              <button
                type="button"
                data-testid="vdot-coach-modal-close"
                aria-label={pm.modalCloseAria}
                onClick={closeCoachModal}
                className="shrink-0 rounded-xl bg-sky-50 px-2.5 py-1.5 text-[12px] font-extrabold text-slate-500 transition-colors hover:bg-sky-100"
              >
                {pm.modalClose}
              </button>
            </div>
            <p className="mt-2 text-[12.5px] leading-[1.7] text-slate-600">
              {pm.modalIntro}
            </p>
            <ul className="mt-3 space-y-2" data-testid="vdot-coach-modal-list">
              {coachPrinciples.map((p, i) => (
                <li
                  key={p.label}
                  className="flex items-start gap-2 rounded-xl bg-sky-50/70 px-3 py-2"
                  data-testid={`vdot-coach-principle-${i + 1}`}
                >
                  <span
                    aria-hidden="true"
                    className="mt-[1px] inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[9.5px] font-extrabold text-white"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-extrabold text-slate-800">{p.label}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug font-semibold text-slate-500">{p.note}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
              {pm.modalFootnote}
            </p>
          </div>
        </div>
      ) : null}

      {/* 투명 PNG 오버레이 스티커 공유 모달 (선택한 가민 러닝 기록 기준) */}
      <RunStickerModal
        key={stickerOpen ? (garminRun?.id ?? "open") : "closed"}
        open={stickerOpen}
        record={stickerRecord}
        hrMax={hrMax}
        onClose={closeSticker}
      />
    </div>
  );
}
