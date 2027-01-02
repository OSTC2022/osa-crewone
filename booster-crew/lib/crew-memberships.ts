import { cache } from "react";

import { parseCardCustomization } from "@/lib/card-custom";
import { resolveMemberAvatarUrls, withCrewAvatarProxy, withMemberAvatarProxy } from "@/lib/avatar-proxy-server";
import {
  MAX_CREWS_ERROR,
  MAX_CREWS_PER_MEMBER,
  countMemberCrewSlots,
  evaluateCrewApproval,
} from "@/lib/crew-limit";
import { CREW_PUBLIC_COLUMNS, MEMBER_PUBLIC_COLUMNS } from "@/lib/query-columns";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow, CrewRow } from "@/lib/types";

export { MAX_CREWS_ERROR, MAX_CREWS_ERROR_EN, MAX_CREWS_PER_MEMBER } from "@/lib/crew-limit";

export type CrewMembershipRow = {
  id: string;
  member_id: string;
  crew_id: string;
  role: string;
  team_id: string | null;
  join_status: string;
  is_primary: boolean;
  is_competition_crew: boolean;
  joined_at: string;
  created_at: string;
  updated_at: string;
};

export type SessionMembership = {
  id: string;
  memberId: string;
  crewId: string;
  role: string;
  teamId: string | null;
  joinStatus: string;
  isPrimary: boolean;
  isCompetitionCrew: boolean;
  joinedAt: string;
  crew: CrewRow;
};

export type MembershipMemberRow = Pick<CrewMemberRow, "id" | "crew_id" | "name" | "team_id" | "pb_full"> & {
  crew_role?: string;
  avatar_url?: string | null;
  /** 개인 원형 프로필 테두리 프리셋 id (lib/avatar-frames.ts) */
  avatarFrame?: string | null;
};

export function isMissingMembershipTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return e.code === "42P01" || /crew_memberships/i.test(e.message ?? "") && /does not exist/i.test(e.message ?? "");
}

function unwrapCrew(raw: unknown): CrewRow | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return (raw[0] as CrewRow | undefined) ?? null;
  return raw as CrewRow;
}

export async function listMembershipsForMember(memberId: string): Promise<CrewMembershipRow[]> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_memberships")
    .select("*")
    .eq("member_id", memberId)
    .order("is_primary", { ascending: false })
    .order("joined_at", { ascending: true });
  if (error) {
    if (!isMissingMembershipTableError(error)) {
      console.error("[memberships] listMembershipsForMember", error.message);
    }
    return [];
  }
  return (data as CrewMembershipRow[] | null) ?? [];
}

async function loadMembershipsWithCrew(memberId: string): Promise<SessionMembership[]> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_memberships")
    .select(`id, member_id, crew_id, role, team_id, join_status, is_primary, is_competition_crew, joined_at, created_at, updated_at, crew:crews(${CREW_PUBLIC_COLUMNS})`)
    .eq("member_id", memberId)
    .order("is_primary", { ascending: false })
    .order("joined_at", { ascending: true });
  if (error || !data) {
    if (error && !isMissingMembershipTableError(error)) {
      console.error("[memberships] listMembershipsWithCrew", error.message);
    }
    return [];
  }
  // crews 행은 avatar_url(base64) 없이 읽었으므로 경량 프록시 주소를 채운다
  const crewRows = (data as (CrewMembershipRow & { crew?: unknown })[])
    .map((raw) => unwrapCrew(raw.crew))
    .filter((c): c is CrewRow => Boolean(c));
  const proxiedCrews = await withCrewAvatarProxy(crewRows);
  const proxiedById = new Map(proxiedCrews.map((c) => [c.id, c]));
  const out: SessionMembership[] = [];
  for (const raw of data as (CrewMembershipRow & { crew?: unknown })[]) {
    const rawCrew = unwrapCrew(raw.crew);
    const crew = rawCrew ? proxiedById.get(rawCrew.id) ?? rawCrew : null;
    if (!crew) continue;
    out.push({
      id: raw.id,
      memberId: raw.member_id,
      crewId: raw.crew_id,
      role: raw.role ?? "member",
      teamId: raw.team_id ?? null,
      joinStatus: raw.join_status ?? "approved",
      isPrimary: Boolean(raw.is_primary),
      isCompetitionCrew: Boolean(raw.is_competition_crew),
      joinedAt: raw.joined_at,
      crew,
    });
  }
  return out;
}

