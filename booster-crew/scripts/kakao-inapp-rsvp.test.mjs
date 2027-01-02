/**
 * 카톡 1탭 참여·외부 브라우저 탈출 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/kakao-inapp-rsvp.test.mjs)
 *
 *  · lib/kakao-inapp.ts — 카톡 인앱 브라우저 UA 감지 · 외부 브라우저 열기 URL 생성(Android 인텐트 폴백 포함)
 *  · lib/crew-rsvp.ts   — autoRsvp 키 검증 · /cal/{token} 전용 복귀 경로 검증(오픈 리다이렉트 방지) · 주소 정리
 *  · lib/oauth.ts       — 카카오 OAuth state 에 실어도 되는 next 인지(서명 왕복) 확인
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// @/ 별칭 · 확장자 없는 상대 import 를 node --test 에서 그대로 해석하기 위한 훅 (kakao-entry.test.mjs 와 동일)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const {
  KAKAO_OPEN_EXTERNAL_PREFIX,
  buildAndroidChromeIntentUrl,
  buildKakaoEscapeTargets,
  buildKakaoOpenExternalUrl,
  isKakaoTalkUserAgent,
  kakaoInAppPlatform,
} = await import("../lib/kakao-inapp.ts");
const {
  AUTO_RSVP_FROM,
  AUTO_RSVP_PARAM,
  parseAutoRsvpKey,
  sanitizeAutoRsvpNext,
  stripAutoRsvpQuery,
  withAutoRsvp,
} = await import("../lib/crew-rsvp.ts");
const { createOAuthStateToken, sanitizeOAuthNext, verifyOAuthStateToken } = await import("../lib/oauth.ts");
const { entryDateHeading } = await import("../lib/kakao-entry.ts");
const {
  ACCORDION_NONE_KEY,
  resolveAccordionKey,
  rsvpToggleActive,
  rsvpToggleTap,
  sortDayEntries,
  toggleAccordionKey,
} = await import("../lib/public-calendar-view.ts");

// ── 실제 카톡 인앱 브라우저 User-Agent 예시 ───────────────────────────────────
const KAKAO_ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.106 Mobile Safari/537.36 KAKAOTALK 10.5.5";
const KAKAO_IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 25.10.0";
const CHROME_ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const SAFARI_IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWx"; // 24자 URL-safe 공유 토큰
const EVENT_ID = "0b6f6c2e-8a4d-4c1e-9f3a-2d7b9c0e1f22";
const RUN_ID = "7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const EVENT_KEY = `event:${EVENT_ID}:2027-01-04`;
const RUN_KEY = `regular:${RUN_ID}:2027-01-06`;

// ── 1) UA 감지 ────────────────────────────────────────────────────────────────
test("카톡 인앱 브라우저 UA(KAKAOTALK)만 감지한다 — 일반 크롬·사파리·빈 값은 false", () => {
  assert.equal(isKakaoTalkUserAgent(KAKAO_ANDROID_UA), true);
  assert.equal(isKakaoTalkUserAgent(KAKAO_IOS_UA), true);
  assert.equal(isKakaoTalkUserAgent("KAKAOTALK"), true);
  assert.equal(isKakaoTalkUserAgent("... kakaotalk 10.0 ..."), true);
  assert.equal(isKakaoTalkUserAgent(CHROME_ANDROID_UA), false);
  assert.equal(isKakaoTalkUserAgent(SAFARI_IOS_UA), false);
  assert.equal(isKakaoTalkUserAgent(""), false);
  assert.equal(isKakaoTalkUserAgent(null), false);
  assert.equal(isKakaoTalkUserAgent(undefined), false);
});

test("카톡 인앱 플랫폼 — Android / iOS 구분, 카톡 UA 가 아니면 other", () => {
  assert.equal(kakaoInAppPlatform(KAKAO_ANDROID_UA), "android");
  assert.equal(kakaoInAppPlatform(KAKAO_IOS_UA), "ios");
  assert.equal(kakaoInAppPlatform(CHROME_ANDROID_UA), "other");
  assert.equal(kakaoInAppPlatform(SAFARI_IOS_UA), "other");
  assert.equal(kakaoInAppPlatform(null), "other");
});

// ── 2) 외부 브라우저 열기 URL ──────────────────────────────────────────────────
test("외부 브라우저 열기 scheme — 지금 주소를 URL 인코딩해 kakaotalk://web/openExternal 에 싣는다", () => {
  const pageUrl = `https://crewone.co.kr/cal/${TOKEN}?date=2027-01-04&event=${EVENT_ID}`;
  const built = buildKakaoOpenExternalUrl(pageUrl);
  assert.ok(built);
  assert.ok(built.startsWith(KAKAO_OPEN_EXTERNAL_PREFIX));
  assert.equal(built, `kakaotalk://web/openExternal?url=${encodeURIComponent(pageUrl)}`);
  // 인코딩 결과에 원본 주소가 그대로 들어 있다(디코딩 왕복)
  assert.equal(decodeURIComponent(built.slice(KAKAO_OPEN_EXTERNAL_PREFIX.length)), pageUrl);
  // 쿼리·한글 파라미터도 안전하게 인코딩
  const withQuery = "https://crewone.co.kr/cal/abc?month=2027-01&q=%ED%99%8D%EA%B8%B8%EB%8F%99";
  const encoded = buildKakaoOpenExternalUrl(withQuery);
  assert.equal(decodeURIComponent(encoded.slice(KAKAO_OPEN_EXTERNAL_PREFIX.length)), withQuery);
});

test("외부 브라우저 열기 URL — http(s) 가 아니면 만들지 않는다(javascript:·data:·상대 경로 거절)", () => {
  assert.equal(buildKakaoOpenExternalUrl("javascript:alert(1)"), null);
  assert.equal(buildKakaoOpenExternalUrl("data:text/html,<h1>x</h1>"), null);
  assert.equal(buildKakaoOpenExternalUrl("/cal/abc"), null);
  assert.equal(buildKakaoOpenExternalUrl("kakaotalk://web/openExternal?url=x"), null);
  assert.equal(buildKakaoOpenExternalUrl(""), null);
  assert.equal(buildAndroidChromeIntentUrl("javascript:alert(1)"), null);
});

test("Android Chrome 인텐트 폴백 — host·path·query 를 그대로 옮기고 scheme 을 명시한다", () => {
  const pageUrl = `https://crewone.co.kr/cal/${TOKEN}?date=2027-01-04`;
  assert.equal(
    buildAndroidChromeIntentUrl(pageUrl),
    `intent://crewone.co.kr/cal/${TOKEN}?date=2027-01-04#Intent;scheme=https;package=com.android.chrome;end`,
  );
  // http 도 허용
  assert.equal(
    buildAndroidChromeIntentUrl("http://127.0.0.1:3100/cal/abc"),
    "intent://127.0.0.1:3100/cal/abc#Intent;scheme=http;package=com.android.chrome;end",
  );
  // 포트가 있으면 host 에 함께 들어간다
  assert.ok(buildAndroidChromeIntentUrl("https://crewone.co.kr:8443/cal/abc").includes("intent://crewone.co.kr:8443/cal/abc#"));
});

test("이동 대상 — Android 는 openExternal + Chrome 인텐트 폴백, iOS 는 openExternal 만(주소 복사 폴백)", () => {
  const pageUrl = `https://crewone.co.kr/cal/${TOKEN}?autoRsvp=${encodeURIComponent(RUN_KEY)}&from=kakao`;
  const android = buildKakaoEscapeTargets(pageUrl, "android");
  assert.equal(android.primary, buildKakaoOpenExternalUrl(pageUrl));
  assert.equal(android.fallback, buildAndroidChromeIntentUrl(pageUrl));

  const ios = buildKakaoEscapeTargets(pageUrl, "ios");
  assert.equal(ios.primary, buildKakaoOpenExternalUrl(pageUrl));
  assert.equal(ios.fallback, null);

  assert.equal(buildKakaoEscapeTargets("javascript:alert(1)", "android"), null);
});

// ── 3) autoRsvp 값 검증 ───────────────────────────────────────────────────────
test("autoRsvp 키 — `${targetType}:${uuid}:${YYYY-MM-DD}` 모양만 통과한다", () => {
  assert.equal(parseAutoRsvpKey(EVENT_KEY), EVENT_KEY);
  assert.equal(parseAutoRsvpKey(RUN_KEY), RUN_KEY);
  assert.equal(parseAutoRsvpKey(`  ${EVENT_KEY}  `), EVENT_KEY);
  assert.equal(parseAutoRsvpKey(`race:${EVENT_ID}:2027-01-04`), null);
  assert.equal(parseAutoRsvpKey(`event:not-a-uuid:2027-01-04`), null);
  assert.equal(parseAutoRsvpKey(`event:${EVENT_ID}`), null);
  assert.equal(parseAutoRsvpKey(`event:${EVENT_ID}:2027-01-04<script>`), null);
  assert.equal(parseAutoRsvpKey(""), null);
  assert.equal(parseAutoRsvpKey(null), null);
  assert.equal(parseAutoRsvpKey(123), null);
  assert.equal(parseAutoRsvpKey("event:" + "a".repeat(90)), null);
});

// ── 4) OAuth next / autoRsvp 안전성 ───────────────────────────────────────────
test("withAutoRsvp — /cal/{token} 경로에 autoRsvp·from=kakao 를 붙이고 딥링크(month·date·event)를 보존한다", () => {
  const base = `/cal/${TOKEN}`;
  const built = withAutoRsvp(base, EVENT_KEY);
  assert.ok(built);
  assert.ok(built.startsWith(`/cal/${TOKEN}?`));
  const params = new URLSearchParams(built.split("?")[1]);
  assert.equal(params.get(AUTO_RSVP_PARAM), EVENT_KEY);
  assert.equal(params.get("from"), AUTO_RSVP_FROM);
  // 같은 사이트 상대 경로 — 오픈 리다이렉트가 될 수 있는 형태가 아니다
  assert.ok(built.startsWith("/cal/"));
  assert.equal(built.includes("://"), false);
  assert.equal(built.startsWith("//"), false);

  const withDeep = withAutoRsvp(`${base}?month=2027-01&date=2027-01-04&event=${EVENT_ID}`, RUN_KEY);
  assert.ok(withDeep);
  const deepParams = new URLSearchParams(withDeep.split("?")[1]);
  assert.equal(deepParams.get("month"), "2027-01");
  assert.equal(deepParams.get("date"), "2027-01-04");
  assert.equal(deepParams.get("event"), EVENT_ID);
  assert.equal(deepParams.get(AUTO_RSVP_PARAM), RUN_KEY);
  assert.equal(deepParams.get("from"), "kakao");

  // 이미 autoRsvp 가 있어도 새 대상으로 덮어쓴다(중복 파라미터 없음)
  const again = withAutoRsvp(built, RUN_KEY);
  assert.equal((again.match(/autoRsvp=/g) ?? []).length, 1);
  assert.equal(new URLSearchParams(again.split("?")[1]).get(AUTO_RSVP_PARAM), RUN_KEY);
});

test("withAutoRsvp — 공개 캘린더 /cal/{token} 가 아니면 null (외부 URL·다른 경로·잘못된 토큰·잘못된 키)", () => {
  assert.equal(withAutoRsvp("https://evil.example/cal/" + TOKEN, EVENT_KEY), null);
  assert.equal(withAutoRsvp("//evil.example/cal/" + TOKEN, EVENT_KEY), null);
  assert.equal(withAutoRsvp("/login?next=/cal/" + TOKEN, EVENT_KEY), null);
  assert.equal(withAutoRsvp("/crews/123/calendar", EVENT_KEY), null);
  assert.equal(withAutoRsvp(`/cal/short`, EVENT_KEY), null);
  assert.equal(withAutoRsvp(`/cal/${TOKEN}/extra`, EVENT_KEY), null);
  assert.equal(withAutoRsvp(`/cal/${TOKEN}?month=2027-01&evil=1`, EVENT_KEY), null);
  assert.equal(withAutoRsvp(`/cal/${TOKEN}`, "event:bad:2027-01-01"), null);
  assert.equal(withAutoRsvp(`/cal/${TOKEN}`, ""), null);
  assert.equal(withAutoRsvp("", EVENT_KEY), null);
});

test("sanitizeAutoRsvpNext — 같은 사이트 /cal/{token} 하나만 정규화해 통과시킨다", () => {
  const good = `/cal/${TOKEN}?autoRsvp=${EVENT_KEY}&from=kakao`;
  const out = sanitizeAutoRsvpNext(good);
  assert.ok(out);
  const params = new URLSearchParams(out.split("?")[1]);
  assert.equal(params.get("autoRsvp"), EVENT_KEY);
  assert.equal(params.get("from"), "kakao");

  // 오픈 리다이렉트 시도들
  assert.equal(sanitizeAutoRsvpNext("https://evil.example/cal/" + TOKEN), null);
  assert.equal(sanitizeAutoRsvpNext("//evil.example/cal/" + TOKEN), null);
  assert.equal(sanitizeAutoRsvpNext("/\\evil.example"), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}\n?month=2027-01`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?date=2027-01-04\u0000`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?autoRsvp=${EVENT_KEY}&from=evil`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?autoRsvp=${EVENT_KEY}&redirect=https://evil.example`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?autoRsvp=javascript:alert(1)`), null);
  assert.equal(sanitizeAutoRsvpNext(`/login?autoRsvp=${EVENT_KEY}`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}#hash`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?month=2027-13`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?event=bad%20id`), null);
  assert.equal(sanitizeAutoRsvpNext(`/cal/${TOKEN}?` + "a=1&".repeat(200)), null);
  assert.equal(sanitizeAutoRsvpNext(null), null);
  assert.equal(sanitizeAutoRsvpNext(undefined), null);
  assert.equal(sanitizeAutoRsvpNext(42), null);
});

test("stripAutoRsvpQuery — autoRsvp·from=kakao 만 지우고 보던 달·날짜·일정은 남긴다", () => {
  assert.equal(stripAutoRsvpQuery("?autoRsvp=event%3A1&from=kakao"), "");
  assert.equal(
    stripAutoRsvpQuery("?month=2027-01&date=2027-01-04&event=e1&autoRsvp=event%3A1&from=kakao"),
    "month=2027-01&date=2027-01-04&event=e1",
  );
  // from 이 kakao 가 아니면 건드리지 않는다
  assert.equal(stripAutoRsvpQuery("?autoRsvp=event%3A1&from=share"), "from=share");
  assert.equal(stripAutoRsvpQuery(""), "");
});

test("OAuth state 서명 왕복으로 autoRsvp 복귀 next 가 그대로 보존된다", () => {
  const secret = "unit-test-secret-key";
  const next = withAutoRsvp(`/cal/${TOKEN}?month=2027-01&date=2027-01-04`, EVENT_KEY);
  assert.ok(next);
  // 기존 OAuth next 검증도 통과한다(길이 300 이하 · 내부 상대경로 · 프로토콜 없음)
  assert.equal(sanitizeOAuthNext(next), next);
  assert.ok(next.length <= 300);

  const token = createOAuthStateToken({ state: "s1", provider: "kakao", mode: "login", next }, secret, 1_000_000);
  const verified = verifyOAuthStateToken(token, { state: "s1", provider: "kakao" }, secret, 1_500_000);
  assert.ok(verified);
  assert.equal(verified.next, next);
  const params = new URLSearchParams(verified.next.split("?")[1]);
  assert.equal(params.get("autoRsvp"), EVENT_KEY);
  assert.equal(params.get("from"), "kakao");
  assert.equal(params.get("month"), "2027-01");
  assert.equal(params.get("date"), "2027-01-04");
});

test("기존 OAuth next 검증은 외부 URL 을 /home 으로 떨어뜨린다(회귀 가드)", () => {
  assert.equal(sanitizeOAuthNext("https://evil.example/cal/" + TOKEN), "/home");
  assert.equal(sanitizeOAuthNext("//evil.example"), "/home");
  assert.equal(sanitizeOAuthNext(`/cal/${TOKEN}?autoRsvp=${EVENT_KEY}`), `/cal/${TOKEN}?autoRsvp=${EVENT_KEY}`);
});

// ── 5) 선택한 날짜 헤더 (원스텝 캘린더 스타일 레이아웃) ──────────────────────────
test("선택한 날짜 헤더 — '1월 4일 월요일' / 'Monday, Jan 4', 잘못된 날짜는 빈 문자열", () => {
  assert.equal(entryDateHeading("2027-01-04", "ko"), "1월 4일 월요일");
  assert.equal(entryDateHeading("2027-01-02", "ko"), "1월 2일 토요일");
  assert.equal(entryDateHeading("2027-01-04", "en"), "Monday, Jan 4");
  assert.equal(entryDateHeading("2027-01-04"), "1월 4일 월요일");
  assert.equal(entryDateHeading("2027-1-4", "ko"), "");
  assert.equal(entryDateHeading("", "ko"), "");
  assert.equal(entryDateHeading(null, "ko"), "");
});

// ── 6) 아코디언 정렬(정기런 맨 위) · 1개 펼침 · [ 참여 | 취소 ] 알약 토글 ──────────────
test("그날 일정 정렬 — 정기런을 항상 맨 위, 그다음 시작 시간 · 제목 (원본 유지)", () => {
  const list = [
    { key: "event:b", title: "저녁 번개런 5km", isRegularRun: false, startTime: "19:00" },
    { key: "event:a", title: "아침 정모", isRegularRun: false, startTime: "07:00" },
    { key: "regular:r2", title: "저녁 정기런", isRegularRun: true, startTime: "19:00" },
    { key: "regular:r1", title: "아침 정기런", isRegularRun: true, startTime: "07:00" },
    { key: "event:c", title: "종일 일정", isRegularRun: false, startTime: null },
  ];
  const sorted = sortDayEntries(list);
  assert.deepEqual(
    sorted.map((e) => e.key),
    ["regular:r1", "regular:r2", "event:a", "event:b", "event:c"],
  );
  // 맨 위는 항상 정기런 — 늦은 시간의 정기런이어도 이른 아침 일반 일정보다 위
  const onlyLateRun = sortDayEntries([
    { key: "event:early", title: "아침 정모", isRegularRun: false, startTime: "06:00" },
    { key: "regular:late", title: "야간 정기런", isRegularRun: true, startTime: "21:00" },
  ]);
  assert.equal(onlyLateRun[0].key, "regular:late");
  // 원본 배열은 그대로
  assert.equal(list[0].key, "event:b");
});

test("아코디언 펼침 — 기본은 첫 일정(정기런 맨 위), 다시 누르면 접힘, 다른 일정을 누르면 그 일정만 펼침", () => {
  const keys = ["regular:r1", "event:e1", "event:e2"];
  // 기본(null) → 첫 일정 펼침
  assert.equal(resolveAccordionKey(null, keys), "regular:r1");
  assert.equal(resolveAccordionKey(undefined, keys), "regular:r1");
  // 펼친 일정을 다시 누르면 → 접힘
  const closed = toggleAccordionKey("regular:r1", "regular:r1");
  assert.equal(closed, ACCORDION_NONE_KEY);
  assert.equal(resolveAccordionKey(closed, keys), null);
  // 다른 일정을 누르면 → 그 일정 하나만 펼침(앞서 열려 있던 정기런은 요약 바로 접힘)
  const switched = toggleAccordionKey("regular:r1", "event:e1");
  assert.equal(switched, "event:e1");
  assert.equal(resolveAccordionKey(switched, keys), "event:e1");
  // 접힌 상태에서 다시 누르면 → 그 일정 펼침
  assert.equal(toggleAccordionKey(ACCORDION_NONE_KEY, "event:e2"), "event:e2");
  // 목록에 없는 키(다른 날짜로 바뀜) → 그날 첫 일정으로 되돌림
  assert.equal(resolveAccordionKey("event:other-day", keys), "regular:r1");
  assert.equal(resolveAccordionKey("regular:r1", []), null);
  // 같은 날 일정이 1개면 → 그 일정이 기본 펼침
  assert.equal(resolveAccordionKey(null, ["event:only"]), "event:only");
});

test("[ 참여 | 취소 ] 알약 토글 — 참여 중이면 왼쪽 참여 블루 불, 미참여면 오른쪽 취소가 회색 알약", () => {
  assert.deepEqual(rsvpToggleActive(true), { join: true, cancel: false });
  assert.deepEqual(rsvpToggleActive(false), { join: false, cancel: true });
});

test("[ 참여 | 취소 ] 탭 결과 — 참여/취소 전환, 이미 활성인 쪽은 무시, 미참여에서 취소는 열린 패널만 닫음", () => {
  // 미참여 상태에서 [참여] → 참여(이름 있으면 1탭 · 없으면 카카오/이름 패널)
  assert.equal(rsvpToggleTap(false, "join"), "join");
  // 참여 중 상태에서 [취소] → 취소
  assert.equal(rsvpToggleTap(true, "cancel"), "cancel");
  // 이미 활성인 쪽을 다시 누르면 아무 일도 안 함
  assert.equal(rsvpToggleTap(true, "join"), "noop");
  // 미참여 상태(취소 활성)에서 [취소] → 열려 있던 패널만 닫음
  assert.equal(rsvpToggleTap(false, "cancel"), "close");
});
