import { jsonError, jsonOk } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { isMonthKey, resolveMonthlyRankingAccess } from "@/lib/crew-monthly-ranking";
import { loadCrewMonthlyRanking } from "@/lib/crew-monthly-ranking-server";
import { todayKstDateKey } from "@/lib/kst";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * 크루방 월간 랭킹 전용 API — 달력 ◀ ▶ 전환용
 *   GET /api/crews/[id]/monthly-ranking?month=YYYY-MM
 *
 *  · 전체 페이지 SSR 재로딩 없이 그 달 랭킹 데이터만 가볍게 돌려준다
 *    (ranked · attendanceRanking · rankingPrizes · rouletteEnabled · monthKey/prevMonth/nextMonth/currentMonthKey)
 *  · 권한: 비로그인 401 · 잘못된 month 400 · 없는 크루 404 · 비멤버/승인 대기 403
 *    — room/page.tsx 랭킹 탭 게이트와 같은 기준(플랫폼 총관리자 예외 포함)
 *  · month 가 없으면 이번 달(한국 시간)로 응답한다
 *  · 계산은 room/page.tsx 와 같은 공용 로더(loadCrewMonthlyRanking → buildCrewMonthlyRankingPayload)를 쓴다
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const crewId = String(id ?? "").trim();
    if (!crewId) return jsonError("크루를 선택해 주세요.", 400);

    const session = await getSession();
    if (!session) return jsonError("로그인이 필요합니다.", 401);

    const url = new URL(request.url);
    const rawMonth = (url.searchParams.get("month") ?? "").trim();
    if (rawMonth && !isMonthKey(rawMonth)) {
      return jsonError("month 는 YYYY-MM 형식이어야 합니다.", 400);
    }
    const currentMonthKey = todayKstDateKey().slice(0, 7);
    const monthKey = rawMonth || currentMonthKey;

    const db = getDb();
    const { data: crewData } = await db
      .from("crews")
      .select("id, approval_status")
      .eq("id", crewId)
      .maybeSingle();
    const crew = (crewData as Pick<CrewRow, "id" | "approval_status"> | null) ?? null;
    if (!crew) return jsonError("크루를 찾을 수 없습니다.", 404);

    const access = resolveMonthlyRankingAccess(session, crew);
    if (!access.ok) return jsonError(access.error, access.status);

    const payload = await loadCrewMonthlyRanking({ crewId: crew.id, monthKey, currentMonthKey });
    return jsonOk({ ...payload, canEditRankingPrize: access.canManage });
  } catch (error) {
    console.error("[crews/:id/monthly-ranking] GET", error instanceof Error ? error.message : error);
    return jsonError("월간 랭킹을 불러오지 못했습니다.", 500);
  }
}
