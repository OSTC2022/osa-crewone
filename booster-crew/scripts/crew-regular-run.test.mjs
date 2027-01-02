/**
 * lib/crew-regular-run.ts 단위 테스트 — 매주 정기런 고정(주간 반복) 전개 규칙
 *   실행: node --test scripts/crew-regular-run.test.mjs   (booster-crew 폴더에서)
 *
 *  · 요일 전개(주간 훈련표 · 캘린더) · 지난주/이번주/다음주 어느 주든 같은 정기런
 *  · "매주 같은 훈련 반복" ON/OFF · 실제 일정과 중복 제거(override/alongside) · 이번 주만 휴런(skip)
 *  · 크루별 격리(key · 설정) · 정규화/검증/요약 문구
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
  CREW_REGULAR_RUN_SETTING_PREFIX,
  EMPTY_CREW_REGULAR_RUN_SCHEDULE,
  crewRegularRunSettingKey,
  crewRegularRunSettingValue,
  decideRegularRunDay,
  describeRegularRunSchedule,
  formatRegularRunWeekdaysLabel,
  hasRecurringRegularRun,
  isRegularRunDefaultContent,
  isRegularRunScheduledOn,
  isRegularRunSkippedOn,
  needsRegularRunDefaults,
  nextRegularRunDateOnOrAfter,
  normalizeCrewRegularRunSetting,
  projectRegularRunCalendarDates,
  regularRunDatesInWeek,
  regularRunDefaultContent,
  regularRunDisplayTitle,
  regularRunHeadline,
  resolveRegularRunDayContent,
  trainingWeekdayOfDateKey,
  withAutoCreatedDates,
  withSkippedDate,
} = await import("../lib/crew-regular-run.ts");

/** 2026-12-31(목) 기준 — 이번 주 월 2026-12-28 / 다음 주 월 2027-01-04 */
const THIS_WEEK = "2026-12-28";
const LAST_WEEK = "2026-12-21";
const NEXT_WEEK = "2027-01-04";

/** 화·목 19:00 정기런 + 매주 같은 훈련 반복 ON */
const SCHEDULE = normalizeCrewRegularRunSetting({
  enabled: true,
  weekdays: [1, 3],
  time: "19:00",
  location: "오산 죽미령 평화공원",
  title: "정기런",
  memo: "우천 시 실내 트랙",
  repeatTraining: true,
  trainingSummary: "인터벌 800m×6 — 워밍업 2km + 본훈련 + 쿨다운 1km",
  targetDistance: "10km",
  targetPace: "5'30\"/km",
});

test("날짜 키 → 주간 훈련표 요일 번호 (0=월 … 6=일)", () => {
  assert.equal(trainingWeekdayOfDateKey("2026-12-28"), 0); // 월
  assert.equal(trainingWeekdayOfDateKey("2026-12-29"), 1); // 화
  assert.equal(trainingWeekdayOfDateKey("2026-12-31"), 3); // 목
  assert.equal(trainingWeekdayOfDateKey("2027-01-02"), 5); // 토
  assert.equal(trainingWeekdayOfDateKey("2027-01-03"), 6); // 일
});

test("정규화 — 요일 중복 제거·정렬, 잘못된 값은 버리고, 텍스트 길이 제한을 지킨다", () => {
  const parsed = normalizeCrewRegularRunSetting(
    JSON.stringify({
      enabled: true,
      weekdays: ["3", 1, 1, 9, -1, 2.5, "화"],
      time: "7:05",
      location: "  죽미령  ",
      title: "  화요 정기런  ",
      memo: "메모",
      repeatTraining: true,
      trainingSummary: "  인터벌  ",
      targetDistance: "10km",
      targetPace: "5'30\"",
      skippedDates: ["2027-01-05", "bad", "2027-01-05"],
      autoCreatedDates: ["2027-01-05", "2026-99-99"],
    }),
  );
  assert.equal(parsed.enabled, true);
  assert.deepEqual(parsed.weekdays, [1, 3]); // 2.5·9·-1·"화" 는 버림
  assert.equal(parsed.time, "07:05");
  assert.equal(parsed.location, "죽미령");
  assert.equal(parsed.title, "화요 정기런");
  assert.equal(parsed.trainingSummary, "인터벌");
  assert.deepEqual(parsed.skippedDates, ["2027-01-05"]);
  assert.deepEqual(parsed.autoCreatedDates, ["2027-01-05"]);

  const bad = normalizeCrewRegularRunSetting({ enabled: "yes", weekdays: "1,3", time: "25:00" });
  assert.equal(bad.enabled, false);
  assert.deepEqual(bad.weekdays, []);
  assert.equal(bad.time, null);

  const passThrough = normalizeCrewRegularRunSetting(
    JSON.stringify(crewRegularRunSettingValue(SCHEDULE)),
  );
  assert.deepEqual(passThrough, SCHEDULE);

  assert.deepEqual(normalizeCrewRegularRunSetting(null), EMPTY_CREW_REGULAR_RUN_SCHEDULE);
  assert.equal(normalizeCrewRegularRunSetting(12345).enabled, false);
});

