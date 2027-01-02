import type { SupabaseClient } from "@supabase/supabase-js";

import {
  buildQuickMemberCountryOrFilter,
  buildQuickSignupMethods,
  buildQuickSummary,
  calcQuickAge,
  compareQuickMembers,
  normalizeQuickMemberCountry,
  normalizeQuickMemberCountryFilter,
  normalizeQuickGarminFilter,
  normalizeQuickMemberPaging,
  normalizeQuickMemberSort,
  normalizeQuickSearchQuery,
  quickGenderLabel,
  validateQuickMemberDelete,
  validateQuickMemberUpdate,
  type QuickCountryCode,
  type QuickCountryCounts,
  type QuickMemberDetail,
  type QuickMemberDetailMember,
  type QuickMemberListPayload,
  type QuickMemberOption,
  type QuickMemberSort,
  type QuickMemberUpdateInput,
  type QuickMemberUpdateTarget,
  type QuickMembership,
  type QuickMileageLog,
  type QuickPendingCrew,
  type QuickPendingPayload,
  type QuickPendingPerson,
  type QuickSignupMethod,
  type QuickSortDir,
  type QuickSummary,
} from "@/lib/admin-quick-access";
import { todayKstDateKey } from "@/lib/kst";
import { CREW_APPROVAL_THRESHOLD } from "@/lib/plans";
import { notifyCrewApproved, notifyCrewJoinDecision } from "@/lib/social";

/**
 * 크루원 플랫폼 관리자 빠른 메뉴 — 서버 조회/수정 로직 (플랫폼 관리자 전용 API route 에서만 호출)
 *  · 모든 함수는 권한 검증을 마친 route handler 가 호출한다 (isPlatformAdmin 은 route 에서 확인)
 *  · 테이블: crew_members · crew_join_applications · crews · crew_memberships · crew_mileage_logs · crew_garmin_connections
 */

type CrewDir = { id: string; name: string; color: string };

const MEMBER_LIST_COLUMNS_BASE =
  "id, name, username, email, phone, password_hash, crew_id, crew_role, join_status, platform_role, birth_date6, gender_digit, created_at, last_active_at";

const MEMBER_LIST_COLUMNS = `${MEMBER_LIST_COLUMNS_BASE}, country`;

const MEMBER_DETAIL_COLUMNS =
  "id, crew_id, name, username, email, phone, password_hash, birth_date6, gender_digit, address, bio, instagram_handle, crew_role, join_status, platform_role, pb_5k, pb_10k, pb_half, pb_full, featured_pb, avatar_url, records_public, created_at, updated_at, last_active_at, country";

/**
 * 069_global_country_signup.sql 은 선택 마이그레이션 — country 컬럼이 아직 없는 DB 에서도
 * 회원 목록·상세·가입 대기가 깨지지 않도록, country 컬럼 관련 오류만 골라내 폴백 조회를 한다.
 */
function isMissingCountryColumnError(message: string | null | undefined): boolean {
  const m = String(message ?? "");
  return /country/i.test(m) && /(does not exist|schema cache|Could not find)/i.test(m);
}

async function loadCrewDirectory(db: SupabaseClient): Promise<CrewDir[]> {
  const { data, error } = await db.from("crews").select("id, name, color").order("created_at", { ascending: true });
  if (error) {
    console.error("[admin-quick-access] crews directory", error.message);
    return [];
  }
  return (data as CrewDir[] | null) ?? [];
}

