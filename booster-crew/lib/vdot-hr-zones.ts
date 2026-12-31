/**
 * VDOT · LT1/LT2 상세 분석 — 심박 구간·역치·세션 계산 (순수 함수, 서버·클라이언트 공용)
 *
 *  · 구간 비율은 최대심박수(HRmax) 기준 %HRmax 이며, 안정시 심박수(HRrest)를 입력하고
 *    카르보넨 토글을 켜면 %HRR(심박 여유량) 기준으로 같은 비율을 다시 계산한다.
 *  · 경계값 반올림: Math.round(hrMax × pct / 100) — 예) HRmax 175·82% = 144, 88% = 154.
 *  · 이 파일의 값은 모두 "최대심박수 비율 기반 추정치"다. 개인별 역치 측정 결과가 아니다.
 */

/** 화면 언어 — 기본은 한국어(ko). "en" 일 때만 영문 문구를 돌려준다 (KO 100% 무회귀) */
export type VdotLocale = "ko" | "en";

function isEn(locale?: string | null): boolean {
  return locale === "en";
}

export type HrZoneKey = "z1" | "z2" | "z3" | "subThreshold" | "threshold" | "race10k" | "vo2max";

export type HrZoneDef = {
  key: HrZoneKey;
  /** 화면 표기 이름 (예: "Z1 · 회복 조깅") */
  name: string;
  /** 짧은 이름 (아이콘·접근성용) */
  shortName: string;
  /** 하한 % (HRmax 또는 HRR) */
  loPct: number;
  /** 상한 % */
  hiPct: number;
  /** 컬러 바 색 */
  color: string;
  /** 나란히 매칭하는 VDOT 훈련 페이스 (Daniels E/M/T/I) */
  paceKey: "E" | "M" | "T" | "I";
  paceName: string;
  /** 선택한 러닝 강도가 이 구간에 들어왔을 때의 추정 문구 */
  estimateLabel: string;
};

export const HR_ZONE_DEFS: HrZoneDef[] = [
  {
    key: "z1",
    name: "Z1 · 회복 조깅",
    shortName: "회복 조깅",
    loPct: 55,
    hiPct: 65,
    color: "#94a3b8",
    paceKey: "E",
    paceName: "Easy",
    estimateLabel: "회복 조깅 영역으로 추정",
  },
  {
    key: "z2",
    name: "Z2 · 유산소 베이스",
    shortName: "유산소 베이스",
    loPct: 65,
    hiPct: 75,
    color: "#3b82f6",
    paceKey: "E",
    paceName: "Easy",
    estimateLabel: "저강도 유산소 훈련 영역으로 추정",
  },
  {
    key: "z3",
    name: "Z3 · 지속주",
    shortName: "지속주",
    loPct: 75,
    hiPct: 82,
    color: "#22c55e",
    paceKey: "M",
    paceName: "Marathon",
    estimateLabel: "지속주(템포) 영역으로 추정",
  },
  {
    key: "subThreshold",
    name: "Sub-Threshold · 역치 이하",
    shortName: "역치 이하",
    loPct: 82,
    hiPct: 88,
    color: "#a3b018",
    paceKey: "T",
    paceName: "Threshold",
    estimateLabel: "역치 이하(Sub-Threshold) 영역으로 추정",
  },
  {
    key: "threshold",
    name: "Threshold · 젖산역치",
    shortName: "젖산역치",
    loPct: 88,
    hiPct: 92,
    color: "#f59e0b",
    paceKey: "T",
    paceName: "Threshold",
    estimateLabel: "젖산역치 영역으로 추정",
  },
  {
    key: "race10k",
    name: "10km 레이스 강도",
    shortName: "10km 레이스",
    loPct: 92,
    hiPct: 95,
    color: "#f97316",
    paceKey: "I",
    paceName: "Interval",
    estimateLabel: "10km 레이스 강도 영역으로 추정",
  },
  {
    key: "vo2max",
    name: "VO₂max · 고강도",
    shortName: "VO₂max",
    loPct: 95,
    hiPct: 100,
    color: "#ef4444",
    paceKey: "I",
    paceName: "Interval",
    estimateLabel: "VO₂max 고강도 영역으로 추정",
  },
];


/** 영문 표시용 심박 구간 정의 — 비율·색·페이스 짝은 한국어 정의와 동일 */
export const HR_ZONE_DEFS_EN: HrZoneDef[] = [
  {
    key: "z1",
    name: "Z1 · Recovery jog",
    shortName: "Recovery jog",
    loPct: 55,
    hiPct: 65,
    color: "#94a3b8",
    paceKey: "E",
    paceName: "Easy",
    estimateLabel: "Estimated: recovery jog zone",
  },
  {
    key: "z2",
    name: "Z2 · Aerobic base",
    shortName: "Aerobic base",
    loPct: 65,
    hiPct: 75,
    color: "#3b82f6",
    paceKey: "E",
    paceName: "Easy",
    estimateLabel: "Estimated: low-intensity aerobic zone",
  },
  {
    key: "z3",
    name: "Z3 · Steady run",
    shortName: "Steady run",
    loPct: 75,
    hiPct: 82,
    color: "#22c55e",
    paceKey: "M",
    paceName: "Marathon",
    estimateLabel: "Estimated: steady (tempo) zone",
  },
  {
    key: "subThreshold",
    name: "Sub-Threshold",
    shortName: "Sub-Threshold",
    loPct: 82,
    hiPct: 88,
    color: "#a3b018",
    paceKey: "T",
    paceName: "Threshold",
    estimateLabel: "Estimated: sub-threshold zone",
  },
  {
    key: "threshold",
    name: "Threshold · Lactate threshold",
    shortName: "Lactate threshold",
    loPct: 88,
    hiPct: 92,
    color: "#f59e0b",
    paceKey: "T",
    paceName: "Threshold",
    estimateLabel: "Estimated: lactate threshold zone",
  },
  {
    key: "race10k",
    name: "10 km race intensity",
    shortName: "10 km race",
    loPct: 92,
    hiPct: 95,
    color: "#f97316",
    paceKey: "I",
    paceName: "Interval",
    estimateLabel: "Estimated: 10 km race intensity zone",
  },
  {
    key: "vo2max",
    name: "VO₂max · High intensity",
    shortName: "VO₂max",
    loPct: 95,
    hiPct: 100,
    color: "#ef4444",
    paceKey: "I",
    paceName: "Interval",
    estimateLabel: "Estimated: VO₂max high-intensity zone",
  },
];

