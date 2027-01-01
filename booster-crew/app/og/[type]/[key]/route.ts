import { NextResponse } from "next/server";

import {
  CREW_OG_CACHE_CONTROL,
  clampCrewOgLine,
  formatOgWeekRange,
  parseCrewOgDateKey,
  type CrewOgRouteType,
} from "@/lib/crew-og";
import { renderCrewOgResponse, type CrewOgCardModel } from "@/lib/crew-og-render";
import { loadCrewEmblemDataUrl, loadFallbackOgPng } from "@/lib/crew-og-server";
import { resolveCrewCalendarShareByToken } from "@/lib/crew-calendar-share";
import { loadPublicRsvpWeek } from "@/lib/crew-rsvp-server";
import { findCrewByInviteCode, findCrewById } from "@/lib/crew-training-data";
import { formatKoreanDate, todayKstDateKey } from "@/lib/kst";
import {
  entryRunFromRsvpItem,
  formatEntryTarget,
  formatEntryWhen,
  pickNextEntryRun,
} from "@/lib/kakao-entry";
import { distanceShortLabel, roomStatusLabel } from "@/lib/live-tracking";
import { loadLiveRoomBundle } from "@/lib/live-tracking-data";
import { getMondayKeyForDateKey } from "@/lib/training-shared";

/**
 * 크루원(CrewOne) — 크루별 공유 링크 OG(카톡 미리보기) 이미지 라우터
 *
 *   GET /og/crew/{초대코드}?week=YYYY-MM-DD&v={해시}   주간 훈련표 공유(/t/{code}/{week})
 *   GET /og/invite/{초대코드}?v={해시}                  크루 초대 링크(/login?code={code})
 *   GET /og/cal/{공유토큰}?v={해시}                     공개 크루 캘린더 공유(/cal/{token})
 *   GET /og/live/{방 키}?v={해시}                       크루 라이브 트래킹 공유(/live/{key})
 *
 *  · 크루 엠블럼(avatar_url) + 크루 이름 + 일정 제목을 1200×630 PNG 로 그린다.
 *  · 엠블럼이 없거나 읽지 못하면 크루 이니셜 모노그램, 그래도 실패하면 기본 크루원 배너(200 OK).
 *  · 주소의 `?v=` 는 크루 엠블럼·이름·대표색이 바뀌면 달라지는 버전 해시라
 *    같은 엠블럼은 캐시로 빠르게, 엠블럼을 바꾸면 새 URL 로 즉시 새 이미지를 내려준다.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ type: string; key: string }> };

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function requestOrigin(request: Request): string {
  try {
    return new URL(request.url).origin;
  } catch {
    return "";
  }
}

/** 이미지를 끝내 그리지 못했을 때 — 200 OK 로 기본 크루원 배너 PNG (카톡 미리보기 깨짐 방지) */
async function fallbackBannerResponse(origin: string): Promise<Response> {
  const png = await loadFallbackOgPng(origin);
  if (png && png.length > 0) {
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": CREW_OG_CACHE_CONTROL,
      },
    });
  }
  return NextResponse.json({ ok: false, error: "og_unavailable" }, { status: 500 });
}