/** 좌상단 배지 요약 — 승인 대기 회원 · 추가 크루 신청 · 개설 승인 대기 크루 */
export async function loadQuickSummary(db: SupabaseClient): Promise<QuickSummary> {
  const [membersRes, appsRes, crewsRes] = await Promise.all([
    db.from("crew_members").select("id", { count: "exact", head: true }).eq("join_status", "pending"),
    db.from("crew_join_applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("crews").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
  ]);
  if (membersRes.error) console.error("[admin-quick-access] summary members", membersRes.error.message);
  if (appsRes.error) console.error("[admin-quick-access] summary applications", appsRes.error.message);
  if (crewsRes.error) console.error("[admin-quick-access] summary crews", crewsRes.error.message);
  return buildQuickSummary(membersRes.count ?? 0, appsRes.count ?? 0, crewsRes.count ?? 0);
}

/** 총 회원 수 — 운영자 콘솔 드로어 「총회원」 탭 배지 */
export async function loadQuickTotalMembers(db: SupabaseClient): Promise<number> {
  const res = await db.from("crew_members").select("id", { count: "exact", head: true });
  if (res.error) console.error("[admin-quick-access] total members", res.error.message);
  return res.count ?? 0;
}

type PendingMemberRow = {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  crew_id: string | null;
  created_at: string;
  password_hash?: string | null;
  country?: string | null;
};

const PENDING_MEMBER_COLUMNS =
  "id, name, username, email, phone, crew_id, created_at, password_hash, country";
const PENDING_MEMBER_COLUMNS_BASE =
  "id, name, username, email, phone, crew_id, created_at, password_hash";

type PendingApplicationRow = {
  id: string;
  crew_id: string;
  member_id: string;
  message: string | null;
  created_at: string;
};

type PendingCrewRow = {
  id: string;
  name: string;
  color: string;
  region: string | null;
  region_city: string | null;
  main_spot: string | null;
  owner_member_id: string | null;
  created_at: string;
};

/** 가입 대기 탭 — 승인 대기 회원/추가 크루 신청(인물) + 개설 승인 대기 크루 */
export async function loadQuickPending(db: SupabaseClient): Promise<QuickPendingPayload> {
  // country 컬럼(069)이 없는 DB 에서도 가입 대기 목록이 깨지지 않도록 폴백 조회
  const pendingMembersQuery = (async () => {
    const first = await db
      .from("crew_members")
      .select(PENDING_MEMBER_COLUMNS)
      .eq("join_status", "pending")
      .order("created_at", { ascending: true });
    if (first.error && isMissingCountryColumnError(first.error.message)) {
      return db
        .from("crew_members")
        .select(PENDING_MEMBER_COLUMNS_BASE)
        .eq("join_status", "pending")
        .order("created_at", { ascending: true });
    }
    return first;
  })();
  const [membersRes, appsRes, crewsRes, dir, garminIdSet] = await Promise.all([
    pendingMembersQuery,
    db
      .from("crew_join_applications")
      .select("id, crew_id, member_id, message, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    db
      .from("crews")
      .select("id, name, color, region, region_city, main_spot, owner_member_id, created_at")
      .eq("approval_status", "pending")
      .order("created_at", { ascending: true }),
    loadCrewDirectory(db),
    loadGarminConnectedMemberIds(db),
  ]);
  if (membersRes.error) console.error("[admin-quick-access] pending members", membersRes.error.message);
  if (appsRes.error) console.error("[admin-quick-access] pending applications", appsRes.error.message);
  if (crewsRes.error) console.error("[admin-quick-access] pending crews", crewsRes.error.message);

  const crewById = new Map(dir.map((c) => [c.id, c]));
  const memberRows = (membersRes.data as PendingMemberRow[] | null) ?? [];
  const appRows = (appsRes.data as PendingApplicationRow[] | null) ?? [];
  const crewRows = (crewsRes.data as PendingCrewRow[] | null) ?? [];

  // 추가 크루 신청자 정보 + 현재 주 크루 이름
  const applicantIds = [...new Set(appRows.map((a) => a.member_id))];
  const applicantById = new Map<
    string,
    {
      id: string;
      name: string;
      username: string | null;
      email: string | null;
      phone: string | null;
      crew_id: string | null;
      password_hash?: string | null;
      country?: string | null;
    }
  >();
  if (applicantIds.length > 0) {
    const applicantsRes = await (async () => {
      const first = await db
        .from("crew_members")
        .select("id, name, username, email, phone, crew_id, password_hash, country")
        .in("id", applicantIds);
      if (first.error && isMissingCountryColumnError(first.error.message)) {
        return db
          .from("crew_members")
          .select("id, name, username, email, phone, crew_id, password_hash")
          .in("id", applicantIds);
      }
      return first;
    })();
    if (applicantsRes.error) console.error("[admin-quick-access] applicants", applicantsRes.error.message);
    for (const row of (applicantsRes.data as Array<{
      id: string;
      name: string;
      username: string | null;
      email: string | null;
      phone: string | null;
      crew_id: string | null;
      password_hash?: string | null;
      country?: string | null;
    }> | null) ?? []) {
      applicantById.set(row.id, row);
    }
  }
  // 소셜 가입 수단 배지용 — 가입 대기 회원·추가 신청자의 crew_member_oauth provider
  const pendingOauthByMember = await loadOauthProvidersByMember(db, [
    ...memberRows.map((m) => m.id),
    ...applicantIds,
  ]);

  // 개설 승인 대기 크루 — 크루장 이름 + 승인 크루원 수
  const ownerIds = [...new Set(crewRows.map((c) => c.owner_member_id).filter((id): id is string => Boolean(id)))];
  const ownerNameById = new Map<string, string>();
  if (ownerIds.length > 0) {
    const { data: owners } = await db.from("crew_members").select("id, name").in("id", ownerIds);
    for (const row of (owners as Array<{ id: string; name: string }> | null) ?? []) {
      ownerNameById.set(row.id, row.name);
    }
  }
  const approvedCountByCrew = new Map<string, number>();
  const pendingCrewIds = crewRows.map((c) => c.id);
  if (pendingCrewIds.length > 0) {
    const { data: crewMembers } = await db
      .from("crew_members")
      .select("crew_id")
      .in("crew_id", pendingCrewIds)
      .eq("join_status", "approved");
    for (const row of (crewMembers as Array<{ crew_id: string | null }> | null) ?? []) {
      if (!row.crew_id) continue;
      approvedCountByCrew.set(row.crew_id, (approvedCountByCrew.get(row.crew_id) ?? 0) + 1);
    }
  }

  const people: QuickPendingPerson[] = [];
  for (const m of memberRows) {
    const crew = m.crew_id ? crewById.get(m.crew_id) : undefined;
    if (!crew) continue; // 크루 없는 대기 행은 처리 대상이 아니다(방어)
    people.push({
      kind: "member",
      country: normalizeQuickMemberCountry(m.country),
      id: m.id,
      memberId: m.id,
      name: m.name,
      username: m.username ?? null,
      email: m.email ?? null,
      phone: m.phone ?? null,
      signupMethods: buildQuickSignupMethods({
        phone: m.phone,
        username: m.username,
        passwordHash: m.password_hash ?? null,
        email: m.email,
        oauthProviders: pendingOauthByMember.get(m.id) ?? [],
      }),
      garminConnected: Boolean(garminIdSet?.has(m.id)),
      crewId: crew.id,
      crewName: crew.name,
      crewColor: crew.color,
      createdAt: m.created_at,
      message: null,
      fromCrewName: null,
    });
  }
  for (const a of appRows) {
    const crew = crewById.get(a.crew_id);
    const applicant = applicantById.get(a.member_id);
    if (!crew || !applicant) continue;
    people.push({
      kind: "application",
      country: normalizeQuickMemberCountry(applicant.country),
      id: a.id,
      memberId: applicant.id,
      name: applicant.name,
      username: applicant.username ?? null,
      email: applicant.email ?? null,
      phone: applicant.phone ?? null,
      signupMethods: buildQuickSignupMethods({
        phone: applicant.phone,
        username: applicant.username,
        passwordHash: applicant.password_hash ?? null,
        email: applicant.email,
        oauthProviders: pendingOauthByMember.get(applicant.id) ?? [],
      }),
      garminConnected: Boolean(garminIdSet?.has(applicant.id)),
      crewId: crew.id,
      crewName: crew.name,
      crewColor: crew.color,
      createdAt: a.created_at,
      message: a.message ?? null,
      fromCrewName: applicant.crew_id ? crewById.get(applicant.crew_id)?.name ?? null : null,
    });
  }
  people.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const crews: QuickPendingCrew[] = crewRows.map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    region: c.region ?? "",
    regionCity: c.region_city ?? null,
    mainSpot: c.main_spot ?? null,
    ownerName: c.owner_member_id ? ownerNameById.get(c.owner_member_id) ?? null : null,
    memberCount: approvedCountByCrew.get(c.id) ?? 0,
    createdAt: c.created_at,
  }));

  return {
    people,
    crews,
    summary: buildQuickSummary(memberRows.length, appRows.length, crewRows.length),
  };
}

