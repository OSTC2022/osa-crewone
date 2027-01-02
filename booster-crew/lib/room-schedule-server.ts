import { isMissingScheduledColumnError } from "@/lib/room-schedule";
import { getDb } from "@/lib/supabase";

/**
 * crew_posts.scheduled_at 컬럼(마이그레이션 072) 존재 여부 — 프로세스당 1회 probe 후 캐시.
 *  · 있으면 예약 발행 기능을 켠다.
 *  · 없으면(42703 · PGRST204 · PGRST205) 안전 폴백 = 일반 모드(기존 목록·글쓰기는 scheduled_at 을 건드리지 않는다).
 *  · 그 밖의 일시적 오류는 캐시하지 않고 이번 요청만 일반 모드로 진행한다.
 */
let scheduledColumnAvailable: boolean | null = null;

export async function crewPostScheduledColumnAvailable(): Promise<boolean> {
  if (scheduledColumnAvailable !== null) return scheduledColumnAvailable;
  const db = getDb();
  const { error } = await db.from("crew_posts").select("scheduled_at").limit(1);
  if (!error) {
    scheduledColumnAvailable = true;
    return true;
  }
  if (isMissingScheduledColumnError(error)) {
    scheduledColumnAvailable = false;
    return false;
  }
  console.error("[room-schedule] scheduled_at column probe", error.message);
  return false;
}

/** 테스트·점검용 캐시 초기화 */
export function resetCrewPostScheduledColumnProbe(): void {
  scheduledColumnAvailable = null;
}
