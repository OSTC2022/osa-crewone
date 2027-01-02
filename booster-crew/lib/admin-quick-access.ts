/**
 * 크루원 관리자 빠른 메뉴(좌상단 「가입 대기」 · 「회원 조회·수정」) — 클라이언트·서버 공용 순수 타입·헬퍼
 *  · 외부 의존성 0 (단위 테스트: scripts/admin-quick-access.test.mjs — node --experimental-strip-types)
 *  · 플랫폼 총관리자 전용 위젯이 쓰는 요약·가입 대기·회원 검색/상세·인라인 수정 검증 규칙
 */

export type QuickTab = "pending" | "members";
export type QuickPendingKind = "member" | "application";
export type QuickJoinStatus = "pending" | "approved" | "rejected";
export type QuickCrewRole = "member" | "manager" | "owner";

/** 좌상단 위젯 배지 숫자 — 승인 대기 인원(명) + 개설 승인 대기 크루(개) */
export type QuickSummary = {
  /** 크루 코드로 새로 가입 신청한 승인 대기 회원 수 (crew_members.join_status='pending') */
  pendingMemberCount: number;
  /** 다른 크루에 추가 가입 신청한 대기 건수 (crew_join_applications.status='pending') */
  pendingApplicationCount: number;
  /** 개설 승인 대기 크루 수 (crews.approval_status='pending') */
  pendingCrewCount: number;
  /** 승인 대기 인원 = pendingMemberCount + pendingApplicationCount */
  pendingCount: number;
};

export const EMPTY_QUICK_SUMMARY: QuickSummary = {
  pendingMemberCount: 0,
  pendingApplicationCount: 0,
  pendingCrewCount: 0,
  pendingCount: 0,
};

export function buildQuickSummary(
  pendingMemberCount: number,
  pendingApplicationCount: number,
  pendingCrewCount: number,
): QuickSummary {
  const m = Math.max(0, Math.trunc(Number(pendingMemberCount) || 0));
  const a = Math.max(0, Math.trunc(Number(pendingApplicationCount) || 0));
  const c = Math.max(0, Math.trunc(Number(pendingCrewCount) || 0));
  return {
    pendingMemberCount: m,
    pendingApplicationCount: a,
    pendingCrewCount: c,
    pendingCount: m + a,
  };
}

/** 가입 대기 탭의 인물 1건 — 크루 가입 신청(member) 또는 추가 크루 신청(application) */
export type QuickPendingPerson = {
  kind: QuickPendingKind;
  /** 가입 국가(KR·SG·MY·PH) — crew_members.country, null·미지정은 KR */
  country: QuickCountryCode;
  /** 처리 API(/api/crew/join-requests)에 넘기는 id — member 는 crew_members.id, application 은 crew_join_applications.id */
  id: string;
  /** 회원 상세를 열 때 쓰는 crew_members.id */
  memberId: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  /** 가입·로그인 수단(카카오·구글·일반) — 소셜 간편가입 배지 */
  signupMethods: QuickSignupMethod[];
  /** 가민 연동 여부 — crew_garmin_connections 행 존재(선택 필드, 구 응답에는 없을 수 있다) */
  garminConnected?: boolean;
  /** 신청 대상 크루 */
  crewId: string;
  crewName: string;
  crewColor: string;
  createdAt: string;
  /** 추가 크루 신청 한마디 */
  message: string | null;
  /** 추가 크루 신청자의 현재 주 크루 이름 */
  fromCrewName: string | null;
};

/** 개설 승인 대기 크루 1건 */
export type QuickPendingCrew = {
  id: string;
  name: string;
  color: string;
  region: string;
  regionCity: string | null;
  mainSpot: string | null;
  ownerName: string | null;
  memberCount: number;
  createdAt: string;
};

export type QuickPendingPayload = {
  people: QuickPendingPerson[];
  crews: QuickPendingCrew[];
  summary: QuickSummary;
};

export type QuickMemberOption = {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  /** 가입 국가(KR·SG·MY·PH) — crew_members.country, null·미지정은 KR */
  country: QuickCountryCode;
  /** 가입·로그인 수단(카카오·구글·네이버·일반) — 목록 행 배지 */
  signupMethods: QuickSignupMethod[];
  /** 가민 연동 여부 — crew_garmin_connections 행 존재(선택 필드, 구 응답에는 없을 수 있다) */
  garminConnected?: boolean;
  crewId: string | null;
  crewName: string;
  crewColor: string;
  crewRole: string;
  joinStatus: string;
  platformRole: string;
  birthDate6: string | null;
  genderDigit: string | null;
  createdAt: string;
  /** 마지막 접속 시각(ISO) — crew_members.last_active_at, 한 번도 접속한 적 없으면 null */
  lastActiveAt: string | null;
};

/** 회원 목록 정렬 기준 — 가입순(joined) · 접속일순(active) · ㄱㄴㄷ순(name) */
export type QuickMemberSort = "joined" | "active" | "name";
/** 정렬 방향 — asc(오름차순 ↑) / desc(내림차순 ↓) */
export type QuickSortDir = "asc" | "desc";
export type QuickMemberSortState = { sort: QuickMemberSort; dir: QuickSortDir };

export const QUICK_MEMBER_SORT_LABEL: Record<QuickMemberSort, string> = {
  joined: "가입순",
  active: "접속일순",
  name: "ㄱㄴㄷ순",
};

/** 정렬 기준을 처음 골랐을 때의 기본 방향 — 가입순·접속일순은 최신 먼저(↓), ㄱㄴㄷ순은 가→하(↑) */
export function quickSortDefaultDir(sort: QuickMemberSort): QuickSortDir {
  return sort === "name" ? "asc" : "desc";
}

