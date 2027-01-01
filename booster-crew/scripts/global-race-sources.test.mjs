/**
 * 🌏 국가별 공식 대회 일정·접수처 레지스트리 + 2027 시드 단위 테스트 (외부 의존성 0 — Node 내장 test runner)
 *   실행: node --test scripts/global-race-sources.test.mjs   (booster-crew 폴더에서)
 *
 *  · 4개국(KR·PH·SG·MY) 모두 공식 소스 3곳 이상 · https URL · id 유일 · 역할/설명(ko/en) 존재
 *  · 2027 시드(PH·SG·MY): source_key 유일 · 날짜/거리/접수 URL 형식·검증 호스트 · 접수 URL 이 있으면 source_platform 필수
 *  · 미확인 대회(KLSCM 2027·Milo 2027·SIHM 2027)는 시드에 넣지 않는다(소스 링크로만 안내)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  GLOBAL_RACE_COUNTRY_CODES,
  GLOBAL_RACE_SEED_COUNTRIES,
  GLOBAL_RACE_SEED_EVENTS,
  GLOBAL_RACE_SOURCES,
  globalRaceSeedFor,
  globalRaceSourceById,
  globalRaceSourcesFor,
} from "../lib/global-race-sources.ts";

const ALLOWED_ROLES = ["calendar", "registration", "organizer"];

/** 2027-01-01 조사 때 HTTP 200(또는 브라우저)으로 확인한 호스트 — 시드 URL 은 이 도메인 안의 https 주소만 */
const VERIFIED_HOST_SUFFIXES = [
  // PH
  "raceroster.com",
  "pinoyfitness.com",
  "takbo.ph",
  "runrio.com",
  "run711.com",
  "runantiquetrail.com",
  "myruntime.com",
  "teammalaya.org",
  "quickbib.fit",
  // SG
  "justrunlah.com",
  "runsociety.com",
  "jomrun.com",
  "2xurun.com",
  "singaporeinternationalmarathon.com",
  "psgwerunsingapore.com",
  "themusicrun.com.sg",
  "tourdecare.sg",
  "nusbcr.com",
  "salvationarmy.org.sg",
  "kingtrailevents.online",
  "totaldefencechallenge.com",
  // MY
  "racexasia.com",
  "howei.com",
  "checkpointspot.asia",
  "kl-marathon.com",
  // KR 공식 캘린더
  "gorunning.kr",
  "runninglife.co.kr",
  "runningon.co.kr",
  "toge.run",
];

