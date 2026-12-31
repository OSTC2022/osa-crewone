/**
 * 크루 룰렛 추첨 — 순수 로직 (DB·next import 금지 · 서버·클라이언트·단위 테스트 공용)
 *
 *  · 종목별 모드 (크루별 체크박스 설정)
 *      - `☑ 룰렛 추첨 사용` ON  → 룰렛 칸 수 비율 확률 추첨
 *          · 마일리지: 기간 내 인정 마일리지(km) 합계 기준 `floor(km / kmPerSlot)` — 기본 정확히 10km당 1칸
 *          · 출석: 기간 내 인정 출석(attended) 횟수 1회당 1칸
 *      - `☑ 룰렛 추첨 사용` OFF → `1등 자동 지급(순위 기반)` 모드 — 룰렛 없이 기간 내 1위(가장 많이 뛴/출석한 크루원)에게 상품
 *      - `☑ 독식 방지 사용` ON (룰렛 ON 종목에만 적용) → 1인 최대 칸수 상한 + 중복 당첨 제외
 *          · 칸 수 비율 추첨이라 1등이 독식하지 않고 1칸 이상이면 누구나 당첨 가능 · 상한으로 격차를 줄이고
 *            같은 기간·종목 기당첨자는 다음 추첨 후보에서 제외할 수 있다
 *  · 기간: 월간(YYYY-MM) / 분기별(YYYY-Qn, 1분기 1~3월 · 2분기 4~6월 · 3분기 7~9월 · 4분기 10~12월)
 *      - 지난 달·지난 분기도 키로 조회해 언제든 추첨 가능 (서버가 실제 기록을 그 기간 범위로 다시 집계)
 *  · 저장: 새 테이블·SQL 없이 기존 crew_site_settings(key/value JSONB)에
 *      key = `crew_roulette_config:<crewId>` · value = RouletteConfig
 *      key = `crew_roulette_history:<crewId>` · value = { entries: RouletteHistoryEntry[] }
 *    → 크루마다 키가 달라 크루 간 절대 섞이지 않는다 (크루 격리)
 */

export const ROULETTE_CONFIG_KEY_PREFIX = "crew_roulette_config:";
export const ROULETTE_HISTORY_KEY_PREFIX = "crew_roulette_history:";

export type RouletteKind = "mileage" | "attendance";
export type RoulettePeriodMode = "month" | "quarter";
/** 당첨 방식 — roulette: 룰렛 확률 추첨 · first: 1등 자동 지급(순위 기반) */
export type RouletteAwardMode = "roulette" | "first";

export type RouletteConfig = {
  /** ☑ 룰렛 추첨 사용 — 종목별 독립. false 면 그 종목은 1등 자동 지급(순위 기반) 모드 */
  rouletteEnabled: { mileage: boolean; attendance: boolean };
  /** ☑ 독식 방지 사용 — 룰렛 ON 종목에만 적용 (최대 칸수 상한 · 중복 당첨 제외) */
  antiMonopoly: boolean;
  /** 마일리지 룰렛 — 몇 km 당 1칸 (기본 10) */
  kmPerSlot: number;
  /** 1인 최대 칸수 상한 — 0 이면 무제한 (독식 방지 ON 일 때만 적용) */
  maxSlotsPerMember: number;
  /** 중복 당첨 제외 — 같은 기간·같은 종목 기존 당첨자를 다음 추첨 후보에서 제외 (독식 방지 ON 일 때만 적용) */
  excludePreviousWinners: boolean;
};

export const DEFAULT_ROULETTE_CONFIG: RouletteConfig = {
  rouletteEnabled: { mileage: true, attendance: true },
  antiMonopoly: true,
  kmPerSlot: 10,
  maxSlotsPerMember: 10,
  excludePreviousWinners: true,
};

export const ROULETTE_KM_PER_SLOT_OPTIONS = [5, 10, 20, 30, 50] as const;
export const ROULETTE_MAX_SLOTS_OPTIONS = [0, 5, 10, 20] as const;
export const ROULETTE_KM_PER_SLOT_MIN = 1;
export const ROULETTE_KM_PER_SLOT_MAX = 100;
export const ROULETTE_MAX_SLOTS_CAP = 500;
export const ROULETTE_HISTORY_MAX_ENTRIES = 200;

/** 룰렛판 조각 색 — 깔끔한 블루·골드 페스티벌 톤 (이웃한 조각끼리 서로 다른 색) */
export const ROULETTE_SLICE_COLORS = [
  "#2563eb",
  "#f59e0b",
  "#0ea5e9",
  "#eab308",
  "#4f46e5",
  "#f97316",
  "#0891b2",
  "#d97706",
  "#1d4ed8",
  "#fb923c",
  "#7c3aed",
  "#059669",
] as const;

export function isRouletteKind(value: unknown): value is RouletteKind {
  return value === "mileage" || value === "attendance";
}

export function isRoulettePeriodMode(value: unknown): value is RoulettePeriodMode {
  return value === "month" || value === "quarter";
}

/** crew_site_settings 에 저장하는 이 크루 전용 키 (크루가 다르면 키도 달라 서로 덮어쓰지 않는다) */
export function rouletteConfigKey(crewId: string): string {
  return `${ROULETTE_CONFIG_KEY_PREFIX}${String(crewId ?? "").trim()}`;
}

export function rouletteHistoryKey(crewId: string): string {
  return `${ROULETTE_HISTORY_KEY_PREFIX}${String(crewId ?? "").trim()}`;
}

/* -------------------------------------------------------------------------- */
/*  설정 정규화 · 검증                                                         */
/* -------------------------------------------------------------------------- */

