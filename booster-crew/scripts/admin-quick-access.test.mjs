/**
 * lib/admin-quick-access.ts 단위 테스트 (외부 의존성 0 — Node 내장 test runner + 타입 스트리핑)
 *   실행: node --experimental-strip-types --test scripts/admin-quick-access.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  ADMIN_MEMBER_SORT_LABEL,
  EMPTY_QUICK_COUNTRY_COUNTS,
  EMPTY_QUICK_SUMMARY,
  QUICK_COUNTRY_CODES,
  QUICK_DELETE_ADMIN_ERROR,
  QUICK_DELETE_SELF_ERROR,
  QUICK_GARMIN_COLOR,
  QUICK_GARMIN_LABEL,
  QUICK_MEMBER_MAX_LIMIT,
  QUICK_MEMBER_PAGE_SIZE,
  QUICK_MEMBER_SORT_LABEL,
  adminMemberSortDefaultDir,
  adminMemberSortSummaryLabel,
  buildQuickCrewCardOptions,
  buildQuickMemberCountryOrFilter,
  buildQuickMemberSummaryText,
  buildQuickSignupMethods,
  buildQuickSummary,
  calcQuickAge,
  compareAdminMembers,
  compareQuickMembers,
  countQuickGarminConnected,
  countQuickMembersByCountry,
  filterQuickMembersByCountry,
  filterQuickMembersByGarmin,
  formatQuickBirth,
  formatQuickLastActive,
  formatQuickPendingIdentity,
  formatQuickPhone,
  formatQuickSignupMethods,
  isOAuthPlaceholderPhone,
  isQuickMemberGarminConnected,
  normalizeQuickCountryCounts,
  normalizeQuickMemberCountry,
  normalizeQuickMemberCountryFilter,
  normalizeQuickGarminFilter,
  normalizeQuickMemberPaging,
  normalizeQuickMemberSort,
  normalizeQuickPhone,
  normalizeQuickSearchQuery,
  oauthProviderFromPlaceholderPhone,
  quickActivityLabel,
  quickCountryBadgeLabel,
  quickCountryChipLabel,
  quickCountryDetailLabel,
  quickCountryFilterLabel,
  quickCrewRoleLabel,
  quickGenderLabel,
  quickGarminChipLabel,
  quickJoinStatusLabel,
  quickSortDefaultDir,
  quickSortSummaryLabel,
  quickSocialProviderLabel,
  quickSourceLabel,
  validateQuickMemberDelete,
  validateQuickMemberUpdate,
} from "../lib/admin-quick-access.ts";
import { formatPhone, formatPhoneInput } from "../lib/format.ts";

test("요약 배지 — 승인 대기 인원 = 가입 신청 + 추가 크루 신청, 개설 대기 크루는 별도", () => {
  assert.deepEqual(EMPTY_QUICK_SUMMARY, {
    pendingMemberCount: 0,
    pendingApplicationCount: 0,
    pendingCrewCount: 0,
    pendingCount: 0,
  });
  assert.deepEqual(buildQuickSummary(3, 2, 1), {
    pendingMemberCount: 3,
    pendingApplicationCount: 2,
    pendingCrewCount: 1,
    pendingCount: 5,
  });
  // 음수·비숫자는 0 으로 방어
  assert.deepEqual(buildQuickSummary(-3, Number.NaN, "2"), {
    pendingMemberCount: 0,
    pendingApplicationCount: 0,
    pendingCrewCount: 2,
    pendingCount: 0,
  });
});

test("검색어 정제 — 공백·제한 길이·PostgREST or 필터 문자 제거", () => {
  assert.equal(normalizeQuickSearchQuery("  조용규  "), "조용규");
  assert.equal(normalizeQuickSearchQuery("R2R"), "R2R");
  assert.equal(normalizeQuickSearchQuery("울산 러닝클래스"), "울산 러닝클래스");
  assert.equal(normalizeQuickSearchQuery("a,b(c)%d"), "a b c d");
  assert.equal(normalizeQuickSearchQuery("x".repeat(100)).length, 60);
  assert.equal(normalizeQuickSearchQuery(null), "");
  assert.equal(normalizeQuickSearchQuery(undefined), "");
});

test("회원 목록 페이징 정제 — 기본 200명 · 최대 500명 · 없음/음수/비숫자는 기본값", () => {
  assert.equal(QUICK_MEMBER_PAGE_SIZE, 200);
  assert.equal(QUICK_MEMBER_MAX_LIMIT, 500);
  assert.deepEqual(normalizeQuickMemberPaging(undefined, undefined), { limit: 200, offset: 0 });
  assert.deepEqual(normalizeQuickMemberPaging(null, null), { limit: 200, offset: 0 });
  assert.deepEqual(normalizeQuickMemberPaging("", ""), { limit: 200, offset: 0 });
  assert.deepEqual(normalizeQuickMemberPaging("50", "10"), { limit: 50, offset: 10 });
  assert.deepEqual(normalizeQuickMemberPaging("9999", "-5"), { limit: 500, offset: 0 });
  assert.deepEqual(normalizeQuickMemberPaging("abc", "xyz"), { limit: 200, offset: 0 });
  assert.deepEqual(normalizeQuickMemberPaging(0, 12), { limit: 200, offset: 12 });
  assert.deepEqual(normalizeQuickMemberPaging(12.9, 3.7), { limit: 12, offset: 3 });
});

test("회원 목록 정렬 정제 — 가입순·접속일순 기본 내림↓, ㄱㄴㄷ순 기본 오름↑ · 모르는 값은 가입순", () => {
  assert.deepEqual(QUICK_MEMBER_SORT_LABEL, { joined: "가입순", active: "접속일순", name: "ㄱㄴㄷ순" });
  assert.equal(quickSortDefaultDir("joined"), "desc");
  assert.equal(quickSortDefaultDir("active"), "desc");
  assert.equal(quickSortDefaultDir("name"), "asc");
  assert.deepEqual(normalizeQuickMemberSort(undefined, undefined), { sort: "joined", dir: "desc" });
  assert.deepEqual(normalizeQuickMemberSort(null, null), { sort: "joined", dir: "desc" });
  assert.deepEqual(normalizeQuickMemberSort("active", null), { sort: "active", dir: "desc" });
  assert.deepEqual(normalizeQuickMemberSort("active", "asc"), { sort: "active", dir: "asc" });
  assert.deepEqual(normalizeQuickMemberSort("name", ""), { sort: "name", dir: "asc" });
  assert.deepEqual(normalizeQuickMemberSort("name", "desc"), { sort: "name", dir: "desc" });
  assert.deepEqual(normalizeQuickMemberSort("bogus", "up"), { sort: "joined", dir: "desc" });
  assert.equal(quickSortSummaryLabel({ sort: "joined", dir: "desc" }), "최신 가입순");
  assert.equal(quickSortSummaryLabel({ sort: "joined", dir: "asc" }), "가입 오래된순");
  assert.equal(quickSortSummaryLabel({ sort: "active", dir: "desc" }), "최근 접속순");
  assert.equal(quickSortSummaryLabel({ sort: "name", dir: "asc" }), "ㄱㄴㄷ순");
});

test("회원 목록 정렬 비교자 — 가입순 · 접속일순(기록 없음은 항상 맨 뒤) · ㄱㄴㄷ순", () => {
  const rows = [
    { id: "a", name: "박하늘", createdAt: "2026-12-20T00:00:00Z", lastActiveAt: "2026-12-24T00:00:00Z" },
    { id: "b", name: "김가람", createdAt: "2026-12-22T00:00:00Z", lastActiveAt: null },
    { id: "c", name: "강나루", createdAt: "2026-12-21T00:00:00Z", lastActiveAt: "2026-12-26T00:00:00Z" },
    { id: "d", name: "하루", createdAt: "2026-12-23T00:00:00Z", lastActiveAt: "2026-12-21T00:00:00Z" },
  ];
  const ids = (sort, dir) => [...rows].sort((x, y) => compareQuickMembers(x, y, sort, dir)).map((r) => r.id);
  // 가입순 — 내림(최신 먼저) / 오름(오래된 먼저)
  assert.deepEqual(ids("joined", "desc"), ["d", "b", "c", "a"]);
  assert.deepEqual(ids("joined", "asc"), ["a", "c", "b", "d"]);
  // 접속일순 — 기록 없는 b 는 방향과 무관하게 항상 맨 뒤
  assert.deepEqual(ids("active", "desc"), ["c", "a", "d", "b"]);
  assert.deepEqual(ids("active", "asc"), ["d", "a", "c", "b"]);
  // ㄱㄴㄷ순 — localeCompare('ko') 가나다순 / 역순
  const ko = (list) => [...list].sort((x, y) => x.localeCompare(y, "ko"));
  const names = (sort, dir) => [...rows].sort((x, y) => compareQuickMembers(x, y, sort, dir)).map((r) => r.name);
  assert.deepEqual(names("name", "asc"), ko(rows.map((r) => r.name)));
  assert.deepEqual(names("name", "desc"), ko(rows.map((r) => r.name)).reverse());
});

test("마지막 접속일 표시 — KST 기준 오늘 HH:mm / 어제 / N일 전 (MM.DD) / YYYY.MM.DD / 접속 기록 없음", () => {
  // KST 2026-12-26 09:30
  const now = Date.UTC(2026, 11, 26, 0, 30);
  assert.equal(formatQuickLastActive("2026-12-26T00:12:00Z", now), "오늘 09:12");
  assert.equal(formatQuickLastActive("2026-12-25T05:00:00Z", now), "어제");
  assert.equal(formatQuickLastActive("2026-12-23T01:00:00Z", now), "3일 전 (12.23)");
  assert.equal(formatQuickLastActive("2026-12-21T01:00:00Z", now), "2026.12.21");
  // KST 자정 경계 — 2026-12-25T15:00Z = KST 12-26 00:00(오늘), 14:59Z = KST 12-25 23:59(어제)
  assert.equal(formatQuickLastActive("2026-12-25T15:00:00Z", now), "오늘 00:00");
  assert.equal(formatQuickLastActive("2026-12-25T14:59:00Z", now), "어제");
  assert.equal(formatQuickLastActive(null, now), "접속 기록 없음");
  assert.equal(formatQuickLastActive(undefined, now), "접속 기록 없음");
  assert.equal(formatQuickLastActive("not-a-date", now), "접속 기록 없음");
});

test("전화번호 정규화·표시", () => {
  assert.equal(normalizeQuickPhone("010-1234-5678"), "01012345678");
  assert.equal(normalizeQuickPhone("+82 10-1234-5678"), "01012345678");
  assert.equal(normalizeQuickPhone("1012345678"), "01012345678");
  assert.equal(formatQuickPhone("01012345678"), "010-1234-5678");
  assert.equal(formatQuickPhone("021234567"), "02-123-4567");
  assert.equal(formatQuickPhone(""), "");
});

test("소셜 가입 자리값(oauth:) — 가짜 전화번호로 표시하지 않는다", () => {
  // 카카오 소셜 회원 원스텝의 실제 저장값: oauth:kakao:5294116676 → 예전엔 529-411-6676 으로 보였다
  assert.equal(isOAuthPlaceholderPhone("oauth:kakao:5294116676"), true);
  assert.equal(isOAuthPlaceholderPhone("oauth:google:109876543210"), true);
  assert.equal(isOAuthPlaceholderPhone(" OAUTH:NAVER:abc "), true);
  assert.equal(isOAuthPlaceholderPhone("01012345678"), false);
  assert.equal(isOAuthPlaceholderPhone(""), false);
  assert.equal(isOAuthPlaceholderPhone(null), false);
  assert.equal(isOAuthPlaceholderPhone(undefined), false);
  // 공통 헬퍼(상세·목록·/admin 표·계정 화면) 모두 빈 값 → 화면에서 「-」/「연락처 없음」으로 대체
  assert.equal(formatQuickPhone("oauth:kakao:5294116676"), "");
  assert.equal(formatQuickPhone("oauth:google:109876543210"), "");
  assert.equal(formatPhone("oauth:kakao:5294116676"), "");
  assert.equal(formatPhoneInput("oauth:kakao:5294116676"), "");
  // 일반 번호는 그대로 포맷
  assert.equal(formatPhone("01012345678"), "010-1234-5678");
  assert.equal(formatPhoneInput("01012345678"), "010-1234-5678");
});

test("계정 삭제 안전 가드 — 본인 계정·총관리자 계정은 삭제 불가", () => {
  const normal = { id: "m1", name: "조용규", platformRole: "member" };
  assert.deepEqual(validateQuickMemberDelete(normal, "admin-1"), { ok: true });
  // 본인 계정
  assert.deepEqual(validateQuickMemberDelete(normal, "m1"), {
    ok: false,
    error: QUICK_DELETE_SELF_ERROR,
    status: 403,
  });
  assert.equal(QUICK_DELETE_SELF_ERROR, "현재 로그인한 본인 계정은 삭제할 수 없어요.");
  // 총관리자(platform_admin) 계정 — 다른 관리자가 시도해도 거부
  const admin = { id: "m2", name: "운영자", platformRole: "admin" };
  assert.deepEqual(validateQuickMemberDelete(admin, "admin-1"), {
    ok: false,
    error: QUICK_DELETE_ADMIN_ERROR,
    status: 403,
  });
  assert.equal(QUICK_DELETE_ADMIN_ERROR, "총관리자 계정은 삭제할 수 없어요. 먼저 권한을 해제해 주세요.");
  // 본인이자 총관리자 → 본인 계정 문구 우선
  assert.equal(validateQuickMemberDelete(admin, "m2").error, QUICK_DELETE_SELF_ERROR);
  // 빈 id
  assert.equal(validateQuickMemberDelete({ id: "", name: "", platformRole: "member" }, "admin-1").ok, false);
});

test("/admin 전체 회원 정렬 — 가입순·접속일순·ㄱㄴㄷ순·이번 달(monthKm) + ↑/↓", () => {
  assert.deepEqual(ADMIN_MEMBER_SORT_LABEL, {
    joined: "가입순",
    active: "접속일순",
    name: "ㄱㄴㄷ순",
    month: "이번 달",
  });
  assert.equal(adminMemberSortDefaultDir("joined"), "desc");
  assert.equal(adminMemberSortDefaultDir("active"), "desc");
  assert.equal(adminMemberSortDefaultDir("name"), "asc");
  assert.equal(adminMemberSortDefaultDir("month"), "desc");
  assert.equal(adminMemberSortSummaryLabel({ sort: "month", dir: "desc" }), "이번 달 거리 많은순");
  assert.equal(adminMemberSortSummaryLabel({ sort: "month", dir: "asc" }), "이번 달 거리 적은순");
  assert.equal(adminMemberSortSummaryLabel({ sort: "joined", dir: "desc" }), "최신 가입순");
  assert.equal(adminMemberSortSummaryLabel({ sort: "name", dir: "asc" }), "ㄱㄴㄷ순");

  const rows = [
    { id: "a", name: "박하늘", createdAt: "2026-12-20T00:00:00Z", lastActiveAt: "2026-12-24T00:00:00Z", monthKm: 10.5 },
    { id: "b", name: "김가람", createdAt: "2026-12-22T00:00:00Z", lastActiveAt: null, monthKm: 0 },
    { id: "c", name: "강나루", createdAt: "2026-12-21T00:00:00Z", lastActiveAt: "2026-12-26T00:00:00Z", monthKm: 57.1 },
    { id: "d", name: "하루", createdAt: "2026-12-23T00:00:00Z", lastActiveAt: "2026-12-21T00:00:00Z", monthKm: 10.5 },
  ];
  const ids = (sort, dir) => [...rows].sort((x, y) => compareAdminMembers(x, y, sort, dir)).map((r) => r.id);
  // 이번 달 — 내림(많은순) / 오름(적은순) · 동점 10.5(a·d)은 최신 가입(d) → a 순
  assert.deepEqual(ids("month", "desc"), ["c", "d", "a", "b"]);
  assert.deepEqual(ids("month", "asc"), ["b", "d", "a", "c"]);
  // 기존 3종은 총회원 정렬 규칙을 그대로 따른다
  assert.deepEqual(ids("joined", "desc"), ["d", "b", "c", "a"]);
  assert.deepEqual(ids("joined", "asc"), ["a", "c", "b", "d"]);
  assert.deepEqual(ids("active", "desc"), ["c", "a", "d", "b"]);
  assert.deepEqual(ids("active", "asc"), ["d", "a", "c", "b"]);
});

test("만 나이 계산 — 생년월일 6자리 + 성별 1자리(세기 구분), 생일 전후", () => {
  // 1986-12-13 남(1) — 2026-12-26 기준 아직 생일 지남 → 40세
  assert.equal(calcQuickAge("861213", "1", "2026-12-26"), 40);
  // 생일 전날
  assert.equal(calcQuickAge("861213", "1", "2026-12-12"), 39);
  // 2000년대(3·4) — 2001-03-05 여(4) → 2026-03-05 만 25세
  assert.equal(calcQuickAge("010305", "4", "2026-03-05"), 25);
  // 성별 자리 없으면 올해 연도 기준 세기 추정
  assert.equal(calcQuickAge("050101", null, "2026-12-26"), 21);
  // 잘못된 값
  assert.equal(calcQuickAge("", "1", "2026-12-26"), null);
  assert.equal(calcQuickAge("abcdef", "1", "2026-12-26"), null);
  assert.equal(calcQuickAge("999999", "1", "2026-12-26"), null);
  assert.equal(calcQuickAge("861213", "1", ""), null);
});

test("생년월일·성별 표시", () => {
  assert.equal(quickGenderLabel("1"), "남성");
  assert.equal(quickGenderLabel("2"), "여성");
  assert.equal(quickGenderLabel("3"), "남성");
  assert.equal(quickGenderLabel("4"), "여성");
  assert.equal(quickGenderLabel(""), "");
  assert.equal(formatQuickBirth("861213", "1"), "1986.12.13 (남성)");
  assert.equal(formatQuickBirth("010305", "4"), "2001.03.05 (여성)");
  assert.equal(formatQuickBirth("", "1"), "");
});

test("라벨 헬퍼 — 가입 상태 · 크루 역할 · 활동 · 기록 출처", () => {
  assert.equal(quickJoinStatusLabel("pending"), "승인 대기");
  assert.equal(quickJoinStatusLabel("approved"), "승인됨");
  assert.equal(quickJoinStatusLabel("rejected"), "거절됨");
  assert.equal(quickJoinStatusLabel(null), "-");
  assert.equal(quickCrewRoleLabel("owner"), "크루장");
  assert.equal(quickCrewRoleLabel("manager"), "운영진");
  assert.equal(quickCrewRoleLabel("member"), "크루원");
  assert.equal(quickActivityLabel("TREADMILL_RUN"), "트레드밀");
  assert.equal(quickActivityLabel("UNKNOWN"), "러닝");
  assert.equal(quickSourceLabel("garmin"), "가민");
});

const baseTarget = {
  id: "m1",
  name: "조용규",
  phone: "01068881088",
  email: "choyong1088@naver.com",
  address: "경기 오산시",
  bio: null,
  pb_5k: "20:00",
  pb_10k: null,
  pb_half: null,
  pb_full: null,
  crew_role: "member",
  join_status: "pending",
  platform_role: "member",
};

test("인라인 수정 검증 — 바뀐 항목만 patch 로, 화이트리스트 밖은 무시", () => {
  // 전부 기존 값과 같으면 변경 없음 오류
  const same = validateQuickMemberUpdate(
    {
      name: "조용규",
      phone: "010-6888-1088",
      email: "CHOYONG1088@naver.com",
      address: "경기 오산시",
      bio: "",
      pb5k: "20:00",
    },
    baseTarget,
  );
  assert.equal(same.ok, false);
  assert.equal(same.error, "변경된 내용이 없습니다.");

  // 이름·전화·이메일·주소·소개·PB 변경
  const changed = validateQuickMemberUpdate(
    {
      name: " 조용규2 ",
      phone: "010-1234-5678",
      email: "new@example.com",
      address: "",
      bio: "  운영 메모  ",
      pb5k: "",
      pb10k: "41:00",
      crewRole: "manager",
      joinStatus: "approved",
      // 화이트리스트 밖 키는 무시된다
      platformRole: "admin",
      password_hash: "x",
    },
    baseTarget,
  );
  assert.equal(changed.ok, true);
  assert.deepEqual(changed.patch, {
    name: "조용규2",
    phone: "01012345678",
    email: "new@example.com",
    address: null,
    bio: "운영 메모",
    pb_5k: null,
    pb_10k: "41:00",
    crew_role: "manager",
    join_status: "approved",
  });
  assert.equal("platformRole" in changed.patch, false);
  assert.equal("password_hash" in changed.patch, false);
});

test("인라인 수정 검증 — 입력 규칙 오류", () => {
  assert.equal(validateQuickMemberUpdate({ name: " " }, baseTarget).error, "이름을 입력해 주세요.");
  assert.equal(validateQuickMemberUpdate({ name: "김" }, baseTarget).error, "이름은 2~30자로 입력해 주세요.");
  assert.equal(validateQuickMemberUpdate({ name: "가".repeat(31) }, baseTarget).error, "이름은 2~30자로 입력해 주세요.");
  assert.equal(validateQuickMemberUpdate({ phone: "12345" }, baseTarget).error, "전화번호를 정확히 입력해 주세요.");
  assert.equal(validateQuickMemberUpdate({ email: "not-an-email" }, baseTarget).error, "이메일 형식을 확인해 주세요.");
  assert.equal(validateQuickMemberUpdate({ crewRole: "owner" }, baseTarget).error, "크루 역할은 크루원 또는 운영진으로만 바꿀 수 있습니다.");
  assert.equal(validateQuickMemberUpdate({ joinStatus: "banned" }, baseTarget).error, "가입 상태 값이 올바르지 않습니다.");
  // 이메일 비우면 null 로 저장
  const cleared = validateQuickMemberUpdate({ email: "  " }, baseTarget);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.patch.email, null);
});

test("인라인 수정 검증 — 소셜 가입 회원의 자리값 전화번호는 빈 입력이면 그대로 둔다", () => {
  const social = { ...baseTarget, phone: "oauth:kakao:5294116676" };
  // 빈 전화번호로 이름만 바꾸면 자리값은 유지되고 이름만 patch
  const renamed = validateQuickMemberUpdate({ name: "원스텝2", phone: "" }, social);
  assert.equal(renamed.ok, true);
  assert.deepEqual(renamed.patch, { name: "원스텝2" });
  // 전화번호만 빈 값이면 변경 없음 오류(자리값은 남아 있으므로 유지)
  assert.equal(validateQuickMemberUpdate({ phone: "" }, social).error, "변경된 내용이 없습니다.");
  // 실제 번호를 입력하면 자리값을 실제 번호로 교체
  const withPhone = validateQuickMemberUpdate({ phone: "010-2222-3333" }, social);
  assert.equal(withPhone.ok, true);
  assert.deepEqual(withPhone.patch, { phone: "01022223333" });
  // 일반 회원은 빈 전화번호를 여전히 거부
  assert.equal(validateQuickMemberUpdate({ phone: "" }, baseTarget).error, "전화번호를 정확히 입력해 주세요.");
});

test("인라인 수정 검증 — 총관리자·크루장 보호", () => {
  const admin = { ...baseTarget, platform_role: "admin", join_status: "approved", crew_role: "owner" };
  assert.equal(
    validateQuickMemberUpdate({ crewRole: "manager" }, admin).error,
    "총관리자 계정은 크루 역할을 바꿀 수 없습니다.",
  );
  assert.equal(
    validateQuickMemberUpdate({ joinStatus: "pending" }, admin).error,
    "총관리자 계정은 가입 상태를 바꿀 수 없습니다.",
  );
  // 총관리자도 기본 정보(이름 등)는 수정 가능
  const adminName = validateQuickMemberUpdate({ name: "새 이름" }, admin);
  assert.equal(adminName.ok, true);
  assert.deepEqual(adminName.patch, { name: "새 이름" });

  const owner = { ...baseTarget, crew_role: "owner", join_status: "approved" };
  assert.equal(
    validateQuickMemberUpdate({ crewRole: "manager" }, owner).error,
    "크루장 역할은 기존 회원 관리(크루장 지정)에서만 변경할 수 있습니다.",
  );
  assert.equal(
    validateQuickMemberUpdate({ joinStatus: "rejected" }, owner).error,
    "크루장의 가입 상태는 바꿀 수 없습니다.",
  );
});

test("크루 카드 전환 칩 — 주 크루를 맨 앞으로 · 같은 크루 중복 제거 · 빈 이름/색상 보정", () => {
  const ms = (id, name, color, isPrimary) => ({
    crewId: id,
    crewName: name,
    crewColor: color,
    role: "member",
    joinStatus: "approved",
    isPrimary,
    isCompetitionCrew: false,
    joinedAt: "2026-12-21T00:00:00Z",
  });
  const options = buildQuickCrewCardOptions([
    ms("crew-b", "오산 러닝클럽", "#f97316", false),
    ms("crew-a", "부스터 러닝크루", "#2563eb", true),
    ms("crew-b", "오산 러닝클럽", "#f97316", false),
    ms("", "이름없음", "#000000", false),
  ]);
  assert.deepEqual(options, [
    { crewId: "crew-a", crewName: "부스터 러닝크루", crewColor: "#2563eb" },
    { crewId: "crew-b", crewName: "오산 러닝클럽", crewColor: "#f97316" },
  ]);
  // 주 크루가 없으면 들어온 순서 그대로 · 빈 이름/색상은 기본값
  assert.deepEqual(buildQuickCrewCardOptions([ms("crew-z", "", "", false)]), [
    { crewId: "crew-z", crewName: "-", crewColor: "#2563eb" },
  ]);
  // 소속 크루 없음 → 빈 목록
  assert.deepEqual(buildQuickCrewCardOptions([]), []);
});

/* ── 가입 수단(로그인 방식) ───────────────────────────────────────────── */

