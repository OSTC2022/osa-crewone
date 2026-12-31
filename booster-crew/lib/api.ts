import { NextResponse } from "next/server";

import { getSession, platformAdminViewerForCrew, sessionMemberForCrew, type SessionContext } from "@/lib/auth";
import type { CrewMemberRow } from "@/lib/types";

export function jsonOk(data: Record<string, unknown> = {}, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status });
}

export function jsonError(error: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}

export async function requireSession(): Promise<
  { session: SessionContext; error: null } | { session: null; error: NextResponse }
> {
  const session = await getSession();
  if (!session) {
    return { session: null, error: jsonError("로그인이 필요합니다.", 401) };
  }
  return { session, error: null };
}

export function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 다중 크루 공통 헬퍼 — 세션 회원이 해당 크루의 승인 크루원이면
 * 그 크루 기준(crew_id/crew_role/team_id/join_status)으로 덮어쓴 회원 행을 돌려준다. 아니면 null.
 */
export function scopedApprovedMember(session: SessionContext, crewId: string): CrewMemberRow | null {
  if (!crewId) return null;
  const scoped = sessionMemberForCrew(session, crewId);
  if (scoped && (scoped.membership.joinStatus ?? "approved") === "approved") return scoped.member;
  // 플랫폼 총관리자는 소속이 아닌 크루도 승인 크루원 기준으로 쓸 수 있다 (resolveManagedCrew 와 같은 기준)
  return platformAdminViewerForCrew(session, crewId);
}

export function num(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