/** 로케일별 심박 구간 정의 — 기본 ko(원본 그대로) */
export function getHrZoneDefs(locale?: string | null): HrZoneDef[] {
  return isEn(locale) ? HR_ZONE_DEFS_EN : HR_ZONE_DEFS;
}

/** 화면 기본값 — 스크린샷과 같은 최대심박수 가정값 */
export const DEFAULT_HR_MAX = 175;
export const HR_MAX_MIN = 140;
export const HR_MAX_MAX = 210;
export const HR_REST_MIN = 30;
export const HR_REST_MAX = 100;

/** LT1(유산소 역치) 추정 비율 — Z3 지속주 구간 75~82% */
export const LT1_PCT = { lo: 75, hi: 82 } as const;
/** LT2(두 번째 젖산역치) 추정 비율 — Threshold 구간 88~92% */
export const LT2_PCT = { lo: 88, hi: 92 } as const;

export function clampHrMax(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_HR_MAX;
  return Math.min(HR_MAX_MAX, Math.max(HR_MAX_MIN, Math.round(value)));
}

/** 안정시 심박수 입력값이 유효한지 (30~100 bpm, 최대심박수보다 충분히 낮아야 함) */
export function isValidHrRest(hrRest: number | null | undefined, hrMax: number): boolean {
  if (hrRest == null || !Number.isFinite(hrRest)) return false;
  return hrRest >= HR_REST_MIN && hrRest <= HR_REST_MAX && hrRest <= hrMax - 20;
}

/** 카르보넨 토글을 실제로 적용할지 — 안정시 심박수가 유효하고 토글이 켜졌을 때만 */
export function karvonenActive(
  hrMax: number,
  hrRest: number | null | undefined,
  useKarvonen: boolean,
): boolean {
  return Boolean(useKarvonen) && isValidHrRest(hrRest, hrMax);
}

/** 비율(%) → bpm. 카르보넨이면 HRrest + (HRmax − HRrest) × pct/100 */
export function hrAtPercent(
  hrMax: number,
  pct: number,
  hrRest?: number | null,
  useKarvonen = false,
): number {
  if (karvonenActive(hrMax, hrRest, useKarvonen)) {
    const rest = Number(hrRest);
    return Math.round(rest + ((hrMax - rest) * pct) / 100);
  }
  return Math.round((hrMax * pct) / 100);
}

export type HrZone = HrZoneDef & {
  /** 구간 하한 bpm */
  low: number;
  /** 구간 상한 bpm */
  high: number;
  /** 바 트랙(0~HRmax) 위 시작 위치 % */
  leftPct: number;
  /** 바 트랙 위 폭 % */
  widthPct: number;
};

export function buildHrZones(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  locale?: string | null;
}): HrZone[] {
  const hrMax = clampHrMax(input.hrMax);
  const useKarvonen = Boolean(input.useKarvonen);
  return getHrZoneDefs(input.locale).map((def) => {
    const low = hrAtPercent(hrMax, def.loPct, input.hrRest, useKarvonen);
    const high = hrAtPercent(hrMax, def.hiPct, input.hrRest, useKarvonen);
    return {
      ...def,
      low,
      high,
      leftPct: Math.max(0, Math.min(100, (low / hrMax) * 100)),
      widthPct: Math.max(1.2, Math.min(100, ((high - low) / hrMax) * 100)),
    };
  });
}

export type LtRanges = {
  lt1: { low: number; high: number };
  lt2: { low: number; high: number };
};

/** 추정 LT1(75~82%) · LT2(88~92%) 심박수 — HRmax·카르보넨 설정에 따라 함께 변한다 */
export function buildLtRanges(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
}): LtRanges {
  const hrMax = clampHrMax(input.hrMax);
  return {
    lt1: {
      low: hrAtPercent(hrMax, LT1_PCT.lo, input.hrRest, input.useKarvonen),
      high: hrAtPercent(hrMax, LT1_PCT.hi, input.hrRest, input.useKarvonen),
    },
    lt2: {
      low: hrAtPercent(hrMax, LT2_PCT.lo, input.hrRest, input.useKarvonen),
      high: hrAtPercent(hrMax, LT2_PCT.hi, input.hrRest, input.useKarvonen),
    },
  };
}

export type RunIntensity = {
  /** 표시용 강도 % (소수 1자리 반올림) */
  percent: number;
  /** "hrmax" | "hrr" */
  mode: "hrmax" | "hrr";
  /** 구간 판정에 쓰는 0~100 클램프 값 */
  clamped: number;
};

/** 선택한 러닝의 평균 심박수 → 강도 % */
export function computeRunIntensity(input: {
  avgHr: number | null | undefined;
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
}): RunIntensity | null {
  const avgHr = Number(input.avgHr);
  if (!Number.isFinite(avgHr) || avgHr <= 0) return null;
  const hrMax = clampHrMax(input.hrMax);
  const useHrr = karvonenActive(hrMax, input.hrRest, Boolean(input.useKarvonen));
  if (useHrr) {
    const rest = Number(input.hrRest);
    const raw = ((avgHr - rest) / (hrMax - rest)) * 100;
    const percent = Math.round(raw * 10) / 10;
    return { percent, mode: "hrr", clamped: Math.max(0, Math.min(100, raw)) };
  }
  const raw = (avgHr / hrMax) * 100;
  const percent = Math.round(raw * 10) / 10;
  return { percent, mode: "hrmax", clamped: Math.max(0, Math.min(100, raw)) };
}

/** 강도 %가 속하는 심박 구간 (마지막 구간은 100% 포함, 첫 구간 미만은 null) */
export function zoneForPercent(pct: number, locale?: string | null): HrZoneDef | null {
  if (!Number.isFinite(pct)) return null;
  const defs = getHrZoneDefs(locale);
  for (let i = defs.length - 1; i >= 0; i -= 1) {
    const def = defs[i];
    if (pct >= def.loPct && pct <= def.hiPct) return def;
  }
  if (pct > defs[defs.length - 1].hiPct) {
    return defs[defs.length - 1];
  }
  return null;
}