/** sort · dir 쿼리 정제 — 모르는 값이면 가입순·기본 방향 */
export function normalizeQuickMemberSort(
  rawSort?: string | null,
  rawDir?: string | null,
): QuickMemberSortState {
  const sort: QuickMemberSort = rawSort === "active" || rawSort === "name" ? rawSort : "joined";
  const dir: QuickSortDir =
    rawDir === "asc" || rawDir === "desc" ? rawDir : quickSortDefaultDir(sort);
  return { sort, dir };
}

/** 목록 머리말용 현재 정렬 설명 — 예) 최신 가입순 · 최근 접속순 · ㄱㄴㄷ순 */
export function quickSortSummaryLabel(state: QuickMemberSortState): string {
  if (state.sort === "joined") return state.dir === "asc" ? "가입 오래된순" : "최신 가입순";
  if (state.sort === "active") return state.dir === "asc" ? "접속 오래된순" : "최근 접속순";
  return state.dir === "asc" ? "ㄱㄴㄷ순" : "ㄱㄴㄷ 역순";
}

/**
 * /admin 「전체 회원 통합 조회」 정렬 기준 — 운영자 콘솔 총회원 탭의 3종(가입순·접속일순·ㄱㄴㄷ순)에
 * 「이번 달」(이번 달 마일리지 km)을 더한 4종. 칩을 다시 누르면 오름↑/내림↓ 전환.
 */
export type AdminMemberSort = "joined" | "active" | "name" | "month";
export type AdminMemberSortState = { sort: AdminMemberSort; dir: QuickSortDir };

export const ADMIN_MEMBER_SORT_LABEL: Record<AdminMemberSort, string> = {
  joined: "가입순",
  active: "접속일순",
  name: "ㄱㄴㄷ순",
  month: "이번 달",
};

/** 정렬 기준을 처음 골랐을 때의 기본 방향 — 가입순·접속일순·이번 달은 내림(↓), ㄱㄴㄷ순은 가나다(↑) */
export function adminMemberSortDefaultDir(sort: AdminMemberSort): QuickSortDir {
  return sort === "name" ? "asc" : "desc";
}

/** 현재 정렬 설명 — 예) 최신 가입순 · 최근 접속순 · ㄱㄴㄷ순 · 이번 달 거리 많은순 */
export function adminMemberSortSummaryLabel(state: AdminMemberSortState): string {
  if (state.sort === "month") return state.dir === "asc" ? "이번 달 거리 적은순" : "이번 달 거리 많은순";
  return quickSortSummaryLabel({ sort: state.sort, dir: state.dir });
}

type AdminSortableMember = QuickSortableMember & { monthKm?: number | null };

/**
 * /admin 전체 회원 통합 조회 정렬 비교자.
 *  · joined·active·name 은 총회원 탭과 같은 compareQuickMembers 규칙을 그대로 쓴다(접속 기록 없음은 항상 맨 뒤)
 *  · month: 이번 달 마일리지(monthKm) 오름/내림 — 동점이면 최신 가입순 → id 순으로 고정
 */
export function compareAdminMembers(
  a: AdminSortableMember,
  b: AdminSortableMember,
  sort: AdminMemberSort,
  dir: QuickSortDir,
): number {
  if (sort !== "month") return compareQuickMembers(a, b, sort, dir);
  const av = Number.isFinite(Number(a.monthKm)) ? Number(a.monthKm) : 0;
  const bv = Number.isFinite(Number(b.monthKm)) ? Number(b.monthKm) : 0;
  if (av !== bv) return (av - bv) * (dir === "asc" ? 1 : -1);
  return compareQuickMembers(a, b, "joined", "desc");
}

type QuickSortableMember = {
  id?: string;
  name: string;
  createdAt: string;
  lastActiveAt?: string | null;
};

/**
 * 회원 목록 정렬 비교자 — 서버(목록·검색)와 테스트가 같은 규칙을 쓴다.
 *  · joined: 가입일(createdAt) 오름/내림
 *  · active: 마지막 접속일(lastActiveAt) 오름/내림 — 접속 기록 없음(null)은 방향과 무관하게 항상 맨 뒤
 *  · name: localeCompare('ko') 가나다순 오름/내림
 *  · 동점이면 최신 가입 → id 순으로 고정해 페이지가 바뀌어도 순서가 흔들리지 않는다
 */
export function compareQuickMembers(
  a: QuickSortableMember,
  b: QuickSortableMember,
  sort: QuickMemberSort,
  dir: QuickSortDir,
): number {
  const sign = dir === "asc" ? 1 : -1;
  if (sort === "active") {
    const at = a.lastActiveAt ? Date.parse(a.lastActiveAt) : Number.NaN;
    const bt = b.lastActiveAt ? Date.parse(b.lastActiveAt) : Number.NaN;
    const aHas = Number.isFinite(at);
    const bHas = Number.isFinite(bt);
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (aHas && at !== bt) return (at - bt) * sign;
  } else if (sort === "name") {
    const cmp = a.name.localeCompare(b.name, "ko");
    if (cmp !== 0) return cmp * sign;
  } else {
    const at = Date.parse(a.createdAt);
    const bt = Date.parse(b.createdAt);
    if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return (at - bt) * sign;
  }
  const ac = Date.parse(a.createdAt);
  const bc = Date.parse(b.createdAt);
  if (Number.isFinite(ac) && Number.isFinite(bc) && ac !== bc) return bc - ac;
  return String(a.id ?? "").localeCompare(String(b.id ?? ""));
}

/**
 * 마지막 접속일 표시 — KST 기준으로 오늘 HH:mm / 어제 / N일 전 (MM.DD) / YYYY.MM.DD, 기록이 없으면 「접속 기록 없음」
 *  · 오늘·어제·3일 이내는 상대 표기, 그보다 오래되면 날짜만 표기
 */
