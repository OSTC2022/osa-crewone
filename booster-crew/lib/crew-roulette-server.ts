import { randomInt, randomUUID } from "node:crypto";

import { resolveManagedCrew, type SessionContext } from "@/lib/auth";
import { parseCardCustomization } from "@/lib/card-custom";
import { aggregateCrewAttendance, type AttendanceRecordLite } from "@/lib/crew-ranking";
import {
  aggregateRouletteMileage,
  appendRouletteHistory,
  buildRouletteCandidates,
  buildRouletteHistoryEntry,
  buildRoulettePeriodOptions,
  buildRouletteRanking,
  DEFAULT_ROULETTE_CONFIG,
  effectiveExcludedMemberIds,
  firstPlaceGroup,
  isAllowedRoulettePeriodKey,
  isRouletteEnabledFor,
  isRouletteKind,
  isRoulettePeriodMode,
  parseRouletteConfig,
  parseRouletteHistory,
  pickRouletteWinner,
  removeRouletteHistoryEntry,
  resolveRoulettePeriod,
  resolveRouletteRole,
  rouletteConfigKey,
  rouletteHistoryKey,
  winnersInPeriod,
  type RouletteBoardData,
  type RouletteCandidate,
  type RouletteConfig,
  type RouletteHistoryEntry,
  type RouletteKind,
  type RouletteMemberLite,
  type RouletteMileageLogLite,
  type RoulettePeriodMode,
} from "@/lib/crew-roulette";
import { getMembersByCrew } from "@/lib/data";
import { todayKstDateKey } from "@/lib/kst";
import { loadCrewRankingPrizes } from "@/lib/ranking-prizes-server";
import { getDb, isDbConfigured } from "@/lib/supabase";

/**
 * 크루 룰렛 추첨 — 서버 저장소 (서버 전용)
 *
 *  · 저장 위치: 이미 운영 중인 플랫폼 설정 테이블 crew_site_settings (새 테이블·SQL 없음)
 *      key = `crew_roulette_config:<crewId>` · value = RouletteConfig
 *      key = `crew_roulette_history:<crewId>` · value = { entries: RouletteHistoryEntry[] }
 *    → 크루마다 키가 달라 독립 저장. crew_site_settings 는 서버(service role)만 읽고 쓴다.
 *  · 읽기 실패(환경변수 없음 · 네트워크 오류) 시 throw 하지 않고 기본 설정/빈 이력으로 내려간다.
 *  · 추첨은 클라이언트가 보낸 후보를 믿지 않고 서버가 그 기간의 실제 기록으로 다시 계산한 뒤
 *    crypto.randomInt 로 먼저 당첨자를 확정 → 당첨 이력을 저장 → 당첨자를 돌려준다.
 */

const STORAGE_UNAVAILABLE_MESSAGE = "룰렛 저장소에 지금 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.";

/* -------------------------------------------------------------------------- */
/*  접근 권한 (API · 페이지 공용)                                              */
/* -------------------------------------------------------------------------- */

export type RouletteAccess =
  | { ok: true; crew: { id: string; name: string }; member: { id: string; name: string }; role: "manage" | "view" }
  | { ok: false; status: number; error: string };

/**
 * 로그인 세션 + crewId → 이 크루 룰렛 접근 권한
 *  · 소속 아님(타 크루 포함) → 403 · 승인 대기·거절 → 403 (resolveRouletteRole 이 none)
 *  · 플랫폼 총관리자·해당 크루 크루장·운영진 → manage · 승인된 크루원 → view
 */
export async function resolveRouletteAccess(session: SessionContext, requestedCrewId: unknown): Promise<RouletteAccess> {
  const crewId = typeof requestedCrewId === "string" ? requestedCrewId.trim() : "";
  if (!crewId) return { ok: false, status: 400, error: "크루 정보를 찾을 수 없습니다." };
  const managed = await resolveManagedCrew(session, crewId);
  if (!managed) {
    return { ok: false, status: 403, error: "이 크루의 크루원만 룰렛 추첨판을 이용할 수 있습니다." };
  }
  const role = resolveRouletteRole({
    crewRole: managed.member.crew_role,
    platformRole: managed.member.platform_role,
    joinStatus: managed.viaPlatformAdmin ? "approved" : (managed.membership?.joinStatus ?? "approved"),
  });
  if (role === "none") {
    return { ok: false, status: 403, error: "승인된 크루원만 룰렛 추첨판을 이용할 수 있습니다." };
  }
  return {
    ok: true,
    crew: managed.crew,
    member: { id: managed.member.id, name: managed.member.name },
    role,
  };
}

