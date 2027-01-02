import type { NextRequest } from "next/server";

import { jsonError, jsonOk, num, readJsonBody, requireSession, str } from "@/lib/api";
import { getCompetitionMembership } from "@/lib/crew-memberships";
import { findActiveSeasonForDate, getSeasonEntry } from "@/lib/data";
import { todayKstDateKey } from "@/lib/kst";
import { evaluateRules, isActivityCategory, resolveRules } from "@/lib/rules";
import { assignShoeToLog } from "@/lib/member-shoes-server";
import { getDb } from "@/lib/supabase";
import type { CrewMileageLogRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 비가민 러너용 수동 기록 등록 — 개인 마일리지는 실제 거리 그대로, 시즌 룰은 시즌 점수에만 적용 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member } = auth.session;

  const body = await readJsonBody(request);
  const dateKey = str(body.date);
  const distanceKm = num(body.distanceKm);
  const durationMinutes = num(body.durationMinutes);
  const category = str(body.category);
  const memo = str(body.memo).slice(0, 200);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return jsonError("날짜를 선택해 주세요.");
  const today = todayKstDateKey();
  if (dateKey > today) return jsonError("미래 날짜의 기록은 등록할 수 없습니다.");
  if (distanceKm === null || distanceKm <= 0 || distanceKm > 300) {
    return jsonError("거리(km)를 0보다 크고 300 이하로 입력해 주세요.");
  }
  if (durationMinutes !== null && (durationMinutes < 0 || durationMinutes > 24 * 60)) {
    return jsonError("시간(분)을 확인해 주세요.");
  }
  if (!isActivityCategory(category)) return jsonError("종목을 선택해 주세요.");

  // 수동 기록은 시즌과 무관하게 항상 개인 마일리지에 실제 거리 그대로 저장한다.
  // (예전에는 진행 중 시즌이 없으면 등록 자체가 막혔고, 최신 시즌 룰로 상한·배수가 적용됐다.)
  const season = await findActiveSeasonForDate(dateKey);
  // 대항전·챌린지 실적은 회원당 '대항전 대표 크루' 1곳에만 적재된다 (이중 집계 방지)
  //  · 무소속 회원(대표 크루 없음)도 개인 기록으로 저장한다 — crew_id·season_id·team_id 는 NULL
  const competition = await getCompetitionMembership(member.id);
  const compCrewId = competition?.crew_id ?? null;
  const compTeamId = competition?.team_id ?? null;
  const entry = season && compCrewId ? await getSeasonEntry(season.id, compCrewId) : null;
  const distanceRounded = Math.round(distanceKm * 100) / 100;
  const db = getDb();

  // 시즌/대항전 점수(season_counted_km)는 진행 중 시즌에 참전(entry)한 크루에 한해서만,
  // 그 시즌/크루가 설정한 룰로 계산한다. 참전하지 않았거나 룰이 없으면 아무 제한도 하지 않는다.
  let seasonCountedKm: number | null = null;
  let seasonId: string | null = null;
  if (season && entry && compCrewId) {
    const rules = resolveRules(season, entry);
    const { data: todaySeasonLogs } = await db
      .from("crew_mileage_logs")
      .select("season_counted_km")
      .eq("member_id", member.id)
      .eq("activity_date", dateKey)
      .eq("season_id", season.id)
      .not("season_counted_km", "is", null);
    const countedSoFarKm = ((todaySeasonLogs as { season_counted_km: number | string | null }[] | null) ?? []).reduce(
      (sum, row) => sum + Number(row.season_counted_km ?? 0),
      0,
    );
    const evaluation = evaluateRules({
      category,
      distanceKm: distanceRounded,
      dateKey,
      rules,
      creditedSoFarKm: countedSoFarKm,
    });
    seasonCountedKm = evaluation.accepted ? evaluation.creditedKm : 0;
    if (seasonCountedKm > 0) seasonId = season.id;
  }

  const { data: inserted, error } = await db
    .from("crew_mileage_logs")
    .insert({
      crew_id: compCrewId,
      member_id: member.id,
      season_id: seasonId,
      team_id: compTeamId,
      activity_date: dateKey,
      distance_km: distanceRounded,
      credited_km: distanceRounded,
      season_counted_km: season && entry && compCrewId ? seasonCountedKm : null,
      duration_seconds:
        durationMinutes !== null && durationMinutes > 0 ? Math.round(durationMinutes * 60) : null,
      activity_type: category,
      memo: memo || null,
      source: "manual",
      verification_status: "manual",
      rule_note: null,
      mileage_counted: true,
    })
    .select("*")
    .single();
  if (error || !inserted) {
    return jsonError(error?.message ?? "기록 저장에 실패했습니다.", 500);
  }

  return jsonOk({
    log: inserted as CrewMileageLogRow,
    evaluation: { accepted: true, creditedKm: distanceRounded, seasonCountedKm },
  });
}

/** 기록 1건의 착용 신발 변경 — { id, shoeId: string | null } · null 이면 '없음(미지정)' */
export async function PATCH(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member } = auth.session;

  const body = await readJsonBody(request);
  const id = str(body.id);
  if (!id) return jsonError("변경할 기록을 찾을 수 없습니다.");

  let shoeId: string | null = null;
  if (typeof body.shoeId === "string" && body.shoeId.trim()) {
    shoeId = body.shoeId.trim();
  } else if (body.shoeId !== null && body.shoeId !== undefined && body.shoeId !== "") {
    return jsonError("선택한 신발을 확인해 주세요.");
  }

  const db = getDb();
  const result = await assignShoeToLog(db, member.id, id, shoeId);
  if (!result.ok) return jsonError(result.error, result.status ?? 400);
  return jsonOk({
    log: result.log,
    tableReady: result.board.tableReady,
    shoes: result.board.shoes,
  });
}

/** 본인이 직접 입력한 기록 삭제 (가민 자동 인증 기록은 삭제 불가) */
export async function DELETE(request: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member } = auth.session;

  const id = (request.nextUrl.searchParams.get("id") ?? "").trim();
  if (!id) return jsonError("삭제할 기록을 찾을 수 없습니다.");
  const db = getDb();
  const { data } = await db
    .from("crew_mileage_logs")
    .select("*")
    .eq("id", id)
    .eq("member_id", member.id)
    .maybeSingle();
  const log = data as CrewMileageLogRow | null;
  if (!log) return jsonError("기록을 찾을 수 없습니다.", 404);
  if (log.source !== "manual" && log.source !== "file_upload") {
    return jsonError("가민 자동 인증 기록은 여기서 삭제할 수 없습니다.", 403);
  }
  const { error } = await db.from("crew_mileage_logs").delete().eq("id", id);
  if (error) return jsonError("삭제에 실패했습니다.", 500);
  return jsonOk();
}