/** 요청(React render) 안에서 같은 회원 소속 조회를 공유한다 */
export const listMembershipsWithCrew = cache(loadMembershipsWithCrew);

export async function getCrewMembership(memberId: string, crewId: string): Promise<CrewMembershipRow | null> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_memberships")
    .select("*")
    .eq("member_id", memberId)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (error) {
    if (isMissingMembershipTableError(error)) {
      // 폴백: 마이그레이션 전에는 crew_members.crew_id 가 유일한 소속 정보
      const { data: m } = await db
        .from("crew_members")
        .select("id, crew_id, crew_role, team_id, join_status, created_at")
        .eq("id", memberId)
        .eq("crew_id", crewId)
        .maybeSingle();
      if (!m) return null;
      const row = m as Pick<CrewMemberRow, "id" | "crew_id" | "crew_role" | "team_id" | "join_status" | "created_at">;
      return {
        id: row.id,
        member_id: row.id,
        crew_id: row.crew_id,
        role: row.crew_role ?? "member",
        team_id: row.team_id ?? null,
        join_status: row.join_status ?? "approved",
        is_primary: true,
        is_competition_crew: (row.join_status ?? "approved") === "approved",
        joined_at: row.created_at,
        created_at: row.created_at,
        updated_at: row.created_at,
      };
    }
    console.error("[memberships] getCrewMembership", error.message);
    return null;
  }
  return (data as CrewMembershipRow | null) ?? null;
}

export async function isApprovedMemberOfCrew(memberId: string, crewId: string): Promise<boolean> {
  const membership = await getCrewMembership(memberId, crewId);
  return Boolean(membership && (membership.join_status ?? "approved") === "approved");
}

/** 크루 내 역할(승인 회원만) — owner | manager | member | null */
export async function getCrewRoleOfMember(memberId: string, crewId: string): Promise<string | null> {
  const membership = await getCrewMembership(memberId, crewId);
  if (!membership || (membership.join_status ?? "approved") !== "approved") return null;
  return membership.role ?? "member";
}

/**
 * 크루의 승인 크루원 전체 — crew_memberships 기준(다중 크루) + 계정 프로필(crew_members) 결합.
 * 각 행의 crew_id/crew_role/team_id/join_status 는 '이 크루에서의' 소속 정보로 덮어쓴다.
 */
async function loadCrewApprovedMembers(crewId: string): Promise<CrewMemberRow[]> {
  const db = getDb();
  const { data: msData, error: msError } = await db
    .from("crew_memberships")
    .select("member_id, role, team_id, join_status, joined_at")
    .eq("crew_id", crewId)
    .eq("join_status", "approved");
  if (msError || !msData) {
    if (msError && !isMissingMembershipTableError(msError)) {
      console.error("[memberships] getCrewApprovedMembers", msError.message);
    }
    if (msError && !isMissingMembershipTableError(msError)) return [];
    // 폴백(마이그레이션 전)
    const { data } = await db
      .from("crew_members")
      .select(MEMBER_PUBLIC_COLUMNS)
      .eq("crew_id", crewId)
      .eq("join_status", "approved")
      .order("created_at", { ascending: true });
    return withMemberAvatarProxy((data as CrewMemberRow[] | null) ?? []);
  }
  const msRows = msData as { member_id: string; role: string; team_id: string | null; joined_at: string }[];
  if (msRows.length === 0) return [];
  const msByMember = new Map(msRows.map((m) => [m.member_id, m]));
  const { data: memberData, error: memberError } = await db
    .from("crew_members")
    .select(MEMBER_PUBLIC_COLUMNS)
    .in("id", msRows.map((m) => m.member_id))
    .order("created_at", { ascending: true });
  if (memberError) {
    console.error("[memberships] getCrewApprovedMembers members", memberError.message);
    return [];
  }
  const rows = await withMemberAvatarProxy((memberData as unknown as CrewMemberRow[] | null) ?? []);
  return rows.map((row) => {
    const ms = msByMember.get(row.id);
    if (!ms) return row;
    return {
      ...row,
      crew_id: crewId,
      crew_role: (ms.role ?? "member") as CrewMemberRow["crew_role"],
      team_id: ms.team_id ?? null,
      join_status: "approved",
    };
  });
}

