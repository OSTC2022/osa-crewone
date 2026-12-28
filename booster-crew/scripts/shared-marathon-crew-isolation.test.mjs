/**
 * lib/shared-marathon-scope.ts 단위 테스트 — 대회 일정 참여 명단·카운트의 크루방/광장 스코프 격리 (외부 의존성 0)
 *   실행: node --test scripts/shared-marathon-crew-isolation.test.mjs   (booster-crew 폴더에서)
 *
 *  · 제보 회귀 방지: 부스터 러닝크루 스코프 참여(김무영·이교직)가 원스텝 크루방에 뜨지 않는다
 *  · 크루방(crew_id=X)은 그 크루 참여자만 / 광장은 1크루·2크루·무소속·비로그인 규칙대로만
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  SHARED_SCOPE_CREW_PREFIX,
  SHARED_SCOPE_SQUARE_TOKEN,
  SHARED_SCOPE_SQUARE_VALUE,
  defaultLoungeSignupCrewId,
  extractSharedScope,
  filterSignupsForViewer,
  isScopeVisibleToViewer,
  isSharedScopeToken,
  resolveSharedSignupScope,
  stripSharedScopeTokens,
  visibleScopePolicy,
  withSharedScopeToken,
} from "../lib/shared-marathon-scope.ts";

const ONESTEP = "crew-onestep";
const BOOSTER = "crew-booster";
const ULSAN = "crew-ulsan";

const VIEW_ONESTEP_ROOM = { kind: "crew", crewId: ONESTEP };
const VIEW_BOOSTER_ROOM = { kind: "crew", crewId: BOOSTER };
const GUEST = { kind: "guest" };

/** 실제 신청 행 모양(스코프 확정 결과) — 화면 카운트·명단은 이 배열을 스코프로 걸러 쓴다 */
const SIGNUPS = [
  // 부스터 스코프 참여 2명 (제보: 김무영·이교직)
  { member_id: "kim-mooyeong", member_name: "김무영", scope_crew_id: BOOSTER, distances: ["half"] },
  { member_id: "lee-gyojik", member_name: "이교직", scope_crew_id: BOOSTER, distances: ["half"] },
  // 원스텝 스코프 참여 1명
  { member_id: "onestep-runner", member_name: "원스텝크루원", scope_crew_id: ONESTEP, distances: ["10km"] },
  // 울산 러닝클래스 스코프 참여 1명 (광장 캡처: 장정태)
  { member_id: "jang-jeongtae", member_name: "장정태", scope_crew_id: ULSAN, distances: ["10km"] },
  // 광장(무소속) 참여 1명 (정종원)
  { member_id: "jeong-jongwon", member_name: "정종원", scope_crew_id: null, distances: ["half"] },
];

test("스코프 토큰 — 종목 배열에 섞여도 토큰만 골라 읽고 걷어낸다", () => {
  assert.equal(SHARED_SCOPE_CREW_PREFIX, "@crew:");
  assert.equal(SHARED_SCOPE_SQUARE_TOKEN, "@square");
  assert.equal(isSharedScopeToken("@crew:abc"), true);
  assert.equal(isSharedScopeToken("@square"), true);
  assert.equal(isSharedScopeToken("half"), false);
  assert.equal(isSharedScopeToken("JTR 38P"), false);

  const encodedB = withSharedScopeToken(["half"], BOOSTER);
  assert.deepEqual(encodedB, ["half", "@crew:crew-booster"]);
  assert.deepEqual(extractSharedScope(encodedB), { hasToken: true, crewId: BOOSTER });
  assert.deepEqual(stripSharedScopeTokens(encodedB), ["half"]);

  const encodedSquare = withSharedScopeToken(["5km", "10km"], null);
  assert.deepEqual(encodedSquare, ["5km", "10km", "@square"]);
  assert.deepEqual(extractSharedScope(encodedSquare), { hasToken: true, crewId: null });
  assert.deepEqual(stripSharedScopeTokens(encodedSquare), ["5km", "10km"]);

  // 토큰 교체(다른 스코프로 옮길 때) — 기존 토큰은 지우고 새 토큰 하나만
  assert.deepEqual(withSharedScopeToken(encodedB, ONESTEP), ["half", "@crew:crew-onestep"]);
  // 토큰 없는 기존 행
  assert.deepEqual(extractSharedScope(["full"]), { hasToken: false, crewId: null });
});

test("신청 행 스코프 판정 — crew_id 컬럼 우선 · 없으면 토큰 · 둘 다 없으면 대표 크루(레거시)", () => {
  // 1) crew_id 컬럼이 있는 행(마이그레이션 067 이후) — null 이면 광장(무소속)
  assert.equal(resolveSharedSignupScope({ crew_id: BOOSTER, distances: ["half"] }, ONESTEP), BOOSTER);
  assert.equal(resolveSharedSignupScope({ crew_id: null, distances: ["half"] }, ONESTEP), null);
  // 2) 토큰 호환 모드 — 토큰이 있으면 회원 대표 크루보다 토큰이 우선
  assert.equal(resolveSharedSignupScope({ distances: ["half", "@crew:crew-onestep"] }, BOOSTER), ONESTEP);
  assert.equal(resolveSharedSignupScope({ distances: ["half", "@square"] }, BOOSTER), null);
  // 3) 토큰 없는 기존 행 — 회원 대표 크루(없으면 광장·무소속)
  assert.equal(resolveSharedSignupScope({ distances: ["half"] }, BOOSTER), BOOSTER);
  assert.equal(resolveSharedSignupScope({ distances: ["half"] }, null), null);
});

