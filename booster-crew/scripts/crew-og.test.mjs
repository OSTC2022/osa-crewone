/**
 * lib/crew-og.ts · 크루별 OG(카톡 미리보기) 이미지 단위 테스트
 *   실행: node --test scripts/crew-og.test.mjs   (booster-crew 폴더에서)
 *
 *  · 제목 줄바꿈 개선 — `부스터 러닝크루 · 주간 훈련표 (12.28–1.3)` (괄호·요일이 찢어지지 않음)
 *  · og:image 주소의 `?v=` 버전 해시 — 엠블럼(avatar_url)이 바뀌면 해시(=URL)도 반드시 달라진다
 *  · 캐시 헤더 — 같은 엠블럼은 캐시로 빠르게, 엠블럼이 바뀌면 새 URL 로 즉시 새 이미지
 *  · 공유 페이지 메타데이터가 기본 크루원 배너(SITE_OG_IMAGE) 대신 동적 OG 를 가리키는지 소스로 확인
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// @/ 별칭 · 확장자 없는 상대 import 를 node --test 에서 그대로 해석하기 위한 훅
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
  CREW_OG_CACHE_CONTROL,
  CREW_OG_FALLBACK_ORIGIN,
  CREW_OG_HEIGHT,
  CREW_OG_WIDTH,
  buildCrewOgImagePath,
  buildCrewOgImageUrl,
  clampCrewOgTitle,
  crewOgAltText,
  crewOgInitials,
  crewOgSubtitleFontSize,
  crewOgTitleFontSize,
  crewOgVersion,
  formatOgWeekRange,
  formatShortWeekRange,
  formatTrainingShareTitle,
  isPublicImageUrl,
  normalizeCrewOgVersion,
  parseCrewOgDateKey,
  sanitizeCrewOgColor,
} = await import("../lib/crew-og.ts");

const SOURCE = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf-8");
const BOOSTER_EMBLEM_OLD = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ-old-emblem";
const BOOSTER_EMBLEM_NEW = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ-new-emblem";

/* ───────────── 주간 범위 · 제목 줄바꿈 개선 ───────────── */

test("주간 범위 짧은 표기 — 해가 바뀌어도 7일 범위를 짧게", () => {
  assert.equal(formatShortWeekRange("2026-12-28"), "12.28–1.3");
  assert.equal(formatShortWeekRange("2026-12-21"), "12.21–12.27");
  assert.equal(formatShortWeekRange("2027-01-04"), "1.4–1.10");
  assert.equal(formatShortWeekRange("bad"), "");
  assert.equal(formatShortWeekRange("2026-02-30"), "");
});

test("카드 부제 주간 범위 — 요일 포함", () => {
  assert.equal(formatOgWeekRange("2026-12-28"), "12.28(월) – 1.3(일)");
  assert.equal(formatOgWeekRange("2026-12-21"), "12.21(월) – 12.27(일)");
  assert.equal(formatOgWeekRange(""), "");
});

test("공유 제목 — 부스터 사례가 괄호가 찢어지지 않는 짧은 형식으로 바뀐다", () => {
  const title = formatTrainingShareTitle("부스터 러닝크루", "2026-12-28");
  assert.equal(title, "부스터 러닝크루 · 주간 훈련표 (12.28–1.3)");
  // 예전 제목의 문제("12.28(월)~2027.1.03(일)" 처럼 긴 토큰이 ")"에서 찢어짐)가 없어야 한다
  assert.ok(!title.includes("~"), "물결표 없음");
  assert.ok(!title.includes("(월)"), "요일을 제목에 넣지 않음");
  assert.ok(!title.includes("2027."), "연도가 길게 붙지 않음");
  assert.equal(title.split("(").length, 2, "괄호 쌍은 마지막 날짜 범위 하나뿐");
  assert.ok(title.endsWith("(12.28–1.3)"), "짧은 범위만 괄호 안에");
  assert.ok(Array.from(title).length <= 30, "카톡 제목 두 줄 안에 들어가는 길이");
});

test("공유 제목 — 주차가 없거나 이상하면 크루명 + 주간 훈련표", () => {
  assert.equal(formatTrainingShareTitle("부스터 러닝크루", null), "부스터 러닝크루 · 주간 훈련표");
  assert.equal(formatTrainingShareTitle("", "2026-12-28"), "크루원 · 주간 훈련표 (12.28–1.3)");
});