export function formatQuickLastActive(iso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!iso) return "접속 기록 없음";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "접속 기록 없음";
  const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
  const k = new Date(ms + KST_OFFSET_MS);
  const n = new Date(nowMs + KST_OFFSET_MS);
  const dayNo = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const diffDays = Math.round((dayNo(n) - dayNo(k)) / 86_400_000);
  const hh = String(k.getUTCHours()).padStart(2, "0");
  const mm = String(k.getUTCMinutes()).padStart(2, "0");
  const md = `${String(k.getUTCMonth() + 1).padStart(2, "0")}.${String(k.getUTCDate()).padStart(2, "0")}`;
  if (diffDays <= 0) return `오늘 ${hh}:${mm}`;
  if (diffDays === 1) return "어제";
  if (diffDays <= 3) return `${diffDays}일 전 (${md})`;
  return `${k.getUTCFullYear()}.${md}`;
}

/** 회원 목록 한 번에 불러오는 기본 개수 — 200명까지는 한 목록에 전부 표시(그 이상은 「더 보기」) */
export const QUICK_MEMBER_PAGE_SIZE = 200;
/** 회원 목록 limit 쿼리 상한 */
export const QUICK_MEMBER_MAX_LIMIT = 500;

/** 회원 목록·검색 응답 — 검색어 없으면 최근 가입순 전체, 검색어 있으면 매칭 전체(이름순) */
export type QuickMemberListPayload = {
  /** 이번 응답에 담긴 회원 */
  members: QuickMemberOption[];
  /** 이번 응답에 담긴 수 = members.length */
  count: number;
  /** 검색 조건에 맞는 전체 수 (검색어 없으면 전체 회원 수) */
  matchedTotal: number;
  /** 검색 조건과 무관한 전체 회원 수 */
  totalMembers: number;
  /** 다음 페이지(더 보기)가 남아 있는지 */
  hasMore: boolean;
  limit: number;
  offset: number;
  /** 적용된 정렬 기준·방향 */
  sort: QuickMemberSort;
  dir: QuickSortDir;
  /** 적용된 국가 필터 — all 이면 전체 */
  country: QuickMemberCountryFilter;
  /** 국가별 전체 회원 수 (검색어와 무관한 전체 기준) */
  countryCounts: QuickCountryCounts;
  /** 가민 연동자만 보기 필터 적용 여부 */
  garminOnly: boolean;
  /** 가민 연동 회원 수 (검색어·국가 필터와 무관한 전체 기준 — 가민 연동 필터 칩 숫자) */
  garminCount: number;
};

/* ── 가입 국가(KR · SG · MY · PH) — 운영자 콘솔 「총회원」 국가별 필터 · 배지 ─────── */

/** 회원 가입 국가 코드 — crew_members.country(nullable, NULL·미지정 = KR) */
export type QuickCountryCode = "KR" | "SG" | "MY" | "PH";
/** 국가 필터 칩 선택값 — all(전체) 또는 국가 코드 */
export type QuickMemberCountryFilter = "all" | QuickCountryCode;

/** 국가 필터 칩 순서 — 🇰🇷 KR · 🇸🇬 SG · 🇲🇾 MY · 🇵🇭 PH */
export const QUICK_COUNTRY_CODES: QuickCountryCode[] = ["KR", "SG", "MY", "PH"];

export const QUICK_COUNTRY_META: Record<QuickCountryCode, { flag: string; nameKo: string; nameEn: string }> = {
  KR: { flag: "🇰🇷", nameKo: "대한민국", nameEn: "South Korea" },
  SG: { flag: "🇸🇬", nameKo: "싱가포르", nameEn: "Singapore" },
  MY: { flag: "🇲🇾", nameKo: "말레이시아", nameEn: "Malaysia" },
  PH: { flag: "🇵🇭", nameKo: "필리핀", nameEn: "Philippines" },
};

/** country 값 정제 — null·빈 값·모르는 값은 한국(KR) */
export function normalizeQuickMemberCountry(raw: string | null | undefined): QuickCountryCode {
  const upper = String(raw ?? "").trim().toUpperCase();
  if (upper === "SG" || upper === "MY" || upper === "PH" || upper === "KR") return upper;
  return "KR";
}

/** 국가 필터 쿼리 정제 — KR·SG·MY·PH, 빈 값·모르는 값은 전체(all) */
export function normalizeQuickMemberCountryFilter(raw: string | null | undefined): QuickMemberCountryFilter {
  const upper = String(raw ?? "").trim().toUpperCase();
  if (upper === "SG" || upper === "MY" || upper === "PH" || upper === "KR") return upper;
  return "all";
}

/** 회원 카드 국가 배지 — KR 은 국기만(간결), 해외는 국기 + 국가 코드 */
export function quickCountryBadgeLabel(code: QuickCountryCode | string | null | undefined): string {
  const c = normalizeQuickMemberCountry(code);
  return c === "KR" ? QUICK_COUNTRY_META.KR.flag : `${QUICK_COUNTRY_META[c].flag} ${c}`;
}

/** 국가 필터 칩 라벨 — 예: `🇰🇷 KR` · `🇸🇬 SG` */
export function quickCountryChipLabel(code: QuickCountryCode): string {
  const meta = QUICK_COUNTRY_META[code];
  if (!meta) return `${QUICK_COUNTRY_META.KR.flag} KR`;
  return `${meta.flag} ${code}`;
}

/** 국가 필터 이름 — all 이면 「전체」 */
export function quickCountryFilterLabel(filter: QuickMemberCountryFilter): string {
  return filter === "all" ? "전체" : quickCountryChipLabel(filter);
}

/** 회원 상세 국가 표시 — 예: `🇸🇬 싱가포르 (SG)` */
export function quickCountryDetailLabel(code: QuickCountryCode | string | null | undefined): string {
  const c = normalizeQuickMemberCountry(code);
  return `${QUICK_COUNTRY_META[c].flag} ${QUICK_COUNTRY_META[c].nameKo} (${c})`;
}