type MemberListRow = {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  password_hash?: string | null;
  crew_id: string | null;
  crew_role: string | null;
  join_status: string | null;
  platform_role: string | null;
  birth_date6: string | null;
  gender_digit: string | null;
  created_at: string;
  last_active_at: string | null;
  /** 가입 국가 — 069 컬럼이 없는 DB 응답에는 없다 */
  country?: string | null;
};

/** 회원별 연결된 소셜 provider 목록(crew_member_oauth) — 테이블이 없거나 실패해도 빈 맵으로 안전하게 넘어간다 */
async function loadOauthProvidersByMember(
  db: SupabaseClient,
  memberIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  const ids = [...new Set(memberIds.filter(Boolean))];
  if (ids.length === 0) return map;
  try {
    const { data, error } = await db
      .from("crew_member_oauth")
      .select("member_id, provider")
      .in("member_id", ids);
    if (error) {
      if (!/does not exist|schema cache|Could not find the table/i.test(error.message)) {
        console.error("[admin-quick-access] oauth providers", error.message);
      }
      return map;
    }
    for (const row of (data as Array<{ member_id: string; provider: string | null }> | null) ?? []) {
      const list = map.get(row.member_id) ?? [];
      if (row.provider) list.push(row.provider);
      map.set(row.member_id, list);
    }
  } catch (error) {
    console.error("[admin-quick-access] oauth providers", error instanceof Error ? error.message : error);
  }
  return map;
}

/**
 * 가민 연동 회원 id 집합 — crew_garmin_connections.member_id (회원당 1행, UNIQUE).
 *  · 크루원의 「가민 연동」 판별은 회원 상세(loadQuickMemberDetail)·미리보기(/api/members/[id])·/admin 과
 *    같은 기준인 crew_garmin_connections 행 존재 여부다(원스텝 garmin_connections 는 별개 — 여기서 보지 않는다).
 *  · 테이블이 없거나 조회가 실패하면 null — 가민 표시 없이 총회원 목록이 정상 동작하는 안전 폴백.
 *  · Supabase 기본 1000행 상한을 피하려고 1000건씩 끝까지 읽는다.
 */
async function loadGarminConnectedMemberIds(db: SupabaseClient): Promise<Set<string> | null> {
  try {
    const ids = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from("crew_garmin_connections")
        .select("member_id")
        .order("member_id", { ascending: true })
        .range(from, from + 999);
      if (error) {
        if (!isMissingTableError(error.message)) {
          console.error("[admin-quick-access] garmin connections", error.message);
        }
        return null;
      }
      const chunk = (data as Array<{ member_id: string | null }> | null) ?? [];
      for (const row of chunk) if (row.member_id) ids.add(row.member_id);
      if (chunk.length < 1000) break;
    }
    return ids;
  } catch (error) {
    console.error("[admin-quick-access] garmin connections", error instanceof Error ? error.message : error);
    return null;
  }
}

function toQuickMemberOption(
  row: MemberListRow,
  crewById: Map<string, CrewDir>,
  oauthByMember: Map<string, string[]>,
  garminIds: Set<string> | null = null,
): QuickMemberOption {
  const crew = row.crew_id ? crewById.get(row.crew_id) : undefined;
  return {
    id: row.id,
    name: row.name,
    username: row.username ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    country: normalizeQuickMemberCountry(row.country),
    signupMethods: buildQuickSignupMethods({
      phone: row.phone,
      username: row.username,
      passwordHash: row.password_hash,
      email: row.email,
      oauthProviders: oauthByMember.get(row.id) ?? [],
    }),
    garminConnected: Boolean(garminIds?.has(row.id)),
    crewId: row.crew_id ?? null,
    crewName: crew?.name ?? "무소속",
    crewColor: crew?.color ?? "#64748b",
    crewRole: row.crew_role ?? "member",
    joinStatus: row.join_status ?? "approved",
    platformRole: row.platform_role ?? "member",
    birthDate6: row.birth_date6 ?? null,
    genderDigit: row.gender_digit ?? null,
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at ?? null,
  };
}

type MemberPageResult = { rows: MemberListRow[]; count: number; error: string | null };

