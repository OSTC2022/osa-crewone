import type { NextRequest } from "next/server";

import { jsonError, jsonOk } from "@/lib/api";
import { apiMessage, requestLocale } from "@/lib/i18n/api-messages";
import { getDb } from "@/lib/supabase";
import type { CrewRow, CrewTeamRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

/** 크루 코드로 크루 정보 + 팀 목록 조회 (입장 화면 미리보기용) */
export async function GET(request: NextRequest) {
  // 🌐 요청 로케일 — crewone_country 쿠키 기준 (KR·없음 = ko 기존 한국어 그대로 · SG·MY·PH = en)
  const locale = requestLocale(request);
  const code = (request.nextUrl.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!code) return jsonError(apiMessage("crewCodeRequired", locale));

  const db = getDb();
  const { data: crew } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("invite_code", code).maybeSingle();
  if (!crew) return jsonError(apiMessage("crewNotFound", locale), 404);
  const row = crew as CrewRow;

  const { data: teams } = await db
    .from("crew_teams")
    .select("id, name, color, sort_order")
    .eq("crew_id", row.id)
    .order("sort_order", { ascending: true });

  return jsonOk({
    crew: {
      id: row.id,
      name: row.name,
      tagline: row.tagline,
      color: row.color,
      acceptingMembers: row.is_recruiting !== false,
    },
    teams: ((teams as CrewTeamRow[]) ?? []).map((t) => ({ id: t.id, name: t.name, color: t.color })),
  });
}
