import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { cache } from "react";

import { withCrewAvatarProxyOne, withMemberAvatarProxyOne } from "@/lib/avatar-proxy-server";
import { listMembershipsWithCrew, MAX_CREWS_PER_MEMBER, type SessionMembership } from "@/lib/crew-memberships";
import { CREW_PUBLIC_COLUMNS, MEMBER_SESSION_COLUMNS } from "@/lib/query-columns";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow, CrewRow } from "@/lib/types";

export const SESSION_COOKIE = "crew_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 60; // 60일 (로그인 상태 유지)
const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000; // 슬라이딩 갱신 최소 간격(1시간)
/** 회원 마지막 접속 시각(crew_members.last_active_at) 갱신 최소 간격 — 5분 쓰로틀 */
const MEMBER_ACTIVE_TOUCH_INTERVAL_MS = 5 * 60 * 1000;
/** 현재 보고 있는(전환한) 크루 id — 소속 크루 2개 사이 전환용 쿠키 */
export const ACTIVE_CREW_COOKIE = "crew_active_crew";

export type SessionContext = {
  /** 주 크루(crew_members) 기준 행에 '현재 활성 크루'의 역할·팀·가입상태를 덮어쓴 값 */
  member: CrewMemberRow;
  /** 현재 활성 크루 — NULL 이면 무소속 회원(크루 없이 가입·광장·홈 이용) */
  crew: CrewRow | null;
  /** 내가 가입한 크루 소속 전체 (최대 2개, 주 크루 우선 정렬) */
  memberships: SessionMembership[];
  /** 현재 활성 크루 소속 (없으면 null) */
  activeMembership: SessionMembership | null;
  /** 주 크루(primary) id — crew_members.crew_id 와 동일 */
  primaryCrewId: string | null;
};

/** 승인된 크루 소속만 (홈 카드·크루 전환 등) */
export function approvedMemberships(session: SessionContext | null | undefined): SessionMembership[] {
  if (!session) return [];
  return session.memberships.filter((m) => (m.joinStatus ?? "approved") === "approved");
}

/** 세션 회원이 해당 크루의 승인 소속인지 — 다중 크루에서 '그 크루 기준' 역할·팀이 담긴 회원 행 */
export function sessionMembershipForCrew(
  session: SessionContext | null | undefined,
  crewId: string,
): SessionMembership | null {
  if (!session) return null;
  return session.memberships.find((m) => m.crewId === crewId) ?? null;
}

/** 해당 크루 기준으로 역할·팀·가입상태를 덮어쓴 회원 행 (승인 여부와 무관하게 소속이 있으면 반환) */
export function sessionMemberForCrew(
  session: SessionContext,
  crewId: string,
): { member: CrewMemberRow; membership: SessionMembership } | null {
  const membership = sessionMembershipForCrew(session, crewId);
  if (!membership) return null;
  return {
    membership,
    member: {
      ...session.member,
      crew_id: crewId,
      crew_role: membership.role as CrewMemberRow["crew_role"],
      team_id: membership.teamId,
      join_status: membership.joinStatus as CrewMemberRow["join_status"],
    },
  };
}

export function createSessionToken(): string {
  return randomBytes(24).toString("hex");
}

/**
 * 로그인 상태 유지(remember=true)면 60일 쿠키, 아니면 브라우저를 닫으면 끊기는 세션 쿠키.
 * HttpOnly · SameSite=Lax · Secure(production https) · Path=/.
 */
