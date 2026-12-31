import { jsonError, jsonOk } from "@/lib/api";
import { getSession, sessionMemberForCrew } from "@/lib/auth";
import { isDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 멤버 탭 출석 날짜 이동 — GET /api/crew/attendance?crewId=...&date=YYYY-MM-DD
 *  · 그 날짜의 훈련표 정기런 행(crew_training_days)과 출석 인정 크루원 id 목록을 돌려준다
 *  · 이 크루의 승인 크루원이면 누구나 읽기 가능 (출석 토글은 운영진만 — POST /api/crew/training toggle-date-attendance)
 *  · crew_id · schedule_id 로 격리한 기록만 — 다른 크루의 출석은 섞이지 않는다
 *  · 정기런이 아닌 날짜·숨김 날짜는 빈 목록 (출석을 누르는 순간 그 날짜 정기런 행이 만들어짐)
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return jsonError("로그인이 필요합니다.", 401);
  const url = new URL(request.url);
  const crewId = (url.searchParams.get("crewId") ?? "").trim();
  const date = (url.searchParams.get("date") ?? "").trim();
  const scoped = crewId ? sessionMemberForCrew(session, crewId) : null;
  if (!crewId || !scoped || (scoped.membership.joinStatus ?? "approved") !== "approved") {
    return jsonError("이 크루의 크루원만 이용할 수 있습니다.", 403);
  }
  if (!isDateKey(date)) return jsonError("날짜를 확인해 주세요.", 400);

  const db = getDb();
  const { data: dayData, error: dayError } = await db
    .from("crew_training_days")
    .select("id, is_regular_run, is_hidden")
    .eq("crew_id", crewId)
    .eq("schedule_date", date)
    .maybeSingle();
  if (dayError) console.error("[crew/attendance] day", dayError.message);
  const day = dayData as { id: string; is_regular_run?: boolean | null; is_hidden?: boolean | null } | null;
  const dayId = day && day.is_regular_run === true && day.is_hidden !== true ? day.id : null;

  let attendedMemberIds: string[] = [];
  if (dayId) {
    const { data: rows, error: rowsError } = await db
      .from("crew_attendance_records")
      .select("member_id")
      .eq("crew_id", crewId)
      .eq("schedule_id", dayId)
      .eq("status", "attended");
    if (rowsError) console.error("[crew/attendance] rows", rowsError.message);
    attendedMemberIds = Array.from(new Set(((rows ?? []) as { member_id: string }[]).map((r) => r.member_id)));
  }

  return jsonOk({ date, dayId, attendedMemberIds });
}