/**
 * 회원 목록 한 페이지 조회 — 정렬은 서버(DB 정렬 + name 만 localeCompare('ko') 전체 정렬)에서 끝낸다.
 *  · orFilter: 검색 PostgREST or 필터(검색어 없으면 null) · country: 국가 필터(null 이면 전체)
 *    - KR 은 country.eq.KR OR country.is.null, 해외는 country.eq.<코드> — 검색어와 함께 걸린다
 *  · joined: created_at 오름/내림 · active: last_active_at 오름/내림(기록 없음 NULL 은 방향과 무관하게 항상 맨 뒤)
 *  · 이름: 전체를 읽어 compareQuickMembers(name, dir) 로 정렬한 뒤 페이지를 잘라 페이지 경계에서도 순서가 유지된다
 *  · garminMemberIds: 가민 연동자만 보기 필터를 켰을 때의 대상 id 목록(AND 조건). 빈 배열이면 결과 0명, null 이면 필터 없음
 */
async function queryMemberPage(
  db: SupabaseClient,
  orFilter: string | null,
  country: QuickCountryCode | null,
  sort: QuickMemberSort,
  dir: QuickSortDir,
  offset: number,
  limit: number,
  /** false 면 country 컬럼(069)이 없는 DB — country 를 빼고 조회한다(모두 KR 로 정규화) */
  includeCountry: boolean = true,
  garminMemberIds: string[] | null = null,
): Promise<MemberPageResult> {
  if (garminMemberIds && garminMemberIds.length === 0) {
    return { rows: [], count: 0, error: null };
  }
  const combinedOr = buildQuickMemberCountryOrFilter(orFilter, country);
  const columns: string = includeCountry ? MEMBER_LIST_COLUMNS : MEMBER_LIST_COLUMNS_BASE;
  const base = () => {
    const sel = db.from("crew_members").select(columns, { count: "exact" });
    let q = combinedOr ? sel.or(combinedOr) : sel;
    if (country && country !== "KR") q = q.eq("country", country);
    if (garminMemberIds) q = q.in("id", garminMemberIds);
    return q;
  };

  if (sort === "name") {
    const all: MemberListRow[] = [];
    let count = 0;
    for (let from = 0; ; from += 1000) {
      const res = await base().range(from, from + 999);
      if (res.error) return { rows: [], count: 0, error: res.error.message };
      const chunk = (res.data as unknown as MemberListRow[] | null) ?? [];
      if (typeof res.count === "number") count = res.count;
      all.push(...chunk);
      if (chunk.length < 1000) break;
      if (count > 0 && all.length >= count) break;
    }
    if (!count) count = all.length;
    all.sort((a, b) =>
      compareQuickMembers(
        { id: a.id, name: a.name, createdAt: a.created_at, lastActiveAt: a.last_active_at },
        { id: b.id, name: b.name, createdAt: b.created_at, lastActiveAt: b.last_active_at },
        sort,
        dir,
      ),
    );
    return { rows: all.slice(offset, offset + limit), count, error: null };
  }

  let ordered = base();
  if (sort === "active") {
    ordered = ordered
      .order("last_active_at", { ascending: dir === "asc", nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true });
  } else {
    ordered = ordered
      .order("created_at", { ascending: dir === "asc" })
      .order("id", { ascending: true });
  }
  const res = await ordered.range(offset, offset + limit - 1);
  if (res.error) return { rows: [], count: 0, error: res.error.message };
  const rows = (res.data as unknown as MemberListRow[] | null) ?? [];
  return { rows, count: res.count ?? offset + rows.length, error: null };
}

/**
 * 회원 목록·검색 — 이름·아이디·이메일·전화번호·크루명.
 *  · 빈 검색어면 전체 회원 (기본 200명까지 한 번에, 그 이상은 offset 으로 「더 보기」)
 *  · 검색어가 있으면 각 항목 ilike + 크루명 일치 회원 합집합 전체 (같은 상한·페이지)
 *  · sort=joined|active|name · dir=asc|desc (기본 joined·desc) — 목록과 검색 결과 모두 같은 정렬
 *  · country=all|KR|SG|MY|PH (기본 all) — 검색어·정렬과 함께 걸린다(null 은 KR)
 *  · garmin=1 — 가민 연동자만 보기(기본 꺼짐) · 검색어·국가·정렬과 함께 걸린다
 *  · 응답에 매칭 전체 수(matchedTotal) · 전체 회원 수(totalMembers) · 다음 페이지 여부(hasMore) · sort · dir · country · countryCounts · garminOnly · garminCount 를 함께 담는다
 */
