import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { isPlatformAdmin } from "@/lib/auth";
import type { QuickMemberUpdateInput } from "@/lib/admin-quick-access";
import { applyQuickMemberUpdate, deleteQuickMember, loadQuickMemberDetail } from "@/lib/admin-quick-access-server";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function inputFromBody(body: Record<string, unknown>): QuickMemberUpdateInput {
  const input: QuickMemberUpdateInput = {};
  const stringKeys: Array<keyof QuickMemberUpdateInput> = [
    "name",
    "phone",
    "email",
    "address",
    "bio",
    "pb5k",
    "pb10k",
    "pbHalf",
    "pbFull",
    "crewRole",
    "joinStatus",
  ];
  for (const key of stringKeys) {
    if (body[key] !== undefined) input[key] = str(body[key]);
  }
  return input;
}

/** 회원 상세 — 기본 정보 · 소속 크루 · 가민 연동 · 누적/이번 달 km · 최근 기록 (플랫폼 관리자 전용) */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 볼 수 있습니다.", 403);
  }
  const { id } = await params;
  const memberId = str(id);
  if (!memberId) return jsonError("회원을 선택해 주세요.", 400);
  try {
    const detail = await loadQuickMemberDetail(getDb(), memberId);
    if (!detail) return jsonError("회원을 찾을 수 없습니다.", 404);
    // viewerId — 현재 로그인한 관리자 본인 id(회원 상세의 「계정 삭제」 가 본인 계정을 UI 에서도 막도록)
    return jsonOk({ detail, viewerId: auth.session.member.id });
  } catch (error) {
    console.error("[admin/quick-access/members/:id] GET", error instanceof Error ? error.message : error);
    return jsonError("회원 정보를 불러오지 못했습니다.", 500);
  }
}

/** 회원 정보 인라인 수정 — 이름·전화번호·이메일·주소·소개·PB·크루 역할(운영진↔크루원)·가입 상태 (플랫폼 관리자 전용) */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 회원 정보를 수정할 수 있습니다.", 403);
  }
  const { id } = await params;
  const memberId = str(id);
  if (!memberId) return jsonError("회원을 선택해 주세요.", 400);

  const body = await readJsonBody(request);
  const input = inputFromBody(body);
  try {
    const result = await applyQuickMemberUpdate(getDb(), memberId, input, auth.session.member.id);
    if (!result.ok) return jsonError(result.error, result.status);
    revalidatePath("/admin");
    revalidatePath("/", "layout");
    return jsonOk({ detail: result.detail });
  } catch (error) {
    console.error("[admin/quick-access/members/:id] PATCH", error instanceof Error ? error.message : error);
    return jsonError("회원 정보를 저장하지 못했습니다.", 500);
  }
}

/**
 * 회원 계정 영구 삭제 — 플랫폼 관리자 전용.
 *  · 본인 계정 · platform_admin 계정은 거부(validateQuickMemberDelete)
 *  · 제약 충돌 자식(crew_invite_events signup 행)만 먼저 정리한 뒤 crew_members 행 삭제
 *    (나머지 자식·참조는 DB ON DELETE CASCADE / SET NULL 이 함께 정리)
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isPlatformAdmin(auth.session.member)) {
    return jsonError("플랫폼 관리자만 회원 계정을 삭제할 수 있습니다.", 403);
  }
  const { id } = await params;
  const memberId = str(id);
  if (!memberId) return jsonError("회원을 선택해 주세요.", 400);
  try {
    const result = await deleteQuickMember(getDb(), memberId, auth.session.member.id);
    if (!result.ok) return jsonError(result.error, result.status);
    revalidatePath("/admin");
    revalidatePath("/", "layout");
    return jsonOk({ deleted: true, memberId, memberName: result.memberName });
  } catch (error) {
    console.error("[admin/quick-access/members/:id] DELETE", error instanceof Error ? error.message : error);
    return jsonError("계정을 삭제하지 못했습니다.", 500);
  }
}