/* ───────────── ?v= 버전 해시 — 엠블럼 변경 시 자동 갱신 ───────────── */

test("버전 해시 — 같은 입력이면 같은 값, 14자 base36", () => {
  const base = {
    crewName: "부스터 러닝크루",
    crewColor: "#ff9300",
    avatarUrl: BOOSTER_EMBLEM_OLD,
    updatedAt: "2026-12-20T05:00:00.000Z",
    extra: "training:2026-12-28",
  };
  const a = crewOgVersion(base);
  const b = crewOgVersion({ ...base });
  assert.equal(a, b);
  assert.match(a, /^[a-z0-9]{14}$/);
});

test("회귀: 엠블럼 URL 이 바뀌면 ?v= 해시가 반드시 달라진다", () => {
  const base = {
    crewName: "부스터 러닝크루",
    crewColor: "#ff9300",
    updatedAt: "2026-12-20T05:00:00.000Z",
    extra: "training:2026-12-28",
  };
  const oldVersion = crewOgVersion({ ...base, avatarUrl: BOOSTER_EMBLEM_OLD });
  const newVersion = crewOgVersion({ ...base, avatarUrl: BOOSTER_EMBLEM_NEW });
  assert.notEqual(oldVersion, newVersion, "같은 크루라도 엠블럼이 바뀌면 버전이 달라진다");

  const oldUrl = buildCrewOgImageUrl("https://crewone.co.kr", {
    type: "crew",
    key: "BOOSTER",
    week: "2026-12-28",
    version: oldVersion,
  });
  const newUrl = buildCrewOgImageUrl("https://crewone.co.kr", {
    type: "crew",
    key: "BOOSTER",
    week: "2026-12-28",
    version: newVersion,
  });
  assert.notEqual(oldUrl, newUrl, "og:image URL 자체가 달라져 카톡 스크래퍼가 새 이미지를 받아온다");
  assert.ok(oldUrl.includes(`?week=2026-12-28&v=${oldVersion}`));
  assert.ok(newUrl.includes(`?week=2026-12-28&v=${newVersion}`));
});

test("버전 해시 — 엠블럼 외에 크루명 · 대표색 · updated_at · 링크 내용이 바뀌어도 달라진다", () => {
  const base = {
    crewName: "부스터 러닝크루",
    crewColor: "#ff9300",
    avatarUrl: BOOSTER_EMBLEM_OLD,
    updatedAt: "2026-12-20T05:00:00.000Z",
    extra: "training:2026-12-28",
  };
  const v = crewOgVersion(base);
  assert.notEqual(v, crewOgVersion({ ...base, crewName: "부스터 러닝크루 2" }));
  assert.notEqual(v, crewOgVersion({ ...base, crewColor: "#2563eb" }));
  assert.notEqual(v, crewOgVersion({ ...base, updatedAt: "2026-12-29T01:02:03.000Z" }));
  assert.notEqual(v, crewOgVersion({ ...base, extra: "training:2027-01-04" }));
});

test("버전 해시 — 엠블럼 없음(null)과 빈 문자열은 같은 값(불필요한 캐시 무효화 방지)", () => {
  const base = { crewName: "KSRC", crewColor: "#2563eb", updatedAt: "2027-01-01T00:00:00.000Z" };
  assert.equal(crewOgVersion({ ...base, avatarUrl: null }), crewOgVersion({ ...base, avatarUrl: "" }));
  assert.notEqual(crewOgVersion({ ...base, avatarUrl: null }), crewOgVersion({ ...base, avatarUrl: BOOSTER_EMBLEM_OLD }));
});

test("버전 값 정리 — 소문자 6~24자 영문·숫자만 통과", () => {
  assert.equal(normalizeCrewOgVersion("ABC123def456"), "abc123def456");
  assert.equal(normalizeCrewOgVersion("short"), "");
  assert.equal(normalizeCrewOgVersion("bad value!"), "");
  assert.equal(normalizeCrewOgVersion(null), "");
});

/* ───────────── OG 이미지 주소 ───────────── */