export function setSessionCookie(response: NextResponse, token: string, remember = true): void {
  const options: Parameters<NextResponse["cookies"]["set"]>[2] = {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  };
  if (remember) options.maxAge = SESSION_MAX_AGE;
  response.cookies.set(SESSION_COOKIE, token, options);
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/** 보고 있는(활성) 크루를 바꾸는 쿠키 — 소속 크루 2개 사이 전환 */
export function setActiveCrewCookie(response: NextResponse, crewId: string): void {
  response.cookies.set(ACTIVE_CREW_COOKIE, crewId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function clearActiveCrewCookie(response: NextResponse): void {
  response.cookies.set(ACTIVE_CREW_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

/**
 * 회원 마지막 접속 시각(last_active_at) 갱신 — 5분 쓰로틀, 응답을 막지 않는 fire-and-forget.
 *  · 이미 5분 안에 갱신됐으면 DB 에 쓰지 않는다(불필요한 쓰기 부하 방지)
 *  · 어떤 실패도 삼킨다 — 접속 기록 갱신이 로그인·인증을 절대 막지 않는다
 */
function touchMemberLastActive(
  db: ReturnType<typeof getDb>,
  memberId: string | null | undefined,
  lastActiveAt: string | null | undefined,
  nowMs: number,
): void {
  if (!memberId) return;
  const prevMs = lastActiveAt ? new Date(lastActiveAt).getTime() : 0;
  if (Number.isFinite(prevMs) && prevMs > 0 && nowMs - prevMs < MEMBER_ACTIVE_TOUCH_INTERVAL_MS) return;
  try {
    void db
      .from("crew_members")
      .update({ last_active_at: new Date(nowMs).toISOString() })
      .eq("id", memberId)
      .then(
        () => undefined,
        () => undefined,
      );
  } catch {
    // 무시 — 접속 기록 갱신 실패가 인증 흐름에 영향을 주지 않는다
  }
}

type SessionRow = {
  token: string;
  member_id: string;
  last_seen_at: string | null;
  expires_at: string;
};

/**
 * 새 로그인 세션 발급 — crew_sessions 에 토큰 행을 추가한다.
 *  · 다른 기기·브라우저의 기존 세션을 덮어쓰지 않는다(다중 로그인 유지).
 *  · 만료는 60일이며 사용할 때마다 슬라이딩 연장된다.
 *  · 세션 테이블을 쓸 수 없을 때만 예전 방식(crew_members.session_token)으로 폴백한다.
 */
export async function issueSession(memberId: string, remember = true): Promise<string> {
  const token = createSessionToken();
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + SESSION_MAX_AGE * 1000).toISOString();
  try {
    const db = getDb();
    const { error } = await db.from("crew_sessions").insert({
      token,
      member_id: memberId,
      remember,
      last_seen_at: nowIso,
      expires_at: expiresIso,
    });
    if (!error) {
      // 로그인 시각 = 마지막 접속 시각 (실패해도 로그인은 그대로 진행)
      touchMemberLastActive(db, memberId, null, now.getTime());
      return token;
    }
    console.error("[auth] issueSession insert", error.message);
  } catch (error) {
    console.error("[auth] issueSession", error instanceof Error ? error.message : error);
  }
  // 폴백: 예전 단일 토큰 컬럼
  try {
    const db = getDb();
    await db.from("crew_members").update({ session_token: token, updated_at: nowIso, last_active_at: nowIso }).eq("id", memberId);
  } catch {
    // 무시 — 쿠키는 내려가지만 세션이 비어 있을 수 있음
  }
  return token;
}

/** 현재 쿠키의 세션을 종료한다 (다른 기기 세션은 유지) */
export async function endCurrentSession(): Promise<void> {
  try {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value;
    if (!token) return;
    const db = getDb();
    await db.from("crew_sessions").delete().eq("token", token);
    // 레거시 폴백 토큰이었다면 그 컬럼도 비운다
    await db.from("crew_members").update({ session_token: null }).eq("session_token", token);
  } catch (error) {
    console.error("[auth] endCurrentSession", error instanceof Error ? error.message : error);
  }
}

async function readActiveCrewCookie(): Promise<string | null> {
  try {
    const jar = await cookies();
    return jar.get(ACTIVE_CREW_COOKIE)?.value?.trim() || null;
  } catch {
    return null;
  }
}

/**
 * 회원 행(+ 주 크루)을 받아 다중 크루 세션 컨텍스트를 만든다.
 *  · crew_memberships 전체를 읽어 '활성 크루'(쿠키 → 주 크루 → 승인 크루 순)를 정하고
 *    member 의 crew_id/crew_role/team_id/join_status 를 그 크루 소속 기준으로 덮어쓴다.
 *  · crew_memberships 가 아직 없는(마이그레이션 전) 경우 예전 단일 크루 방식으로 폴백한다.
 */
async function buildSessionContext(
  rowInput: CrewMemberRow,
  primaryCrew: CrewRow | null,
): Promise<SessionContext> {
  // hot 경로 — avatar_url(base64)을 조회에서 빼고 경량 프록시 주소만 채운다
  const row = ((await withMemberAvatarProxyOne(rowInput)) ?? rowInput) as CrewMemberRow;
  let memberships: SessionMembership[] = [];
  try {
    memberships = await listMembershipsWithCrew(row.id);
  } catch {
    memberships = [];
  }
  if (memberships.length === 0 && row.crew_id) {
    const crew = primaryCrew ?? (await loadCrewById(row.crew_id));
    if (crew) {
      memberships = [
        {
          id: `primary:${row.crew_id}`,
          memberId: row.id,
          crewId: row.crew_id,
          role: row.crew_role ?? "member",
          teamId: row.team_id ?? null,
          joinStatus: row.join_status ?? "approved",
          isPrimary: true,
          isCompetitionCrew: (row.join_status ?? "approved") === "approved",
          joinedAt: row.created_at ?? new Date().toISOString(),
          crew,
        },
      ];
    }
  }
  const cookieCrewId = await readActiveCrewCookie();
  const approved = memberships.filter((m) => (m.joinStatus ?? "approved") === "approved");
  const active =
    (cookieCrewId ? approved.find((m) => m.crewId === cookieCrewId) : undefined) ??
    approved.find((m) => m.isPrimary) ??
    approved[0] ??
    memberships.find((m) => m.isPrimary) ??
    memberships[0] ??
    null;

  if (!active) {
    // 소속 크루 없음(무소속) 또는 승인 대기 중인 미승인 소속만 있는 경우
    if (memberships.length === 0 && row.crew_id && primaryCrew) {
      return {
        member: row,
        crew: primaryCrew,
        memberships: [],
        activeMembership: null,
        primaryCrewId: row.crew_id,
      };
    }
    return { member: row, crew: null, memberships, activeMembership: null, primaryCrewId: row.crew_id ?? null };
  }

  const memberView: CrewMemberRow = {
    ...row,
    crew_id: active.crewId,
    crew_role: active.role as CrewMemberRow["crew_role"],
    team_id: active.teamId,
    join_status: active.joinStatus as CrewMemberRow["join_status"],
  };
  return {
    member: memberView,
    crew: active.crew,
    memberships,
    activeMembership: active,
    primaryCrewId: memberships.find((m) => m.isPrimary)?.crewId ?? row.crew_id ?? null,
  };
}

async function loadCrewById(crewId: string): Promise<CrewRow | null> {
  try {
    const db = getDb();
    const { data } = await db.from("crews").select(CREW_PUBLIC_COLUMNS).eq("id", crewId).maybeSingle();
    return (await withCrewAvatarProxyOne((data as CrewRow | null) ?? null)) as CrewRow | null;
  } catch {
    return null;
  }
}

async function loadMemberAndCrew(memberId: string): Promise<SessionContext | null> {
  const db = getDb();
  // 한 번의 쿼리로 회원 + 주 크루를 함께 읽는다 (FK crew_members.crew_id → crews.id)
  const { data } = await db
    .from("crew_members")
    .select(`${MEMBER_SESSION_COLUMNS}, crews!crew_members_crew_id_fkey(${CREW_PUBLIC_COLUMNS})`)
    .eq("id", memberId)
    .maybeSingle();
  if (!data) return null;
  const { crews, ...memberFields } = data as unknown as CrewMemberRow & { crews?: CrewRow | CrewRow[] | null };
  const row = memberFields as CrewMemberRow;
  const embeddedCrew = (Array.isArray(crews) ? (crews[0] ?? null) : (crews ?? null)) as CrewRow | null;
  const crewRow = (await withCrewAvatarProxyOne(embeddedCrew)) as CrewRow | null;
  return buildSessionContext(row, crewRow);
}

/**
 * 현재 로그인한 크루원과 소속 크루 — crew_sessions(다중 기기) + 레거시 session_token 모두 인정.
 * · React cache()로 같은 요청 안에서 레이아웃 헤더·페이지가 공유한다 (중복 조회 방지).
 */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  try {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value?.trim();
    if (!token) return null;
    const db = getDb();

    // 1) 새 세션 테이블 — 세션 + 회원 + 소속 크루를 한 번의 조회로 함께 읽는다
    const { data: sessionData, error: sessionError } = await db
      .from("crew_sessions")
      .select(
        `token, member_id, last_seen_at, expires_at, crew_members(${MEMBER_SESSION_COLUMNS}, crews!crew_members_crew_id_fkey(${CREW_PUBLIC_COLUMNS}))`,
      )
      .eq("token", token)
      .maybeSingle();

    if (!sessionError && sessionData) {
      const session = sessionData as unknown as SessionRow & {
        crew_members?: (CrewMemberRow & { crews?: CrewRow | CrewRow[] | null }) | null;
      };
      const expiresMs = new Date(session.expires_at).getTime();
      const nowMs = Date.now();
      if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
        await db.from("crew_sessions").delete().eq("token", token);
        return null;
      }
      // 슬라이딩 연장 (1시간에 한 번만 갱신) — 응답을 막지 않도록 비동기로 보낸다
      const lastSeenMs = session.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
      if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs > SESSION_TOUCH_INTERVAL_MS) {
        void db
          .from("crew_sessions")
          .update({
            last_seen_at: new Date(nowMs).toISOString(),
            expires_at: new Date(nowMs + SESSION_MAX_AGE * 1000).toISOString(),
          })
          .eq("token", token)
          .then(
            () => undefined,
            () => undefined,
          );
      }
      const joinedRaw = session.crew_members ?? null;
      const joined = Array.isArray(joinedRaw) ? (joinedRaw[0] ?? null) : joinedRaw;
      if (!joined) return loadMemberAndCrew(session.member_id);
      touchMemberLastActive(db, joined.id, joined.last_active_at, nowMs);
      const { crews: embeddedCrews, ...memberFields } = joined;
      const row = memberFields as CrewMemberRow;
      const embeddedCrewRow = (Array.isArray(embeddedCrews) ? (embeddedCrews[0] ?? null) : (embeddedCrews ?? null)) as
        | CrewRow
        | null;
      const crewRow = (await withCrewAvatarProxyOne(embeddedCrewRow)) as CrewRow | null;
      return buildSessionContext(row, crewRow);
    }

    if (sessionError) {
      // 세션 테이블이 아직 없을 때 → 레거시 컬럼만 확인
      const { data: legacy } = await db
        .from("crew_members")
        .select(MEMBER_SESSION_COLUMNS)
        .eq("session_token", token)
        .maybeSingle();
      if (!legacy) return null;
      const row = legacy as unknown as CrewMemberRow;
      touchMemberLastActive(db, row.id, row.last_active_at, Date.now());
      const crew = row.crew_id ? await loadCrewById(row.crew_id) : null;
      return buildSessionContext(row, crew);
    }

    // 2) 레거시 쿠키(crew_members.session_token) → 세션 테이블로 승격
    const { data: legacy } = await db
      .from("crew_members")
      .select(MEMBER_SESSION_COLUMNS)
      .eq("session_token", token)
      .maybeSingle();
    if (!legacy) return null;
    const row = legacy as unknown as CrewMemberRow;
    const now = new Date();
    touchMemberLastActive(db, row.id, row.last_active_at, now.getTime());
    await db
      .from("crew_sessions")
      .upsert(
        {
          token,
          member_id: row.id,
          remember: true,
          last_seen_at: now.toISOString(),
          expires_at: new Date(now.getTime() + SESSION_MAX_AGE * 1000).toISOString(),
        },
        { onConflict: "token", ignoreDuplicates: true },
      );
    const crew = row.crew_id ? await loadCrewById(row.crew_id) : null;
    return buildSessionContext(row, crew);
  } catch {
    return null;
  }
});