/** 강도 %에 대한 추정 문구 — 구간 밖(55% 미만)이면 회복 영역으로 안내 */
export function estimateZoneLabel(pct: number, locale?: string | null): string {
  const zone = zoneForPercent(pct, locale);
  if (zone) return zone.estimateLabel;
  if (pct < HR_ZONE_DEFS[0].loPct) {
    return isEn(locale) ? "Estimated: very low · recovery zone" : "매우 낮은 강도 · 회복 영역으로 추정";
  }
  const defs = getHrZoneDefs(locale);
  return defs[defs.length - 1].estimateLabel;
}

/** 강도 %에 대한 구간 이름(코치 문장에 넣는 짧은 표현) — ko: "영역으로 추정" 꼬리 제거 */
export function estimateZonePhrase(pct: number, locale?: string | null): string {
  const label = estimateZoneLabel(pct, locale);
  if (isEn(locale)) return label.replace(/^Estimated: /, "").replace(/ zone$/, "");
  return label.replace(" 영역으로 추정", "");
}

export const SESSION_SET_OPTIONS = [2, 3, 4] as const;
export type SessionSetCount = (typeof SESSION_SET_OPTIONS)[number];

/** VDOT 페이스 참고값 (초/km) — E/M/T/I/R */
export type SessionPace = { fast: number; slow: number };
export type SessionPaces = Partial<Record<"E" | "M" | "T" | "I" | "R", SessionPace>>;

export type SessionTabKey = "E" | "M" | "T" | "I" | "R";

export type SessionTabDef = {
  key: SessionTabKey;
  /** 탭 라벨 (예: "E · 이지런") */
  label: string;
  /** 짧은 이름 (예: "이지런") */
  shortName: string;
  /** 한 줄 설명 (예: "회복/유산소 베이스") */
  tagline: string;
  /** 4번 섹션 부제 — 선택 탭에 맞춰 바뀐다 */
  sectionSubtitle: string;
  /** 하단 요약 오른쪽 라벨 (예: "역치 본훈련") */
  mainLabelText: string;
  /** 토글 종류 — 시간(분) 또는 세트 수 */
  optionKind: "minutes" | "sets";
  /** 토글 앞 라벨 (예: "시간" · "세트") */
  optionLabel: string;
  /** 토글 선택지 */
  options: readonly number[];
  /** 기본 선택값 */
  defaultValue: number;
};

/** 기본 활성 탭 — 기존 Sub-Threshold 역치 세션을 그대로 유지 */
export const DEFAULT_SESSION_TAB: SessionTabKey = "T";

export const SESSION_TABS: readonly SessionTabDef[] = [
  {
    key: "E",
    label: "E · 이지런",
    shortName: "이지런",
    tagline: "회복/유산소 베이스",
    sectionSubtitle: "E · 이지런 — 회복과 유산소 베이스를 쌓는 날. 대화가 가능한 호흡으로 일관되게.",
    mainLabelText: "본훈련 시간",
    optionKind: "minutes",
    optionLabel: "시간",
    options: [30, 45, 60],
    defaultValue: 45,
  },
  {
    key: "M",
    label: "M · 지속주",
    shortName: "지속주",
    tagline: "마라톤/유산소 지속",
    sectionSubtitle: "M · 지속주 — 마라톤 페이스 감각과 유산소 지속력을 키우는 훈련.",
    mainLabelText: "지속주 본훈련",
    optionKind: "minutes",
    optionLabel: "시간",
    options: [30, 45, 60],
    defaultValue: 45,
  },
  {
    key: "T",
    label: "T · 역치",
    shortName: "역치",
    tagline: "Sub-Threshold",
    sectionSubtitle:
      "앞에서 이야기한 엘리트 마라톤 선수들의 훈련 방식을 응용한다면 처음부터 LT2 상단까지 올리기보다는 역치 이하에서 시작하는 것을 추천해.",
    mainLabelText: "역치 본훈련",
    optionKind: "sets",
    optionLabel: "세트",
    options: SESSION_SET_OPTIONS,
    defaultValue: 3,
  },
  {
    key: "I",
    label: "I · 인터벌",
    shortName: "인터벌",
    tagline: "VO₂max 고강도",
    sectionSubtitle: "I · 인터벌 — VO₂max를 끌어올리는 3분 고강도 인터벌.",
    mainLabelText: "고강도 본훈련",
    optionKind: "sets",
    optionLabel: "세트",
    options: [4, 5, 6],
    defaultValue: 5,
  },
  {
    key: "R",
    label: "R · 스피드",
    shortName: "스피드",
    tagline: "Repetition",
    sectionSubtitle: "R · 스피드 — 러닝 이코노미와 다리 회전을 다듬는 짧은 반복 질주.",
    mainLabelText: "스피드 본훈련",
    optionKind: "sets",
    optionLabel: "세트",
    options: [6, 8, 10],
    defaultValue: 8,
  },
];

/** 영문 훈련 세션 탭 정의 — 선택지·기본값은 한국어 정의와 동일 */
export const SESSION_TABS_EN: readonly SessionTabDef[] = [
  {
    key: "E",
    label: "E · Easy run",
    shortName: "Easy run",
    tagline: "Recovery / aerobic base",
    sectionSubtitle:
      "E · Easy run — a day to build recovery and aerobic base. Keep it consistent at a conversational breathing effort.",
    mainLabelText: "Main run time",
    optionKind: "minutes",
    optionLabel: "Time",
    options: [30, 45, 60],
    defaultValue: 45,
  },
  {
    key: "M",
    label: "M · Steady run",
    shortName: "Steady run",
    tagline: "Marathon / aerobic endurance",
    sectionSubtitle: "M · Steady run — builds marathon pace feel and aerobic endurance.",
    mainLabelText: "Steady main run",
    optionKind: "minutes",
    optionLabel: "Time",
    options: [30, 45, 60],
    defaultValue: 45,
  },
  {
    key: "T",
    label: "T · Threshold",
    shortName: "Threshold",
    tagline: "Sub-Threshold",
    sectionSubtitle:
      "Applying how elite marathoners train, it's better to start below threshold than to jump straight to the top of LT2.",
    mainLabelText: "Threshold main run",
    optionKind: "sets",
    optionLabel: "Sets",
    options: SESSION_SET_OPTIONS,
    defaultValue: 3,
  },
  {
    key: "I",
    label: "I · Intervals",
    shortName: "Intervals",
    tagline: "VO₂max high intensity",
    sectionSubtitle: "I · Intervals — 3-minute high-intensity intervals that lift VO₂max.",
    mainLabelText: "Hard main run",
    optionKind: "sets",
    optionLabel: "Sets",
    options: [4, 5, 6],
    defaultValue: 5,
  },
  {
    key: "R",
    label: "R · Speed",
    shortName: "Speed",
    tagline: "Repetition",
    sectionSubtitle: "R · Speed — short repeated sprints that sharpen running economy and leg turnover.",
    mainLabelText: "Speed main run",
    optionKind: "sets",
    optionLabel: "Sets",
    options: [6, 8, 10],
    defaultValue: 8,
  },
];