async function buildModelForCrew(
  type: CrewOgRouteType,
  key: string,
  weekParam: string | null,
): Promise<CrewOgCardModel | null> {
  if (type === "crew") {
    const crew = await findCrewByInviteCode(key);
    if (!crew) return null;
    const weekStart = getMondayKeyForDateKey(parseCrewOgDateKey(weekParam) ?? todayKstDateKey());
    return {
      crewName: crew.name,
      crewColor: crew.color,
      emblemDataUrl: await loadCrewEmblemDataUrl(crew.avatar_url),
      eyebrow: "주간 훈련표",
      subtitle: formatOgWeekRange(weekStart),
      detail: clampCrewOgLine(crew.tagline, 40) || null,
      footnote: "눌러서 일정 확인하고 정기런 참여하기",
    };
  }

  if (type === "invite") {
    const crew = await findCrewByInviteCode(key);
    if (!crew) return null;
    const region = [crew.region, crew.region_city].filter(Boolean).join(" ");
    return {
      crewName: crew.name,
      crewColor: crew.color,
      emblemDataUrl: await loadCrewEmblemDataUrl(crew.avatar_url),
      eyebrow: "크루 초대",
      subtitle: region ? `${region}에서 함께 달려요` : "함께 달려요",
      detail: clampCrewOgLine(crew.tagline, 40) || null,
      footnote: "링크 누르고 가입하면 바로 크루에 합류!",
    };
  }

  if (type === "cal") {
    const found = await resolveCrewCalendarShareByToken(key);
    if (!found) return null;
    const { crew, share } = found;
    let nextRun = null;
    try {
      const week = await loadPublicRsvpWeek(crew, share, { todayKey: todayKstDateKey() });
      nextRun = pickNextEntryRun(week.items.map(entryRunFromRsvpItem), week.todayKey);
    } catch (error) {
      console.error("[og/cal] next run", error instanceof Error ? error.message : error);
    }
    const when = nextRun ? formatEntryWhen(nextRun, "ko") : "";
    const location = nextRun?.location?.trim() ?? "";
    const target = nextRun ? formatEntryTarget(nextRun) : "";
    const eyebrow = nextRun
      ? nextRun.isRegularRun
        ? "정기런"
        : clampCrewOgLine(nextRun.title, 14) || "크루 일정"
      : "크루 캘린더";
    return {
      crewName: crew.name,
      crewColor: crew.color,
      emblemDataUrl: await loadCrewEmblemDataUrl(crew.avatar_url),
      eyebrow,
      subtitle: when ? `${nextRun?.isRegularRun ? "다음 정기런" : "다음 일정"} ${when}` : "크루 일정과 정기런을 한눈에",
      detail: [location, target].filter(Boolean).join(" · ") || null,
      footnote: "로그인 없이 이름만 남기면 참석 체크!",
    };
  }

  if (type === "live") {
    const bundle = await loadLiveRoomBundle(key);
    if (!bundle || !bundle.room.crew_id) return null;
    const crew = await findCrewById(bundle.room.crew_id);
    if (!crew) return null;
    const { room, runners } = bundle;
    const detailParts = [
      formatKoreanDate(room.race_date, "ko"),
      room.start_time,
      distanceShortLabel(room.distance_km, "ko"),
      roomStatusLabel(room.status, "ko"),
    ].filter(Boolean);
    return {
      crewName: crew.name,
      crewColor: crew.color,
      emblemDataUrl: await loadCrewEmblemDataUrl(crew.avatar_url),
      eyebrow: "라이브 트래킹",
      subtitle: room.title,
      detail: detailParts.join(" · "),
      footnote:
        runners.length > 0
          ? `지금 ${runners.length}명 달리는 중 — 눌러서 응원하기`
          : "눌러서 실시간 기록 보기",
    };
  }

  return null;
}

export async function GET(request: Request, context: RouteContext) {
  const origin = requestOrigin(request);
  try {
    const { type, key } = await context.params;
    const routeType = type as CrewOgRouteType;
    if (routeType !== "crew" && routeType !== "invite" && routeType !== "cal" && routeType !== "live") {
      return await fallbackBannerResponse(origin);
    }
    const weekParam = new URL(request.url).searchParams.get("week");
    const model = await buildModelForCrew(routeType, decodeSegment(key), weekParam);
    if (!model) return await fallbackBannerResponse(origin);
    const response = await renderCrewOgResponse(model, origin);
    response.headers.set("Cache-Control", CREW_OG_CACHE_CONTROL);
    return response;
  } catch (error) {
    console.error("[og] render", error instanceof Error ? error.message : error);
    return fallbackBannerResponse(origin);
  }
}