export type ManagedCrewContext = {
  crew: CrewRow;
  member: CrewMemberRow;
  membership: SessionMembership | null;
  /** 소속이 아닌 크루를 플랫폼 총관리자 권한으로 관리 중인지 */
  viaPlatformAdmin: boolean;
};

/**
 * 요청 본문·쿼리의 crewId(없으면 현재 활성 크루)를 기준으로 '관리 대상 크루'를 해석한다.
 *  · 그 크루의 소속이면 그 크루 기준 역할·팀이 담긴 member 를 돌려준다(기존 동작 그대로).
 *  · 소속이 아니어도 플랫폼 총관리자(platform_role === 'admin')면 DB에서 크루를 직접 읽어 열어 준다.
 *    이때 member.crew_role 은 'member' 로 두고, 각 API 가 isPlatformAdmin(member) 로 권한을 판정한다.
 */
export async function resolveManagedCrew(
  session: SessionContext,
  requestedCrewId?: string | null,
): Promise<ManagedCrewContext | null> {
  const wanted = (requestedCrewId ?? "").trim();
  if (!wanted || wanted === session.crew?.id) {
    if (!session.crew) return null;
    return {
      crew: session.crew,
      member: session.member,
      membership: session.activeMembership,
      viaPlatformAdmin: false,
    };
  }
  const scoped = sessionMemberForCrew(session, wanted);
  if (scoped) {
    return {
      crew: scoped.membership.crew,
      member: scoped.member,
      membership: scoped.membership,
      viaPlatformAdmin: false,
    };
  }
  if (!isPlatformAdmin(session.member)) return null;
  const crew = await loadCrewById(wanted);
  if (!crew) return null;
  return {
    crew,
    member: {
      ...session.member,
      crew_id: crew.id,
      crew_role: "member",
      team_id: null,
      join_status: "approved",
    },
    membership: null,
    viaPlatformAdmin: true,
  };
}

