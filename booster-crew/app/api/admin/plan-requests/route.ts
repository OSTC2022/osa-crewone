import type { NextRequest } from "next/server";

import { adminTrainingPlanAccessError } from "@/lib/admin-training-plan-access";
import { jsonError, jsonOk, requireSession } from "@/lib/api";
import type { SessionContext } from "@/lib/auth";
import { todayKstDateKey } from "@/lib/kst";
import { loadAdminPlanRequests, searchPlanRequestMemberProfiles } from "@/lib/plan-requests-server";
import { MEMBER_SEARCH_LIMIT } from "@/lib/plan-requests";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 관리자 전용 — 간편 스케줄 신청(/plan-request)으로 받은 신청서 (플랫폼 총관리자만)
 *
 *   GET /api/admin/plan-requests
 *     → { ok, today, storage, requests: [{ id, createdAt, name, memberId, heightCm, weightKg,
 *          goalEvent, goalSeconds, goalRaceName, goalRaceDate, pointDays, memo,
 *          member: { id, name, crews, email, age, gender, pb, weeklyKm } | null }] }  (최신 순)
 *   GET /api/admin/plan-requests?view=members&q=<검색어>
 *     → /pace/planner 「회원 이름」 연관검색용 승인 회원 프로필 (이름·크루·이메일 검색, 최대 8명)
 *   · 비로그인 401 · 일반 회원 403 · 총관리자(platform_role === 'admin')만 허용
 */
async function requirePlatformAdmin(): Promise<
  { session: SessionContext; error: null } | { session: null; error: Response }
> {
  const auth = await requireSession();
  if (auth.error) return { session: null, error: auth.error };
  const denied = adminTrainingPlanAccessError({
    hasSession: true,
    platformRole: auth.session.member.platform_role,
  });
  if (denied) return { session: null, error: jsonError(denied.error, denied.status) };
  return { session: auth.session, error: null };
}

export async function GET(request: NextRequest) {
  const auth = await requirePlatformAdmin();
  if (auth.error) return auth.error;

  const db = getDb();
  const today = todayKstDateKey();
  const view = request.nextUrl.searchParams.get("view");

  if (view === "members") {
    const q = (request.nextUrl.searchParams.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    const members = await searchPlanRequestMemberProfiles(db, q, today, MEMBER_SEARCH_LIMIT);
    const response = jsonOk({ today, members });
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  const { requests, storage } = await loadAdminPlanRequests(db, today);
  const response = jsonOk({ today, storage, requests });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