test("가입 수단 — 소셜 자리값(oauth:<provider>:…)만 있으면 그 소셜 하나만", () => {
  assert.equal(oauthProviderFromPlaceholderPhone("oauth:kakao:5294116676"), "kakao");
  assert.equal(oauthProviderFromPlaceholderPhone("oauth:google:113587750585415091888"), "google");
  assert.equal(oauthProviderFromPlaceholderPhone("oauth:naver:abc123"), "naver");
  assert.equal(oauthProviderFromPlaceholderPhone("01012345678"), null);
  assert.equal(oauthProviderFromPlaceholderPhone(null), null);

  const kakao = buildQuickSignupMethods({ phone: "oauth:kakao:5294116676", username: null, passwordHash: null });
  assert.deepEqual(kakao, [{ key: "kakao", badge: "카카오", label: "카카오", kind: "signup" }]);
  assert.equal(formatQuickSignupMethods(kakao), "카카오");

  // oauth 연결 행이 지워졌어도 자리값만으로 카카오가 나와야 한다
  const google = buildQuickSignupMethods({
    phone: "oauth:google:113587750585415091888",
    email: "allakj22@gmail.com",
    oauthProviders: [],
  });
  assert.deepEqual(google, [{ key: "google", badge: "구글", label: "구글", kind: "signup" }]);
  assert.equal(formatQuickSignupMethods(google), "구글");
});

