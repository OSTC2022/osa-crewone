import { isCrewManager } from "@/lib/crew-training-data";
import { GLOBAL_RACE_SEED_EVENTS, type GlobalRaceSeedEvent } from "@/lib/global-race-sources";
import {
  filterUnlistedSeedEvents,
  sharedMarathonCountryFields,
  type SharedMarathonCountry,
} from "@/lib/shared-marathon-country";
import {
  compareSharedMarathonEvents,
  formatSharedMarathonDateLabel,
  formatSharedMarathonDayLabel,
  normalizeSharedDistances,
  resolveSharedDistanceOptions,
  resolveSharedMarathonHref,
  sharedMarathonStatusLabel,
  sharedMarathonWeekdayLabel,
  type SharedMarathonBundle,
  type SharedMarathonEventView,
  type SharedMarathonScopedSignup,
  type SharedMarathonSignupView,
  type SharedMarathonStatus,
} from "@/lib/shared-marathon";
import {
  SHARED_SCOPE_SQUARE_VALUE,
  defaultLoungeSignupCrewId,
  filterSignupsForViewer,
  resolveSharedSignupScope,
  visibleScopePolicy,
  withSharedScopeToken,
  type SharedScopeViewer,
  type SharedViewerCrew,
} from "@/lib/shared-marathon-scope";
import { getDb } from "@/lib/supabase";
import { todayKstDateKey } from "@/lib/kst";
import type { CrewMemberRow, CrewRow, CrewSharedMarathonRow, CrewSharedMarathonSignupRow } from "@/lib/types";

export type SharedMarathonResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

type SharedMemberJoin = { name: string; crew_id: string | null } | { name: string; crew_id: string | null }[] | null;

type SignupJoinRow = CrewSharedMarathonSignupRow & {
  /** 마이그레이션 067 이후에만 select 된다 — 없으면 undefined(토큰 호환 모드) */
  crew_id?: string | null;
  member: SharedMemberJoin;
};

/** 스코프까지 확정한 내부 신청 행 — 화면용 뷰는 toSignupView 로 만든다 */
type ResolvedSignup = SharedMarathonScopedSignup & { id: string; event_id: string };

const SIGNUP_SELECT_BASE = "id, event_id, member_id, distances, created_at, updated_at, member:crew_members(name, crew_id)";
const SIGNUP_SELECT_WITH_CREW = "id, event_id, member_id, crew_id, distances, created_at, updated_at, member:crew_members(name, crew_id)";

function signupSelect(hasCrewColumn: boolean): string {
  return hasCrewColumn ? SIGNUP_SELECT_WITH_CREW : SIGNUP_SELECT_BASE;
}

let sharedSignupCrewColumnAvailable: boolean | null = null;

/**
 * `crew_shared_marathon_signups.crew_id` 컬럼(마이그레이션 067)이 있는지 프로세스당 한 번 확인한다.
 *  · 있으면 crew_id 컬럼으로 참여 스코프(크루방 / 광장·무소속)를 읽고 쓴다.
 *  · 아직 없으면 기존 distances text[] 에 스코프 토큰(@crew:<id> · @square)을 함께 저장하는 호환 모드.
 */
export async function sharedSignupHasCrewColumn(): Promise<boolean> {
  if (sharedSignupCrewColumnAvailable !== null) return sharedSignupCrewColumnAvailable;
  const db = getDb();
  const { error } = await db.from("crew_shared_marathon_signups").select("crew_id").limit(1);
  if (!error) {
    sharedSignupCrewColumnAvailable = true;
    return true;
  }
  if (error.code === "42703" || error.code === "PGRST204" || /crew_id/i.test(error.message ?? "")) {
    sharedSignupCrewColumnAvailable = false;
    return false;
  }
  // 일시적 오류일 수 있으니 캐시하지 않고 호환 모드로 진행한다
  console.error("[shared-marathon] crew_id column probe", error.message);
  return false;
}

