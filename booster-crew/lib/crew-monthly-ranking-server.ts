import { parseCardCustomization } from "@/lib/card-custom";
import { collectSub3MemberIds, type Sub3OfficialRecord } from "@/lib/crew-sub3";
import {
  buildCrewMonthlyRankingPayload,
  monthRange,
  type CrewMonthlyRankingMemberSeed,
  type CrewMonthlyRankingPayload,
  type CrewMonthlyRankingMileageLog,
} from "@/lib/crew-monthly-ranking";
import { loadCrewRouletteConfig } from "@/lib/crew-roulette-server";
import type { AttendanceRecordLite } from "@/lib/crew-ranking";
import { getMembersByCrew } from "@/lib/data";
import { loadCrewRankingPrizes } from "@/lib/ranking-prizes-server";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow } from "@/lib/types";

/**
 * 크루방 월간 랭킹 — 서버 데이터 로더 (서버 전용)
 *
 *  · `GET /api/crews/[id]/monthly-ranking` 과 room/page.tsx(랭킹 탭 SSR 첫 렌더)가 이 함수를 함께 쓴다
 *    → 두 경로의 숫자·정렬·상품·룰렛 설정이 항상 같다.
 *  · 오직 월간 랭킹에 필요한 것만 병렬(Promise.all)로 읽는다:
 *      그 달 마일리지 기록 · 그 달 출석 기록 · 가민 연동 · 이달의 상품 · 룰렛 설정 · Sub-3 주자(공식 풀코스 기록)
 *    (히어로·뱃지·디렉터리 같은 크루방 상단 데이터는 읽지 않는다 → 달 전환이 가볍다)
 *  · membersList 를 넘기면 room/page.tsx 가 이미 읽은 크루원 목록을 재사용한다(중복 조회 없음).
 */

export type LoadCrewMonthlyRankingParams = {
  crewId: string;
  monthKey: string;
  currentMonthKey: string;
  membersList?: CrewMemberRow[];
};

export async function loadCrewMonthlyRanking(
  params: LoadCrewMonthlyRankingParams,
): Promise<CrewMonthlyRankingPayload> {
  const { crewId, monthKey, currentMonthKey } = params;
  const { start: monthStart, end: monthEnd } = monthRange(monthKey);
  const membersList = params.membersList ?? (await getMembersByCrew(crewId));
  const memberIds = membersList.map((m) => m.id);
  const db = getDb();

  const [logsRes, attendanceRes, connsRes, rankingPrizes, rouletteConfig, officialRes] = await Promise.all([
    memberIds.length > 0
      ? db
          .from("crew_mileage_logs")
          .select("member_id, distance_km, activity_date")
          .in("member_id", memberIds)
          // 무소속 시절 개인 기록(crew_id NULL)은 크루 월간 랭킹에 집계하지 않는다
          .not("crew_id", "is", null)
          .gte("activity_date", monthStart)
          .lte("activity_date", monthEnd)
      : Promise.resolve({ data: [] as CrewMonthlyRankingMileageLog[], error: null }),
    // 출석 랭킹 — 이 크루(crew_id)의 이번 달 attended 기록만 (buildCrewMonthlyRankingPayload → aggregateCrewAttendance 가 크루원·기간 필터를 한 번 더 확인)
    db
      .from("crew_attendance_records")
      .select("crew_id, member_id, status, attended_date")
      .eq("crew_id", crewId)
      .eq("status", "attended")
      .gte("attended_date", monthStart)
      .lte("attended_date", monthEnd),
    // 가민 연동 표시는 대표 크루(crew_id)가 아니라 이 크루 소속 크루원(member_id) 기준 — 2개 크루 소속 회원도 정상 표시
    memberIds.length > 0
      ? db.from("crew_garmin_connections").select("member_id").in("member_id", memberIds)
      : Promise.resolve({ data: [] as { member_id: string }[], error: null }),
    // 🎁 이달의 마일리지 상품 · 출석 상품 — 크루별 독립 저장(crew_site_settings), 실패해도 빈 상품으로 안전 동작
    loadCrewRankingPrizes(crewId),
    // ⚙ 룰렛 추첨 사용 여부(종목별) — 상품 바의 🎡 룰렛 / 🏆 1등 지급 칩 문구에 사용
    loadCrewRouletteConfig(crewId),
    // 👑 Sub-3 주자 — 공식 풀코스 기록(활성) 중 3시간 미만. 프로필 PB(pb_full)는 membersList 에서 바로 판정한다
    memberIds.length > 0
      ? db
          .from("crew_official_records")
          .select("member_id, distance, record_seconds")
          .in("member_id", memberIds)
          .eq("status", "active")
      : Promise.resolve({ data: [] as Sub3OfficialRecord[], error: null }),
  ]);

  if (logsRes.error) console.error("[room-ranking] logs", logsRes.error.message);
  if (attendanceRes.error) console.error("[room-ranking] attendance", attendanceRes.error.message);
  if (officialRes && "error" in officialRes && officialRes.error) {
    console.error("[room-ranking] official records", officialRes.error.message);
  }

  // Sub-3 주자(풀코스 3:00:00 미만) — 크루 뱃지·디렉터리와 같은 기준(프로필 PB ∪ 공식 풀코스 기록)
  const sub3MemberIds = collectSub3MemberIds(
    membersList.map((m) => ({ id: m.id, pb_full: m.pb_full ?? null })),
    (officialRes?.data as Sub3OfficialRecord[] | null) ?? [],
  );

  const members: CrewMonthlyRankingMemberSeed[] = membersList.map((m) => ({
    id: m.id,
    name: m.name,
    avatarUrl: m.avatar_url ?? null,
    avatarFrame: parseCardCustomization(m.card_customization).avatarFrame ?? null,
    crewRole: m.crew_role ?? "member",
  }));

  return buildCrewMonthlyRankingPayload({
    crewId,
    monthKey,
    currentMonthKey,
    members,
    mileageLogs: (logsRes.data as CrewMonthlyRankingMileageLog[] | null) ?? [],
    attendanceRecords: (attendanceRes.data as AttendanceRecordLite[] | null) ?? [],
    garminMemberIds: ((connsRes.data as { member_id: string }[] | null) ?? []).map((c) => c.member_id),
    rankingPrizes,
    rouletteEnabled: {
      mileage: Boolean(rouletteConfig.rouletteEnabled.mileage),
      attendance: Boolean(rouletteConfig.rouletteEnabled.attendance),
    },
    sub3MemberIds,
  });
}