test("가입 수단 — 일반 계정(아이디·이메일) · 레거시(전화번호) · 복수 연결", () => {
  const general = buildQuickSignupMethods({
    phone: "01012345678",
    username: "runner01",
    passwordHash: "scrypt$abc",
    email: "runner@example.com",
  });
  assert.deepEqual(general, [{ key: "general", badge: "일반", label: "일반(아이디·이메일)", kind: "general" }]);
  assert.equal(formatQuickSignupMethods(general), "일반(아이디·이메일)");

  // 아이디·비밀번호 없이 연락처로만 만든 레거시 계정
  const legacy = buildQuickSignupMethods({ phone: "01012345678", username: null, passwordHash: null });
  assert.deepEqual(legacy, [{ key: "general", badge: "일반", label: "일반(전화번호)", kind: "general" }]);

  // 일반 계정 + 카카오 연결 → 카카오 · 일반
  const linkedGeneral = buildQuickSignupMethods({
    phone: "01012345678",
    username: "runner01",
    passwordHash: "scrypt$abc",
    oauthProviders: ["kakao"],
  });
  assert.deepEqual(linkedGeneral, [
    { key: "kakao", badge: "카카오", label: "카카오", kind: "linked" },
    { key: "general", badge: "일반", label: "일반(아이디·이메일)", kind: "general" },
  ]);
  assert.equal(formatQuickSignupMethods(linkedGeneral), "카카오 · 일반(아이디·이메일)");

  // 소셜 가입 회원이 나중에 아이디·비밀번호를 등록 → 카카오 · 일반
  const socialPlusGeneral = buildQuickSignupMethods({
    phone: "oauth:kakao:5294116676",
    username: "runner01",
    passwordHash: "scrypt$abc",
    oauthProviders: ["kakao", "google"],
  });
  assert.deepEqual(socialPlusGeneral.map((m) => m.badge), ["카카오", "구글", "일반"]);
  // 같은 소셜 중복은 한 번만 · 가입한 소셜(자리값)이 맨 앞
  assert.equal(socialPlusGeneral[0].kind, "signup");
  assert.equal(socialPlusGeneral[1].kind, "linked");
});