export async function searchQuickMembers(
  db: SupabaseClient,
  rawQuery: string,
  options: {
    limit?: number | string | null;
    offset?: number | string | null;
    sort?: string | null;
    dir?: string | null;
    country?: string | null;
    garmin?: string | null;
  } = {},
): Promise<QuickMemberListPayload> {
  const q = normalizeQuickSearchQuery(rawQuery);
  const { limit, offset } = normalizeQuickMemberPaging(options.limit, options.offset);
  const { sort, dir } = normalizeQuickMemberSort(options.sort, options.dir);
  const country = normalizeQuickMemberCountryFilter(options.country);
  const garminOnly = normalizeQuickGarminFilter(options.garmin);
  const dir0 = await loadCrewDirectory(db);
  const crewById = new Map(dir0.map((c) => [c.id, c]));

  // 전체 회원 수 + 국가별 수 + 가민 연동 id 집합 — 069(country 컬럼) 미적용·가민 테이블 부재 DB 에서도 안전하게 넘어간다
  const emptyCrewMatch: { data: Array<{ id: string }> | null; error: null } = { data: null, error: null };
  const [totalRes, krRes, sgRes, myRes, phRes, crewMatchRes, garminIdSet] = await Promise.all([
    db.from("crew_members").select("id", { count: "exact", head: true }),
    db.from("crew_members").select("id", { count: "exact", head: true }).or("country.eq.KR,country.is.null"),
    db.from("crew_members").select("id", { count: "exact", head: true }).eq("country", "SG"),
    db.from("crew_members").select("id", { count: "exact", head: true }).eq("country", "MY"),
    db.from("crew_members").select("id", { count: "exact", head: true }).eq("country", "PH"),
    q ? db.from("crews").select("id").ilike("name", `%${q}%`) : Promise.resolve(emptyCrewMatch),
    loadGarminConnectedMemberIds(db),
  ]);
  if (totalRes.error) console.error("[admin-quick-access] search total", totalRes.error.message);
  if (crewMatchRes.error) console.error("[admin-quick-access] search crews", crewMatchRes.error.message);
  const countryResList = [krRes, sgRes, myRes, phRes];
  const countryReady = !countryResList.some((r) => r.error && isMissingCountryColumnError(r.error.message));
  for (const r of countryResList) {
    if (r.error && !isMissingCountryColumnError(r.error.message)) {
      console.error("[admin-quick-access] country count", r.error.message);
    }
  }
  const totalCountRaw = totalRes.count;
  const totalMembers = totalCountRaw ?? 0;
  const countryCounts: QuickCountryCounts = countryReady
    ? { KR: krRes.count ?? 0, SG: sgRes.count ?? 0, MY: myRes.count ?? 0, PH: phRes.count ?? 0 }
    : { KR: totalMembers, SG: 0, MY: 0, PH: 0 };
  // 가민 연동 회원 수 — 테이블이 없거나 실패하면 0 (목록은 가민 표시 없이 정상 동작)
  const garminCount = garminIdSet ? garminIdSet.size : 0;

  // country 컬럼이 없는 DB — 모두 KR 이므로 KR 필터는 전체와 같고, 해외 필터는 0명
  let effectiveCountry: QuickCountryCode | null = country === "all" ? null : country;
  if (effectiveCountry && !countryReady) {
    if (effectiveCountry === "KR") {
      effectiveCountry = null;
    } else {
      return {
        members: [],
        count: 0,
        matchedTotal: 0,
        totalMembers,
        hasMore: false,
        limit,
        offset,
        sort,
        dir,
        country,
        countryCounts,
        garminOnly,
        garminCount,
      };
    }
  }

  let orFilter: string | null = null;
  if (q) {
    const qNoSpace = q.replace(/\s+/g, "");
    const like = `%${qNoSpace}%`;
    const filters = [`name.ilike.${like}`, `username.ilike.${like}`, `email.ilike.${like}`];
    const digits = qNoSpace.replace(/\D/g, "");
    if (digits.length >= 2) filters.push(`phone.ilike.%${digits}%`);
    const crewMatchIds = ((crewMatchRes.data as Array<{ id: string }> | null) ?? []).map((c) => c.id);
    if (crewMatchIds.length > 0) filters.push(`crew_id.in.(${crewMatchIds.join(",")})`);
    orFilter = filters.join(",");
  }

  const page = await queryMemberPage(
    db,
    orFilter,
    effectiveCountry,
    sort,
    dir,
    offset,
    limit,
    countryReady,
    garminOnly ? [...(garminIdSet ?? [])] : null,
  );
  if (page.error) console.error("[admin-quick-access] search page", page.error);
  const oauthByMember = await loadOauthProvidersByMember(
    db,
    page.error ? [] : page.rows.map((r) => r.id),
  );
  const members = page.error ? [] : page.rows.map((row) => toQuickMemberOption(row, crewById, oauthByMember, garminIdSet));
  const matchedTotal = page.error ? 0 : page.count;
  // 전체 수 집계가 실패했을 때만 매칭 수로 대체(기존과 같은 폴백)
  const totalEcho = totalCountRaw ?? matchedTotal;
  return {
    members,
    count: members.length,
    matchedTotal,
    totalMembers: totalEcho,
    hasMore: offset + members.length < matchedTotal,
    limit,
    offset,
    sort,
    dir,
    country,
    countryCounts,
    garminOnly,
    garminCount,
  };
}

type MemberDetailRow = {
  id: string;
  crew_id: string | null;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  password_hash?: string | null;
  birth_date6: string | null;
  gender_digit: string | null;
  address: string | null;
  bio: string | null;
  instagram_handle: string | null;
  country?: string | null;
  crew_role: string | null;
  join_status: string | null;
  platform_role: string | null;
  pb_5k: string | null;
  pb_10k: string | null;
  pb_half: string | null;
  pb_full: string | null;
  featured_pb: string | null;
  avatar_url: string | null;
  records_public: boolean | null;
  created_at: string;
  updated_at: string;
  last_active_at: string | null;
};

type MembershipRow = {
  crew_id: string;
  role: string | null;
  join_status: string | null;
  is_primary: boolean | null;
  is_competition_crew: boolean | null;
  joined_at: string | null;
};

type LogRow = {
  id: string;
  activity_date: string;
  distance_km: number | string | null;
  activity_type: string | null;
  memo: string | null;
  source: string | null;
  duration_seconds: number | string | null;
};