/** 로케일별 세션 탭 목록 — 기본 ko(원본 그대로) */
export function getSessionTabs(locale?: string | null): readonly SessionTabDef[] {
  return isEn(locale) ? SESSION_TABS_EN : SESSION_TABS;
}

export function getSessionTab(key: SessionTabKey, locale?: string | null): SessionTabDef {
  const tabs = getSessionTabs(locale);
  return tabs.find((t) => t.key === key) ?? tabs[2];
}

/** 선택값을 해당 탭 선택지 안의 가장 가까운 값으로 맞춘다 */
export function pickSessionOption(key: SessionTabKey, value: number | undefined): number {
  const tab = getSessionTab(key);
  const n = Number(value);
  if (!Number.isFinite(n)) return tab.defaultValue;
  let best = tab.options[0];
  for (const opt of tab.options) {
    if (Math.abs(opt - n) < Math.abs(best - n)) best = opt;
  }
  return best;
}

export type SessionBlock = {
  id: string;
  name: string;
  detail: string;
  /** 추가 안내 (예: R 스피드의 심박 목표 아님 안내) */
  note?: string;
  /** VDOT 참고 페이스 한 줄 (예: "T 3'58\"~4'09\"/km") */
  paceLabel?: string;
  /** 이 블록의 총 시간(분, 소수 가능 — R의 45초는 0.75분) */
  minutes: number;
  /** 오른쪽에 표시하는 시간 문구 (예: "15분" · "4분 30초") */
  timeLabel: string;
  color: string;
};

export type TrainingSession = {
  tab: SessionTabKey;
  /** 현재 선택값 (시간 또는 세트 수) */
  option: number;
  title: string;
  subtitle: string;
  /** 세트 수 (E·M은 1) */
  sets: number;
  blocks: SessionBlock[];
  totalMinutes: number;
  mainMinutes: number;
  mainSeconds: number;
  /** 하단 요약 오른쪽 큰 숫자 (예: "36분" · "6분") */
  mainValue: string;
  /** 하단 요약 오른쪽 작은 설명 (예: "8×45초 = 360초") */
  mainCaption?: string;
  /** 하단 요약 오른쪽 라벨 (예: "역치 본훈련") */
  mainLabelText: string;
  /** 카드 상단 강조 안내 (R: 심박 목표를 두지 않는 이유) */
  banner?: string;
  /** 코치 팁 — **굵게** 마크업 포함 */
  coachTips: string[];
};

/** 기존 이름 호환용 */
export type ThresholdSessionBlock = SessionBlock;
export type ThresholdSession = TrainingSession;

const SET_COLORS = ["#22c55e", "#a3b018", "#f59e0b", "#ef4444", "#dc2626"];

function makeBlock(
  b: Omit<SessionBlock, "timeLabel"> & { timeLabel?: string },
  locale?: string | null,
): SessionBlock {
  return { ...b, timeLabel: b.timeLabel ?? formatMinuteLabel(b.minutes, locale) };
}

/** 분(소수 가능) → "45분" · "4분 30초" (en: "45m" · "4m 30s") */
export function formatMinuteLabel(minutes: number, locale?: string | null): string {
  const totalSec = Math.round(minutes * 60);
  if (!Number.isFinite(totalSec) || totalSec <= 0) return isEn(locale) ? "0m" : "0분";
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (isEn(locale)) {
    if (s === 0) return `${m}m`;
    if (m === 0) return `${s}s`;
    return `${m}m ${s}s`;
  }
  if (s === 0) return `${m}분`;
  if (m === 0) return `${s}초`;
  return `${m}분 ${s}초`;
}

function sessionPaceLabel(paces: SessionPaces | undefined, key: "E" | "M" | "T" | "I" | "R"): string | undefined {
  const p = paces?.[key];
  if (!p || !Number.isFinite(p.fast) || !Number.isFinite(p.slow) || p.fast <= 0 || p.slow <= 0) return undefined;
  return `${key} ${formatPaceRange(p.fast, p.slow)}/km`;
}

/**
 * Sub-Threshold 역치 세션 처방 (T · 기본 탭 — 기존 로직·수치 그대로).
 *  · 워밍업 15분(Z2) → 1~N세트 12분 → 세트 사이 회복 조깅 2분 → 쿨다운 10분
 *  · 세트 목표 심박은 Sub-Threshold 구간(82~88%) 안에서 세트마다 1.5%p씩 살짝 올린다
 *    (1세트 82.8~85.8% · 2세트 84.3~87.3% · 3세트 85.8~88.8% · 4세트 87.3~90.3%)
 *    → HRmax 175 기준 1세트 145~150 · 2세트 148~153 · 3세트 150~155 bpm (스크린샷과 동일)
 *  · paces.T 가 있으면 세트 줄에 T 페이스 참고값을 병기한다.
 */
