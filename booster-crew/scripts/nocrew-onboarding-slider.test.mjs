/**
 * 무소속 /home 최종 레이아웃 단위 테스트
 *   실행: node --test scripts/nocrew-onboarding-slider.test.mjs   (또는 booster-crew 에서 npm run test:unit)
 *
 *  · 가입·로그인 직후 무소속 회원은 /crew 가 아니라 /home 으로 들어간다
 *  · /home 무소속 분기 = 상단 카드 캐러셀 2장:
 *      1번 카드 MY CARD(MemberCard · ⚙ 내 카드 설정)
 *      2번 카드(옆으로 넘기면) = 빈 MY CREW CARD + 무소속 러너 + 📮 내 가입 신청 현황(크루 코드 입력)
 *        ("아직 소속 크루가 없어요" + [광장에서 크루 탐색](/lounge?tab=crews) + [+ 크루 생성](/crew?create=1))
 *  · /home 무소속 하단 = 크루원 홈과 같은 HomeScheduleRaceSlider(① 이번 주 훈련 스케줄 ↔ ② 내가 참가신청한 대회)
 *  · 「지역별 인기 크루」(CrewDirectory)는 /home 무소속 화면에서 완전히 제거 — 크루 검색은 광장(/lounge?tab=crews)
 *  · /crew 무소속 분기는 기존 「무소속 러너 + 가입 신청 현황」 ↔ 「지역별 인기 크루」 2장 슬라이드를 그대로 쓴다 (?create=1 이면 개설 폼 펼침)
 *  · KO/EN 문구 키 대응 · 영문에 한글 없음
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const homePage = read("app/(site)/home/page.tsx");
const crewPage = read("app/(site)/crew/page.tsx");
const crewlessHome = read("components/crewless-home.tsx");
const crewlessSlides = read("components/crewless-slides.tsx");
const crewlessCrewCard = read("components/crewless-crew-card.tsx");
const dualCarousel = read("components/home-dual-carousel.tsx");
const joinApps = read("components/my-join-applications.tsx");
const signupRoute = read("app/api/auth/signup/route.ts");
const loginRoute = read("app/api/auth/login/route.ts");
const loginPage = read("app/(site)/login/page.tsx");

const { KO, EN } = await import("../lib/i18n/messages.ts");

/** 문자열 안에서 `start` 이후 첫 `end` 까지 잘라 준다 */
function sliceBetween(source, start, end) {
  const i = source.indexOf(start);
  assert.ok(i >= 0, `시작 표시를 찾지 못함: ${start}`);
  const j = source.indexOf(end, i + start.length);
  assert.ok(j > i, `끝 표시를 찾지 못함: ${end}`);
  return source.slice(i, j + end.length);
}

/** /home 무소속 분기(위쪽 if 블록) — 크루원 분기 시작(`const pending`) 전까지 */
function crewlessBranch() {
  return sliceBetween(
    homePage,
    "if (!crew || !isApprovedMember(member)",
    "  const db = getDb();\n  const today = todayKstDateKey();\n  const monthStart = `${today.slice(0, 7)}-01`;\n  const pending",
  );
}

