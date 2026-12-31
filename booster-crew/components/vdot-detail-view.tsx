"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type { VdotChecklistData, VdotDetailRun, VdotPbSummary, VdotSourceInfo } from "@/lib/vdot-detail-data";
import { canUseStrengthLibraryTools } from "@/lib/strength-library-access";
import { formatVo2MaxDateKo, formatVo2MaxValue, type GarminVo2Max } from "@/lib/garmin-vo2max";
import {
  DEFAULT_HR_MAX,
  DEFAULT_SESSION_TAB,
  HR_MAX_MAX,
  HR_MAX_MIN,
  HR_REST_MAX,
  HR_REST_MIN,
  LT_MID_PCT,
  LACTATE_DOMAIN,
  SESSION_TABS,
  buildHrZones,
  buildLactateCurve,
  buildLtRanges,
  buildSessionForTab,
  buildSessionShareText,
  clampHrMax,
  computeRunIntensity,
  estimateZoneLabel,
  formatMinuteLabel,
  formatPaceMinSec,
  formatPaceRange,
  getSessionTab,
  hrSettingsStorageKey,
  isValidHrRest,
  karvonenActive,
  normalizeGarminMaxHr,
  parseStoredHrSettings,
  serializeHrSettings,
  type ChecklistState,
  type LactatePoint,
  type SessionPaces,
  type SessionTabKey,
  type StoredHrSettings,
} from "@/lib/vdot-hr-zones";
import { buildVdotResultFromVdot, formatRaceTime } from "@/lib/vdot";
import { RunStickerModal } from "@/components/run-sticker-modal";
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
  /** 최근 가민 기준 VDOT 산출 메타 — 표본 부족 배지·한 줄 산출 근거 */
  vdotSource?: VdotSourceInfo | null;
  /** 수기 PB 기준 VDOT 예상 완주 기록 (PB 기준 탭) */
  pbVdot?: VdotPbSummary | null;
  checklist: VdotChecklistData;
  defaultRunId: string | null;
  defaultHrMax?: number;
  /** 본인 가민 기록 중 최고 심박수 — HRmax 1탭 제안용 */
  garminMaxHr?: number | null;
  /** 로그인한 본인이 가민 연동을 마쳤는지 (연동 완료 + 기록 0건이면 대기 안내 배지) */
  isGarminConnected?: boolean;
  /** 카카오톡 인앱 브라우저(KAKAOTALK UA)로 열렸는지 — 짧은 브라우저 열기 안내 1줄 */
  isKakaoTalk?: boolean;
  /** 가민 연동 복귀 결과 (?garmin=connected | error) */
  garminResult?: "connected" | "error" | null;
  /** 실제 가민 VO2 Max (가민이 기록한 값만 · 없으면 null → 표시하지 않음) */
  garminVo2Max?: GarminVo2Max | null;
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
type HighlightPopupKey = "lt" | "subthreshold" | "drift";
/** 상단 핵심 칩 3개 — 누르면 해당 주제의 부가 설명 팝업이 화면 상단에 열린다 */
const TRAINING_LAB_HIGHLIGHTS: Array<{ key: HighlightPopupKey; label: string }> = [
  { key: "lt", label: "LT1·LT2 구분" },
  { key: "subthreshold", label: "Sub-Threshold 빌드업" },
  { key: "drift", label: "트레드밀 심박 드리프트 체크" },
];
/** 칩 팝업으로 옮긴 코치 팁 — 페이지 본문(세션 카드 아래)에서는 중복 노출하지 않는다 */
const COACH_TIP_IN_HIGHLIGHT_POPUP = /심박 드리프트|선풍기|\*\*12분 × 2세트\*\*/;
/** 트레드밀 심박 드리프트 팝업 — 체크 항목 (굵게는 renderEmphasis 문법) */
const TREADMILL_DRIFT_CHECKS = [
  "**선풍기**를 켜서 체온 상승을 줄여.",
  "동일한 속도에서 후반 심박수가 얼마나 상승하는지 확인해.",
  "후반에 **심박 드리프트가 5~8 bpm을 넘으면** 속도를 **2~5초/km** 늦춰줘.",
  "트레드밀은 기기 속도 숫자보다 **심박·호흡·체감 강도(RPE)** 기준으로 맞춰.",
];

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

