import type { SupabaseClient } from "@supabase/supabase-js";

import {
  buildActivityRawPayload,
  type FileActivityCategory,
  type ParsedActivityFile,
  type ParsedActivityLap,
  MAX_ACTIVITY_FILE_BYTES,
  MAX_ACTIVITY_ROUTE_POINTS,
  roundKm,
} from "@/lib/activity-file-parser";
import { getCompetitionMembership } from "@/lib/crew-memberships";
import { addDaysToDateKey, todayKstDateKey } from "@/lib/kst";
import { evaluateRules, resolveRules } from "@/lib/rules";
import { findActiveSeasonForDate, getSeasonEntry } from "@/lib/data";
import { extractRunDetailMetaFromRaw } from "@/lib/run-detail";

/**
 * .FIT / .GPX 파일 기록 저장 — 파일에서 뽑은 실제 측정값을 crew_mileage_logs 에 적재한다.
 *
 *  · 로그인 본인(memberId) 명의로만 저장한다 (호출 라우트가 세션 검증).
 *  · 개인 마일리지는 실제 원거리 100% (distance_km = credited_km = mileage_counted true).
 *  · 대항전/시즌 점수(season_counted_km)만 진행 중 시즌 + 참전 크루 룰을 적용한다 (수동 기록과 동일).
 *  · 중복 방지:
 *      1) 같은 파일(해시) — source='file_upload' + external_id 로 한 번만
 *      2) 같은 시각(±60초) + 같은 거리(±2% 또는 50m) — 기존 기록(가민·순토·코로스·수동·파일)과 겹치면 제외
 *      3) 같은 날짜 + 같은 거리 — 시작 시각이 없는 기존 기록(수동 입력)과 겹치면 제외
 */

export type ActivityImportEntry = {
  fileName: string;
  /** SHA-256 hex (같은 파일 재업로드 차단용) */
  fileHash: string;
  activity: ParsedActivityFile;
};

export type ActivityImportFileResult = {
  fileName: string;
  status: "success" | "duplicate" | "failed";
  reason?: string;
  recordId?: string;
  activityDate?: string;
  distanceKm?: number;
  durationSeconds?: number;
  activityType?: string;
};

export type ActivityImportSummary = {
  total: number;
  success: number;
  duplicate: number;
  failed: number;
};

export type ActivityImportOutcome = {
  summary: ActivityImportSummary;
  results: ActivityImportFileResult[];
};

export const ACTIVITY_FILE_SOURCE = "file_upload";
export const ACTIVITY_FILE_VERIFICATION = "file_verified";

type ExistingLogLite = {
  id: string;
  activity_date: string | null;
  distance_km: number | string | null;
  raw_payload?: unknown;
  garmin_summary_id?: string | null;
  source?: string | null;
  external_id?: string | null;
};

export type DuplicateCandidate = {
  activityDate: string;
  distanceKm: number;
  startMs: number | null;
};

/* ── 중복 판정 (순수 함수 — 단위 테스트 대상) ─────────────────── */

/** raw_payload · start_time_utc 에서 활동 시작 시각(UTC ms)을 꺼낸다 (없으면 null) */
export function extractLogStartMs(raw: unknown, startTimeUtc?: string | null): number | null {
  if (startTimeUtc) {
    const t = Date.parse(startTimeUtc);
    if (Number.isFinite(t)) return t;
  }
  const meta = extractRunDetailMetaFromRaw(raw);
  if (meta.startTimeIso) {
    const t = Date.parse(meta.startTimeIso);
    if (Number.isFinite(t)) return t;
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const epoch = Number(obj.startTimeInSeconds);
    if (Number.isFinite(epoch) && epoch > 946_684_800 && epoch < 4_102_444_800) return epoch * 1000;
  }
  return null;
}

