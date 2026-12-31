import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { resolveCrewCalendarShareByToken } from "@/lib/crew-calendar-share";
import {
  GUEST_KEY_HEADER,
  isGuestKeyFormat,
  isRsvpTargetType,
  normalizeNicknameKey,
  rsvpWeekRange,
  validateRsvpNickname,
} from "@/lib/crew-rsvp";
import { hashGuestKey, loadPublicRsvpWeek, verifyRsvpTarget } from "@/lib/crew-rsvp-server";
import { parseCountryCookie, todayDateKeyForCountry } from "@/lib/i18n/countries";
import { isDateKey } from "@/lib/kst";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 같은 기기(guestKey)가 10분 동안 남길 수 있는 참여 체크 상한 — 도배 방지 */
const GUEST_WINDOW_LIMIT = 20;
const GUEST_WINDOW_MS = 10 * 60_000;

function guestKeyFrom(request: Request): string | null {
  const raw = request.headers.get(GUEST_KEY_HEADER) ?? "";
  return isGuestKeyFormat(raw) ? raw : null;
}

function noStore(data: Record<string, unknown>, status = 200): Response {
  const response = jsonOk(data, status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/** 🌐 방문자 국가 쿠키(crewone_country) 기준 오늘 날짜 — SG/MY/PH 는 UTC+8, 없으면 KST 그대로 */
function todayKeyForRequest(request: Request): string {
  return todayDateKeyForCountry(parseCountryCookie(request.headers.get("cookie")));
}

/**
 * 공개 캘린더(/cal/{token}) 비로그인 간편 참여 체크(RSVP)
 *  · GET    /api/public/calendar/{token}/rsvps
 *      → 이번 주(오늘~+6일) 정기런·크루 일정 + 참여 체크 명단(닉네임만, count)
 *        · 헤더 x-crewone-guest-key 로 요청하면 내가 남긴 항목에 owned:true
 *  · POST   /api/public/calendar/{token}/rsvps  { targetType: 'event'|'regular', targetId, occurrenceDate, nickname }
 *      → 이름(닉네임)만으로 참여 체크 등록 · 같은 일정·날짜에 같은 닉네임은 409
 *  · DELETE /api/public/calendar/{token}/rsvps  { id }
 *      → 이 브라우저(guestKey)가 남긴 참여 체크만 취소
 *  · 레이트 리밋(IP당 20회/분) + 기기당 10분 20건 상한 + 중복 방지(유니크 인덱스)
 *  · 전화번호·이메일 등 개인정보는 받지도 내려 주지도 않는다
 */
export async function GET(request: Request, { params }: RouteContext) {
  const { token } = await params;
  const found = await resolveCrewCalendarShareByToken(token);
  if (!found) return jsonError("공유 링크를 찾을 수 없습니다. 링크가 만료되었거나 공유가 꺼졌어요.", 404);
  const guestKey = guestKeyFrom(request);
  const week = await loadPublicRsvpWeek(found.crew, found.share, {
    guestKeyHash: guestKey ? hashGuestKey(guestKey) : null,
    todayKey: todayKeyForRequest(request),
  });
  return noStore({ ...week });
}

export async function POST(request: Request, { params }: RouteContext) {
  const limited = await enforceRateLimit(request, "public:rsvp");
  if (limited) return limited;

  const { token } = await params;
  const found = await resolveCrewCalendarShareByToken(token);
  if (!found) return jsonError("공유 링크를 찾을 수 없습니다. 링크가 만료되었거나 공유가 꺼졌어요.", 404);
  if (!found.share.rsvpEnabled) {
    return jsonError("지금은 이 크루가 참여 체크를 받지 않고 있어요.", 403);
  }

  const guestKey = guestKeyFrom(request);
  if (!guestKey) {
    return jsonError("참여 확인 키가 없어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.", 400);
  }

  const body = await readJsonBody(request);
  const targetType = str(body.targetType);
  const targetId = str(body.targetId);
  const occurrenceDate = str(body.occurrenceDate);
  if (!isRsvpTargetType(targetType) || !UUID_RE.test(targetId) || !isDateKey(occurrenceDate)) {
    return jsonError("참여 체크할 일정을 확인해 주세요.", 400);
  }
  const range = rsvpWeekRange(todayKeyForRequest(request));
  if (occurrenceDate < range.from || occurrenceDate > range.to) {
    return jsonError("이번 주 일정에만 참여 체크를 남길 수 있어요.", 400);
  }

  const nick = validateRsvpNickname(body.nickname);
  if (!nick.ok) return jsonError(nick.error, 400);

  const target = await verifyRsvpTarget(found.crew.id, targetType, targetId, occurrenceDate);
  if (!target.ok) return jsonError(target.error, target.status);

  const db = getDb();
  const guestKeyHash = hashGuestKey(guestKey);

  // 같은 기기가 짧은 시간에 참여 체크를 너무 많이 남기지 않도록
  const recentRes = await db
    .from("crew_event_rsvps")
    .select("id", { count: "exact", head: true })
    .eq("crew_id", found.crew.id)
    .eq("guest_key_hash", guestKeyHash)
    .gte("created_at", new Date(Date.now() - GUEST_WINDOW_MS).toISOString());
  if ((recentRes.count ?? 0) >= GUEST_WINDOW_LIMIT) {
    return jsonError("참여 체크를 너무 많이 남겼어요. 잠시 후 다시 시도해 주세요.", 429);
  }

  const { error } = await db.from("crew_event_rsvps").insert({
    crew_id: found.crew.id,
    target_type: targetType,
    event_id: targetType === "event" ? targetId : null,
    training_day_id: targetType === "regular" ? targetId : null,
    occurrence_date: occurrenceDate,
    nickname: nick.value,
    nickname_key: normalizeNicknameKey(nick.value),
    guest_key_hash: guestKeyHash,
  });
  if (error) {
    if (error.code === "23505") {
      return jsonError(`이미 같은 이름(${nick.value})으로 참여 체크를 남겼어요.`, 409);
    }
    console.error("[public/rsvp] insert", error.message);
    return jsonError("참여 체크를 남기지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
  }

  const week = await loadPublicRsvpWeek(found.crew, found.share, {
    guestKeyHash,
    todayKey: todayKeyForRequest(request),
  });
  return noStore({ ...week }, 201);
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const limited = await enforceRateLimit(request, "public:rsvp");
  if (limited) return limited;

  const { token } = await params;
  const found = await resolveCrewCalendarShareByToken(token);
  if (!found) return jsonError("공유 링크를 찾을 수 없습니다. 링크가 만료되었거나 공유가 꺼졌어요.", 404);

  const guestKey = guestKeyFrom(request);
  if (!guestKey) {
    return jsonError("참여 확인 키가 없어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.", 400);
  }

  const body = await readJsonBody(request);
  const id = str(body.id);
  if (!UUID_RE.test(id)) return jsonError("취소할 참여 체크를 찾을 수 없어요.", 400);

  const db = getDb();
  const { data: row } = await db
    .from("crew_event_rsvps")
    .select("id, guest_key_hash")
    .eq("id", id)
    .eq("crew_id", found.crew.id)
    .maybeSingle();
  if (!row) return jsonError("이미 취소되었거나 찾을 수 없는 참여 체크예요.", 404);
  if ((row as { guest_key_hash: string }).guest_key_hash !== hashGuestKey(guestKey)) {
    return jsonError("이 브라우저에서 남긴 참여 체크만 취소할 수 있어요.", 403);
  }

  const { error } = await db.from("crew_event_rsvps").delete().eq("id", id).eq("crew_id", found.crew.id);
  if (error) {
    console.error("[public/rsvp] delete", error.message);
    return jsonError("참여 체크를 취소하지 못했어요. 잠시 후 다시 시도해 주세요.", 500);
  }

  const week = await loadPublicRsvpWeek(found.crew, found.share, {
    guestKeyHash: hashGuestKey(guestKey),
    todayKey: todayKeyForRequest(request),
  });
  return noStore({ ...week });
}
