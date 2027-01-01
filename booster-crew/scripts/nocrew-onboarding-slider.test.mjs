/**
 * 무소속 온보딩 「MY CARD 먼저 → 빈 MY CREW CARD」 + 무소속 러너(/crew · /home) 2장 슬라이드 단위 테스트
 *   실행: node --test scripts/nocrew-onboarding-slider.test.mjs   (또는 booster-crew 에서 npm run test:unit)
 *
 *  · 가입·로그인 직후 무소속 회원은 /crew 가 아니라 /home 으로 들어간다
 *  · /home 무소속 분기 = MY CARD(MemberCard · ⚙ 내 카드 설정) 첫 카드 → 옆 카드 = 빈 MY CREW CARD
 *      ("아직 소속 크루가 없어요" + [광장에서 크루 탐색](/lounge?tab=crews) + [+ 크루 생성](/crew?create=1))
 *  · 무소속 러너 화면 = 「무소속 러너 + 📮 내 가입 신청 현황」 통합 카드 1장 ↔ 「지역별 인기 크루」 1장, 좌우 스와이프 2장
 *      (헤더 탭 2개 · 점 인디케이터 2개 · snap-x snap-mandatory)
 *  · /crew 무소속 분기도 같은 2장 슬라이드를 쓰고 ?create=1 이면 개설 폼이 펼쳐진다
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
  const branch = sliceBetween(homePage, "if (!crew || !isApprovedMember(member)", "  const db = getDb();\n  const today = todayKstDateKey();\n  const monthStart = `${today.slice(0, 7)}-01`;\n  const pending");
  assert.doesNotMatch(branch, /redirect\(/);
});

test("(A) /home 무소속 첫 화면 — 1번 카드 MY CARD(이름·프로필·⚙ 꾸미기) 를 그대로 내려준다", () => {
  // 서버 → CrewlessHome myCard 로 MemberCard 전달 (홈 크루원용 MY CARD 와 같은 컴포넌트·testid)
  const branch = sliceBetween(homePage, "if (!crew || !isApprovedMember(member)", "  const db = getDb();\n  const today = todayKstDateKey();\n  const monthStart = `${today.slice(0, 7)}-01`;\n  const pending");
  assert.match(branch, /myCard=\{/);
  assert.match(branch, /<MemberCard/);
  assert.match(branch, /testIdPrefix="home-my-card"/);
  assert.match(branch, /name=\{member\.name\}/);
  // 꾸미기 ⚙ 내 카드 설정(settings) · 카드 꾸미기 해석값 함께 내려준다
  assert.match(branch, /settings=\{\{/);
  assert.match(branch, /cardStats: myCardStats/);
  assert.match(branch, /cardCustomization=\{myCardCustomization\}/);
  assert.match(branch, /recordsPublic: member\.records_public !== false/);
  // MY CARD 가 크루 엠블럼 자리를 비워도(crew=null) 깨지지 않는다
  assert.match(branch, /crew=\{null\}/);
});

test("(A) MY CARD 옆 카드 = 빈 MY CREW CARD — '아직 소속 크루가 없어요' + 광장 탐색 + 크루 생성", () => {
  // CrewlessHome: 첫 카드 myCard, 두 번째 크루 카드 = CrewlessCrewCard (라벨 carNoCrewCard)
  assert.match(crewlessHome, /<HomeDualCarousel[\s\S]{0,200}myCard=\{myCard\}/);
  assert.match(crewlessHome, /crewCards=\{\[\s*\{\s*id: "nocrew"/);
  assert.match(crewlessHome, /label: hm\.carNoCrewCard/);
  assert.match(crewlessHome, /node: <CrewlessCrewCard memberStatus=\{memberStatus\} pendingCrewName=\{pendingCrewName\} \/>/);

  // 빈 MY CREW CARD — 기존 MY CREW 카드와 같은 카드 규격(crew-card · 최소 높이) · 라벨
  assert.match(crewlessCrewCard, /data-testid="home-my-crew-card-empty"/);
  assert.match(crewlessCrewCard, /crew-card/);
  assert.match(crewlessCrewCard, /CREW_CARD_MIN_HEIGHT_CLASS/);
  assert.match(crewlessCrewCard, /\{hm\.clCrewCardLabel\}/);
  // "아직 소속 크루가 없어요" + 광장에서 크루 탐색(/lounge?tab=crews) + 보조 [+ 크루 생성](/crew?create=1)
  assert.match(crewlessCrewCard, /hm\.clCrewCardEmptyTitle/);
  assert.match(crewlessCrewCard, /\{title\}/);
  assert.match(crewlessCrewCard, /href="\/lounge\?tab=crews"/);
  assert.match(crewlessCrewCard, /\{hm\.clBrowse\}/);
  assert.match(crewlessCrewCard, /href="\/crew\?create=1"/);
  assert.match(crewlessCrewCard, /\{hm\.clCreate\}/);
  // 승인 대기 회원은 대기 문구 · 크루 생성 링크 숨김
  assert.match(crewlessCrewCard, /\{hasCrewPending \? hm\.clPendingBody : hm\.clCrewCardEmptyBody\}/);
  assert.match(crewlessCrewCard, /\{!hasCrewPending \?/);
});

test("(A) 홈 카드 캐러셀 — 크루 없음 카드도 점 인디케이터 이름(c.label)을 쓸 수 있다", () => {
  assert.match(dualCarousel, /label\?: string/);
  assert.match(dualCarousel, /label: c\.label \?\? formatMessage\(hm\.carCrewCard, \{ name: c\.name \}\)/);
  assert.match(dualCarousel, /aria-label=\{c\.label \?\? formatMessage\(hm\.carCrewCard, \{ name: c\.name \}\)\}/);
  // 캐러셀은 첫 카드 myCard · 스와이프 snap-x snap-mandatory 그대로
  assert.match(dualCarousel, /id: "my", label: hm\.carMyCard, node: myCard/);
  assert.match(dualCarousel, /snap-x snap-mandatory/);
});

test("(B) 무소속 러너 화면 — 「무소속 러너 + 내 가입 신청 현황」 1장 통합 카드", () => {
  const runner = sliceBetween(crewlessSlides, '<section\n          data-testid="crewless-runner-card"', "</section>");
  // 상단: 무소속 배지 · 안내 · [광장에서 크루 탐색](/lounge?tab=crews) · [+ 크루 생성]
  assert.match(runner, /\{hasCrewPending \? hm\.clPendingBadge : hm\.clSoloBadge\}/);
  assert.match(runner, /formatMessage\(hm\.clSoloTitle, \{ name: memberName \}\)/);
  assert.match(runner, /href="\/lounge\?tab=crews"/);
  assert.match(runner, /\{hm\.clBrowse\}/);
  assert.match(runner, /\{hm\.clCreate\}/);
  // 같은 카드 안 구분선 아래에 내 가입 신청 현황(목록 + 크루 코드 입력 + 가입 신청) — 기존 컴포넌트 그대로
  assert.match(runner, /<MyJoinApplications\s+embedded/);
  assert.match(runner, /items=\{applications\}/);
  assert.match(runner, /showApplyForm=\{!hasCrewPending\}/);
  // 통합 카드 안에서 가입 신청 현황이 크루 생성 폼보다 아래에 온다
  assert.ok(runner.indexOf("<MyJoinApplications") > runner.indexOf("create-crew-box"));
  // 새 크루 개설 폼(?create=1 · + 크루 생성 토글) 유지
  assert.match(runner, /data-testid="create-crew-box"/);
  assert.match(runner, /<CreateCrewForm \/>/);

  // MyJoinApplications embedded 변형 — 자체 panel 상자 대신 구분선 아래 내용만 (기본값은 기존 panel 유지)
  assert.match(joinApps, /embedded = false/);
  assert.match(joinApps, /embedded \? "relative mt-4 border-t border-sky-100 pt-4" : "panel p-4 sm:p-5"/);
  assert.match(joinApps, /data-testid="my-join-applications"/);
  // 가입 신청 API·코드 검증 로직은 그대로 남아 있다
  assert.match(joinApps, /fetch\("\/api\/crew\/apply"/);
  assert.match(joinApps, /data-testid="apply-code-input"/);
  assert.match(joinApps, /data-testid="apply-code-btn"/);
});

test("(B) 무소속 러너 화면 — 2장 슬라이드(러너 상태 ↔ 지역별 인기 크루) + 헤더 탭·점 인디케이터", () => {
  // 슬라이드 2 = 지역별 인기 크루 (기존 CrewDirectory 그대로 — 정렬·검색·지역 필터 유지)
  assert.match(crewlessSlides, /id: "directory",\s*label: d\.heading,\s*node: <CrewDirectory data=\{directory\}/);
  assert.match(crewlessSlides, /import \{ CrewDirectory \} from "@\/components\/crew-directory"/);
  // 2장 스냅 슬라이더
  assert.match(crewlessSlides, /snap-x snap-mandatory/);
  assert.match(crewlessSlides, /data-testid="crewless-slider"/);
  assert.match(crewlessSlides, /data-slide-count=\{slideCount\}/);
  assert.match(crewlessSlides, /data-testid=\{`crewless-slide-\$\{i\}`\}/);
  assert.match(crewlessSlides, /shrink-0 snap-center snap-always/);
  // 헤더 탭 2개 + 점 인디케이터 2개
  assert.match(crewlessSlides, /role="tablist"[\s\S]{0,200}data-testid="crewless-tabs"/);
  assert.match(crewlessSlides, /data-testid=\{`crewless-tab-\$\{i\}`\}/);
  assert.match(crewlessSlides, /data-testid="crewless-dots"/);
  assert.match(crewlessSlides, /data-testid=\{`crewless-dot-\$\{i\}`\}/);
  // 슬라이드 1(러너) → 슬라이드 2(디렉터리) 순서 · 각 1장씩 = 정확히 2장
  const ids = [...crewlessSlides.matchAll(/^\s+id: "(runner|directory)",/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ["runner", "directory"]);
  // 점·탭 클릭 이동(goTo) · 스크롤 추적(onScroll)
  assert.match(crewlessSlides, /function goTo\(index: number\)/);
  assert.match(crewlessSlides, /onScroll=\{onScroll\}/);
});

test("(B) /home 무소속 화면과 /crew 무소속 화면 모두 같은 2장 슬라이드를 쓴다", () => {
  // /home — MY CARD 캐러셀 아래에 CrewlessSlides
  assert.match(crewlessHome, /<CrewlessSlides/);
  assert.ok(crewlessHome.indexOf("<HomeDualCarousel") < crewlessHome.indexOf("<CrewlessSlides"));
  // /crew — 소속 크루가 0인 회원 분기가 2장 슬라이드 (기존 단일 안내 카드 CrewCreateGate 대체)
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
  // 기존 무소속 카드 문구(광장에서 크루 탐색 · 크루 생성)를 그대로 재사용
  assert.match(KO.home.clBrowse, /광장에서 크루 탐색/);
  assert.equal(KO.home.clCreate, "+ 크루 생성");
});