function defaultConfig(): RouletteConfig {
  return {
    ...DEFAULT_ROULETTE_CONFIG,
    rouletteEnabled: { ...DEFAULT_ROULETTE_CONFIG.rouletteEnabled },
  };
}

/* -------------------------------------------------------------------------- */
/*  설정 · 이력 저장소                                                         */
/* -------------------------------------------------------------------------- */

/** crew_site_settings 에서 이 크루의 룰렛 설정을 읽는다 — 실패해도 절대 throw 하지 않는다 */
export async function loadCrewRouletteConfig(crewId: string): Promise<RouletteConfig> {
  const id = String(crewId ?? "").trim();
  if (!id || !isDbConfigured()) return defaultConfig();
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_site_settings")
      .select("value")
      .eq("key", rouletteConfigKey(id))
      .maybeSingle();
    if (error) {
      console.error("[crew-roulette] config load failed", error.code, error.message);
      return defaultConfig();
    }
    return parseRouletteConfig((data as { value?: unknown } | null)?.value);
  } catch (error) {
    console.error("[crew-roulette] config load failed", error instanceof Error ? error.message : error);
    return defaultConfig();
  }
}

export type SaveRouletteConfigResult =
  | { ok: true; config: RouletteConfig }
  | { ok: false; error: string; status: number };