export function isCrewAdmin(member: CrewMemberRow | null | undefined): boolean {
  return Boolean(member && (member.crew_role === "owner" || member.crew_role === "manager"));
}

export function isPlatformAdmin(member: CrewMemberRow | null | undefined): boolean {
  return Boolean(member && member.platform_role === "admin");
}

/**
 * 크루 운영 권한 — 크루장·운영진 또는 플랫폼 총관리자.
 *  · 플랫폼 총관리자는 크루 역할과 무관하게 모든 크루를 관리할 수 있다("나는 총관리자잖아")
 *  · 화면의 관리 버튼·API 권한 판정이 모두 이 기준을 쓴다
 */
export function isCrewManagerOrAdmin(member: CrewMemberRow | null | undefined): boolean {
  return isCrewAdmin(member) || isPlatformAdmin(member);
}

/**
 * 페이지용 — 그 크루의 승인 크루원이 아니어도 플랫폼 총관리자면 그 크루 기준 뷰어로 들어올 수 있다.
 *  · resolveManagedCrew(API)와 같은 기준: crew_id = 그 크루 · crew_role "member" · platform_role "admin" 유지
 *  · 승인 크루원이 아니면 null (일반 회원은 기존처럼 차단)
 */
export function platformAdminViewerForCrew(
  session: SessionContext | null | undefined,
  crewId: string,
): CrewMemberRow | null {
  if (!session || !crewId || !isPlatformAdmin(session.member)) return null;
  return { ...session.member, crew_id: crewId, crew_role: "member", team_id: null, join_status: "approved" };
}