/** 국가별 회원 수 묶음 — KR·SG·MY·PH */
export type QuickCountryCounts = Record<QuickCountryCode, number>;

export const EMPTY_QUICK_COUNTRY_COUNTS: QuickCountryCounts = { KR: 0, SG: 0, MY: 0, PH: 0 };

/** 국가별 수 객체를 숫자로 정제 — 모르는 값·음수는 0 */
export function normalizeQuickCountryCounts(raw: unknown): QuickCountryCounts {
  const src = (raw ?? {}) as Partial<Record<QuickCountryCode, unknown>>;
  const num = (v: unknown) => Math.max(0, Math.trunc(Number(v) || 0));
  return { KR: num(src.KR), SG: num(src.SG), MY: num(src.MY), PH: num(src.PH) };
}

/** 클라이언트 즉시 필터용 — all 이면 그대로, 국가면 해당 국가만(null 은 KR) */
export function filterQuickMembersByCountry<T extends { country?: string | null }>(
  members: T[],
  filter: QuickMemberCountryFilter,
): T[] {
  if (filter === "all") return members;
  return members.filter((m) => normalizeQuickMemberCountry(m.country) === filter);
}

/** 목록 안 회원들의 국가별 수 — null·미지정은 KR */
export function countQuickMembersByCountry(members: Array<{ country?: string | null }>): QuickCountryCounts {
  const counts: QuickCountryCounts = { KR: 0, SG: 0, MY: 0, PH: 0 };
  for (const m of members) counts[normalizeQuickMemberCountry(m.country)] += 1;
  return counts;
}

/* ── 가민(Garmin) 연동 — 운영자 콘솔 「총회원」 가민 아이콘 배지 · 필터 칩 ───────── */

/** 가민 배지 라벨 — 파란 아이콘 옆에 붙는 짧은 글자 */
export const QUICK_GARMIN_LABEL = "가민";
/** 가민 브랜드 톤 — 배지 강조색(산뜻한 스카이 블루) */
export const QUICK_GARMIN_COLOR = "#007CC3";

/** 가민 필터 쿼리 정제 — `1`·`true`·`on`·`garmin`(대소문자 무관)만 켜짐, 나머지·빈 값은 전체(false) */
export function normalizeQuickGarminFilter(raw: string | null | undefined): boolean {
  const v = String(raw ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "on" || v === "garmin";
}

/** 회원 1명의 가민 연동 여부 — 값이 없으면 미연동(false) */
export function isQuickMemberGarminConnected(
  member: { garminConnected?: boolean | null } | null | undefined,
): boolean {
  return Boolean(member?.garminConnected);
}

/** 클라이언트 즉시 필터용 — onlyGarmin 이면 가민 연동자만, 아니면 목록 그대로 */
export function filterQuickMembersByGarmin<T extends { garminConnected?: boolean | null }>(
  members: T[],
  onlyGarmin: boolean,
): T[] {
  if (!onlyGarmin) return members;
  return members.filter((m) => Boolean(m.garminConnected));
}

/** 목록 안 가민 연동 회원 수 */
export function countQuickGarminConnected(members: Array<{ garminConnected?: boolean | null }>): number {
  let n = 0;
  for (const m of members) if (m.garminConnected) n += 1;
  return n;
}

/** 가민 필터 칩 라벨 — 예: `가민 3` · 수를 아직 모르면 `가민 …` */
export function quickGarminChipLabel(count: number | null | undefined): string {
  if (count === null || count === undefined) return `${QUICK_GARMIN_LABEL} …`;
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  return `${QUICK_GARMIN_LABEL} ${n}`;
}

/**
 * 회원 목록 PostgREST or 필터에 국가 조건을 합친다.
 *  · KR 은 country.eq.KR OR country.is.null — 검색 or 필터가 있으면 and(or(검색),or(KR)) 로 묶는다
 *  · 해외(SG/MY/PH)는 호출 쪽에서 `.eq("country", code)` 로 건다(이 함수는 searchOr 를 그대로 돌려준다)
 *  · 국가 조건이 없으면 searchOr 그대로
 */
export function buildQuickMemberCountryOrFilter(
  searchOrFilter: string | null,
  country: QuickCountryCode | null | undefined,
): string | null {
  if (country !== "KR") return searchOrFilter;
  const kr = "country.eq.KR,country.is.null";
  if (!searchOrFilter) return kr;
  return `and(or(${searchOrFilter}),or(${kr}))`;
}

/** 총회원 목록 요약 문구 — 검색어 · 국가 필터 · 정렬을 모두 반영 */
export function buildQuickMemberSummaryText(input: {
  query: string;
  resultQuery?: string | null;
  matchedTotal: number;
  totalMembers: number;
  country: QuickMemberCountryFilter;
  sortSummary: string;
  /** 가민 연동자만 보기 필터가 켜졌는지(기본 false) */
  garminOnly?: boolean;
}): string {
  const q = String(input.query ?? "").trim();
  const matched = Math.max(0, Math.trunc(Number(input.matchedTotal) || 0));
  const total = Math.max(0, Math.trunc(Number(input.totalMembers) || 0));
  const garminOnly = Boolean(input.garminOnly);
  if (q) {
    const shown = input.resultQuery || q;
    const scope = `${input.country === "all" ? "" : ` ${quickCountryChipLabel(input.country)}`}${garminOnly ? ` ${QUICK_GARMIN_LABEL}` : ""}`;
    return `'${shown}'${scope} 검색 결과 ${matched}명 / 전체 ${total}명 · ${input.sortSummary}`;
  }
  if (garminOnly) {
    const head = input.country === "all" ? `${QUICK_GARMIN_LABEL} 연동` : `${quickCountryChipLabel(input.country)} ${QUICK_GARMIN_LABEL} 연동`;
    return `${head} ${matched}명 (${input.sortSummary}) · 이름·아이디·이메일·전화번호·크루명으로 검색`;
  }
  if (input.country === "all") {
    return `전체 ${total}명 (${input.sortSummary}) · 이름·아이디·이메일·전화번호·크루명으로 검색`;
  }
  return `${quickCountryChipLabel(input.country)} ${matched}명 (${input.sortSummary}) · 이름·아이디·이메일·전화번호·크루명으로 검색`;
}

/** limit · offset 쿼리 정제 — 기본 200명 · 최대 500명 · 없음/음수/비숫자는 기본값 */
export function normalizeQuickMemberPaging(
  rawLimit?: string | number | null,
  rawOffset?: string | number | null,
): { limit: number; offset: number } {
  const limitNum = Math.trunc(Number(rawLimit));
  const offsetNum = Math.trunc(Number(rawOffset));
  const limit =
    Number.isFinite(limitNum) && limitNum > 0 ? Math.min(limitNum, QUICK_MEMBER_MAX_LIMIT) : QUICK_MEMBER_PAGE_SIZE;
  const offset = Number.isFinite(offsetNum) && offsetNum > 0 ? offsetNum : 0;
  return { limit, offset };
}

export type QuickMembership = {
  crewId: string;
  crewName: string;
  crewColor: string;
  role: string;
  joinStatus: string;
  isPrimary: boolean;
  isCompetitionCrew: boolean;
  joinedAt: string;
};

export type QuickCrewCardOption = {
  crewId: string;
  crewName: string;
  crewColor: string;
};

/**
 * 회원 상세의 소속 크루 → 크루 카드 전환 칩 목록
 *  · 주 크루(isPrimary)를 맨 앞으로, 같은 크루는 한 번만, 색상이 비면 기본 파랑으로 보정
 */
export function buildQuickCrewCardOptions(memberships: QuickMembership[]): QuickCrewCardOption[] {
  const sorted = [...memberships].sort(
    (a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)),
  );
  const seen = new Set<string>();
  const options: QuickCrewCardOption[] = [];
  for (const ms of sorted) {
    if (!ms.crewId || seen.has(ms.crewId)) continue;
    seen.add(ms.crewId);
    options.push({
      crewId: ms.crewId,
      crewName: ms.crewName || "-",
      crewColor: ms.crewColor || "#2563eb",
    });
  }
  return options;
}