test("가입 수단 — 네이버·모르는 provider·빈 값", () => {
  assert.equal(quickSocialProviderLabel("naver"), "네이버");
  assert.equal(quickSocialProviderLabel("KAKAO"), "카카오");
  assert.equal(quickSocialProviderLabel("apple"), "APPLE");
  assert.equal(quickSocialProviderLabel(null), "");

  const naver = buildQuickSignupMethods({ phone: "oauth:naver:xyz987", oauthProviders: ["naver"] });
  assert.deepEqual(naver, [{ key: "naver", badge: "네이버", label: "네이버", kind: "signup" }]);

  assert.deepEqual(buildQuickSignupMethods({ phone: null }), []);
  assert.equal(formatQuickSignupMethods([]), "-");
  assert.equal(formatQuickSignupMethods(null), "-");
});

test("가입 대기 카드 계정 줄 — 소셜 간편가입은 아이디 대신 · 카카오 간편가입", () => {
  // 박희원 님 케이스 — 카카오 가입(이메일 미동의 · 아이디 없음 · 전화 자리값)
  const kakaoMethods = buildQuickSignupMethods({
    phone: "oauth:kakao:5297819719",
    username: null,
    passwordHash: null,
    email: null,
  });
  assert.equal(
    formatQuickPendingIdentity({
      username: null,
      email: null,
      phone: "oauth:kakao:5297819719",
      signupMethods: kakaoMethods,
    }),
    "카카오 간편가입 · 이메일 없음",
  );
  // 구글 간편가입에 이메일이 있으면 그대로 표시
  assert.equal(
    formatQuickPendingIdentity({
      username: null,
      email: "runner@gmail.com",
      phone: "oauth:google:123456",
      signupMethods: buildQuickSignupMethods({ phone: "oauth:google:123456" }),
    }),
    "구글 간편가입 · runner@gmail.com",
  );
  // 일반 가입 — 아이디·이메일 그대로
  assert.equal(
    formatQuickPendingIdentity({
      username: "hong01",
      email: "hong@naver.com",
      phone: "01012345678",
      signupMethods: buildQuickSignupMethods({
        phone: "01012345678",
        username: "hong01",
        passwordHash: "scrypt$abc",
        email: "hong@naver.com",
      }),
    }),
    "@hong01 · hong@naver.com",
  );
  // 일반 가입인데 아이디·이메일이 비어 있으면 기존과 같이 「없음」
  assert.equal(
    formatQuickPendingIdentity({ username: null, email: null, phone: null, signupMethods: [] }),
    "아이디 없음 · 이메일 없음",
  );
});