/** 크루방·홈·레이아웃이 같은 요청 안에서 여러 번 불러도 한 번만 조회한다 */
export const getCrewApprovedMembers = cache(loadCrewApprovedMembers);

/** 전체 크루의 승인 소속(멤버십) 쌍 — 디렉터리·대항전·뱃지 집계용 (회원이 2개 크루면 두 크루 모두 포함) */
export async function getAllApprovedMemberships(): Promise<MembershipMemberRow[]> {
  const db = getDb();
  const { data: msData, error } = await db
    .from("crew_memberships")
    .select("member_id, crew_id, role, team_id")
    .eq("join_status", "approved");
  if (error) {
    if (!isMissingMembershipTableError(error)) {
      console.error("[memberships] getAllApprovedMemberships", error.message);
    }
    const { data } = await db
      .from("crew_members")
      .select("id, crew_id, name, team_id, pb_full, crew_role, card_customization")
      .eq("join_status", "approved");
    const fallbackRows = await withMemberAvatarProxy(
      (data as (MembershipMemberRow & { card_customization?: unknown })[] | null) ?? [],
    );
    return fallbackRows.map((m) => ({
      ...m,
      avatarFrame: parseCardCustomization(m.card_customization).avatarFrame,
    }));
  }
  const rows = (msData as { member_id: string; crew_id: string; role: string; team_id: string | null }[]) ?? [];
  if (rows.length === 0) return [];
  const memberIds = [...new Set(rows.map((r) => r.member_id))];
  const { data: memData } = await db
    .from("crew_members")
    .select("id, name, pb_full, card_customization")
    .in("id", memberIds);
  const avatarUrls = await resolveMemberAvatarUrls(memberIds);
  const byId = new Map(
    (
      (memData as
        | { id: string; name: string; pb_full: string | null; card_customization?: unknown }[]
        | null) ?? []
    ).map((m) => [m.id, m]),
  );
  const out: MembershipMemberRow[] = [];
  for (const r of rows) {
    const m = byId.get(r.member_id);
    if (!m) continue;
    out.push({
      id: m.id,
      crew_id: r.crew_id,
      name: m.name,
      team_id: r.team_id ?? null,
      pb_full: m.pb_full ?? null,
      crew_role: r.role ?? "member",
      avatar_url: avatarUrls.get(m.id) ?? null,
      avatarFrame: parseCardCustomization(m.card_customization).avatarFrame,
    });
  }
  return out;
}

/** 승인+대기 합계 크루 수 (대기 중인 가입 신청 포함 · 가입 신청·개설 슬롯 계산용) */
async function loadMemberCrewCount(memberId: string): Promise<number> {
  const db = getDb();
  const memberships = await listMembershipsForMember(memberId);
  const { data: apps, error } = await db
    .from("crew_join_applications")
    .select("crew_id")
    .eq("member_id", memberId)
    .eq("status", "pending");
  const pendingCrewIds = error
    ? []
    : ((apps as { crew_id: string }[] | null) ?? []).map((app) => app.crew_id);
  return countMemberCrewSlots(memberships, pendingCrewIds);
}

/** 헤더·페이지가 같은 요청 안에서 함께 불러도 한 번만 조회한다 */
export const countMemberCrews = cache(loadMemberCrewCount);