export type QuickMileageLog = {
  id: string;
  activityDate: string;
  distanceKm: number;
  activityType: string;
  memo: string | null;
  source: string;
  durationSeconds: number | null;
};

export type QuickMemberDetailMember = {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  birthDate6: string | null;
  genderDigit: string | null;
  address: string | null;
  bio: string | null;
  instagramHandle: string | null;
  /** 가입 국가(KR·SG·MY·PH) — null·미지정은 KR */
  country: QuickCountryCode;
  crewId: string | null;
  crewRole: string;
  joinStatus: string;
  platformRole: string;
  pb5k: string | null;
  pb10k: string | null;
  pbHalf: string | null;
  pbFull: string | null;
  featuredPb: string | null;
  avatarUrl: string | null;
  recordsPublic: boolean;
  createdAt: string;
  updatedAt: string;
  /** 마지막 접속 시각(ISO) — 한 번도 접속한 적 없으면 null */
  lastActiveAt: string | null;
};

export type QuickMemberDetail = {
  member: QuickMemberDetailMember;
  age: number | null;
  genderLabel: string;
  /** 가입·로그인 수단(카카오·구글·네이버·일반) — 상세 카드 「가입 수단」 */
  signupMethods: QuickSignupMethod[];
  memberships: QuickMembership[];
  garmin: { connected: boolean; connectedAt: string | null };
  totalKm: number;
  monthKm: number;
  recentLogs: QuickMileageLog[];
  /** 060 — 스토어 판매자(셀러) 지정 정보. 판매자가 아니면 null */
  seller?: QuickMemberSeller | null;
};

/** 060 — 판매자 지정 정보 (운영자 콘솔 회원 상세의 판매자 지정/해제용) */
export type QuickMemberSeller = {
  id: string;
  storeName: string;
  status: "active" | "suspended";
  csContact: string | null;
  bio: string | null;
  createdAt: string;
};

/** 인라인 수정 폼이 보내는 값 — 전부 선택(바뀐 항목만 반영) */
export type QuickMemberUpdateInput = {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  bio?: string;
  pb5k?: string;
  pb10k?: string;
  pbHalf?: string;
  pbFull?: string;
  crewRole?: string;
  joinStatus?: string;
};

/** crew_members 에 실제로 UPDATE 할 컬럼(화이트리스트) */
export type QuickMemberUpdatePatch = {
  name?: string;
  phone?: string;
  email?: string | null;
  address?: string | null;
  bio?: string | null;
  pb_5k?: string | null;
  pb_10k?: string | null;
  pb_half?: string | null;
  pb_full?: string | null;
  crew_role?: "member" | "manager";
  join_status?: QuickJoinStatus;
};

export type QuickMemberUpdateTarget = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  crew_role: string;
  join_status: string;
  platform_role: string;
  address?: string | null;
  bio?: string | null;
  pb_5k?: string | null;
  pb_10k?: string | null;
  pb_half?: string | null;
  pb_full?: string | null;
};

export type QuickMemberUpdateResult =
  | { ok: true; patch: QuickMemberUpdatePatch }
  | { ok: false; error: string };

export const QUICK_JOIN_STATUS_LABEL: Record<string, string> = {
  pending: "승인 대기",
  approved: "승인됨",
  rejected: "거절됨",
};

export const QUICK_CREW_ROLE_LABEL: Record<string, string> = {
  owner: "크루장",
  manager: "운영진",
  member: "크루원",
};