/** 같은 활동 판정 — 시작 시각 ±60초 + 거리 ±2%(또는 50m). 시작 시각이 한쪽에 없으면 같은 날짜 + 거리. */
export function isDuplicateActivity(existing: DuplicateCandidate, candidate: DuplicateCandidate): boolean {
  const toleranceKm = Math.max(0.05, candidate.distanceKm * 0.02);
  if (Math.abs(existing.distanceKm - candidate.distanceKm) > toleranceKm + 1e-9) return false;
  if (existing.startMs != null && candidate.startMs != null) {
    return Math.abs(existing.startMs - candidate.startMs) <= 60_000;
  }
  return existing.activityDate === candidate.activityDate;
}

export function summarizeImportResults(results: ActivityImportFileResult[]): ActivityImportSummary {
  const summary: ActivityImportSummary = { total: results.length, success: 0, duplicate: 0, failed: 0 };
  for (const r of results) {
    if (r.status === "success") summary.success += 1;
    else if (r.status === "duplicate") summary.duplicate += 1;
    else summary.failed += 1;
  }
  return summary;
}

/* ── 클라이언트 파싱 JSON 검증 (Vercel 요청 본문 한도 우회 경로) ── */

const ACTIVITY_CATEGORIES: ReadonlyArray<FileActivityCategory> = [
  "OUTDOOR_RUN",
  "TREADMILL_RUN",
  "TRAIL_RUN",
  "TRACK_RUN",
];

function finiteOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function boundedInt(value: unknown, min: number, max: number): number | null {
  const n = finiteOrNull(value);
  if (n == null) return null;
  const rounded = Math.round(n);
  return rounded >= min && rounded <= max ? rounded : null;
}