test("제보 회귀 — 부스터 참여자는 원스텝 크루방에 0명, 부스터 크루방에는 둘만 보인다", () => {
  const onestep = filterSignupsForViewer(SIGNUPS, VIEW_ONESTEP_ROOM);
  assert.deepEqual(onestep.map((s) => s.member_name), ["원스텝크루원"]);
  assert.equal(onestep.some((s) => s.member_name === "김무영"), false);
  assert.equal(onestep.some((s) => s.member_name === "이교직"), false);

  const booster = filterSignupsForViewer(SIGNUPS, VIEW_BOOSTER_ROOM);
  assert.deepEqual(booster.map((s) => s.member_name), ["김무영", "이교직"]);
  assert.equal(booster.length, 2);
});

test("광장 — 크루 1개 회원은 자기 크루 참여자만 본다", () => {
  const boosterOne = filterSignupsForViewer(SIGNUPS, { kind: "lounge", crewIds: [BOOSTER] });
  assert.deepEqual(boosterOne.map((s) => s.member_name), ["김무영", "이교직"]);

  const ulsanOne = filterSignupsForViewer(SIGNUPS, { kind: "lounge", crewIds: [ULSAN] });
  assert.deepEqual(ulsanOne.map((s) => s.member_name), ["장정태"]);
  assert.equal(ulsanOne.some((s) => s.member_name === "김유나"), false);
});

test("광장 — 크루 2개 소속 회원 본인 뷰는 두 크루 참여자를 모두 본다(서버 필터)", () => {
  const twoCrewViewer = { kind: "lounge", crewIds: [BOOSTER, ONESTEP] };
  const visible = filterSignupsForViewer(SIGNUPS, twoCrewViewer);
  assert.deepEqual(visible.map((s) => s.member_name), ["김무영", "이교직", "원스텝크루원"]);
  // 다른 크루(울산) · 광장(무소속) 참여자는 여전히 안 보인다
  assert.equal(visible.some((s) => s.member_name === "장정태"), false);
  assert.equal(visible.some((s) => s.member_name === "정종원"), false);

  // 같은 화면이라도 1개 크루 회원에게는 자기 크루만 (뷰어별 서버 필터)
  const oneCrewViewer = { kind: "lounge", crewIds: [BOOSTER] };
  assert.deepEqual(filterSignupsForViewer(SIGNUPS, oneCrewViewer).map((s) => s.member_name), ["김무영", "이교직"]);
});

test("광장 — 무소속 회원은 광장(무소속) 참여자만, 비로그인은 아무도 못 본다", () => {
  const crewless = filterSignupsForViewer(SIGNUPS, { kind: "lounge", crewIds: [] });
  assert.deepEqual(crewless.map((s) => s.member_name), ["정종원"]);

  // 타 크루 참여자는 무소속 뷰에 절대 안 나온다
  assert.equal(crewless.some((s) => s.scope_crew_id !== null), false);

  // 비로그인 — 명단·카운트 비노출
  assert.equal(visibleScopePolicy(GUEST).canView, false);
  assert.deepEqual(filterSignupsForViewer(SIGNUPS, GUEST), []);
  assert.equal(isScopeVisibleToViewer(null, GUEST), false);
  assert.equal(isScopeVisibleToViewer(BOOSTER, GUEST), false);
});

test("권한 정책 — 크루방은 그 크루 하나, 광장은 승인 크루 전부 또는 무소속(광장)", () => {
  assert.deepEqual(visibleScopePolicy(VIEW_ONESTEP_ROOM), {
    canView: true,
    crewIds: [ONESTEP],
    includeSquare: false,
  });
  assert.deepEqual(visibleScopePolicy({ kind: "lounge", crewIds: [BOOSTER, ONESTEP, BOOSTER] }), {
    canView: true,
    crewIds: [BOOSTER, ONESTEP],
    includeSquare: false,
  });
  // 무소속 회원 — 크루 스코프는 안 보이고 광장(무소속)만
  assert.deepEqual(visibleScopePolicy({ kind: "lounge", crewIds: [] }), {
    canView: true,
    crewIds: [],
    includeSquare: true,
  });
});

test("광장 참여 기본 크루 — 대표 크루(없으면 무소속=null)", () => {
  const crews = [
    { id: ONESTEP, name: "원스텝", color: "#2563eb", isPrimary: false },
    { id: BOOSTER, name: "부스터 러닝크루", color: "#ff9300", isPrimary: true },
  ];
  assert.equal(defaultLoungeSignupCrewId(crews), BOOSTER);
  assert.equal(defaultLoungeSignupCrewId([{ ...crews[0], isPrimary: false }]), ONESTEP);
  assert.equal(defaultLoungeSignupCrewId([]), null);
  assert.equal(SHARED_SCOPE_SQUARE_VALUE, "square");
});