function sanitizeConfigKmPerSlot(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < ROULETTE_KM_PER_SLOT_MIN || n > ROULETTE_KM_PER_SLOT_MAX) {
    return DEFAULT_ROULETTE_CONFIG.kmPerSlot;
  }
  return n;
}

function sanitizeConfigMaxSlots(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > ROULETTE_MAX_SLOTS_CAP) {
    return DEFAULT_ROULETTE_CONFIG.maxSlotsPerMember;
  }
  return n;
}

/** DB(crew_site_settings.value)에 저장된 값 → 정규화된 설정. 어떤 모양이 와도 throw 없이 기본값으로 안전 처리 */
export function parseRouletteConfig(value: unknown): RouletteConfig {
  let source: unknown = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return {
      ...DEFAULT_ROULETTE_CONFIG,
      rouletteEnabled: { ...DEFAULT_ROULETTE_CONFIG.rouletteEnabled },
    };
  }
  const rec = source as Record<string, unknown>;
  const enabledRaw = rec.rouletteEnabled;
  const enabledRec =
    enabledRaw && typeof enabledRaw === "object" && !Array.isArray(enabledRaw)
      ? (enabledRaw as Record<string, unknown>)
      : null;
  return {
    rouletteEnabled: {
      mileage: enabledRec ? enabledRec.mileage !== false : true,
      attendance: enabledRec ? enabledRec.attendance !== false : true,
    },
    antiMonopoly: rec.antiMonopoly !== false,
    kmPerSlot: sanitizeConfigKmPerSlot(rec.kmPerSlot),
    maxSlotsPerMember: sanitizeConfigMaxSlots(rec.maxSlotsPerMember),
    excludePreviousWinners: rec.excludePreviousWinners !== false,
  };
}

export type RouletteConfigValidation =
  | { ok: true; config: RouletteConfig }
  | { ok: false; error: string };

/** 설정 입력 검증 (API · 클라이언트 공용) — 모든 필드가 정확한 형식이어야 통과 */
export function validateRouletteConfigInput(input: unknown): RouletteConfigValidation {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "룰렛 설정을 확인해 주세요." };
  }
  const rec = input as Record<string, unknown>;
  const enabled = rec.rouletteEnabled;
  if (
    !enabled ||
    typeof enabled !== "object" ||
    Array.isArray(enabled) ||
    typeof (enabled as Record<string, unknown>).mileage !== "boolean" ||
    typeof (enabled as Record<string, unknown>).attendance !== "boolean"
  ) {
    return { ok: false, error: "룰렛 추첨 사용 설정을 확인해 주세요." };
  }
  if (typeof rec.antiMonopoly !== "boolean") {
    return { ok: false, error: "독식 방지 사용 설정을 확인해 주세요." };
  }
  if (
    typeof rec.kmPerSlot !== "number" ||
    !Number.isInteger(rec.kmPerSlot) ||
    rec.kmPerSlot < ROULETTE_KM_PER_SLOT_MIN ||
    rec.kmPerSlot > ROULETTE_KM_PER_SLOT_MAX
  ) {
    return {
      ok: false,
      error: `마일리지 칸 기준은 ${ROULETTE_KM_PER_SLOT_MIN}~${ROULETTE_KM_PER_SLOT_MAX}km 사이의 정수로 정해 주세요.`,
    };
  }
  if (
    typeof rec.maxSlotsPerMember !== "number" ||
    !Number.isInteger(rec.maxSlotsPerMember) ||
    rec.maxSlotsPerMember < 0 ||
    rec.maxSlotsPerMember > ROULETTE_MAX_SLOTS_CAP
  ) {
    return { ok: false, error: "1인 최대 칸수 설정을 확인해 주세요." };
  }
  if (typeof rec.excludePreviousWinners !== "boolean") {
    return { ok: false, error: "중복 당첨 제외 설정을 확인해 주세요." };
  }
  const enabledRec = enabled as Record<string, boolean>;
  return {
    ok: true,
    config: {
      rouletteEnabled: { mileage: enabledRec.mileage, attendance: enabledRec.attendance },
      antiMonopoly: rec.antiMonopoly,
      kmPerSlot: rec.kmPerSlot,
      maxSlotsPerMember: rec.maxSlotsPerMember,
      excludePreviousWinners: rec.excludePreviousWinners,
    },
  };
}

/** 이 종목이 룰렛 추첨 모드인지 (false = 1등 자동 지급 모드) */
export function isRouletteEnabledFor(config: RouletteConfig, kind: RouletteKind): boolean {
  return config.rouletteEnabled[kind] !== false;
}

/* -------------------------------------------------------------------------- */
/*  기간 계산 (월간 / 분기별)                                                   */
/* -------------------------------------------------------------------------- */

export type RoulettePeriod = {
  mode: RoulettePeriodMode;
  /** 정규화된 기간 키 — 월간 YYYY-MM · 분기별 YYYY-Qn */
  key: string;
  label: string;
  /** 기간 시작일 (YYYY-MM-DD, 양끝 포함) */
  start: string;
  /** 기간 종료일 (YYYY-MM-DD, 양끝 포함) */
  end: string;
  prevKey: string;
  nextKey: string;
  /** 다음 기간이 아직 오지 않았는지(미래 기간으로는 넘어갈 수 없음) */
  canNext: boolean;
  isCurrent: boolean;
  /** 주기를 바꿀 때 이어서 볼 기간 키 (월→그 달의 분기, 분기→분기 중간 달) */
  otherModeKey: string;
};