function memberOf(raw: SharedMemberJoin): { name: string; crew_id: string | null } | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function resolveSignupRow(row: SignupJoinRow): ResolvedSignup {
  const member = memberOf(row.member);
  const scopeCrewId = resolveSharedSignupScope(row, member?.crew_id ?? null);
  return {
    id: row.id,
    event_id: row.event_id,
    member_id: row.member_id,
    member_name: member?.name?.trim() || "크루원",
    crew_id: scopeCrewId,
    crew_name: null,
    crew_color: null,
    scope_crew_id: scopeCrewId,
    signed_at: row.created_at,
    distances: normalizeSharedDistances(row.distances),
  };
}

function toSignupView(row: ResolvedSignup, crewLookup: Map<string, { name: string; color: string }>): ResolvedSignup {
  const crew = row.scope_crew_id ? crewLookup.get(row.scope_crew_id) ?? null : null;
  return { ...row, crew_name: crew?.name ?? null, crew_color: crew?.color ?? null };
}

async function fetchCrewLookup(): Promise<Map<string, { name: string; color: string }>> {
  const db = getDb();
  const { data } = await db.from("crews").select("id, name, color");
  return new Map(((data as { id: string; name: string; color: string }[]) ?? []).map((c) => [c.id, c]));
}

function scopeLabel(crewId: string | null, crewLookup: Map<string, { name: string; color: string }>): string {
  if (!crewId) return "광장(무소속)";
  return crewLookup.get(crewId)?.name ?? "다른 크루";
}

/** 이벤트 하나의 신청 행을 지금 보는 스코프(크루방 / 광장 뷰어)로 걸러 돌려준다 */
async function fetchEventSignupsForViewer(
  eventId: string,
  viewScope: SharedScopeViewer,
  crewLookup: Map<string, { name: string; color: string }>,
  hasCrewColumn: boolean,
): Promise<SharedMarathonSignupView[]> {
  const db = getDb();
  const { data, error } = await db
    .from("crew_shared_marathon_signups")
    .select(signupSelect(hasCrewColumn))
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[shared-marathon] fetchEventSignups", error.message);
    return [];
  }
  return filterSignupsForViewer(((data ?? []) as unknown as SignupJoinRow[]).map(resolveSignupRow), viewScope).map((row) =>
    toSignupView(row, crewLookup),
  );
}

function normalizeStatus(value: string | null | undefined): SharedMarathonStatus {
  if (value === "open" || value === "closed" || value === "cancelled" || value === "unknown") return value;
  return "unknown";
}

/** 시드 대회 id — 딥링크 ?event= 허용 문자(A-Za-z0-9_-)만 쓰고 64자 안으로 자른다 */
function seedEventId(seed: GlobalRaceSeedEvent): string {
  const slug = seed.source_key.replace(/[^A-Za-z0-9_-]+/g, "-");
  return `seed-${slug}`.slice(0, 64);
}

/**
 * 🌏 2027 정적 시드(PH·SG·MY — lib/global-race-sources.ts, URL 검증 완료분)를 화면용 대회 뷰로 만든다.
 *  · 070 마이그레이션 전·DB 시드 전에도 지구본 국가별 대회 일정·공식 접수 링크가 보이도록 하는 안전망.
 *  · DB 행이 아니다 → 참여 신청·접수 알림·크루 고정 대상이 아니다(is_seed=true → 카드는 공식 신청 아웃링크만).
 */