/** 회원 상세 — 기본 정보 · 소속 크루(최대 2개) · 가민 연동 · 누적/이번 달 km · 최근 기록 6건 */
export async function loadQuickMemberDetail(
  db: SupabaseClient,
  memberId: string,
): Promise<QuickMemberDetail | null> {
  // country 컬럼(069)이 없는 DB 에서도 상세가 열리도록 폴백 조회
  const memberDetailQuery = (async () => {
    const first = await db.from("crew_members").select(MEMBER_DETAIL_COLUMNS).eq("id", memberId).maybeSingle();
    if (first.error && isMissingCountryColumnError(first.error.message)) {
      return db
        .from("crew_members")
        .select(MEMBER_DETAIL_COLUMNS.replace(", country", ""))
        .eq("id", memberId)
        .maybeSingle();
    }
    return first;
  })();
  const [memberRes, membershipsRes, garminRes, logsRes, totalsRes, dir, oauthRes] = await Promise.all([
    memberDetailQuery,
    db
      .from("crew_memberships")
      .select("crew_id, role, join_status, is_primary, is_competition_crew, joined_at")
      .eq("member_id", memberId)
      .order("is_primary", { ascending: false }),
    db.from("crew_garmin_connections").select("connected_at").eq("member_id", memberId).maybeSingle(),
    db
      .from("crew_mileage_logs")
      .select("id, activity_date, distance_km, activity_type, memo, source, duration_seconds")
      .eq("member_id", memberId)
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(6),
    db.from("crew_mileage_logs").select("distance_km, activity_date").eq("member_id", memberId).limit(5000),
    loadCrewDirectory(db),
    db.from("crew_member_oauth").select("provider").eq("member_id", memberId),
  ]);

  // 060 — 판매자(셀러) 지정 정보 (테이블 없으면 에러 → null)
  type SellerLite = { id: string; store_name: string; status: string; cs_contact: string | null; bio: string | null; created_at: string };
  let sellerRow: SellerLite | null = null;
  try {
    const { data: sellerData } = await db
      .from("crew_sellers")
      .select("id, store_name, status, cs_contact, bio, created_at")
      .eq("member_id", memberId)
      .maybeSingle();
    sellerRow = (sellerData as SellerLite | null) ?? null;
  } catch {
    sellerRow = null;
  }
  const sellerDetail: QuickMemberDetail["seller"] = sellerRow
    ? {
        id: sellerRow.id,
        storeName: sellerRow.store_name,
        status: sellerRow.status === "suspended" ? "suspended" : "active",
        csContact: sellerRow.cs_contact,
        bio: sellerRow.bio,
        createdAt: sellerRow.created_at,
      }
    : null;

  if (memberRes.error) console.error("[admin-quick-access] detail member", memberRes.error.message);
  const row = memberRes.data as MemberDetailRow | null;
  if (!row) return null;

  const crewById = new Map(dir.map((c) => [c.id, c]));

  const memberships: QuickMembership[] = (
    (membershipsRes.data as MembershipRow[] | null) ?? []
  ).map((ms) => {
    const crew = crewById.get(ms.crew_id);
    return {
      crewId: ms.crew_id,
      crewName: crew?.name ?? "-",
      crewColor: crew?.color ?? "#2563eb",
      role: ms.role ?? "member",
      joinStatus: ms.join_status ?? "approved",
      isPrimary: Boolean(ms.is_primary),
      isCompetitionCrew: Boolean(ms.is_competition_crew),
      joinedAt: ms.joined_at ?? row.created_at,
    };
  });
  // 레거시(멤버십 행 없음) 폴백 — 주 크루(crew_members.crew_id) 기준 1건
  if (memberships.length === 0 && row.crew_id) {
    const crew = crewById.get(row.crew_id);
    if (crew) {
      memberships.push({
        crewId: crew.id,
        crewName: crew.name,
        crewColor: crew.color,
        role: row.crew_role ?? "member",
        joinStatus: row.join_status ?? "approved",
        isPrimary: true,
        isCompetitionCrew: (row.join_status ?? "approved") === "approved",
        joinedAt: row.created_at,
      });
    }
  }

  const member: QuickMemberDetailMember = {
    id: row.id,
    name: row.name,
    username: row.username ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    birthDate6: row.birth_date6 ?? null,
    genderDigit: row.gender_digit ?? null,
    address: row.address ?? null,
    bio: row.bio ?? null,
    instagramHandle: row.instagram_handle ?? null,
    country: normalizeQuickMemberCountry(row.country),
    crewId: row.crew_id ?? null,
    crewRole: row.crew_role ?? "member",
    joinStatus: row.join_status ?? "approved",
    platformRole: row.platform_role ?? "member",
    pb5k: row.pb_5k ?? null,
    pb10k: row.pb_10k ?? null,
    pbHalf: row.pb_half ?? null,
    pbFull: row.pb_full ?? null,
    featuredPb: row.featured_pb ?? null,
    avatarUrl: row.avatar_url ?? null,
    recordsPublic: row.records_public !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActiveAt: row.last_active_at ?? null,
  };

  const todayKey = todayKstDateKey();
  const monthKey = todayKey.slice(0, 7);
  let totalKm = 0;
  let monthKm = 0;
  for (const log of (totalsRes.data as Array<{ distance_km: number | string | null; activity_date: string | null }> | null) ?? []) {
    const km = Number(log.distance_km ?? 0);
    if (!Number.isFinite(km)) continue;
    totalKm += km;
    if (String(log.activity_date ?? "").startsWith(monthKey)) monthKm += km;
  }

  const recentLogs: QuickMileageLog[] = ((logsRes.data as LogRow[] | null) ?? []).map((log) => ({
    id: log.id,
    activityDate: String(log.activity_date ?? ""),
    distanceKm: Math.round(Number(log.distance_km ?? 0) * 100) / 100,
    activityType: log.activity_type ?? "",
    memo: log.memo ?? null,
    source: log.source ?? "manual",
    durationSeconds: log.duration_seconds == null ? null : Number(log.duration_seconds),
  }));

  const oauthProviders = ((oauthRes?.data as Array<{ provider: string | null }> | null) ?? [])
    .map((row) => row.provider)
    .filter((p): p is string => Boolean(p));
  if (oauthRes?.error && !/does not exist|schema cache|Could not find the table/i.test(oauthRes.error.message)) {
    console.error("[admin-quick-access] detail oauth", oauthRes.error.message);
  }
  const signupMethods: QuickSignupMethod[] = buildQuickSignupMethods({
    phone: row.phone,
    username: row.username,
    passwordHash: row.password_hash,
    email: row.email,
    oauthProviders,
  });

  return {
    member,
    age: calcQuickAge(member.birthDate6, member.genderDigit, todayKey),
    genderLabel: quickGenderLabel(member.genderDigit),
    signupMethods,
    memberships,
    garmin: {
      connected: Boolean(garminRes.data),
      connectedAt: (garminRes.data as { connected_at?: string | null } | null)?.connected_at ?? null,
    },
    totalKm: Math.round(totalKm * 100) / 100,
    monthKm: Math.round(monthKm * 100) / 100,
    recentLogs,
    seller: sellerDetail,
  };
}

