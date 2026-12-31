/**
 * Batch 2 i18n 단위 테스트 — 사전 확장(광장·라이브·랭킹·샵·홈·계정·알림·대회) + 지역·나이대·날짜 표시 헬퍼
 *   실행: node --test scripts/i18n-batch2.test.mjs   (booster-crew 폴더에서 · Node 24 기본 type stripping)
 *
 *  · Batch 2 에서 새로 추가한 KO/EN 네임스페이스가 같은 키 구조 · 빈 값 없음 · {placeholder} 일치
 *  · 지역/라이브 지역/나이대/스토어 카테고리 영문 표시 매핑 (ko 는 원문 그대로 = 무회귀)
 *  · formatKoreanDate(dateKey, "en") → 요일만 영문 약어, 기본(ko)은 기존 그대로
 */
import test from "node:test";
import assert from "node:assert/strict";

import { KO, EN } from "../lib/i18n/messages.ts";
import {
  AGE_TAB_EN,
  PROVINCE_EN,
  STORE_CATEGORY_EN,
  formatEnglishDate,
  localizeAgeGroupLabel,
  localizeAgeTab,
  localizeLiveRegionBadge,
  localizeLiveRegionGroup,
  localizePaymentMethod,
  localizePaymentStatus,
  localizeOrderStatus,
  localizeProvince,
  localizeRegionFilter,
  localizeRegionLabel,
  localizeStoreCategory,
  localizeStoreCategoryDesc,
  romanizePlaceName,
  weekdaySymbol,
} from "../lib/i18n/labels.ts";
import { formatKoreanDate } from "../lib/kst.ts";

const BATCH2_NAMESPACES = [
  "shop",
  "home",
  "loungeDir",
  "marathon",
  "officialRecord",
  "profileModal",
  "liveRoom",
  "liveFinish",
  "liveDetail",
  "crewHeader",
  "accountDetail",
  "notify",
  "partner",
];