export type RoulettePeriodOption = { key: string; label: string; isCurrent: boolean };

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function quarterOfMonth(month: number): number {
  return Math.floor((month - 1) / 3) + 1;
}

export function currentMonthKeyOf(todayKey: string): string {
  return todayKey.slice(0, 7);
}

export function currentQuarterKeyOf(todayKey: string): string {
  const [y, m] = todayKey.slice(0, 7).split("-").map(Number);
  return `${y}-Q${quarterOfMonth(m)}`;
}

export function currentRoulettePeriodKey(mode: RoulettePeriodMode, todayKey: string): string {
  return mode === "quarter" ? currentQuarterKeyOf(todayKey) : currentMonthKeyOf(todayKey);
}

export function periodLabelFromKey(mode: RoulettePeriodMode, key: string): string {
  if (mode === "quarter") {
    const m = key.match(/^(\d{4})-Q([1-4])$/);
    return m ? `${m[1]}년 ${m[2]}분기` : key;
  }
  const m = key.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  return m ? `${m[1]}년 ${Number(m[2])}월` : key;
}

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const QUARTER_KEY_RE = /^\d{4}-Q[1-4]$/;

/** 기간 키가 올바른 형식이고 아직 오지 않은 기간이 아닌지 (과거·현재 기간만 허용) */
export function isAllowedRoulettePeriodKey(
  mode: RoulettePeriodMode,
  key: unknown,
  todayKey: string,
): boolean {
  if (typeof key !== "string") return false;
  const pattern = mode === "quarter" ? QUARTER_KEY_RE : MONTH_KEY_RE;
  if (!pattern.test(key)) return false;
  return key <= currentRoulettePeriodKey(mode, todayKey);
}

/** 오늘(KST 날짜 키) 기준으로 월간/분기별 기간을 해석한다 — 잘못된 키는 현재 기간으로 대체 */
export function resolveRoulettePeriod(
  modeInput: unknown,
  rawKey: unknown,
  todayKey: string,
): RoulettePeriod {
  const mode: RoulettePeriodMode = modeInput === "quarter" ? "quarter" : "month";
  const currentMonth = currentMonthKeyOf(todayKey);
  const currentQuarter = currentQuarterKeyOf(todayKey);

  if (mode === "quarter") {
    const raw = typeof rawKey === "string" ? rawKey.trim() : "";
    const key = QUARTER_KEY_RE.test(raw) ? raw : currentQuarter;
    const [yStr, qStr] = key.split("-Q");
    const year = Number(yStr);
    const quarter = Number(qStr);
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = quarter * 3;
    const prevYear = quarter === 1 ? year - 1 : year;
    const prevQuarter = quarter === 1 ? 4 : quarter - 1;
    const nextYear = quarter === 4 ? year + 1 : year;
    const nextQuarter = quarter === 4 ? 1 : quarter + 1;
    const nextKey = `${nextYear}-Q${nextQuarter}`;
    return {
      mode,
      key,
      label: `${year}년 ${quarter}분기`,
      start: `${year}-${pad2(startMonth)}-01`,
      end: `${year}-${pad2(endMonth)}-${pad2(lastDayOfMonth(year, endMonth))}`,
      prevKey: `${prevYear}-Q${prevQuarter}`,
      nextKey,
      canNext: nextKey <= currentQuarter,
      isCurrent: key === currentQuarter,
      otherModeKey: `${year}-${pad2(startMonth + 1)}`,
    };
  }

  const raw = typeof rawKey === "string" ? rawKey.trim() : "";
  const key = MONTH_KEY_RE.test(raw) ? raw : currentMonth;
  const [yStr, mStr] = key.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const prevDate = new Date(Date.UTC(year, month - 2, 1));
  const nextDate = new Date(Date.UTC(year, month, 1));
  const prevKey = `${prevDate.getUTCFullYear()}-${pad2(prevDate.getUTCMonth() + 1)}`;
  const nextKey = `${nextDate.getUTCFullYear()}-${pad2(nextDate.getUTCMonth() + 1)}`;
  return {
    mode,
    key,
    label: `${year}년 ${month}월`,
    start: `${key}-01`,
    end: `${key}-${pad2(lastDayOfMonth(year, month))}`,
    prevKey,
    nextKey,
    canNext: nextKey <= currentMonth,
    isCurrent: key === currentMonth,
    otherModeKey: `${year}-Q${quarterOfMonth(month)}`,
  };
}

/** 주기 전환 시 이어서 볼 기간 키 (월↔분기) — 잘못된 키면 null */
export function convertRoulettePeriodKey(
  fromMode: RoulettePeriodMode,
  key: string,
  toMode: RoulettePeriodMode,
): string | null {
  if (fromMode === toMode) return key;
  if (fromMode === "month" && toMode === "quarter") {
    const m = key.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
    if (!m) return null;
    return `${m[1]}-Q${quarterOfMonth(Number(m[2]))}`;
  }
  if (fromMode === "quarter" && toMode === "month") {
    const m = key.match(/^(\d{4})-Q([1-4])$/);
    if (!m) return null;
    const startMonth = (Number(m[2]) - 1) * 3 + 1;
    return `${m[1]}-${pad2(startMonth + 1)}`;
  }
  return null;
}

/**
 * 기간 선택 드롭다운 옵션 — 최근 12개월 / 최근 8분기(현재 포함) + 과거 추첨 이력이 있는 기간(더 오래돼도 포함)
 *  · 미래 기간·형식이 틀린 키는 제외 · 최신순 정렬
 */