test("요일 전개 — 이번 주: 화·목에만 가상 정기런이 뜨고 훈련 내용·시간·장소가 채워진다", () => {
  assert.deepEqual(regularRunDatesInWeek(SCHEDULE, THIS_WEEK), ["2026-12-29", "2026-12-31"]);
  const tue = decideRegularRunDay(SCHEDULE, "2026-12-29", null);
  assert.equal(tue.kind, "virtual");
  assert.equal(tue.weekday, 1);
  assert.equal(tue.content.training_summary, "인터벌 800m×6 — 워밍업 2km + 본훈련 + 쿨다운 1km\n우천 시 실내 트랙");
  assert.equal(tue.content.training_time, "19:00");
  assert.equal(tue.content.target_distance, "10km");
  assert.equal(tue.content.target_pace, "5'30\"/km");
  assert.equal(tue.content.location_label, "오산 죽미령 평화공원");

  // 월·수·금·토·일은 정기런 요일이 아님
  for (const dateKey of ["2026-12-28", "2026-12-30", "2027-01-01", "2027-01-02", "2027-01-03"]) {
    assert.equal(decideRegularRunDay(SCHEDULE, dateKey, null).kind, "none", dateKey);
  }
  const thu = decideRegularRunDay(SCHEDULE, "2026-12-31", null);
  assert.equal(thu.kind, "virtual");
  assert.equal(thu.content.training_summary, tue.content.training_summary);
});

test("지난주·이번주·다음주 어느 주를 열어도 똑같은 정기런 훈련 프로그램이 자동으로 채워진다", () => {
  const lastTue = decideRegularRunDay(SCHEDULE, "2026-12-22", null);
  const thisTue = decideRegularRunDay(SCHEDULE, "2026-12-29", null);
  const nextTue = decideRegularRunDay(SCHEDULE, "2027-01-05", null);
  assert.equal(lastTue.kind, "virtual");
  assert.equal(thisTue.kind, "virtual");
  assert.equal(nextTue.kind, "virtual");
  // 매주 같은 훈련 반복 ON → 세 주의 훈련 프로그램이 완전히 같다
  assert.deepEqual(lastTue.content, thisTue.content);
  assert.deepEqual(nextTue.content, thisTue.content);

  assert.deepEqual(regularRunDatesInWeek(SCHEDULE, LAST_WEEK), ["2026-12-22", "2026-12-24"]);
  assert.deepEqual(regularRunDatesInWeek(SCHEDULE, NEXT_WEEK), ["2027-01-05", "2027-01-07"]);
});

test("매주 같은 훈련 반복 OFF — 정기런은 매주 뜨지만 훈련 프로그램(내용·거리·페이스)은 채우지 않는다", () => {
  const noRepeat = normalizeCrewRegularRunSetting({ ...SCHEDULE, repeatTraining: false });
  const tue = decideRegularRunDay(noRepeat, "2027-01-05", null);
  assert.equal(tue.kind, "virtual");
  assert.equal(tue.content.training_summary, "정기런\n우천 시 실내 트랙");
  assert.equal(tue.content.target_distance, "");
  assert.equal(tue.content.target_pace, "");
  // 시간·장소는 그대로
  assert.equal(tue.content.training_time, "19:00");
  assert.equal(tue.content.location_label, "오산 죽미령 평화공원");
  assert.equal(regularRunHeadline(noRepeat), "정기런");
  assert.equal(regularRunHeadline(SCHEDULE), "인터벌 800m×6 — 워밍업 2km + 본훈련 + 쿨다운 1km");
});