export const QUICK_PENDING_KIND_LABEL: Record<QuickPendingKind, string> = {
  member: "크루 가입 신청",
  application: "추가 크루 신청",
};

export const QUICK_ACTIVITY_LABEL: Record<string, string> = {
  OUTDOOR_RUN: "야외 러닝",
  TREADMILL_RUN: "트레드밀",
  TRAIL_RUN: "트레일 러닝",
  TRACK_RUN: "트랙 러닝",
};

export const QUICK_SOURCE_LABEL: Record<string, string> = {
  garmin: "가민",
  manual: "수동",
  suunto: "순토",
  coros: "코로스",
};

export function quickJoinStatusLabel(status: string | null | undefined): string {
  if (!status) return "-";
  return QUICK_JOIN_STATUS_LABEL[status] ?? status;
}

export function quickCrewRoleLabel(role: string | null | undefined): string {
  if (!role) return "-";
  return QUICK_CREW_ROLE_LABEL[role] ?? role;
}

export function quickActivityLabel(type: string | null | undefined): string {
  if (!type) return "러닝";
  return QUICK_ACTIVITY_LABEL[type] ?? "러닝";
}

export function quickSourceLabel(source: string | null | undefined): string {
  if (!source) return "";
  return QUICK_SOURCE_LABEL[source] ?? source;
}

/** 전화번호 정규화(숫자만 · 82 국제번호 → 0 · 10자리 10… → 010…) — lib/format 과 같은 규칙 */
export function normalizeQuickPhone(input: string | null | undefined): string {
  let digits = String(input ?? "").replace(/\D/g, "");
  if (digits.startsWith("82") && digits.length >= 11) {
    digits = `0${digits.slice(2)}`;
  }
  if (digits.length === 10 && digits.startsWith("10")) {
    digits = `0${digits}`;
  }
  return digits;
}

export function isValidQuickPhone(normalized: string): boolean {
  return /^0\d{8,10}$/.test(normalized);
}

export function isQuickEmailLike(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** 생년월일 6자리 + 성별 1자리 → 만 나이 (KST 오늘 날짜 키 yyyy-MM-dd 기준) */
export function calcQuickAge(
  birthDate6: string | null | undefined,
  genderDigit: string | null | undefined,
  todayKey: string,
): number | null {
  const b = String(birthDate6 ?? "").trim();
  if (!/^\d{6}$/.test(b)) return null;
  const [ty, tm, td] = String(todayKey ?? "").slice(0, 10).split("-").map(Number);
  if (!ty || !tm || !td) return null;
  const yy = Number(b.slice(0, 2));
  const bm = Number(b.slice(2, 4));
  const bd = Number(b.slice(4, 6));
  const g = String(genderDigit ?? "").trim();
  let century: number;
  if (g === "1" || g === "2") century = 1900;
  else if (g === "3" || g === "4") century = 2000;
  else century = yy <= ty % 100 ? 2000 : 1900;
  const by = century + yy;
  if (bm < 1 || bm > 12 || bd < 1 || bd > 31) return null;
  const check = new Date(by, bm - 1, bd);
  if (check.getFullYear() !== by || check.getMonth() !== bm - 1 || check.getDate() !== bd) return null;
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  if (age < 0 || age > 120) return null;
  return age;
}

/** 주민등록번호 뒷자리 1자리 → 성별 라벨 */
export function quickGenderLabel(genderDigit: string | null | undefined): string {
  const g = String(genderDigit ?? "").trim();
  if (g === "1" || g === "3") return "남성";
  if (g === "2" || g === "4") return "여성";
  return "";
}

/** "901213-1" → "1990.12.13 (남)" · 값이 없으면 "" */
export function formatQuickBirth(
  birthDate6: string | null | undefined,
  genderDigit: string | null | undefined,
): string {
  const b = String(birthDate6 ?? "").trim();
  if (!/^\d{6}$/.test(b)) return "";
  const yy = Number(b.slice(0, 2));
  const g = String(genderDigit ?? "").trim();
  const century = g === "3" || g === "4" ? 2000 : g === "1" || g === "2" ? 1900 : yy <= 30 ? 2000 : 1900;
  const label = quickGenderLabel(g);
  const date = `${century + yy}.${b.slice(2, 4)}.${b.slice(4, 6)}`;
  return label ? `${date} (${label})` : date;
}

/** 검색어 정제 — 앞뒤 공백 제거 · 최대 60자 · PostgREST or 필터를 깨뜨리는 , ( ) % 제거 */
export function normalizeQuickSearchQuery(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/[(),%]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 60)
    .trim();
}

/**
 * 소셜(카카오·구글) 가입 회원의 전화번호 자리값인지 — `oauth:<provider>:<id>`.
 * 실제 번호가 아니라서 숫자만 추려 표시하면 529-411-6676 같은 가짜 번호가 되므로 빈 값으로 처리한다.
 */
export function isOAuthPlaceholderPhone(phone: string | null | undefined): boolean {
  return /^oauth:/i.test(String(phone ?? "").trim());
}

/* ── 가입 수단(로그인 방식) ─────────────────────────────────────────────── */

export type QuickSignupMethod = {
  /** 중복 제거·배지 색 키 — 소셜은 provider(kakao·google·naver), 일반 계정은 general */
  key: string;
  /** 짧은 배지 라벨 — 카카오 · 구글 · 네이버 · 일반 */
  badge: string;
  /** 상세 라벨 — 카카오 · 구글 · 네이버 · 일반(아이디·이메일) · 일반(전화번호) */
  label: string;
  /** signup = phone 자리값(oauth:<provider>:…)으로 가입 · linked = crew_member_oauth 연결 · general = 일반 계정 */
  kind: "signup" | "linked" | "general";
};

const QUICK_SOCIAL_PROVIDER_LABEL: Record<string, string> = {
  kakao: "카카오",
  google: "구글",
  naver: "네이버",
};