test("총회원 국가 — 원본 country 정제(null·미지정·모르는 값은 KR), 필터 쿼리 정제", () => {
  assert.deepEqual(QUICK_COUNTRY_CODES, ["KR", "SG", "MY", "PH"]);
  // null·빈 값·대소문자·모르는 값 모두 안전하게 KR
  assert.equal(normalizeQuickMemberCountry(null), "KR");
  assert.equal(normalizeQuickMemberCountry(undefined), "KR");
  assert.equal(normalizeQuickMemberCountry(""), "KR");
  assert.equal(normalizeQuickMemberCountry("kr"), "KR");
  assert.equal(normalizeQuickMemberCountry("sg"), "SG");
  assert.equal(normalizeQuickMemberCountry(" my "), "MY");
  assert.equal(normalizeQuickMemberCountry("PH"), "PH");
  assert.equal(normalizeQuickMemberCountry("JP"), "KR");

  // 필터 쿼리 — 모르는 값·빈 값은 전체(all)
  assert.equal(normalizeQuickMemberCountryFilter(null), "all");
  assert.equal(normalizeQuickMemberCountryFilter(""), "all");
  assert.equal(normalizeQuickMemberCountryFilter("all"), "all");
  assert.equal(normalizeQuickMemberCountryFilter("kr"), "KR");
  assert.equal(normalizeQuickMemberCountryFilter("SG"), "SG");
  assert.equal(normalizeQuickMemberCountryFilter("MY"), "MY");
  assert.equal(normalizeQuickMemberCountryFilter("PH"), "PH");
  assert.equal(normalizeQuickMemberCountryFilter("JP"), "all");
});