/** 가입 승인까지 끝난 정식 크루원인가 (pending/rejected 는 크루 내부 접근 불가) */
export function isApprovedMember(member: CrewMemberRow | null | undefined): boolean {
  return Boolean(member && (member.join_status ?? "approved") === "approved");
}

/**
 * 개설 승인 대기(pending) 크루 회원 — 정식 승인(10명 도달) 전까지 /home·/account 외 메뉴 잠금.
 * 플랫폼 총관리자와 이미 approved 된 기존 크루는 영향 없음.
 */
export function isPendingCrewMember(
  session: { member: CrewMemberRow; crew: CrewRow | null } | null | undefined,
): boolean {
  if (!session?.crew) return false;
  if (isPlatformAdmin(session.member)) return false;
  return (session.crew.approval_status ?? "approved") !== "approved";
}

/**
 * 새 크루를 더 만들 수 있는지 — /api/crew/create 의 서버 제한과 같은 기준.
 *  · 최대 2개(승인+대기 합계 크루 수 crewCount) 미만
 *  · 개설 승인 대기(pending) 크루 회원 아님 · 가입 승인 대기 중인 소속 없음
 */
export function canCreateCrewNow(
  session: { member: CrewMemberRow; crew: CrewRow | null; memberships?: SessionMembership[] } | null | undefined,
  crewCount: number,
): boolean {
  if (!session?.member) return false;
  if (isPendingCrewMember(session)) return false;
  if ((session.memberships ?? []).some((m) => (m.joinStatus ?? "approved") === "pending")) return false;
  return crewCount < MAX_CREWS_PER_MEMBER;
}
