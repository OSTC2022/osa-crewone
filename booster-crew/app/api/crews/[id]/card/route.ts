import { jsonError, jsonOk } from "@/lib/api";
import { getCrewDirectory } from "@/lib/crew-directory";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * 크루 카드(정식 MY CREW 카드 앞면) 공개 데이터 — 광장 크루 탐색(CrewIntroModal)과 같은 공개 정보.
 *  · 회원 프로필 모달의 「크루 카드」 슬라이드가 광장·홈의 크루 카드와 똑같은 비주얼을 그리기 위해 부른다
 *  · 공개 정보(광장 크루 탐색과 동일)만 반환한다 — 연락처·이메일 등 비공개 정보 없음
 *  · ownerName: 크루장 이름 (crews.owner_member_id → crew_members.name, 없으면 crew_memberships role='owner')
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const crewId = String(id ?? "").trim();
  if (!crewId) return jsonError("크루를 선택해 주세요.", 400);
  try {
    const db = getDb();
    const directory = await getCrewDirectory();
    const entry = directory.entries.find((e) => e.id === crewId) ?? null;
    if (!entry) {
      return jsonError("크루 카드를 찾을 수 없습니다.", 404);
    }

    // 크루장 이름 — crews.owner_member_id 우선, 비어 있으면 승인된 crew_memberships role='owner'
    const [crewRes, ownerMsRes] = await Promise.all([
      db.from("crews").select("id, owner_member_id").eq("id", crewId).maybeSingle(),
      db
        .from("crew_memberships")
        .select("member_id, role, join_status")
        .eq("crew_id", crewId)
        .eq("role", "owner")
        .limit(1),
    ]);
    const ownerFromCrew = (crewRes.data as { owner_member_id?: string | null } | null)?.owner_member_id ?? null;
    const ownerFromMs = (ownerMsRes.data as { member_id?: string | null }[] | null)?.[0]?.member_id ?? null;
    const ownerId = ownerFromCrew ?? ownerFromMs;
    let ownerName: string | null = null;
    if (ownerId) {
      const { data: ownerRow } = await db.from("crew_members").select("name").eq("id", ownerId).maybeSingle();
      ownerName = (ownerRow as { name?: string } | null)?.name ?? null;
    }

    return jsonOk({
      entry,
      seasonName: directory.seasonName,
      seasonCrewCount: directory.seasonCrewCount,
      windowDays: directory.windowDays,
      ownerName,
    });
  } catch (error) {
    console.error("[crews/:id/card] GET", error instanceof Error ? error.message : error);
    return jsonError("크루 카드를 불러오지 못했습니다.", 500);
  }
}
