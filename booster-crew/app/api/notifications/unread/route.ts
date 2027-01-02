import { jsonOk, requireSession } from "@/lib/api";
import { getUnreadNotificationCount } from "@/lib/social";

export const dynamic = "force-dynamic";

/**
 * 헤더 알림벨 주기 동기화용 — 미읽음 개수만 읽는 초경량 조회.
 *  · 기존 GET /api/notifications 는 목록 20개 + 작성자 아바타까지 읽어 무거웠다.
 *  · 180초 폴링·탭 복귀 시에는 이 라우트로 count 만 확인하고, 패널을 열 때만 전체 목록을 읽는다.
 */
export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const unreadCount = await getUnreadNotificationCount(auth.session.member.id);
  const response = jsonOk({ unreadCount });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