export function buildRoulettePeriodOptions(
  mode: RoulettePeriodMode,
  todayKey: string,
  extraKeys: Iterable<string> = [],
): RoulettePeriodOption[] {
  const currentKey = currentRoulettePeriodKey(mode, todayKey);
  const keys = new Set<string>();
  const count = mode === "month" ? 12 : 8;
  let cursor = currentKey;
  for (let i = 0; i < count; i += 1) {
    keys.add(cursor);
    cursor = resolveRoulettePeriod(mode, cursor, todayKey).prevKey;
  }
  for (const extra of extraKeys) {
    if (isAllowedRoulettePeriodKey(mode, extra, todayKey)) keys.add(extra);
  }
  return [...keys]
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .map((key) => ({ key, label: periodLabelFromKey(mode, key), isCurrent: key === currentKey }));
}

/* -------------------------------------------------------------------------- */
/*  기간 내 기록 집계                                                           */
/* -------------------------------------------------------------------------- */

export type RouletteMileageLogLite = {
  member_id?: string | null;
  distance_km?: number | string | null;
  activity_date?: string | null;
};

/**
 * 마일리지 로그 → 크루원별 기간 내 합계(km)
 *  · 이 크루 승인 크루원(memberIds)만 · activity_date 가 start~end(YYYY-MM-DD, 양끝 포함) 안만
 *  · 멀티 크루 가입자의 한 기록이 양쪽 크루 단순 마일리지에 반영되는 기존 규칙(크루방 랭킹)과 동일
 */
export function aggregateRouletteMileage(
  logs: RouletteMileageLogLite[],
  memberIds: Iterable<string>,
  start: string,
  end: string,
): Map<string, number> {
  const totals = new Map<string, number>();
  const memberSet = new Set<string>();
  for (const id of memberIds) memberSet.add(String(id));
  const s = String(start ?? "").slice(0, 10);
  const e = String(end ?? "").slice(0, 10);
  if (!s || !e) return totals;
  for (const log of logs ?? []) {
    if (!log) continue;
    const memberId = String(log.member_id ?? "");
    if (!memberSet.has(memberId)) continue;
    const dateKey = String(log.activity_date ?? "").slice(0, 10);
    if (!dateKey || dateKey < s || dateKey > e) continue;
    const km = Number(log.distance_km ?? 0);
    if (!Number.isFinite(km) || km <= 0) continue;
    totals.set(memberId, (totals.get(memberId) ?? 0) + km);
  }
  return totals;
}

/* -------------------------------------------------------------------------- */
/*  룰렛 후보 · 칸수 · 확률                                                     */
/* -------------------------------------------------------------------------- */

export type RouletteMemberLite = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  avatarFrame?: string | null;
};

export type RouletteCandidate = {
  memberId: string;
  name: string;
  avatarUrl: string | null;
  avatarFrame: string | null;
  /** 기간 내 인정 마일리지(km, 소수 1자리) 또는 출석 인정 횟수 */
  value: number;
  /** 1인 최대 칸수 상한 적용 전 칸수 */
  rawSlots: number;
  /** 최종 칸수 (독식 방지 상한 적용 후 · 당첨 확률 비중) */
  slots: number;
  /** 0~1 당첨 확률 */
  probability: number;
};

export type RouletteExcludedWinner = { memberId: string; name: string };

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

type ValueSource = Map<string, number> | Record<string, number> | null | undefined;

function readValue(source: ValueSource, memberId: string): number {
  if (!source) return 0;
  if (source instanceof Map) return Number(source.get(memberId) ?? 0);
  const rec = source as Record<string, number>;
  return Object.prototype.hasOwnProperty.call(rec, memberId) ? Number(rec[memberId] ?? 0) : 0;
}

/** 값(km 또는 출석 횟수) → 룰렛 칸수. 마일리지는 소수 1자리로 반올림한 뒤 floor(km / kmPerSlot) */
export function slotsForRouletteValue(kind: RouletteKind, value: number, kmPerSlot: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (kind === "attendance") return Math.floor(value + 1e-9);
  const km = round1(value);
  if (km <= 0) return 0;
  const unit = Number.isFinite(kmPerSlot) && kmPerSlot > 0 ? kmPerSlot : DEFAULT_ROULETTE_CONFIG.kmPerSlot;
  return Math.floor(km / unit + 1e-9);
}

export type BuildRouletteCandidatesInput = {
  kind: RouletteKind;
  members: RouletteMemberLite[];
  /** memberId → 기간 내 합계 km (mileage) 또는 출석 횟수 (attendance) */
  values: ValueSource;
  config?: Partial<RouletteConfig> | null;
  /** 중복 당첨 제외로 후보에서 뺄 memberId 들 */
  excludeMemberIds?: Iterable<string>;
};

export type BuildRouletteCandidatesResult = {
  candidates: RouletteCandidate[];
  excluded: RouletteExcludedWinner[];
  totalSlots: number;
};

/**
 * 룰렛 후보 만들기
 *  · 1칸 이상인 크루원만 후보 (마일리지 기본 10km당 1칸 · 출석 1회당 1칸)
 *  · excludeMemberIds 는 1칸 이상 되는 크루원일 때만 excluded 에 기록하고 후보에서 뺀다
 *  · 독식 방지(antiMonopoly) ON 일 때만 1인 최대 칸수 상한(maxSlotsPerMember > 0)을 적용 — OFF 면 무제한
 *  · 확률 = 내 칸수 / 전체 칸수 · 정렬: 칸수 ↓ · 값 ↓ · 이름 가나다 (룰렛판 조각 순서와 같다)
 */