export type QuickMemberUpdateOutcome =
  | { ok: true; detail: QuickMemberDetail }
  | { ok: false; error: string; status: number };

/** 크루원·운영진이 10명 이상이 된 개설 대기 크루를 자동 승인 (join-requests route 와 같은 기준) */
async function maybeAutoApproveCrew(db: SupabaseClient, crewId: string, actorMemberId: string): Promise<boolean> {
  const { data: crewData } = await db
    .from("crews")
    .select("approval_status, plan, name")
    .eq("id", crewId)
    .maybeSingle();
  const crew = crewData as { approval_status?: string | null; plan?: string | null; name?: string | null } | null;
  if (!crew || (crew.approval_status ?? "approved") !== "pending") return false;
  const { count } = await db
    .from("crew_members")
    .select("id", { count: "exact", head: true })
    .eq("crew_id", crewId)
    .eq("join_status", "approved");
  if ((count ?? 0) < CREW_APPROVAL_THRESHOLD) return false;
  const { error } = await db
    .from("crews")
    .update({ approval_status: "approved", updated_at: new Date().toISOString() })
    .eq("id", crewId)
    .eq("approval_status", "pending");
  if (error) return false;
  await db.from("crew_subscription_events").insert({
    crew_id: crewId,
    event_type: "status_changed",
    plan: crew.plan ?? "basic",
    note: `승인 크루원 ${count}명 도달 — 개설 자동 승인`,
  });
  await notifyCrewApproved({ crewId, crewName: crew.name ?? "크루", actorMemberId });
  return true;
}

/**
 * 회원 정보 인라인 수정 — 화이트리스트 필드만 반영.
 *  · 가입 상태가 승인/거절로 바뀌면 신청자에게 알림(notifyCrewJoinDecision)
 *  · 승인 전환으로 개설 대기 크루가 10명을 채우면 자동 개설 승인
 */
export async function applyQuickMemberUpdate(
  db: SupabaseClient,
  memberId: string,
  input: QuickMemberUpdateInput,
  actorMemberId: string,
): Promise<QuickMemberUpdateOutcome> {
  const { data: targetData, error: targetError } = await db
    .from("crew_members")
    .select("id, name, phone, email, address, bio, pb_5k, pb_10k, pb_half, pb_full, crew_role, join_status, platform_role, crew_id")
    .eq("id", memberId)
    .maybeSingle();
  if (targetError) {
    console.error("[admin-quick-access] update target", targetError.message);
    return { ok: false, error: "회원 정보를 불러오지 못했습니다.", status: 500 };
  }
  const target = targetData as (QuickMemberUpdateTarget & {
    crew_id: string | null;
    crew_role: string;
    join_status: string;
    platform_role: string;
  }) | null;
  if (!target) return { ok: false, error: "회원을 찾을 수 없습니다.", status: 404 };

  const validated = validateQuickMemberUpdate(input, target);
  if (!validated.ok) return { ok: false, error: validated.error, status: 400 };
  const patch = validated.patch;

  // 연락처 · 이메일 중복 가드 (가입 때와 같은 기준 — 다른 회원이 이미 쓰면 409)
  if (patch.phone) {
    const { data: dupPhone } = await db
      .from("crew_members")
      .select("id")
      .eq("phone", patch.phone)
      .neq("id", memberId)
      .maybeSingle();
    if (dupPhone) return { ok: false, error: "이미 다른 회원이 쓰는 연락처입니다.", status: 409 };
  }
  if (patch.email) {
    const { data: dupEmail } = await db
      .from("crew_members")
      .select("id")
      .eq("email", patch.email)
      .neq("id", memberId)
      .maybeSingle();
    if (dupEmail) return { ok: false, error: "이미 다른 회원이 쓰는 이메일입니다.", status: 409 };
  }

  const prevJoinStatus = target.join_status ?? "approved";
  const nowIso = new Date().toISOString();
  const { error: updateError } = await db
    .from("crew_members")
    .update({ ...patch, updated_at: nowIso })
    .eq("id", memberId);
  if (updateError) {
    console.error("[admin-quick-access] update member", updateError.message);
    return { ok: false, error: `회원 정보를 저장하지 못했습니다: ${updateError.message}`, status: 500 };
  }

  // 가입 상태가 승인/거절로 바뀌면 신청자에게 알림 + 개설 대기 크루 자동 승인 확인
  const nextJoinStatus = patch.join_status;
  if (nextJoinStatus && nextJoinStatus !== prevJoinStatus && nextJoinStatus !== "pending" && target.crew_id) {
    const { data: crewData } = await db.from("crews").select("name").eq("id", target.crew_id).maybeSingle();
    const crewName = (crewData as { name?: string | null } | null)?.name ?? "크루";
    await notifyCrewJoinDecision({
      crewId: target.crew_id,
      crewName,
      applicantMemberId: memberId,
      approved: nextJoinStatus === "approved",
      actorMemberId,
    }).catch(() => 0);
    if (nextJoinStatus === "approved") {
      await maybeAutoApproveCrew(db, target.crew_id, actorMemberId).catch(() => false);
    }
  }

  const detail = await loadQuickMemberDetail(db, memberId);
  if (!detail) return { ok: false, error: "저장 후 회원 정보를 불러오지 못했습니다.", status: 500 };
  return { ok: true, detail };
}