export function buildThresholdSession(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  sets?: number;
  paces?: SessionPaces;
  locale?: string | null;
}): TrainingSession {
  const locale = input.locale;
  const en = isEn(locale);
  const hrMax = clampHrMax(input.hrMax);
  const useKarvonen = Boolean(input.useKarvonen);
  const sets = pickSessionOption("T", input.sets ?? 3);
  const at = (pct: number) => hrAtPercent(hrMax, pct, input.hrRest, useKarvonen);
  const tPace = sessionPaceLabel(input.paces, "T");

  const blocks: SessionBlock[] = [];
  blocks.push(
    makeBlock(
      { id: "warmup", name: en ? "Warm-up" : "워밍업", detail: `${at(65)}~${at(75)} bpm`, minutes: 15, color: "#3b82f6" },
      locale,
    ),
  );

  for (let i = 0; i < sets; i += 1) {
    const center = 84.3 + 1.5 * i;
    const low = at(center - 1.5);
    const high = Math.min(hrMax, at(center + 1.5));
    blocks.push(
      makeBlock(
        {
          id: `set-${i + 1}`,
          name: en ? `Set ${i + 1}` : `${i + 1}세트`,
          detail: `${low}~${high} bpm`,
          paceLabel: tPace,
          minutes: 12,
          color: SET_COLORS[Math.min(i, SET_COLORS.length - 1)],
        },
        locale,
      ),
    );
    if (i < sets - 1) {
      blocks.push(
        makeBlock(
          {
            id: `recover-${i + 1}`,
            name: en ? "Recovery jog" : "회복 조깅",
            detail: en ? "Easy effort" : "편안한 강도",
            minutes: 2,
            color: "#94a3b8",
          },
          locale,
        ),
      );
    }
  }

  blocks.push(
    makeBlock(
      { id: "cooldown", name: en ? "Cool-down" : "쿨다운", detail: en ? "Easy effort" : "편안한 강도", minutes: 10, color: "#3b82f6" },
      locale,
    ),
  );

  const totalMinutes = blocks.reduce((sum, b) => sum + b.minutes, 0);
  return {
    tab: "T",
    option: sets,
    sets,
    title: en ? `Sub-Threshold 12 min × ${sets}` : `Sub-Threshold 12분 × ${sets}`,
    subtitle: en ? "Treadmill session · example on flat ground" : "트레드밀 훈련 · 정상 훈련기 기준 예시",
    blocks,
    totalMinutes,
    mainMinutes: 12 * sets,
    mainSeconds: 12 * sets * 60,
    mainValue: en ? `${12 * sets} min` : `${12 * sets}분`,
    mainLabelText: getSessionTab("T", locale).mainLabelText,
    coachTips: en
      ? [
          "When you first try it, **12 min × 2 sets** is plenty. Heart rate lags at the start of each set, so don't surge the pace just to hit the target HR.",
          "Also, on a treadmill, rising body temperature and poor cooling can cause **heart-rate drift**, so use a fan and check how much your HR climbs late in a set at the same speed.",
        ]
      : [
          "처음 시도할 때는 **12분 × 2세트**만 진행해도 충분해. 각 세트 초반에는 심박수가 늦게 올라오기 때문에 목표 심박수를 맞추려고 급격하게 속도를 높이면 안 돼.",
          "또한 트레드밀에서는 체온 상승과 냉각 부족으로 **심박 드리프트**가 발생할 수 있으니 선풍기를 사용하고, 동일한 속도에서 후반 심박수가 얼마나 상승하는지도 확인하는 게 좋아.",
        ],
  };
}

/**
 * E · 이지런 (회복/유산소 베이스) — 총 30/45/60분.
 *  · 워밍업 조깅 5분(Z1) → 이지런 20/35/50분(Z1~Z2 55~75% + E 페이스) → 정리·스트레칭 5분
 */
export function buildEasySession(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  minutes?: number;
  paces?: SessionPaces;
  locale?: string | null;
}): TrainingSession {
  const locale = input.locale;
  const en = isEn(locale);
  const hrMax = clampHrMax(input.hrMax);
  const useKarvonen = Boolean(input.useKarvonen);
  const total = pickSessionOption("E", input.minutes ?? 45);
  const main = total - 10;
  const at = (pct: number) => hrAtPercent(hrMax, pct, input.hrRest, useKarvonen);

  const blocks: SessionBlock[] = [
    makeBlock(
      {
        id: "warmup",
        name: en ? "Warm-up jog" : "워밍업 조깅",
        detail: `${at(55)}~${at(65)} bpm · Z1`,
        minutes: 5,
        color: "#3b82f6",
      },
      locale,
    ),
    makeBlock(
      {
        id: "main",
        name: en ? "Easy run" : "이지런",
        detail: `${at(55)}~${at(75)} bpm · Z1~Z2 (55~75%)`,
        paceLabel: sessionPaceLabel(input.paces, "E"),
        minutes: main,
        color: "#22c55e",
      },
      locale,
    ),
    makeBlock(
      {
        id: "cooldown",
        name: en ? "Easy finish · stretch" : "가벼운 정리 · 스트레칭",
        detail: en ? "Easy effort" : "편안한 강도",
        minutes: 5,
        color: "#3b82f6",
      },
      locale,
    ),
  ];

  return {
    tab: "E",
    option: total,
    sets: 1,
    title: en ? `Easy run ${total} min` : `이지런 ${total}분`,
    subtitle: en ? "Keep it consistent at a conversational breathing effort" : "대화 가능한 호흡으로 일관되게",
    blocks,
    totalMinutes: total,
    mainMinutes: main,
    mainSeconds: main * 60,
    mainValue: en ? `${main} min` : `${main}분`,
    mainCaption: en ? `Easy run ${main} of ${total} min` : `${total}분 중 이지런 ${main}분`,
    mainLabelText: getSessionTab("E", locale).mainLabelText,
    coachTips: en
      ? [
          "Keep your breathing conversational. If you're out of breath, you're already past E effort.",
          "Consistent **low-intensity volume** comes before distance. Building a little every day is the point.",
          "On a tired day, running only to the **top of Z1 (65%)** is enough.",
        ]
      : [
          "대화가 가능한 호흡을 유지해. 숨이 차다면 이미 E 강도가 아니야.",
          "거리보다 **일관된 저강도 볼륨**이 먼저야. 매일 조금씩 꾸준히 쌓는 게 핵심이야.",
          "피로가 누적된 날엔 **Z1 상단(65%)까지만** 뛰어도 충분해.",
        ],
  };
}

/**
 * M · 지속주 (마라톤/유산소 지속) — 본훈련 30/45/60분.
 *  · 워밍업 10분(Z2) → 지속주 본훈련 30/45/60분(Z3 75~82% + M 페이스) → 쿨다운 10분
 */