export function buildRouletteCandidates(input: BuildRouletteCandidatesInput): BuildRouletteCandidatesResult {
  const config = parseRouletteConfig(input.config ?? {});
  const exclude = new Set<string>();
  for (const id of input.excludeMemberIds ?? []) exclude.add(String(id));
  const cap = config.antiMonopoly && config.maxSlotsPerMember > 0 ? config.maxSlotsPerMember : 0;

  const rows: Omit<RouletteCandidate, "probability">[] = [];
  const excluded: RouletteExcludedWinner[] = [];
  const seen = new Set<string>();

  for (const m of input.members ?? []) {
    if (!m || !m.id) continue;
    const id = String(m.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const rawValue = readValue(input.values, id);
    const value =
      input.kind === "mileage"
        ? round1(Number.isFinite(rawValue) ? rawValue : 0)
        : Math.max(0, Math.floor(Number.isFinite(rawValue) ? rawValue : 0));
    const rawSlots = slotsForRouletteValue(input.kind, value, config.kmPerSlot);
    if (rawSlots <= 0) continue;
    if (exclude.has(id)) {
      excluded.push({ memberId: id, name: m.name });
      continue;
    }
    const slots = cap > 0 ? Math.min(rawSlots, cap) : rawSlots;
    rows.push({
      memberId: id,
      name: m.name,
      avatarUrl: m.avatarUrl ?? null,
      avatarFrame: m.avatarFrame ?? null,
      value,
      rawSlots,
      slots,
    });
  }

  rows.sort(
    (a, b) =>
      b.slots - a.slots ||
      b.value - a.value ||
      a.name.localeCompare(b.name, "ko") ||
      a.memberId.localeCompare(b.memberId),
  );
  const totalSlots = rows.reduce((sum, r) => sum + r.slots, 0);
  const candidates: RouletteCandidate[] = rows.map((r) => ({
    ...r,
    probability: totalSlots > 0 ? r.slots / totalSlots : 0,
  }));
  return { candidates, excluded, totalSlots };
}

/**
 * 가중 추첨 — 칸 수 비율대로 공정하게 1명 선택
 *  · randomInt(maxExclusive) 는 0 이상 maxExclusive 미만의 정수를 돌려주는 난수 함수
 *      서버에서는 crypto.randomInt 를 주입한다 (예측 불가 · 편향 없음)
 *  · 후보가 없거나 칸 합이 0이면 null
 */
export function pickRouletteWinner<T extends { memberId: string; slots: number }>(
  candidates: T[],
  randomInt: (maxExclusive: number) => number,
): T | null {
  const list = candidates ?? [];
  const total = list.reduce((sum, c) => sum + (c.slots > 0 ? c.slots : 0), 0);
  if (total <= 0) return null;
  const r = randomInt(total);
  if (!Number.isInteger(r) || r < 0 || r >= total) {
    throw new RangeError("randomInt(total) must return an integer in [0, total)");
  }
  let acc = 0;
  for (const c of list) {
    if (c.slots <= 0) continue;
    acc += c.slots;
    if (r < acc) return c;
  }
  return list[list.length - 1] ?? null;
}

/* -------------------------------------------------------------------------- */
/*  1등 자동 지급(순위 기반) 모드 — 기간 내 순위                                */
/* -------------------------------------------------------------------------- */

export type RouletteRankCandidate = {
  memberId: string;
  name: string;
  avatarUrl: string | null;
  avatarFrame: string | null;
  /** 기간 내 인정 마일리지(km, 소수 1자리) 또는 출석 인정 횟수 */
  value: number;
  /** 공동 순위(1, 1, 3 …) — 같은 값은 같은 순위 */
  rank: number;
};

export type BuildRouletteRankingInput = {
  kind: RouletteKind;
  members: RouletteMemberLite[];
  values: ValueSource;
};

/**
 * 1등 자동 지급(순위 기반) 모드의 순위표
 *  · 기간 내 값이 1 이상(0.1km 이상)인 크루원만 · 값 ↓ · 이름 가나다 (동점이면 공동 순위)
 *  · 1위(topGroup = rank 1)가 상품 대상 — 동점 1위가 여럿이면 운영진이 확정할 1명을 고른다
 */
export function buildRouletteRanking(input: BuildRouletteRankingInput): RouletteRankCandidate[] {
  const rows: Omit<RouletteRankCandidate, "rank">[] = [];
  const seen = new Set<string>();
  for (const m of input.members ?? []) {
    if (!m || !m.id) continue;
    const id = String(m.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const rawValue = readValue(input.values, id);
    const value =
      input.kind === "mileage"
        ? round1(Number.isFinite(rawValue) ? rawValue : 0)
        : Math.max(0, Math.floor(Number.isFinite(rawValue) ? rawValue : 0));
    if (value <= 0 || (input.kind === "mileage" && value < 0.1)) continue;
    rows.push({
      memberId: id,
      name: m.name,
      avatarUrl: m.avatarUrl ?? null,
      avatarFrame: m.avatarFrame ?? null,
      value,
    });
  }
  rows.sort(
    (a, b) =>
      b.value - a.value ||
      a.name.localeCompare(b.name, "ko") ||
      a.memberId.localeCompare(b.memberId),
  );
  const out: RouletteRankCandidate[] = [];
  let prevValue: number | null = null;
  let prevRank = 0;
  rows.forEach((row, idx) => {
    const rank = prevValue !== null && row.value === prevValue ? prevRank : idx + 1;
    prevValue = row.value;
    prevRank = rank;
    out.push({ ...row, rank });
  });
  return out;
}

/** 1위 후보 집합 (공동 1위 포함) */
export function firstPlaceGroup(ranking: RouletteRankCandidate[]): RouletteRankCandidate[] {
  return (ranking ?? []).filter((r) => r.rank === 1);
}

/* -------------------------------------------------------------------------- */
/*  룰렛판 기하 — 조각 각도 · 회전 정렬                                          */
/* -------------------------------------------------------------------------- */

export type RouletteSlice = {
  memberId: string;
  name: string;
  /** 0° = 12시(위) · 시계 방향 각도 */
  startAngle: number;
  endAngle: number;
  centerAngle: number;
  startSlot: number;
  slots: number;
};

export type RouletteLayout = {
  totalSlots: number;
  /** 1칸당 각도 (totalSlots > 0 이면 360/totalSlots) */
  slotAngle: number;
  slices: RouletteSlice[];
};

/** 후보(칸 수 비례) → 룰렛판 조각 배치. 각 후보는 slots 개 칸이 붙어 있는 한 블록 */
export function buildRouletteLayout(
  candidates: Pick<RouletteCandidate, "memberId" | "name" | "slots">[],
): RouletteLayout {
  const valid = (candidates ?? []).filter((c) => c && c.slots > 0);
  const totalSlots = valid.reduce((sum, c) => sum + c.slots, 0);
  const slotAngle = totalSlots > 0 ? 360 / totalSlots : 0;
  let cursor = 0;
  const slices: RouletteSlice[] = valid.map((c) => {
    const startSlot = cursor;
    const startAngle = startSlot * slotAngle;
    const endAngle = (startSlot + c.slots) * slotAngle;
    cursor += c.slots;
    return {
      memberId: c.memberId,
      name: c.name,
      startAngle,
      endAngle,
      centerAngle: (startAngle + endAngle) / 2,
      startSlot,
      slots: c.slots,
    };
  });
  return { totalSlots, slotAngle, slices };
}

export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** 포인터는 항상 12시(0°) 고정 — 룰렛을 시계 방향으로 rotationDeg 만큼 돌렸을 때 포인터가 가리키는 판 안쪽 각도 */
export function pointerLocalAngle(rotationDeg: number): number {
  return normalizeDegrees(-rotationDeg);
}

/**
 * 당첨자 조각 정중앙에 포인터가 정확히 멈추는 최종 회전각 계산
 *  · currentRotationDeg 에서 fullSpins 바퀴 이상 더 돌아 즉시 정지하지 않고 감속할 거리를 만든다
 *  · 당첨자가 후보에 없으면 null
 */
export function rotationToLandOn(
  candidates: Pick<RouletteCandidate, "memberId" | "name" | "slots">[],
  winnerMemberId: string,
  currentRotationDeg: number,
  fullSpins = 6,
): number | null {
  const layout = buildRouletteLayout(candidates);
  const slice = layout.slices.find((s) => s.memberId === winnerMemberId);
  if (!slice) return null;
  const targetMod = normalizeDegrees(360 - slice.centerAngle);
  const currentMod = normalizeDegrees(currentRotationDeg);
  const delta = normalizeDegrees(targetMod - currentMod);
  const spins = Math.max(1, Math.floor(fullSpins));
  return currentRotationDeg + spins * 360 + delta;
}

/* -------------------------------------------------------------------------- */
/*  추첨 이력 (crew_roulette_history:<crewId>)                                  */
/* -------------------------------------------------------------------------- */

export type RouletteHistoryEntry = {
  id: string;
  mode: RoulettePeriodMode;
  periodKey: string;
  periodLabel: string;
  kind: RouletteKind;
  /** 당첨 방식 — roulette: 룰렛 확률 추첨 · first: 1등 자동 지급(순위 기반) */
  awardMode: RouletteAwardMode;
  winnerMemberId: string;
  winnerName: string;
  winnerAvatarUrl: string | null;
  /** 당첨 당시 값 (마일리지 km · 출석 횟수) */
  value: number;
  /** 최종 칸수 (독식 방지 상한 적용 후 · 1등 자동 지급이면 0) */
  slots: number;
  totalSlots: number;
  /** 0~1 당첨 확률 (1등 자동 지급이면 1) */
  probability: number;
  participantsCount: number;
  /** 기존 이달의 상품 문구 자동 연동 — 없으면 null */
  prize: string | null;
  drawnAt: string;
  drawnByMemberId: string | null;
  drawnByName: string | null;
  kmPerSlot: number;
  maxSlotsPerMember: number;
  excludePreviousWinners: boolean;
};

function sanitizeHistoryEntry(raw: unknown): RouletteHistoryEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const mode = isRoulettePeriodMode(r.mode) ? r.mode : null;
  const kind = isRouletteKind(r.kind) ? r.kind : null;
  const awardMode: RouletteAwardMode = r.awardMode === "first" ? "first" : "roulette";
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const periodKey = typeof r.periodKey === "string" ? r.periodKey.trim() : "";
  const winnerMemberId = typeof r.winnerMemberId === "string" ? r.winnerMemberId.trim() : "";
  const winnerName = typeof r.winnerName === "string" ? r.winnerName.trim() : "";
  const drawnAt =
    typeof r.drawnAt === "string" && !Number.isNaN(new Date(r.drawnAt).getTime()) ? r.drawnAt : "";
  if (!mode || !kind || !id || !periodKey || !winnerMemberId || !winnerName || !drawnAt) return null;

  const slotsRaw = Number(r.slots);
  const slots =
    awardMode === "first"
      ? 0
      : Number.isFinite(slotsRaw) && slotsRaw >= 1
        ? Math.floor(slotsRaw)
        : 1;
  const totalRaw = Number(r.totalSlots);
  const totalSlots =
    awardMode === "first" ? 0 : Number.isFinite(totalRaw) && totalRaw >= slots ? Math.floor(totalRaw) : slots;
  const probRaw = Number(r.probability);
  const probability =
    awardMode === "first"
      ? 1
      : Number.isFinite(probRaw) && probRaw >= 0 && probRaw <= 1
        ? probRaw
        : totalSlots > 0
          ? slots / totalSlots
          : 0;
  const valueRaw = Number(r.value);
  const value = Number.isFinite(valueRaw) && valueRaw >= 0 ? valueRaw : 0;
  const participantsRaw = Number(r.participantsCount);
  const participantsCount =
    Number.isFinite(participantsRaw) && participantsRaw >= 1 ? Math.floor(participantsRaw) : 1;
  const kmRaw = Number(r.kmPerSlot);
  const kmPerSlot =
    Number.isInteger(kmRaw) && kmRaw >= ROULETTE_KM_PER_SLOT_MIN && kmRaw <= ROULETTE_KM_PER_SLOT_MAX
      ? kmRaw
      : DEFAULT_ROULETTE_CONFIG.kmPerSlot;
  const maxSlotsRaw = Number(r.maxSlotsPerMember);
  const maxSlotsPerMember =
    Number.isInteger(maxSlotsRaw) && maxSlotsRaw >= 0 && maxSlotsRaw <= ROULETTE_MAX_SLOTS_CAP
      ? maxSlotsRaw
      : 0;

  return {
    id,
    mode,
    periodKey,
    periodLabel:
      typeof r.periodLabel === "string" && r.periodLabel.trim()
        ? r.periodLabel.trim()
        : periodLabelFromKey(mode, periodKey),
    kind,
    awardMode,
    winnerMemberId,
    winnerName,
    winnerAvatarUrl: typeof r.winnerAvatarUrl === "string" && r.winnerAvatarUrl.trim() ? r.winnerAvatarUrl : null,
    value,
    slots,
    totalSlots,
    probability,
    participantsCount,
    prize: typeof r.prize === "string" && r.prize.trim() ? r.prize.trim() : null,
    drawnAt,
    drawnByMemberId: typeof r.drawnByMemberId === "string" && r.drawnByMemberId.trim() ? r.drawnByMemberId.trim() : null,
    drawnByName: typeof r.drawnByName === "string" && r.drawnByName.trim() ? r.drawnByName.trim() : null,
    kmPerSlot,
    maxSlotsPerMember,
    excludePreviousWinners: r.excludePreviousWinners === true,
  };
}

/** DB(crew_site_settings.value)에 저장된 추첨 이력 → 정규화된 목록 (최신순 · 깨진 항목은 버림) */
export function parseRouletteHistory(value: unknown): RouletteHistoryEntry[] {
  let source: unknown = value;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = null;
    }
  }
  let list: unknown[] = [];
  if (Array.isArray(source)) list = source;
  else if (source && typeof source === "object") {
    const entries = (source as Record<string, unknown>).entries;
    if (Array.isArray(entries)) list = entries;
  }
  const out: RouletteHistoryEntry[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const entry = sanitizeHistoryEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  out.sort((a, b) => (a.drawnAt < b.drawnAt ? 1 : a.drawnAt > b.drawnAt ? -1 : 0));
  return out.slice(0, ROULETTE_HISTORY_MAX_ENTRIES);
}

