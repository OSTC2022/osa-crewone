import { jsonError, jsonOk } from "@/lib/api";
import { resolveCrewCalendarShareByToken } from "@/lib/crew-calendar-share";
import { isCalendarMonthKey } from "@/lib/crew-events";
import { loadCrewCalendarMonth } from "@/lib/crew-events-server";
import { parseCountryCookie, todayDateKeyForCountry } from "@/lib/i18n/countries";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * 공개 크루 캘린더 — /cal/{token} 공유 링크용 월간 조회 (로그인 없이)
 *  · 공유 토큰이 유효할 때만 크루 일정(반복·정기런 포함) + 정기런 일정을 내려 준다
 *  · 크루원 이름 · 작성자 이름 · 대회 참가자 명단 등 개인정보는 포함하지 않는다(publicView)
 *  · 달력의 < > · 스와이프 · 오늘 이동이 이 API 로 달을 바꿔 불러온다
 */
export async function GET(request: Request, { params }: RouteContext) {
  const { token } = await params;
  const found = await resolveCrewCalendarShareByToken(token);
  if (!found) return jsonError("공유 링크를 찾을 수 없습니다. 링크가 만료되었거나 공유가 꺼졌어요.", 404);
  const url = new URL(request.url);
  const month = url.searchParams.get("month");
  // 🌐 방문자 국가 쿠키 기준 오늘 날짜(UTC+8 대응) — 없으면 Asia/Seoul
  const todayKey = todayDateKeyForCountry(parseCountryCookie(request.headers.get("cookie")));
  const monthData = await loadCrewCalendarMonth(
    { id: found.crew.id, card_customization: found.crew.card_customization, name: found.crew.name },
    isCalendarMonthKey(month) ? month : null,
    { canManage: false, publicView: true, todayKey },
  );
  const response = jsonOk({ month: monthData });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
