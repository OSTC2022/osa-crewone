/**
 * 🌏 해외 대회 자동 수집 오케스트레이터 — PH(Pinoy Fitness) · SG(RunSociety) → crew_shared_marathons 업서트
 * (Vercel Cron 매일 04:20 KST `/api/cron/sync-global-races` · 플랫폼 관리자 수동 호출)
 *
 *  · 기존 한국 크론(lib/marathon-sync.ts · /api/cron/sync-marathons)은 손대지 않는다 — 별도 라우트에서 돌린다.
 *  · 070 마이그레이션(crew_shared_marathons.country · source_platform) 이 적용되지 않았으면 **아무것도 쓰지 않고**
 *    `{ ok: true, skipped: "070-missing" }` 로 끝난다. country 없이 넣으면 필리핀 대회가 KR 로 보이므로 금지.
 *  · is_manual=true 행은 사람이 손댄 대회 — 찾아도 건너뛴다(덮어쓰지 않는다).
 *  · 기존 행의 is_hidden · is_featured · is_pinned · custom_labels 는 갱신 페이로드에 넣지 않아 보존한다(신규 삽입에만 기본값).
 *  · 중복 방지(findExisting): ⓐ source_key 일치 ⓑ 같은 국가 + 같은 registration_url(유일) ⓒ 같은 국가 + 같은 날짜 +
 *    제목 유사(유일) — LEG 1·2·3 처럼 같은 날 같은 계열이 2건 이상이면 매칭하지 않는다(새로 삽입).
 *  · 기존 행을 찾았는데 source_key 가 다르면 새 행을 만들지 않고 그 행의 source_key 를 우리 키로 바꿔 갱신한다(KR sync 와 동일).
 *  · 자동 수집은 status: "unknown" 으로만 쓴다 — 두 소스 모두 InStock 고정이라 '접수중'을 지어내지 않는다.
 *    단, 이미 있던 행이 사람이 확인한 "open" 이면 자동 수집의 "unknown" 으로 덮어쓰지 않는다(open 유지).
 *  · 지난 대회는 삭제하지 않는다(UI is_past 처리) — 신규 삽입 대상에서만 event_date >= today KST 로 거른다.
 *  · 실행 결과·커서는 crew_site_settings["global_race_sync_status"] (key/value jsonb) 에 저장한다(새 SQL 없음).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { enabledGlobalRaceAdapters } from "@/lib/global-race/adapters/registry";
import { globalRaceTitlesMatch } from "@/lib/global-race/normalize";
import type { GlobalRaceAdapterContext, GlobalRaceRecord } from "@/lib/global-race/types";
import { todayKstDateKey, weekdayOfDateKey } from "@/lib/kst";
import { normalizeSharedMarathonCountry } from "@/lib/shared-marathon-country";
import { getDb } from "@/lib/supabase";

/** crew_site_settings.key — 실행 요약·소스별 커서 보관 */
export const GLOBAL_RACE_SYNC_STATUS_KEY = "global_race_sync_status";
/** 해외 대회 수집 크론 User-Agent — 용도 명시(봇 이름에 회사명·개인 도구명 금지) */
export const GLOBAL_RACE_SYNC_USER_AGENT = "Mozilla/5.0 (compatible; CrewOneRaceSync/1.0; +https://crewone.co.kr)";
const UPSERT_CHUNK_SIZE = 250;
const DEFAULT_MAX_DETAIL_REQUESTS = 150;

export type GlobalRaceSourceRunStatus = {
  ok: boolean;
  cursor: string | null;
  candidates: number;
  listRequests: number;
  detailRequests: number;
  upcoming: number;
  skippedPast: number;
  skippedNonCountry: number;
  errors: number;
  error: string | null;
};

export type GlobalRaceSyncStatusValue = {
  ok: boolean;
  lastRunAt: string;
  finishedAt: string;
  trigger: string;
  forceFull: boolean;
  inserted: number;
  updated: number;
  skippedManual: number;
  skippedPast: number;
  sources: Record<string, GlobalRaceSourceRunStatus>;
  error?: string | null;
};