/** 새 추첨 결과를 맨 앞에 추가하고 최대 보관 수로 자른다 (원본 불변 · 같은 id 중복 제거) */
export function appendRouletteHistory(
  entries: RouletteHistoryEntry[],
  entry: RouletteHistoryEntry,
): RouletteHistoryEntry[] {
  return [entry, ...(entries ?? []).filter((e) => e && e.id !== entry.id)].slice(
    0,
    ROULETTE_HISTORY_MAX_ENTRIES,
  );
}

/**
 * 이력에서 entryId 1건만 정확히 제거 (원본 불변 · 다른 항목과 순서는 그대로)
 *  · 해당 id 가 없으면 removed = null, entries 는 원본과 같은 목록을 돌려준다
 *  · 배열이 비어도 빈 배열을 그대로 돌려준다 (호출부가 { entries: [] } 로 저장)
 */
export function removeRouletteHistoryEntry(
  entries: RouletteHistoryEntry[],
  entryId: string,
): { entries: RouletteHistoryEntry[]; removed: RouletteHistoryEntry | null } {
  const list = entries ?? [];
  const id = typeof entryId === "string" ? entryId.trim() : "";
  if (!id) return { entries: [...list], removed: null };
  const removed = list.find((e) => e && e.id === id) ?? null;
  if (!removed) return { entries: [...list], removed: null };
  return { entries: list.filter((e) => e && e.id !== id), removed };
}

