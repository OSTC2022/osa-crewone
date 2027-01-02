import { jsonError, jsonOk } from "@/lib/api";
import { loadCrewBadges } from "@/lib/crew-badges-server";
import { parseCrewCardCustomization } from "@/lib/crew-card-custom";
import { getCrewDirectory } from "@/lib/crew-directory";
import { normalizeCrewEmblemFrameId, type CrewEmblemStats } from "@/lib/crew-emblem-frames";
import { loadRoomHeroExtras } from "@/lib/room-hero";
import { getDb } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

/**
 * 광장 크루 상세 모달(MY CREW 카드)용 — 크루 뱃지 31종 + 하단 3칸 지표(지역 순위 · 이달 출석 · 크루 뱃지 합계)
 *  · 공개 정보(크루 뱃지·순위)만 반환한다.
 *  · 크루장이 ⚙ 크루 설정에서 정한 `memberVisibility`(크루원 정보 공개 범위)를 서버 응답에도 반영한다:
 *      - hidden : 크루원 수·아바타·이름 비공개 (memberCount null · memberAvatars [])
 *      - count  : 인원수만 공개 (memberAvatars [])
 *      - avatars: 아바타·인원수만 (이름 숨김 — name 자리표시자)
 *      - full   : 전체 공개 (기본 — 아바타 + 이름 + 인원수)
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", id).maybeSingle();
  if (!data) return jsonError("크루를 찾을 수 없습니다.", 404);
  const crew = data as CrewRow;
  const [{ badges, stats }, hero, directory] = await Promise.all([
    loadCrewBadges(db, crew),
    loadRoomHeroExtras(crew),
    getCrewDirectory().catch(() => null),
  ]);
  const memberVisibility = parseCrewCardCustomization(crew.card_customization).memberVisibility;
  const publicStats = memberVisibility === "hidden" ? { ...stats, memberCount: null } : stats;
  const memberAvatars =
    memberVisibility === "hidden" || memberVisibility === "count"
      ? []
      : memberVisibility === "avatars"
        ? hero.memberAvatars.map((m) => ({ id: m.id, name: "크루원", avatarUrl: m.avatarUrl }))
        : hero.memberAvatars;
  // 원형 엠블럼 테두리 — 저장값 + 해금 판정용 업적 통계 (광장 타일·상세 모달 ⚙ 설정 최신화)
  const dirEntry = directory?.entries.find((e) => e.id === crew.id) ?? null;
  const emblemStats: CrewEmblemStats = {
    memberCount: stats.memberCount,
    totalKm: stats.totalKm,
    regularRunCount: stats.regularRunCount,
    attendanceCount: stats.attendanceCount,
    earnedBadges: badges.filter((b) => b.earned).length,
    scoreRank: dirEntry?.emblemStats.scoreRank ?? null,
    totalCrews: directory?.entries.length ?? null,
    ...(parseCrewCardCustomization(crew.card_customization).adminUnlockAll ? { unlockAll: true } : {}),
  };
  return jsonOk({
    badges,
    stats: publicStats,
    memberVisibility,
    memberCount: memberVisibility === "hidden" ? null : stats.memberCount,
    memberAvatars,
    acceptingMembers: crew.is_recruiting !== false,
    emblemFrame: normalizeCrewEmblemFrameId(crew.emblem_frame),
    emblemStats,
    hero: {
      regionRank: hero.regionRank,
      regionCrewCount: hero.regionCrewCount,
      nationalRank: hero.nationalRank,
      nationalCrewCount: hero.nationalCrewCount,
      monthlyAttendanceCount: hero.monthlyAttendanceCount,
      memberBadgeTotal: hero.memberBadgeTotal,
      memberAvatarCount: memberAvatars.length,
      ...(memberVisibility === "full" ? {} : { memberNamesHidden: true }),
    },
  });
}
