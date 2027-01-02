import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember, str } from "@/lib/api";
import { isCrewAdmin, isPlatformAdmin } from "@/lib/auth";
import {
  ensureCrewCalendarShare,
  getCrewCalendarShare,
  isCrewCalendarShareExplicitlyOff,
  revokeCrewCalendarShare,
  setCrewCalendarRsvpEnabled,
} from "@/lib/crew-calendar-share";

export const dynamic = "force-dynamic";

/**
 * 크루방 캘린더 공개 공유 링크 (로그인 없이 보기)
 *  · POST   /api/crew/calendar-share  { crewId }
 *      → 해당 크루 승인 크루원 누구나 · 공유 토큰이 없으면 새로 만들고 { share: { token, path } } 반환
 *  · DELETE /api/crew/calendar-share  { crewId }
 *      → 크루장·운영진·플랫폼 관리자만 · 토큰 삭제(공유 끄기, 기존 링크 즉시 무효)
 *  · GET    /api/crew/calendar-share?crewId=...
 *      → 현재 공유 상태 { enabled, share }
 *  · PATCH  /api/crew/calendar-share  { crewId, rsvpEnabled }
 *      → 크루장·운영진·플랫폼 관리자만 · 공개 캘린더 비로그인 참여 체크 받기 켜기/끄기
 */

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const url = new URL(request.url);
  const crewId = (url.searchParams.get("crewId") ?? "").trim();
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 캘린더를 공유할 수 있습니다.", 403);
  // 공개 캘린더는 기본 항상 ON — 명시적으로 OFF 저장된 크루만 enabled:false (명시 OFF 여도 토큰 행은 남아 있을 수 있다)
  const share = await getCrewCalendarShare(crewId);
  const explicitlyOff = await isCrewCalendarShareExplicitlyOff(crewId);
  return jsonOk({ enabled: Boolean(share) && !explicitlyOff, share });
}

export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 캘린더를 공유할 수 있습니다.", 403);

  const share = await ensureCrewCalendarShare(crewId, member.id);
  if (!share) {
    return jsonError("캘린더 공유 링크를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  revalidatePath(`/crews/${crewId}/calendar`);
  return jsonOk({ enabled: true, share });
}

export async function PATCH(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 캘린더 공유를 관리할 수 있습니다.", 403);
  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장·운영진만 참여 체크 설정을 바꿀 수 있습니다.", 403);
  }
  const rsvpEnabled = body.rsvpEnabled === true;
  const share = await setCrewCalendarRsvpEnabled(crewId, rsvpEnabled);
  if (share === "not_found") {
    return jsonError("먼저 🔗 링크 복사로 공개 캘린더 링크를 만들어 주세요.", 404);
  }
  if (!share) {
    return jsonError("참여 체크 설정을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  revalidatePath(`/crews/${crewId}/calendar`);
  return jsonOk({ enabled: true, share });
}

export async function DELETE(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 캘린더 공유를 관리할 수 있습니다.", 403);
  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장·운영진만 캘린더 공유를 끌 수 있습니다.", 403);
  }

  const ok = await revokeCrewCalendarShare(crewId);
  if (!ok) {
    return jsonError("캘린더 공유를 끄지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  revalidatePath(`/crews/${crewId}/calendar`);
  return jsonOk({ enabled: false, share: null });
}