export type SyncGlobalRacesOptions = {
  /** true 면 커서를 무시하고 전수 재수집(관리자 ?full=1 수동 호출) */
  forceFull?: boolean;
  /** 특정 어댑터 id 만 실행(관리자 수동 호출) */
  adapters?: string[];
  /** "cron" | "manual" … 상태 기록용 */
  trigger?: string;
  now?: Date;
  /** 테스트 주입용 (없으면 getDb()) */
  db?: SupabaseClient;
  /** 테스트 주입용 fetch */
  fetchImpl?: typeof fetch;
  log?: (msg: string, meta?: Record<string, unknown>) => void;
};

export type SyncGlobalRacesResult = {
  ok: boolean;
  skipped?: string;
  inserted?: number;
  updated?: number;
  skippedManual?: number;
  skippedPast?: number;
  sources?: Record<string, GlobalRaceSourceRunStatus>;
  message?: string;
  error?: string;
};

type ExistingGlobalRaceRow = {
  id: string;
  source_key: string | null;
  catalog_key: string | null;
  title: string | null;
  event_date: string | null;
  registration_url: string | null;
  country: string | null;
  is_manual: boolean | null;
  status?: string | null;
};

type DbErrorLike = { code?: string; message?: string } | null | undefined;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "");
  }
  return String(error ?? "");
}

function formatDbError(prefix: string, error: DbErrorLike): string {
  const code = error?.code?.trim();
  const message = error?.message?.trim();
  if (code && message) return `${prefix} (${code}: ${message})`;
  if (message) return `${prefix} (${message})`;
  if (code) return `${prefix} (${code})`;
  return prefix;
}

/** 070 미적용(country 컬럼 없음) 판별 — 그 밖의 오류(네트워크 등)는 실패로 올린다 */
export function isMissingCountryColumnError(error: DbErrorLike): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204" || error.code === "PGRST205") return true;
  const message = (error.message ?? "").toLowerCase();
  return message.includes("country") && (message.includes("column") || message.includes("schema"));
}

/** 주간 전수 재확인 — KST 일요일(0) 실행은 커서를 무시하고 전수 재확인한다 */
export function isGlobalRaceWeeklyFullDay(todayKst: string): boolean {
  return weekdayOfDateKey(todayKst) === 0;
}