function buildSeedEventViews(todayKey: string): SharedMarathonEventView[] {
  return GLOBAL_RACE_SEED_EVENTS.map((seed) => {
    const eventDate = seed.event_date.slice(0, 10);
    const { day_label, days_until } = formatSharedMarathonDayLabel(eventDate, todayKey);
    const registrationUrl = seed.registration_url?.trim() ?? "";
    const infoUrl = seed.detail_url?.trim() ?? "";
    const status = seed.status === "open" || seed.status === "closed" ? seed.status : "unknown";
    return {
      id: seedEventId(seed),
      source_key: seed.source_key,
      title: seed.title.trim(),
      event_date: eventDate,
      event_date_label: formatSharedMarathonDateLabel(eventDate),
      weekday_label: sharedMarathonWeekdayLabel(eventDate),
      day_label,
      days_until,
      is_past: days_until < 0,
      country: seed.country as SharedMarathonCountry,
      source_platform: seed.source_platform?.trim() || null,
      is_seed: true,
      region: seed.region ?? "",
      location_label: seed.location_label ?? "",
      registration_url: registrationUrl || null,
      registration_href: resolveSharedMarathonHref(registrationUrl),
      registration_info_href: resolveSharedMarathonHref(infoUrl),
      registration_end_date: seed.registration_end_date ? seed.registration_end_date.slice(0, 10) : null,
      registration_period: seed.registration_period?.trim() || null,
      distances: normalizeSharedDistances(seed.distances),
      status,
      organizer: seed.organizer?.trim() || null,
      notes: seed.notes ?? "",
      is_crew_pinned: false,
      signup_count: 0,
      signups: [],
      is_signed_up: false,
      my_distances: [],
      my_signup_scope_crew_id: null,
      my_signup_scope_crew_name: null,
      my_other_scope_crew_name: null,
      is_alert_subscribed: false,
    };
  });
}

/**
 * 전역 공용 마라톤 대회 일정 불러오기 — 참여 명단·카운트는 보는 범위로 격리한다.
 * · mode = "crew"   : 크루방 대회 일정 탭 — 그 크루(crew.id) 스코프 참여자만
 * · mode = "lounge" : 광장 대회 일정 탭 — 로그인 회원의 승인 크루(최대 2개) 참여자만,
 *                     무소속 회원은 광장(무소속) 참여자만, 비로그인은 명단·카운트 비노출
 */