export function buildMarathonSession(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  minutes?: number;
  paces?: SessionPaces;
  locale?: string | null;
}): TrainingSession {
  const locale = input.locale;
  const en = isEn(locale);
  const hrMax = clampHrMax(input.hrMax);
  const useKarvonen = Boolean(input.useKarvonen);
  const main = pickSessionOption("M", input.minutes ?? 45);
  const at = (pct: number) => hrAtPercent(hrMax, pct, input.hrRest, useKarvonen);

  const blocks: SessionBlock[] = [
    makeBlock(
      {
        id: "warmup",
        name: en ? "Warm-up" : "워밍업",
        detail: `${at(65)}~${at(75)} bpm · Z2`,
        minutes: 10,
        color: "#3b82f6",
      },
      locale,
    ),
    makeBlock(
      {
        id: "main",
        name: en ? "Steady main run" : "지속주 본훈련",
        detail: `${at(75)}~${at(82)} bpm · Z3 (75~82%)`,
        paceLabel: sessionPaceLabel(input.paces, "M"),
        minutes: main,
        color: "#22c55e",
      },
      locale,
    ),
    makeBlock(
      {
        id: "cooldown",
        name: en ? "Cool-down" : "쿨다운",
        detail: en ? "Easy effort" : "편안한 강도",
        minutes: 10,
        color: "#3b82f6",
      },
      locale,
    ),
  ];

  return {
    tab: "M",
    option: main,
    sets: 1,
    title: en ? `Steady run ${main} min` : `지속주 ${main}분`,
    subtitle: en ? "Z3 75~82% · hold marathon pace" : "Z3 75~82% · 마라톤 페이스 지속",
    blocks,
    totalMinutes: main + 20,
    mainMinutes: main,
    mainSeconds: main * 60,
    mainValue: en ? `${main} min` : `${main}분`,
    mainCaption: en ? "Includes 10 min warm-up and cool-down each" : `워밍업·쿨다운 10분씩 포함`,
    mainLabelText: getSessionTab("M", locale).mainLabelText,
    coachTips: en
      ? [
          "Start the first 5–10 min slower than target and **build gradually**.",
          "If **HR drift exceeds 5–8 bpm** late in the run, slow the pace by 2–5 sec.",
          "On a treadmill a **fan is a must** — body heat alone pushes HR up at the same speed.",
        ]
      : [
          "초반 5~10분은 목표보다 느리게 시작해서 **서서히 올려**.",
          "후반에 **심박 드리프트가 5~8 bpm을 넘어서면** 속도를 2~5초 늦춰줘.",
          "트레드밀은 **선풍기 필수** — 체온 상승만으로도 같은 속도에서 심박이 올라.",
        ],
  };
}

/**
 * I · 인터벌 (VO₂max 고강도) — 세트 4/5/6.
 *  · 워밍업 15분(Z2) → [3분 질주(95~100% HRmax + I 페이스) + 2분 회복 조깅] × N → 쿨다운 10분
 */
export function buildIntervalSession(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  sets?: number;
  paces?: SessionPaces;
  locale?: string | null;
}): TrainingSession {
  const locale = input.locale;
  const en = isEn(locale);
  const hrMax = clampHrMax(input.hrMax);
  const useKarvonen = Boolean(input.useKarvonen);
  const sets = pickSessionOption("I", input.sets ?? 5);
  const at = (pct: number) => hrAtPercent(hrMax, pct, input.hrRest, useKarvonen);

  const blocks: SessionBlock[] = [
    makeBlock(
      {
        id: "warmup",
        name: en ? "Warm-up" : "워밍업",
        detail: `${at(65)}~${at(75)} bpm · Z2`,
        minutes: 15,
        color: "#3b82f6",
      },
      locale,
    ),
    makeBlock(
      {
        id: "interval",
        name: en ? `VO₂max intervals 3 min × ${sets}` : `VO₂max 인터벌 3분 × ${sets}`,
        detail: `${at(95)}~${at(100)} bpm · 95~100% HRmax`,
        paceLabel: sessionPaceLabel(input.paces, "I"),
        minutes: 3 * sets,
        color: "#ef4444",
      },
      locale,
    ),
    makeBlock(
      {
        id: "recover",
        name: en ? `Recovery jog 2 min × ${sets}` : `회복 조깅 2분 × ${sets}`,
        detail: en ? "Don't walk — keep an easy jog" : "걷지 말고 가벼운 조깅 유지",
        minutes: 2 * sets,
        color: "#94a3b8",
      },
      locale,
    ),
    makeBlock(
      {
        id: "cooldown",
        name: en ? "Cool-down" : "쿨다운",
        detail: en ? "Easy effort" : "편안한 강도",
        minutes: 10,
        color: "#3b82f6",
      },
      locale,
    ),
  ];

  return {
    tab: "I",
    option: sets,
    sets,
    title: en ? `VO₂max intervals 3 min × ${sets}` : `VO₂max 인터벌 3분 × ${sets}`,
    subtitle: en ? "High-intensity intervals · 95~100% HRmax" : "고강도 인터벌 · 95~100% HRmax",
    blocks,
    totalMinutes: 25 + 5 * sets,
    mainMinutes: 3 * sets,
    mainSeconds: 3 * sets * 60,
    mainValue: en ? `${3 * sets} min` : `${3 * sets}분`,
    mainCaption: en ? `${sets}×3 min` : `${sets}×3분`,
    mainLabelText: getSessionTab("I", locale).mainLabelText,
    coachTips: en
      ? [
          "Start **set 1 at about 95% of target** to find the feel.",
          "For the 2-min recovery, don't walk — **keep an easy jog**.",
          "If your HR doesn't come down before the next set, **don't force the remaining sets**.",
          "**At most once a week** — recovery is part of the training at this intensity.",
        ]
      : [
          "**1세트는 목표의 95% 정도**로 시작해서 감각을 잡아.",
          "회복 2분은 걷지 말고 **가벼운 조깅**을 유지해.",
          "다음 세트 전 심박이 안 내려오면 **무리해서 세트를 채우지 않기**.",
          "**주 1회 이내** 권장 — 고강도는 회복이 훈련의 일부야.",
        ],
  };
}

/**
 * R · 스피드 (Repetition) — 세트 6/8/10.
 *  · 워밍업 15분(Z2 + 질주 2~3회) → [45초 빠른 질주(약 200m · R 페이스 · 호흡/자세 기준) + 90초 완전 회복] × N → 쿨다운 10분
 *  · 45초 질주는 심박이 따라오지 못하므로 억지 목표 bpm을 두지 않고 페이스·착지 자세·완전 회복 기준으로 안내한다.
 */