test("가입·로그인 직후 무소속 회원은 /crew 가 아니라 /home 으로 들어간다", () => {
  // 회원가입 API — 무소속(크루 없음) 가입도 /home 첫 화면으로
  assert.match(signupRoute, /redirect:\s*"\/home\?welcome=1"/);
  assert.match(signupRoute, /redirect:[\s\S]{0,80}"\/home\?approved=1"/);
  assert.doesNotMatch(signupRoute, /redirect:\s*"\/crew"/);
  // 로그인 API · 로그인 페이지(이미 로그인) 모두 /home
  assert.match(loginRoute, /redirect:\s*"\/home"/);
  assert.match(loginPage, /if \(session\) redirect\(nextPath \|\| "\/home"\)/);
  // 홈 무소속 분기는 /crew 로 보내지 않고 CrewlessHome 을 그대로 렌더링한다
  assert.match(homePage, /<CrewlessHome/);
  const branch = crewlessBranch();
  assert.doesNotMatch(branch, /redirect\(/);
});

test("(A) /home 무소속 첫 화면 — 1번 카드 MY CARD(이름·프로필·⚙ 꾸미기) 를 그대로 내려준다", () => {
  const branch = crewlessBranch();
  assert.match(branch, /myCard=\{/);
  assert.match(branch, /<MemberCard/);
  assert.match(branch, /testIdPrefix="home-my-card"/);
  assert.match(branch, /name=\{member\.name\}/);
  assert.match(branch, /settings=\{\{/);
  assert.match(branch, /cardStats: myCardStats/);
  assert.match(branch, /cardCustomization=\{myCardCustomization\}/);
  assert.match(branch, /recordsPublic: member\.records_public !== false/);
  assert.match(branch, /crew=\{null\}/);
});

test("(A) 2번 카드 = 빈 MY CREW CARD + 무소속 러너 + 내 가입 신청 현황(크루 코드 입력) 한 흐름", () => {
  // CrewlessHome: 첫 카드 myCard, 두 번째 크루 카드 = CrewlessCrewCard (라벨 carNoCrewCard)
  assert.match(crewlessHome, /<HomeDualCarousel[\s\S]{0,200}myCard=\{myCard\}/);
  assert.match(crewlessHome, /crewCards=\{\[\s*\{\s*id: "nocrew"/);
  assert.match(crewlessHome, /label: hm\.carNoCrewCard/);
  assert.match(
    crewlessHome,
    /<CrewlessCrewCard\s+memberStatus=\{memberStatus\}\s+pendingCrewName=\{pendingCrewName\}\s+applications=\{applications\}\s*\/>/,
  );

  // 빈 MY CREW CARD — 기존 MY CREW 카드와 같은 카드 규격(crew-card · 최소 높이) · 라벨
  assert.match(crewlessCrewCard, /data-testid="home-my-crew-card-empty"/);
  assert.match(crewlessCrewCard, /crew-card/);
  assert.match(crewlessCrewCard, /CREW_CARD_MIN_HEIGHT_CLASS/);
  assert.match(crewlessCrewCard, /\{hm\.clCrewCardLabel\}/);
  // 무소속 러너(승인 대기) 배지 — 두 번째 카드 헤더 라벨 줄에 함께
  assert.match(crewlessCrewCard, /data-testid="crewless-empty-status-badge"/);
  assert.match(crewlessCrewCard, /\{hasCrewPending \? hm\.clPendingBadge : hm\.clSoloBadge\}/);
  // "아직 소속 크루가 없어요" + 광장에서 크루 탐색(/lounge?tab=crews) + 보조 [+ 크루 생성](/crew?create=1)
  assert.match(crewlessCrewCard, /hm\.clCrewCardEmptyTitle/);
  assert.match(crewlessCrewCard, /\{title\}/);
  assert.match(crewlessCrewCard, /href="\/lounge\?tab=crews"/);
  assert.match(crewlessCrewCard, /\{hm\.clBrowse\}/);
  assert.match(crewlessCrewCard, /href="\/crew\?create=1"/);
  assert.match(crewlessCrewCard, /\{hm\.clCreate\}/);
  // 승인 대기 회원은 대기 문구 · 크루 생성 링크·코드 입력 폼 숨김
  assert.match(crewlessCrewCard, /\{hasCrewPending \? hm\.clPendingBody : hm\.clCrewCardEmptyBody\}/);
  assert.match(crewlessCrewCard, /\{!hasCrewPending \?/);
  assert.match(crewlessCrewCard, /showApplyForm=\{!hasCrewPending\}/);
  assert.match(crewlessCrewCard, /canApply=\{memberStatus === "approved"\}/);

  // 같은 카드 안 구분선 아래 — 📮 내 가입 신청 현황 (기존 MyJoinApplications embedded 그대로)
  assert.match(crewlessCrewCard, /<MyJoinApplications\s+embedded\s+items=\{applications\}/);
  assert.match(crewlessCrewCard, /import \{ MyJoinApplications \} from "@\/components\/my-join-applications"/);
  assert.ok(
    crewlessCrewCard.indexOf("<MyJoinApplications") > crewlessCrewCard.indexOf("crewless-empty-create"),
    "가입 신청 현황은 빈 카드 안내·버튼 아래(한 흐름)에 온다",
  );
  // 가입 신청 API·코드 검증 로직은 그대로 남아 있다
  assert.match(joinApps, /embedded = false/);
  assert.match(joinApps, /data-testid="my-join-applications"/);
  assert.match(joinApps, /fetch\("\/api\/crew\/apply"/);
  assert.match(joinApps, /data-testid="apply-code-input"/);
  assert.match(joinApps, /data-testid="apply-code-btn"/);
});

test("(A) 홈 카드 캐러셀 — 크루 없음 카드도 점 인디케이터 이름(c.label)을 쓸 수 있다", () => {
  assert.match(dualCarousel, /label\?: string/);
  assert.match(dualCarousel, /label: c\.label \?\? formatMessage\(hm\.carCrewCard, \{ name: c\.name \}\)/);
  assert.match(dualCarousel, /aria-label=\{c\.label \?\? formatMessage\(hm\.carCrewCard, \{ name: c\.name \}\)\}/);
  // 캐러셀은 첫 카드 myCard · 스와이프 snap-x snap-mandatory 그대로
  assert.match(dualCarousel, /id: "my", label: hm\.carMyCard, node: myCard/);
  assert.match(dualCarousel, /snap-x snap-mandatory/);
});

test("(B) /home 무소속 하단 — 크루원 홈과 같은 「이번 주 훈련 스케줄 ↔ 내가 참가신청한 대회」 슬라이드", () => {
  // CrewlessHome 이 HomeScheduleRaceSlider 를 그대로 렌더한다 (MY CARD 캐러셀 아래)
  assert.match(crewlessHome, /import \{ HomeScheduleRaceSlider \} from "@\/components\/home-schedule-race-slider"/);
  assert.match(crewlessHome, /<HomeScheduleRaceSlider weekly=\{weekly\} races=\{races\} \/>/);
  assert.ok(crewlessHome.indexOf("<HomeDualCarousel") < crewlessHome.indexOf("<HomeScheduleRaceSlider"));
  assert.match(crewlessHome, /weekly: HomeWeeklyScheduleModel/);
  assert.match(crewlessHome, /races: HomeRaceItem\[\]/);

  // /home 페이지 무소속 분기 — 주간 스케줄(토 18:00 공개 게이트) + 내가 참가신청한 대회(시즌 없음)
  const branch = crewlessBranch();
  assert.match(branch, /const isAdmin = isPlatformAdmin\(member\);/);
  assert.match(branch, /loadMemberAssignedPlan\(db, member\.id, today, \{ isAdmin \}\)/);
  assert.match(branch, /from\("crew_shared_marathon_signups"\)/);
  assert.match(branch, /buildHomeWeeklySchedule\(\{ plan: myAssignedPlan, todayKst: today, isAdmin \}\)/);
  assert.match(branch, /buildHomeRaces\(\{[\s\S]{0,160}season: null/);
  assert.match(branch, /signups: mapSignupSources\(signupsRes\.data\)/);
  assert.match(branch, /officialRecords: myOfficialRows/);
  assert.match(branch, /<CrewlessHome[\s\S]{0,300}weekly=\{homeWeekly\}/);
  assert.match(branch, /<CrewlessHome[\s\S]{0,300}races=\{homeRaces\}/);
  // 지역별 인기 크루(크루 디렉터리)는 /home 무소속 화면에서 완전히 제거
  assert.equal(branch.includes("getCrewDirectory"), false, "무소속 /home 은 크루 디렉터리를 불러오지 않는다");
  assert.equal(branch.includes("directory="), false, "무소속 /home 은 directory 를 넘기지 않는다");
});

test("(B) /home 무소속 화면에는 「지역별 인기 크루」·CrewDirectory·CrewlessSlides 가 없다", () => {
  assert.equal(crewlessHome.includes("CrewlessSlides"), false);
  assert.equal(crewlessHome.includes("CrewDirectory"), false);
  assert.equal(crewlessHome.includes("crew-directory"), false);
  assert.equal(crewlessHome.includes("directory"), false);
  assert.equal(crewlessHome.includes("지역별"), false);
  // CrewlessSlides 자체는 /crew 무소속 화면용으로 그대로 남아 있다
  assert.match(crewlessSlides, /id: "directory",\s*label: d\.heading,\s*node: <CrewDirectory data=\{directory\}/);
  assert.match(crewlessSlides, /id: "runner",/);
  assert.match(crewlessSlides, /snap-x snap-mandatory/);
  assert.match(crewlessSlides, /data-testid="crewless-slider"/);
});

test("(C) /crew 무소속 화면은 기존 2장 슬라이드를 그대로 쓴다 (?create=1 개설 폼 펼침)", () => {
  assert.match(crewPage, /import \{ CrewlessSlides \} from "@\/components\/crewless-slides"/);
  assert.doesNotMatch(crewPage, /<CrewCreateGate/);
  const crewlessBranch = sliceBetween(crewPage, "if (!crew) {", "  // 새 크루 개설 가능 여부");
  assert.match(crewlessBranch, /<CrewlessSlides/);
  assert.match(crewlessBranch, /defaultCreateOpen=\{sp\.create === "1"\}/);
  assert.match(crewlessBranch, /getMyJoinApplications\(member, null\)/);
  assert.match(crewlessBranch, /getCrewDirectory\(\)/);
  // 가입 승인 대기·크루 2개인 회원은 여전히 /home 으로 보낸다
  assert.match(crewlessBranch, /if \(pendingMembership\) redirect\("\/home"\)/);
  assert.match(crewlessBranch, /if \(crewlessCount >= MAX_CREWS_PER_MEMBER\) redirect\("\/home"\)/);
});

test("KO/EN 문구 — 새 키가 양쪽에 있고 영문에는 한글이 없다", () => {
  const keys = ["clCrewCardLabel", "clCrewCardEmptyTitle", "clCrewCardEmptyBody", "clSlidesAria", "carNoCrewCard"];
  for (const k of keys) {
    assert.equal(typeof KO.home[k], "string", `KO.home.${k}`);
    assert.equal(typeof EN.home[k], "string", `EN.home.${k}`);
    assert.ok(KO.home[k].trim().length > 0, `KO.home.${k} 비어 있음`);
    assert.ok(EN.home[k].trim().length > 0, `EN.home.${k} 비어 있음`);
    assert.doesNotMatch(EN.home[k], /[가-힣]/, `EN.home.${k} 에 한글: ${EN.home[k]}`);
  }
  assert.equal(KO.home.clCrewCardLabel, "MY CREW CARD");
  assert.equal(KO.home.clCrewCardEmptyTitle, "아직 소속 크루가 없어요");
  assert.equal(EN.home.clCrewCardEmptyTitle, "You're not in a crew yet");
  assert.equal(KO.home.carNoCrewCard, "MY CREW CARD 보기");
  assert.equal(KO.home.clSoloBadge, "🏃 무소속 러너");
  assert.match(KO.home.clBrowse, /광장에서 크루 탐색/);
  assert.equal(KO.home.clCreate, "+ 크루 생성");
});
