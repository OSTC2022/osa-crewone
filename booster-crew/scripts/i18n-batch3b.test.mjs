/**
 * Batch 3 (2/2) i18n 단위 테스트 — 트레이닝 랩(/pace) · 크루방 전체
 *   실행: node --test scripts/i18n-batch3b.test.mjs   (booster-crew 폴더에서)
 *
 *  · Batch 3-2 에서 새로 추가한 KO/EN 네임스페이스가 같은 키 구조 · 빈 값 없음 · {placeholder} 일치
 *  · 영문 문구에 한글 음절이 남아 있지 않다
 *  · lib/vdot-hr-zones.ts 의 locale 인자(기본 ko 무회귀 · en 영문 전환)
 *  · lib/i18n/labels.ts 의 /pace 라벨 매핑 (활동명·VDOT 레벨·종목·VO2Max 날짜)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = path.join(root, specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

import { KO, EN } from "../lib/i18n/messages.ts";
import {
  formatRunDateLabelsEn,
  localizeRaceKeyLabel,
  localizeRunActivityLabel,
  localizeVdotHint,
  localizeVdotLevel,
  localizeVdotLowSampleBadge,
  localizeVo2MaxDate,
} from "../lib/i18n/labels.ts";
import { attendanceDateLabel } from "../lib/attendance.ts";
import {
  DEFAULT_SESSION_TAB,
  SESSION_TABS,
  SESSION_TABS_EN,
  buildHrZones,
  buildSessionForTab,
  buildSessionShareText,
  buildThresholdSession,
  estimateZoneLabel,
  estimateZonePhrase,
  formatMinuteLabel,
  getSessionTab,
  getSessionTabs,
} from "../lib/vdot-hr-zones.ts";

const { ROOM_CATEGORIES, ROOM_CATEGORIES_EN, formatKstDateTime, roomCategoryMeta } = await import("../lib/room.ts");
const { categoryLabel, ruleChipLabels } = await import("../lib/rules.ts");

const BATCH3B_NAMESPACES = [
  "pace",
  "crewGate",
  "crewRoomPage",
  "crewPage",
  "crewMembers",
  "roomHeader",
  "roomBoard",
  "roomPostAdmin",
  "postForm",
  "postDetail",
  "joinRequests",
  "roomCover",
  "roomHeroFlip",
  "crewRanking",
  "crewBadges",
  "crewMileage",
  "crewVotes",
];

const HANGUL = /[\uAC00-\uD7A3]/;

function placeholders(value) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function collectStrings(value, path = "", out = []) {
  if (typeof value === "string") {
    out.push([path, value]);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectStrings(v, path ? `${path}.${k}` : k, out);
  }
  return out;
}

test("Batch 3-2 사전 네임스페이스가 KO·EN 모두 존재하고 키·placeholder·빈 값이 맞다", () => {
  for (const ns of BATCH3B_NAMESPACES) {
    const ko = KO[ns];
    const en = EN[ns];
    assert.ok(ko && typeof ko === "object", `KO.${ns} 없음`);
    assert.ok(en && typeof en === "object", `EN.${ns} 없음`);
    const koStrings = new Map(collectStrings(ko));
    const enStrings = new Map(collectStrings(en));
    assert.deepEqual([...koStrings.keys()].sort(), [...enStrings.keys()].sort(), `${ns} 키 구조 불일치`);
    assert.ok(koStrings.size > 0, `${ns} 키 없음`);
    for (const [key, koValue] of koStrings) {
      const enValue = enStrings.get(key);
      assert.ok(koValue.trim(), `KO.${ns}.${key} 빈 값`);
      assert.ok(typeof enValue === "string" && enValue.trim(), `EN.${ns}.${key} 빈 값`);
      assert.deepEqual(placeholders(koValue), placeholders(enValue), `${ns}.${key} placeholder 불일치`);
    }
  }
});

test("Batch 3-2 영문 문구에 한글 음절이 남아 있지 않다", () => {
  const offenders = [];
  for (const ns of BATCH3B_NAMESPACES) {
    for (const [key, value] of collectStrings(EN[ns])) {
      if (HANGUL.test(value)) offenders.push(`${ns}.${key}`);
    }
  }
  assert.deepEqual(offenders, [], "EN 문구에 남은 한글");
});

test("/pace 심박 구간 영문 이름 (ko 는 원문 그대로)", () => {
  const ko = buildHrZones({ hrMax: 175 });
  const en = buildHrZones({ hrMax: 175, locale: "en" });
  assert.equal(ko[0].name, "Z1 · 회복 조깅");
  assert.equal(en[0].name, "Z1 · Recovery jog");
  assert.equal(en[3].name, "Sub-Threshold");
  assert.ok(en.every((z) => z.low === ko[0].low || Number.isFinite(z.low)));
  assert.ok(en.every((z) => !HANGUL.test(z.name + z.shortName + z.estimateLabel)));
  assert.deepEqual(
    en.map((z) => [z.low, z.high]),
    ko.map((z) => [z.low, z.high]),
    "구간 수치는 로케일과 무관하게 같다",
  );
});

test("/pace 추정 영역 문구 (ko 무회귀 · en 영문)", () => {
  assert.equal(estimateZoneLabel(69.1), "저강도 유산소 훈련 영역으로 추정");
  assert.equal(estimateZoneLabel(69.1, "en"), "Estimated: low-intensity aerobic zone");
  assert.equal(estimateZonePhrase(69.1), "저강도 유산소 훈련");
  assert.equal(estimateZonePhrase(69.1, "en"), "low-intensity aerobic");
  assert.equal(estimateZoneLabel(40, "en"), "Estimated: very low · recovery zone");
  assert.equal(estimateZoneLabel(40), "매우 낮은 강도 · 회복 영역으로 추정");
});

test("/pace 세션 탭 라벨 영문 (ko 무회귀)", () => {
  assert.deepEqual(
    SESSION_TABS.map((t) => t.label),
    ["E · 이지런", "M · 지속주", "T · 역치", "I · 인터벌", "R · 스피드"],
  );
  assert.deepEqual(
    SESSION_TABS_EN.map((t) => t.label),
    ["E · Easy run", "M · Steady run", "T · Threshold", "I · Intervals", "R · Speed"],
  );
  assert.equal(DEFAULT_SESSION_TAB, "T");
  assert.equal(getSessionTab("E").label, "E · 이지런");
  assert.equal(getSessionTab("E", "en").label, "E · Easy run");
  assert.equal(getSessionTabs("en")[2].optionLabel, "Sets");
  assert.equal(getSessionTabs()[2].optionLabel, "세트");
  assert.ok(SESSION_TABS_EN.every((t) => !HANGUL.test([t.label, t.shortName, t.tagline, t.sectionSubtitle, t.mainLabelText, t.optionLabel].join(" "))));
});

test("/pace 세션 빌더 — 기본은 한국어 그대로, en 은 한글 0", () => {
  const ko = buildThresholdSession({ hrMax: 175, sets: 3 });
  assert.equal(ko.title, "Sub-Threshold 12분 × 3");
  assert.equal(ko.blocks[1].name, "1세트");
  assert.equal(ko.mainValue, "36분");

  for (const tab of SESSION_TABS) {
    for (const opt of tab.options) {
      const s = buildSessionForTab(tab.key, { hrMax: 175, value: opt, locale: "en" });
      const text = [
        s.title,
        s.subtitle,
        s.mainValue,
        s.mainCaption ?? "",
        s.mainLabelText,
        s.banner ?? "",
        ...s.coachTips,
        ...s.blocks.flatMap((b) => [b.name, b.detail, b.note ?? "", b.timeLabel, b.paceLabel ?? ""]),
      ].join(" | ");
      assert.ok(!HANGUL.test(text), `en 세션에 한글: ${tab.key}/${opt} → ${text}`);
    }
  }
  const en = buildSessionForTab("T", { hrMax: 175, value: 3, locale: "en" });
  assert.equal(en.title, "Sub-Threshold 12 min × 3");
  assert.equal(en.blocks[1].name, "Set 1");
  assert.equal(en.mainValue, "36 min");
  assert.ok(en.coachTips[0].includes("**12 min × 2 sets**"));
});

test("/pace 분 표기 영문 (ko 무회귀)", () => {
  assert.equal(formatMinuteLabel(45), "45분");
  assert.equal(formatMinuteLabel(4.5), "4분 30초");
  assert.equal(formatMinuteLabel(0.75), "45초");
  assert.equal(formatMinuteLabel(45, "en"), "45m");
  assert.equal(formatMinuteLabel(4.5, "en"), "4m 30s");
  assert.equal(formatMinuteLabel(0.75, "en"), "45s");
});

test("/pace 세션 공유 텍스트 — ko 원문 유지 · en 영문", () => {
  const session = buildThresholdSession({ hrMax: 175, sets: 3 });
  const ko = buildSessionShareText({ tab: "T", session, hrMax: 175 });
  assert.ok(ko.startsWith("[CrewOne 트레이닝 랩] T · 역치 · Sub-Threshold 12분 × 3"));
  assert.ok(ko.includes("총 65분 · 본훈련 36분"));
  assert.ok(ko.includes("코치 팁:"));

  const enSession = buildThresholdSession({ hrMax: 175, sets: 3, locale: "en" });
  const en = buildSessionShareText({ tab: "T", session: enSession, hrMax: 175, locale: "en" });
  assert.ok(en.startsWith("[CrewOne Training Lab] T · Threshold · Sub-Threshold 12 min × 3"));
  assert.ok(en.includes("Total 65m · Main 36 min"));
  assert.ok(en.includes("Coach tip:"));
  assert.ok(!HANGUL.test(en), `공유 텍스트에 한글: ${en}`);
});

test("/pace 라벨 매핑 — 가민 활동명·VDOT 레벨·표본 부족 배지·종목·날짜", () => {
  assert.equal(localizeRunActivityLabel("야외 러닝", "ko"), "야외 러닝");
  assert.equal(localizeRunActivityLabel("야외 러닝", "en"), "Outdoor run");
  assert.equal(localizeRunActivityLabel("트레드밀 러닝", "en"), "Treadmill run");

  assert.equal(localizeVdotLevel("클럽 러너", "ko"), "클럽 러너");
  assert.equal(localizeVdotLevel("클럽 러너", "en"), "Club runner");
  assert.equal(localizeVdotLevel("월드클래스", "en"), "World-class");

  assert.equal(localizeVdotHint("지구력 베이스를 쌓는 단계", "ko"), "지구력 베이스를 쌓는 단계");
  assert.equal(localizeVdotHint("지구력 베이스를 쌓는 단계", "en"), "Building your endurance base");

  assert.equal(localizeVdotLowSampleBadge("표본 부족 (참고치)", "ko"), "표본 부족 (참고치)");
  assert.equal(localizeVdotLowSampleBadge("표본 부족 (참고치)", "en"), "Small sample (for reference)");

  assert.equal(localizeRaceKeyLabel("full", "ko", "풀"), "풀");
  assert.equal(localizeRaceKeyLabel("full", "en", "풀"), "Full");
  assert.equal(localizeRaceKeyLabel("half", "en", "하프"), "Half");
  assert.equal(localizeRaceKeyLabel("10k", "en", "10K"), "10K");

  assert.equal(localizeVo2MaxDate("2026-12-14", "ko"), "12월 14일");
  assert.equal(localizeVo2MaxDate("2026-12-14", "en"), "Dec 14");
  const labels = formatRunDateLabelsEn(1797000000, 9 * 3600, "2026-12-31");
  assert.ok(!HANGUL.test(labels.dateLabel + labels.shortDateLabel));
});

test("크루방 말머리·시각·출석 날짜 라벨 영문 매핑 (ko 무회귀)", () => {
  assert.equal(roomCategoryMeta("notice").label, "공지");
  assert.equal(roomCategoryMeta("notice", "ko").desc, "크루 공지 · 필독");
  assert.equal(roomCategoryMeta("notice", "en").label, "Notice");
  assert.equal(roomCategoryMeta("regular", "en").label, "Regular run");
  assert.equal(roomCategoryMeta("unknown-id", "en").label, "Free talk");
  assert.equal(ROOM_CATEGORIES.length, ROOM_CATEGORIES_EN.length);
  assert.deepEqual(
    ROOM_CATEGORIES.map((c) => c.id),
    ROOM_CATEGORIES_EN.map((c) => c.id),
  );
  const iso = "2026-12-26T08:30:00.000Z"; // 17:30 KST
  assert.equal(formatKstDateTime(iso), "12.26 (토) 오후 5:30");
  const en = formatKstDateTime(iso, "en");
  assert.ok(!HANGUL.test(en), en);
  assert.match(en, /12\.26 \(Sat\) 5:30 PM/);
  assert.equal(attendanceDateLabel("2026-12-26"), "12/26 (토)");
  assert.equal(attendanceDateLabel("2026-12-26", "en"), "12/26 (Sat)");
});

test("시즌 룰 칩·활동 종목 라벨 영문 (ko 무회귀)", () => {
  const rules = { allowedTypes: ["OUTDOOR_RUN", "TREADMILL_RUN"], minDistanceKm: 3, dailyMaxKm: 20, weekendBonusMultiplier: 2 };
  const ko = ruleChipLabels(rules);
  assert.deepEqual(ko, ["인정 종목 OUTDOOR_RUN · TREADMILL_RUN", "최소 거리 3km", "일일 최대 인정 20km", "주말 2배 보너스"]);
  const en = ruleChipLabels(rules, "en");
  assert.deepEqual(en, ["Allowed types Outdoor run · Treadmill", "Min distance 3 km", "Daily max 20 km", "Weekend bonus 2×"]);
  assert.ok(en.every((label) => !HANGUL.test(label)));
  assert.equal(categoryLabel("OUTDOOR_RUN"), "야외 러닝");
  assert.equal(categoryLabel("OUTDOOR_RUN", "en"), "Outdoor run");
  assert.equal(categoryLabel(null, "en"), "Run");
});