/** 소셜 provider → 한글 라벨(모르는 provider 는 대문자로) */
export function quickSocialProviderLabel(provider: string | null | undefined): string {
  const p = String(provider ?? "").trim().toLowerCase();
  if (!p) return "";
  return QUICK_SOCIAL_PROVIDER_LABEL[p] ?? p.toUpperCase();
}

/** `oauth:<provider>:<id>` 자리값에서 provider 추출 — 자리값이 아니면 null */
export function oauthProviderFromPlaceholderPhone(phone: string | null | undefined): string | null {
  const m = /^oauth:([a-z0-9_-]+):/i.exec(String(phone ?? "").trim());
  return m ? m[1].toLowerCase() : null;
}

export type QuickSignupMethodInput = {
  phone?: string | null;
  username?: string | null;
  passwordHash?: string | null;
  email?: string | null;
  /** crew_member_oauth.provider 목록 */
  oauthProviders?: Array<string | null | undefined> | null;
};

/**
 * 회원의 가입·로그인 수단 목록 계산 (운영자 콘솔·/admin 공용).
 *  · phone 이 `oauth:<provider>:<id>` 자리값이면 그 소셜로 가입한 회원 — 자리값 provider(+연결이 남아 있으면 그 행)를 배지로
 *  · 일반 계정(아이디·비밀번호)이면 「일반(아이디·이메일)」, 아이디 없이 연락처로만 만든 레거시 계정은 「일반(전화번호)」
 *  · 소셜 회원이 나중에 아이디·비밀번호를 등록했거나 일반 회원이 소셜을 연결했으면 둘 다 표시(예: 카카오 · 일반)
 *  · 순서: 가입한 소셜(자리값 provider) → 연결된 다른 소셜 → 일반 계정. 같은 소셜은 한 번만.
 */
export function buildQuickSignupMethods(input: QuickSignupMethodInput): QuickSignupMethod[] {
  const out: QuickSignupMethod[] = [];
  const seen = new Set<string>();
  const addSocial = (rawProvider: string | null | undefined, kind: "signup" | "linked") => {
    const p = String(rawProvider ?? "").trim().toLowerCase();
    if (!p || seen.has(p)) return;
    seen.add(p);
    const label = quickSocialProviderLabel(p);
    out.push({ key: p, badge: label, label, kind });
  };

  const signupProvider = oauthProviderFromPlaceholderPhone(input.phone);
  if (signupProvider) addSocial(signupProvider, "signup");
  for (const provider of input.oauthProviders ?? []) addSocial(provider, "linked");

  const hasPassword = Boolean(String(input.passwordHash ?? "").trim());
  const hasUsername = Boolean(String(input.username ?? "").trim());
  const hasPhone = Boolean(String(input.phone ?? "").trim());
  // 소셜 자리값만 있는 계정(아이디·비밀번호 없음)은 일반 계정 수단을 붙이지 않는다
  const isGeneral = hasPassword || hasUsername || (hasPhone && !signupProvider);
  if (isGeneral) {
    const label = hasUsername || hasPassword ? "일반(아이디·이메일)" : "일반(전화번호)";
    out.push({ key: "general", badge: "일반", label, kind: "general" });
  }
  return out;
}

/** 가입 수단 상세 라벨 — 예: `카카오` · `카카오 · 일반(아이디·이메일)` · 수단 없음이면 `-` */
export function formatQuickSignupMethods(methods: QuickSignupMethod[] | null | undefined): string {
  const labels = (methods ?? []).map((m) => m.label).filter(Boolean);
  return labels.length > 0 ? labels.join(" · ") : "-";
}

/**
 * 가입 대기 카드의 계정 줄 — 아이디가 없는 소셜 간편가입 회원은 「카카오 간편가입」처럼 표시한다.
 *  · 예: `@hong · hong@naver.com` · `카카오 간편가입 · 이메일 없음` · `아이디 없음 · 이메일 없음`
 */
export function formatQuickPendingIdentity(input: {
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  signupMethods?: QuickSignupMethod[] | null;
}): string {
  const username = String(input.username ?? "").trim();
  const email = String(input.email ?? "").trim();
  const social = (input.signupMethods ?? []).find((m) => m.kind === "signup");
  const idPart = username ? `@${username}` : social ? `${social.label} 간편가입` : "아이디 없음";
  return `${idPart} · ${email || "이메일 없음"}`;
}

/** "01012345678" → "010-1234-5678" (02 지역번호는 자릿수에 맞게) · 소셜 자리값(oauth:...)은 "" */
export function formatQuickPhone(phone: string | null | undefined): string {
  if (isOAuthPlaceholderPhone(phone)) return "";
  const p = normalizeQuickPhone(phone);
  if (!p) return "";
  if (p.startsWith("02")) {
    if (p.length <= 2) return p;
    if (p.length <= 5) return `${p.slice(0, 2)}-${p.slice(2)}`;
    if (p.length <= 9) return `${p.slice(0, 2)}-${p.slice(2, 5)}-${p.slice(5)}`;
    return `${p.slice(0, 2)}-${p.slice(2, 6)}-${p.slice(6, 10)}`;
  }
  if (p.length === 11) return `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}`;
  if (p.length === 10) return `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}`;
  return p;
}

/**
 * 인라인 수정 저장 검증 — 화이트리스트(이름·전화번호·이메일·주소·소개·PB·크루 역할·가입 상태)만 허용.
 *  · 총관리자(platform_role='admin') 계정은 역할·가입 상태 변경 불가
 *  · 크루장(crew_role='owner') 은 역할 변경(크루장 지정으로만) · 가입 상태 변경 불가
 *  · 비밀번호·아이디·플랫폼 권한·크루 배정은 이 폼에서 바꾸지 않는다
 */
