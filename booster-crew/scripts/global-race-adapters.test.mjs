/**
 * 🌏 해외 대회 자동 수집 2단계(PH Pinoy Fitness · SG RunSociety) 단위 테스트 (외부 의존성 0 — Node 내장 test runner)
 *   실행: node --test scripts/global-race-adapters.test.mjs   (booster-crew 폴더에서)
 *
 *  · 표본 fixture 는 2027-01-01 드라이런의 실제 공개 응답에서 뽑았다(scripts/fixtures/global-race/):
 *      ph-ayala-event.html · sg-2xu-race.html (실제 JSON-LD script 블록)
 *      ph-events.json(PH 5건) · sg-events.json(SG 4건 + 타국 2건) · ph-rest-2026-item.json(연도 없는 실제 항목 1건)
 *  · 검증 범위: 정규화(거리·지역·제목 엔티티·플랫폼·URL 등급·source_key) → PH/SG 파서·정규화 →
 *    어댑터 fetchUpcoming(전수·증분 modified_after·실패 항목 격리) → 레지스트리(enabled·MY 스텁·CheckPointSpot 요청 0회) →
 *    오케스트레이터(070 미적용 skip · is_manual 보호 · source_key 재사용 갱신 · 상태 저장) →
 *    크론 라우트 CRON_SECRET fail-closed(401/200) → vercel.json · .env.example · 보드 요일 영문화 배선.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = path.join(root, "scripts/fixtures/global-race");
const fixtureJson = (name) => JSON.parse(readFileSync(path.join(fixtureDir, name), "utf8"));
const fixtureText = (name) => readFileSync(path.join(fixtureDir, name), "utf8");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");

// ── 라우트 인증 테스트용 스텁(아래에서 routeStubsEnabled 를 켜기 전에는 실제 모듈만 로드한다) ──────────
const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const NEXT_SERVER_STUB = dataUrl(
  `export const NextResponse = { json: (body, init) => Response.json(body, init ?? {}) };`,
);
const AUTH_STUB = dataUrl(
  `export const getSession = async () => globalThis.__globalRaceAuthSession ?? null;
export const isPlatformAdmin = (member) => Boolean(member && member.platformAdmin);`,
);
const SYNC_STUB = dataUrl(
  `export const syncGlobalRaces = async (options) => {
  globalThis.__globalRaceSyncCalls.push(options);
  return { ok: true, inserted: 3, updated: 1, sources: {}, message: "stub" };
};`,
);

let routeStubsEnabled = false;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (routeStubsEnabled) {
      if (specifier === "next/server") return { url: NEXT_SERVER_STUB, shortCircuit: true };
      if (specifier === "@/lib/auth") return { url: AUTH_STUB, shortCircuit: true };
      if (specifier === "@/lib/global-race/sync-global-races") return { url: SYNC_STUB, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const base = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

// 실제 모듈을 먼저 로드해 캐시에 올린다(라우트 스텁은 그 다음에 켠다).
const normalize = await import("../lib/global-race/normalize.ts");
const ph = await import("../lib/global-race/adapters/pinoyfitness.ts");
const sg = await import("../lib/global-race/adapters/runsociety.ts");
const registry = await import("../lib/global-race/adapters/registry.ts");
const sync = await import("../lib/global-race/sync-global-races.ts");
const country = await import("../lib/shared-marathon-country.ts");
const sources = await import("../lib/global-race-sources.ts");

const PH_EVENTS = fixtureJson("ph-events.json");
const SG_EVENTS = fixtureJson("sg-events.json");
const PH_2026_ITEM = fixtureJson("ph-rest-2026-item.json");
const PH_BY_SLUG = Object.fromEntries(PH_EVENTS.map((e) => [e.slug, e]));
const SG_BY_SLUG = Object.fromEntries(SG_EVENTS.map((e) => [e.slug, e]));

const TODAY = "2027-01-01";

// ── 정규화 ────────────────────────────────────────────────────────────────────────────────────────

test("decodeGlobalRaceHtml — &amp; · 숫자 엔티티(&#8211; &#038;) · 16진 엔티티를 디코드한다", () => {
  assert.equal(normalize.decodeGlobalRaceHtml("Run &amp; Fun &#8211; 2027 &#038; More &#x2019;s"), "Run & Fun – 2027 & More ’s");
  assert.equal(normalize.normalizeGlobalRaceTitle("  A\u00a0 &#8211;  B  "), "A – B");
});

test("normalizeGlobalRaceDistances — 표준 종목(5km·10km·half·full) 먼저 + 그 외 라벨은 나온 순서대로, 잡음 토큰은 버린다", () => {
  assert.deepEqual(
    normalize.normalizeGlobalRaceDistances(["21K", "Duo", "5K", "42.195K", "16K", "500m", "TBD", "10K", "half", "Solo", "Sprint"]),
    ["5km", "10km", "half", "full", "16KM", "500M"],
  );
  // PH 실제 설명 토큰 — Recycle Run(3K,5K,10K,16K,21K) → 표준 먼저, 그 외 3KM·16KM
  assert.deepEqual(
    normalize.normalizeGlobalRaceDistances(PH_BY_SLUG["recycle-run-2027"].ld.description.split(" · ")[1].split(/[,\s]+/)),
    ["5km", "10km", "half", "3KM", "16KM"],
  );
  // 거리 단어가 아닌 종목명만 있는 설명(All Out Hybrid Race: Solo,Duo,Relay) → 빈 배열
  assert.deepEqual(
    normalize.normalizeGlobalRaceDistances(PH_BY_SLUG["all-out-hybrid-race-2027"].ld.description.split(" · ")[1].split(/[,\s]+/)),
    [],
  );
  assert.deepEqual(normalize.normalizeGlobalRaceDistances(["Half Marathon", "Full Marathon", "10.0 km"]), ["10km", "half", "full"]);
});

test("RunSociety 본문 거리 파싱 — '거리 토큰이 처음 나오는 문장'만 본다(시간 4:00AM·연혁 85 years 오탐 방지)", () => {
  const text2xu = normalize.decodeGlobalRaceHtml(
    SG_BY_SLUG["2xu-compression-run-2027"].rest.content.rendered.replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ");
  const sentence2xu = normalize.extractFirstDistanceSentence(text2xu);
  assert.match(sentence2xu, /21\.1KM half marathon/);
  assert.deepEqual(normalize.parseGlobalRaceDistanceTokens(sentence2xu), ["21.1KM", "10KM", "5KM"]);
  assert.deepEqual(normalize.normalizeGlobalRaceDistances(normalize.parseGlobalRaceDistanceTokens(sentence2xu)), [
    "5km",
    "10km",
    "half",
  ]);

  const textTdc = normalize.decodeGlobalRaceHtml(
    SG_BY_SLUG["total-defence-challenge-2027"].rest.content.rendered.replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ");
  const sentenceTdc = normalize.extractFirstDistanceSentence(textTdc);
  assert.deepEqual(normalize.parseGlobalRaceDistanceTokens(sentenceTdc), ["8.5KM", "85KM"]);
  assert.deepEqual(normalize.normalizeGlobalRaceDistances(normalize.parseGlobalRaceDistanceTokens(sentenceTdc)), [
    "8.5KM",
    "85KM",
  ]);
});

test("normalizeGlobalRaceRegionFromAddress — METRO-MANILA → Metro Manila · DAVAO-DEL-SUR → Davao del Sur", () => {
  assert.equal(normalize.normalizeGlobalRaceRegionFromAddress("METRO-MANILA"), "Metro Manila");
  assert.equal(normalize.normalizeGlobalRaceRegionFromAddress("DAVAO-DEL-SUR"), "Davao del Sur");
  assert.equal(normalize.normalizeGlobalRaceRegionFromAddress("NEGROS-OCCIDENTAL"), "Negros Occidental");
  assert.equal(normalize.normalizeGlobalRaceRegionFromAddress("", "CEBU"), "Cebu");
  assert.equal(normalize.normalizeGlobalRaceRegionFromAddress("", ""), "");
  assert.equal(normalize.titleCaseGlobalRacePhrase("ANGELES-CITY"), "Angeles City");
});

test("globalRacePlatformForUrl · classifyGlobalRaceOfferUrl — 플랫폼 매핑·소셜/폼/공식 등급", () => {
  assert.equal(normalize.globalRacePlatformForUrl("https://smoke10events.myruntime.com/register/x"), "MyRuntime");
  assert.equal(normalize.globalRacePlatformForUrl("https://raceroster.com/events/2027/1/a"), "Race Roster");
  assert.equal(normalize.globalRacePlatformForUrl("https://docs.google.com/forms/d/e/x"), "Google Forms");
  assert.equal(normalize.globalRacePlatformForUrl("https://www.onepa.gov.sg/events/x"), "ONE PA");
  assert.equal(normalize.globalRacePlatformForUrl("https://2xurun.com/registration/"), "2XU official");
  assert.equal(normalize.globalRacePlatformForUrl("https://www.tourdecare.sg/"), null);
  assert.equal(normalize.globalRacePlatformForUrl("https://www.facebook.com/ClarkCityMarathon"), null);
  assert.equal(normalize.globalRacePlatformForUrl(null), null);

  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://www.facebook.com/ClarkCityMarathon"), "social");
  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://www.instagram.com/x"), "social");
  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://docs.google.com/forms/d/e/x"), "form");
  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://sites.google.com/view/x"), "form");
  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://raceroster.com/events/2027/1/a"), "registration");
  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://www.tourdecare.sg/"), "official");
  assert.equal(normalize.classifyGlobalRaceOfferUrl(""), "unknown");
  assert.equal(normalize.classifyGlobalRaceOfferUrl("not a url"), "unknown");
  // 도메인 경계 — dropbox.com 같은 남의 도메인을 x.com(소셜)으로 오인하지 않는다
  assert.equal(normalize.classifyGlobalRaceOfferUrl("https://www.dropbox.com/s/abc"), "official");
});

test("shiftGlobalRaceCursorMinusHour — 타임존 표기가 없는 WP 커서는 실행 환경 타임존과 무관하게 정확히 -1시간한다", () => {
  assert.equal(normalize.shiftGlobalRaceCursorMinusHour("2026-12-10T00:00:00"), "2026-12-09T23:00:00");
  assert.equal(normalize.shiftGlobalRaceCursorMinusHour("2026-12-21T19:53:02"), "2026-12-21T18:53:02");
  assert.equal(normalize.shiftGlobalRaceCursorMinusHour("2027-01-01T00:30:00"), "2026-12-31T23:30:00");
  assert.equal(normalize.shiftGlobalRaceCursorMinusHour(null), null);
  assert.equal(normalize.shiftGlobalRaceCursorMinusHour("not-a-date"), null);
});

test("buildGlobalRaceSourceKey — 국가:소스:slug 소문자·[a-z0-9-]·120자 제한", () => {
  assert.equal(
    normalize.buildGlobalRaceSourceKey("PH", "pinoyfitness", "Ayala Philippine Marathon 2027"),
    "PH:pinoyfitness:ayala-philippine-marathon-2027",
  );
  const long = normalize.buildGlobalRaceSourceKey("SG", "runsociety", "a".repeat(200));
  assert.equal(long.length, 120);
  assert.ok(long.startsWith("SG:runsociety:"));
});

test("globalRaceTitlesMatch — 연도·Singapore 유무가 달라도 같은 대회로 본다 / 다른 대회는 아니다", () => {
  assert.equal(normalize.globalRaceTitlesMatch("2XU Compression Run Singapore 2027", "2XU Compression Run 2027"), true);
  assert.equal(normalize.globalRaceTitlesMatch("Total Defence Challenge 2027", "Total Defence Challenge 2027"), true);
  assert.equal(normalize.globalRaceTitlesMatch("RUN IN CLARK (LEG 1) 2027", "RUN IN CLARK LEG 2 2027"), false);
  assert.equal(normalize.globalRaceTitlesMatch("Sengkang North & Sengkang East 2.4 km Challenge Run 2027", "Tampines Lunar Run 2027"), false);
  assert.equal(normalize.globalRaceTitlesMatch("", "Run 2027"), false);
});

// ── PH — Pinoy Fitness ────────────────────────────────────────────────────────────────────────────

test("parsePinoyFitnessEventJsonLd — 실제 상세 HTML 의 @graph(BreadcrumbList) 블록을 건너뛰고 Event JSON-LD 를 찾는다", () => {
  const ld = ph.parsePinoyFitnessEventJsonLd(fixtureText("ph-ayala-event.html"));
  assert.ok(ld, "Event JSON-LD 를 찾아야 한다");
  assert.equal(ld.name, "Ayala Philippine Marathon 2027");
  assert.equal(ld.startDate, "2027-04-04");
  assert.equal(ld.location.address.addressRegion, "METRO-MANILA");
  // 이벤트가 없는 HTML → null
  assert.equal(ph.parsePinoyFitnessEventJsonLd("<html><head></head><body>no ld</body></html>"), null);
  assert.equal(
    ph.parsePinoyFitnessEventJsonLd('<script type="application/ld+json">{"@type":"Article","headline":"x"}</script>'),
    null,
  );
  assert.equal(ph.parsePinoyFitnessEventJsonLd('<script type="application/ld+json">{broken json</script>'), null);
});

test("normalizePinoyFitnessItem — Ayala Philippine Marathon 2027 (실제 JSON-LD 표본) 전체 필드", () => {
  const entry = PH_BY_SLUG["ayala-philippine-marathon-2027"];
  const record = ph.normalizePinoyFitnessItem(entry.rest, entry.ld, TODAY);
  assert.equal(record.source_key, "PH:pinoyfitness:ayala-philippine-marathon-2027");
  assert.equal(record.country, "PH");
  assert.equal(record.source, "pinoyfitness");
  assert.equal(record.source_id, entry.rest.id);
  assert.equal(record.title, "Ayala Philippine Marathon 2027");
  assert.equal(record.event_date, "2027-04-04");
  assert.equal(record.end_date, null);
  assert.equal(record.location_label, "Ayala Triangle Gardens, Makati");
  assert.equal(record.region, "Metro Manila");
  assert.deepEqual(record.distances, ["5km", "10km", "half", "full"]);
  assert.equal(record.registration_url, "https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027");
  assert.equal(record.registration_url_kind, "registration");
  assert.equal(record.homepage_url, record.registration_url);
  assert.equal(record.detail_url, "https://www.pinoyfitness.com/event/ayala-philippine-marathon-2027/");
  assert.equal(record.evidence_url, record.detail_url);
  assert.equal(record.organizer, "RUNRIO");
  assert.equal(record.source_platform, "Race Roster");
  assert.equal(record.status, "unknown", "availability 가 InStock 고정이라 접수 상태를 지어내지 않는다");
  assert.equal(record.virtual, false);
  assert.equal(record.latitude, null);
  assert.equal(record.source_updated_at, "2026-12-09T09:22:06");
  assert.equal(record.notes, "Ayala Triangle Gardens · 5K,10K,21K,42K · RUNRIO");
});

test("normalizePinoyFitnessItem — 페이스북뿐인 대회는 registration_url·homepage_url 을 비우고 notes 에만 주최 링크를 남긴다", () => {
  const entry = PH_BY_SLUG["run-in-clark-leg-1-2027"];
  const record = ph.normalizePinoyFitnessItem(entry.rest, entry.ld, TODAY);
  assert.equal(record.registration_url_kind, "social");
  assert.equal(record.registration_url, null);
  assert.equal(record.homepage_url, null);
  assert.equal(record.source_platform, null);
  assert.match(record.notes, /https:\/\/www\.facebook\.com\/ClarkCityMarathon/);
  assert.match(record.notes, /Registration link not confirmed/);
  assert.equal(record.region, "Pampanga");
  assert.equal(record.location_label, "Clark, Angeles City");
});

test("normalizePinoyFitnessItem — 버추얼 대회(Anywhere·VIRTUAL)는 지역을 비우고 virtual=true·거리 라벨 유지", () => {
  const entry = PH_BY_SLUG["pinoy-fitness-earth-virtual-challenge-2027"];
  const record = ph.normalizePinoyFitnessItem(entry.rest, entry.ld, TODAY);
  assert.equal(record.location_label, "Anywhere");
  assert.equal(record.region, "");
  assert.equal(record.virtual, true);
  assert.deepEqual(record.distances, ["75KM", "125KM", "250KM", "375KM", "500KM"]);
  assert.equal(record.registration_url_kind, "official");
  assert.equal(record.source_platform, null);
  assert.match(record.notes, /Virtual/);
});

test("normalizePinoyFitnessItem — 거리가 아닌 토큰(Solo,Duo,Relay)은 거리로 넣지 않는다 (All Out Hybrid Race)", () => {
  const entry = PH_BY_SLUG["all-out-hybrid-race-2027"];
  const record = ph.normalizePinoyFitnessItem(entry.rest, entry.ld, TODAY);
  assert.deepEqual(record.distances, []);
  assert.equal(record.source_platform, "MyRuntime");
  assert.equal(record.registration_url_kind, "registration");
  assert.equal(record.location_label, "SMX Convention Center, Pasay");
});

test("normalizePinoyFitnessItem — 지난 대회(today 이전)는 null · 제목 HTML 엔티티 디코드", () => {
  const entry = PH_BY_SLUG["ayala-philippine-marathon-2027"];
  assert.equal(ph.normalizePinoyFitnessItem(entry.rest, entry.ld, "2027-05-01"), null);
  const withEntity = ph.normalizePinoyFitnessItem(
    { ...entry.rest, title: { rendered: "Ayala &amp; Co" } },
    { ...entry.ld, name: "SM Run &amp; Fun &#8211; Ayala 2027" },
    TODAY,
  );
  assert.equal(withEntity.title, "SM Run & Fun – Ayala 2027");
  // startDate 가 없으면 null
  assert.equal(ph.normalizePinoyFitnessItem(entry.rest, { ...entry.ld, startDate: undefined }, TODAY), null);
});

// ── SG — RunSociety ───────────────────────────────────────────────────────────────────────────────

test("parseRunSocietySportsEventJsonLd — 실제 상세 HTML 에서 SportsEvent JSON-LD(Article 블록 제외)를 찾는다", () => {
  const ld = sg.parseRunSocietySportsEventJsonLd(fixtureText("sg-2xu-race.html"));
  assert.ok(ld);
  assert.equal(ld["@type"], "SportsEvent");
  assert.equal(ld.name, "2XU Compression Run 2027");
  assert.equal(ld.startDate, "2027-03-21T04:00:00+08:00");
  // Article 만 있는 HTML → null
  assert.equal(
    sg.parseRunSocietySportsEventJsonLd('<script type="application/ld+json">{"@type":"Article","headline":"x"}</script>'),
    null,
  );
});

test("normalizeRunSocietyItem — 2XU Compression Run 2027: 본문 접수 링크 우선 · organizer(대회명 복사값)는 null", () => {
  const entry = SG_BY_SLUG["2xu-compression-run-2027"];
  const result = sg.normalizeRunSocietyItem(entry.rest, entry.ld, TODAY);
  assert.equal(result.ok, true);
  const record = result.record;
  assert.equal(record.source_key, "SG:runsociety:2xu-compression-run-2027");
  assert.equal(record.country, "SG");
  assert.equal(record.event_date, "2027-03-21");
  assert.equal(record.end_date, "2027-03-21");
  assert.equal(record.location_label, "F1 Pit Building, Singapore");
  assert.equal(record.region, "Singapore");
  assert.deepEqual(record.distances, ["5km", "10km", "half"]);
  assert.equal(record.registration_url, "https://2xurun.com/registration/");
  assert.equal(record.registration_url_kind, "registration");
  assert.equal(record.homepage_url, "https://2xurun.com");
  assert.equal(record.source_platform, "2XU official");
  assert.equal(record.organizer, null);
  assert.equal(record.status, "unknown");
  assert.equal(record.virtual, false);
  assert.equal(record.notes, "", "단일 일정은 기간 메모 없음");
});

test("normalizeRunSocietyItem — Total Defence Challenge 2027: VirtualLocation · 다일 기간 메모 · 8.5KM/85KM", () => {
  const entry = SG_BY_SLUG["total-defence-challenge-2027"];
  const result = sg.normalizeRunSocietyItem(entry.rest, entry.ld, TODAY);
  assert.equal(result.ok, true);
  const record = result.record;
  assert.equal(record.virtual, true);
  assert.equal(record.location_label, "Virtual (anywhere)");
  assert.equal(record.region, "Singapore");
  assert.equal(record.event_date, "2027-02-15");
  assert.equal(record.end_date, "2027-03-31");
  assert.deepEqual(record.distances, ["8.5KM", "85KM"]);
  assert.equal(record.registration_url, "https://totaldefencechallenge.com/register");
  assert.equal(record.registration_url_kind, "official");
  assert.equal(record.homepage_url, "https://totaldefencechallenge.com/");
  assert.equal(record.source_platform, null);
  assert.equal(record.organizer, null);
  assert.match(record.notes, /2027-02-15 ~ 2027-03-31/);
});

test("normalizeRunSocietyItem — Tampines(ONE PA) · Woodlands(6 km or 10 km) 실제 표본", () => {
  const tampines = sg.normalizeRunSocietyItem(SG_BY_SLUG["tampines-lunar-run-2027"].rest, SG_BY_SLUG["tampines-lunar-run-2027"].ld, TODAY);
  assert.equal(tampines.ok, true);
  assert.deepEqual(tampines.record.distances, ["8.6KM", "4.3KM"]);
  assert.equal(tampines.record.source_platform, "ONE PA");
  assert.match(tampines.record.registration_url, /^https:\/\/www\.onepa\.gov\.sg\/events\//);
  assert.equal(tampines.record.registration_url_kind, "registration");

  const woodlands = sg.normalizeRunSocietyItem(SG_BY_SLUG["woodlands-new-year-run-2027"].rest, SG_BY_SLUG["woodlands-new-year-run-2027"].ld, TODAY);
  assert.equal(woodlands.ok, true);
  assert.deepEqual(woodlands.record.distances, ["10km", "6KM"]);
  assert.equal(woodlands.record.location_label, "Woodlands Galaxy CC, Singapore");
  assert.equal(woodlands.record.organizer, null);
});

test("normalizeRunSocietyItem — 싱가포르가 아닌 대회(아이슬란드·호주)는 non-country 로 버린다 · 지난 대회는 past", () => {
  const reykjavik = sg.normalizeRunSocietyItem(SG_BY_SLUG["reykjavik-marathon-2027"].rest, SG_BY_SLUG["reykjavik-marathon-2027"].ld, TODAY);
  assert.deepEqual(reykjavik, { ok: false, reason: "non-country" });
  const sydney = sg.normalizeRunSocietyItem(
    SG_BY_SLUG["tcs-sydney-marathon-presented-by-asics-2027"].rest,
    SG_BY_SLUG["tcs-sydney-marathon-presented-by-asics-2027"].ld,
    TODAY,
  );
  assert.deepEqual(sydney, { ok: false, reason: "non-country" });

  const twoXu = SG_BY_SLUG["2xu-compression-run-2027"];
  assert.deepEqual(sg.normalizeRunSocietyItem(twoXu.rest, twoXu.ld, "2027-04-01"), { ok: false, reason: "past" });
  assert.deepEqual(sg.normalizeRunSocietyItem(twoXu.rest, { ...twoXu.ld, startDate: "" }, TODAY), {
    ok: false,
    reason: "invalid-date",
  });
});

test("normalizeRunSocietyItem — 본문 등록 링크 우선(소셜 링크 제외) · 대회명과 다른 organizer 는 유지", () => {
  // 2XU 구조를 빌린 합성 표본 — 본문에 페이스북 링크와 entry 링크가 같이 있을 때 entry 링크를 접수 URL 로 고른다
  const base = SG_BY_SLUG["2xu-compression-run-2027"];
  const synthetic = {
    ...base.rest,
    id: 990001,
    slug: "synthetic-sg-run-2027",
    link: "https://www.runsociety.com/race/synthetic-sg-run-2027/",
    content: {
      rendered:
        '<p>Entry at <a href="https://www.facebook.com/syntheticrun">facebook</a> or <a href="https://example.com/entry/synthetic">the entry page</a>.</p>',
    },
  };
  const ld = { ...base.ld, name: "Synthetic SG Run 2027", organizer: { name: "Synthetic Organising Club" } };
  const result = sg.normalizeRunSocietyItem(synthetic, ld, TODAY);
  assert.equal(result.ok, true);
  assert.equal(result.record.registration_url, "https://example.com/entry/synthetic");
  assert.equal(result.record.organizer, "Synthetic Organising Club");
});

// ── 어댑터 fetchUpcoming (가짜 fetch 로 실제 흐름 검증) ─────────────────────────────────────────────

function jsonResponse(body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
  });
}
function htmlResponse(html) {
  return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
}
function eventHtml(ld) {
  return `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body></body></html>`;
}

function makeFetchMock({ phPages = 2, failUrls = [], includePh2026 = true } = {}) {
  const requests = [];
  const byLink = new Map();
  for (const entry of PH_EVENTS) byLink.set(entry.rest.link, { kind: "ph", entry });
  for (const entry of SG_EVENTS) byLink.set(entry.rest.link, { kind: "sg", entry });
  const fetchImpl = async (url) => {
    requests.push(String(url));
    if (failUrls.includes(String(url))) return new Response("gone", { status: 404 });
    const u = new URL(String(url));
    if (u.hostname === "www.pinoyfitness.com" && u.pathname === "/wp-json/wp/v2/pf_event") {
      let items = PH_EVENTS.map((e) => e.rest);
      if (includePh2026) items = [...items, PH_2026_ITEM.rest];
      const modifiedAfter = u.searchParams.get("modified_after");
      if (modifiedAfter) items = items.filter((it) => (it.modified ?? "") > modifiedAfter);
      const page = Number(u.searchParams.get("page") ?? "1");
      const perPage = Math.max(1, Math.ceil(items.length / phPages));
      const slice = items.slice((page - 1) * perPage, page * perPage);
      return jsonResponse(slice, { "x-wp-totalpages": String(phPages) });
    }
    if (u.hostname === "www.runsociety.com" && u.pathname === "/wp-json/wp/v2/event") {
      const search = u.searchParams.get("search");
      const modifiedAfter = u.searchParams.get("modified_after");
      let items = SG_EVENTS.map((e) => e.rest);
      // 실제 search=<연도> 는 전 국가 대회가 섞인다(2027 → SG 6 + 아이슬란드·호주) — 국가 가드는 어댑터가 한다
      if (search) {
        const re = new RegExp(`\\b${search}\\b`);
        items = items.filter((it) => re.test([it.title?.rendered ?? "", it.slug ?? "", it.content?.rendered ?? ""].join(" ")));
      }
      if (modifiedAfter) items = items.filter((it) => (it.modified ?? "") > modifiedAfter);
      return jsonResponse(items, { "x-wp-totalpages": "1" });
    }
    const hit = byLink.get(String(url));
    if (hit) {
      if (failUrls.some((f) => f.endsWith(hit.entry.slug))) return new Response("gone", { status: 404 });
      return htmlResponse(eventHtml(hit.entry.ld));
    }
    return new Response("not found", { status: 404 });
  };
  return { fetchImpl, requests };
}

function adapterContext(over = {}) {
  return {
    now: new Date("2027-01-01T19:20:00.000Z"),
    todayKst: TODAY,
    cursor: null,
    forceFull: false,
    maxDetailRequests: 150,
    concurrency: 3,
    minDelayMs: 0,
    userAgent: sync.GLOBAL_RACE_SYNC_USER_AGENT,
    log: () => {},
    ...over,
  };
}

test("PH fetchUpcoming(전수) — 목록 2페이지 → 연도 토큰 후보 5건만 상세 요청 · 지난/비후보 항목은 상세를 읽지 않는다", async () => {
  const mock = makeFetchMock({ phPages: 2 });
  const ctx = adapterContext({ forceFull: true, fetchImpl: mock.fetchImpl });
  const result = await ph.fetchPinoyFitnessUpcoming(ctx);
  assert.equal(result.sourceId, "pinoyfitness");
  assert.equal(result.country, "PH");
  assert.equal(result.stats.listRequests, 2);
  assert.equal(result.stats.scanned, 6, "PH 5건 + 연도 토큰 없는 실제 2026 항목 1건");
  assert.equal(result.stats.candidates, 5);
  assert.equal(result.stats.detailRequests, 5);
  assert.equal(result.stats.upcoming, 5);
  assert.equal(result.stats.errors.length, 0);
  assert.equal(result.nextCursor, "2026-12-21T19:53:02");
  assert.equal(result.records.length, 5);
  // 연도 토큰 없는 2026 항목은 상세 요청 자체를 하지 않는다
  assert.ok(!mock.requests.some((u) => u.includes(PH_2026_ITEM.rest.link)));
  // 목록 요청에는 _fields 절감 파라미터가 붙는다
  const listUrls = mock.requests.filter((u) => u.includes("/wp-json/wp/v2/pf_event"));
  assert.equal(listUrls.length, 2);
  assert.ok(listUrls.every((u) => u.includes("_fields=id%2Cslug%2Clink%2Ctitle%2Cexcerpt%2Ccontent%2Cdate%2Cmodified")));
  assert.ok(listUrls.every((u) => u.includes("per_page=100")));
  // 결과는 source_key 로 정리 가능한 GlobalRaceRecord 들
  assert.deepEqual(
    result.records.map((r) => r.source_key).sort(),
    [
      "PH:pinoyfitness:all-out-hybrid-race-2027",
      "PH:pinoyfitness:ayala-philippine-marathon-2027",
      "PH:pinoyfitness:pinoy-fitness-earth-virtual-challenge-2027",
      "PH:pinoyfitness:recycle-run-2027",
      "PH:pinoyfitness:run-in-clark-leg-1-2027",
    ],
  );
});

test("PH fetchUpcoming(증분) — 커서-1h 를 modified_after 로 보내고 수정분만 상세를 읽는다", async () => {
  const mock = makeFetchMock({ phPages: 2 });
  const ctx = adapterContext({ cursor: "2026-12-10T00:00:00", fetchImpl: mock.fetchImpl });
  const result = await ph.fetchPinoyFitnessUpcoming(ctx);
  const listUrls = mock.requests.filter((u) => u.includes("/wp-json/wp/v2/pf_event"));
  assert.ok(listUrls.length >= 1);
  assert.ok(listUrls.every((u) => decodeURIComponent(u).includes("modified_after=2026-12-09T23:00:00")), "커서 - 1시간(UTC 표기 없는 WP 형식)");
  // 2026-12-09T23:00:00 이후 수정분: clark(12-21) · all-out(12-21) · recycle(12-11)
  assert.equal(result.stats.candidates, 3);
  assert.equal(result.stats.detailRequests, 3);
  assert.equal(result.stats.upcoming, 3);
  assert.equal(result.nextCursor, "2026-12-21T19:53:02");
  assert.deepEqual(result.records.map((r) => r.source_key).sort(), [
    "PH:pinoyfitness:all-out-hybrid-race-2027",
    "PH:pinoyfitness:recycle-run-2027",
    "PH:pinoyfitness:run-in-clark-leg-1-2027",
  ]);
});

test("PH fetchUpcoming — forceFull:true 면 커서가 있어도 modified_after 없이 전수로 돈다", async () => {
  const mock = makeFetchMock({ phPages: 2 });
  const ctx = adapterContext({ cursor: "2026-12-10T00:00:00", forceFull: true, fetchImpl: mock.fetchImpl });
  const result = await ph.fetchPinoyFitnessUpcoming(ctx);
  assert.ok(!mock.requests.some((u) => u.includes("modified_after=")));
  assert.equal(result.stats.candidates, 5);
});

test("PH fetchUpcoming — 상세 1건이 404 여도 나머지 레코드는 계속 모으고 실패를 stats.errors 에 남긴다", async () => {
  const mock = makeFetchMock({ phPages: 2, failUrls: ["ayala-philippine-marathon-2027"] });
  const ctx = adapterContext({ forceFull: true, fetchImpl: mock.fetchImpl });
  const result = await ph.fetchPinoyFitnessUpcoming(ctx);
  assert.equal(result.stats.errors.length, 1);
  assert.match(result.stats.errors[0].url, /ayala-philippine-marathon-2027/);
  assert.equal(result.stats.upcoming, 4);
  assert.equal(result.records.length, 4);
});

test("SG fetchUpcoming — ecountry=739&search=<연도> 로 조회하고, 타국(아이슬란드·호주)은 주소로 걸러낸다", async () => {
  const mock = makeFetchMock();
  const ctx = adapterContext({ forceFull: true, concurrency: 2, fetchImpl: mock.fetchImpl });
  const result = await sg.fetchRunSocietyUpcoming(ctx);
  assert.equal(result.sourceId, "runsociety");
  assert.equal(result.country, "SG");
  const listUrls = mock.requests.filter((u) => u.includes("/wp-json/wp/v2/event"));
  assert.equal(listUrls.length, 2, "2027 + 2028 연도 검색");
  assert.ok(listUrls.every((u) => u.includes("ecountry=739")));
  assert.ok(listUrls.some((u) => u.includes("search=2027")));
  assert.ok(listUrls.some((u) => u.includes("search=2028")));
  assert.equal(result.stats.detailRequests, 6, "SG 4건 + 타국 2건 상세까지 읽고 주소로 판정");
  assert.equal(result.stats.skippedNonCountry, 2);
  assert.equal(result.stats.upcoming, 4);
  assert.equal(result.nextCursor, "2026-12-15T20:55:19");
  assert.deepEqual(result.records.map((r) => r.source_key).sort(), [
    "SG:runsociety:2xu-compression-run-2027",
    "SG:runsociety:tampines-lunar-run-2027",
    "SG:runsociety:total-defence-challenge-2027",
    "SG:runsociety:woodlands-new-year-run-2027",
  ]);
});

test("SG fetchUpcoming(증분) — 연도 검색 ∪ modified_after 질의를 합집합(id 중복 제거)으로 모은다", async () => {
  const mock = makeFetchMock();
  const ctx = adapterContext({ cursor: "2026-12-15T12:28:00", concurrency: 2, fetchImpl: mock.fetchImpl });
  const result = await sg.fetchRunSocietyUpcoming(ctx);
  const listUrls = mock.requests.filter((u) => u.includes("/wp-json/wp/v2/event"));
  assert.equal(listUrls.length, 3, "2027 · 2028 · modified_after");
  const modifiedUrl = listUrls.find((u) => u.includes("modified_after="));
  assert.ok(modifiedUrl, "modified_after 질의가 있어야 한다");
  assert.ok(decodeURIComponent(modifiedUrl).includes("modified_after=2026-12-15T11:28:00"), decodeURIComponent(modifiedUrl));
  assert.ok(modifiedUrl.includes("ecountry=739"));
  assert.equal(result.stats.scanned, 6, "합집합(id 기준 중복 제거)");
  assert.equal(result.stats.upcoming, 4);
});

test("SG fetchUpcoming — 목록이 전부 403 이면 그 소스 실패로 throw(부분 실패는 errors 에 남기고 계속)", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("/wp-json/wp/v2/event")) return new Response("forbidden", { status: 403 });
    return new Response("not found", { status: 404 });
  };
  const ctx = adapterContext({ forceFull: true, concurrency: 1, fetchImpl });
  await assert.rejects(() => sg.fetchRunSocietyUpcoming(ctx), /RunSociety 목록 응답 오류 \(403\)/);
});

// ── 레지스트리 ────────────────────────────────────────────────────────────────────────────────────

test("레지스트리 — 2단계 PH·SG 만 enabled, MY 4개는 스텁(enabled:false), CheckPointSpot 은 partner-only·요청 0회", async () => {
  assert.deepEqual(
    registry.enabledGlobalRaceAdapters().map((a) => a.id),
    ["pinoyfitness", "runsociety"],
  );
  assert.deepEqual(
    registry.GLOBAL_RACE_ADAPTERS.filter((a) => !a.enabled).map((a) => a.id),
    ["racexasia", "howei", "jomrun", "checkpointspot"],
  );
  for (const adapter of registry.GLOBAL_RACE_ADAPTERS) {
    assert.equal(adapter.stage, adapter.enabled ? 2 : 2.5);
    assert.ok(["PH", "SG", "MY"].includes(adapter.country));
  }
  const checkpoint = registry.globalRaceAdapterById("checkpointspot");
  assert.equal(checkpoint.enabled, false);
  assert.equal(checkpoint.crawlPolicy.robots, "partner-only");
  assert.equal(checkpoint.crawlPolicy.maxDetailRequestsPerRun, 0);
  const howei = registry.globalRaceAdapterById("howei");
  assert.equal(howei.crawlPolicy.minDelayMs, 5000);
  assert.equal(howei.crawlPolicy.honorCrawlDelay, true);

  // 스텁을 호출하면 즉시 실패(크론은 enabled 만 실행하므로 요청 자체가 없다)
  for (const id of ["racexasia", "howei", "jomrun", "checkpointspot"]) {
    await assert.rejects(() => registry.globalRaceAdapterById(id).fetchUpcoming(adapterContext({})), /2\.5단계 스텁/);
  }
});

test("레지스트리 homepage 는 lib/global-race-sources.ts 의 공식 소스 URL 과 같다(pinoyfitness · runsociety)", () => {
  const sourceById = Object.fromEntries(sources.GLOBAL_RACE_SOURCES.map((s) => [s.id, s]));
  assert.equal(ph.pinoyFitnessAdapter.homepage, sourceById.pinoyfitness.url);
  assert.equal(sg.runSocietyAdapter.homepage, sourceById.runsociety.url);
  assert.equal(sg.runSocietyAdapter.homepage, "https://www.runsociety.com/running-events-in-singapore/");
});

// ── 오케스트레이터 (가짜 DB · 가짜 fetch) ─────────────────────────────────────────────────────────

function makeFakeDb({ probeError = null, rows = [], settings = {} } = {}) {
  const state = { rows: rows.map((r) => ({ ...r })), upserted: [], settings: { ...settings }, updateCalls: [], probes: 0 };
  function builder(table) {
    const ctx = { table, select: null, filters: {}, upsertPayload: null, updatePayload: null, isSingle: false, limitN: null };
    const api = {
      select(cols) {
        ctx.select = cols;
        return api;
      },
      limit(n) {
        ctx.limitN = n;
        return api;
      },
      eq(col, val) {
        ctx.filters[col] = val;
        return api;
      },
      is(col, val) {
        ctx.filters[col] = val;
        return api;
      },
      update(payload) {
        ctx.updatePayload = payload;
        return api;
      },
      upsert(payload, opts) {
        ctx.upsertPayload = { payload, opts };
        return api;
      },
      maybeSingle() {
        ctx.isSingle = true;
        return execute();
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };
    async function execute() {
      if (table === "crew_shared_marathons" && ctx.select === "country" && ctx.limitN != null) {
        state.probes += 1;
        if (probeError) return { data: null, error: probeError };
        return { data: state.rows.slice(0, 1).map((r) => ({ country: r.country ?? null })), error: null };
      }
      if (table === "crew_shared_marathons" && typeof ctx.select === "string" && ctx.select.includes("source_key")) {
        return { data: state.rows.map((r) => ({ ...r })), error: null };
      }
      if (table === "crew_shared_marathons" && ctx.updatePayload) {
        state.updateCalls.push({ id: ctx.filters.id, payload: ctx.updatePayload });
        const row = state.rows.find((r) => r.id === ctx.filters.id);
        if (row) Object.assign(row, ctx.updatePayload);
        return { data: null, error: null };
      }
      if (table === "crew_shared_marathons" && ctx.upsertPayload) {
        const list = Array.isArray(ctx.upsertPayload.payload) ? ctx.upsertPayload.payload : [ctx.upsertPayload.payload];
        state.upserted.push(...list.map((r) => ({ ...r })));
        for (const item of list) {
          const existing = state.rows.find((r) => r.source_key === item.source_key);
          if (existing) Object.assign(existing, item);
          else state.rows.push({ id: `row-${state.rows.length + 1}`, is_manual: false, ...item });
        }
        return { data: null, error: null };
      }
      if (table === "crew_site_settings") {
        if (ctx.upsertPayload) {
          state.settings[ctx.upsertPayload.payload.key] = ctx.upsertPayload.payload.value;
          return { data: null, error: null };
        }
        const key = ctx.filters.key;
        if (ctx.isSingle) return { data: key in state.settings ? { value: state.settings[key] } : null, error: null };
        return { data: [], error: null };
      }
      return { data: null, error: null };
    }
    return api;
  }
  return { state, db: { from: (table) => builder(table) } };
}

const SYNC_NOW = new Date("2027-01-01T19:20:00.000Z"); // KST 2027-01-02(토) 04:20 — 주간 전수(일요일) 아님

test("syncGlobalRaces — 070(country 컬럼) 미적용이면 fetch·upsert 없이 skipped:'070-missing' 으로 안전 종료", async () => {
  const fake = makeFakeDb({ probeError: { code: "42703", message: "column crew_shared_marathons.country does not exist" } });
  const mock = makeFetchMock();
  const result = await sync.syncGlobalRaces({ db: fake.db, fetchImpl: mock.fetchImpl, now: SYNC_NOW, log: () => {} });
  assert.equal(result.ok, true);
  assert.equal(result.skipped, "070-missing");
  assert.equal(result.inserted, 0);
  assert.equal(result.updated, 0);
  assert.equal(fake.state.probes, 1);
  assert.equal(fake.state.upserted.length, 0, "070 없이 해외 행을 쓰지 않는다");
  assert.equal(mock.requests.length, 0, "070 없으면 외부 요청도 하지 않는다");
});

test("syncGlobalRaces — PH·SG 수집 → country·source_platform 포함 업서트 + 상태/커서 저장 (신규 8건)", async () => {
  const fake = makeFakeDb();
  const mock = makeFetchMock({ phPages: 2 });
  const result = await sync.syncGlobalRaces({ db: fake.db, fetchImpl: mock.fetchImpl, now: SYNC_NOW, log: () => {} });
  assert.equal(result.ok, true, result.error);
  // KST 2027-01-02 기준: PH 5건 중 버추얼(01-01)은 지난 대회 → 4건 · SG 4건 = 8건
  assert.equal(result.inserted, 8);
  assert.equal(result.updated, 0);
  assert.equal(result.skippedManual, 0);
  assert.equal(result.skippedPast, 1);
  assert.ok(result.message.includes("추가 8건"));
  assert.equal(result.sources.pinoyfitness.ok, true);
  assert.equal(result.sources.pinoyfitness.upcoming, 4);
  assert.equal(result.sources.pinoyfitness.cursor, "2026-12-21T19:53:02");
  assert.equal(result.sources.runsociety.ok, true);
  assert.equal(result.sources.runsociety.upcoming, 4);
  assert.equal(result.sources.runsociety.skippedNonCountry, 2);
  assert.equal(result.sources.runsociety.cursor, "2026-12-15T20:55:19");

  assert.equal(fake.state.upserted.length, 8);
  const byKey = Object.fromEntries(fake.state.upserted.map((r) => [r.source_key, r]));
  const ayala = byKey["PH:pinoyfitness:ayala-philippine-marathon-2027"];
  assert.equal(ayala.country, "PH");
  assert.equal(ayala.source_platform, "Race Roster");
  assert.equal(ayala.status, "unknown");
  assert.equal(ayala.registration_open, false);
  assert.equal(ayala.is_manual, false);
  assert.equal(ayala.is_hidden, false, "신규 행에만 기본값(is_hidden 등)을 넣는다");
  assert.equal(ayala.detail_url, "https://www.pinoyfitness.com/event/ayala-philippine-marathon-2027/");
  assert.deepEqual(ayala.distances, ["5km", "10km", "half", "full"]);
  const clark = byKey["PH:pinoyfitness:run-in-clark-leg-1-2027"];
  assert.equal(clark.registration_url, null);
  assert.equal(clark.homepage_url, null);
  const tdc = byKey["SG:runsociety:total-defence-challenge-2027"];
  assert.equal(tdc.country, "SG");
  assert.equal(tdc.registration_url, "https://totaldefencechallenge.com/register");
  assert.match(tdc.notes, /2027-02-15 ~ 2027-03-31/);
  assert.ok(!fake.state.upserted.some((r) => r.country === "KR"), "KR 행은 건드리지 않는다");

  // 상태·커서 저장
  const status = fake.state.settings[sync.GLOBAL_RACE_SYNC_STATUS_KEY];
  assert.ok(status, "crew_site_settings[global_race_sync_status] 에 저장");
  assert.equal(status.ok, true);
  assert.equal(status.inserted, 8);
  assert.equal(status.trigger, "cron");
  assert.equal(status.forceFull, false);
  assert.equal(status.sources.pinoyfitness.cursor, "2026-12-21T19:53:02");
  assert.equal(status.sources.runsociety.cursor, "2026-12-15T20:55:19");
});

test("syncGlobalRaces — 두 번째 실행(전수)은 같은 source_key 행을 갱신만 한다(신규 0 · is_hidden 등 보존)", async () => {
  const fake = makeFakeDb();
  const mock = makeFetchMock({ phPages: 2 });
  await sync.syncGlobalRaces({ db: fake.db, fetchImpl: mock.fetchImpl, now: SYNC_NOW, log: () => {} });
  assert.equal(fake.state.rows.length, 8);
  // 기존 행의 숨김/고정 값을 바꿔 둔다 — 갱신 페이로드에 없으므로 보존돼야 한다
  const target = fake.state.rows.find((r) => r.source_key === "SG:runsociety:2xu-compression-run-2027");
  target.is_hidden = true;
  target.is_featured = true;

  const second = await sync.syncGlobalRaces({
    db: fake.db,
    fetchImpl: mock.fetchImpl,
    now: new Date("2027-01-05T19:20:00.000Z"), // KST 2027-01-06(수)
    forceFull: true,
    log: () => {},
  });
  assert.equal(second.ok, true, second.error);
  assert.equal(second.inserted, 0);
  assert.equal(fake.state.rows.length, 8, "새 행이 생기지 않는다");
  const updatedTwoXu = fake.state.upserted.filter((r) => r.source_key === "SG:runsociety:2xu-compression-run-2027").at(-1);
  assert.equal("is_hidden" in updatedTwoXu, false, "갱신 페이로드에 is_hidden 을 넣지 않는다");
  assert.equal(target.is_hidden, true);
  assert.equal(target.is_featured, true);
  assert.ok(second.updated > 0);
});

test("syncGlobalRaces — is_manual 행은 건너뛴다(덮어쓰지 않는다) · 중복은 source_key 로 하나만", async () => {
  const fake = makeFakeDb({
    rows: [
      {
        id: "manual-1",
        source_key: "PH:pinoyfitness:ayala-philippine-marathon-2027",
        catalog_key: null,
        title: "Ayala Philippine Marathon 2027",
        event_date: "2027-04-04",
        registration_url: "https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027",
        country: "PH",
        is_manual: true,
      },
      // 레거시 KR 행(국가 없음) — 제목·날짜가 겹쳐도 PH 대회로 매칭하지 않는다
      { id: "kr-1", source_key: "gorunning:123", catalog_key: null, title: "Recycle Run 2027", event_date: "2027-01-03", registration_url: null, country: null, is_manual: false },
    ],
  });
  const mock = makeFetchMock({ phPages: 2 });
  const result = await sync.syncGlobalRaces({ db: fake.db, fetchImpl: mock.fetchImpl, now: SYNC_NOW, log: () => {} });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.skippedManual, 1);
  assert.equal(result.inserted, 7, "PH 4건 중 수동 1건 제외 = 3 + SG 4");
  assert.equal(result.updated, 0);
  const manualRow = fake.state.rows.find((r) => r.id === "manual-1");
  assert.equal(manualRow.title, "Ayala Philippine Marathon 2027");
  assert.equal("synced_at" in manualRow, false, "수동 행에는 동기화 표시를 쓰지 않는다");
  const krRow = fake.state.rows.find((r) => r.id === "kr-1");
  assert.equal(krRow.country, null, "KR 레거시 행은 그대로");
  assert.equal(fake.state.rows.length, 2 + 7);
  assert.ok(fake.state.upserted.some((r) => r.source_key === "PH:pinoyfitness:recycle-run-2027" && r.country === "PH"));
});

test("syncGlobalRaces — 다른 source_key 로 들어와 있던 같은 대회는 그 행의 source_key 를 바꿔 갱신한다(새 카드 금지)", async () => {
  const fake = makeFakeDb({
    rows: [
      {
        id: "tdc-1",
        source_key: "SG:official:total-defence-challenge-2027",
        catalog_key: null,
        title: "Total Defence Challenge 2027",
        event_date: "2027-02-15",
        registration_url: "https://totaldefencechallenge.com/register",
        country: "SG",
        is_manual: false,
      },
    ],
  });
  const mock = makeFetchMock({ phPages: 2 });
  const result = await sync.syncGlobalRaces({
    db: fake.db,
    fetchImpl: mock.fetchImpl,
    now: SYNC_NOW,
    adapters: ["runsociety"],
    log: () => {},
  });
  assert.equal(result.ok, true, result.error);
  // TDC 는 기존 행 갱신, 나머지 SG 3건 신규
  assert.equal(result.inserted, 3);
  assert.equal(result.updated, 1);
  assert.deepEqual(fake.state.updateCalls, [
    { id: "tdc-1", payload: { source_key: "SG:runsociety:total-defence-challenge-2027" } },
  ]);
  const tdcRows = fake.state.rows.filter((r) => r.title === "Total Defence Challenge 2027");
  assert.equal(tdcRows.length, 1, "같은 대회 카드가 2장 생기지 않는다");
  assert.equal(tdcRows[0].source_key, "SG:runsociety:total-defence-challenge-2027");
});

test("syncGlobalRaces — 어댑터 필터(adapters) 로 한 소스만 실행하고 나머지 소스의 이전 커서는 보존한다", async () => {
  const fake = makeFakeDb({
    settings: {
      [sync.GLOBAL_RACE_SYNC_STATUS_KEY]: {
        ok: true,
        sources: {
          pinoyfitness: { ok: true, cursor: "2026-12-21T19:53:02", candidates: 5, listRequests: 2, detailRequests: 5, upcoming: 5, skippedPast: 0, skippedNonCountry: 0, errors: 0, error: null },
          runsociety: { ok: true, cursor: "2026-12-01T00:00:00", candidates: 4, listRequests: 2, detailRequests: 4, upcoming: 4, skippedPast: 0, skippedNonCountry: 2, errors: 0, error: null },
        },
      },
    },
  });
  const mock = makeFetchMock({ phPages: 2 });
  const result = await sync.syncGlobalRaces({
    db: fake.db,
    fetchImpl: mock.fetchImpl,
    now: SYNC_NOW,
    adapters: ["runsociety"],
    log: () => {},
  });
  assert.equal(result.ok, true, result.error);
  assert.ok(!mock.requests.some((u) => u.includes("pinoyfitness.com")), "PH 어댑터는 돌지 않는다");
  const status = fake.state.settings[sync.GLOBAL_RACE_SYNC_STATUS_KEY];
  assert.equal(status.sources.pinoyfitness.cursor, "2026-12-21T19:53:02", "실행하지 않은 소스의 커서 보존");
  assert.equal(status.sources.runsociety.cursor, "2026-12-15T20:55:19");
});

test("syncGlobalRaces — 소스가 모두 실패하면 ok:false 로 500 응답 근거를 준다(기존 행은 그대로)", async () => {
  const fake = makeFakeDb();
  const failingFetch = async () => new Response("forbidden", { status: 403 });
  const result = await sync.syncGlobalRaces({ db: fake.db, fetchImpl: failingFetch, now: SYNC_NOW, log: () => {} });
  assert.equal(result.ok, false);
  assert.match(result.error, /모두 실패/);
  assert.equal(result.inserted, 0);
  assert.equal(result.sources.pinoyfitness.ok, false);
  assert.equal(result.sources.runsociety.ok, false);
  assert.equal(fake.state.upserted.length, 0);
  const status = fake.state.settings[sync.GLOBAL_RACE_SYNC_STATUS_KEY];
  assert.equal(status.ok, false);
  assert.ok(status.sources.pinoyfitness.error);
});

test("syncGlobalRaces — 기존 행이 사람이 확인한 open(접수중) 이면 자동 수집의 unknown 으로 덮어쓰지 않는다", async () => {
  const fake = makeFakeDb({
    rows: [
      {
        id: "open-1",
        source_key: "SG:runsociety:2xu-compression-run-2027",
        catalog_key: null,
        title: "2XU Compression Run 2027",
        event_date: "2027-03-21",
        registration_url: "https://2xurun.com/registration/",
        country: "SG",
        is_manual: false,
        status: "open",
      },
    ],
  });
  const mock = makeFetchMock({ phPages: 2 });
  const result = await sync.syncGlobalRaces({
    db: fake.db,
    fetchImpl: mock.fetchImpl,
    now: SYNC_NOW,
    adapters: ["runsociety"],
    log: () => {},
  });
  assert.equal(result.ok, true, result.error);
  const twoXu = fake.state.rows.find((r) => r.source_key === "SG:runsociety:2xu-compression-run-2027");
  assert.equal(twoXu.status, "open", "기존 open 유지 — unknown 으로 되돌리지 않는다");
  assert.equal(twoXu.registration_open, true);
  // 사람이 확인한 값이 없는 다른 SG 행은 unknown 그대로
  const tdc = fake.state.rows.find((r) => r.source_key === "SG:runsociety:total-defence-challenge-2027");
  assert.equal(tdc.status, "unknown");
  assert.equal(tdc.registration_open, false);
});

test("syncGlobalRaces — KST 일요일은 커서가 있어도 주간 전수(forceFull)로 돈다 (평일은 증분)", async () => {
  assert.equal(sync.isGlobalRaceWeeklyFullDay("2027-01-03"), true, "2027-01-03 은 일요일(KST)");
  assert.equal(sync.isGlobalRaceWeeklyFullDay("2027-01-04"), false);
  const prevStatus = {
    [sync.GLOBAL_RACE_SYNC_STATUS_KEY]: {
      ok: true,
      sources: {
        pinoyfitness: { ok: true, cursor: "2026-12-21T19:53:02", candidates: 5, listRequests: 2, detailRequests: 5, upcoming: 5, skippedPast: 0, skippedNonCountry: 0, errors: 0, error: null },
      },
    },
  };
  // KST 2027-01-03(일) 04:20
  const sunday = new Date("2027-01-02T19:20:00.000Z");
  const fakeSunday = makeFakeDb({ settings: prevStatus });
  const mockSunday = makeFetchMock({ phPages: 2 });
  const sundayResult = await sync.syncGlobalRaces({ db: fakeSunday.db, fetchImpl: mockSunday.fetchImpl, now: sunday, adapters: ["pinoyfitness"], log: () => {} });
  assert.equal(sundayResult.ok, true, sundayResult.error);
  assert.equal(sundayResult.sources.pinoyfitness.detailRequests, 5, "전수(후보 5건 모두 상세)");
  assert.equal(fakeSunday.state.settings[sync.GLOBAL_RACE_SYNC_STATUS_KEY].forceFull, true);

  // KST 2027-01-04(월) 04:20 — 커서 이후 수정분만
  const monday = new Date("2027-01-03T19:20:00.000Z");
  const fakeMonday = makeFakeDb({ settings: prevStatus });
  const mockMonday = makeFetchMock({ phPages: 2 });
  const mondayResult = await sync.syncGlobalRaces({ db: fakeMonday.db, fetchImpl: mockMonday.fetchImpl, now: monday, adapters: ["pinoyfitness"], log: () => {} });
  assert.equal(mondayResult.ok, true, mondayResult.error);
  assert.ok(mockMonday.requests.some((u) => decodeURIComponent(u).includes("modified_after=2026-12-21T18:53:02")));
  // 커서 - 1h 겹침 구간 안에 있는 마지막 수정분 1건(all-out, 19:53:02)만 다시 읽는다
  assert.equal(mondayResult.sources.pinoyfitness.detailRequests, 1, "커서 이후 수정분만 상세를 읽는다");
  assert.equal(mondayResult.sources.pinoyfitness.upcoming, 1);
  assert.equal(fakeMonday.state.settings[sync.GLOBAL_RACE_SYNC_STATUS_KEY].forceFull, false);
  // 커서는 그대로 유지된다
  assert.equal(fakeMonday.state.settings[sync.GLOBAL_RACE_SYNC_STATUS_KEY].sources.pinoyfitness.cursor, "2026-12-21T19:53:02");
});

// ── findExisting · dedupe 순수 함수 ─────────────────────────────────────────────────────────────

test("findExistingGlobalRaceRow — source_key → registration_url(같은 국가·유일) → 제목+날짜(같은 국가·유일) 순서", () => {
  const rows = [
    { id: "r1", source_key: "SG:official:tour-de-care-2027", catalog_key: null, title: "Tour de Care 2027", event_date: "2027-01-17", registration_url: "https://www.tourdecare.sg/", country: "SG", is_manual: false },
    { id: "r2", source_key: "SG:justrunlah-connect:2xu-compression-run-singapore-2027", catalog_key: null, title: "2XU Compression Run Singapore 2027", event_date: "2027-03-21", registration_url: "https://connect.justrunlah.com/event/2xu-compression-run-singapore-2027/", country: "SG", is_manual: false },
    { id: "r3", source_key: "PH:raceroster:x", catalog_key: null, title: "Same URL Run 2027", event_date: "2027-05-01", registration_url: "https://raceroster.com/events/2027/1/dup", country: "PH", is_manual: false },
    { id: "r4", source_key: "KR:json:9", catalog_key: null, title: "2XU Compression Run 2027", event_date: "2027-03-21", registration_url: "https://raceroster.com/events/2027/1/dup", country: null, is_manual: false },
  ];
  const claimed = new Set();
  // ① source_key 정확 일치
  const tour = sync.findExistingGlobalRaceRow(
    { source_key: "SG:official:tour-de-care-2027", country: "SG", title: "Tour de Care 2027", event_date: "2027-01-17", registration_url: null },
    rows,
    claimed,
  );
  assert.equal(tour.id, "r1");
  // ② 같은 국가 + registration_url 일치(제목이 달라도)
  const byUrl = sync.findExistingGlobalRaceRow(
    { source_key: "PH:pinoyfitness:same-url-run-2027", country: "PH", title: "Different Title 2027", event_date: "2027-05-02", registration_url: "https://raceroster.com/events/2027/1/dup" },
    rows,
    claimed,
  );
  assert.equal(byUrl.id, "r3", "같은 국가의 URL 일치 행을 찾는다 — 국가 없는 KR 레거시(r4)는 후보가 아니다");
  // ③ 같은 국가 + 같은 날짜 + 제목 유사 (2XU: Singapore 유무 차이)
  const twoXu = sync.findExistingGlobalRaceRow(
    { source_key: "SG:runsociety:2xu-compression-run-2027", country: "SG", title: "2XU Compression Run 2027", event_date: "2027-03-21", registration_url: "https://2xurun.com/registration/" },
    rows,
    claimed,
  );
  assert.equal(twoXu.id, "r2");
  // 같은 날 같은 계열이 2건 이상이면 매칭하지 않는다(LEG 덮어쓰기 방지) — 'RUN IN CLARK 2027' 은 LEG 1·2 둘 다에 유사 매칭된다
  const legRows = [
    { id: "l1", source_key: "PH:pinoyfitness:run-in-clark-leg-1-2027", catalog_key: null, title: "RUN IN CLARK (LEG 1) 2027", event_date: "2027-03-14", registration_url: null, country: "PH", is_manual: false },
    { id: "l2", source_key: "PH:other:run-in-clark-leg-2", catalog_key: null, title: "RUN IN CLARK LEG 2 2027", event_date: "2027-03-14", registration_url: null, country: "PH", is_manual: false },
  ];
  assert.equal(
    sync.findExistingGlobalRaceRow(
      { source_key: "PH:pinoyfitness:run-in-clark-2027-new", country: "PH", title: "RUN IN CLARK 2027", event_date: "2027-03-14", registration_url: null },
      legRows,
      new Set(),
    ),
    null,
  );
  // 반대로 자기 LEG 행 하나만 정확히 가리키면(제목에 LEG 1) 그 행과 매칭된다
  assert.equal(
    sync.findExistingGlobalRaceRow(
      { source_key: "PH:pinoyfitness:run-in-clark-leg-1-2027-new", country: "PH", title: "RUN IN CLARK LEG 1 2027", event_date: "2027-03-14", registration_url: null },
      legRows,
      new Set(),
    )?.id,
    "l1",
  );
  // claimed 된 행은 다시 쓰지 않는다
  assert.equal(
    sync.findExistingGlobalRaceRow(
      { source_key: "SG:official:tour-de-care-2027", country: "SG", title: "Tour de Care 2027", event_date: "2027-01-17", registration_url: "https://www.tourdecare.sg/" },
      rows,
      new Set(["r1"]),
    ),
    null,
  );
});

test("dedupeGlobalRaceRecords — 지난 대회 제외 · source_key 중복 제거(뒤 값 우선)", () => {
  const base = { country: "PH", source: "pinoyfitness", source_id: 1, end_date: null, location_label: "", region: "", distances: [], registration_url: null, registration_url_kind: "unknown", detail_url: "", homepage_url: null, organizer: null, source_platform: null, status: "unknown", registration_period: null, registration_end_date: null, notes: "", latitude: null, longitude: null, evidence_url: "", source_updated_at: null };
  const out = sync.dedupeGlobalRaceRecords(
    [
      { ...base, source_key: "PH:a", title: "first", event_date: "2027-02-01" },
      { ...base, source_key: "PH:a", title: "second", event_date: "2027-02-01" },
      { ...base, source_key: "PH:past", title: "past", event_date: "2026-12-31" },
      { ...base, source_key: "PH:today", title: "today", event_date: "2027-01-01" },
    ],
    "2027-01-01",
  );
  assert.deepEqual(out.map((r) => [r.source_key, r.title]), [
    ["PH:a", "second"],
    ["PH:today", "today"],
  ]);
});

// ── 크론 라우트 — CRON_SECRET fail-closed ─────────────────────────────────────────────────────────

globalThis.__globalRaceAuthSession = null;
globalThis.__globalRaceSyncCalls = [];
routeStubsEnabled = true;
const route = await import("../app/api/cron/sync-global-races/route.ts");
const ROUTE_URL = "https://crewone.co.kr/api/cron/sync-global-races";

function requestWith(headers = {}, url = ROUTE_URL) {
  return new Request(url, { headers });
}

test("크론 라우트 — CRON_SECRET 이 설정되면 Authorization: Bearer 일치 시 200 + syncGlobalRaces 호출", async () => {
  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-cron-secret";
  try {
    globalThis.__globalRaceSyncCalls = [];
    const okRes = await route.GET(requestWith({ authorization: "Bearer test-cron-secret" }));
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.ok, true);
    assert.deepEqual(globalThis.__globalRaceSyncCalls.at(-1), { trigger: "cron", forceFull: false });

    // ?full=1 → 전수 재수집 요청
    const fullRes = await route.GET(requestWith({ authorization: "Bearer test-cron-secret" }, `${ROUTE_URL}?full=1`));
    assert.equal(fullRes.status, 200);
    assert.deepEqual(globalThis.__globalRaceSyncCalls.at(-1), { trigger: "cron", forceFull: true });

    // POST 도 같은 인증 규칙
    const postRes = await route.POST(requestWith({ authorization: "Bearer test-cron-secret" }));
    assert.equal(postRes.status, 200);
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  }
});

test("크론 라우트 fail-closed — 비밀값 불일치·헤더 없음·위조 x-vercel-cron 헤더는 전부 401", async () => {
  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-cron-secret";
  globalThis.__globalRaceAuthSession = null;
  try {
    globalThis.__globalRaceSyncCalls = [];
    for (const headers of [
      {},
      { authorization: "Bearer wrong-secret" },
      { authorization: "test-cron-secret" },
      { "x-vercel-cron": "1" },
      { "x-vercel-cron": "1", authorization: "Bearer wrong" },
    ]) {
      const res = await route.GET(requestWith(headers));
      assert.equal(res.status, 401, `headers=${JSON.stringify(headers)}`);
      assert.deepEqual(await res.json(), { ok: false, error: "Unauthorized" });
    }
    const postRes = await route.POST(requestWith({ authorization: "Bearer wrong-secret" }));
    assert.equal(postRes.status, 401);
    assert.equal(globalThis.__globalRaceSyncCalls.length, 0, "인증 실패 시 동기화가 실행되지 않는다");
  } finally {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  }
});

test("크론 라우트 fail-closed — CRON_SECRET 미설정이면 Vercel Cron 헤더·Bearer 가 있어도 전부 401 (플랫폼 관리자 세션만 예외)", async () => {
  const previousSecret = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  globalThis.__globalRaceAuthSession = null;
  try {
    globalThis.__globalRaceSyncCalls = [];
    const noHeader = await route.GET(requestWith({}));
    assert.equal(noHeader.status, 401);
    const withVercelCron = await route.GET(requestWith({ "x-vercel-cron": "1" }));
    assert.equal(withVercelCron.status, 401);
    const withBearer = await route.GET(requestWith({ authorization: "Bearer test-cron-secret" }));
    assert.equal(withBearer.status, 401, "미설정 시 어떤 Bearer 값도 통과하지 못한다");
    assert.equal(globalThis.__globalRaceSyncCalls.length, 0);

    // 비관리자 세션 → 401
    globalThis.__globalRaceAuthSession = { member: { platformAdmin: false } };
    assert.equal((await route.GET(requestWith({}))).status, 401);
    // 플랫폼 관리자 세션 → 200
    globalThis.__globalRaceAuthSession = { member: { platformAdmin: true } };
    const adminRes = await route.GET(requestWith({}));
    assert.equal(adminRes.status, 200);
    assert.equal(globalThis.__globalRaceSyncCalls.length, 1);
  } finally {
    globalThis.__globalRaceAuthSession = null;
    if (previousSecret !== undefined) process.env.CRON_SECRET = previousSecret;
  }
});

test("크론 라우트 소스 — SHA-256 + timingSafeEqual 비교, x-vercel-cron 헤더를 인증에 쓰지 않는다, 동기화 실패는 500", () => {
  const source = read("app/api/cron/sync-global-races/route.ts");
  assert.match(source, /createHash\("sha256"\)/);
  assert.match(source, /timingSafeEqual\(/);
  assert.match(source, /Authorization|authorization/);
  assert.match(source, /if \(!secret\) return false/, "미설정 시 false(fail-closed)");
  assert.doesNotMatch(source, /headers\.get\(["']x-vercel-cron["']\)/, "x-vercel-cron 헤더를 읽어 인증에 쓰지 않는다");
  assert.match(source, /getSession\(\)/);
  assert.match(source, /isPlatformAdmin\(session\.member\)/);
  assert.match(source, /status:\s*result\.ok \? 200 : 500/);
  assert.match(source, /export async function POST/);
  // 기존 KR 크론 라우트는 그대로 (수정 금지)
  const krRoute = read("app/api/cron/sync-marathons/route.ts");
  assert.match(krRoute, /syncMarathonEvents\(\)/);
});

// ── 배선 — vercel.json · .env.example · 보드 요일 영문화 · 시드 영문 ────────────────────────────────

test("vercel.json — /api/cron/sync-global-races 를 20 19 * * * (04:20 KST) 에 추가하고 기존 KR 크론은 유지한다", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const globalCron = vercel.crons.find((c) => c.path === "/api/cron/sync-global-races");
  assert.ok(globalCron, "해외 대회 크론이 등록돼야 한다");
  assert.equal(globalCron.schedule, "20 19 * * *");
  const krCron = vercel.crons.find((c) => c.path === "/api/cron/sync-marathons");
  assert.equal(krCron.schedule, "0 19 * * *", "KR 크론 스케줄은 그대로");
  assert.ok(vercel.crons.some((c) => c.path === "/api/cron/send-notifications"));
  assert.ok(vercel.crons.some((c) => c.path === "/api/cron/sync-onestep-garmin"));
  assert.equal(vercel.crons.length, 4);
  // 해외 크론이 KR 크론(04:00) 뒤에 붙는지(문자열 비교)
  assert.ok(vercel.crons.indexOf(globalCron) > vercel.crons.indexOf(krCron));
});

test(".env.example — CRON_SECRET 이 세 크론 라우트 공용 fail-closed 값임을 안내한다", () => {
  const env = read(".env.example");
  assert.match(env, /sync-global-races/);
  assert.match(env, /sync-marathons/);
  assert.match(env, /send-notifications/);
  assert.match(env, /fail-closed/);
  assert.match(env, /x-vercel-cron 헤더는 위조 가능해 인증에 쓰지 않는다/);
});

test("shared-marathon-board — 날짜 배지 요일을 localizeWeekday(event.weekday_label, locale) 로 영문화(EN: Sun/Mon)", () => {
  const board = read("components/shared-marathon-board.tsx");
  assert.match(board, /import \{[^}]*localizeWeekday[^}]*\} from "@\/lib\/i18n\/labels"/);
  const localized = board.match(/localizeWeekday\(event\.weekday_label, locale\)/g) ?? [];
  assert.equal(localized.length, 2, "대회 카드 날짜 배지 + 참여자 모달 제목 두 곳");
  assert.doesNotMatch(board, /\{event\.weekday_label\}/, "요일을 그대로(한글) 그리는 곳이 남아 있으면 안 된다");
});

test("global-race-sources — 한글 잔존 시드 2건 영문화(PH BT21 Venue TBA · MY Terengganu Registration …)", () => {
  const file = read("lib/global-race-sources.ts");
  assert.ok(file.includes('location_label: "Venue TBA (Metro Manila)"'));
  assert.ok(file.includes('registration_period: "Registration 2026.05.18 ~ 2027.01.23"'));
  assert.ok(!file.includes("장소 추후 공지"));
  assert.ok(!file.includes("접수 2026.05.18"));
});

// ── 시드 중복 제거(제목+날짜) — PR #91 시드 49건 ↔ 2단계 수집 118건 ────────────────────────────────

test("시드 중복 제거 — 같은 국가·같은 날·제목 유사(2XU: 시드 Singapore 2027 vs RunSociety 2027)면 DB 행이 있으면 시드를 숨긴다", () => {
  const dbRow = {
    source_key: "SG:runsociety:2xu-compression-run-2027",
    registration_url: "https://2xurun.com/registration/",
    country: "SG",
    event_date: "2027-03-21",
    title: "2XU Compression Run 2027",
  };
  const seed = {
    source_key: "SG:justrunlah-connect:2xu-compression-run-singapore-2027",
    registration_url: "https://connect.justrunlah.com/event/2xu-compression-run-singapore-2027/",
    country: "SG",
    event_date: "2027-03-21",
    title: "2XU Compression Run Singapore 2027",
  };
  const otherDay = { ...seed, source_key: "X:1", event_date: "2027-03-22", title: "2XU Compression Run Singapore 2027" };
  const otherCountry = { ...seed, source_key: "X:2", country: "MY", title: "2XU Compression Run Singapore 2027" };
  const otherRace = { ...seed, source_key: "X:3", title: "Tampines Lunar Run 2027" };
  const picked = country.filterUnlistedSeedEvents([dbRow], [seed, otherDay, otherCountry, otherRace]);
  assert.deepEqual(
    picked.map((s) => s.source_key),
    ["X:1", "X:2", "X:3"],
    "같은 국가·같은 날·제목 유사인 시드만 숨는다(날짜·국가·제목이 다르면 유지)",
  );
});

test("시드 중복 제거 — 실제 PR #91 시드 49건에 RunSociety 6건을 DB 행으로 넣으면 겹치는 시드가 사라진다", () => {
  const seeds = sources.GLOBAL_RACE_SEED_EVENTS.map((s) => ({
    source_key: s.source_key,
    registration_url: s.registration_url,
    country: s.country,
    event_date: s.event_date,
    title: s.title,
  }));
  const all = country.filterUnlistedSeedEvents([], seeds);
  assert.equal(all.length, 49, "DB 가 비면 시드 49건 전부 유지");

  // RunSociety 6건(실측 2027 표본)을 DB 행으로 가장
  const sgDbRows = [
    { source_key: "SG:runsociety:woodlands-new-year-run-2027", registration_url: "https://www.onepa.gov.sg/events/x", country: "SG", event_date: "2027-01-03", title: "Woodlands New Year Run 2027" },
    { source_key: "SG:runsociety:tampines-lunar-run-2027", registration_url: "https://www.onepa.gov.sg/events/y", country: "SG", event_date: "2027-01-31", title: "Tampines Lunar Run 2027" },
    { source_key: "SG:runsociety:tour-de-care-2027", registration_url: "https://www.tourdecare.sg/", country: "SG", event_date: "2027-01-17", title: "Tour de Care 2027" },
    { source_key: "SG:runsociety:total-defence-challenge-2027", registration_url: "https://totaldefencechallenge.com/register", country: "SG", event_date: "2027-02-15", title: "Total Defence Challenge 2027" },
    { source_key: "SG:runsociety:2xu-compression-run-2027", registration_url: "https://2xurun.com/registration/", country: "SG", event_date: "2027-03-21", title: "2XU Compression Run 2027" },
  ];
  const remaining = country.filterUnlistedSeedEvents(sgDbRows, seeds);
  const remainingKeys = remaining.map((s) => s.source_key);
  for (const hidden of [
    "SG:justrunlah-connect:2xu-compression-run-singapore-2027",
    "SG:official:tour-de-care-2027",
    "SG:runsociety:tampines-lunar-run-2027",
    "SG:runsociety:woodlands-new-year-run-2027",
    "SG:official:total-defence-challenge-2027",
  ]) {
    assert.ok(!remainingKeys.includes(hidden), `${hidden} 시드는 DB 행과 중복이라 숨는다`);
  }
  assert.equal(remaining.length, 49 - 5);
  // PH·MY 시드는 그대로 — SG 행이 다른 국가 시드를 숨기지 않는다
  assert.equal(remaining.filter((s) => s.country === "PH").length, 15);
  assert.equal(remaining.filter((s) => s.country === "MY").length, 22);
});

test("normalizeSharedRaceTitleKey · sharedRaceTitleKeysMatch — 연도·구두점 제거와 포함 매칭", () => {
  assert.equal(country.normalizeSharedRaceTitleKey("2XU Compression Run Singapore 2027"), "2xucompressionrunsingapore");
  assert.equal(country.sharedRaceTitleKeysMatch("2xucompressionrun", "2xucompressionrunsingapore"), true);
  assert.equal(country.sharedRaceTitleKeysMatch("tourdecare", "tourdecare"), true);
  assert.equal(country.sharedRaceTitleKeysMatch("run", "runsingapore"), false, "6자 미만은 포함 매칭하지 않는다");
});
