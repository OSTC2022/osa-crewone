/**
 * Batch 3 i18n 단위 테스트 — 사전 확장(가이드·크루 관리·가입 신청·스케줄 신청·MY CARD·PB 카드·푸시 안내)
 *   실행: node --test scripts/i18n-batch3.test.mjs   (booster-crew 폴더에서)
 *
 *  · Batch 3 에서 새로 추가한 KO/EN 네임스페이스가 같은 키 구조 · 빈 값 없음 · {placeholder} 일치
 *  · 영문 문구에 한글 음절이 남아 있지 않다
 *  · 가이드 카테고리 · 요일 · 목표 종목 · 스케줄 신청 오류 영문 매핑 (ko 는 원문 그대로 = 무회귀)
 *  · 푸시 브라우저 안내 detectBrowserGuide(locale: "en") 영문 문구
 */
import test from "node:test";
import assert from "node:assert/strict";

import { KO, EN } from "../lib/i18n/messages.ts";
import {
  GUIDE_CATEGORY_EN,
  localizeGuideCategoryDesc,
  localizeGuideCategoryLabel,
  localizePlanRequestError,
  localizePlanRequestEventLabel,
  localizeWeekday,
} from "../lib/i18n/labels.ts";
import { detectBrowserGuide } from "../lib/push-browser-guide.ts";
import { roomTabLabel, roomTabShortLabel } from "../lib/room-tabs.ts";

const BATCH3_NAMESPACES = [
  "guides",
  "crewManage",
  "joinApps",
  "planRequest",
  "myCard",
  "pbCard",
  "strength",
  "crewRoom",
];

function placeholders(value) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test("Batch 3 사전 네임스페이스가 KO·EN 모두 존재하고 키·placeholder·빈 값이 맞다", () => {
  for (const ns of BATCH3_NAMESPACES) {
    const ko = KO[ns];
    const en = EN[ns];
    assert.ok(ko && typeof ko === "object", `KO.${ns} 없음`);
    assert.ok(en && typeof en === "object", `EN.${ns} 없음`);
    const koKeys = Object.keys(ko).sort();
    const enKeys = Object.keys(en).sort();
    assert.deepEqual(koKeys, enKeys, `${ns} 키 구조 불일치`);
    assert.ok(koKeys.length > 0, `${ns} 키 없음`);
    for (const key of koKeys) {
      assert.ok(typeof ko[key] === "string" && ko[key].trim(), `KO.${ns}.${key} 빈 값`);
      assert.ok(typeof en[key] === "string" && en[key].trim(), `EN.${ns}.${key} 빈 값`);
      assert.deepEqual(placeholders(ko[key]), placeholders(en[key]), `${ns}.${key} placeholder 불일치`);
    }
  }
});

test("Batch 3 영문 문구에 한글 음절이 남아 있지 않다", () => {
  const hangul = /[\uAC00-\uD7A3]/;
  const offenders = [];
  for (const ns of BATCH3_NAMESPACES) {
    for (const [key, value] of Object.entries(EN[ns])) {
      if (hangul.test(value)) offenders.push(`${ns}.${key}`);
    }
  }
  assert.deepEqual(offenders, [], "EN 문구에 남은 한글");
});

test("Batch 3 사전 전체 키 수 (Batch 2 대비 확장 확인)", () => {
  const count = (obj) => Object.keys(obj).reduce((sum, ns) => sum + Object.keys(obj[ns]).length, 0);
  assert.ok(count(KO) >= 1200, `전체 키 ${count(KO)}`);
  assert.equal(count(KO), count(EN));
});

