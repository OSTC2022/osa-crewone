/**
 * 🌍 글로벌 QA P1·P2 마무리 단위 테스트 (외부 의존성 0 · Node 내장 test runner)
 *   실행: npm run test:unit
 *
 *  1) 라이브 응원 리액션(박수·불꽃·화이팅) — 영문(en)에서는 Clap · Fire · Let's go, 한국어는 기존 원문 그대로
 *  2) /login 탭 제목 — 국가 쿠키(?country= 우선) 기준 ko "로그인 · 회원가입" / en "Log in · Sign up"
 *  3) /signup → /login?tab=signup 리다이렉트 — 나머지 쿼리(country·code·next) 보존
 *  4) /ranking "1 runner" 단수 · "N runners" 복수 + All regions 짧은 라벨
 *  5) 시각 디테일 소스 가드 — /live 단계 칩 줄바꿈, /login 스위처 안내 한국어
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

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

const { LIVE_CHEER_REACTIONS, liveCheerReactionText } = await import("../lib/live-tracking.ts");
const { getMessages } = await import("../lib/i18n/messages.ts");
const { runnerCountLabel } = await import("../lib/i18n/labels.ts");
const { buildSignupRedirectUrl } = await import("../lib/signup-redirect.ts");

const EN = getMessages("en");
const KO = getMessages("ko");

test("응원 리액션 — EN 은 Clap · Fire · Let's go (한글 0건), KO 는 박수 · 불꽃 · 화이팅 그대로", () => {
  assert.deepEqual(
    LIVE_CHEER_REACTIONS.map((r) => r.label),
    ["박수", "불꽃", "화이팅"],
  );
  assert.deepEqual(
    LIVE_CHEER_REACTIONS.map((r) => r.labelEn),
    ["Clap", "Fire", "Let's go"],
  );
  assert.deepEqual(
    LIVE_CHEER_REACTIONS.map((r) => liveCheerReactionText(r, "en").label),
    ["Clap", "Fire", "Let's go"],
  );
  assert.deepEqual(
    LIVE_CHEER_REACTIONS.map((r) => liveCheerReactionText(r, "en").message),
    ["Clap!", "Fire!", "Let's go!"],
  );
  for (const r of LIVE_CHEER_REACTIONS) {
    const en = liveCheerReactionText(r, "en");
    assert.doesNotMatch(en.label, HANGUL, `EN 라벨에 한글: ${en.label}`);
    assert.doesNotMatch(en.message, HANGUL, `EN 메시지에 한글: ${en.message}`);
    // 한국어 · 로케일 없음(기본)은 기존 원문 유지
    assert.deepEqual(liveCheerReactionText(r, "ko"), { label: r.label, message: r.message });
    assert.deepEqual(liveCheerReactionText(r, undefined), { label: r.label, message: r.message });
  }
  assert.equal(liveCheerReactionText(LIVE_CHEER_REACTIONS[0], "ko").message, "박수!");
});

test("소스 가드 — live-room 은 응원 리액션 라벨·메시지를 로케일 함수로 고르고, 지도 툴팁 문구도 메시지 키를 쓴다", () => {
  const room = read("components/live-room.tsx");
  assert.match(room, /liveCheerReactionText\(reaction, locale\)/);
  assert.doesNotMatch(room, /\{reaction\.label\}/, "한국어 고정 라벨 직접 렌더 제거");
  assert.doesNotMatch(room, /message:\s*reaction\.message/, "한국어 고정 메시지 직접 전송 제거");
  assert.match(room, /data-testid=\{`live-cheer-react-\$\{reaction\.id\}`\}/, "로케일 무관 test id");

  const map = read("components/live-course-map.tsx");
  assert.match(map, /lr\.mapTipPassed/);
  assert.match(map, /lr\.mapTipPos/);
  // 지도 툴팁은 Leaflet 이 innerHTML 로 넣으므로 이스케이프 유지
  assert.match(map, /escapeHtml\(formatMessage\(lr\.mapTipPassed/);
  assert.match(map, /escapeHtml\(\s*formatMessage\(lr\.mapTipPos/);
  for (const msg of [EN.liveRoom.mapTipPassed, EN.liveRoom.mapTipPos]) assert.doesNotMatch(msg, HANGUL);
  assert.equal(EN.liveRoom.mapTipPassed, "{name} · {label} passed (measured)");
  assert.equal(KO.liveRoom.mapTipPassed, "{name} · {label} 통과 (실측)");
});

test("/login 탭 제목 — 국가별로 영문/한국어 (정적 metadata 아님)", () => {
  const page = read("app/(site)/login/page.tsx");
  assert.match(page, /export async function generateMetadata\(/);
  assert.doesNotMatch(page, /export const metadata\s*=\s*\{ title: "로그인 · 회원가입" \}/, "정적 한국어 metadata 제거");
  assert.match(page, /getLocaleFromCountry\(country\) === "en" \? "Log in · Sign up" : "로그인 · 회원가입"/);
  // ?country= 우선 → 없으면 crewone_country 쿠키 (화면 초기 국가와 같은 규칙)
  assert.match(page, /isCountryCode\(sp\.country\?\.toUpperCase\(\)\)/);
  assert.match(page, /normalizeCountryCode\(cookieCountryRaw\)/);
});

test("/signup → /login?tab=signup — 나머지 쿼리 보존 · 라우트 파일 존재", () => {
  assert.equal(buildSignupRedirectUrl(undefined), "/login?tab=signup");
  assert.equal(buildSignupRedirectUrl({}), "/login?tab=signup");
  assert.equal(buildSignupRedirectUrl({ country: "SG" }), "/login?tab=signup&country=SG");
  assert.equal(
    buildSignupRedirectUrl({ tab: "login", country: "PH", code: "abc123", next: "/pace" }),
    "/login?tab=signup&country=PH&code=abc123&next=%2Fpace",
    "tab 은 signup 고정 · country·code·next 유지",
  );
  assert.equal(buildSignupRedirectUrl({ a: ["1", "2"] }), "/login?tab=signup&a=1&a=2");

  const page = read("app/(site)/signup/page.tsx");
  assert.match(page, /redirect\(buildSignupRedirectUrl\(await searchParams\)\)/);
  assert.match(page, /from "next\/navigation"/);
});

test("/ranking — 1명은 ‘1 runner’, 여러 명은 ‘N runners’ (KO 는 총 N명 그대로)", () => {
  assert.equal(runnerCountLabel(EN.ranking.listTotal, EN.ranking.listTotalOne, 1), "1 runner");
  assert.equal(runnerCountLabel(EN.ranking.listTotal, EN.ranking.listTotalOne, 2), "2 runners");
  assert.equal(runnerCountLabel(EN.ranking.listTotal, EN.ranking.listTotalOne, 137), "137 runners");
  assert.equal(runnerCountLabel(EN.ranking.totalPeople, EN.ranking.totalPeopleOne, 1), "/ 1 runner");
  assert.equal(runnerCountLabel(EN.ranking.totalPeople, EN.ranking.totalPeopleOne, 16), "/ 16 runners");
  assert.doesNotMatch(EN.ranking.listTotalOne, HANGUL);
  assert.equal(runnerCountLabel(KO.ranking.listTotal, KO.ranking.listTotalOne, 1), "총 1명");
  assert.equal(runnerCountLabel(KO.ranking.listTotal, KO.ranking.listTotalOne, 12), "총 12명");
  assert.equal(runnerCountLabel(KO.ranking.totalPeople, KO.ranking.totalPeopleOne, 1), "/ 총 1명");

  assert.equal(EN.ranking.allRegions, "All regions", "select 라벨 잘림 제거");
  assert.equal(KO.ranking.allRegions, "전체 지역 · 소속 크루 활동 지역 기준", "한국어 원문 유지");

  const page = read("app/(site)/ranking/page.tsx");
  assert.match(page, /runnerCountLabel\(rk\.listTotal, rk\.listTotalOne, total\)/);
  assert.match(page, /runnerCountLabel\(rk\.totalPeople, rk\.totalPeopleOne, total\)/);
});

test("시각 디테일 소스 가드 — /live 단계 칩은 EN 에서 줄바꿈, /login 스위처 안내는 한국어", () => {
  const live = read("app/(site)/live/page.tsx");
  assert.match(live, /locale === "ko" \? "whitespace-nowrap" : "break-words"/, "EN 단계 칩 글자 잘림 방지");
  assert.equal(EN.live.step1Title, "Create a room");
  assert.equal(EN.live.step2Title, "Share the link");

  const login = read("components/login-view.tsx");
  assert.match(login, /isKr \? "🌏 나라와 언어를 골라 주세요"/);
  assert.doesNotMatch(login, /Running together, anywhere — country & language/, "KR 화면 영문 안내 제거");
  assert.doesNotMatch(login, /min-w-0 truncate pl-1 text-\[11\.5px\]/, "truncate 잘림 제거");
});