/** 운동 시간 — 초 2자리 고정 (예: "46분 08초") */
function formatRunDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}시간 ${String(m).padStart(2, "0")}분`;
  if (m > 0) return s > 0 ? `${m}분 ${String(s).padStart(2, "0")}초` : `${m}분`;
  return `${s}초`;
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

const STATE_META: Record<ChecklistState, { label: string; chip: string; dot: string }> = {
  ok: {
    label: "✓ 확보",
    chip: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    dot: "bg-emerald-500",
  },
  partial: {
    label: "△ 부분",
    chip: "bg-amber-50 text-amber-700 ring-amber-200",
    dot: "bg-amber-500",
  },
  missing: {
    label: "✗ 없음",
    chip: "bg-slate-100 text-slate-500 ring-slate-200",
    dot: "bg-slate-300",
  },
};

function LactateChartSvg({
  lt1,
  lt2,
}: {
  lt1: { low: number; high: number };
  lt2: { low: number; high: number };
}) {
  const W = 360;
  const H = 236;
  const left = 44;
  const right = 348;
  const top = 18;
  const bottom = 186;
  const plotW = right - left;
  const plotH = bottom - top;
  const xPct = (pct: number) => left + ((pct - LACTATE_DOMAIN.from) / (LACTATE_DOMAIN.to - LACTATE_DOMAIN.from)) * plotW;
  const yMmol = (mmol: number) => bottom - (mmol / LACTATE_DOMAIN.maxMmol) * plotH;

  const t1 = LT_MID_PCT.lt1;
  const t2 = LT_MID_PCT.lt2;
  const x1 = xPct(t1);
  const x2 = xPct(t2);

  const curve: LactatePoint[] = useMemo(() => buildLactateCurve(1), []);
  const curvePoints = curve.map((p) => `${xPct(p.pct).toFixed(1)},${yMmol(p.lactate).toFixed(1)}`).join(" ");
  const lt1Mmol = curve.find((p) => p.pct === Math.round(t1))?.lactate ?? 1.9;
  const lt2Mmol = curve.find((p) => p.pct === Math.round(t2))?.lactate ?? 4.2;
  const y1 = yMmol(lt1Mmol);
  const y2 = yMmol(lt2Mmol);

  const ticks = [0, 2, 4, 6, 8, 10, 12];
  const bandLabels: Array<{ text: string; from: number; to: number }> = useMemo(
    () => [
      { text: "저강도", from: LACTATE_DOMAIN.from, to: t1 },
      { text: "유산소", from: t1, to: t2 },
      { text: "고강도", from: t2, to: LACTATE_DOMAIN.to },
    ],
    [t1, t2],
  );

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 w-full select-none"
      role="img"
      aria-label={`운동강도에 따른 혈중 젖산 변화 예시 곡선. LT1 ${lt1.low}~${lt1.high} bpm, LT2 ${lt2.low}~${lt2.high} bpm.`}
      data-testid="vdot-lactate-chart"
    >
      {/* 3영역 음영 */}
      <rect x={left} y={top} width={x1 - left} height={plotH} fill="#eef4ff" />
      <rect x={x1} y={top} width={x2 - x1} height={plotH} fill="#eefaf1" />
      <rect x={x2} y={top} width={right - x2} height={plotH} fill="#fff3ec" />

      {/* 가로 그리드 + y축 눈금 */}
      {ticks.map((m) => (
        <g key={m}>
          <line x1={left} x2={right} y1={yMmol(m)} y2={yMmol(m)} stroke="#eef2f7" strokeWidth={0.8} />
          <text x={left - 6} y={yMmol(m) + 3.2} textAnchor="end" fontSize={9.5} fill="#94a3b8" fontWeight={600}>
            {m}
          </text>
        </g>
      ))}
      <text x={2} y={11} fontSize={8.5} fill="#94a3b8" fontWeight={700}>
        mmol/L
      </text>

      {/* 영역 이름 — 상단 */}
      {bandLabels.map((b) => (
        <text
          key={`top-${b.text}`}
          x={xPct((b.from + b.to) / 2)}
          y={top + 15}
          textAnchor="middle"
          fontSize={11}
          fontWeight={800}
          fill="#475569"
        >
          {b.text}
        </text>
      ))}

      {/* LT1 · LT2 세로 점선 */}
      <line x1={x1} x2={x1} y1={top} y2={bottom} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" />
      <line x1={x2} x2={x2} y1={top} y2={bottom} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" />

      {/* 축 */}
      <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="#cbd5e1" strokeWidth={1} />
      <line x1={left} x2={left} y1={top} y2={bottom} stroke="#cbd5e1" strokeWidth={1} />

      {/* 예시 젖산 곡선 */}
      <polyline
        points={curvePoints}
        fill="none"
        stroke="#e07a3f"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        data-testid="vdot-lactate-curve"
      />

      {/* LT1 마커 */}
      <circle cx={x1} cy={y1} r={4.2} fill="#ffffff" stroke="#16a34a" strokeWidth={2.4} data-testid="vdot-lt1-marker" />
      <text
        x={x1}
        y={y1 - 21}
        textAnchor="middle"
        fontSize={11}
        fontWeight={800}
        fill="#16a34a"
        stroke="#eefaf1"
        strokeWidth={3}
        paintOrder="stroke"
      >
        LT1
      </text>
      <text
        x={x1}
        y={y1 - 9}
        textAnchor="middle"
        fontSize={9.5}
        fontWeight={700}
        fill="#15803d"
        stroke="#eefaf1"
        strokeWidth={3}
        paintOrder="stroke"
        data-testid="vdot-lt1-chart-hr"
      >
        {lt1.low}~{lt1.high}
      </text>

      {/* LT2 마커 */}
      <circle cx={x2} cy={y2} r={4.2} fill="#ffffff" stroke="#ea580c" strokeWidth={2.4} data-testid="vdot-lt2-marker" />
      <text
        x={x2}
        y={y2 - 21}
        textAnchor="middle"
        fontSize={11}
        fontWeight={800}
        fill="#ea580c"
        stroke="#fff3ec"
        strokeWidth={3}
        paintOrder="stroke"
      >
        LT2
      </text>
      <text
        x={x2}
        y={y2 - 9}
        textAnchor="middle"
        fontSize={9.5}
        fontWeight={700}
        fill="#c2410c"
        stroke="#fff3ec"
        strokeWidth={3}
        paintOrder="stroke"
        data-testid="vdot-lt2-chart-hr"
      >
        {lt2.low}~{lt2.high}
      </text>

      {/* 영역 이름 — 하단 */}
      {bandLabels.map((b) => (
        <text
          key={`bottom-${b.text}`}
          x={xPct((b.from + b.to) / 2)}
          y={bottom + 14}
          textAnchor="middle"
          fontSize={10}
          fontWeight={700}
          fill="#64748b"
        >
          {b.text}
        </text>
      ))}
      <text x={(left + right) / 2} y={bottom + 30} textAnchor="middle" fontSize={10} fontWeight={700} fill="#475569">
        운동강도 증가 →
      </text>
    </svg>
  );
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
  garminMaxHr = null,
  isGarminConnected = false,
  isKakaoTalk = false,
  garminResult = null,
  garminVo2Max = null,
}: VdotDetailViewProps) {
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
    () => Object.fromEntries(SESSION_TABS.map((t) => [t.key, t.defaultValue])) as Record<SessionTabKey, number>,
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
  const hrSettings: StoredHrSettings = hrSettingsOverride ??
    storedHrSettings ?? { hrMax: clampHrMax(defaultHrMax), hrRestStr: "", useKarvonen: false };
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
  // 상단 핵심 칩 → 상단 부가 설명 팝업 (LT1·LT2 · Sub-Threshold 빌드업 · 트레드밀 심박 드리프트)
  const [highlightPopup, setHighlightPopup] = useState<HighlightPopupKey | null>(null);
  const closeHighlightPopup = useCallback(() => setHighlightPopup(null), [setHighlightPopup]);
  useEffect(() => {
    if (!highlightPopup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHighlightPopup(null);
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [highlightPopup]);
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
            label: `${garminRun.dateLabel} · ${garminRun.activityLabel}`,
            distanceKm: garminRun.distanceKm,
            durationSec: garminRun.durationSec,
            paceSecPerKm: garminRun.paceSecPerKm,
            avgHr: garminRun.avgHr,
            maxHr: garminRun.maxHr,
            deviceName: garminRun.deviceName,
          }
        : { label: "가민 기록 없음", distanceKm: null, durationSec: null, paceSecPerKm: null, avgHr: null, maxHr: null, deviceName: null }
      : {
          label: "직접 입력",
          distanceKm: manualDistValid ? manualDistNum : null,
          durationSec: manualDurationValid ? manualDurationSec : null,
          paceSecPerKm: manualDistValid && manualDurationValid ? manualDurationSec / manualDistNum : null,
          avgHr: manualHrValid ? Math.round(Number(manualHrNum)) : null,
          maxHr: null,
          deviceName: null,
        };

  const zones = useMemo(() => buildHrZones({ hrMax, hrRest, useKarvonen: karv }), [hrMax, hrRest, karv]);
  const lt = useMemo(() => buildLtRanges({ hrMax, hrRest, useKarvonen: karv }), [hrMax, hrRest, karv]);
  const intensity = computeRunIntensity({ avgHr: activeRun.avgHr, hrMax, hrRest, useKarvonen: karv });

  const vdotResult = useMemo(() => (vdot != null ? buildVdotResultFromVdot(vdot) : null), [vdot]);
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
  const sessionTabDef = getSessionTab(sessionTab);
  const sessionOption = sessionOptions[sessionTab];
  const session = buildSessionForTab(sessionTab, {
    hrMax,
    hrRest,
    useKarvonen: karv,
    value: sessionOption,
    paces: sessionPaces,
  });
  // Sub-Threshold 빌드업 팝업 — 현재 최대심박수·T 세트 수 기준 목표 심박과 코치 팁
  const thresholdPopupSession = buildSessionForTab("T", {
    hrMax,
    hrRest,
    useKarvonen: karv,
    value: sessionOptions.T,
    paces: sessionPaces,
  });
  const thresholdSetBlocks = thresholdPopupSession.blocks.filter((b) => b.id.startsWith("set-"));
  // 팝업으로 옮긴 코치 팁은 페이지 본문에서 중복 노출하지 않는다
  const visibleCoachTips = session.coachTips.filter((tip) => !COACH_TIP_IN_HIGHLIGHT_POPUP.test(tip));

  // 이 VDOT 기준 예상 완주 기록 4종 (5K · 10K · 하프 · 풀) — 기존 buildVdotResultFromVdot.predictions 재사용
  const racePredictions = vdotResult
    ? vdotResult.predictions.map((p) => ({
        key: p.key,
        label: p.key === "full" ? "풀" : p.label,
        time: formatRaceTime(p.seconds),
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
  const activePredictions =
    activePredictionSource === "pb" && pbVdot ? pbVdot.predictions : racePredictions;
  const activeVdotLabel =
    activePredictionSource === "pb" ? (pbVdot?.vdotLabel ?? null) : (vdotResult?.vdotLabel ?? null);
  const activeBasisLine =
    activePredictionSource === "pb" ? (pbVdot?.basisLine ?? "") : (vdotSource?.basisLine ?? "");
  const activeLowSample = activePredictionSource === "garmin" && Boolean(vdotSource?.lowSample);

  const handleCopySession = async () => {
    const text = buildSessionShareText({
      tab: sessionTab,
      session,
      hrMax,
      hrRest,
      useKarvonen: karv,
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
  const durationText = activeRun.durationSec != null ? formatRunDuration(activeRun.durationSec) : "—";
  const distanceText = activeRun.distanceKm != null ? `${fmtKm(activeRun.distanceKm)} km` : "—";
  const hrText = activeRun.avgHr != null ? `${activeRun.avgHr} bpm` : "—";
  const intensityPercentText = intensity ? `${intensity.percent.toFixed(1)}%` : "—";
  const zoneLabelText = intensity ? estimateZoneLabel(intensity.clamped) : "평균 심박수가 없으면 훈련 영역을 추정할 수 없어.";
  const intensityZoneColor = intensity ? intensityColor(intensity.clamped) : "#cbd5e1";

  const coachZonePhrase = intensity
    ? estimateZoneLabel(intensity.clamped).replace(" 영역으로 추정", "")
    : "";
  const coachNote =
    activeRun.avgHr != null && activeRun.paceSecPerKm != null && activeRun.durationSec != null && intensity
      ? `${formatPaceMinSec(activeRun.paceSecPerKm)} 페이스로 ${formatRunDuration(activeRun.durationSec)}를 뛰면서 평균 심박수가 ${activeRun.avgHr}${intensity.mode === "hrr" ? `(심박 여유량 ${intensity.percent.toFixed(1)}%)` : ""}이라면, 측정값이 정확하다는 전제에서 해당 속도는 비교적 여유 있는 ${coachZonePhrase} 영역일 가능성이 높아.`
      : null;

  const lt1Pace = paceMap["M"];
  const lt2Pace = paceMap["T"];

  const checklistItems: Array<{ label: string; purpose: string; state: ChecklistState; note: string }> = [
    {
      label: "실제 최대심박수",
      purpose: "심박 구간 설정",
      state: "missing",
      note:
        checklist.maxObservedHr != null
          ? `가민 기록 최고 ${checklist.maxObservedHr} bpm · 실제 최대치 측정 필요(현재 ${hrMax}은 가정값)`
          : `현재 ${hrMax}은 가정값 · 실제 최대치 측정 필요`,
    },
    {
      label: "안정시 심박수",
      purpose: "심박 여유량 계산",
      state: hrRestValid ? "ok" : "missing",
      note: hrRestValid ? `입력됨 · ${hrRest} bpm` : "위 구간 설정에서 입력하면 자동 반영",
    },
    {
      label: "최근 5km 또는 10km 전력 기록",
      purpose: "역치 페이스 추정",
      state: checklist.pb5k || checklist.pb10k ? "ok" : "missing",
      note:
        checklist.pb5k || checklist.pb10k
          ? `PB 5K ${checklist.pb5k ?? "—"} · 10K ${checklist.pb10k ?? "—"}`
          : "5K·10K 전력 기록 없음",
    },
    {
      label: "20~30분 지속주 심박 그래프",
      purpose: "역치 심박 추정",
      state: checklist.longRunCount > 0 ? "partial" : "missing",
      note:
        checklist.longRunCount > 0 && checklist.longRunSummary
          ? `20분 이상 ${checklist.longRunCount}건 · 최장 ${checklist.longRunSummary} (구간별 그래프 없음)`
          : "20분 이상 지속주 심박 기록 없음",
    },
    {
      label: "가민 젖산역치 측정값",
      purpose: "교차 검증",
      state: checklist.hasGarminLactate ? "ok" : "missing",
      note: checklist.hasGarminLactate ? "가민 기록에서 확인됨" : "가민 기록에 젖산역치 값 없음",
    },
    {
      label: "트레드밀 경사도",
      purpose: "운동 부하 확인",
      state: checklist.hasTreadmillSlope ? "ok" : "missing",
      note:
        checklist.treadmillRunCount > 0
          ? `트레드밀 기록 ${checklist.treadmillRunCount}건 · 경사도 값 없음`
          : "트레드밀 기록 없음",
    },
  ];

  const paceOrder: Array<{ key: "E" | "M" | "T" | "I" | "R"; label: string }> = [
    { key: "E", label: "Easy · 회복·유산소" },
    { key: "M", label: "Marathon · 마라톤" },
    { key: "T", label: "Threshold · 젖산역치" },
    { key: "I", label: "Interval · VO₂max" },
    { key: "R", label: "Repetition · 스피드" },
  ];

  return (
    <div className="mx-auto w-full max-w-[560px] space-y-6 pb-4" data-testid="vdot-detail">
      {/* ── 헤더 — CrewOne 트레이닝 랩 브랜딩 (핵심 강조가 VDOT보다 먼저) ── */}
      <header className="space-y-2" data-testid="vdot-header">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700 ring-1 ring-blue-100"
            data-testid="vdot-coach-badge"
          >
            전 국가대표 · 현장 코칭 노하우 설계
          </span>
          {isPlatformAdmin ? (
            <Link
              href="/pace/planner"
              data-testid="vdot-admin-planner-link"
              className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-600 px-3 py-1.5 text-[11.5px] font-extrabold leading-none text-white shadow-[var(--shadow-soft)] transition-colors hover:bg-blue-700"
            >
              <span aria-hidden="true">🔒</span>
              관리자 · 맞춤 훈련 생성기
            </Link>
          ) : null}
        </div>
        <div className="space-y-0.5">
          <h1 className="text-[24px] font-extrabold leading-tight tracking-tight text-slate-900" data-testid="vdot-title">
            CrewOne 트레이닝 랩
          </h1>
          <p className="text-[14px] font-extrabold text-blue-600" data-testid="vdot-subtitle">
            역치 · 심박 · 페이스 실전 훈련 설계
          </p>
        </div>
        <ul className="flex flex-wrap gap-1.5" data-testid="vdot-highlights" aria-label="트레이닝 랩 핵심 — 누르면 부가 설명">
          {TRAINING_LAB_HIGHLIGHTS.map((h, i) => (
            <li key={h.key}>
              <button
                type="button"
                data-testid={`vdot-highlight-${i + 1}`}
                data-highlight-key={h.key}
                aria-haspopup="dialog"
                aria-label={`${h.label} 부가 설명 보기`}
                onClick={() => setHighlightPopup(h.key)}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-blue-700 ring-1 ring-blue-100 shadow-[var(--shadow-soft)] transition-colors hover:bg-blue-50 active:bg-blue-100"
              >
                <span aria-hidden="true" className="text-emerald-500">
                  ✓
                </span>
                {h.label}
                <span aria-hidden="true" className="ml-0.5 text-[10px] font-extrabold text-blue-400">
                  ⓘ
                </span>
              </button>
            </li>
          ))}
        </ul>
        {canUseStrengthLibraryTools(isPlatformAdmin) ? (
          <Link
            href="/strength"
            data-testid="vdot-strength-library-link"
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-2 text-[11.5px] leading-none font-extrabold text-blue-700 shadow-[var(--shadow-soft)] transition-colors hover:bg-blue-50"
          >
            🎬 보강운동 영상 보관함
            <span className="font-bold text-slate-400 tabular-nums">{STRENGTH_VIDEO_IDS.length}종</span>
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
          가민 연동이 완료됐어요.
          <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-emerald-700/80" data-testid="garmin-policy-note">
            연동 이후 새로 뛴 러닝부터 자동 반영됩니다. (연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요)
          </span>
        </p>
      ) : garminResult === "error" ? (
        <p
          data-testid="vdot-garmin-result"
          className="rounded-xl border border-red-200 bg-red-50/70 px-3 py-2 text-[12px] font-bold text-red-600"
        >
          가민 연동에 실패했어요. 잠시 후 다시 시도해 주세요.
        </p>
      ) : null}

      {/* ── 카카오톡 인앱 브라우저 보조 안내 (KAKAOTALK UA 에서만 · 1줄) ── */}
      {isKakaoTalk ? (
        <p
          data-testid="vdot-kakaotalk-hint"
          className="rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-2 text-[11.5px] leading-snug font-semibold text-slate-600"
        >
          카톡에서 여셨다면 오른쪽 위 ⋮ → 브라우저에서 열기 후 로그인해 주세요.
        </p>
      ) : null}

      {/* ── 이 VDOT 기준 예상 완주 기록 — 페이지 최상단 요약 카드 (최근 가민 기준 ↔ PB 기준) ── */}
      {hasGarminVdot || hasPbVdot ? (
          <div
            className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]"
            data-testid="vdot-race-predictions"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[13.5px] font-extrabold text-slate-900">이 VDOT 기준 예상 완주 기록</h3>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-400">
                  최근 기록 또는 입력 PB를 환산한 VDOT 기준 예상치야.
                </p>
              </div>
              <span
                className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 ring-1 ring-emerald-100"
                data-testid="vdot-race-basis"
              >
                VDOT {activeVdotLabel ?? "-"} 기준
              </span>
            </div>

            {hasGarminVdot && hasPbVdot ? (
              <div
                className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-sky-50 p-1"
                data-testid="vdot-prediction-tabs"
                role="tablist"
                aria-label="예상 완주 기록 기준"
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
                  최근 가민 기준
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
                  PB 기준
                </button>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="vdot-prediction-single">
                <span
                  className="inline-flex items-center rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white"
                  data-testid={`vdot-prediction-single-${hasGarminVdot ? "garmin" : "pb"}`}
                >
                  {hasGarminVdot ? "최근 가민 기준" : "PB 기준"}
                </span>
                {hasGarminVdot ? (
                  <span className="text-[11px] font-semibold text-slate-400" data-testid="vdot-pb-missing-note">
                    입력된 PB가 없어 PB 기준은 아직 보여 줄 수 없어요
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-400" data-testid="vdot-garmin-missing-note">
                    가민 기록이 부족해 최근 가민 기준은 아직 계산할 수 없어요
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
                  {vdotSource?.lowSampleBadge ?? "표본 부족 (참고치)"}
                </span>
                <span className="text-[11px] font-semibold text-amber-600">기록이 적어 참고용으로 보여 줘요</span>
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
                </div>
              ))}
            </div>

            <div className="mt-3 rounded-xl bg-sky-50/70 px-3 py-2" data-testid="vdot-race-basis-box">
              <p className="text-[11.5px] leading-relaxed font-semibold text-slate-600" data-testid="vdot-race-basis-line">
                <span className="font-extrabold text-blue-700">산출 근거</span> · {activeBasisLine}
              </p>
              {activeLowSample && vdotSource?.lowSampleNote ? (
                <p
                  className="mt-1 text-[11px] leading-relaxed font-semibold text-amber-700"
                  data-testid="vdot-race-low-sample-note"
                >
                  {vdotSource.lowSampleNote}
                </p>
              ) : null}
              {activePredictionSource === "pb" ? (
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400" data-testid="vdot-race-pb-note">
                  프로필에 직접 입력한 PB 기준이야. 대회 기록을 입력하면 더 정확해져요.
                </p>
              ) : null}
            </div>

            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
              충분한 주간 마일리지와 30km 이상 장거리주(LSD)를 소화했을 때의 기준치야. 지구력 베이스가 부족하면 목표 페이스를 5~10초/km 보수적으로 잡아.
            </p>
          </div>
      ) : (
        <div
          className="rounded-2xl border border-dashed border-sky-200 bg-white/60 px-4 py-3"
          data-testid="vdot-race-predictions-empty"
        >
          <div className="text-[12.5px] font-extrabold text-slate-700">이 VDOT 기준 예상 완주 기록</div>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-500" data-testid="vdot-race-empty-note">
            기록을 입력하거나 가민을 연동하면 예상 완주 기록이 계산돼요.
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            가민 러닝 기록이 부족해 VDOT 페이스도 산출하지 못했어. 가민 기록이 쌓이면 E/M/T/I/R 페이스를 나란히 보여 줄게.
          </p>
        </div>
      )}

      {/* ── 1. 최근 러닝 기록 분석 ───────────────────────────── */}
      <section className="space-y-2.5" data-testid="vdot-section-run">
        <SectionTitle no="1" title="최근 러닝 기록 분석" />

        <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[12px] font-bold" role="tablist" aria-label="기록 입력 방식">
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
                가민 기록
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
                직접 입력
              </button>
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              {mode === "garmin" ? `가민 최근 러닝 ${runs.length}건` : "직접 입력값 기준"}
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
                가민 연동 완료 · 연동 이후 새로 뛴 러닝부터 자동으로 올라와요.
                <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-emerald-700/80" data-testid="garmin-policy-note">
                  연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요.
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
                가민을 연동하면 최근 러닝 기록으로 VDOT·훈련 페이스를 자동으로 계산해.
                <span className="mt-0.5 block text-[10.5px] font-semibold text-slate-400">
                  연동 이후 새로 뛴 러닝부터 반영 · 연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요.
                </span>
              </p>
              <a
                href="/api/me/garmin/start?next=%2Fpace"
                className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
              >
                ⌚ 가민 연동하기
              </a>
            </div>
          ) : null}

          {mode === "garmin" ? (
            <div className="mt-2.5">
              <label htmlFor="vdot-run-select" className="sr-only">
                가민 최근 기록 선택
              </label>
              <select
                id="vdot-run-select"
                data-testid="vdot-run-select"
                value={runId}
                onChange={(e) => setRunId(e.target.value)}
                className="w-full rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5 text-[13px] font-bold text-slate-800 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
              >
                {runs.length === 0 ? <option value="">가민 기록이 없어</option> : null}
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.shortDateLabel} · {r.activityLabel.replace(" 러닝", "")} {fmtKm(r.distanceKm)} km ·
                    {r.avgHr != null ? ` ${r.avgHr}bpm` : " 심박 없음"}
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
                      aria-label="이 러닝을 투명 PNG 스티커로 공유"
                      className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] leading-none font-extrabold text-blue-600 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50"
                    >
                      📸 스티커 공유
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="mt-2.5 grid grid-cols-2 gap-2" data-testid="vdot-manual-inputs">
              {!hasGarminRuns ? (
                <p className="col-span-2 rounded-lg bg-blue-50/70 px-2.5 py-1.5 text-[11px] leading-snug font-semibold text-blue-700" data-testid="vdot-manual-sample-note">
                  {garminConnectedWaiting
                    ? "아직 가민 러닝 기록이 없어 예시값으로 시작했어. 거리·시간·심박수를 내 기록으로 바꿔 입력하면 바로 계산돼."
                    : "가민 기록이 없어 예시값으로 시작했어. 거리·시간·심박수를 내 기록으로 바꿔 입력하면 바로 계산돼."}
                </p>
              ) : null}
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">훈련 거리 (km)</span>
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
                <span className="text-[11px] font-bold text-slate-500">평균 심박수 (bpm)</span>
                <input
                  data-testid="vdot-manual-hr"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="40"
                  max="250"
                  placeholder="예: 121"
                  value={manualHr}
                  onChange={(e) => setManualHr(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2 text-[14px] font-extrabold tabular-nums text-slate-900 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">시간 (분)</span>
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
                <span className="text-[11px] font-bold text-slate-500">시간 (초)</span>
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
                      가민 측정
                    </span>
                  </div>
                  <div className="mt-1 text-[10.5px] font-semibold text-slate-500" data-testid="vdot-vo2max-date">
                    최근 측정 · {formatVo2MaxDateKo(garminVo2Max.dateKey)}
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
              <Stat label="평균 페이스" value={paceText} testId="vdot-stat-pace" />
              <Stat label="평균 심박수" value={hrText} testId="vdot-stat-hr" />
              <Stat label="훈련 거리" value={distanceText} testId="vdot-stat-distance" />
              <Stat label="운동 시간" value={durationText} testId="vdot-stat-duration" />
            </div>
          </div>

          <div className="mt-4 border-t border-sky-50 pt-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12px] font-bold text-slate-500" data-testid="vdot-intensity-basis">
                {karv ? `최대심박수 ${hrMax} · 안정시 ${hrRest} 기준` : `최대심박수 ${hrMax} 기준`}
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
            평균 심박수가 있는 기록을 고르거나 직접 입력하면 강도와 추정 영역을 계산해.
          </p>
        )}
      </section>

      {/* ── 2. 심박수 기준 훈련 구간 설정 ─────────────────────── */}
      <section className="space-y-2.5" data-testid="vdot-section-zones">
        <SectionTitle no="2" title="심박수 기준 훈련 구간 설정">
          최대심박수를 변경하면 아래 구간도 자동으로 변경되도록 설정했어.
        </SectionTitle>

        <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="vdot-hrmax" className="text-[13.5px] font-extrabold text-slate-900">
              최대심박수(HRmax)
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
                <div className="text-[11px] font-extrabold text-blue-700">내 가민 기록 최고 심박</div>
                <div className="text-[10.5px] font-semibold text-slate-500">최근 가민 기록에서 확인된 최고값</div>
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
                  ? `가민 실측 최고 ${garminMaxHrSuggest} bpm 적용됨 ✓`
                  : `가민 실측 최고 ${garminMaxHrSuggest} bpm 적용`}
              </button>
            </div>
          ) : null}

          <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vdot-hrrest" className="text-[12.5px] font-extrabold text-slate-700">
                안정시 심박수(HRrest) <span className="font-semibold text-slate-400">· 선택</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="vdot-hrrest"
                  data-testid="vdot-hrrest-input"
                  type="number"
                  inputMode="numeric"
                  min={HR_REST_MIN}
                  max={HR_REST_MAX}
                  placeholder="예: 50"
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
                입력하면 <b className="font-bold text-slate-700">%HRR(카르보넨)</b> 기준으로 구간을 다시 계산해.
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
                카르보넨 {karv ? "ON" : "OFF"}
              </button>
            </div>
            {hrRestStr.trim() !== "" && !hrRestValid ? (
              <p className="mt-1.5 text-[11px] font-semibold text-amber-600" data-testid="vdot-hrrest-error">
                안정시 심박수는 {HR_REST_MIN}~{HR_REST_MAX} bpm 사이, 최대심박수보다 20 이상 낮아야 해.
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
              <div className="text-[11px] font-bold text-slate-500">추정 젖산역치 구간</div>
              <div className="mt-0.5 text-[20px] font-extrabold leading-tight tabular-nums text-amber-600" data-testid="vdot-lt-summary">
                {lt.lt2.low}~{lt.lt2.high}
              </div>
              <div className="text-[11px] font-bold text-slate-400">bpm</div>
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-500">현재 기록 강도</div>
              <div className="mt-0.5 text-[20px] font-extrabold leading-tight tabular-nums text-blue-600" data-testid="vdot-intensity-summary">
                {intensityPercentText}
              </div>
              <div className="text-[11px] font-bold text-slate-400">
                {intensity?.mode === "hrr" ? "심박 여유량(%HRR) 대비" : "최대심박수 대비"}
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-400" data-testid="vdot-zone-note">
            최대심박수 비율을 이용한 임시 훈련 구간이며 개인별 역치 측정 결과는 아님
          </p>
        </div>

        {/* VDOT 페이스 매칭 — 최근 가민 기준 VDOT로 계산 (기존 계산 유지) */}
        {vdotResult ? (
            <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-[var(--shadow-soft)]" data-testid="vdot-pace-card">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-[13.5px] font-extrabold text-slate-900">VDOT 페이스 (E · M · T · I · R)</h3>
                <span
                  className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 ring-1 ring-emerald-100"
                  data-testid="vdot-badge"
                >
                  <span data-testid="vdot-pace-vdot">
                    VDOT {vdotResult.vdotLabel} · {vdotResult.level}
                  </span>
                </span>
              </div>
              {vdotSource?.lowSample ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-extrabold text-amber-700 ring-1 ring-amber-200"
                    data-testid="vdot-pace-low-sample-badge"
                  >
                    {vdotSource.lowSampleBadge ?? "표본 부족 (참고치)"}
                  </span>
                  <span className="text-[11px] font-semibold text-amber-600">기록이 적어 참고용으로 보여 줘요</span>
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
                심박 구간 옆의 VDOT 페이스는 같은 강도의 짝(회복·유산소→E, 지속주→M, Sub-Threshold·역치→T, 10km·VO₂max→I)으로 맞춰 둔 참고값이야.
                {vdotHint ? ` ${vdotHint}.` : ""}
              </p>
            </div>
        ) : null}
      </section>

      {/* ── 3. 실전 훈련 세션 처방 (E·M·T·I·R 가로 탭) ───────── */}
      <section className="space-y-2.5" data-testid="vdot-section-session">
        <SectionTitle no="3" title="실전 훈련 세션 처방">
          <span data-testid="vdot-session-subtitle">{sessionTabDef.sectionSubtitle}</span>
        </SectionTitle>

        {/* E · M · T · I · R 가로 카테고리 탭 — 한 줄 가로 스크롤 */}
        <div className="rounded-2xl border border-sky-100 bg-sky-100/70 p-1" data-testid="vdot-session-tabs-wrap">
          <div
            role="tablist"
            aria-label="훈련 세션 유형"
            data-testid="vdot-session-tabs"
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const idx = SESSION_TABS.findIndex((t) => t.key === sessionTab);
              const nextIdx = (idx + (e.key === "ArrowRight" ? 1 : SESSION_TABS.length - 1)) % SESSION_TABS.length;
              const next = SESSION_TABS[nextIdx];
              setSessionTab(next.key);
              document.getElementById(`vdot-session-tab-btn-${next.key}`)?.focus();
            }}
            className="flex items-center gap-0.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {SESSION_TABS.map((tab) => {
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
          최대심박수 {hrMax}가 실제 값일 경우에 한정한 구성이야.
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
                aria-label={`${sessionTabDef.optionLabel} 선택`}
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
              <div className="text-[11px] font-bold text-slate-500">총 운동시간</div>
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
            <span className="text-[11px] leading-snug font-semibold text-slate-400">크루방·카톡에 바로 붙여넣기</span>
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
              {copyState === "copied" ? "복사됨 ✓" : copyState === "failed" ? "복사 실패 · 다시 시도" : "세션 복사"}
            </button>
            <span role="status" aria-live="polite" className="sr-only">
              {copyState === "copied" ? "세션을 클립보드에 복사했어요" : ""}
            </span>
          </div>
        </div>

        {visibleCoachTips.length > 0 ? (
          <div className="space-y-2 px-1 text-[13px] leading-[1.7] text-slate-600" data-testid="vdot-session-tips">
            {visibleCoachTips.map((tip, i) => (
              <p key={i} data-testid={`vdot-session-tip-${i + 1}`}>
                {renderEmphasis(tip)}
              </p>
            ))}
          </div>
        ) : null}
      </section>

      {/* ── 4. 정확한 개인 역치 자료 체크리스트 ───────────────── */}
      <section className="space-y-2.5" data-testid="vdot-section-checklist">
        <SectionTitle no="4" title="정확한 개인 역치를 잡기 위해 필요한 자료">
          지금 기록보다 다음 자료가 훨씬 중요해.
        </SectionTitle>

        <div className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[var(--shadow-soft)]">
          <table className="w-full border-collapse text-left align-top" data-testid="vdot-checklist-table">
            <thead>
              <tr className="border-b border-sky-100 bg-sky-50/40 text-[11.5px] font-extrabold text-slate-500">
                <th className="px-3 py-2.5">필요한 데이터</th>
                <th className="w-[84px] px-3 py-2.5">확인 목적</th>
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
                          {meta.label}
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
            가민에서 최근 러닝의 상단 차트 탭에 들어가서 <b className="font-extrabold text-slate-800">심박수 그래프</b>와{" "}
            <b className="font-extrabold text-slate-800">페이스 그래프</b>도 같이 보면 좋아. 가능하면 최근 인터벌이나 템포런 기록까지 함께 주면
            LT1·LT2·Sub-Threshold·VO₂max를 심박과 페이스, 트레드밀 속도까지 구분해서 훨씬 정밀하게 설정할 수 있어.
          </p>
        </div>
      </section>

      {/* ── 상표권 안전 고지 ───────────────────────────────── */}
      <footer
        className="space-y-1.5 border-t border-sky-100 px-1 pt-4 text-center"
        data-testid="vdot-trademark-notice"
      >
        <p className="text-[11px] leading-relaxed text-slate-400">
          {
            "페이스 기준값은 공개된 Daniels' Running Formula를 참고했습니다 (VDOT®는 The Run SMART Project, LLC의 등록상표). 심박 구간·LT1/LT2·E·M·T·I·R 훈련 세션 구성은 전 국가대표 및 현장 코칭 노하우를 바탕으로 설계했습니다."
          }
        </p>
        <p className="text-[10.5px] leading-relaxed text-slate-400">
          기록·VDOT는 로그인한 본인의 가민 러닝 기록만으로 계산합니다.
        </p>
      </footer>

      {/* ── 상단 핵심 칩 부가 설명 팝업 — 화면 상단 고정(items-start) · 배경 탭 / ✕ 닫기 / Esc ── */}
      {highlightPopup ? (
        <div
          className="fixed inset-0 z-[130] !m-0 flex items-start justify-center overflow-y-auto bg-slate-900/40 px-4 pt-4 pb-8 backdrop-blur-[2px]"
          data-testid="vdot-highlight-popup-backdrop"
          role="presentation"
          onClick={closeHighlightPopup}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vdot-highlight-popup-title"
            data-testid="vdot-highlight-popup"
            data-key={highlightPopup}
            className="w-full max-w-[420px] rounded-2xl border border-sky-100 bg-white p-4 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.45)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold tracking-tight text-blue-600">트레이닝 랩 · 부가 설명</p>
                <h2
                  id="vdot-highlight-popup-title"
                  className="mt-0.5 text-[16px] font-extrabold tracking-tight text-slate-900"
                  data-testid="vdot-highlight-popup-title"
                >
                  {TRAINING_LAB_HIGHLIGHTS.find((h) => h.key === highlightPopup)?.label}
                </h2>
              </div>
              <button
                type="button"
                data-testid="vdot-highlight-popup-close"
                aria-label="부가 설명 팝업 닫기"
                onClick={closeHighlightPopup}
                className="shrink-0 rounded-xl bg-sky-50 px-2.5 py-1.5 text-[12px] font-extrabold text-slate-500 transition-colors hover:bg-sky-100"
              >
                ✕ 닫기
              </button>
            </div>

            {highlightPopup === "lt" ? (
              <div className="mt-3 space-y-2.5" data-testid="vdot-highlight-popup-body">
                <p className="text-[12.5px] leading-[1.7] text-slate-600">
                  장거리 선수라면 단순히 Zone 2, Zone 4로 구분하기보다{" "}
                  <b className="font-extrabold text-slate-800">LT1</b>과 <b className="font-extrabold text-slate-800">LT2</b>를
                  구분해서 접근하는 게 좋아.
                </p>
                <div className="rounded-xl border border-sky-100 bg-white p-3" data-testid="vdot-lt-chart-card">
                  <h3 className="text-[13px] font-extrabold text-slate-900">운동강도에 따른 혈중 젖산 변화</h3>
                  <p className="mt-0.5 text-[11px] font-semibold text-slate-400">생리학적 개념을 설명하기 위한 예시 곡선</p>
                  <LactateChartSvg lt1={lt.lt1} lt2={lt.lt2} />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500" data-testid="vdot-lactate-note">
                    LT1·LT2의 실제 젖산 농도는 사람마다 다르며 각각 2·4mmol/L로 고정되지 않음.
                  </p>
                </div>
                <div className="overflow-hidden rounded-xl border border-sky-100 bg-white">
                  <table className="w-full border-collapse text-left align-top" data-testid="vdot-lt-table">
                    <thead>
                      <tr className="border-b border-sky-100 bg-sky-50/40 text-[11.5px] font-extrabold text-slate-500">
                        <th className="w-[92px] px-3 py-2.5">구분</th>
                        <th className="px-3 py-2.5 text-slate-900">LT1</th>
                        <th className="px-3 py-2.5 text-slate-900">LT2</th>
                      </tr>
                    </thead>
                    <tbody className="text-[12px] [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-top [&_tr]:border-b [&_tr]:border-sky-50 [&_tr:last-child]:border-b-0">
                      <tr>
                        <th scope="row" className="px-3 py-2.5 align-top text-[11.5px] font-bold text-slate-400">명칭</th>
                        <td className="font-extrabold text-slate-800">유산소 역치</td>
                        <td className="font-extrabold text-slate-800">두 번째 젖산역치</td>
                      </tr>
                      <tr>
                        <th scope="row" className="px-3 py-2.5 align-top text-[11.5px] font-bold text-slate-400">추정 심박수</th>
                        <td className="font-extrabold tabular-nums text-green-700" data-testid="vdot-lt1-hr">
                          {lt.lt1.low}~{lt.lt1.high}
                        </td>
                        <td className="font-extrabold tabular-nums text-orange-600" data-testid="vdot-lt2-hr">
                          {lt.lt2.low}~{lt.lt2.high}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" className="px-3 py-2.5 align-top text-[11.5px] font-bold text-slate-400">추천 VDOT 페이스</th>
                        <td className="font-extrabold tabular-nums text-blue-700" data-testid="vdot-lt1-pace">
                          {lt1Pace ? `M ${formatPaceRange(lt1Pace.fast, lt1Pace.slow)}` : "—"}
                        </td>
                        <td className="font-extrabold tabular-nums text-blue-700" data-testid="vdot-lt2-pace">
                          {lt2Pace ? `T ${formatPaceRange(lt2Pace.fast, lt2Pace.slow)}` : "—"}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" className="px-3 py-2.5 align-top text-[11.5px] font-bold text-slate-400">운동자각도</th>
                        <td className="font-bold text-slate-700">RPE 3~4</td>
                        <td className="font-bold text-slate-700">RPE 6~8</td>
                      </tr>
                      <tr>
                        <th scope="row" className="px-3 py-2.5 align-top text-[11.5px] font-bold text-slate-400">호흡</th>
                        <td className="font-bold text-slate-700">대화 가능</td>
                        <td className="font-bold text-slate-700">짧은 문장 가능</td>
                      </tr>
                      <tr>
                        <th scope="row" className="px-3 py-2.5 align-top text-[11.5px] font-bold text-slate-400">주요 목적</th>
                        <td className="font-bold text-slate-700">유산소 기반 향상</td>
                        <td className="font-bold text-slate-700">고강도 지속 능력 향상</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : highlightPopup === "subthreshold" ? (
              <div className="mt-3 space-y-2.5" data-testid="vdot-highlight-popup-body">
                <p className="text-[12.5px] leading-[1.7] text-slate-600">
                  Sub-Threshold는 <b className="font-extrabold text-slate-800">LT2(두 번째 젖산역치) 바로 아래</b> 강도야. 젖산이
                  천천히 쌓여서 12분씩 길게 유지할 수 있어.
                </p>
                <p className="text-[12.5px] leading-[1.7] text-slate-600">
                  <b className="font-extrabold text-slate-800">빌드업</b>은 세트마다 목표 심박을 1.5%p씩 살짝 올려, 세트를 거듭할수록
                  LT2 부근까지 강도를 끌어올리는 방식이야.
                </p>
                <div className="rounded-xl bg-sky-50/70 px-3 py-2.5" data-testid="vdot-highlight-buildup">
                  <div className="text-[11px] font-extrabold text-blue-700">
                    현재 최대심박수 {hrMax} 기준 · {sessionOptions.T}세트 빌드업 목표 심박
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1 text-[12px] font-extrabold tabular-nums text-slate-800">
                    {thresholdSetBlocks.map((b, i) => (
                      <span key={b.id} className="inline-flex items-center gap-1">
                        {i > 0 ? (
                          <span aria-hidden="true" className="text-slate-300">
                            →
                          </span>
                        ) : null}
                        <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-sky-100">
                          {i + 1}세트 {b.detail.replace(" bpm", "")}
                        </span>
                      </span>
                    ))}
                    <span className="text-[11px] font-bold text-slate-400">bpm</span>
                  </div>
                </div>
                <p className="text-[12.5px] leading-[1.7] text-slate-600" data-testid="vdot-highlight-subthreshold-tip">
                  {renderEmphasis(thresholdPopupSession.coachTips[0] ?? "")}
                </p>
                <p className="rounded-xl bg-blue-50/70 px-3 py-2 text-[11.5px] leading-snug font-semibold text-slate-600">
                  3번 「실전 훈련 세션 처방」의 <b className="font-extrabold text-blue-700">T 탭</b>에서 세트 수(2·3·4)를 골라 세트별
                  목표 심박과 코치 팁을 볼 수 있어.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5" data-testid="vdot-highlight-popup-body">
                <p className="text-[12.5px] leading-[1.7] text-slate-600">
                  트레드밀에서는 체온 상승과 냉각 부족으로{" "}
                  <b className="font-extrabold text-slate-800">같은 속도에서도 후반으로 갈수록 심박수가 올라가는 현상(심박 드리프트)</b>이
                  생겨.
                </p>
                <ul className="space-y-1.5" data-testid="vdot-highlight-drift-list">
                  {TREADMILL_DRIFT_CHECKS.map((item, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 rounded-xl bg-sky-50/70 px-3 py-2 text-[12.5px] leading-[1.6] text-slate-600"
                    >
                      <span aria-hidden="true" className="mt-[1px] shrink-0 font-extrabold text-emerald-500">
                        ✓
                      </span>
                      <span className="min-w-0">{renderEmphasis(item)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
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
