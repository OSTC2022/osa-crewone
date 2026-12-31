/**
 * lib/i18n/messages.ts · lib/i18n/countries.ts 로케일 단위 테스트 (Batch 1)
 *   실행: node --test scripts/i18n-batch1.test.mjs   (booster-crew 폴더에서)
 *
 *  · KR → ko, SG·MY·PH → en 매핑 (getLocaleFromCountry · getLocaleFromCountryCookie)
 *  · KO / EN 사전 키 구조가 완전히 같고(누락 0), 빈 문자열이 없으며, {placeholder} 집합도 같다
 *  · formatMessage 자리표시자 치환
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  COUNTRIES,
  getLocaleFromCountry,
  getLocaleFromCountryCookie,
  normalizeCountryCode,
} from "../lib/i18n/countries.ts";
import { KO, EN, MESSAGES, getMessages, formatMessage } from "../lib/i18n/messages.ts";

function walk(node, prefix, out) {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) walk(value, path, out);
    else out.set(path, value);
  }
  return out;
}

function placeholders(value) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test("국가 → 언어 매핑: KR=ko, SG·MY·PH=en, 모르는 값은 KR(ko)", () => {
  assert.equal(getLocaleFromCountry("KR"), "ko");
  assert.equal(getLocaleFromCountry("SG"), "en");
  assert.equal(getLocaleFromCountry("MY"), "en");
  assert.equal(getLocaleFromCountry("PH"), "en");
  assert.equal(getLocaleFromCountry("kr"), "ko");
  assert.equal(getLocaleFromCountry("sg"), "en");
  assert.equal(getLocaleFromCountry(undefined), "ko");
  assert.equal(getLocaleFromCountry(""), "ko");
  assert.equal(getLocaleFromCountry("JP"), "ko");
  assert.equal(getLocaleFromCountry(null), "ko");

  // COUNTRIES 정의와 일치
  for (const c of Object.values(COUNTRIES)) {
    assert.equal(getLocaleFromCountry(c.code), c.locale, `${c.code} locale`);
  }
  // 쿠키 값 기준
  assert.equal(getLocaleFromCountryCookie("SG"), "en");
  assert.equal(getLocaleFromCountryCookie("MY"), "en");
  assert.equal(getLocaleFromCountryCookie("PH"), "en");
  assert.equal(getLocaleFromCountryCookie("KR"), "ko");
  assert.equal(getLocaleFromCountryCookie(null), "ko");
  assert.equal(normalizeCountryCode("ph"), "PH");
});

test("getMessages: ko/en 반환 · 알 수 없는 값은 한국어(ko)로 안전하게", () => {
  assert.equal(getMessages("ko"), KO);
  assert.equal(getMessages("en"), EN);
  assert.equal(getMessages(undefined), KO);
  assert.equal(getMessages("xx"), KO);
  assert.equal(MESSAGES.ko, KO);
  assert.equal(MESSAGES.en, EN);
});

test("KO·EN 사전 키 구조가 완전히 같다 (누락·추가 0)", () => {
  const ko = walk(KO, "", new Map());
  const en = walk(EN, "", new Map());
  const koKeys = [...ko.keys()].sort();
  const enKeys = [...en.keys()].sort();
  const missingEn = koKeys.filter((k) => !en.has(k));
  const missingKo = enKeys.filter((k) => !ko.has(k));
  assert.deepEqual(missingEn, [], "EN 에 빠진 키");
  assert.deepEqual(missingKo, [], "KO 에 빠진 키");
  assert.ok(koKeys.length >= 300, `Batch 1 문구 키 수 (${koKeys.length})`);
});

test("모든 문구가 비어 있지 않고, KO·EN 의 {placeholder} 집합이 같다", () => {
  const ko = walk(KO, "", new Map());
  const en = walk(EN, "", new Map());
  const empty = [];
  const mismatch = [];
  for (const [key, koVal] of ko) {
    const enVal = en.get(key);
    if (Array.isArray(koVal) || Array.isArray(enVal)) {
      if (!Array.isArray(koVal) || !Array.isArray(enVal) || koVal.length !== enVal.length) mismatch.push(key);
      for (const v of [...(koVal ?? []), ...(enVal ?? [])]) {
        if (typeof v !== "string" || !v.trim()) empty.push(key);
      }
      continue;
    }
    if (typeof koVal !== "string" || !koVal.trim()) empty.push(`ko:${key}`);
    if (typeof enVal !== "string" || !enVal.trim()) empty.push(`en:${key}`);
    if (JSON.stringify(placeholders(koVal)) !== JSON.stringify(placeholders(enVal))) mismatch.push(key);
  }
  assert.deepEqual(empty, [], "빈 문구");
  assert.deepEqual(mismatch, [], "placeholder 불일치");
});

test("formatMessage: {name} 치환 · 값 없는 자리표시자는 그대로", () => {
  assert.equal(formatMessage("총 {count}명", { count: 12 }), "총 12명");
  assert.equal(formatMessage("{a} ~ {b}", { a: 1, b: 2 }), "1 ~ 2");
  assert.equal(formatMessage("{x} 그대로"), "{x} 그대로");
  assert.equal(formatMessage("no vars", { a: 1 }), "no vars");
});