export function validateQuickMemberUpdate(
  raw: QuickMemberUpdateInput,
  target: QuickMemberUpdateTarget,
): QuickMemberUpdateResult {
  const patch: QuickMemberUpdatePatch = {};

  // 이름
  if (raw.name !== undefined) {
    const name = String(raw.name).trim();
    if (!name) return { ok: false, error: "이름을 입력해 주세요." };
    if (name.length < 2 || name.length > 30) return { ok: false, error: "이름은 2~30자로 입력해 주세요." };
    if (name !== target.name) patch.name = name;
  }

  // 전화번호
  //  · 소셜 가입 회원(phone = oauth:...)은 실제 번호가 없다 — 입력을 비워 두면 자리값을 그대로 둔다(다른 항목만 수정 가능)
  //  · 실제 번호를 입력하면 정규화 검증 후 자리값을 실제 번호로 교체한다
  if (raw.phone !== undefined) {
    const rawPhone = String(raw.phone ?? "").trim();
    if (!rawPhone && isOAuthPlaceholderPhone(target.phone)) {
      // keep placeholder — no patch
    } else {
      const phone = normalizeQuickPhone(rawPhone);
      if (!isValidQuickPhone(phone)) return { ok: false, error: "전화번호를 정확히 입력해 주세요." };
      if (phone !== (target.phone ?? "")) patch.phone = phone;
    }
  }

  // 이메일 (비우면 null)
  if (raw.email !== undefined) {
    const email = String(raw.email ?? "").trim().toLowerCase();
    if (email) {
      if (email.length > 120) return { ok: false, error: "이메일이 너무 깁니다." };
      if (!isQuickEmailLike(email)) return { ok: false, error: "이메일 형식을 확인해 주세요." };
    }
    const next = email || null;
    if (next !== (target.email ?? null)) patch.email = next;
  }

  // 주소 · 한 줄 소개
  if (raw.address !== undefined) {
    const address = String(raw.address ?? "").trim().slice(0, 200);
    if (address !== (target.address ?? "")) patch.address = address || null;
  }
  if (raw.bio !== undefined) {
    const bio = String(raw.bio ?? "").trim().slice(0, 300);
    if (bio !== (target.bio ?? "")) patch.bio = bio || null;
  }

  // PB (5K · 10K · 하프 · 풀)
  const pbPairs: Array<[keyof QuickMemberUpdateInput, keyof QuickMemberUpdatePatch, string | null | undefined]> = [
    ["pb5k", "pb_5k", target.pb_5k],
    ["pb10k", "pb_10k", target.pb_10k],
    ["pbHalf", "pb_half", target.pb_half],
    ["pbFull", "pb_full", target.pb_full],
  ];
  for (const [inputKey, patchKey, current] of pbPairs) {
    if (raw[inputKey] === undefined) continue;
    const value = String(raw[inputKey] ?? "").trim().slice(0, 20);
    if (value !== (current ?? "")) {
      (patch as Record<string, unknown>)[patchKey] = value || null;
    }
  }

  // 크루 역할 (크루원 ↔ 운영진)
  if (raw.crewRole !== undefined && raw.crewRole !== target.crew_role) {
    if (target.platform_role === "admin") {
      return { ok: false, error: "총관리자 계정은 크루 역할을 바꿀 수 없습니다." };
    }
    if (target.crew_role === "owner") {
      return { ok: false, error: "크루장 역할은 기존 회원 관리(크루장 지정)에서만 변경할 수 있습니다." };
    }
    if (raw.crewRole !== "member" && raw.crewRole !== "manager") {
      return { ok: false, error: "크루 역할은 크루원 또는 운영진으로만 바꿀 수 있습니다." };
    }
    patch.crew_role = raw.crewRole;
  }

  // 가입 상태 (승인 대기 / 승인 / 거절)
  if (raw.joinStatus !== undefined && raw.joinStatus !== target.join_status) {
    if (target.platform_role === "admin") {
      return { ok: false, error: "총관리자 계정은 가입 상태를 바꿀 수 없습니다." };
    }
    if (target.crew_role === "owner") {
      return { ok: false, error: "크루장의 가입 상태는 바꿀 수 없습니다." };
    }
    if (raw.joinStatus !== "pending" && raw.joinStatus !== "approved" && raw.joinStatus !== "rejected") {
      return { ok: false, error: "가입 상태 값이 올바르지 않습니다." };
    }
    patch.join_status = raw.joinStatus;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: "변경된 내용이 없습니다." };
  }
  return { ok: true, patch };
}

/**
 * 계정 삭제 안전 가드 — 서버 route 와 UI 가 같은 문구·규칙을 쓴다.
 *  · 본인 계정(현재 로그인한 총관리자 자신)은 삭제할 수 없다
 *  · platform_admin(총관리자) 계정은 삭제할 수 없다 — 먼저 권한을 해제해야 한다
 */
export type QuickMemberDeleteTarget = {
  id: string;
  name: string;
  platformRole: string | null | undefined;
};
export type QuickMemberDeleteGuard = { ok: true } | { ok: false; error: string; status: number };

export const QUICK_DELETE_SELF_ERROR = "현재 로그인한 본인 계정은 삭제할 수 없어요.";
export const QUICK_DELETE_ADMIN_ERROR = "총관리자 계정은 삭제할 수 없어요. 먼저 권한을 해제해 주세요.";

export function validateQuickMemberDelete(
  target: QuickMemberDeleteTarget,
  actorMemberId: string | null | undefined,
): QuickMemberDeleteGuard {
  if (!target?.id) return { ok: false, error: "회원을 선택해 주세요.", status: 400 };
  if (actorMemberId && target.id === actorMemberId) {
    return { ok: false, error: QUICK_DELETE_SELF_ERROR, status: 403 };
  }
  if (target.platformRole === "admin") {
    return { ok: false, error: QUICK_DELETE_ADMIN_ERROR, status: 403 };
  }
  return { ok: true };
}