test("가이드 카테고리 영문 라벨·설명 매핑 (ko 는 원문 그대로)", () => {
  assert.equal(localizeGuideCategoryLabel("crew", "ko", "크루 운영"), "크루 운영");
  assert.equal(localizeGuideCategoryLabel("crew", "en", "크루 운영"), "CREW OPERATIONS");
  assert.equal(localizeGuideCategoryLabel("running", "en", "러닝·마라톤"), "RUNNING & MARATHON");
  assert.equal(localizeGuideCategoryDesc("strength", "ko", "원문"), "원문");
  assert.match(localizeGuideCategoryDesc("strength", "en", "원문"), /Strength|strength/i);
  assert.ok(GUIDE_CATEGORY_EN.service.label);
});

test("요일·목표 종목 표시 라벨 영문 매핑 (ko 는 원문 유지)", () => {
  assert.equal(localizeWeekday("월", "ko"), "월");
  assert.equal(localizeWeekday("월", "en"), "Mon");
  assert.equal(localizeWeekday("일", "en"), "Sun");
  assert.equal(localizePlanRequestEventLabel("full", "ko", "풀"), "풀");
  assert.equal(localizePlanRequestEventLabel("full", "en", "풀"), "Full");
  assert.equal(localizePlanRequestEventLabel("half", "en", "하프"), "Half");
  assert.equal(localizePlanRequestEventLabel("10k", "en", "10km"), "10km");
});

test("스케줄 신청 검증 오류 영문 매핑 — ko 는 원문 그대로", () => {
  assert.equal(localizePlanRequestError("이름을 입력해 주세요.", "ko"), "이름을 입력해 주세요.");
  assert.equal(localizePlanRequestError("이름을 입력해 주세요.", "en"), "Please enter your name.");
  assert.equal(
    localizePlanRequestError("메인 훈련 요일은 최대 3일까지 고를 수 있어요.", "en"),
    "You can pick up to 3 key training days.",
  );
  assert.equal(
    localizePlanRequestError("목표 기록: 풀 세계기록보다 빠른 시간은 계산할 수 없습니다.", "en"),
    "Goal time: we can't calculate a time faster than the world record.",
  );
  assert.equal(localizePlanRequestError("알 수 없는 오류", "en"), "알 수 없는 오류");
});

test("푸시 브라우저 안내 영문 문구 (locale: en) · 기본은 기존 한국어 그대로", () => {
  const ko = detectBrowserGuide("Mozilla/5.0 (Linux; Android 14; SM-S918) AppleWebKit/537.36 SamsungBrowser/25.0");
  assert.equal(ko.id, "samsung");
  assert.match(ko.summary, /삼성 인터넷/);
  const en = detectBrowserGuide("Mozilla/5.0 (Linux; Android 14; SM-S918) AppleWebKit/537.36 SamsungBrowser/25.0", {
    locale: "en",
  });
  assert.equal(en.id, "samsung");
  assert.equal(en.browser, "Samsung Internet");
  assert.ok(!/[\uAC00-\uD7A3]/.test(en.summary + en.steps.join(" ") + (en.chromeCta?.message ?? "")));
  const ios = detectBrowserGuide("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", { locale: "en" });
  assert.equal(ios.id, "ios_safari");
  assert.ok(!/[\uAC00-\uD7A3]/.test(ios.summary + ios.steps.join(" ")));
  const desktop = detectBrowserGuide("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", { locale: "en" });
  assert.equal(desktop.id, "desktop");
  assert.ok(!/[\uAC00-\uD7A3]/.test(desktop.summary + desktop.steps.join(" ")));
});

test("크루방 탭 라벨 영문 매핑 (ko 는 원문 유지)", () => {
  assert.equal(roomTabLabel("ranking", undefined, "ko"), "🏅 크루방");
  assert.equal(roomTabLabel("ranking", undefined, "en"), "🏅 Crew room");
  assert.equal(roomTabLabel("members", 12, "en"), "👥 Members (12)");
  assert.equal(roomTabLabel("members", 12), "👥 멤버 (12명)");
  assert.equal(roomTabShortLabel("training", "en"), "Training");
  assert.equal(roomTabShortLabel("training"), "주간 훈련표");
});