/** 같은 기간·같은 종목의 당첨 이력 (최신순 · 룰렛·1등 지급 모두) */
export function winnersInPeriod(
  entries: RouletteHistoryEntry[],
  mode: RoulettePeriodMode,
  periodKey: string,
  kind: RouletteKind,
): RouletteHistoryEntry[] {
  return (entries ?? []).filter((e) => e.mode === mode && e.periodKey === periodKey && e.kind === kind);
}

/** 같은 기간·같은 종목에서 룰렛으로 이미 당첨된 크루원 id 집합 (중복 당첨 제외용) */
export function previousWinnerMemberIds(
  entries: RouletteHistoryEntry[],
  mode: RoulettePeriodMode,
  periodKey: string,
  kind: RouletteKind,
): Set<string> {
  return new Set(
    winnersInPeriod(entries, mode, periodKey, kind)
      .filter((e) => e.awardMode !== "first")
      .map((e) => e.winnerMemberId),
  );
}

/**
 * 독식 방지 설정이 실제로 제외할 지난 당첨자 id 목록
 *  · 독식 방지 OFF 이거나 중복 당첨 제외 OFF → 빈 목록 (아무도 제외하지 않는다)
 */
export function effectiveExcludedMemberIds(
  config: RouletteConfig,
  entries: RouletteHistoryEntry[],
  mode: RoulettePeriodMode,
  periodKey: string,
  kind: RouletteKind,
): string[] {
  if (!config.antiMonopoly || !config.excludePreviousWinners) return [];
  return [...previousWinnerMemberIds(entries, mode, periodKey, kind)];
}