/** 크루의 승인 크루원 수 (멤버십 기준) */
export async function countApprovedCrewMembers(crewId: string): Promise<number> {
  const db = getDb();
  const { count, error } = await db
    .from("crew_memberships")
    .select("id", { count: "exact", head: true })
    .eq("crew_id", crewId)
    .eq("join_status", "approved");
  if (error) {
    if (isMissingMembershipTableError(error)) {
      const { count: oldCount } = await db
        .from("crew_members")
        .select("id", { count: "exact", head: true })
        .eq("crew_id", crewId)
        .eq("join_status", "approved");
      return oldCount ?? 0;
    }
    return 0;
  }
  return count ?? 0;
}

export type AddMembershipInput = {
  memberId: string;
  crewId: string;
  role?: string;
  teamId?: string | null;
  joinStatus?: string;
  makePrimary?: boolean;
  makeCompetition?: boolean;
};

/** 새 크루 소속 추가 — 주 크루/대항전 대표 크루가 비어 있으면 자동 지정 */
export async function addCrewMembership(
  input: AddMembershipInput,
): Promise<{ ok: true; membership: CrewMembershipRow; created: boolean } | { ok: false; error: string; limitReached?: boolean }> {
  const db = getDb();
  const memberId = input.memberId;
  const crewId = input.crewId;
  const joinStatus = input.joinStatus ?? "approved";
  const role = input.role ?? "member";
  const teamId = input.teamId ?? null;

  const existing = await listMembershipsForMember(memberId);
  const already = existing.find((m) => m.crew_id === crewId);
  if (already) return { ok: true, membership: already, created: false };
  // 한도는 실제 가입(승인)된 크루만 센다 — pending·rejected·left 행은 제외
  const approvalCheck = evaluateCrewApproval({
    memberships: existing,
    targetCrewId: crewId,
    max: MAX_CREWS_PER_MEMBER,
  });
  if (!approvalCheck.allowed) {
    return { ok: false, error: approvalCheck.error ?? MAX_CREWS_ERROR, limitReached: true };
  }

  const hasPrimary = existing.some((m) => m.is_primary);
  const hasCompetition = existing.some((m) => m.is_competition_crew);
  const makePrimary = input.makePrimary ?? (!hasPrimary && joinStatus === "approved");
  const makeCompetition = input.makeCompetition ?? (joinStatus === "approved" && !hasCompetition);

  const nowIso = new Date().toISOString();
  const { data, error } = await db
    .from("crew_memberships")
    .insert({
      member_id: memberId,
      crew_id: crewId,
      role,
      team_id: teamId,
      join_status: joinStatus,
      is_primary: makePrimary,
      is_competition_crew: makeCompetition,
      joined_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();
  if (error || !data) {
    const msg = error?.message ?? "";
    if (msg.includes("CREW_LIMIT_REACHED") || error?.code === "P0001") {
      return { ok: false, error: MAX_CREWS_ERROR, limitReached: true };
    }
    if (error?.code === "23505") {
      const again = await getCrewMembership(memberId, crewId);
      if (again) return { ok: true, membership: again, created: false };
    }
    console.error("[memberships] addCrewMembership", msg);
    return { ok: false, error: "크루 소속 정보를 저장하지 못했습니다." };
  }
  const membership = data as CrewMembershipRow;
  if (membership.is_primary) {
    // 주 크루(crew_members 행)도 새 주 크루로 맞춘다
    await db
      .from("crew_members")
      .update({
        crew_id: crewId,
        crew_role: role,
        team_id: teamId,
        join_status: joinStatus,
        updated_at: nowIso,
      })
      .eq("id", memberId);
  }
  return { ok: true, membership, created: true };
}

/**
 * 크루 소속 삭제 (탈퇴·내보내기·크루 삭제).
 *  · 삭제한 소속이 주 크루(primary)면 남은 크루 중 승인된 것을 주 크루로 승격하고 crew_members 행을 맞춘다.
 *  · 삭제한 소속이 대항전 대표 크루(competition)면 남은 승인 크루 하나를 대표 크루로 승격한다.
 *  · 가민 연결(crew_garmin_connections.crew_id)도 새 대표 크루로 따라간다.
 */
export async function removeCrewMembership(
  memberId: string,
  crewId: string,
): Promise<{ removed: boolean; promotedPrimaryCrewId: string | null; promotedCompetitionCrewId: string | null }> {
  const db = getDb();
  const all = await listMembershipsForMember(memberId);
  const target = all.find((m) => m.crew_id === crewId);
  if (!target) return { removed: false, promotedPrimaryCrewId: null, promotedCompetitionCrewId: null };

  const nowIso = new Date().toISOString();
  const { error: delError } = await db
    .from("crew_memberships")
    .delete()
    .eq("member_id", memberId)
    .eq("crew_id", crewId);
  if (delError) {
    console.error("[memberships] removeCrewMembership", delError.message);
    return { removed: false, promotedPrimaryCrewId: null, promotedCompetitionCrewId: null };
  }

  const remaining = all.filter((m) => m.crew_id !== crewId);
  const approvedRemaining = remaining.filter((m) => (m.join_status ?? "approved") === "approved");

  let promotedPrimary: CrewMembershipRow | null = null;
  if (target.is_primary) {
    promotedPrimary = approvedRemaining[0] ?? remaining[0] ?? null;
    if (promotedPrimary) {
      await db
        .from("crew_memberships")
        .update({ is_primary: true, updated_at: nowIso })
        .eq("id", promotedPrimary.id);
      await db
        .from("crew_members")
        .update({
          crew_id: promotedPrimary.crew_id,
          crew_role: promotedPrimary.role ?? "member",
          team_id: promotedPrimary.team_id ?? null,
          join_status: promotedPrimary.join_status ?? "approved",
          updated_at: nowIso,
        })
        .eq("id", memberId);
    } else {
      await db
        .from("crew_members")
        .update({ crew_id: null, crew_role: "member", team_id: null, join_status: "approved", updated_at: nowIso })
        .eq("id", memberId);
    }
  }

  let promotedCompetition: CrewMembershipRow | null = null;
  if (target.is_competition_crew) {
    promotedCompetition =
      approvedRemaining.find((m) => promotedPrimary && m.crew_id === promotedPrimary.crew_id) ??
      approvedRemaining[0] ??
      null;
    if (promotedCompetition) {
      await db
        .from("crew_memberships")
        .update({ is_competition_crew: true, updated_at: nowIso })
        .eq("id", promotedCompetition.id);
      await db
        .from("crew_garmin_connections")
        .update({ crew_id: promotedCompetition.crew_id, updated_at: nowIso })
        .eq("member_id", memberId);
    }
  }

  return {
    removed: true,
    promotedPrimaryCrewId: promotedPrimary?.crew_id ?? null,
    promotedCompetitionCrewId: promotedCompetition?.crew_id ?? null,
  };
}

/** 대항전·챌린지 실적 집계 대표 크루 1개 선택 (이전 대표 크루는 자동 해제) */
export async function setCompetitionCrew(
  memberId: string,
  crewId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getDb();
  const target = await getCrewMembership(memberId, crewId);
  if (!target || (target.join_status ?? "approved") !== "approved") {
    return { ok: false, error: "이 크루의 크루원만 메인 크루로 설정할 수 있어요." };
  }
  const nowIso = new Date().toISOString();
  // 유니크(회원당 1개) 제약 때문에 먼저 모두 false 로 해제한 뒤 선택한 크루만 true 로.
  const { error: clearError } = await db
    .from("crew_memberships")
    .update({ is_competition_crew: false, updated_at: nowIso })
    .eq("member_id", memberId);
  if (clearError) {
    console.error("[memberships] setCompetitionCrew clear", clearError.message);
    return { ok: false, error: "메인 크루를 변경하지 못했습니다." };
  }
  const { error: setError } = await db
    .from("crew_memberships")
    .update({ is_competition_crew: true, updated_at: nowIso })
    .eq("member_id", memberId)
    .eq("crew_id", crewId);
  if (setError) {
    console.error("[memberships] setCompetitionCrew set", setError.message);
    return { ok: false, error: "메인 크루를 변경하지 못했습니다." };
  }
  // 가민 브릿지 연결 행의 crew_id 도 대표 크루를 따라간다
  await db
    .from("crew_garmin_connections")
    .update({ crew_id: crewId, updated_at: nowIso })
    .eq("member_id", memberId);
  return { ok: true };
}

/** 회원의 대항전 대표 크루 소속 (없으면 주 크루 폴백) */
export async function getCompetitionMembership(memberId: string): Promise<CrewMembershipRow | null> {
  const all = await listMembershipsForMember(memberId);
  if (all.length > 0) {
    const comp = all.find((m) => m.is_competition_crew && (m.join_status ?? "approved") === "approved");
    if (comp) return comp;
    return all.find((m) => m.is_primary && (m.join_status ?? "approved") === "approved") ?? null;
  }
  const db = getDb();
  const { data } = await db
    .from("crew_members")
    .select("id, crew_id, crew_role, team_id, join_status, created_at")
    .eq("id", memberId)
    .maybeSingle();
  const row = data as Pick<CrewMemberRow, "id" | "crew_id" | "crew_role" | "team_id" | "join_status" | "created_at"> | null;
  if (!row || !row.crew_id) return null;
  return {
    id: row.id,
    member_id: row.id,
    crew_id: row.crew_id,
    role: row.crew_role ?? "member",
    team_id: row.team_id ?? null,
    join_status: row.join_status ?? "approved",
    is_primary: true,
    is_competition_crew: true,
    joined_at: row.created_at,
    created_at: row.created_at,
    updated_at: row.created_at,
  };
}

type RoleActor = { id: string; name: string; platform_role: string };

async function loadAccountLite(memberId: string): Promise<RoleActor | null> {
  const db = getDb();
  const { data } = await db
    .from("crew_members")
    .select("id, name, platform_role")
    .eq("id", memberId)
    .maybeSingle();
  return (data as RoleActor | null) ?? null;
}

type RoleOpError = "INVALID_ROLE" | "CREW_NOT_FOUND" | "ACTOR_NOT_FOUND" | "NOT_AUTHORIZED" | "TARGET_NOT_MEMBER" | "ALREADY_OWNER" | "CANNOT_CHANGE_OWNER";

export type RoleOpResult =
  | { ok: true; memberName: string | null; role?: string; demotedTo?: string; ownerMemberId?: string }
  | { ok: false; code: RoleOpError };

/** 크루 내 역할 변경 (운영진 ↔ 크루원) — crew_memberships 기준으로 다중 크루에서도 동작 */
export async function setCrewMemberRole(input: {
  crewId: string;
  actorMemberId: string;
  targetMemberId: string;
  role: string;
}): Promise<RoleOpResult> {
  const { crewId, actorMemberId, targetMemberId, role } = input;
  if (role !== "manager" && role !== "member") return { ok: false, code: "INVALID_ROLE" };
  const db = getDb();
  const { data: crewData } = await db.from("crews").select("id, owner_member_id").eq("id", crewId).maybeSingle();
  if (!crewData) return { ok: false, code: "CREW_NOT_FOUND" };
  const crew = crewData as { id: string; owner_member_id: string | null };
  const actor = await loadAccountLite(actorMemberId);
  if (!actor) return { ok: false, code: "ACTOR_NOT_FOUND" };
  const actorMs = await getCrewMembership(actorMemberId, crewId);
  const actorIsOwner = Boolean(
    actorMs &&
      (actorMs.join_status ?? "approved") === "approved" &&
      (actorMs.role === "owner" || crew.owner_member_id === actorMemberId),
  );
  if (!(actor.platform_role === "admin" || actorIsOwner)) return { ok: false, code: "NOT_AUTHORIZED" };

  const targetMs = await getCrewMembership(targetMemberId, crewId);
  if (!targetMs || (targetMs.join_status ?? "approved") !== "approved") return { ok: false, code: "TARGET_NOT_MEMBER" };
  if (targetMs.role === "owner" || crew.owner_member_id === targetMemberId) {
    return { ok: false, code: "CANNOT_CHANGE_OWNER" };
  }
  const targetAccount = await loadAccountLite(targetMemberId);
  const nowIso = new Date().toISOString();
  await db.from("crew_memberships").update({ role, updated_at: nowIso }).eq("id", targetMs.id);
  if (targetMs.is_primary) {
    await db.from("crew_members").update({ crew_role: role, updated_at: nowIso }).eq("id", targetMemberId);
  }
  return { ok: true, memberName: targetAccount?.name ?? null, role };
}

/** 크루장 위임 — crew_memberships 기준(다중 크루 대응) */
export async function transferCrewOwner(input: {
  crewId: string;
  actorMemberId: string;
  targetMemberId: string;
  demoteTo: string;
}): Promise<RoleOpResult> {
  const { crewId, actorMemberId, targetMemberId } = input;
  const demoteTo = input.demoteTo === "member" ? "member" : "manager";
  const db = getDb();
  const { data: crewData } = await db.from("crews").select("id, owner_member_id").eq("id", crewId).maybeSingle();
  if (!crewData) return { ok: false, code: "CREW_NOT_FOUND" };
  const crew = crewData as { id: string; owner_member_id: string | null };
  const actor = await loadAccountLite(actorMemberId);
  if (!actor) return { ok: false, code: "ACTOR_NOT_FOUND" };
  const actorMs = await getCrewMembership(actorMemberId, crewId);
  const actorIsOwner = Boolean(
    actorMs &&
      (actorMs.join_status ?? "approved") === "approved" &&
      (actorMs.role === "owner" || crew.owner_member_id === actorMemberId),
  );
  if (!(actor.platform_role === "admin" || actorIsOwner)) return { ok: false, code: "NOT_AUTHORIZED" };

  const targetMs = await getCrewMembership(targetMemberId, crewId);
  if (!targetMs || (targetMs.join_status ?? "approved") !== "approved") return { ok: false, code: "TARGET_NOT_MEMBER" };
  if (targetMs.role === "owner" || crew.owner_member_id === targetMemberId) return { ok: false, code: "ALREADY_OWNER" };

  const nowIso = new Date().toISOString();
  const { data: crewMsRows } = await db
    .from("crew_memberships")
    .select("id, member_id, role, is_primary")
    .eq("crew_id", crewId);
  const crewMs = (crewMsRows as { id: string; member_id: string; role: string; is_primary: boolean }[] | null) ?? [];
  for (const ms of crewMs) {
    if (ms.member_id === targetMemberId) {
      await db.from("crew_memberships").update({ role: "owner", updated_at: nowIso }).eq("id", ms.id);
      if (ms.is_primary) await db.from("crew_members").update({ crew_role: "owner", updated_at: nowIso }).eq("id", ms.member_id);
    } else if (ms.role === "owner" || ms.member_id === crew.owner_member_id) {
      await db.from("crew_memberships").update({ role: demoteTo, updated_at: nowIso }).eq("id", ms.id);
      if (ms.is_primary) await db.from("crew_members").update({ crew_role: demoteTo, updated_at: nowIso }).eq("id", ms.member_id);
    }
  }
  await db.from("crews").update({ owner_member_id: targetMemberId, updated_at: nowIso }).eq("id", crewId);
  const targetAccount = await loadAccountLite(targetMemberId);
  return { ok: true, memberName: targetAccount?.name ?? null, ownerMemberId: targetMemberId, demotedTo: demoteTo };
}