export function buildRepetitionSession(input: {
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  sets?: number;
  paces?: SessionPaces;
  locale?: string | null;
}): TrainingSession {
  const locale = input.locale;
  const en = isEn(locale);
  const hrMax = clampHrMax(input.hrMax);
  const useKarvonen = Boolean(input.useKarvonen);
  const sets = pickSessionOption("R", input.sets ?? 8);
  const at = (pct: number) => hrAtPercent(hrMax, pct, input.hrRest, useKarvonen);
  const mainSeconds = 45 * sets;
  const recoverySeconds = 90 * sets;
  const mainMinutes = mainSeconds / 60;
  const recoveryMinutes = recoverySeconds / 60;

  const blocks: SessionBlock[] = [
    makeBlock(
      {
        id: "warmup",
        name: en ? "Warm-up" : "워밍업",
        detail: en ? `${at(65)}~${at(75)} bpm · Z2 + 2~3 strides` : `${at(65)}~${at(75)} bpm · Z2 + 질주 2~3회`,
        minutes: 15,
        color: "#3b82f6",
      },
      locale,
    ),
    makeBlock(
      {
        id: "rep",
        name: en ? `Speed 45 sec (about 200 m) × ${sets}` : `스피드 45초(약 200m) × ${sets}`,
        detail: en ? "R pace · foot strike · full recovery" : "R 페이스 · 착지 자세 · 완전 회복 기준",
        note: en ? "Too short for HR to catch up — no target bpm" : "짧은 질주라 심박이 따라오지 못해 — 목표 bpm은 두지 않아",
        paceLabel: sessionPaceLabel(input.paces, "R"),
        minutes: mainMinutes,
        color: "#8b5cf6",
      },
      locale,
    ),
    makeBlock(
      {
        id: "recover",
        name: en ? `Full recovery 90 sec × ${sets}` : `완전 회복 90초 × ${sets}`,
        detail: en ? "Walk or jog to fully recover · keep lactate low" : "걷기·조깅으로 완전 회복 · 젖산 쌓이지 않게",
        minutes: recoveryMinutes,
        color: "#94a3b8",
      },
      locale,
    ),
    makeBlock(
      {
        id: "cooldown",
        name: en ? "Cool-down" : "쿨다운",
        detail: en ? "Easy effort" : "편안한 강도",
        minutes: 10,
        color: "#3b82f6",
      },
      locale,
    ),
  ];

  return {
    tab: "R",
    option: sets,
    sets,
    title: en ? `Speed 45 sec × ${sets}` : `스피드 45초 × ${sets}`,
    subtitle: en ? "About 200 m sprints · 45 sec run + 90 sec recovery" : "약 200m 질주 · 45초 질주 + 90초 회복",
    blocks,
    totalMinutes: 25 + mainMinutes + recoveryMinutes,
    mainMinutes,
    mainSeconds,
    mainValue: formatMinuteLabel(mainMinutes, locale),
    mainCaption: en ? `${sets}×45 sec = ${mainSeconds} sec` : `${sets}×45초 = ${mainSeconds}초`,
    mainLabelText: getSessionTab("R", locale).mainLabelText,
    banner: en
      ? "At 45 seconds, heart rate can't catch up. Instead of a forced bpm target, go by **pace · foot strike · full recovery**."
      : "45초 짧은 질주는 심박이 따라오지 못해. 억지 목표 bpm 대신 **페이스 · 착지 자세 · 완전 회복** 기준으로 진행해.",
    coachTips: en
      ? [
          "**Don't let your form break down** at the end of each set — stop the set if breathing and foot strike fall apart.",
          "Respect **full recovery** so lactate doesn't build up. Short recovery isn't R training.",
          "Warm up **hamstrings and calves** thoroughly and wake up the nervous system with strides.",
        ]
      : [
          "매 세트 끝날 때 **자세가 무너지지 않게** — 호흡과 착지가 흐트러지면 세트를 멈춰.",
          "**완전 회복**을 지켜서 젖산이 쌓이지 않게 해. 회복이 짧으면 R 훈련이 아니야.",
          "**햄스트링·종아리 워밍업**을 철저히 하고 질주로 신경을 깨워.",
        ],
  };
}

/** 활성 탭에 맞는 세션을 만든다 (E·M·T·I·R 공용 진입점) */
export function buildSessionForTab(
  tab: SessionTabKey,
  input: {
    hrMax: number;
    hrRest?: number | null;
    useKarvonen?: boolean;
    value?: number;
    paces?: SessionPaces;
    locale?: string | null;
  },
): TrainingSession {
  switch (tab) {
    case "E":
      return buildEasySession({ ...input, minutes: input.value });
    case "M":
      return buildMarathonSession({ ...input, minutes: input.value });
    case "I":
      return buildIntervalSession({ ...input, sets: input.value });
    case "R":
      return buildRepetitionSession({ ...input, sets: input.value });
    default:
      return buildThresholdSession({ ...input, sets: input.value });
  }
}

/** mm:ss 페이스 표기 (예: 4'37") */
export function formatPaceMinSec(secPerKm: number): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return "-";
  const rounded = Math.round(secPerKm);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}'${String(seconds).padStart(2, "0")}"`;
}

/** 페이스 구간 표기 — 빠른 쪽~느린 쪽 (예: 4'10"~4'55") */
export function formatPaceRange(fastSecPerKm: number, slowSecPerKm: number): string {
  return `${formatPaceMinSec(fastSecPerKm)}~${formatPaceMinSec(slowSecPerKm)}`;
}

export type LactatePoint = {
  /** 운동강도 % (50~100 %HRmax 환산) */
  pct: number;
  /** 예시 젖산 농도 mmol/L */
  lactate: number;
};

export const LACTATE_DOMAIN = { from: 50, to: 100, maxMmol: 13 } as const;
export const LT_MID_PCT = {
  lt1: (LT1_PCT.lo + LT1_PCT.hi) / 2, // 78.5
  lt2: (LT2_PCT.lo + LT2_PCT.hi) / 2, // 90
} as const;

/**
 * "운동강도에 따른 혈중 젖산 변화" 예시 곡선.
 *  · 생리학적 개념 설명용 가상 곡선(사람마다 실제 값은 다름)
 *  · t = (강도% − 50) / 50, lactate = 1.2 + 3.31·t³ + 7.99·t⁸
 *    → LT1(78.5%) 부근 ≈ 1.9 mmol/L, LT2(90%) 부근 ≈ 4.2 mmol/L, 100% ≈ 12.5 mmol/L
 */