test("실제 정기런 행이 있으면 그 행이 우선(가상 정기런을 두 번 띄우지 않는다) · 이번 주만 수정됨 구분", () => {
  const defaultContent = regularRunDefaultContent(SCHEDULE);
  // 기본값 그대로인 실제 행 (참여 신청 때 만들어진 행 등) — customized=false, 기본값 일치
  const sameRow = { ...defaultContent, is_regular_run: true, is_hidden: false };
  const same = decideRegularRunDay(SCHEDULE, "2026-12-29", sameRow);
  assert.equal(same.kind, "override");
  assert.equal(same.customized, false);
  assert.equal(isRegularRunDefaultContent(sameRow, SCHEDULE), true);

  // 이번 주만 수정한 실제 행 — override(customized=true), 내용은 그 행 그대로
  const customRow = {
    ...defaultContent,
    training_summary: "인터벌 800m×6 — 20:00 나이트런",
    training_time: "20:00",
    is_regular_run: true,
    is_hidden: false,
  };
  const custom = decideRegularRunDay(SCHEDULE, "2026-12-29", customRow);
  assert.equal(custom.kind, "override");
  assert.equal(custom.customized, true);
  assert.equal(isRegularRunDefaultContent(customRow, SCHEDULE), false);

  // 같은 날 일반 훈련만 따로 입력한 경우 — 덮지 않고 alongside 로 정기런 안내만 병기
  const otherRow = {
    training_summary: "인터벌 800m×6",
    training_time: "20:00",
    target_distance: "8km",
    target_pace: "",
    location_label: "트랙",
    map_url: "",
    is_regular_run: false,
    is_hidden: false,
  };
  const aside = decideRegularRunDay(SCHEDULE, "2026-12-29", otherRow);
  assert.equal(aside.kind, "alongside");
  assert.deepEqual(aside.hint, { title: "정기런", time: "19:00", location: "오산 죽미령 평화공원" });

  // 운영진이 숨긴 날은 가상 정기런을 띄우지 않는다
  const hiddenRow = { ...defaultContent, is_regular_run: false, is_hidden: true };
  assert.equal(decideRegularRunDay(SCHEDULE, "2026-12-29", hiddenRow).kind, "none");
});

test("기본 시간이 설정돼 있는데도 빈 시간·장소·지도 링크로 저장된 예전 정기런 행 — 설정 기본값으로 보충한다", () => {
  // 실제 신고 사례: 매주 월·수 20:00 설정인데 기존 행은 훈련 내용만 '정기런'이고 시간이 비어 있다
  const userSchedule = normalizeCrewRegularRunSetting({
    enabled: true,
    weekdays: [0, 2],
    time: "20:00",
    repeatTraining: true,
  });
  const staleRow = {
    is_regular_run: true,
    is_hidden: false,
    training_summary: "정기런",
    training_time: null,
    target_distance: "",
    target_pace: "",
    location_label: "",
    map_url: "",
  };
  // 비어 있는 기본값만 있는 행은 '이번 주만 수정'이 아니라 기본 정기런 그대로다
  const decision = decideRegularRunDay(userSchedule, "2026-12-28", staleRow); // 월요일
  assert.equal(decision.kind, "override");
  assert.equal(decision.customized, false);
  assert.equal(isRegularRunDefaultContent(staleRow, userSchedule), true);
  assert.equal(needsRegularRunDefaults(staleRow, userSchedule), true);

  const resolved = resolveRegularRunDayContent(staleRow, userSchedule);
  assert.equal(resolved.training_summary, "정기런");
  assert.equal(resolved.training_time, "20:00");
  assert.equal(resolved.location_label, "");
  assert.equal(resolved.map_url, "");

  // 이미 20:00 이 저장된 행은 보충이 필요 없다
  assert.equal(needsRegularRunDefaults({ ...staleRow, training_time: "20:00" }, userSchedule), false);

  // 이번 주만 명시적으로 다른 시간을 넣은 행은 그 시간을 존중한다 (덮어쓰지 않는다)
  const customTimeRow = { ...staleRow, training_time: "21:30" };
  assert.equal(resolveRegularRunDayContent(customTimeRow, userSchedule).training_time, "21:30");
  assert.equal(decideRegularRunDay(userSchedule, "2026-12-28", customTimeRow).customized, true);

  // 내용은 직접 쓴 값 유지 · 비어 있는 시간·장소·지도 링크만 설정 기본값으로 채운다
  const customSummaryRow = { ...staleRow, training_summary: "인터벌 800m×6" };
  const mixed = resolveRegularRunDayContent(customSummaryRow, SCHEDULE);
  assert.equal(mixed.training_summary, "인터벌 800m×6");
  assert.equal(mixed.training_time, "19:00");
  assert.equal(mixed.location_label, "오산 죽미령 평화공원");
  assert.equal(mixed.target_distance, "10km");
  assert.equal(mixed.target_pace, "5'30\"/km");

  // 제목 한 줄만 저장돼 있고 설정 메모가 빠진 예전 행 — 메모를 덧붙인 기본 내용으로 보충
  const noRepeat = normalizeCrewRegularRunSetting({ ...SCHEDULE, repeatTraining: false });
  assert.equal(
    resolveRegularRunDayContent({ ...staleRow, training_summary: "정기런" }, noRepeat).training_summary,
    "정기런\n우천 시 실내 트랙",
  );
  // 내용이 아예 비어 있으면 기본 내용으로 채운다
  assert.equal(
    resolveRegularRunDayContent({ ...staleRow, training_summary: "" }, noRepeat).training_summary,
    "정기런\n우천 시 실내 트랙",
  );
  // 직접 쓴 내용이 있으면 메모를 끼워 넣지 않는다
  assert.equal(
    resolveRegularRunDayContent({ ...staleRow, training_summary: "나이트런" }, noRepeat).training_summary,
    "나이트런",
  );
});

