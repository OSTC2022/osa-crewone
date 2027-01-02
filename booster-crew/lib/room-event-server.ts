import {
  buildChallengeBoard,
  getChallengeAdjustmentsByCrew,
  getChallengeEventsByCrew,
  getChallengesByCrew,
  getChallengeSourceLogs,
} from "@/lib/challenges";
import { getMembersByCrew, getTeamsByCrew } from "@/lib/data";
import { todayKstDateKey } from "@/lib/kst";
import { pickRoomActiveChallenge, summarizeRoomEvent, type RoomEventSummary } from "@/lib/room-event";

/**
 * 크루방 「🔥 이벤트」 슬라이드용 진행 중 챌린지 요약 (서버 전용)
 *  · 챌린지 목록을 먼저 읽어 진행 중(status='active' · 오늘 ≤ end_date) 이 없으면 무거운 집계(기록 5000건 등)를 읽지 않는다.
 *  · 있으면 챌린지 페이지와 같은 buildChallengeBoard 로 계산해 요약만 돌려준다 (실패해도 슬라이드만 빠지고 화면은 정상).
 */
export async function loadRoomActiveEvent(crewId: string, today: string = todayKstDateKey()): Promise<RoomEventSummary | null> {
  if (!crewId) return null;
  try {
    const challenges = await getChallengesByCrew(crewId);
    const active = pickRoomActiveChallenge(challenges, today);
    if (!active) return null;
    const [members, teams, logs, events, adjustments] = await Promise.all([
      getMembersByCrew(crewId),
      getTeamsByCrew(crewId),
      getChallengeSourceLogs(crewId),
      getChallengeEventsByCrew(crewId),
      getChallengeAdjustmentsByCrew(crewId),
    ]);
    const board = buildChallengeBoard({ challenge: active, members, teams, logs, adjustments, events, today });
    return summarizeRoomEvent(board);
  } catch (error) {
    console.error("[room-event] load", error instanceof Error ? error.message : error);
    return null;
  }
}