test("총회원 국가 배지·칩·상세 라벨 — KR 은 국기만, 해외는 국기 + 코드", () => {
  assert.equal(quickCountryBadgeLabel("KR"), "🇰🇷");
  assert.equal(quickCountryBadgeLabel(null), "🇰🇷");
  assert.equal(quickCountryBadgeLabel("SG"), "🇸🇬 SG");
  assert.equal(quickCountryBadgeLabel("MY"), "🇲🇾 MY");
  assert.equal(quickCountryBadgeLabel("PH"), "🇵🇭 PH");
  assert.equal(quickCountryChipLabel("KR"), "🇰🇷 KR");
  assert.equal(quickCountryChipLabel("PH"), "🇵🇭 PH");
  assert.equal(quickCountryFilterLabel("all"), "전체");
  assert.equal(quickCountryFilterLabel("SG"), "🇸🇬 SG");
  assert.equal(quickCountryDetailLabel("SG"), "🇸🇬 싱가포르 (SG)");
  assert.equal(quickCountryDetailLabel(null), "🇰🇷 대한민국 (KR)");
});

test("총회원 국가별 필터링 — null 은 KR 로 묶이고, 검색·정렬 조합에서도 함께 동작한다", () => {
  const members = [
    { id: "a", name: "박하늘", createdAt: "2026-12-20T00:00:00Z", lastActiveAt: "2026-12-24T00:00:00Z", country: null },
    { id: "b", name: "김가람", createdAt: "2026-12-22T00:00:00Z", lastActiveAt: null, country: "KR" },
    { id: "c", name: "Tan Wei", createdAt: "2026-12-21T00:00:00Z", lastActiveAt: "2026-12-26T00:00:00Z", country: "SG" },
    { id: "d", name: "Aisyah", createdAt: "2026-12-23T00:00:00Z", lastActiveAt: "2026-12-21T00:00:00Z", country: "SG" },
    { id: "e", name: "Maria", createdAt: "2026-12-19T00:00:00Z", lastActiveAt: "2026-12-25T00:00:00Z", country: "PH" },
  ];
  // 전체는 그대로
  assert.equal(filterQuickMembersByCountry(members, "all"), members);
  assert.deepEqual(filterQuickMembersByCountry(members, "KR").map((m) => m.id), ["a", "b"]);
  assert.deepEqual(filterQuickMembersByCountry(members, "SG").map((m) => m.id), ["c", "d"]);
  assert.deepEqual(filterQuickMembersByCountry(members, "MY").map((m) => m.id), []);
  assert.deepEqual(filterQuickMembersByCountry(members, "PH").map((m) => m.id), ["e"]);

  // 국가별 수 — null 은 KR
  assert.deepEqual(countQuickMembersByCountry(members), { KR: 2, SG: 2, MY: 0, PH: 1 });
  assert.deepEqual(countQuickMembersByCountry([]), EMPTY_QUICK_COUNTRY_COUNTS);
  assert.deepEqual(normalizeQuickCountryCounts({ KR: "2", SG: 1, MY: -1, PH: "x" }), { KR: 2, SG: 1, MY: 0, PH: 0 });
  assert.deepEqual(normalizeQuickCountryCounts(null), EMPTY_QUICK_COUNTRY_COUNTS);

  // 국가 필터 + 검색(대소문자 무시 부분일치) + 정렬(가입순↓ · ㄱㄴㄷ순↑) 조합
  const searched = members.filter((m) => /tan|mar/i.test(m.name));
  assert.deepEqual(filterQuickMembersByCountry(searched, "SG").map((m) => m.id), ["c"]);
  const sg = filterQuickMembersByCountry(members, "SG");
  assert.deepEqual(
    [...sg].sort((x, y) => compareQuickMembers(x, y, "joined", "desc")).map((m) => m.id),
    ["d", "c"],
  );
  assert.deepEqual(
    [...sg].sort((x, y) => compareQuickMembers(x, y, "name", "asc")).map((m) => m.id),
    ["d", "c"],
  );
  const kr = filterQuickMembersByCountry(members, "KR");
  assert.deepEqual(
    [...kr].sort((x, y) => compareQuickMembers(x, y, "active", "desc")).map((m) => m.id),
    ["a", "b"],
  );
});