export async function loadSharedMarathonBundle(
  viewer: CrewMemberRow | null,
  crew: CrewRow | null,
  viewerCrews: SharedViewerCrew[] = [],
): Promise<SharedMarathonBundle> {
  const db = getDb();
  const todayKey = todayKstDateKey();
  const mode: "crew" | "lounge" = crew ? "crew" : "lounge";
  const hasCrewColumn = await sharedSignupHasCrewColumn();
  const viewerScope: SharedScopeViewer = crew
    ? { kind: "crew", crewId: crew.id }
    : viewer
      ? { kind: "lounge", crewIds: viewerCrews.map((c) => c.id) }
      : { kind: "guest" };

  const [eventsRes, signupsRes, pinsRes, crewsData, alertsRes] = await Promise.all([
    db.from("crew_shared_marathons").select("*").eq("is_hidden", false).order("event_date", { ascending: true }),
    db
      .from("crew_shared_marathon_signups")
      .select(signupSelect(hasCrewColumn))
      .order("created_at", { ascending: true }),
    crew
      ? db.from("crew_pinned_marathons").select("event_id").eq("crew_id", crew.id)
      : Promise.resolve({ data: [], error: null }),
    db.from("crews").select("id, name, color"),
    viewer
      ? db.from("marathon_alert_subscriptions").select("event_id").eq("member_id", viewer.id)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (eventsRes.error) console.error("[shared-marathon] load events", eventsRes.error.message);
  if (signupsRes.error) console.error("[shared-marathon] load signups", signupsRes.error.message);
  if (pinsRes.error) console.error("[shared-marathon] load pins", pinsRes.error.message);
  if (alertsRes.error) console.error("[shared-marathon] load alerts", alertsRes.error.message);

  const crewLookup = new Map(
    ((crewsData.data as { id: string; name: string; color: string }[]) ?? []).map((c) => [c.id, c]),
  );
  const pinnedIds = new Set(((pinsRes.data as { event_id: string }[]) ?? []).map((p) => p.event_id));
  const alertIds = new Set(((alertsRes.data as { event_id: string }[]) ?? []).map((a) => a.event_id));

  // 모든 신청 행에 스코프를 확정해 이벤트별로 묶는다 (실제 노출은 아래에서 보는 범위로 걸러낸다)
  const signupsByEvent = new Map<string, ResolvedSignup[]>();
  for (const row of ((signupsRes.data ?? []) as unknown as SignupJoinRow[])) {
    const list = signupsByEvent.get(row.event_id) ?? [];
    list.push(toSignupView(resolveSignupRow(row), crewLookup));
    signupsByEvent.set(row.event_id, list);
  }

  const rawRows = ((eventsRes.data ?? []) as CrewSharedMarathonRow[])
    .filter((row) => Boolean(row.title?.trim()))
    .filter((row) => normalizeStatus(row.status) !== "cancelled");

  let lastSyncedAt: string | null = null;
  for (const row of rawRows) {
    if (row.synced_at && (!lastSyncedAt || row.synced_at > lastSyncedAt)) lastSyncedAt = row.synced_at;
  }

  const events: SharedMarathonEventView[] = rawRows
    .map((row) => {
      const eventDate = String(row.event_date).slice(0, 10);
      const { day_label, days_until } = formatSharedMarathonDayLabel(eventDate, todayKey);
      const allSignups = signupsByEvent.get(row.id) ?? [];
      const signups = filterSignupsForViewer(allSignups, viewerScope);
      const mineVisible = viewer ? signups.find((s) => s.member_id === viewer.id) : undefined;
      const mineAny = viewer ? allSignups.find((s) => s.member_id === viewer.id) : undefined;
      const distances = resolveSharedDistanceOptions(row.distances);
      const registrationUrl = row.registration_url?.trim() || row.homepage_url?.trim() || "";
      const infoUrl = row.detail_url?.trim() || "";
      // 070 마이그레이션 미적용 호환 — country·source_platform 컬럼이 없으면 undefined → "KR" / null
      const countryFields = sharedMarathonCountryFields(row);
      return {
        id: row.id,
        source_key: row.source_key ?? null,
        title: row.title.trim(),
        event_date: eventDate,
        event_date_label: formatSharedMarathonDateLabel(eventDate),
        weekday_label: sharedMarathonWeekdayLabel(eventDate),
        day_label,
        days_until,
        is_past: days_until < 0,
        country: countryFields.country,
        source_platform: countryFields.source_platform,
        is_seed: false,
        region: row.region ?? "",
        location_label: row.location_label ?? "",
        registration_url: registrationUrl || null,
        registration_href: resolveSharedMarathonHref(registrationUrl),
        registration_info_href: resolveSharedMarathonHref(infoUrl),
        registration_end_date: row.registration_end_date ? String(row.registration_end_date).slice(0, 10) : null,
        registration_period: row.registration_period?.trim() || null,
        distances,
        status: normalizeStatus(row.status),
        organizer: row.organizer?.trim() || null,
        notes: row.notes ?? "",
        is_crew_pinned: mode === "crew" && pinnedIds.has(row.id),
        signup_count: signups.length,
        signups,
        is_signed_up: Boolean(mineVisible),
        my_distances: mineVisible?.distances ?? [],
        my_signup_scope_crew_id: mineAny ? mineAny.scope_crew_id : null,
        my_signup_scope_crew_name: mineAny ? scopeLabel(mineAny.scope_crew_id, crewLookup) : null,
        my_other_scope_crew_name:
          mineAny && !mineVisible ? scopeLabel(mineAny.scope_crew_id, crewLookup) : null,
        is_alert_subscribed: alertIds.has(row.id),
      };
    })
    .sort(compareSharedMarathonEvents);

  // 🌏 2027 정적 시드(PH·SG·MY) — DB 에 아직 없는 대회만 더한다(같은 source_key·접수 URL 은 DB 행 우선)
  const seedEvents = filterUnlistedSeedEvents<SharedMarathonEventView, SharedMarathonEventView>(
    events,
    buildSeedEventViews(todayKey),
  );
  const allEvents: SharedMarathonEventView[] = [...events, ...seedEvents].sort(compareSharedMarathonEvents);

  const canPinCrew = Boolean(
    crew && viewer && viewer.crew_id === crew.id && isCrewManager(viewer),
  );
  const primaryViewerCrew = viewerCrews.find((c) => c.isPrimary) ?? null;

  return {
    mode,
    crewId: crew?.id ?? null,
    crewName: crew?.name ?? null,
    crewColor: crew?.color ?? null,
    viewerMemberId: viewer?.id ?? null,
    viewerName: viewer?.name ?? null,
    viewerCrewId: primaryViewerCrew?.id ?? viewer?.crew_id ?? null,
    viewerCrewName: primaryViewerCrew?.name ?? (viewer?.crew_id ? crewLookup.get(viewer.crew_id)?.name ?? null : null),
    viewerCrews,
    viewerScopeKind: viewerScope.kind,
    canViewSignups: visibleScopePolicy(viewerScope).canView,
    isLoggedIn: Boolean(viewer),
    canPinCrew,
    events: allEvents,
    lastSyncedAt,
    todayKey,
  };
}

async function loadEventForSignup(eventId: string) {
  const db = getDb();
  const { data, error } = await db
    .from("crew_shared_marathons")
    .select("id, title, status, distances, is_hidden")
    .eq("id", eventId)
    .maybeSingle();
  if (error || !data) return null;
  return data as Pick<CrewSharedMarathonRow, "id" | "title" | "status" | "distances" | "is_hidden">;
}

function validateDistancesForEvent(
  event: Pick<CrewSharedMarathonRow, "distances">,
  input: unknown,
): { ok: true; distances: string[] } | { ok: false; error: string } {
  const allowed = resolveSharedDistanceOptions(event.distances);
  const picked = normalizeSharedDistances(input).filter((d) => allowed.includes(d));
  if (picked.length === 0) return { ok: false, error: "참가할 종목을 하나 이상 선택해주세요." };
  return { ok: true, distances: picked };
}

/** 참여 신청(취소) 요청 컨텍스트 — 어디서 누른 참여인지(크루방 / 광장·선택 크루) */
export type SharedMarathonSignupContext = {
  /** 응답으로 돌려줄 명단의 노출 스코프 (크루방 = 그 크루, 광장 = 내 승인 크루 전부 또는 무소속) */
  viewScope: SharedScopeViewer;
  /** 크루방 안에서 눌렀으면 그 크루 id(강제 스코프), 광장이면 null */
  roomCrewId: string | null;
  /** 광장에서 선택한 스코프 원문 — 크루 uuid | "square" | ""(기본=대표 크루) */
  requestedScope: string;
  /** 로그인 회원의 승인 크루 목록 */
  viewerCrews: SharedViewerCrew[];
};

export async function toggleSharedMarathonSignup(
  actor: CrewMemberRow,
  eventId: string,
  distancesInput: unknown,
  ctx: SharedMarathonSignupContext,
): Promise<
  SharedMarathonResult<{
    signedUp: boolean;
    signupCount: number;
    distances: string[];
    signups: SharedMarathonSignupView[];
    memberId: string;
    memberName: string;
    movedFromCrewId: string | null;
    movedFromCrewName: string | null;
  }>
> {
  const db = getDb();
  const event = await loadEventForSignup(eventId);
  if (!event) return { ok: false, error: "대회를 찾을 수 없습니다." };
  if (event.is_hidden || normalizeStatus(event.status) === "cancelled") {
    return { ok: false, error: "참여할 수 없는 대회입니다." };
  }

  const hasCrewColumn = await sharedSignupHasCrewColumn();
  const crewLookup = await fetchCrewLookup();

  // 이 회원의 이 대회 신청(스코프 무관 · 회원·대회당 활성 참여 1건)
  const { data: myRows } = await db
    .from("crew_shared_marathon_signups")
    .select(signupSelect(hasCrewColumn))
    .eq("event_id", event.id)
    .eq("member_id", actor.id)
    .order("created_at", { ascending: true });
  const existing = ((myRows ?? []) as unknown as SignupJoinRow[]).map(resolveSignupRow)[0] ?? null;

  // 이번 요청의 참여 스코프 확정 — 크루방이면 그 크루, 광장이면 선택(없으면 대표 크루 / 무소속은 광장)
  let targetCrewId: string | null;
  if (ctx.roomCrewId) {
    targetCrewId = ctx.roomCrewId;
  } else {
    const raw = (ctx.requestedScope ?? "").trim();
    if (!raw) {
      targetCrewId = defaultLoungeSignupCrewId(ctx.viewerCrews);
    } else if (raw === SHARED_SCOPE_SQUARE_VALUE) {
      // 무소속 회원의 광장 참여, 또는 이미 광장(무소속) 참여인 자기 신청을 취소하는 경우
      if (ctx.viewerCrews.length === 0 || (existing && existing.scope_crew_id === null)) targetCrewId = null;
      else return { ok: false, error: "크루 소속 회원은 소속 크루로 참여해 주세요." };
    } else if (ctx.viewerCrews.some((c) => c.id === raw)) {
      targetCrewId = raw;
    } else {
      return { ok: false, error: "내 소속 크루로만 참여할 수 있어요." };
    }
  }

  if (existing && existing.scope_crew_id === targetCrewId) {
    // 같은 스코프에서 다시 누름 → 참여 취소
    const { error } = await db.from("crew_shared_marathon_signups").delete().eq("id", existing.id);
    if (error) return { ok: false, error: "참여 취소에 실패했습니다." };
    const signups = await fetchEventSignupsForViewer(event.id, ctx.viewScope, crewLookup, hasCrewColumn);
    return {
      ok: true,
      signedUp: false,
      signupCount: signups.length,
      distances: [],
      signups,
      memberId: actor.id,
      memberName: actor.name,
      movedFromCrewId: null,
      movedFromCrewName: null,
    };
  }

  const validated = validateDistancesForEvent(event, distancesInput);
  if (!validated.ok) return { ok: false, error: validated.error };
  const now = new Date().toISOString();

  if (existing) {
    // 다른 스코프(다른 크루 / 광장)의 참여가 이미 있음 → 이번 스코프 참여로 옮긴다
    const patch = hasCrewColumn
      ? { crew_id: targetCrewId, distances: validated.distances, updated_at: now }
      : { distances: withSharedScopeToken(validated.distances, targetCrewId), updated_at: now };
    const { error } = await db.from("crew_shared_marathon_signups").update(patch).eq("id", existing.id);
    if (error) {
      console.error("[shared-marathon] toggle move", error.message);
      return { ok: false, error: "참여 신청에 실패했습니다." };
    }
    const signups = await fetchEventSignupsForViewer(event.id, ctx.viewScope, crewLookup, hasCrewColumn);
    return {
      ok: true,
      signedUp: true,
      signupCount: signups.length,
      distances: validated.distances,
      signups,
      memberId: actor.id,
      memberName: actor.name,
      movedFromCrewId: existing.scope_crew_id,
      movedFromCrewName: scopeLabel(existing.scope_crew_id, crewLookup),
    };
  }

  const insertPayload: Record<string, unknown> = hasCrewColumn
    ? { event_id: event.id, member_id: actor.id, crew_id: targetCrewId, distances: validated.distances }
    : { event_id: event.id, member_id: actor.id, distances: withSharedScopeToken(validated.distances, targetCrewId) };
  const { error: insertError } = await db.from("crew_shared_marathon_signups").insert(insertPayload);
  if (insertError) {
    console.error("[shared-marathon] toggle insert", insertError.message);
    return { ok: false, error: "참여 신청에 실패했습니다." };
  }
  const signups = await fetchEventSignupsForViewer(event.id, ctx.viewScope, crewLookup, hasCrewColumn);
  return {
    ok: true,
    signedUp: true,
    signupCount: signups.length,
    distances: validated.distances,
    signups,
    memberId: actor.id,
    memberName: actor.name,
    movedFromCrewId: null,
    movedFromCrewName: null,
  };
}

export async function toggleSharedMarathonAlert(
  actor: CrewMemberRow,
  eventId: string,
): Promise<SharedMarathonResult<{ subscribed: boolean }>> {
  const db = getDb();
  const event = await loadEventForSignup(eventId);
  if (!event) return { ok: false, error: "대회를 찾을 수 없습니다." };
  if (event.is_hidden || normalizeStatus(event.status) === "cancelled") {
    return { ok: false, error: "알림을 받을 수 없는 대회입니다." };
  }
  const { data: existing } = await db
    .from("marathon_alert_subscriptions")
    .select("id")
    .eq("event_id", event.id)
    .eq("member_id", actor.id)
    .maybeSingle();
  if (existing?.id) {
    const { error } = await db.from("marathon_alert_subscriptions").delete().eq("id", existing.id);
    if (error) return { ok: false, error: "접수 알림 해제에 실패했습니다." };
    return { ok: true, subscribed: false };
  }
  const { error } = await db.from("marathon_alert_subscriptions").insert({
    event_id: event.id,
    member_id: actor.id,
  });
  if (error && error.code !== "23505") {
    console.error("[shared-marathon] alert insert", error.message);
    return { ok: false, error: "접수 알림 신청에 실패했습니다." };
  }
  return { ok: true, subscribed: true };
}

export async function updateSharedMarathonSignupDistances(
  actor: CrewMemberRow,
  eventId: string,
  distancesInput: unknown,
  viewScope: SharedScopeViewer,
): Promise<
  SharedMarathonResult<{
    distances: string[];
    signupCount: number;
    signups: SharedMarathonSignupView[];
  }>
> {
  const db = getDb();
  const event = await loadEventForSignup(eventId);
  if (!event) return { ok: false, error: "대회를 찾을 수 없습니다." };
  const validated = validateDistancesForEvent(event, distancesInput);
  if (!validated.ok) return { ok: false, error: validated.error };

  const hasCrewColumn = await sharedSignupHasCrewColumn();
  const { data: myRows } = await db
    .from("crew_shared_marathon_signups")
    .select(signupSelect(hasCrewColumn))
    .eq("event_id", event.id)
    .eq("member_id", actor.id)
    .order("created_at", { ascending: true });
  const existing = ((myRows ?? []) as unknown as SignupJoinRow[]).map(resolveSignupRow)[0] ?? null;
  if (!existing) return { ok: false, error: "먼저 참여 신청을 해주세요." };

  // 종목만 바꾼다 — 참여 스코프(crew_id / 스코프 토큰)는 그대로 유지
  const patch = hasCrewColumn
    ? { distances: validated.distances, updated_at: new Date().toISOString() }
    : { distances: withSharedScopeToken(validated.distances, existing.scope_crew_id), updated_at: new Date().toISOString() };
  const { error } = await db.from("crew_shared_marathon_signups").update(patch).eq("id", existing.id);
  if (error) return { ok: false, error: "종목 변경에 실패했습니다." };
  const crewLookup = await fetchCrewLookup();
  const signups = await fetchEventSignupsForViewer(event.id, viewScope, crewLookup, hasCrewColumn);
  return { ok: true, distances: validated.distances, signupCount: signups.length, signups };
}

export async function toggleCrewPinnedMarathon(
  crewId: string,
  actor: CrewMemberRow,
  eventId: string,
): Promise<SharedMarathonResult<{ pinned: boolean }>> {
  if (!isCrewManager(actor) || actor.crew_id !== crewId) {
    return { ok: false, error: "크루장·운영진만 대회를 상단 고정할 수 있습니다." };
  }
  const db = getDb();
  const event = await loadEventForSignup(eventId);
  if (!event) return { ok: false, error: "대회를 찾을 수 없습니다." };

  const { data: existing } = await db
    .from("crew_pinned_marathons")
    .select("id")
    .eq("crew_id", crewId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (existing?.id) {
    const { error } = await db.from("crew_pinned_marathons").delete().eq("id", existing.id);
    if (error) return { ok: false, error: "고정 해제에 실패했습니다." };
    return { ok: true, pinned: false };
  }

  const { error } = await db.from("crew_pinned_marathons").insert({
    crew_id: crewId,
    event_id: eventId,
    pinned_by: actor.id,
  });
  if (error) {
    if (error.code === "23505") return { ok: true, pinned: true };
    console.error("[shared-marathon] pin insert", error.message);
    return { ok: false, error: "상단 고정에 실패했습니다." };
  }
  return { ok: true, pinned: true };
}

export { sharedMarathonStatusLabel };