test("이번 주만 휴런 — 그 날짜 하루만 건너뛰고 다른 주·다른 요일은 그대로다", () => {
  const skipped = withSkippedDate(SCHEDULE, "2026-12-29", true);
  assert.equal(decideRegularRunDay(skipped, "2026-12-29", null).kind, "skip");
  assert.equal(isRegularRunScheduledOn(skipped, "2026-12-29"), false);
  // 같은 주 목요일은 그대로, 다음 주 화요일도 그대로
  assert.equal(decideRegularRunDay(skipped, "2026-12-31", null).kind, "virtual");
  assert.equal(decideRegularRunDay(skipped, "2027-01-05", null).kind, "virtual");
  // 다음 정기런 날짜(휴런 건너뜀)
  assert.equal(nextRegularRunDateOnOrAfter(skipped, "2026-12-28"), "2026-12-31");
  assert.equal(nextRegularRunDateOnOrAfter(skipped, "2026-12-31"), "2026-12-31");
  assert.equal(nextRegularRunDateOnOrAfter(skipped, "2027-01-01"), "2027-01-05");

  // 휴런 취소
  const unskipped = withSkippedDate(skipped, "2026-12-29", false);
  assert.equal(decideRegularRunDay(unskipped, "2026-12-29", null).kind, "virtual");
  assert.equal(isRegularRunSkippedOn(unskipped, "2026-12-29"), false);
});

test("캘린더 가상 전개 — 한 달의 고정 요일, 실제 정기런 행·정기런 일정이 있는 날은 중복으로 띄우지 않는다", () => {
  const dec = projectRegularRunCalendarDates(SCHEDULE, "2026-12-01", "2026-12-31");
  assert.deepEqual(dec, [
    "2026-12-01", "2026-12-03",
    "2026-12-08", "2026-12-10",
    "2026-12-15", "2026-12-17",
    "2026-12-22", "2026-12-24",
    "2026-12-29", "2026-12-31",
  ]);
  // 실제 정기런 행이 있는 날(12-29) · '정기런' 크루 일정이 있는 날(12-31) 제외
  const deduped = projectRegularRunCalendarDates(SCHEDULE, "2026-12-01", "2026-12-31", {
    realRegularDates: ["2026-12-29"],
    regularEventDates: ["2026-12-31"],
  });
  assert.equal(deduped.includes("2026-12-29"), false);
  assert.equal(deduped.includes("2026-12-31"), false);
  assert.equal(deduped.length, 8);

  // 휴런 날짜는 캘린더에서도 빠진다
  const skipped = withSkippedDate(SCHEDULE, "2026-12-24", true);
  assert.equal(
    projectRegularRunCalendarDates(skipped, "2026-12-01", "2026-12-31").includes("2026-12-24"),
    false,
  );
  // 다음 달(2027-01)도 같은 요일 규칙
  const jan = projectRegularRunCalendarDates(SCHEDULE, "2027-01-01", "2027-01-31");
  assert.equal(jan[0], "2027-01-05");
  assert.equal(jan.length, 8); // 1/5·7 · 12·14 · 19·21 · 26·28 (화 4 + 목 4 = 8)
});