/** 이 크루의 룰렛 설정 저장 — 이 크루 키(crew_roulette_config:<crewId>)에만 쓴다 */
export async function saveCrewRouletteConfig(
  crewId: string,
  config: RouletteConfig,
): Promise<SaveRouletteConfigResult> {
  const id = String(crewId ?? "").trim();
  if (!id || !isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  try {
    const db = getDb();
    const { error } = await db.from("crew_site_settings").upsert(
      {
        key: rouletteConfigKey(id),
        value: config,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) {
      console.error("[crew-roulette] config save failed", error.code, error.message);
      return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    }
    return { ok: true, config };
  } catch (error) {
    console.error("[crew-roulette] config save failed", error instanceof Error ? error.message : error);
    return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
  }
}

/** crew_site_settings 에서 이 크루의 추첨 이력을 읽는다 — 실패해도 빈 배열 */
export async function loadCrewRouletteHistory(crewId: string): Promise<RouletteHistoryEntry[]> {
  const id = String(crewId ?? "").trim();
  if (!id || !isDbConfigured()) return [];
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_site_settings")
      .select("value")
      .eq("key", rouletteHistoryKey(id))
      .maybeSingle();
    if (error) {
      console.error("[crew-roulette] history load failed", error.code, error.message);
      return [];
    }
    return parseRouletteHistory((data as { value?: unknown } | null)?.value);
  } catch (error) {
    console.error("[crew-roulette] history load failed", error instanceof Error ? error.message : error);
    return [];
  }
}

async function saveCrewRouletteHistory(crewId: string, entries: RouletteHistoryEntry[]): Promise<boolean> {
  const id = String(crewId ?? "").trim();
  if (!id || !isDbConfigured()) return false;
  try {
    const db = getDb();
    const { error } = await db.from("crew_site_settings").upsert(
      {
        key: rouletteHistoryKey(id),
        value: { entries },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) {
      console.error("[crew-roulette] history save failed", error.code, error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[crew-roulette] history save failed", error instanceof Error ? error.message : error);
    return false;
  }
}

type HistoryRow = { value: unknown; updatedAt: string | null };

/** crew_roulette_history:<crewId> 행을 value 와 updated_at 까지 읽는다 (삭제 CAS 용) */
async function loadCrewRouletteHistoryRow(
  crewId: string,
): Promise<{ ok: true; row: HistoryRow | null } | { ok: false }> {
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_site_settings")
      .select("value, updated_at")
      .eq("key", rouletteHistoryKey(crewId))
      .maybeSingle();
    if (error) {
      console.error("[crew-roulette] history row load failed", error.code, error.message);
      return { ok: false };
    }
    if (!data) return { ok: true, row: null };
    const r = data as { value?: unknown; updated_at?: unknown };
    return {
      ok: true,
      row: { value: r.value, updatedAt: typeof r.updated_at === "string" ? r.updated_at : null },
    };
  } catch (error) {
    console.error("[crew-roulette] history row load failed", error instanceof Error ? error.message : error);
    return { ok: false };
  }
}

/**
 * 이력 배열을 "읽었을 때의 updated_at" 과 같을 때만 덮어쓴다 — 낙관적 동시성(CAS)으로 "그 1건 삭제"를 원자적으로
 *  · saved: 이 요청이 이력을 바꿨다 · conflict: 그 사이 다른 요청이 이력을 바꿈 → 최신 행을 다시 읽어 재시도
 */
async function saveCrewRouletteHistoryIfUnchanged(
  crewId: string,
  entries: RouletteHistoryEntry[],
  prevUpdatedAt: string | null,
): Promise<"saved" | "conflict" | "error"> {
  try {
    const db = getDb();
    const base = db
      .from("crew_site_settings")
      .update({ value: { entries }, updated_at: new Date().toISOString() })
      .eq("key", rouletteHistoryKey(crewId));
    const { data, error } = await (prevUpdatedAt === null
      ? base.is("updated_at", null)
      : base.eq("updated_at", prevUpdatedAt)
    ).select("key");
    if (error) {
      console.error("[crew-roulette] history delete save failed", error.code, error.message);
      return "error";
    }
    return Array.isArray(data) && data.length > 0 ? "saved" : "conflict";
  } catch (error) {
    console.error("[crew-roulette] history delete save failed", error instanceof Error ? error.message : error);
    return "error";
  }
}

/* -------------------------------------------------------------------------- */
/*  룰렛판 계산                                                                */
/* -------------------------------------------------------------------------- */

type BoardInputs = {
  crewId: string;
  kind: RouletteKind;
  mode: RoulettePeriodMode;
  periodKey?: string;
  todayKey: string;
  config: RouletteConfig;
  history: RouletteHistoryEntry[];
  prizes: { mileage: string | null; attendance: string | null };
};

type PeriodValues = Map<string, number>;

/** 선택한 기간·종목의 실제 기록으로 크루원별 값(km / 출석 횟수)을 집계한다 */
async function loadPeriodValues(params: {
  crewId: string;
  kind: RouletteKind;
  memberIds: string[];
  start: string;
  end: string;
}): Promise<PeriodValues> {
  const db = getDb();
  const { crewId, kind, memberIds, start, end } = params;
  if (kind === "mileage") {
    if (memberIds.length === 0) return new Map();
    const { data, error } = await db
      .from("crew_mileage_logs")
      .select("member_id, distance_km, activity_date")
      .in("member_id", memberIds)
      // 무소속 시절 개인 기록(crew_id NULL)은 크루 룰렛 추첨 집계에 넣지 않는다
      .not("crew_id", "is", null)
      .gte("activity_date", start)
      .lte("activity_date", end);
    if (error) console.error("[crew-roulette] mileage logs", error.code, error.message);
    return aggregateRouletteMileage((data as RouletteMileageLogLite[] | null) ?? [], memberIds, start, end);
  }
  // 출석 — 이 크루(crew_id) · attended · 기간 내 기록만 (아래 aggregateCrewAttendance 에서 크루원·기간·상태를 한 번 더 확인)
  const { data, error } = await db
    .from("crew_attendance_records")
    .select("crew_id, member_id, status, attended_date")
    .eq("crew_id", crewId)
    .eq("status", "attended")
    .gte("attended_date", start)
    .lte("attended_date", end);
  if (error) console.error("[crew-roulette] attendance", error.code, error.message);
  return aggregateCrewAttendance((data as AttendanceRecordLite[] | null) ?? [], {
    crewId,
    memberIds,
    start,
    end,
  });
}

async function computeBoard(inputs: BoardInputs): Promise<RouletteBoardData> {
  const period = resolveRoulettePeriod(inputs.mode, inputs.periodKey, inputs.todayKey);
  const membersList = await getMembersByCrew(inputs.crewId);
  const memberIds = membersList.map((m) => m.id);
  const values = await loadPeriodValues({
    crewId: inputs.crewId,
    kind: inputs.kind,
    memberIds,
    start: period.start,
    end: period.end,
  });

  const members: RouletteMemberLite[] = membersList.map((m) => ({
    id: m.id,
    name: m.name,
    avatarUrl: m.avatar_url ?? null,
    avatarFrame: parseCardCustomization(m.card_customization).avatarFrame ?? null,
  }));

  const awardMode = isRouletteEnabledFor(inputs.config, inputs.kind) ? "roulette" : "first";
  const ranking = buildRouletteRanking({ kind: inputs.kind, members, values });

  let candidates: RouletteCandidate[] = [];
  let excluded: { memberId: string; name: string }[] = [];
  let totalSlots = 0;
  if (awardMode === "roulette") {
    const excludeMemberIds = effectiveExcludedMemberIds(
      inputs.config,
      inputs.history,
      period.mode,
      period.key,
      inputs.kind,
    );
    const built = buildRouletteCandidates({
      kind: inputs.kind,
      members,
      values,
      config: inputs.config,
      excludeMemberIds,
    });
    candidates = built.candidates;
    excluded = built.excluded;
    totalSlots = built.totalSlots;
  }

  const winners = winnersInPeriod(inputs.history, period.mode, period.key, inputs.kind);
  const historyExtraKeys = inputs.history.filter((h) => h.mode === period.mode).map((h) => h.periodKey);
  const periodOptions = buildRoulettePeriodOptions(period.mode, inputs.todayKey, historyExtraKeys);
  const prizes = { mileage: inputs.prizes.mileage, attendance: inputs.prizes.attendance };

  return {
    crewId: inputs.crewId,
    kind: inputs.kind,
    mode: period.mode,
    period: {
      key: period.key,
      label: period.label,
      start: period.start,
      end: period.end,
      isCurrent: period.isCurrent,
    },
    config: inputs.config,
    awardMode,
    candidates,
    totalSlots,
    excluded,
    ranking,
    prize: prizes[inputs.kind],
    prizes,
    history: inputs.history.slice(0, 100),
    winners,
    periodOptions,
    memberCount: membersList.length,
    todayKey: inputs.todayKey,
  };
}

export type LoadCrewRouletteBoardParams = {
  crewId: string;
  mode?: unknown;
  period?: unknown;
  kind?: unknown;
  todayKey?: string;
};

/** 크루 룰렛판 데이터 한 벌 — 설정·이력·이달의 상품 + 선택 기간의 실제 기록 집계 */
export async function loadCrewRouletteBoard(params: LoadCrewRouletteBoardParams): Promise<RouletteBoardData> {
  const crewId = String(params.crewId ?? "").trim();
  const todayKey = params.todayKey ?? todayKstDateKey();
  const mode: RoulettePeriodMode = isRoulettePeriodMode(params.mode) ? params.mode : "month";
  const kind: RouletteKind = isRouletteKind(params.kind) ? params.kind : "mileage";
  const periodKey = typeof params.period === "string" ? params.period.trim() : undefined;
  const [config, history, prizes] = await Promise.all([
    loadCrewRouletteConfig(crewId),
    loadCrewRouletteHistory(crewId),
    loadCrewRankingPrizes(crewId),
  ]);
  return computeBoard({ crewId, kind, mode, periodKey, todayKey, config, history, prizes });
}

/* -------------------------------------------------------------------------- */
/*  룰렛 추첨 실행                                                             */
/* -------------------------------------------------------------------------- */

export type DrawCrewRouletteParams = {
  crewId: string;
  mode: unknown;
  period: unknown;
  kind: unknown;
  drawnBy: { memberId: string; name: string };
  todayKey?: string;
  /** 테스트에서 결정적 난수를 주입할 수 있게 (기본 crypto.randomInt) */
  randomIntFn?: (maxExclusive: number) => number;
};

export type DrawCrewRouletteResult =
  | { ok: true; entry: RouletteHistoryEntry; board: RouletteBoardData }
  | { ok: false; error: string; status: number };

/**
 * 룰렛 추첨 — 서버가 후보를 다시 계산해 crypto.randomInt 로 당첨자를 확정하고 이력을 영구 저장
 *  · 룰렛 추첨 사용 ON 종목만 (OFF = 1등 자동 지급 모드면 거절 — confirmCrewRouletteFirstPlace 사용)
 *  · 과거 기간(지난 달·지난 분기)도 언제든 추첨 가능 · 미래 기간·형식 오류는 400
 */
export async function drawCrewRoulette(params: DrawCrewRouletteParams): Promise<DrawCrewRouletteResult> {
  const crewId = String(params.crewId ?? "").trim();
  if (!crewId) return { ok: false, error: "크루 정보를 찾을 수 없습니다.", status: 400 };
  if (!isRouletteKind(params.kind)) return { ok: false, error: "추첨 종목을 확인해 주세요.", status: 400 };
  if (!isRoulettePeriodMode(params.mode)) return { ok: false, error: "추첨 주기를 확인해 주세요.", status: 400 };
  const todayKey = params.todayKey ?? todayKstDateKey();
  const periodKey = typeof params.period === "string" ? params.period.trim() : "";
  if (!isAllowedRoulettePeriodKey(params.mode, periodKey, todayKey)) {
    return { ok: false, error: "아직 지나지 않은 기간으로는 추첨할 수 없어요. 기간을 확인해 주세요.", status: 400 };
  }
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };

  const [config, history, prizes] = await Promise.all([
    loadCrewRouletteConfig(crewId),
    loadCrewRouletteHistory(crewId),
    loadCrewRankingPrizes(crewId),
  ]);
  if (!isRouletteEnabledFor(config, params.kind)) {
    return {
      ok: false,
      error: "이 종목은 1등 자동 지급 모드예요. 룰렛으로 뽑으려면 설정에서 '룰렛 추첨 사용'을 켜 주세요.",
      status: 400,
    };
  }

  const inputs: BoardInputs = { crewId, kind: params.kind, mode: params.mode, periodKey, todayKey, config, history, prizes };
  const board = await computeBoard(inputs);
  if (board.candidates.length === 0) {
    let error: string;
    if (board.excluded.length > 0) {
      error =
        "이미 당첨된 크루원을 제외하면 남은 후보가 없어요. 설정에서 '중복 당첨 제외'를 끄거나 다른 기간을 골라 주세요.";
    } else if (params.kind === "mileage") {
      error = `이 기간에는 ${config.kmPerSlot}km 이상 달린 크루원이 없어 아직 룰렛 후보가 없어요.`;
    } else {
      error = "이 기간에는 출석 인정 기록이 없어 아직 룰렛 후보가 없어요.";
    }
    return { ok: false, error, status: 400 };
  }

  const random = params.randomIntFn ?? ((maxExclusive: number) => randomInt(maxExclusive));
  const winner = pickRouletteWinner(board.candidates, random);
  if (!winner) return { ok: false, error: "룰렛 후보를 뽑지 못했어요. 잠시 뒤 다시 시도해 주세요.", status: 400 };

  const entry = buildRouletteHistoryEntry({
    id: randomUUID(),
    mode: board.mode,
    period: { key: board.period.key, label: board.period.label },
    kind: board.kind,
    awardMode: "roulette",
    winner,
    totalSlots: board.totalSlots,
    participantsCount: board.candidates.length,
    prize: board.prize,
    drawnAt: new Date().toISOString(),
    drawnByMemberId: params.drawnBy.memberId,
    drawnByName: params.drawnBy.name,
    config,
  });

  const nextHistory = appendRouletteHistory(history, entry);
  const saved = await saveCrewRouletteHistory(crewId, nextHistory);
  if (!saved) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };

  const nextBoard = await computeBoard({ ...inputs, history: nextHistory });
  return { ok: true, entry, board: nextBoard };
}

/* -------------------------------------------------------------------------- */
/*  추첨 당첨 내역 1건 삭제                                                     */
/* -------------------------------------------------------------------------- */

export type DeleteCrewRouletteHistoryParams = {
  crewId: string;
  entryId: unknown;
  /** 삭제 후 돌려줄 보드의 조회 조건 — 화면이 보고 있던 기간·종목 (없으면 월간·마일리지·현재 기간) */
  mode?: unknown;
  period?: unknown;
  kind?: unknown;
  todayKey?: string;
};

export type DeleteCrewRouletteHistoryResult =
  | { ok: true; removed: RouletteHistoryEntry; board: RouletteBoardData }
  | { ok: false; error: string; status: number };

const HISTORY_DELETE_MAX_ATTEMPTS = 5;

/**
 * 「추첨 당첨 내역」 1건 삭제 — 크루장·운영진·플랫폼 총관리자 전용 (권한은 API 라우트에서 resolveRouletteAccess 로 확인)
 *  · crew_site_settings(key = crew_roulette_history:<crewId>) 에서 entryId 1건만 정확히 제거 (다른 항목은 절대 건드리지 않는다)
 *  · 낙관적 동시성: 읽은 updated_at 과 같을 때만 update → 동시 변경과 겹치면 최신 행을 다시 읽어 재시도(최대 5회)
 *  · 삭제 후 그 기간·종목의 실제 기록으로 후보·칸수·확률을 다시 계산한 최신 보드를 돌려준다
 *      → 중복 당첨 제외로 후보에서 빠졌던 당첨자가 삭제 즉시 후보로 복귀
 *  · 없는 entryId → 404 · 저장소 장애 → 503 · 연속 충돌 → 409
 */
export async function deleteCrewRouletteHistory(
  params: DeleteCrewRouletteHistoryParams,
): Promise<DeleteCrewRouletteHistoryResult> {
  const crewId = String(params.crewId ?? "").trim();
  if (!crewId) return { ok: false, error: "크루 정보를 찾을 수 없습니다.", status: 400 };
  const entryId = typeof params.entryId === "string" ? params.entryId.trim() : "";
  if (!entryId) return { ok: false, error: "삭제할 당첨 내역을 확인해 주세요.", status: 400 };
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };

  let removed: RouletteHistoryEntry | null = null;
  for (let attempt = 0; attempt < HISTORY_DELETE_MAX_ATTEMPTS; attempt += 1) {
    const loaded = await loadCrewRouletteHistoryRow(crewId);
    if (!loaded.ok) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    const history = parseRouletteHistory(loaded.row?.value);
    const stripped = removeRouletteHistoryEntry(history, entryId);
    if (!stripped.removed) {
      return { ok: false, error: "이미 삭제되었거나 찾을 수 없는 당첨 내역입니다.", status: 404 };
    }
    const saved = await saveCrewRouletteHistoryIfUnchanged(crewId, stripped.entries, loaded.row?.updatedAt ?? null);
    if (saved === "saved") {
      removed = stripped.removed;
      break;
    }
    if (saved === "error") return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };
    // conflict → 다른 요청이 이력을 바꿨다 → 최신 행을 다시 읽어 한 번 더 시도
  }
  if (!removed) {
    return { ok: false, error: "당첨 내역이 동시에 바뀌고 있어요. 잠시 후 다시 시도해 주세요.", status: 409 };
  }

  const todayKey = params.todayKey ?? todayKstDateKey();
  const mode: RoulettePeriodMode = isRoulettePeriodMode(params.mode) ? params.mode : "month";
  const kind: RouletteKind = isRouletteKind(params.kind) ? params.kind : "mileage";
  const periodKey = typeof params.period === "string" ? params.period.trim() : undefined;
  const [config, history, prizes] = await Promise.all([
    loadCrewRouletteConfig(crewId),
    loadCrewRouletteHistory(crewId),
    loadCrewRankingPrizes(crewId),
  ]);
  const board = await computeBoard({ crewId, kind, mode, periodKey, todayKey, config, history, prizes });
  return { ok: true, removed, board };
}