test("주간 훈련표 OG 주소 — 절대 URL · 초대 코드 대문자 · 절대 경로 상대", () => {
  const v = crewOgVersion({ crewName: "부스터 러닝크루", avatarUrl: BOOSTER_EMBLEM_OLD });
  const pathname = buildCrewOgImagePath({ type: "crew", key: "booster", week: "2026-12-28", version: v });
  assert.equal(pathname, `/og/crew/BOOSTER?week=2026-12-28&v=${v}`);
  const url = buildCrewOgImageUrl("https://crewone.co.kr/", { type: "crew", key: "BOOSTER", week: "2026-12-28", version: v });
  assert.equal(url, `https://crewone.co.kr/og/crew/BOOSTER?week=2026-12-28&v=${v}`);
  assert.match(url, /^https:\/\//);
});

test("OG 주소 — 초대 · 캘린더 · 라이브 · 잘못된 입력", () => {
  assert.equal(buildCrewOgImagePath({ type: "invite", key: "booster", version: "abcdef123456" }), "/og/invite/BOOSTER?v=abcdef123456");
  assert.equal(buildCrewOgImagePath({ type: "cal", key: "qatTOKEN1234567890", version: "abcdef123456" }), "/og/cal/qatTOKEN1234567890?v=abcdef123456");
  assert.equal(buildCrewOgImagePath({ type: "live", key: "LIVE-CODE_1", version: "abcdef123456" }), "/og/live/LIVE-CODE_1?v=abcdef123456");
  assert.equal(buildCrewOgImagePath({ type: "crew", key: "", week: "2026-12-28", version: "abcdef123456" }), "");
  assert.equal(buildCrewOgImagePath({ type: "cal", key: "", version: "abcdef123456" }), "");
  assert.equal(buildCrewOgImageUrl("", { type: "cal", key: "tok", version: "abcdef123456" }), `${CREW_OG_FALLBACK_ORIGIN}/og/cal/tok?v=abcdef123456`);
  assert.equal(buildCrewOgImagePath({ type: "crew", key: "BOOSTER", week: "not-a-date", version: "abcdef123456" }), "/og/crew/BOOSTER?v=abcdef123456");
});

test("캐시 헤더 — 같은 엠블럼 캐시 + 새 엠블럼 즉시 반영", () => {
  assert.ok(CREW_OG_CACHE_CONTROL.includes("public"));
  assert.ok(CREW_OG_CACHE_CONTROL.includes("max-age=3600"));
  assert.ok(CREW_OG_CACHE_CONTROL.includes("s-maxage=86400"));
  assert.ok(CREW_OG_CACHE_CONTROL.includes("stale-while-revalidate=604800"));
  assert.equal(CREW_OG_WIDTH, 1200);
  assert.equal(CREW_OG_HEIGHT, 630);
});

/* ───────────── 카드 그리기 값 ───────────── */

test("모노그램 이니셜 — 엠블럼 없는 크루 폴백", () => {
  assert.equal(crewOgInitials("부스터 러닝크루"), "부스");
  assert.equal(crewOgInitials("KSRC"), "KS");
  assert.equal(crewOgInitials("  "), "C");
});

test("대표색 정리 — 잘못된 값은 브랜드 블루", () => {
  assert.equal(sanitizeCrewOgColor("#ff9300"), "#ff9300");
  assert.equal(sanitizeCrewOgColor("#f90"), "#ff9900");
  assert.equal(sanitizeCrewOgColor("red; background:url(x)"), "#2563eb");
  assert.equal(sanitizeCrewOgColor(null), "#2563eb");
});

test("제목·부제 크기와 말줄임", () => {
  assert.equal(crewOgTitleFontSize("부스터 러닝크루"), 92);
  assert.equal(crewOgTitleFontSize("남문부지런크루 러닝"), 78);
  assert.equal(crewOgTitleFontSize("남문부지런크루 러닝클래스"), 64);
  assert.ok(crewOgTitleFontSize("아주아주아주아주아주아주아주아주 긴 크루 이름") < 92);
  assert.equal(clampCrewOgTitle("가".repeat(40)).endsWith("…"), true);
  assert.ok(Array.from(clampCrewOgTitle("가".repeat(40))).length <= 30);
  assert.ok(crewOgSubtitleFontSize("다음 정기런 1월 2일 (토) 07:00") >= 34);
  assert.ok(crewOgSubtitleFontSize("다음 정기런 1월 2일 (토) 07:00 · 아주 긴 장소 이름이 붙은 경우") <= 34);
});

test("원격 이미지 URL 안전 검사 — 공개 http(s)만 허용(localhost·사설 IP 거절)", () => {
  assert.equal(
    isPublicImageUrl("https://cxzaargwfdmwlljhvcel.supabase.co/storage/v1/object/public/crew-media/crews/a.png"),
    true,
  );
  assert.equal(isPublicImageUrl("http://example.com/logo.png"), true);
  assert.equal(isPublicImageUrl("http://localhost:3000/a.png"), false);
  assert.equal(isPublicImageUrl("http://169.254.169.254/latest/meta-data"), false);
  assert.equal(isPublicImageUrl("http://192.168.0.10/a.png"), false);
  assert.equal(isPublicImageUrl("http://10.0.0.5/a.png"), false);
  assert.equal(isPublicImageUrl("http://172.20.1.1/a.png"), false);
  assert.equal(isPublicImageUrl("http://[::1]/a.png"), false);
  assert.equal(isPublicImageUrl("file:///etc/passwd"), false);
  assert.equal(isPublicImageUrl(""), false);
});

test("날짜 키 검증과 alt 문구", () => {
  assert.equal(parseCrewOgDateKey("2026-12-28"), "2026-12-28");
  assert.equal(parseCrewOgDateKey("2026-02-30"), null);
  assert.equal(crewOgAltText("부스터 러닝크루", "training"), "부스터 러닝크루 주간 훈련표 미리보기");
  assert.equal(crewOgAltText("부스터 러닝크루", "invite"), "부스터 러닝크루 크루 초대 미리보기");
  assert.equal(crewOgAltText("", "fallback"), "크루원 CrewOne 미리보기");
});

/* ───────────── 메타데이터 · 라우터 배선 회귀 ───────────── */

test("주간 훈련표 공유 페이지 — og:image 가 기본 배너가 아닌 동적 크루 OG 를 가리킨다", () => {
  const src = SOURCE("app/(site)/t/[code]/[week]/page.tsx");
  assert.ok(src.includes("buildCrewOgImageUrl"));
  assert.ok(src.includes("crewOgVersion"));
  assert.ok(src.includes("formatTrainingShareTitle"));
  assert.ok(!src.includes("SITE_OG_IMAGE"), "기본 크루원 배너 상수를 더 이상 쓰지 않는다");
  assert.ok(src.includes("avatarUrl: crew.avatar_url"), "버전 해시에 엠블럼 URL 이 들어간다");
  assert.ok(src.includes("twitter"), "twitter:image 도 같은 동적 이미지");
});

test("공개 캘린더 공유 페이지 — 크루 OG 를 가리키고 기본 배너를 쓰지 않는다", () => {
  const src = SOURCE("app/(site)/cal/[token]/page.tsx");
  assert.ok(src.includes('type: "cal"'));
  assert.ok(src.includes("crewOgVersion"));
  assert.ok(src.includes("avatarUrl: crew.avatar_url"));
  assert.ok(!src.includes("SITE_OG_IMAGE"));
});

test("크루 초대 링크(/login?code=) — 그 크루 엠블럼 OG 를 쓴다", () => {
  const src = SOURCE("app/(site)/login/page.tsx");
  assert.ok(src.includes('type: "invite"'));
  assert.ok(src.includes("crewOgVersion"));
  assert.ok(src.includes("avatarUrl: crew.avatar_url"));
  assert.ok(src.includes("findCrewByInviteCode"));
});

test("OG 라우터 — 1200×630 · 캐시 헤더 · 실패 시 기본 배너 200 폴백", () => {
  const route = SOURCE("app/og/[type]/[key]/route.ts");
  assert.ok(route.includes("CREW_OG_CACHE_CONTROL"));
  assert.ok(route.includes("fallbackBannerResponse"));
  assert.ok(route.includes("loadCrewEmblemDataUrl"));
  const renderer = SOURCE("lib/crew-og-render.tsx");
  assert.ok(renderer.includes("new ImageResponse"));
  assert.ok(renderer.includes("CREW_OG_WIDTH"));
  assert.ok(renderer.includes("CREW_OG_HEIGHT"));
  assert.ok(renderer.includes("CrewOne"));
  const server = SOURCE("lib/crew-og-server.ts");
  assert.ok(server.includes("sharp("), "WebP 엠블럼은 sharp 로 PNG 변환");
  assert.ok(server.includes("Pretendard-ExtraBold.otf"), "한글 폰트 번들");
  const config = SOURCE("next.config.ts");
  assert.ok(config.includes("outputFileTracingIncludes"));
  assert.ok(config.includes("public/fonts/crew-og"));
});