test("크루별 격리 — 설정 key 가 크루 id 로 갈리고, 다른 크루 설정은 섞이지 않는다", () => {
  const crewA = "aaaaaaaa-0000-4000-8000-000000000001";
  const crewB = "bbbbbbbb-0000-4000-8000-000000000002";
  assert.notEqual(crewRegularRunSettingKey(crewA), crewRegularRunSettingKey(crewB));
  assert.equal(crewRegularRunSettingKey(crewA), `${CREW_REGULAR_RUN_SETTING_PREFIX}${crewA}`);
  assert.equal(crewRegularRunSettingKey(crewA).includes(crewB), false);

  // 크루 A = 화 정기런, 크루 B = 수 정기런 (같은 key 공간에 저장돼도 key 로 갈린다)
  const store = new Map([
    [crewRegularRunSettingKey(crewA), crewRegularRunSettingValue(normalizeCrewRegularRunSetting({ ...SCHEDULE, weekdays: [1] }))],
    [crewRegularRunSettingKey(crewB), crewRegularRunSettingValue(normalizeCrewRegularRunSetting({ ...SCHEDULE, weekdays: [2], trainingSummary: "B 크루 훈련" }))],
  ]);
  const scheduleA = normalizeCrewRegularRunSetting(store.get(crewRegularRunSettingKey(crewA)));
  const scheduleB = normalizeCrewRegularRunSetting(store.get(crewRegularRunSettingKey(crewB)));

  // 화요일: A 만 가상 정기런 · B 는 없음
  assert.equal(decideRegularRunDay(scheduleA, "2026-12-29", null).kind, "virtual");
  assert.equal(decideRegularRunDay(scheduleB, "2026-12-29", null).kind, "none");
  // 수요일: B 만 가상 정기런 · A 는 없음
  assert.equal(decideRegularRunDay(scheduleA, "2026-12-30", null).kind, "none");
  const bWed = decideRegularRunDay(scheduleB, "2026-12-30", null);
  assert.equal(bWed.kind, "virtual");
  assert.equal(bWed.content.training_summary.includes("B 크루 훈련"), true);
  assert.equal(bWed.content.training_summary.includes("인터벌 800m×6"), false);
  // 캘린더 전개도 서로 다르다
  assert.deepEqual(projectRegularRunCalendarDates(scheduleA, "2026-12-28", "2027-01-03"), ["2026-12-29"]);
  assert.deepEqual(projectRegularRunCalendarDates(scheduleB, "2026-12-28", "2027-01-03"), ["2026-12-30"]);
});

test("꺼져 있거나 요일이 비어 있으면 아무것도 전개하지 않는다", () => {
  const off = normalizeCrewRegularRunSetting({ ...SCHEDULE, enabled: false });
  assert.equal(hasRecurringRegularRun(off), false);
  assert.equal(decideRegularRunDay(off, "2026-12-29", null).kind, "none");
  assert.deepEqual(regularRunDatesInWeek(off, THIS_WEEK), []);
  assert.equal(nextRegularRunDateOnOrAfter(off, "2026-12-31"), null);

  const noDays = normalizeCrewRegularRunSetting({ ...SCHEDULE, weekdays: [] });
  assert.equal(hasRecurringRegularRun(noDays), false);
  assert.equal(decideRegularRunDay(noDays, "2026-12-29", null).kind, "none");
});

test("자동 생성 날짜 목록 · 요약 문구 도우미", () => {
  let next = withAutoCreatedDates(SCHEDULE, "2027-01-05", true);
  next = withAutoCreatedDates(next, "2027-01-05", true);
  next = withAutoCreatedDates(next, "2027-01-07", true);
  assert.deepEqual(next.autoCreatedDates, ["2027-01-05", "2027-01-07"]);
  next = withAutoCreatedDates(next, "2027-01-05", false);
  assert.deepEqual(next.autoCreatedDates, ["2027-01-07"]);

  assert.equal(formatRegularRunWeekdaysLabel([1, 3]), "화·목");
  assert.equal(formatRegularRunWeekdaysLabel([0, 1, 2, 3, 4, 5, 6]), "매일");
  assert.equal(formatRegularRunWeekdaysLabel([]), "");
  assert.equal(describeRegularRunSchedule(SCHEDULE), "매주 화·목 · 19:00 · 오산 죽미령 평화공원");
  assert.equal(regularRunDisplayTitle(normalizeCrewRegularRunSetting({})), "정기런");
  assert.equal(regularRunDisplayTitle(normalizeCrewRegularRunSetting({ title: "나이트런" })), "나이트런");
  // D-Day — 오늘(목)이 정기런 날이면 오늘이 다음 정기런
  assert.equal(nextRegularRunDateOnOrAfter(SCHEDULE, "2026-12-31"), "2026-12-31");
});
