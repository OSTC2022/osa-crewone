/**
 * 🇰🇷 한국 / 🌏 Global 2분류 스위처 단위 테스트 (외부 의존성 0 — Node 내장 test runner)
 *   실행: npm run test:unit
 *
 *  · 2분류 매핑: KR → 한국, SG·MY·PH(기존 해외 쿠키·딥링크) → Global(EN) 활성
 *  · Global 선택: 기존 해외 국가(PH·SG·MY)는 그대로 유지, 한국에서 바꾸면 안전한 영문 기본값(SG)
 *  · 한국 선택: 항상 KR
 *  · 메뉴 옵션은 딱 2개(한국·Global)이고 나라가 늘어도 늘지 않는다 — 컴포넌트가 COUNTRY_LIST(4개국)를 쓰지 않는다
 *  · 기존 국가 코드 하위 호환: normalizeCountryCode · parseCountryCookie · getLocaleFromCountry ·
 *    국가별 메신저(KR 카톡 · SG/MY WhatsApp · PH Messenger) · 가입 순서 · /api/me/country 가 받는 코드
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  DEFAULT_GLOBAL_COUNTRY,
  getLocaleFromCountry,
  getLocaleFromCountryCookie,
  getPrimaryMessenger,
  getSecondaryMessengers,
  getSignupProviders,
  getSwitcherRegion,
  isCountryCode,
  isGlobalSwitcherRegion,
  normalizeCountryCode,
  parseCountryCookie,
  resolveSwitcherCountry,
  SWITCHER_COPY,
  SWITCHER_REGION_LIST,
  SWITCHER_REGION_META,
  SWITCHER_REGIONS,
  switcherRegionLabel,
  switcherRegionSub,
} from "../lib/i18n/countries.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1) 2분류 매핑 ────────────────────────────────────────────────────────────

test("2분류 매핑 — KR 만 한국, SG·MY·PH·모르는 값은 Global(EN)", () => {
  assert.equal(getSwitcherRegion("KR"), "KR");
  assert.equal(getSwitcherRegion("kr"), "KR");
  assert.equal(getSwitcherRegion(null), "KR");
  assert.equal(getSwitcherRegion(undefined), "KR");
  assert.equal(getSwitcherRegion("XX"), "KR");

  for (const code of ["SG", "MY", "PH", "sg", "ph", "my"]) {
    assert.equal(getSwitcherRegion(code), "GLOBAL", `${code} → Global`);
    assert.equal(isGlobalSwitcherRegion(code), true);
  }
  assert.equal(isGlobalSwitcherRegion("KR"), false);
});

test("하위 호환 — PH·SG·MY 쿠키는 모두 Global 선택으로 보이고 영문(EN)으로 표시된다", () => {
  assert.equal(getSwitcherRegion(parseCountryCookie("crewone_country=PH")), "GLOBAL");
  assert.equal(getSwitcherRegion(parseCountryCookie("crewone_country=SG")), "GLOBAL");
  assert.equal(getSwitcherRegion(parseCountryCookie("crewone_country=MY")), "GLOBAL");
  // 기존 파서·로케일 매핑은 1글자도 바뀌지 않는다
  assert.equal(parseCountryCookie("crewone_country=PH"), "PH");
  assert.equal(normalizeCountryCode("MY"), "MY");
  assert.equal(getLocaleFromCountry("PH"), "en");
  assert.equal(getLocaleFromCountryCookie("SG"), "en");
  assert.equal(getLocaleFromCountryCookie("KR"), "ko");
  assert.equal(getLocaleFromCountryCookie("nope"), "ko");
});

// ── 2) 2분류 선택 → 저장 국가 코드 ────────────────────────────────────────────

test("한국 선택 — 현재 국가가 무엇이든 KR 로 저장한다", () => {
  assert.equal(resolveSwitcherCountry("KR", "SG"), "KR");
  assert.equal(resolveSwitcherCountry("KR", "PH"), "KR");
  assert.equal(resolveSwitcherCountry("KR", "KR"), "KR");
  assert.equal(resolveSwitcherCountry("kr", undefined), "KR");
});

test("Global 선택 — 기존 해외 국가 쿠키(PH·SG·MY)는 유지한다", () => {
  assert.equal(resolveSwitcherCountry("GLOBAL", "PH"), "PH");
  assert.equal(resolveSwitcherCountry("GLOBAL", "SG"), "SG");
  assert.equal(resolveSwitcherCountry("GLOBAL", "MY"), "MY");
  assert.equal(resolveSwitcherCountry("global", "PH"), "PH");
});

test("Global 선택 — 한국(또는 값 없음)에서 바꾸면 안전한 영문 기본값(SG)을 쓴다", () => {
  assert.equal(resolveSwitcherCountry("GLOBAL", "KR"), DEFAULT_GLOBAL_COUNTRY);
  assert.equal(resolveSwitcherCountry("GLOBAL", undefined), DEFAULT_GLOBAL_COUNTRY);
  assert.equal(resolveSwitcherCountry("GLOBAL", null), DEFAULT_GLOBAL_COUNTRY);
  assert.equal(resolveSwitcherCountry("GLOBAL", "??"), DEFAULT_GLOBAL_COUNTRY);
  assert.equal(DEFAULT_GLOBAL_COUNTRY, "SG");
  // 저장되는 값은 항상 지원 국가 코드(KR·SG·MY·PH) — DB country·time_zone·/api/me/country 무손상
  for (const current of ["KR", "SG", "MY", "PH", undefined]) {
    for (const region of SWITCHER_REGIONS) {
      const next = resolveSwitcherCountry(region, current);
      assert.ok(isCountryCode(next), `${region}/${current} → ${next} 가 지원 국가 코드가 아니다`);
      assert.ok(COUNTRIES[next], `COUNTRIES[${next}]`);
    }
  }
  assert.equal(DEFAULT_COUNTRY, "KR");
});

test("2분류 선택 → 저장 → 다시 2분류로 읽으면 왕복이 맞는다", () => {
  let country = "KR";
  country = resolveSwitcherCountry("GLOBAL", country); // 신규 해외 → SG
  assert.equal(getSwitcherRegion(country), "GLOBAL");
  country = resolveSwitcherCountry("KR", country);
  assert.equal(getSwitcherRegion(country), "KR");
  // PH 쿠키 사용자는 Global 활성 → 한국 → 다시 Global 하면 PH 유지
  let ph = "PH";
  ph = resolveSwitcherCountry("KR", ph);
  assert.equal(ph, "KR");
  ph = resolveSwitcherCountry("GLOBAL", "PH");
  assert.equal(ph, "PH");
});

// ── 3) 메뉴 옵션은 딱 2개 ────────────────────────────────────────────────────

test("스위처 옵션 — 🇰🇷 한국(KO) · 🌏 Global(EN) 딱 2개, 순서 고정", () => {
  assert.deepEqual(SWITCHER_REGIONS, ["KR", "GLOBAL"]);
  assert.equal(SWITCHER_REGION_LIST.length, 2);
  assert.deepEqual(
    SWITCHER_REGION_LIST.map((o) => o.region),
    ["KR", "GLOBAL"],
  );
  const [kr, global] = SWITCHER_REGION_LIST;
  assert.deepEqual(
    { flag: kr.flag, badge: kr.badge, labelKo: kr.labelKo, labelEn: kr.labelEn, code: kr.code },
    { flag: "🇰🇷", badge: "KO", labelKo: "한국", labelEn: "Korea", code: "KR" },
  );
  assert.deepEqual(
    { flag: global.flag, badge: global.badge, labelKo: global.labelKo, labelEn: global.labelEn, code: global.code },
    { flag: "🌏", badge: "EN", labelKo: "Global", labelEn: "Global", code: DEFAULT_GLOBAL_COUNTRY },
  );
  // 나라(COUNTRIES)가 늘어도 2분류는 그대로 2개
  assert.equal(SWITCHER_REGION_LIST.length, 2);
  assert.ok(Object.keys(COUNTRIES).length >= 4);
});

test("스위처 문구 — ko/en 모두 있고, 한국어 화면은 '한국' · 영문 화면은 'Korea'", () => {
  assert.equal(SWITCHER_COPY.ko.title, "언어 선택");
  assert.equal(SWITCHER_COPY.en.title, "Choose language");
  assert.equal(switcherRegionLabel("KR", "ko"), "한국");
  assert.equal(switcherRegionLabel("KR", "en"), "Korea");
  assert.equal(switcherRegionLabel("GLOBAL", "ko"), "Global");
  assert.equal(switcherRegionLabel("GLOBAL", "en"), "Global");
  assert.equal(switcherRegionSub("KR", "ko"), SWITCHER_REGION_META.KR.subKo);
  assert.equal(switcherRegionSub("KR", "en"), SWITCHER_REGION_META.KR.subEn);
  assert.equal(switcherRegionSub("GLOBAL", "en"), "English");
  assert.match(switcherRegionSub("KR", "ko"), /한국어/);
  assert.match(switcherRegionSub("KR", "en"), /Korean/);
});

// ── 4) 컴포넌트 · 패널이 2분류만 그린다 (4개국 목록을 쓰지 않는다) ─────────────

test("지구본 스위처 컴포넌트 — SWITCHER_REGION_LIST(2개)로 그리고 COUNTRY_LIST 를 쓰지 않는다", () => {
  const src = read("components/global/country-globe-switcher.tsx");
  assert.match(src, /SWITCHER_REGION_LIST\.map\(/);
  assert.doesNotMatch(src, /\bCOUNTRY_LIST\b/);
  assert.doesNotMatch(src, /c\.dialCode/);
  assert.match(src, /data-testid=\"country-globe-switcher\"/);
  assert.match(src, /data-testid=\{`country-option-\$\{opt\.region\}`\}/);
  assert.match(src, /data-region=\{region\}/);
  assert.match(src, /resolveSwitcherCountry\(nextRegion, current\)/);
  assert.match(src, /getSwitcherRegion\(current\)/);
  // 기존 쿠키·이벤트 저장 로직 유지
  assert.match(src, /export function persistCountryPreference\(code: CountryCode\)/);
  assert.match(src, /\$\{COUNTRY_COOKIE\}=\$\{code\}/);
});

test("프로필 수정 /account 언어 패널 — 2분류(한국·Global)만 그리고 COUNTRY_LIST 를 쓰지 않는다", () => {
  const src = read("components/account-locale-panel.tsx");
  assert.match(src, /SWITCHER_REGION_LIST\.map\(/);
  assert.doesNotMatch(src, /\bCOUNTRY_LIST\b/);
  assert.match(src, /data-testid=\{`account-locale-option-\$\{opt\.region\}`\}/);
  assert.match(src, /resolveSwitcherCountry\(draftRegion, country\)/);
  assert.match(src, /JSON\.stringify\(\{ country: draftCountry \}\)/);
  assert.match(src, /getSwitcherRegion\(country\)/);
});

test("/api/me/country 는 기존 국가 코드(KR·SG·MY·PH)를 그대로 받는다(2분류가 저장하는 값)", () => {
  const src = read("app/api/me/country/route.ts");
  assert.match(src, /isCountryCode\(raw\)/);
  assert.match(src, /country must be one of KR, SG, MY, PH/);
});

// ── 5) 버리지 않은 것 — 국가별 메신저 · 가입 순서 ────────────────────────────

test("국가별 메신저·가입 순서 무손상 — KR 카톡 · SG/MY WhatsApp · PH Messenger", () => {
  assert.equal(getPrimaryMessenger("KR"), "kakao");
  assert.equal(getPrimaryMessenger("SG"), "whatsapp");
  assert.equal(getPrimaryMessenger("MY"), "whatsapp");
  assert.equal(getPrimaryMessenger("PH"), "messenger");
  assert.deepEqual(getSecondaryMessengers("KR"), []);
  assert.ok(getSecondaryMessengers("PH").includes("whatsapp"));
  assert.deepEqual(getSignupProviders("KR"), ["kakao", "google", "email"]);
  assert.deepEqual(getSignupProviders("PH"), ["google", "email"]);
});