function assertHttpsUrl(value, label) {
  assert.equal(typeof value, "string", `${label}: 문자열`);
  assert.match(value, /^https:\/\/[^\s]+$/, `${label}: https URL`);
  const parsed = new URL(value);
  assert.equal(parsed.protocol, "https:", `${label}: https`);
  assert.equal(/\s/.test(value), false, `${label}: 공백 없음`);
  assert.equal(/localhost|127\.0\.0\.1|example\.(com|org)/.test(value), false, `${label}: 실제 주소`);
  const host = parsed.hostname.replace(/^www\./, "");
  assert.ok(
    VERIFIED_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`)),
    `${label}: 검증된 공식 호스트 (${host})`,
  );
}

test("지원 국가는 KR·PH·SG·MY 4개국이고 국가 칩 순서와 같다", () => {
  assert.deepEqual([...GLOBAL_RACE_COUNTRY_CODES], ["KR", "PH", "SG", "MY"]);
});

test("국가별 공식 소스는 3~5곳 이상이고 필수 필드가 모두 채워져 있다", () => {
  for (const code of GLOBAL_RACE_COUNTRY_CODES) {
    const sources = globalRaceSourcesFor(code);
    assert.ok(sources.length >= 3, `${code}: 공식 소스 3곳 이상 (현재 ${sources.length})`);
    assert.ok(sources.length <= 6, `${code}: 공식 소스가 지나치게 많지 않다 (현재 ${sources.length})`);
    for (const source of sources) {
      assert.equal(source.country, code, `${source.id}: country`);
      assert.ok(source.id && /^[a-z0-9-]+$/.test(source.id), `${source.id}: id 형식`);
      assert.ok(source.name.trim().length > 0, `${source.id}: 이름`);
      assert.ok(ALLOWED_ROLES.includes(source.role), `${source.id}: role`);
      assert.ok(source.descKo.trim().length >= 8, `${source.id}: 한국어 설명`);
      assert.ok(source.descEn.trim().length >= 8, `${source.id}: 영문 설명`);
      assert.equal(/[\uAC00-\uD7A3]/.test(source.descEn), false, `${source.id}: 영문 설명에 한글 없음`);
      assertHttpsUrl(source.url, `source ${source.id}`);
    }
    // 국가마다 최소 한 가지 역할(일정 캘린더 또는 접수·결제)은 반드시 있다
    assert.ok(
      sources.some((s) => s.role === "calendar" || s.role === "registration"),
      `${code}: 일정 캘린더 또는 접수 소스가 있다`,
    );
  }
});

test("소스 id 는 저장소 전체에서 유일하고 URL 도 중복이 없다", () => {
  const ids = GLOBAL_RACE_SOURCES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "id 유일");
  const urls = GLOBAL_RACE_SOURCES.map((s) => s.url);
  assert.equal(new Set(urls).size, urls.length, "URL 유일");
  assert.equal(globalRaceSourceById("pinoyfitness")?.country, "PH");
  assert.equal(globalRaceSourceById("does-not-exist"), null);
  // 미지 코드·빈 값은 KR 소스로 안전하게 떨어진다
  assert.deepEqual(
    globalRaceSourcesFor(undefined).map((s) => s.id),
    globalRaceSourcesFor("KR").map((s) => s.id),
  );
  assert.deepEqual(
    globalRaceSourcesFor("jp").map((s) => s.id),
    globalRaceSourcesFor("KR").map((s) => s.id),
  );
  assert.equal(globalRaceSourcesFor(" ph ").every((s) => s.country === "PH"), true);
});

test("말레이시아 접수처 4곳(CheckPointSpot·RaceXasia·JomRun·Howei)이 모두 소스에 있다", () => {
  const my = globalRaceSourcesFor("MY").map((s) => s.id);
  for (const required of ["checkpointspot", "racexasia", "jomrun", "howei"]) {
    assert.ok(my.includes(required), `MY 소스에 ${required}`);
  }
  // 필리핀은 Race Roster 접수 경로, 싱가포르는 JustRunLah Connect 접수 경로가 포함된다
  assert.ok(globalRaceSourcesFor("PH").some((s) => s.url.includes("raceroster.com")));
  assert.ok(globalRaceSourcesFor("SG").some((s) => s.url.includes("connect.justrunlah.com")));
  // KR 은 일정 캘린더 4곳(대회별 공식 홈페이지 접수는 대회 카드의 공식 신청 링크가 담당)
  assert.ok(globalRaceSourcesFor("KR").every((s) => s.role === "calendar"));
  assert.ok(globalRaceSourcesFor("KR").length >= 3);
});

test("2027 시드는 PH·SG·MY 세 국가만, 국가별 최소 물량과 고유 source_key 를 가진다", () => {
  assert.deepEqual([...GLOBAL_RACE_SEED_COUNTRIES], ["PH", "SG", "MY"]);
  assert.ok(globalRaceSeedFor("PH").length >= 12, `PH 시드 12개 이상 (현재 ${globalRaceSeedFor("PH").length})`);
  assert.ok(globalRaceSeedFor("SG").length >= 10, `SG 시드 10개 이상 (현재 ${globalRaceSeedFor("SG").length})`);
  assert.ok(globalRaceSeedFor("MY").length >= 15, `MY 시드 15개 이상 (현재 ${globalRaceSeedFor("MY").length})`);
  assert.equal(globalRaceSeedFor("KR").length, 0, "KR 은 기존 자동 동기화가 채운다(시드 없음)");
  assert.equal(globalRaceSeedFor("JP").length, 0);

  const keys = GLOBAL_RACE_SEED_EVENTS.map((e) => e.source_key);
  assert.equal(new Set(keys).size, keys.length, "source_key 유일");
  for (const event of GLOBAL_RACE_SEED_EVENTS) {
    assert.ok(event.source_key.startsWith(`${event.country}:`), `${event.source_key}: 국가 접두`);
  }
});

test("2027 시드 대회마다 날짜·제목·장소·주최·거리 형식이 올바르다", () => {
  for (const event of GLOBAL_RACE_SEED_EVENTS) {
    const label = event.source_key;
    assert.ok(event.title.trim().length >= 4, `${label}: 대회명`);
    assert.match(event.event_date, /^\d{4}-\d{2}-\d{2}$/, `${label}: event_date YYYY-MM-DD`);
    const [year, month, day] = event.event_date.split("-").map(Number);
    assert.equal(year, 2027, `${label}: 2027 시즌`);
    assert.ok(month >= 1 && month <= 12, `${label}: 월`);
    assert.ok(day >= 1 && day <= 31, `${label}: 일`);
    // 실제 달력에 있는 날짜(2월 30일 같은 값 금지)
    const parsed = new Date(Date.UTC(year, month - 1, day));
    assert.equal(parsed.getUTCMonth(), month - 1, `${label}: 실제 날짜`);
    assert.equal(parsed.getUTCDate(), day, `${label}: 실제 날짜`);

    assert.ok(event.location_label.trim().length >= 2, `${label}: 장소`);
    assert.ok(event.region.trim().length >= 2, `${label}: 지역`);
    assert.ok(event.organizer.trim().length >= 2, `${label}: 주최`);
    assert.ok(event.notes.trim().length >= 4, `${label}: 비고`);
    assert.ok(["open", "closed", "unknown"].includes(event.status), `${label}: status`);

    assert.ok(Array.isArray(event.distances), `${label}: distances 배열`);
    for (const distance of event.distances) {
      assert.equal(typeof distance, "string", `${label}: 거리 문자열`);
      assert.ok(distance.trim().length >= 2, `${label}: 거리 값`);
      assert.equal(new Set(event.distances).size, event.distances.length, `${label}: 거리 중복 없음`);
    }

    if (event.registration_url) {
      assertHttpsUrl(event.registration_url, `${label} registration_url`);
      assert.ok(event.source_platform, `${label}: 접수 URL 이 있으면 source_platform 필수`);
    }
    if (event.source_platform) {
      assert.equal(/[\uAC00-\uD7A3]/.test(event.source_platform), false, `${label}: source_platform 영문/고유명`);
    }
    if (event.detail_url) assertHttpsUrl(event.detail_url, `${label} detail_url`);
    if (event.registration_end_date) {
      assert.match(event.registration_end_date, /^\d{4}-\d{2}-\d{2}$/, `${label}: registration_end_date`);
      assert.ok(
        event.registration_end_date <= event.event_date,
        `${label}: 접수 마감일은 대회일과 같거나 그 전`,
      );
    }
  }
});

test("접수 마감일이 지난(2027-01-01 이전) 대회는 open 이 아니라 closed/unknown 이다", () => {
  const TODAY = "2027-01-01";
  for (const event of GLOBAL_RACE_SEED_EVENTS) {
    if (event.registration_end_date && event.registration_end_date < TODAY) {
      assert.notEqual(event.status, "open", `${event.source_key}: 마감일이 지났는데 open`);
    }
  }
  // 명시적 회귀 케이스 — Subang Jaya Half Marathon 2027 은 2026-12-31 마감
  const sjhm = GLOBAL_RACE_SEED_EVENTS.find((e) => e.source_key === "MY:racexasia:sjhm27");
  assert.ok(sjhm, "Subang Jaya Half Marathon 2027 시드");
  assert.equal(sjhm.status, "closed");
  assert.equal(sjhm.registration_end_date, "2026-12-31");
  assert.ok(sjhm.registration_url.startsWith("https://register.racexasia.com/my/sjhm27/registrations/"));
});

test("핵심 공식 대회의 접수 URL 이 검증된 공식 주소 그대로 들어 있다", () => {
  const byKey = new Map(GLOBAL_RACE_SEED_EVENTS.map((e) => [e.source_key, e]));
  // PH — Race Roster 접수 (Pinoy Fitness JSON-LD offers.url)
  assert.equal(
    byKey.get("PH:raceroster:ayala-philippine-marathon-2027")?.registration_url,
    "https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027",
  );
  assert.equal(byKey.get("PH:raceroster:ayala-tacbo-2027")?.registration_url, "https://raceroster.com/events/2027/167060/tacbo-2027");
  assert.equal(byKey.get("PH:raceroster:ayala-tacbo-2027")?.source_platform, "Race Roster");
  // SG — JustRunLah Connect 접수
  assert.equal(
    byKey.get("SG:justrunlah-connect:2xu-compression-run-singapore-2027")?.registration_url,
    "https://connect.justrunlah.com/event/2xu-compression-run-singapore-2027/",
  );
  // MY — RaceXasia · Howei · JomRun · CheckPointSpot 4개 접수처가 모두 들어 있다
  assert.equal(byKey.get("MY:racexasia:sjhm27")?.source_platform, "RaceXasia");
  assert.equal(byKey.get("MY:howei:terengganumarathon2027")?.source_platform, "Howei");
  assert.equal(byKey.get("MY:jomrun:miri-half-marathon-2027")?.source_platform, "JomRun");
  assert.equal(byKey.get("MY:checkpointspot:malaysia-marathon-2027")?.source_platform, "CheckPointSpot");
  const myPlatforms = new Set(globalRaceSeedFor("MY").map((e) => e.source_platform));
  for (const platform of ["RaceXasia", "Howei", "JomRun", "CheckPointSpot"]) {
    assert.ok(myPlatforms.has(platform), `MY 시드에 ${platform} 접수 대회`);
  }
});

test("미확인 2027 대회(KLSCM·Milo·SIHM)는 시드에 넣지 않는다", () => {
  for (const event of GLOBAL_RACE_SEED_EVENTS) {
    assert.equal(/kl.?marathon|klscm/i.test(event.title), false, `KLSCM 2027 은 날짜 미게시 → 시드 금지 (${event.title})`);
    assert.equal(/milo/i.test(event.title), false, `Milo 2027 은 일정 미게시 → 시드 금지 (${event.title})`);
    assert.equal(/singapore international marathon/i.test(event.title), false, `SIHM 2027 은 날짜 미정 → 시드 금지 (${event.title})`);
  }
  // 대신 두 대회는 "공식 소스" 링크로만 안내한다
  assert.ok(globalRaceSourcesFor("MY").some((s) => s.url.includes("kl-marathon.com")));
  assert.ok(globalRaceSourcesFor("SG").some((s) => s.url.includes("singaporeinternationalmarathon.com")));
});