function placeholders(value) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test("Batch 2 사전 네임스페이스가 KO·EN 모두 존재하고 키·placeholder·빈 값이 맞다", () => {
  for (const ns of BATCH2_NAMESPACES) {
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

test("Batch 2 영문 문구에 한글 음절이 남아 있지 않다", () => {
  const hangul = /[\uAC00-\uD7A3]/;
  const offenders = [];
  for (const ns of BATCH2_NAMESPACES) {
    for (const [key, value] of Object.entries(EN[ns])) {
      if (hangul.test(value)) offenders.push(`${ns}.${key}`);
    }
  }
  assert.deepEqual(offenders, [], "EN 문구에 남은 한글");
});

test("Batch 2 사전 전체 키 수 (Batch 1 대비 확장 확인)", () => {
  const count = (obj) => Object.keys(obj).reduce((sum, ns) => sum + Object.keys(obj[ns]).length, 0);
  assert.ok(count(KO) >= 900, `전체 키 ${count(KO)}`);
  assert.equal(count(KO), count(EN));
});

test("지역 라벨: 한국어는 원문 그대로, 영문은 시/도·도시 매핑", () => {
  assert.equal(localizeProvince("서울특별시", "ko"), "서울특별시");
  assert.equal(localizeProvince("서울특별시", "en"), "Seoul");
  assert.equal(localizeProvince("경기도", "en"), "Gyeonggi");
  assert.equal(localizeProvince("제주특별자치도", "en"), "Jeju");
  assert.equal(localizeProvince("기타", "en"), "Other");
  assert.equal(Object.keys(PROVINCE_EN).length >= 17, true);

  assert.equal(localizeRegionLabel("경기도", "오산시", "ko"), "경기도 오산시");
  assert.equal(localizeRegionLabel("경기도", "오산시", "en"), "Gyeonggi Osan-si");
  assert.equal(localizeRegionLabel("서울특별시", null, "en"), "Seoul");
  assert.equal(romanizePlaceName("여수"), "Yeosu");

  assert.equal(localizeRegionFilter("전체", "ko"), "전체");
  assert.equal(localizeRegionFilter("전체", "en"), "All");
  assert.equal(localizeRegionFilter("부산광역시", "en"), "Busan");
  assert.equal(localizeRegionFilter("강원특별자치도", "ko"), "강원특별자치도");
});

test("라이브 지역 묶음·카드 배지 영문 매핑 (label 헬퍼 — ko 는 원문 유지)", () => {
  assert.equal(localizeLiveRegionGroup("seoul", "ko", "서울"), "서울");
  assert.equal(localizeLiveRegionGroup("seoul", "en"), "Seoul");
  assert.equal(localizeLiveRegionGroup("gyeonggi", "en"), "Gyeonggi·Incheon");
  assert.equal(localizeLiveRegionGroup("gyeongsang", "en"), "Gyeongsang·Daegu·Ulsan·Busan");
  assert.equal(localizeLiveRegionGroup("etc", "en"), "Other");
  assert.equal(localizeLiveRegionGroup("jeju", "en"), "Jeju");
  assert.equal(localizeLiveRegionGroup("jeju", "ko", "제주"), "제주");

  assert.equal(localizeLiveRegionBadge("전남", "여수", "ko", "전남 여수"), "전남 여수");
  assert.equal(localizeLiveRegionBadge("전남", "여수", "en", "전남 여수"), "Jeonnam Yeosu");
  assert.equal(localizeLiveRegionBadge("서울", null, "en", "서울"), "Seoul");
});

test("나이대 표시 라벨: 20대→20s · 50대 이상→50s+ · 전체→All (DB 원본 값 유지)", () => {
  assert.equal(localizeAgeGroupLabel("20대", "ko"), "20대");
  assert.equal(localizeAgeGroupLabel("20대", "en"), "20s");
  assert.equal(localizeAgeGroupLabel("30대", "en"), "30s");
  assert.equal(localizeAgeGroupLabel("50대 이상", "en"), "50s+");
  assert.equal(localizeAgeGroupLabel("10세 미만", "en"), "Under 10");
  assert.equal(localizeAgeGroupLabel("미입력", "en"), "Not set");

  assert.equal(localizeAgeTab("all", "ko", "전체"), "전체");
  assert.equal(localizeAgeTab("all", "en", "전체"), "All");
  assert.equal(localizeAgeTab("20s", "en"), "20s");
  assert.equal(localizeAgeTab("50plus", "ko", "50대 이상"), "50대 이상");
  assert.equal(AGE_TAB_EN["50plus"], "50s+");
});

test("스토어 카테고리·주문 상태 영문 매핑", () => {
  assert.equal(localizeStoreCategory("amino", "ko", "아미노산·회복"), "아미노산·회복");
  assert.equal(localizeStoreCategory("amino", "en", "아미노산·회복"), "Amino & recovery");
  assert.equal(localizeStoreCategory("energy", "en", "에너지젤·수분"), "Energy gels & hydration");
  assert.equal(localizeStoreCategoryDesc("gear", "en", "러닝 벨트·양말·장비"), "Running belts · socks · gear");
  assert.ok(STORE_CATEGORY_EN.apparel);

  assert.equal(localizePaymentMethod("toss_card", "en", "신용·체크카드 / 간편결제"), "Card / easy pay");
  assert.equal(localizePaymentMethod("bank_transfer", "en", "무통장입금"), "Bank transfer");
  assert.equal(localizePaymentStatus("pending", "bank_transfer", "en", "입금 대기"), "Awaiting transfer");
  assert.equal(localizePaymentStatus("paid", null, "en", "결제 완료"), "Paid");
  assert.equal(localizeOrderStatus("shipped", "en", "배송 중"), "Shipped");
  assert.equal(localizeOrderStatus("shipped", "ko", "배송 중"), "배송 중");
});

test("formatKoreanDate: 기본은 기존 한국어 그대로, en 은 요일만 영문 약어", () => {
  assert.equal(formatKoreanDate("2026-12-25"), "2026.12.25 (금)");
  assert.equal(formatKoreanDate("2026-12-27"), "2026.12.27 (일)");
  assert.equal(formatKoreanDate("2026-12-25", "ko"), "2026.12.25 (금)");
  assert.equal(formatKoreanDate("2026-12-25", "en"), "2026.12.25 (Fri)");
  assert.equal(formatKoreanDate("2026-12-27", "en"), "2026.12.27 (Sun)");
  assert.equal(formatKoreanDate(null), "-");
  assert.equal(formatKoreanDate("2026-12-25", "en"), formatEnglishDate("2026-12-25"));
  assert.equal(weekdaySymbol(0, "ko"), "일");
  assert.equal(weekdaySymbol(0, "en"), "Sun");
});