function validPoint(p: unknown): p is [number, number] {
  if (!Array.isArray(p) || p.length < 2) return false;
  const lat = Number(p[0]);
  const lng = Number(p[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * 파일을 브라우저에서 파싱해 JSON 으로 보낸 경우(대용량 파일 fallback) 서버가 다시 검증한다.
 *  · 모든 값의 범위를 확인하고, 랩 페이스·raw_payload 는 서버에서 다시 계산해 신뢰하지 않는다.
 */
export function validateClientParsedActivity(input: unknown): { ok: true; activity: ParsedActivityFile } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "파싱된 활동 데이터 형식이 올바르지 않습니다." };
  }
  const raw = input as Record<string, unknown>;
  const kind = raw.kind === "fit" || raw.kind === "gpx" ? raw.kind : null;
  if (!kind) return { ok: false, error: "파일 종류(.fit/.gpx)를 확인할 수 없습니다." };
  const fileName = String(raw.fileName ?? "").trim().slice(0, 255);
  if (!fileName || !/\.(fit|gpx)$/i.test(fileName)) return { ok: false, error: "파일 이름이 올바르지 않습니다." };
  const fileSize = boundedInt(raw.fileSize, 1, MAX_ACTIVITY_FILE_BYTES);
  if (fileSize == null) return { ok: false, error: "파일 크기가 10MB 제한을 넘거나 비어 있습니다." };
  const category = ACTIVITY_CATEGORIES.includes(raw.category as FileActivityCategory)
    ? (raw.category as FileActivityCategory)
    : null;
  if (!category) return { ok: false, error: "러닝 종목 정보가 올바르지 않습니다." };

  const startTimeUtc = String(raw.startTimeUtc ?? "");
  const startMs = Date.parse(startTimeUtc);
  if (!startTimeUtc || !Number.isFinite(startMs)) return { ok: false, error: "활동 시작 시각이 올바르지 않습니다." };
  const activityDate = String(raw.activityDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(activityDate)) return { ok: false, error: "활동 날짜가 올바르지 않습니다." };

  const distanceKmRaw = finiteOrNull(raw.distanceKm);
  if (distanceKmRaw == null || !(distanceKmRaw > 0) || distanceKmRaw > 500) {
    return { ok: false, error: "활동 거리가 올바르지 않습니다." };
  }
  const distanceKm = roundKm(distanceKmRaw);
  const distanceMeters =
    finiteOrNull(raw.distanceMeters) != null && Number(raw.distanceMeters) > 0
      ? Math.round(Number(raw.distanceMeters) * 10) / 10
      : Math.round(distanceKm * 10000) / 10;
  const durationSeconds = boundedInt(raw.durationSeconds, 1, 36 * 3600);
  if (durationSeconds == null) return { ok: false, error: "운동 시간이 올바르지 않습니다." };

  const laps: ParsedActivityLap[] = [];
  if (Array.isArray(raw.laps)) {
    for (const item of raw.laps.slice(0, 1000)) {
      if (!item || typeof item !== "object") continue;
      const l = item as Record<string, unknown>;
      const d = finiteOrNull(l.distanceKm);
      const s = boundedInt(l.durationSeconds, 1, 36 * 3600);
      if (d == null || d <= 0 || d > 500 || s == null) continue;
      laps.push({
        index: laps.length + 1,
        distanceKm: Math.round(d * 1000) / 1000,
        durationSeconds: s,
        paceSecPerKm: s / d,
        avgHr: boundedInt(l.avgHr, 31, 259),
        maxHr: boundedInt(l.maxHr, 31, 259),
        elevationDiffM: boundedInt(l.elevationDiffM, -9999, 9999),
      });
    }
  }
  const routePoints: Array<[number, number]> = [];
  if (Array.isArray(raw.routePoints)) {
    for (const p of raw.routePoints.slice(0, MAX_ACTIVITY_ROUTE_POINTS + 50)) {
      if (!validPoint(p)) continue;
      routePoints.push([Math.round(Number(p[0]) * 1e5) / 1e5, Math.round(Number(p[1]) * 1e5) / 1e5]);
      if (routePoints.length >= MAX_ACTIVITY_ROUTE_POINTS) break;
    }
  }

  const deviceName = kind === "fit" ? "FIT 파일" : "GPX 파일";
  const activity: ParsedActivityFile = {
    kind,
    fileName,
    fileSize,
    category,
    rawActivityType: String(raw.rawActivityType ?? category).trim().slice(0, 60) || category,
    startTimeUtc: new Date(startMs).toISOString(),
    activityDate,
    distanceKm,
    distanceMeters,
    durationSeconds,
    avgHr: boundedInt(raw.avgHr, 31, 259),
    maxHr: boundedInt(raw.maxHr, 31, 259),
    cadenceSpm: boundedInt(raw.cadenceSpm, 100, 260),
    caloriesKcal: boundedInt(raw.caloriesKcal, 1, 9999),
    elevationGainM: boundedInt(raw.elevationGainM, 1, 9999),
    elevationLossM: boundedInt(raw.elevationLossM, 1, 9999),
    steps: boundedInt(raw.steps, 1, 500_000),
    deviceName,
    memo: String(raw.memo ?? fileName).trim().slice(0, 120) || fileName,
    laps,
    routePoints,
    rawPayload: {},
  };
  activity.rawPayload = buildActivityRawPayload(activity);
  return { ok: true, activity };
}

/* ── 저장 ────────────────────────────────────────────────────── */