/* -------------------------------------------------------------------------- */
/*  1등 자동 지급 모드 — 1등 당첨 확정                                          */
/* -------------------------------------------------------------------------- */

export type ConfirmFirstPlaceParams = {
  crewId: string;
  mode: unknown;
  period: unknown;
  kind: unknown;
  /** 공동 1위일 때 운영진이 고른 1명 — 단독 1위면 생략 가능 */
  memberId?: unknown;
  drawnBy: { memberId: string; name: string };
  todayKey?: string;
};

/**
 * 1등 자동 지급 모드 — 기간 내 1위(가장 많이 뛴/출석한 크루원)를 당첨자로 확정해 이력에 저장
 *  · 룰렛 추첨 사용 OFF 종목만 (ON 이면 거절)
 *  · 단독 1위면 자동 확정 · 공동 1위면 memberId 로 확정할 1명을 지정해야 한다 (1위 후보가 아니면 400)
 */
export async function confirmCrewRouletteFirstPlace(
  params: ConfirmFirstPlaceParams,
): Promise<DrawCrewRouletteResult> {
  const crewId = String(params.crewId ?? "").trim();
  if (!crewId) return { ok: false, error: "크루 정보를 찾을 수 없습니다.", status: 400 };
  if (!isRouletteKind(params.kind)) return { ok: false, error: "추첨 종목을 확인해 주세요.", status: 400 };
  if (!isRoulettePeriodMode(params.mode)) return { ok: false, error: "추첨 주기를 확인해 주세요.", status: 400 };
  const todayKey = params.todayKey ?? todayKstDateKey();
  const periodKey = typeof params.period === "string" ? params.period.trim() : "";
  if (!isAllowedRoulettePeriodKey(params.mode, periodKey, todayKey)) {
    return { ok: false, error: "아직 지나지 않은 기간으로는 확정할 수 없어요. 기간을 확인해 주세요.", status: 400 };
  }
  if (!isDbConfigured()) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };

  const [config, history, prizes] = await Promise.all([
    loadCrewRouletteConfig(crewId),
    loadCrewRouletteHistory(crewId),
    loadCrewRankingPrizes(crewId),
  ]);
  if (isRouletteEnabledFor(config, params.kind)) {
    return {
      ok: false,
      error: "이 종목은 룰렛 추첨 모드예요. 1등 자동 지급은 설정에서 '룰렛 추첨 사용'을 끄면 이용할 수 있어요.",
      status: 400,
    };
  }

  const inputs: BoardInputs = { crewId, kind: params.kind, mode: params.mode, periodKey, todayKey, config, history, prizes };
  const board = await computeBoard(inputs);
  const topGroup = firstPlaceGroup(board.ranking);
  if (topGroup.length === 0) {
    return {
      ok: false,
      error:
        params.kind === "mileage"
          ? "이 기간에는 마일리지 기록이 있는 크루원이 없어 1등을 확정할 수 없어요."
          : "이 기간에는 출석 인정 기록이 있는 크루원이 없어 1등을 확정할 수 없어요.",
      status: 400,
    };
  }

  const requestedMemberId = typeof params.memberId === "string" ? params.memberId.trim() : "";
  let winner = topGroup[0];
  if (requestedMemberId) {
    const picked = topGroup.find((r) => r.memberId === requestedMemberId);
    if (!picked) {
      return { ok: false, error: "1위 후보 중에서만 확정할 수 있어요.", status: 400 };
    }
    winner = picked;
  } else if (topGroup.length > 1) {
    return { ok: false, error: "공동 1위입니다. 확정할 크루원 1명을 선택해 주세요.", status: 400 };
  }

  const entry = buildRouletteHistoryEntry({
    id: randomUUID(),
    mode: board.mode,
    period: { key: board.period.key, label: board.period.label },
    kind: board.kind,
    awardMode: "first",
    winner: { ...winner, slots: 0 },
    totalSlots: 0,
    participantsCount: board.ranking.length,
    prize: board.prize,
    drawnAt: new Date().toISOString(),
    drawnByMemberId: params.drawnBy.memberId,
    drawnByName: params.drawnBy.name,
    config,
  });

  const nextHistory = appendRouletteHistory(history, entry);
  const saved = await saveCrewRouletteHistory(crewId, nextHistory);
  if (!saved) return { ok: false, error: STORAGE_UNAVAILABLE_MESSAGE, status: 503 };

  const nextBoard = await computeBoard({ ...inputs, history: nextHistory });
  return { ok: true, entry, board: nextBoard };
}