export function lactateAtPct(pct: number): number {
  const t = Math.max(0, Math.min(1, (pct - LACTATE_DOMAIN.from) / (LACTATE_DOMAIN.to - LACTATE_DOMAIN.from)));
  return 1.2 + 3.31 * t ** 3 + 7.99 * t ** 8;
}

export function buildLactateCurve(step = 1): LactatePoint[] {
  const points: LactatePoint[] = [];
  for (let pct = LACTATE_DOMAIN.from; pct <= LACTATE_DOMAIN.to; pct += step) {
    points.push({ pct, lactate: Math.round(lactateAtPct(pct) * 100) / 100 });
  }
  return points;
}

/** DevOps 체크리스트 상태 */
export type ChecklistState = "ok" | "partial" | "missing";

/* ─────────────────────────────────────────────────────────────
 * 내 심박 설정 기기 저장 · 가민 실측 최고 심박 제안 · 세션 공유 텍스트
 * ───────────────────────────────────────────────────────────── */

/** localStorage 키 접두사 — 같은 기기에서 계정 간 섞이지 않게 키 끝에 회원 id 를 붙인다 */
export const HR_SETTINGS_STORAGE_PREFIX = "crewone.pace.hr.v1";

export type StoredHrSettings = {
  hrMax: number;
  /** 안정시 심박수 입력 문자열 (빈 문자열이면 미입력) */
  hrRestStr: string;
  useKarvonen: boolean;
};

/** 회원별 localStorage 키 — 비어 있으면 null(저장하지 않음) */
export function hrSettingsStorageKey(memberId: string | null | undefined): string | null {
  const id = String(memberId ?? "").trim();
  if (!id) return null;
  return `${HR_SETTINGS_STORAGE_PREFIX}:${encodeURIComponent(id)}`;
}

/** 저장된 JSON 문자열 → 검증된 심박 설정. 없거나 깨졌으면 null(기본값 유지) */
export function parseStoredHrSettings(raw: string | null | undefined): StoredHrSettings | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== "object") return null;
    const hrMaxNum = Number(obj.hrMax);
    if (!Number.isFinite(hrMaxNum)) return null;
    const hrMax = clampHrMax(hrMaxNum);
    const restRaw = obj.hrRest ?? obj.hrRestStr;
    const restText =
      typeof restRaw === "number" ? String(restRaw) : typeof restRaw === "string" ? restRaw.trim() : "";
    const restNum = restText === "" ? null : Number(restText);
    const hrRestStr =
      restNum != null && Number.isFinite(restNum) && isValidHrRest(restNum, hrMax)
        ? String(Math.round(restNum))
        : "";
    return {
      hrMax,
      hrRestStr,
      useKarvonen: Boolean(obj.useKarvonen) && hrRestStr !== "",
    };
  } catch {
    return null;
  }
}

/** 심박 설정 → localStorage 저장 문자열 */
export function serializeHrSettings(settings: StoredHrSettings): string {
  const hrMax = clampHrMax(settings.hrMax);
  const restText = String(settings.hrRestStr ?? "").trim().slice(0, 6);
  const restNum = restText === "" ? null : Number(restText);
  return JSON.stringify({
    v: 1,
    hrMax,
    hrRest: restNum != null && Number.isFinite(restNum) ? restText : "",
    useKarvonen: Boolean(settings.useKarvonen),
  });
}

/** 가민 기록 최고 심박수 → HRmax 슬라이더 범위(HR_MAX_MIN~HR_MAX_MAX) 안일 때만 적용값 반환 */
export function normalizeGarminMaxHr(value: number | null | undefined): number | null {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < HR_MAX_MIN || rounded > HR_MAX_MAX) return null;
  return rounded;
}

/** 코치 팁의 **굵게** 마크업을 걷어 낸 평문 */
export function plainCoachText(text: string): string {
  return String(text ?? "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 4번 섹션 처방 세션을 카톡·크루방·메모에 붙여넣기 좋은 공유 텍스트로 만든다.
 *  · [CrewOne 트레이닝 랩] 탭 · 세션 제목 / 기준 HRmax(+ 카르보넨 안정시)
 *  · 단계 타임라인(심박·페이스 병기) / 총 시간·본훈련 / 핵심 코치 팁 1줄 / 출처 링크
 */
export function buildSessionShareText(input: {
  tab: SessionTabKey;
  session: TrainingSession;
  hrMax: number;
  hrRest?: number | null;
  useKarvonen?: boolean;
  locale?: string | null;
}): string {
  const locale = input.locale;
  const en = isEn(locale);
  const tabDef = getSessionTab(input.tab, locale);
  const session = input.session;
  const hrMax = clampHrMax(input.hrMax);
  const karv = karvonenActive(hrMax, input.hrRest, Boolean(input.useKarvonen));
  const basis = en
    ? karv
      ? `Basis: HRmax ${hrMax} bpm + resting ${Math.round(Number(input.hrRest))} bpm (Karvonen %HRR)`
      : `Basis: HRmax ${hrMax} bpm`
    : karv
      ? `기준: HRmax ${hrMax} bpm + 안정시 ${Math.round(Number(input.hrRest))} bpm (카르보넨 %HRR)`
      : `기준: HRmax ${hrMax} bpm`;
  const lines: string[] = [
    en
      ? `[CrewOne Training Lab] ${tabDef.label} · ${session.title}`
      : `[CrewOne 트레이닝 랩] ${tabDef.label} · ${session.title}`,
    basis,
    "",
  ];
  for (const b of session.blocks) {
    const detail = [b.detail, b.paceLabel].filter((v): v is string => Boolean(v && v.trim())).join(" · ");
    lines.push(`• ${b.name} ${b.timeLabel}${detail ? ` (${detail})` : ""}`);
  }
  lines.push(
    "",
    en
      ? `Total ${formatMinuteLabel(session.totalMinutes, locale)} · Main ${session.mainValue}`
      : `총 ${formatMinuteLabel(session.totalMinutes)} · 본훈련 ${session.mainValue}`,
  );
  const tip = session.coachTips[0] ? plainCoachText(session.coachTips[0]) : "";
  if (tip) lines.push(en ? `Coach tip: ${tip}` : `코치 팁: ${tip}`);
  lines.push("https://crewone.co.kr/pace");
  return lines.join("\n");
}