export async function importActivityFilesForMember(input: {
  db: SupabaseClient;
  memberId: string;
  entries: ActivityImportEntry[];
  now?: Date;
}): Promise<ActivityImportOutcome> {
  const { db, memberId, entries } = input;
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const today = todayKstDateKey(now);

  if (entries.length === 0) {
    return { summary: { total: 0, success: 0, duplicate: 0, failed: 0 }, results: [] };
  }

  const competition = await getCompetitionMembership(memberId).catch(() => null);
  if (!competition) {
    const results: ActivityImportFileResult[] = entries.map((e) => ({
      fileName: e.fileName,
      status: "failed",
      reason: "기록을 받을 크루가 없습니다. 먼저 크루에 가입해 주세요.",
    }));
    return { summary: summarizeImportResults(results), results };
  }
  const compCrewId = competition.crew_id;
  const compTeamId = competition.team_id ?? null;

  // 후보 날짜 범위의 기존 기록을 한 번에 읽어 중복 판정에 쓴다.
  const dates = entries.map((e) => e.activity.activityDate).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const existingLogs: ExistingLogLite[] = [];
  if (dates.length > 0) {
    const fromDate = addDaysToDateKey(dates[0], -2);
    const toDate = addDaysToDateKey(dates[dates.length - 1], 2);
    const { data: logsRes, error: logsErr } = await db
      .from("crew_mileage_logs")
      .select("id, activity_date, distance_km, raw_payload, garmin_summary_id, source, external_id")
      .eq("member_id", memberId)
      .gte("activity_date", fromDate)
      .lte("activity_date", toDate)
      .limit(2000);
    if (logsErr) {
      console.error("[activity-import] existing logs lookup failed", logsErr.message);
      const results: ActivityImportFileResult[] = entries.map((e) => ({
        fileName: e.fileName,
        status: "failed",
        reason: "기존 기록을 확인하지 못해 저장할 수 없습니다. 잠시 후 다시 시도해 주세요.",
      }));
      return { summary: summarizeImportResults(results), results };
    }
    for (const row of (logsRes as ExistingLogLite[] | null) ?? []) existingLogs.push(row);
  }
  const existingExternalIds = new Set<string>();
  for (const row of existingLogs) if (row.external_id) existingExternalIds.add(row.external_id);

  const results: ActivityImportFileResult[] = [];
  for (const entry of entries) {
    const a = entry.activity;
    const fileName = entry.fileName || a.fileName;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.activityDate)) {
      results.push({ fileName, status: "failed", reason: "활동 날짜를 확인할 수 없어 저장할 수 없습니다." });
      continue;
    }
    if (a.activityDate > today) {
      results.push({
        fileName,
        status: "failed",
        reason: `활동 날짜(${a.activityDate})가 오늘보다 미래라 저장할 수 없습니다. 기기 시계를 확인해 주세요.`,
      });
      continue;
    }
    if (!(a.distanceKm > 0) || a.distanceKm > 500) {
      results.push({ fileName, status: "failed", reason: "활동 거리 값이 올바르지 않습니다." });
      continue;
    }
    if (!(a.durationSeconds > 0)) {
      results.push({ fileName, status: "failed", reason: "운동 시간이 올바르지 않습니다." });
      continue;
    }

    const externalId = `file:${memberId}:${entry.fileHash}`;
    if (existingExternalIds.has(externalId)) {
      results.push({
        fileName,
        status: "duplicate",
        reason: "이미 올린 파일과 같은 기록이라 건너뛰었습니다.",
        activityDate: a.activityDate,
        distanceKm: a.distanceKm,
      });
      continue;
    }

    const startMs = Date.parse(a.startTimeUtc);
    const candidate: DuplicateCandidate = {
      activityDate: a.activityDate,
      distanceKm: a.distanceKm,
      startMs: Number.isFinite(startMs) ? startMs : null,
    };
    let duplicateOf: ExistingLogLite | null = null;
    for (const log of existingLogs) {
      if (log.source === "file_upload" && log.external_id === externalId) {
        duplicateOf = log;
        break;
      }
      const logDistance = Number(log.distance_km ?? 0);
      if (!(logDistance > 0) || !log.activity_date) continue;
      const existingCandidate: DuplicateCandidate = {
        activityDate: String(log.activity_date).slice(0, 10),
        distanceKm: logDistance,
        startMs: extractLogStartMs(log.raw_payload),
      };
      if (isDuplicateActivity(existingCandidate, candidate)) {
        duplicateOf = log;
        break;
      }
    }
    if (duplicateOf) {
      results.push({
        fileName,
        status: "duplicate",
        reason: "같은 시각·거리의 기록이 이미 있어 건너뛰었습니다.",
        activityDate: a.activityDate,
        distanceKm: a.distanceKm,
      });
      continue;
    }

    // 시즌/대항전 점수 — 진행 중 시즌 + 참전 크루의 룰을 적용한 경우에만 (개인 마일리지는 항상 100%)
    let seasonId: string | null = null;
    let seasonCountedKm: number | null = null;
    try {
      const season = await findActiveSeasonForDate(a.activityDate);
      const entryRow = season ? await getSeasonEntry(season.id, compCrewId) : null;
      if (season && entryRow) {
        const rules = resolveRules(season, entryRow);
        const { data: todaySeasonLogs } = await db
          .from("crew_mileage_logs")
          .select("season_counted_km")
          .eq("member_id", memberId)
          .eq("activity_date", a.activityDate)
          .eq("season_id", season.id)
          .not("season_counted_km", "is", null);
        const countedSoFarKm = ((todaySeasonLogs as { season_counted_km: number | string | null }[] | null) ?? []).reduce(
          (sum, row) => sum + Number(row.season_counted_km ?? 0),
          0,
        );
        const evaluation = evaluateRules({
          category: a.category,
          distanceKm: a.distanceKm,
          dateKey: a.activityDate,
          rules,
          creditedSoFarKm: countedSoFarKm,
        });
        seasonCountedKm = evaluation.accepted ? evaluation.creditedKm : 0;
        if (seasonCountedKm > 0) seasonId = season.id;
      }
    } catch (error) {
      console.error("[activity-import] season rule evaluation failed", error instanceof Error ? error.message : error);
    }

    const rawPayload: Record<string, unknown> = {
      ...buildActivityRawPayload(a),
      fileImport: {
        kind: a.kind,
        fileName: a.fileName,
        fileSize: a.fileSize,
        sha256: entry.fileHash,
        importedAt: nowIso,
      },
    };
    const row = {
      crew_id: compCrewId,
      member_id: memberId,
      season_id: seasonId,
      team_id: compTeamId,
      activity_date: a.activityDate,
      distance_km: a.distanceKm,
      credited_km: a.distanceKm,
      season_counted_km: seasonCountedKm,
      duration_seconds: Math.round(a.durationSeconds),
      activity_type: a.category,
      raw_activity_type: a.rawActivityType,
      memo: a.memo.slice(0, 120),
      source: ACTIVITY_FILE_SOURCE,
      external_id: externalId,
      verification_status: ACTIVITY_FILE_VERIFICATION,
      rule_note: null,
      raw_payload: rawPayload,
      mileage_counted: true,
    };

    const { data: inserted, error: insertErr } = await db
      .from("crew_mileage_logs")
      .insert(row)
      .select("id")
      .single();
    if (insertErr || !inserted) {
      if (insertErr?.code === "23505") {
        results.push({
          fileName,
          status: "duplicate",
          reason: "이미 올린 파일과 같은 기록이라 건너뛰었습니다.",
          activityDate: a.activityDate,
          distanceKm: a.distanceKm,
        });
        existingExternalIds.add(externalId);
        continue;
      }
      console.error("[activity-import] insert failed", insertErr?.message ?? "unknown");
      results.push({
        fileName,
        status: "failed",
        reason: "기록을 저장하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      });
      continue;
    }
    const recordId = String((inserted as { id: string }).id);
    existingExternalIds.add(externalId);
    existingLogs.push({
      id: recordId,
      activity_date: a.activityDate,
      distance_km: a.distanceKm,
      raw_payload: rawPayload,
      source: ACTIVITY_FILE_SOURCE,
      external_id: externalId,
    });
    results.push({
      fileName,
      status: "success",
      recordId,
      activityDate: a.activityDate,
      distanceKm: a.distanceKm,
      durationSeconds: Math.round(a.durationSeconds),
      activityType: a.category,
    });
  }

  return { summary: summarizeImportResults(results), results };
}