test("총회원 국가 필터 PostgREST or 조건 — KR 은 eq.KR OR is.null, 검색 or 필터와 and 묶음", () => {
  // 국가 조건 없음 / 해외(SG·MY·PH)는 검색 or 필터 그대로 (해외는 호출 쪽에서 eq 로 건다)
  assert.equal(buildQuickMemberCountryOrFilter(null, null), null);
  assert.equal(buildQuickMemberCountryOrFilter("name.ilike.%a%", null), "name.ilike.%a%");
  assert.equal(buildQuickMemberCountryOrFilter("name.ilike.%a%", "SG"), "name.ilike.%a%");
  assert.equal(buildQuickMemberCountryOrFilter(null, "PH"), null);
  // KR 단독 — country.eq.KR,country.is.null
  assert.equal(buildQuickMemberCountryOrFilter(null, "KR"), "country.eq.KR,country.is.null");
  // 검색 + KR — and(or(검색),or(KR))
  assert.equal(
    buildQuickMemberCountryOrFilter("name.ilike.%김%,email.ilike.%김%", "KR"),
    "and(or(name.ilike.%김%,email.ilike.%김%),or(country.eq.KR,country.is.null))",
  );
});

test("총회원 요약 문구 — 전체/국가 필터 · 검색어 · 정렬을 모두 반영", () => {
  const sortSummary = quickSortSummaryLabel({ sort: "joined", dir: "desc" });
  // 전체 보기 — 기존 문구 그대로
  assert.equal(
    buildQuickMemberSummaryText({ query: "", matchedTotal: 83, totalMembers: 83, country: "all", sortSummary }),
    "전체 83명 (최신 가입순) · 이름·아이디·이메일·전화번호·크루명으로 검색",
  );
  // 국가 필터 — SG 2명
  assert.equal(
    buildQuickMemberSummaryText({ query: "", matchedTotal: 2, totalMembers: 83, country: "SG", sortSummary }),
    "🇸🇬 SG 2명 (최신 가입순) · 이름·아이디·이메일·전화번호·크루명으로 검색",
  );
  // 검색 + 전체
  assert.equal(
    buildQuickMemberSummaryText({ query: "김", resultQuery: "김", matchedTotal: 3, totalMembers: 83, country: "all", sortSummary }),
    "'김' 검색 결과 3명 / 전체 83명 · 최신 가입순",
  );
  // 검색 + 국가 필터 — 검색어 정제본(resultQuery) 사용
  assert.equal(
    buildQuickMemberSummaryText({
      query: "tan",
      resultQuery: "tan",
      matchedTotal: 1,
      totalMembers: 83,
      country: "SG",
      sortSummary: quickSortSummaryLabel({ sort: "name", dir: "asc" }),
    }),
    "'tan' 🇸🇬 SG 검색 결과 1명 / 전체 83명 · ㄱㄴㄷ순",
  );
});

