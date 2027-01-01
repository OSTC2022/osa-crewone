/**
 * 크루원(CrewOne) — 크루장 '첫 3초 카톡 공지' CTA 서버 로더
 *
 *  · 크루방 첫 화면(RoomUnifiedHeader 바로 아래)에서 크루장·운영진에게만 쓰는 데이터를 준비한다.
 *      - 공개 캘린더 공유 상태 · 토큰 (crew_calendar_shares · getCrewCalendarShare)
 *      - 이번 달(없으면 다음 달) '다음 정기런·일정' 1건 — 크루방 캘린더와 같은 월 로더(loadCrewCalendarMonth)를 재사용
 *      - 크루 대표 정기런 안내(crews.regular_run_info) — 다음 정기런이 없을 때 문구에 쓰인다
 *  · 쓰기 없음(읽기 전용) · 호출부(room/page.tsx)가 canManage 일 때만 부른다 → 일반 크루원은 쿼리 0
 */
import { pickCaptainNoticeRun } from "@/lib/captain-kakao-notice";
import { getCrewCalendarShare } from "@/lib/crew-calendar-share";
import { loadCrewCalendarMonth } from "@/lib/crew-events-server";
import type { EntryRunInfo } from "@/lib/kakao-entry";
import { todayKstDateKey } from "@/lib/kst";
import type { CrewRow } from "@/lib/types";

export type CaptainKakaoNoticeData = {
  crewId: string;
  crewName: string;
  /** 공개 캘린더 공유가 이미 켜져 있는지 */
  shareEnabled: boolean;
  /** 이미 발급된 공유 토큰(있으면 그대로 재사용 — 새 토큰을 만들지 않는다) */
  token: string | null;
  /** 다음 정기런·일정 1건(없으면 null → 크루 정기런 안내 문구만) */
  run: EntryRunInfo | null;
  /** 크루 대표 정기런 안내(예: "매주 토요일 07:00 · 오산 호수공원") */
  regularRunInfo: string | null;
};

function nextMonthKeyOf(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function loadCaptainKakaoNotice(
  crew: Pick<CrewRow, "id" | "name" | "regular_run_info" | "card_customization">,
): Promise<CaptainKakaoNoticeData> {
  const todayKey = todayKstDateKey();
  const monthKey = todayKey.slice(0, 7);
  const [share, month] = await Promise.all([
    getCrewCalendarShare(crew.id),
    loadCrewCalendarMonth(crew, monthKey, { canManage: false, viewerMemberId: null, todayKey }).catch((error) => {
      console.error("[captain-notice] month", error instanceof Error ? error.message : error);
      return null;
    }),
  ]);

  let run = month ? pickCaptainNoticeRun(month) : null;

  // 이 달에 정기런이 남아 있지 않다면(또는 일정만 있다면) 다음 달의 정기런까지 이어서 본다
  if (!run || run.isRegularRun !== true) {
    const nextMonth = await loadCrewCalendarMonth(crew, nextMonthKeyOf(monthKey), {
      canManage: false,
      viewerMemberId: null,
      todayKey,
    }).catch((error) => {
      console.error("[captain-notice] next month", error instanceof Error ? error.message : error);
      return null;
    });
    const nextRun = nextMonth ? pickCaptainNoticeRun(nextMonth) : null;
    if (nextRun && (nextRun.isRegularRun === true || !run)) run = nextRun;
  }

  return {
    crewId: crew.id,
    crewName: crew.name,
    shareEnabled: Boolean(share),
    token: share?.token ?? null,
    run,
    regularRunInfo: (crew.regular_run_info ?? "").trim() || null,
  };
}
