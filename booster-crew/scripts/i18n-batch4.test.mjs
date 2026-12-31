/**
 * Batch 4 i18n 단위 테스트 — 대형 보드 · 운영 콘솔 · 설정 · 스티커 모달 최종 스위프
 *   실행: node --test scripts/i18n-batch4.test.mjs   (booster-crew 폴더에서)
 *
 *  · Batch 4 에서 새로 추가한 KO/EN 네임스페이스가 같은 키 구조 · 빈 값 없음 · {placeholder} 일치
 *  · 영문 문구에 한글 음절이 남아 있지 않다
 *  · 주간 훈련표 요일/날짜 헬퍼(lib/training-shared.ts) 의 locale 인자(기본 ko 무회귀 · en 영문 전환)
 *  · 매주 정기런 요약 헬퍼(lib/crew-regular-run.ts) 의 locale 인자(기본 ko 무회귀 · en 영문 전환)
 *  · Batch 4 대상 컴포넌트가 모두 useI18n 을 사용한다
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const base = path.resolve(parentDir, specifier);
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { KO, EN } = await import("../lib/i18n/messages.ts");
const {
  TRAINING_WEEKDAY_LABELS,
  TRAINING_WEEKDAY_LABELS_EN,
  formatDateWithWeekdayLabel,
  formatWeekRangeLabel,
  trainingWeekdayLabel,
  trainingWeekdayLabels,
} = await import("../lib/training-shared.ts");
const {
  CREW_REGULAR_RUN_DEFAULT_TITLE_EN,
  describeRegularRunSchedule,
  formatRegularRunWeekdaysLabel,
  normalizeCrewRegularRunSetting,
  regularRunDisplayTitle,
} = await import("../lib/crew-regular-run.ts");

const BATCH4_NAMESPACES = [
  "boardView",
  "confirmDelete",
  "crewBadgeSummary",
  "rankingPrize",
  "runSticker",
  "shoeCloset",
  "regularRunEditor",
  "marathonBoard",
  "rouletteBoard",
  "challengeBoard",
  "trainingBoard",
  "settingsGear",
  "crewConsole",
];

const BATCH4_COMPONENTS = [
  "components/run-sticker-modal.tsx",
  "components/shoe-closet.tsx",
  "components/board-view-mode.tsx",
  "components/ranking-prize-box.tsx",
  "components/confirm-delete-modal.tsx",
  "components/crew-badge-summary.tsx",
  "components/crew-marathon-board.tsx",
  "components/crew-roulette-board.tsx",
  "components/crew-challenge-board.tsx",
  "components/crew-training-board.tsx",
  "components/crew-regular-run-editor.tsx",
  "components/crew-settings-gear.tsx",
  "components/crew-console.tsx",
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

test("Batch 4 사전 네임스페이스가 KO·EN 모두 존재하고 키·placeholder·빈 값이 맞다", () => {
  for (const ns of BATCH4_NAMESPACES) {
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

test("Batch 4 영문 문구에 한글 음절이 남아 있지 않다", () => {
  const offenders = [];
  for (const ns of BATCH4_NAMESPACES) {
    for (const [key, value] of collectStrings(EN[ns])) {
      if (HANGUL.test(value)) offenders.push(`${ns}.${key}`);
    }
  }
  assert.deepEqual(offenders, [], "EN 문구에 남은 한글");
});

test("주간 훈련표 요일 라벨 — 기본 ko 무회귀 · en 영문", () => {
  assert.deepEqual([...TRAINING_WEEKDAY_LABELS], ["월", "화", "수", "목", "금", "토", "일"]);
  assert.deepEqual([...TRAINING_WEEKDAY_LABELS_EN], ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.deepEqual([...trainingWeekdayLabels()], [...TRAINING_WEEKDAY_LABELS]);
  assert.deepEqual([...trainingWeekdayLabels("ko")], [...TRAINING_WEEKDAY_LABELS]);
  assert.deepEqual([...trainingWeekdayLabels("en")], [...TRAINING_WEEKDAY_LABELS_EN]);
  assert.equal(trainingWeekdayLabel(0), "월");
  assert.equal(trainingWeekdayLabel(3, "ko"), "목");
  assert.equal(trainingWeekdayLabel(0, "en"), "Mon");
  assert.equal(trainingWeekdayLabel(6, "en"), "Sun");
  assert.ok(trainingWeekdayLabels("en").every((l) => !HANGUL.test(l)));
});

test("날짜 요일 라벨·주간 범위 라벨 — 기본 ko 무회귀 · en 영문", () => {
  // 2026-12-29 = 화요일, 2026-12-28(월) ~ 2027-01-03(일)
  assert.equal(formatDateWithWeekdayLabel("2026-12-29"), "12/29(화)");
  assert.equal(formatDateWithWeekdayLabel("2026-12-29", "ko"), "12/29(화)");
  const enDate = formatDateWithWeekdayLabel("2026-12-29", "en");
  assert.equal(enDate, "12/29(Tue)");
  assert.ok(!HANGUL.test(enDate));

  assert.equal(formatWeekRangeLabel("2026-12-21"), "12.21(월) ~ 12.27(일)");
  assert.equal(formatWeekRangeLabel("2026-12-21", "ko"), "12.21(월) ~ 12.27(일)");
  const enWeek = formatWeekRangeLabel("2026-12-21", "en");
  assert.equal(enWeek, "12.21(Mon) ~ 12.27(Sun)");
  assert.ok(!HANGUL.test(enWeek));
  assert.equal(formatWeekRangeLabel("2026-12-28"), "12.28(월) ~ 2027.1.03(일)");
  assert.equal(formatWeekRangeLabel("2026-12-28", "en"), "12.28(Mon) ~ 2027.1.03(Sun)");
});

test("매주 정기런 요약 헬퍼 — 기본 ko 무회귀 · en 영문", () => {
  const schedule = normalizeCrewRegularRunSetting({
    enabled: true,
    weekdays: [1, 3],
    time: "19:00",
    location: "오산 죽미령 평화공원",
    repeatTraining: true,
    trainingSummary: "인터벌 800m×6",
  });
  assert.equal(formatRegularRunWeekdaysLabel([1, 3]), "화·목");
  assert.equal(formatRegularRunWeekdaysLabel([1, 3], "ko"), "화·목");
  assert.equal(formatRegularRunWeekdaysLabel([1, 3], "en"), "Tue·Thu");
  assert.equal(formatRegularRunWeekdaysLabel([0, 1, 2, 3, 4, 5, 6], "en"), "Every day");
  assert.equal(formatRegularRunWeekdaysLabel([], "en"), "");

  assert.equal(describeRegularRunSchedule(schedule), "매주 화·목 · 19:00 · 오산 죽미령 평화공원");
  assert.equal(describeRegularRunSchedule(schedule, "ko"), "매주 화·목 · 19:00 · 오산 죽미령 평화공원");
  assert.equal(describeRegularRunSchedule(schedule, "en"), "Every Tue·Thu · 19:00 · 오산 죽미령 평화공원");

  const enSchedule = normalizeCrewRegularRunSetting({ ...schedule, location: "Olympic Park" });
  const enDesc = describeRegularRunSchedule(enSchedule, "en");
  assert.equal(enDesc, "Every Tue·Thu · 19:00 · Olympic Park");
  assert.ok(!HANGUL.test(enDesc));
  assert.equal(describeRegularRunSchedule(normalizeCrewRegularRunSetting({ weekdays: [0, 1, 2, 3, 4, 5, 6], time: "06:30" }), "en"), "Every day · 06:30");

  assert.equal(CREW_REGULAR_RUN_DEFAULT_TITLE_EN, "Regular run");
  assert.equal(regularRunDisplayTitle(normalizeCrewRegularRunSetting({})), "정기런");
  assert.equal(regularRunDisplayTitle(normalizeCrewRegularRunSetting({}), "en"), "Regular run");
  assert.equal(regularRunDisplayTitle(normalizeCrewRegularRunSetting({ title: "나이트런" }), "en"), "나이트런");
  assert.ok(!HANGUL.test(regularRunDisplayTitle(normalizeCrewRegularRunSetting({}), "en")));
});

test("Batch 4 대상 컴포넌트가 모두 useI18n 을 사용한다", () => {
  for (const rel of BATCH4_COMPONENTS) {
    const src = readFileSync(path.join(root, rel), "utf8");
    assert.ok(src.includes('from "@/components/i18n/locale-provider"'), `${rel}: useI18n import 없음`);
    assert.ok(src.includes("useI18n("), `${rel}: useI18n 호출 없음`);
  }
});
