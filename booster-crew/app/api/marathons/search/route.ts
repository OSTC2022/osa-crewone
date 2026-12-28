import { jsonError, jsonOk, requireSession } from "@/lib/api";
import { todayKstDateKey } from "@/lib/kst";
import { searchUpcomingMarathons, type MarathonSearchRow } from "@/lib/marathon-search";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * MY CARD ⏳ D-Day 알약 배지 — 다가오는 공용 마라톤 대회 간략 검색
 *  · GET /api/marathons/search?q=서울
 *  · crew_shared_marathons( 숨김 아님 · 오늘 KST 이후 ) 를 이름·지역·장소로 매칭해 최대 8개
 *  · 응답: { ok, today, events: [{ id, title, eventDate, dateLabel, daysUntil, dday, region, locationLabel }] }
 *  · 로그인 회원만 (본인 카드 꾸미기 전용) — 공개 정보(대회명·날짜·지역)만 반환한다
 */
export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const today = todayKstDateKey();

  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_shared_marathons")
      .select("id, title, event_date, region, location_label")
      .eq("is_hidden", false)
      .gte("event_date", today)
      .order("event_date", { ascending: true })
      .limit(80);
    if (error) {
      console.error("[marathons/search] GET", error.message);
      return jsonError("대회를 검색하지 못했습니다.", 500);
    }
    const events = searchUpcomingMarathons((data as MarathonSearchRow[] | null) ?? [], q, today, 8);
    return jsonOk({ today, events });
  } catch (error) {
    console.error("[marathons/search] GET", error instanceof Error ? error.message : error);
    return jsonError("대회를 검색하지 못했습니다.", 500);
  }
}