function normalizeSourceKey(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 이번 실행에서 모은 레코드 — 지난 대회 제외 · 국가 일치 · source_key 중복 제거(뒤에 온 값 우선) */
export function dedupeGlobalRaceRecords(
  records: readonly GlobalRaceRecord[],
  todayKst: string,
): GlobalRaceRecord[] {
  const bySourceKey = new Map<string, GlobalRaceRecord>();
  for (const record of records) {
    const key = normalizeSourceKey(record.source_key);
    if (!key) continue;
    if (!record.country) continue;
    if (!record.event_date || record.event_date < todayKst) continue;
    bySourceKey.set(key, { ...record, source_key: key });
  }
  return [...bySourceKey.values()];
}

/**
 * 기존 행 매칭 (확장 findExisting).
 *  1) source_key 정확 일치
 *  2) 같은 국가(country) 행 중 registration_url 완전 일치가 정확히 1개
 *  3) 같은 국가 + 같은 event_date + 제목 유사(globalRaceTitlesMatch) 가 정확히 1개
 *  · 2)·3) 이 2개 이상이면(LEG 1·2·3 등) 매칭하지 않는다 — 서로 덮어쓰지 않도록.
 */
export function findExistingGlobalRaceRow(
  record: Pick<GlobalRaceRecord, "source_key" | "country" | "title" | "event_date" | "registration_url">,
  rows: readonly ExistingGlobalRaceRow[],
  claimed: ReadonlySet<string>,
): ExistingGlobalRaceRow | null {
  const sourceKey = normalizeSourceKey(record.source_key);
  const bySource = rows.find((row) => !claimed.has(row.id) && normalizeSourceKey(row.source_key) === sourceKey);
  if (bySource) return bySource;

  const sameCountry = rows.filter(
    (row) => !claimed.has(row.id) && normalizeSharedMarathonCountry(row.country) === record.country,
  );

  const registrationUrl = record.registration_url?.trim() ?? "";
  if (registrationUrl) {
    const byUrl = sameCountry.filter((row) => (row.registration_url ?? "").trim() === registrationUrl);
    if (byUrl.length === 1) return byUrl[0];
  }

  const dateKey = record.event_date.slice(0, 10);
  const byTitle = sameCountry.filter(
    (row) =>
      (row.event_date ?? "").slice(0, 10) === dateKey && globalRaceTitlesMatch(row.title ?? "", record.title),
  );
  return byTitle.length === 1 ? byTitle[0] : null;
}

/** crew_shared_marathons 업서트 페이로드 (국가·플랫폼 컬럼 포함 — 070 적용 후에만 호출된다) */
export function globalRaceSyncPayload(record: GlobalRaceRecord, syncedAt: string) {
  return {
    source_key: record.source_key,
    title: record.title,
    event_date: record.event_date,
    location_label: record.location_label,
    registration_url: record.registration_url,
    notes: record.notes,
    region: record.region,
    registration_open: record.status === "open",
    registration_start_date: null,
    registration_end_date: record.registration_end_date,
    distances: record.distances,
    registration_period: record.registration_period,
    status: record.status,
    homepage_url: record.homepage_url,
    detail_url: record.detail_url,
    organizer: record.organizer,
    latitude: record.latitude,
    longitude: record.longitude,
    is_manual: false,
    synced_at: syncedAt,
    updated_at: syncedAt,
    country: record.country,
    source_platform: record.source_platform,
  };
}

function readPreviousSources(value: unknown): Record<string, GlobalRaceSourceRunStatus> {
  if (!value || typeof value !== "object") return {};
  const sources = (value as { sources?: unknown }).sources;
  if (!sources || typeof sources !== "object") return {};
  const out: Record<string, GlobalRaceSourceRunStatus> = {};
  for (const [id, raw] of Object.entries(sources as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<GlobalRaceSourceRunStatus>;
    out[id] = {
      ok: Boolean(item.ok),
      cursor: typeof item.cursor === "string" && item.cursor ? item.cursor : null,
      candidates: Number(item.candidates ?? 0),
      listRequests: Number(item.listRequests ?? 0),
      detailRequests: Number(item.detailRequests ?? 0),
      upcoming: Number(item.upcoming ?? 0),
      skippedPast: Number(item.skippedPast ?? 0),
      skippedNonCountry: Number(item.skippedNonCountry ?? 0),
      errors: Number(item.errors ?? 0),
      error: typeof item.error === "string" ? item.error : null,
    };
  }
  return out;
}

function dedupePayloadRowsBySourceKey<T extends { source_key?: string | null }>(rows: T[]): T[] {
  const unique = new Map<string, T>();
  for (const row of rows) {
    const key = normalizeSourceKey(row.source_key);
    if (!key) continue;
    unique.set(key, { ...row, source_key: key });
  }
  return [...unique.values()];
}

async function revalidateGlobalRacePaths(log: SyncGlobalRacesOptions["log"]): Promise<void> {
  try {
    // next/cache 는 Next 요청 컨텍스트 밖(스크립트·단위 테스트)에서는 import 할 수 없다 — 조용히 건너뛴다
    const cacheModule = await import("next/cache");
    if (typeof cacheModule.revalidatePath === "function") cacheModule.revalidatePath("/lounge");
  } catch (error) {
    log?.("revalidate skipped", { error: errorMessage(error) });
  }
}

export async function syncGlobalRaces(options: SyncGlobalRacesOptions = {}): Promise<SyncGlobalRacesResult> {
  const startedAt = options.now ?? new Date();
  const lastRunAt = startedAt.toISOString();
  const todayKst = todayKstDateKey(startedAt);
  const trigger = options.trigger ?? "cron";
  const log = options.log ?? ((msg: string, meta?: Record<string, unknown>) => console.info(`[global-race] ${msg}`, meta ?? ""));
  const forcedFull = options.forceFull === true || isGlobalRaceWeeklyFullDay(todayKst);

  let db: SupabaseClient;
  try {
    db = options.db ?? getDb();
  } catch (error) {
    return { ok: false, error: errorMessage(error) || "데이터베이스 설정이 없습니다." };
  }

  // 1) 070 컬럼 프로브 — country 컬럼이 없으면 아무것도 쓰지 않고 건너뛴다
  let probeError: DbErrorLike = null;
  try {
    const probe = await db.from("crew_shared_marathons").select("country").limit(1);
    probeError = probe?.error ?? null;
  } catch (error) {
    probeError = { message: errorMessage(error) };
  }
  if (probeError) {
    if (isMissingCountryColumnError(probeError)) {
      log("070 country 컬럼 미적용 — 해외 대회 수집 건너뜀", { error: errorMessage(probeError) });
      return {
        ok: true,
        skipped: "070-missing",
        inserted: 0,
        updated: 0,
        skippedManual: 0,
        skippedPast: 0,
        sources: {},
        message: "070_global_race_country.sql 미적용 — 해외 대회 수집을 건너뜁니다.",
      };
    }
    return {
      ok: false,
      error: formatDbError("해외 대회 국가(country) 컬럼을 확인하지 못했습니다.", probeError),
    };
  }

  // 2) 이전 실행 상태(소스별 커서) 읽기 — 실패해도 커서 없이(전수로) 계속한다
  let previousSources: Record<string, GlobalRaceSourceRunStatus> = {};
  try {
    const previous = await db
      .from("crew_site_settings")
      .select("value")
      .eq("key", GLOBAL_RACE_SYNC_STATUS_KEY)
      .maybeSingle();
    if (previous?.error) {
      log("이전 동기화 상태를 읽지 못했습니다", { error: errorMessage(previous.error) });
    } else {
      previousSources = readPreviousSources((previous?.data as { value?: unknown } | null)?.value);
    }
  } catch (error) {
    log("이전 동기화 상태를 읽지 못했습니다", { error: errorMessage(error) });
  }

  // 3) 어댑터 수집 — 소스별 실패 격리(한 소스가 실패해도 다른 소스 계속)
  const requestedIds = options.adapters && options.adapters.length > 0 ? new Set(options.adapters) : null;
  const adapters = enabledGlobalRaceAdapters().filter((adapter) => !requestedIds || requestedIds.has(adapter.id));
  const collected: GlobalRaceRecord[] = [];
  const sources: Record<string, GlobalRaceSourceRunStatus> = { ...previousSources };
  let adapterFailures = 0;
  let skippedPastTotal = 0;

  for (const adapter of adapters) {
    const previous = previousSources[adapter.id];
    const cursor = typeof previous?.cursor === "string" && previous.cursor ? previous.cursor : null;
    const context: GlobalRaceAdapterContext = {
      fetchImpl: options.fetchImpl,
      now: startedAt,
      todayKst,
      cursor,
      forceFull: forcedFull,
      maxDetailRequests: DEFAULT_MAX_DETAIL_REQUESTS,
      concurrency: adapter.country === "PH" ? 3 : 2,
      minDelayMs: adapter.crawlPolicy.minDelayMs,
      userAgent: GLOBAL_RACE_SYNC_USER_AGENT,
      log,
    };
    try {
      const result = await adapter.fetchUpcoming(context);
      const upcoming = result.records.filter(
        (record) => record.country === adapter.country && record.event_date >= todayKst,
      );
      // 0건 + 에러가 있으면 그 소스 실패 — 기존 행은 건드리지 않고 커서도 올리지 않는다
      const sourceOk = !(upcoming.length === 0 && result.stats.errors.length > 0);
      if (sourceOk) {
        collected.push(...upcoming);
      } else {
        adapterFailures += 1;
      }
      skippedPastTotal += result.stats.skippedPast;
      sources[adapter.id] = {
        ok: sourceOk,
        cursor: sourceOk ? (result.nextCursor ?? cursor) : cursor,
        candidates: result.stats.candidates,
        listRequests: result.stats.listRequests,
        detailRequests: result.stats.detailRequests,
        upcoming: upcoming.length,
        skippedPast: result.stats.skippedPast,
        skippedNonCountry: result.stats.skippedNonCountry,
        errors: result.stats.errors.length,
        error: sourceOk ? null : result.stats.errors[0]?.reason ?? "수집 결과 0건",
      };
      log(`adapter ${adapter.id} done`, { ok: sourceOk, upcoming: upcoming.length, errors: result.stats.errors.length });
    } catch (error) {
      adapterFailures += 1;
      const message = errorMessage(error) || "어댑터 수집 실패";
      log(`adapter ${adapter.id} failed`, { error: message });
      sources[adapter.id] = {
        ok: false,
        cursor,
        candidates: 0,
        listRequests: 0,
        detailRequests: 0,
        upcoming: 0,
        skippedPast: 0,
        skippedNonCountry: 0,
        errors: 1,
        error: message,
      };
    }
  }

  // 4) 레코드 정리 — 지난 대회·타국·중복 source_key 제거
  const records = dedupeGlobalRaceRecords(collected, todayKst);

  // 5) 기존 행 조회 (070 적용 후이므로 country 포함)
  let existingRows: ExistingGlobalRaceRow[] = [];
  try {
    const { data, error } = await db
      .from("crew_shared_marathons")
      .select("id, source_key, catalog_key, title, event_date, registration_url, country, is_manual, status");
    if (error) {
      return { ok: false, error: formatDbError("기존 대회 일정을 불러오지 못했습니다.", error) };
    }
    existingRows = (data ?? []) as ExistingGlobalRaceRow[];
  } catch (error) {
    return { ok: false, error: formatDbError("기존 대회 일정을 불러오지 못했습니다.", { message: errorMessage(error) }) };
  }

  // 6) findExisting 확장 규칙 → is_manual 보호 · 갱신/신규 분류
  const syncedAt = new Date().toISOString();
  const claimed = new Set<string>();
  const pendingUpdates: Array<ReturnType<typeof globalRaceSyncPayload>> = [];
  const pendingInserts: Array<
    ReturnType<typeof globalRaceSyncPayload> & {
      catalog_key: null;
      is_hidden: boolean;
      is_featured: boolean;
      is_pinned: boolean;
      custom_labels: unknown[];
    }
  > = [];
  const sourceKeyUpdates: Array<{ id: string; source_key: string }> = [];
  let skippedManual = 0;

  for (const record of records) {
    const existing = findExistingGlobalRaceRow(record, existingRows, claimed);
    if (existing) {
      claimed.add(existing.id);
      if (existing.is_manual) {
        skippedManual += 1;
        continue;
      }
      if (normalizeSourceKey(existing.source_key) !== record.source_key) {
        sourceKeyUpdates.push({ id: existing.id, source_key: record.source_key });
        existing.source_key = record.source_key;
      }
      // 기존 "open"(사람 확인) 상태는 자동 수집의 "unknown" 으로 덮어쓰지 않는다
      const existingStatus = typeof existing.status === "string" ? existing.status.trim().toLowerCase() : "";
      const nextRecord: GlobalRaceRecord =
        existingStatus === "open" && record.status === "unknown" ? { ...record, status: "open" } : record;
      pendingUpdates.push(globalRaceSyncPayload(nextRecord, syncedAt));
      continue;
    }
    pendingInserts.push({
      ...globalRaceSyncPayload(record, syncedAt),
      catalog_key: null,
      is_hidden: false,
      is_featured: false,
      is_pinned: false,
      custom_labels: [],
    });
  }

  // 7) 기존 행의 source_key 를 우리 키로 정리(다른 소스 키로 들어와 있던 행) — 23505 는 KR 동기화와 동일하게 무시
  for (const item of sourceKeyUpdates) {
    try {
      const { error } = await db
        .from("crew_shared_marathons")
        .update({ source_key: item.source_key })
        .eq("id", item.id);
      if (error && error.code !== "23505") {
        return { ok: false, error: formatDbError("기존 대회의 source_key 를 갱신하지 못했습니다.", error) };
      }
    } catch (error) {
      return {
        ok: false,
        error: formatDbError("기존 대회의 source_key 를 갱신하지 못했습니다.", { message: errorMessage(error) }),
      };
    }
  }

  // 8) 250건 청크 upsert — 갱신 행엔 is_hidden 등 기본값 컬럼을 넣지 않아 기존 값 보존
  const updateRows = dedupePayloadRowsBySourceKey(pendingUpdates);
  const insertRows = dedupePayloadRowsBySourceKey(pendingInserts);
  let inserted = 0;
  let updated = 0;

  for (let index = 0; index < updateRows.length; index += UPSERT_CHUNK_SIZE) {
    const chunk = updateRows.slice(index, index + UPSERT_CHUNK_SIZE);
    try {
      const { error } = await db.from("crew_shared_marathons").upsert(chunk, { onConflict: "source_key" });
      if (error) return { ok: false, error: formatDbError("해외 대회 일정 갱신에 실패했습니다.", error) };
    } catch (error) {
      return { ok: false, error: formatDbError("해외 대회 일정 갱신에 실패했습니다.", { message: errorMessage(error) }) };
    }
    updated += chunk.length;
  }
  for (let index = 0; index < insertRows.length; index += UPSERT_CHUNK_SIZE) {
    const chunk = insertRows.slice(index, index + UPSERT_CHUNK_SIZE);
    try {
      const { error } = await db.from("crew_shared_marathons").upsert(chunk, { onConflict: "source_key" });
      if (error) return { ok: false, error: formatDbError("해외 대회 일정 저장에 실패했습니다.", error) };
    } catch (error) {
      return { ok: false, error: formatDbError("해외 대회 일정 저장에 실패했습니다.", { message: errorMessage(error) }) };
    }
    inserted += chunk.length;
  }

  // 9) 상태·커서 저장 + 캐시 무효화
  const finishedAt = new Date().toISOString();
  const allFailed = adapters.length > 0 && adapterFailures === adapters.length;
  const ok = !allFailed;
  const countryCounts = adapters
    .filter((adapter) => sources[adapter.id]?.ok)
    .map((adapter) => `${adapter.country} ${sources[adapter.id]?.upcoming ?? 0}`)
    .join(" · ");
  const message = ok
    ? `해외 대회 추가 ${inserted}건 · 갱신 ${updated}건${countryCounts ? ` (${countryCounts} 수집)` : ""}`
    : "해외 대회 수집 소스가 모두 실패했습니다.";

  const statusValue: GlobalRaceSyncStatusValue = {
    ok,
    lastRunAt,
    finishedAt,
    trigger,
    forceFull: forcedFull,
    inserted,
    updated,
    skippedManual,
    skippedPast: skippedPastTotal,
    sources,
    error: ok ? null : message,
  };
  try {
    await db
      .from("crew_site_settings")
      .upsert({ key: GLOBAL_RACE_SYNC_STATUS_KEY, value: statusValue, updated_at: finishedAt }, { onConflict: "key" });
  } catch (error) {
    log("상태 저장 실패", { error: errorMessage(error) });
  }

  if (!ok) {
    return {
      ok: false,
      error: message,
      inserted,
      updated,
      skippedManual,
      skippedPast: skippedPastTotal,
      sources,
      message,
    };
  }

  await revalidateGlobalRacePaths(options.log);

  return {
    ok: true,
    inserted,
    updated,
    skippedManual,
    skippedPast: skippedPastTotal,
    sources,
    message,
  };
}