test("가민 연동 — 필터 쿼리 정제·연동 여부·라벨", () => {
  // 쿼리 정제 — 켜짐 값만 true
  assert.equal(normalizeQuickGarminFilter("1"), true);
  assert.equal(normalizeQuickGarminFilter("true"), true);
  assert.equal(normalizeQuickGarminFilter(" TRUE "), true);
  assert.equal(normalizeQuickGarminFilter("on"), true);
  assert.equal(normalizeQuickGarminFilter("garmin"), true);
  assert.equal(normalizeQuickGarminFilter(null), false);
  assert.equal(normalizeQuickGarminFilter(undefined), false);
  assert.equal(normalizeQuickGarminFilter(""), false);
  assert.equal(normalizeQuickGarminFilter("0"), false);
  assert.equal(normalizeQuickGarminFilter("false"), false);

  // 회원 1명의 연동 여부 — 값이 없거나 null 이면 미연동
  assert.equal(isQuickMemberGarminConnected({ garminConnected: true }), true);
  assert.equal(isQuickMemberGarminConnected({ garminConnected: false }), false);
  assert.equal(isQuickMemberGarminConnected({}), false);
  assert.equal(isQuickMemberGarminConnected(null), false);

  // 라벨·색
  assert.equal(QUICK_GARMIN_LABEL, "가민");
  assert.equal(QUICK_GARMIN_COLOR, "#007CC3");
  assert.equal(quickGarminChipLabel(3), "가민 3");
  assert.equal(quickGarminChipLabel(0), "가민 0");
  assert.equal(quickGarminChipLabel(null), "가민 …");
  assert.equal(quickGarminChipLabel(undefined), "가민 …");
  assert.equal(quickGarminChipLabel(-5), "가민 0");
  assert.equal(quickGarminChipLabel("2"), "가민 2");
});

test("가민 연동 필터 — 연동자만 모으기, 국가·검색·정렬과 함께 조합", () => {
  const members = [
    { id: "a", name: "박하늘", createdAt: "2026-12-20T00:00:00Z", lastActiveAt: "2026-12-24T00:00:00Z", country: null, garminConnected: true },
    { id: "b", name: "김가람", createdAt: "2026-12-22T00:00:00Z", lastActiveAt: null, country: "KR" },
    { id: "c", name: "Tan Wei", createdAt: "2026-12-21T00:00:00Z", lastActiveAt: "2026-12-26T00:00:00Z", country: "SG", garminConnected: true },
    { id: "d", name: "Aisyah", createdAt: "2026-12-23T00:00:00Z", lastActiveAt: "2026-12-21T00:00:00Z", country: "SG", garminConnected: false },
    { id: "e", name: "Maria", createdAt: "2026-12-19T00:00:00Z", lastActiveAt: "2026-12-25T00:00:00Z", country: "PH", garminConnected: true },
  ];
  // 필터 꺼짐 — 목록 그대로
  assert.equal(filterQuickMembersByGarmin(members, false), members);
  // 필터 켜짐 — garminConnected === true 인 회원만(값 없음·false 제외)
  assert.deepEqual(filterQuickMembersByGarmin(members, true).map((m) => m.id), ["a", "c", "e"]);
  assert.equal(countQuickGarminConnected(members), 3);
  assert.equal(countQuickGarminConnected([]), 0);
  assert.equal(countQuickGarminConnected([{ id: "x" }, { id: "y", garminConnected: false }]), 0);

  // 국가 필터 + 가민 필터 + 검색 + 정렬 조합
  const sgGarmin = filterQuickMembersByGarmin(filterQuickMembersByCountry(members, "SG"), true);
  assert.deepEqual(sgGarmin.map((m) => m.id), ["c"]);
  const krGarmin = filterQuickMembersByGarmin(filterQuickMembersByCountry(members, "KR"), true);
  assert.deepEqual(krGarmin.map((m) => m.id), ["a"]);
  const searched = filterQuickMembersByGarmin(members.filter((m) => /mar|tan/i.test(m.name)), true);
  assert.deepEqual(searched.map((m) => m.id), ["c", "e"]);
  assert.deepEqual(
    [...searched].sort((x, y) => compareQuickMembers(x, y, "joined", "desc")).map((m) => m.id),
    ["c", "e"],
  );
  assert.deepEqual(
    [...searched].sort((x, y) => compareQuickMembers(x, y, "name", "asc")).map((m) => m.id),
    ["e", "c"],
  );
});

test("총회원 요약 문구 — 가민 연동 필터가 켜지면 가민 문구를 앞에 붙인다", () => {
  const sortSummary = quickSortSummaryLabel({ sort: "joined", dir: "desc" });
  // 가민만 · 전체 국가
  assert.equal(
    buildQuickMemberSummaryText({ query: "", matchedTotal: 3, totalMembers: 91, country: "all", sortSummary, garminOnly: true }),
    "가민 연동 3명 (최신 가입순) · 이름·아이디·이메일·전화번호·크루명으로 검색",
  );
  // 가민만 · 국가 필터
  assert.equal(
    buildQuickMemberSummaryText({ query: "", matchedTotal: 1, totalMembers: 91, country: "SG", sortSummary, garminOnly: true }),
    "🇸🇬 SG 가민 연동 1명 (최신 가입순) · 이름·아이디·이메일·전화번호·크루명으로 검색",
  );
  // 검색 + 가민만
  assert.equal(
    buildQuickMemberSummaryText({ query: "김", resultQuery: "김", matchedTotal: 1, totalMembers: 91, country: "all", sortSummary, garminOnly: true }),
    "'김' 가민 검색 결과 1명 / 전체 91명 · 최신 가입순",
  );
  // 검색 + 국가 + 가민만
  assert.equal(
    buildQuickMemberSummaryText({
      query: "tan",
      resultQuery: "tan",
      matchedTotal: 1,
      totalMembers: 91,
      country: "SG",
      sortSummary: quickSortSummaryLabel({ sort: "name", dir: "asc" }),
      garminOnly: true,
    }),
    "'tan' 🇸🇬 SG 가민 검색 결과 1명 / 전체 91명 · ㄱㄴㄷ순",
  );
  // 가민 필터 꺼짐 — 기존 문구 그대로
  assert.equal(
    buildQuickMemberSummaryText({ query: "", matchedTotal: 91, totalMembers: 91, country: "all", sortSummary, garminOnly: false }),
    "전체 91명 (최신 가입순) · 이름·아이디·이메일·전화번호·크루명으로 검색",
  );
});