export type BuildRouletteHistoryEntryInput = {
  id: string;
  mode: RoulettePeriodMode;
  period: { key: string; label: string };
  kind: RouletteKind;
  awardMode?: RouletteAwardMode;
  winner: Pick<RouletteCandidate, "memberId" | "name" | "avatarUrl" | "value" | "slots">;
  totalSlots: number;
  participantsCount: number;
  prize: string | null;
  drawnAt: string;
  drawnByMemberId?: string | null;
  drawnByName?: string | null;
  config: RouletteConfig;
};

/** 추첨 결과 → 영구 저장용 이력 1건 (당첨자 · 추첨 일시 · 기간 · 종목 · 당시 칸수/확률 · 상품 문구) */
export function buildRouletteHistoryEntry(input: BuildRouletteHistoryEntryInput): RouletteHistoryEntry {
  const awardMode: RouletteAwardMode = input.awardMode === "first" ? "first" : "roulette";
  const totalSlots =
    awardMode === "first"
      ? 0
      : Number.isFinite(input.totalSlots) && input.totalSlots >= input.winner.slots
        ? input.totalSlots
        : input.winner.slots;
  const slots = awardMode === "first" ? 0 : input.winner.slots;
  return {
    id: input.id,
    mode: input.mode,
    periodKey: input.period.key,
    periodLabel: input.period.label,
    kind: input.kind,
    awardMode,
    winnerMemberId: input.winner.memberId,
    winnerName: input.winner.name,
    winnerAvatarUrl: input.winner.avatarUrl ?? null,
    value: input.winner.value,
    slots,
    totalSlots,
    probability: awardMode === "first" ? 1 : totalSlots > 0 ? slots / totalSlots : 0,
    participantsCount: Math.max(1, input.participantsCount),
    prize: input.prize && input.prize.trim() ? input.prize.trim() : null,
    drawnAt: input.drawnAt,
    drawnByMemberId: input.drawnByMemberId ?? null,
    drawnByName: input.drawnByName ?? null,
    kmPerSlot: input.config.kmPerSlot,
    maxSlotsPerMember: input.config.maxSlotsPerMember,
    excludePreviousWinners: input.config.excludePreviousWinners,
  };
}

/* -------------------------------------------------------------------------- */
/*  권한                                                                       */
/* -------------------------------------------------------------------------- */

export type RouletteRole = "manage" | "view" | "none";

/**
 * 룰렛 권한 판정
 *  · manage: 추첨 실행·1등 확정·설정 변경 가능 — 해당 크루 크루장·운영진, 플랫폼 총관리자
 *  · view: 룰렛판·확률·이전 당첨 내역만 조회 — 승인된 일반 크루원
 *  · none: 접근 불가 — 승인 대기·거절 (소속 아님은 호출부에서 null 처리)
 */
export function resolveRouletteRole(
  input: { crewRole?: string | null; platformRole?: string | null; joinStatus?: string | null } | null | undefined,
): RouletteRole {
  if (!input) return "none";
  if (input.platformRole === "admin") return "manage";
  if ((input.joinStatus ?? "approved") !== "approved") return "none";
  if (input.crewRole === "owner" || input.crewRole === "manager") return "manage";
  return "view";
}

/* -------------------------------------------------------------------------- */
/*  화면 데이터 타입 (서버 → 클라이언트)                                         */
/* -------------------------------------------------------------------------- */

export type RouletteBoardData = {
  crewId: string;
  kind: RouletteKind;
  mode: RoulettePeriodMode;
  period: { key: string; label: string; start: string; end: string; isCurrent: boolean };
  config: RouletteConfig;
  /** 이 종목에 적용되는 당첨 방식 — roulette: 룰렛 확률 추첨 · first: 1등 자동 지급(순위 기반) */
  awardMode: RouletteAwardMode;
  /** roulette 모드: 룰렛 후보(칸수·확률) · first 모드에서는 빈 배열 */
  candidates: RouletteCandidate[];
  totalSlots: number;
  /** 중복 당첨 제외로 후보에서 빠진 지난 당첨자 */
  excluded: RouletteExcludedWinner[];
  /** first 모드 순위표 (값 1 이상인 크루원 · 공동 순위) — roulette 모드에서도 참고용으로 내려준다 */
  ranking: RouletteRankCandidate[];
  /** 이번 종목의 이달의 상품 문구 (크루방 랭킹 상품 자동 연동) */
  prize: string | null;
  prizes: { mileage: string | null; attendance: string | null };
  /** 크루 전체 추첨 이력 (최신순, 최대 100건) */
  history: RouletteHistoryEntry[];
  /** 현재 기간·종목 당첨 이력 */
  winners: RouletteHistoryEntry[];
  /** 같은 주기의 기간 선택 드롭다운 옵션 (최신순 · 과거 이력 기간 포함) */
  periodOptions: RoulettePeriodOption[];
  memberCount: number;
  todayKey: string;
};