export type QuickMemberDeleteOutcome =
  | { ok: true; memberName: string }
  | { ok: false; error: string; status: number };

/**
 * 계정 삭제 전에 먼저 정리할 자식 테이블(제약 충돌 방지 전용).
 *  · crew_invite_events.member_id — FK 는 ON DELETE SET NULL 인데
 *    `crew_invite_events_signup_member_check` (event_type <> 'signup' OR member_id IS NOT NULL) 이 걸려 있어
 *    signup 행에 SET NULL 이 들어오면 CHECK 위반으로 crew_members 삭제 자체가 실패한다(2026-12-27 「계정 삭제가 안 돼」).
 *  · 그래서 회원의 초대 이벤트 행을 먼저 지운다(그 회원 가입으로 잡힌 signups 집계도 함께 줄어든다 — 삭제된 회원이므로 맞다).
 *  · 나머지 crew_members 참조 FK 는 전수 점검 결과 전부 ON DELETE CASCADE(자식 데이터) 또는 CHECK 없는 SET NULL
 *    (작성 글·크루장 자리·주문자 등) 이라 crew_members 한 번의 DELETE 로 DB 가 함께 정리한다.
 *  · 자식 테이블을 코드에서 미리 지우지 않는다 — 뒤의 회원 삭제가 실패하면 그 자식 행만 먼저 사라져 버려(wiped oauth link)
 *    「실패했는데 데이터가 깨지는」 부분 삭제가 생기기 때문이다.
 */
const QUICK_DELETE_PRE_CLEAN_TABLES = ["crew_invite_events"] as const;

function isMissingTableError(message: string): boolean {
  return /does not exist|schema cache|Could not find the table/i.test(message);
}

/**
 * 회원 계정 영구 삭제 — 플랫폼 총관리자 전용 route 가 호출.
 *  · 본인 계정·platform_admin 계정은 validateQuickMemberDelete 로 거부(실수·권한 상실 방지)
 *  · 제약 충돌 자식(crew_invite_events signup 행)을 먼저 정리한 뒤 crew_members 행을 삭제
 *    (나머지 crew_* 자식 행은 DB ON DELETE CASCADE 가 함께 정리)
 */
export async function deleteQuickMember(
  db: SupabaseClient,
  memberId: string,
  actorMemberId: string,
): Promise<QuickMemberDeleteOutcome> {
  const { data: targetData, error: targetError } = await db
    .from("crew_members")
    .select("id, name, platform_role")
    .eq("id", memberId)
    .maybeSingle();
  if (targetError) {
    console.error("[admin-quick-access] delete target", targetError.message);
    return { ok: false, error: "회원 정보를 불러오지 못했습니다.", status: 500 };
  }
  const target = targetData as { id: string; name: string; platform_role: string | null } | null;
  if (!target) return { ok: false, error: "회원을 찾을 수 없습니다.", status: 404 };

  const guard = validateQuickMemberDelete(
    { id: target.id, name: target.name, platformRole: target.platform_role },
    actorMemberId,
  );
  if (!guard.ok) return guard;

  // 1) 제약 충돌 자식 행 먼저 정리 — 실패하면 회원 삭제로 넘어가지 않는다(부분 삭제 방지)
  for (const table of QUICK_DELETE_PRE_CLEAN_TABLES) {
    const { error } = await db.from(table).delete().eq("member_id", memberId);
    if (error && !isMissingTableError(error.message)) {
      console.error(`[admin-quick-access] delete ${table}`, error.message);
      return { ok: false, error: `계정을 삭제하지 못했습니다: ${error.message}`, status: 500 };
    }
  }

  // 2) crew_members 행 삭제 — CASCADE 자식·SET NULL 참조는 DB 가 함께 정리
  const { data: deletedRows, error: deleteError } = await db
    .from("crew_members")
    .delete()
    .eq("id", memberId)
    .select("id");
  if (deleteError) {
    console.error("[admin-quick-access] delete member", deleteError.message);
    return { ok: false, error: `계정을 삭제하지 못했습니다: ${deleteError.message}`, status: 500 };
  }
  if (!deletedRows || (deletedRows as Array<{ id: string }>).length === 0) {
    return { ok: false, error: "회원을 찾을 수 없습니다.", status: 404 };
  }
  return { ok: true, memberName: target.name };
}
