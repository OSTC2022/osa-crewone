/**
 * lib/training-input.ts 단위 테스트 — 주간 훈련표·정기런 입력 편의(스마트 시간 · 지도 링크 · 프리셋)
 *   실행: node --test scripts/training-input.test.mjs   (booster-crew 폴더에서)
 *
 *  · 스마트 시간: "1730"→"17:30" · "930"→"09:30" · "0700"→"07:00" · "19"→"19:00" · 여러 개 정렬·중복 제거
 *  · 범위(00:00~23:59) 밖은 range, 숫자로 못 읽으면 format, 빈 값은 null
 *  · 지도 링크: https 검증(스킴 없는 도메인 https:// 보완 · http→https) · 네이버/카카오/구글 판별 · 금지 스킴 거부
 *  · 예전 방식의 장소 검색어는 그대로 허용(하위 호환) · resolveTrainingMapHref 연동
 *  · 프리셋: 입력 검증·길이 제한 · 주간 훈련(day)/정기런(regular) 저장 형식(마커) 왕복 · 주간 세트와 구분
 *  · 저장 전 초안 검사: 시간 자동 변환 + 어느 요일 어느 칸이 문제인지 · 정기런 설정 mapUrl 연동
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

const ti = await import("../lib/training-input.ts");
const shared = await import("../lib/training-shared.ts");
const rr = await import("../lib/crew-regular-run.ts");

test("스마트 시간 — 숫자만 쳐도 HH:MM 으로 변환된다", () => {
  assert.deepEqual(ti.normalizeSmartTimeToken("1730"), { ok: true, value: "17:30" });
  assert.deepEqual(ti.normalizeSmartTimeToken("930"), { ok: true, value: "09:30" });
  assert.deepEqual(ti.normalizeSmartTimeToken("0700"), { ok: true, value: "07:00" });
  assert.deepEqual(ti.normalizeSmartTimeToken("0000"), { ok: true, value: "00:00" });
  assert.deepEqual(ti.normalizeSmartTimeToken("19"), { ok: true, value: "19:00" });
  assert.deepEqual(ti.normalizeSmartTimeToken("9"), { ok: true, value: "09:00" });
  assert.deepEqual(ti.normalizeSmartTimeToken("0"), { ok: true, value: "00:00" });
  assert.deepEqual(ti.normalizeSmartTimeToken("17:30"), { ok: true, value: "17:30" });
  assert.deepEqual(ti.normalizeSmartTimeToken("9:05"), { ok: true, value: "09:05" });
  assert.deepEqual(ti.normalizeSmartTimeToken("17.30"), { ok: true, value: "17:30" });
  assert.deepEqual(ti.normalizeSmartTimeToken("17시 30분"), { ok: true, value: "17:30" });
  assert.deepEqual(ti.normalizeSmartTimeToken(" 1730 "), { ok: true, value: "17:30" });
});

test("스마트 시간 — 범위 밖은 range, 형식 오류는 format, 빈 값은 null", () => {
  assert.equal(ti.normalizeSmartTimeToken("2400").ok, false);
  assert.equal(ti.normalizeSmartTimeToken("2400").code, "range");
  assert.equal(ti.normalizeSmartTimeToken("25:00").code, "range");
  assert.equal(ti.normalizeSmartTimeToken("1760").code, "range");
  assert.equal(ti.normalizeSmartTimeToken("99").code, "range");
  assert.equal(ti.normalizeSmartTimeToken("24").code, "range");
  assert.equal(ti.normalizeSmartTimeToken("abc").code, "format");
  assert.equal(ti.normalizeSmartTimeToken("12345").code, "format");
  assert.equal(ti.normalizeSmartTimeToken("12:345").code, "format");
  assert.equal(ti.normalizeSmartTrainingTime(""), null);
  assert.equal(ti.normalizeSmartTrainingTime(null), null);
});

test("스마트 시간 목록 — 여러 개는 정렬·중복 제거, 하나라도 틀리면 실패", () => {
  assert.deepEqual(ti.parseSmartTrainingTimes("1730, 2100"), { ok: true, times: ["17:30", "21:00"], value: "17:30,21:00" });
  assert.deepEqual(ti.parseSmartTrainingTimes("2100 / 0700 / 2100"), { ok: true, times: ["07:00", "21:00"], value: "07:00,21:00" });
  assert.deepEqual(ti.parseSmartTrainingTimes("   "), { ok: true, times: [], value: null });
  const bad = ti.parseSmartTrainingTimes("1730, 2500");
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "range");
  assert.equal(bad.raw, "2500");
  const badFormat = ti.parseSmartTrainingTimes("1730, 저녁");
  assert.equal(badFormat.ok, false);
  assert.equal(badFormat.code, "format");
});

test("기존 normalizeTrainingTime·serializeTrainingTimes 도 숫자만 입력을 받아준다", () => {
  assert.equal(shared.normalizeTrainingTime("1730"), "17:30");
  assert.equal(shared.normalizeTrainingTime("930"), "09:30");
  assert.equal(shared.normalizeTrainingTime("19"), "19:00");
  assert.equal(shared.normalizeTrainingTime("19:00:00"), "19:00");
  assert.equal(shared.normalizeTrainingTime("25:00"), null);
  assert.deepEqual(shared.parseTrainingTimeList("1730,2100"), ["17:30", "21:00"]);
  assert.equal(shared.serializeTrainingTimes("930"), "09:30");
  assert.equal(shared.formatTrainingTimesLabel("1730,2100"), "17:30 · 21:00");
});

test("지도 링크 — 네이버·카카오·구글 지도 https 주소 허용과 제공자 판별", () => {
  const naver = ti.normalizeMapLinkInput("https://map.naver.com/p/entry/place/12345");
  assert.equal(naver.ok, true);
  assert.equal(naver.kind, "url");
  assert.equal(naver.provider, "naver");

  const kakao = ti.normalizeMapLinkInput("https://place.map.kakao.com/123456");
  assert.equal(kakao.ok, true);
  assert.equal(kakao.provider, "kakao");

  const kakaoShort = ti.normalizeMapLinkInput("https://kko.to/abcd");
  assert.equal(kakaoShort.ok, true);
  assert.equal(kakaoShort.provider, "kakao");

  const google = ti.normalizeMapLinkInput("https://maps.app.goo.gl/abcd1234");
  assert.equal(google.ok, true);
  assert.equal(google.provider, "google");

  const googleMaps = ti.normalizeMapLinkInput("https://www.google.com/maps/place/Seoul");
  assert.equal(googleMaps.ok, true);
  assert.equal(googleMaps.provider, "google");

  const other = ti.normalizeMapLinkInput("https://example.com/course-map");
  assert.equal(other.ok, true);
  assert.equal(other.kind, "url");
  assert.equal(other.provider, "other");
});

test("지도 링크 — 스킴 없는 도메인은 https:// 보완, http 는 https 로, 깨진 주소·금지 스킴 거부", () => {
  const bare = ti.normalizeMapLinkInput("map.naver.com/v5/search/올림픽공원");
  assert.equal(bare.ok, true);
  assert.equal(bare.kind, "url");
  assert.match(bare.value, /^https:\/\/map\.naver\.com\//);

  const http = ti.normalizeMapLinkInput("http://map.naver.com/abc");
  assert.equal(http.ok, true);
  assert.match(http.value, /^https:\/\/map\.naver\.com\/abc$/);

  assert.deepEqual(ti.normalizeMapLinkInput("javascript:alert(1)"), { ok: false, code: "protocol" });
  assert.deepEqual(ti.normalizeMapLinkInput("ftp://map.naver.com/x"), { ok: false, code: "protocol" });
  assert.deepEqual(ti.normalizeMapLinkInput("data:text/html,hi"), { ok: false, code: "protocol" });
  assert.equal(ti.normalizeMapLinkInput("https://").code, "format");
  assert.equal(ti.normalizeMapLinkInput("https://map").code, "format");
  assert.equal(ti.normalizeMapLinkInput("https://map.naver.com/a b").code, "format");
  assert.equal(ti.normalizeMapLinkInput("//map.naver.com/abc").code, "format");
  assert.equal(ti.normalizeMapLinkInput("https://user:pass@map.naver.com/abc").code, "format");
});

test("지도 링크 — 빈 값과 예전 장소 검색어는 허용(하위 호환)", () => {
  const empty = ti.normalizeMapLinkInput("");
  assert.equal(empty.ok, true);
  assert.equal(empty.kind, "empty");
  assert.equal(empty.value, "");

  const search = ti.normalizeMapLinkInput("여의도 한강공원");
  assert.equal(search.ok, true);
  assert.equal(search.kind, "search");
  assert.equal(search.value, "여의도 한강공원");

  assert.equal(ti.isValidMapLink("https://map.naver.com/x"), true);
  assert.equal(ti.isValidMapLink("여의도 한강공원"), true);
  assert.equal(ti.isValidMapLink("javascript:alert(1)"), false);
});

test("resolveTrainingMapHref — https 지도 링크는 그대로, 검색어는 네이버 지도 검색으로", () => {
  assert.equal(
    shared.resolveTrainingMapHref({ map_url: "https://map.naver.com/p/entry/place/1", location_label: "한강" }),
    "https://map.naver.com/p/entry/place/1",
  );
  assert.match(
    shared.resolveTrainingMapHref({ map_url: "올림픽공원", location_label: "" }),
    /^https:\/\/map\.naver\.com\/v5\/search\//,
  );
});

test("프리셋 입력 검증 — 이름 필수 · 시간 스마트 변환 · 지도 링크 검증 · 길이 제한", () => {
  const ok = ti.normalizeTrainingPresetInput({
    name: "  화요일 인터벌  ",
    kind: "day",
    title: "인터벌 800m×6",
    training_summary: "워밍업 2km\n본훈련",
    training_time: "1930",
    target_distance: "10km",
    target_pace: "5'30\"/km",
    location_label: "올림픽공원",
    map_url: "map.naver.com/v5/search/올림픽공원",
    repeat_training: false,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.preset.name, "화요일 인터벌");
  assert.equal(ok.preset.training_time, "19:30");
  assert.match(ok.preset.map_url, /^https:\/\/map\.naver\.com\//);

  assert.deepEqual(ti.normalizeTrainingPresetInput({ name: "   " }), { ok: false, code: "name" });
  assert.deepEqual(
    ti.normalizeTrainingPresetInput({ name: "a", training_time: "2500" }),
    { ok: false, code: "time_range" },
  );
  assert.deepEqual(
    ti.normalizeTrainingPresetInput({ name: "a", training_time: "저녁" }),
    { ok: false, code: "time_format" },
  );
  assert.deepEqual(
    ti.normalizeTrainingPresetInput({ name: "a", map_url: "javascript:alert(1)" }),
    { ok: false, code: "map_protocol" },
  );
  assert.deepEqual(
    ti.normalizeTrainingPresetInput({ name: "a", map_url: "https://" }),
    { ok: false, code: "map_format" },
  );

  const long = ti.normalizeTrainingPresetInput({ name: "가".repeat(100), title: "나".repeat(200), kind: "weird" });
  assert.equal(long.preset.name.length, ti.TRAINING_PRESET_LIMITS.name);
  assert.equal(long.preset.title.length, ti.TRAINING_PRESET_LIMITS.title);
  assert.equal(long.preset.kind, "day");
});

test("프리셋 저장 형식 — 마커 객체 왕복(day/regular), 주간 세트·주차 스냅샷과 구분", () => {
  const preset = {
    name: "주말 정기런",
    kind: "regular",
    title: "주말 정기런",
    training_summary: "10km 빌드업",
    training_time: "07:00",
    target_distance: "10km",
    target_pace: "6'00\"/km",
    location_label: "죽미령 평화공원",
    map_url: "https://map.kakao.com/link/map/123",
    memo: "우천 시 실내",
    repeat_training: true,
  };
  const encoded = ti.encodePresetSnapshotDays(preset);
  assert.equal(ti.isPresetSnapshotDays(encoded), true);
  const decoded = ti.decodePresetSnapshotDays(encoded);
  assert.equal(decoded.kind, "regular");
  assert.equal(decoded.name, preset.name);
  assert.equal(decoded.training_time, "07:00");
  assert.equal(decoded.repeat_training, true);
  assert.equal(decoded.memo, "우천 시 실내");

  // 주간 훈련 세트(요일 배열) · 주차 스냅샷 · 빈 값은 프리셋이 아니다
  assert.equal(ti.isPresetSnapshotDays([{ weekday: 0, training_summary: "10km" }]), false);
  assert.equal(ti.isPresetSnapshotDays([]), false);
  assert.equal(ti.isPresetSnapshotDays(null), false);
  assert.equal(ti.isPresetSnapshotDays("text"), false);
  assert.equal(ti.decodePresetSnapshotDays([{ weekday: 0 }]), null);
});

test("프리셋 필드 — 주간 훈련 하루 초안 ↔ 프리셋 변환과 적용", () => {
  const day = {
    weekday: 1,
    schedule_date: "2027-01-05",
    training_summary: "인터벌 800m×6\n워밍업 2km + 쿨다운 1km",
    training_time: "1930",
    target_distance: "10km",
    target_pace: "4'50\"/km",
    location_label: "올림픽공원",
    map_url: "https://map.naver.com/p/entry/place/1",
    is_hidden: false,
    is_regular_run: false,
  };
  const fields = ti.presetFieldsFromDay(day);
  assert.equal(fields.title, "인터벌 800m×6");
  assert.equal(fields.training_summary, day.training_summary);
  assert.equal(fields.training_time, "19:30");

  const patch = ti.presetDayPatch({ ...fields, training_summary: "" });
  // 상세 내용이 비면 제목으로 채운다
  assert.equal(patch.training_summary, "인터벌 800m×6");
  assert.equal(patch.training_time, "19:30");
  assert.equal(patch.location_label, "올림픽공원");
  assert.equal(patch.map_url, "https://map.naver.com/p/entry/place/1");
});

test("정기런 설정 → 프리셋 필드, mapUrl 저장·복원·가상 전개 반영", () => {
  const schedule = rr.normalizeCrewRegularRunSetting({
    enabled: true,
    weekdays: [1, 3],
    time: "1900",
    location: "죽미령 평화공원",
    mapUrl: "https://map.naver.com/p/entry/place/9",
    title: "화·목 정기런",
    memo: "우천 시 실내",
    repeatTraining: true,
    trainingSummary: "10km 빌드업",
    targetDistance: "10km",
    targetPace: "5'30\"/km",
  });
  assert.equal(schedule.time, "19:00");
  assert.equal(schedule.mapUrl, "https://map.naver.com/p/entry/place/9");

  // 저장 값 왕복
  const restored = rr.normalizeCrewRegularRunSetting(JSON.stringify(rr.crewRegularRunSettingValue(schedule)));
  assert.equal(restored.mapUrl, schedule.mapUrl);
  assert.deepEqual(restored, schedule);

  // mapUrl 없는 예전 저장 값은 빈 문자열
  const legacy = rr.normalizeCrewRegularRunSetting({ enabled: true, weekdays: [1], time: "19:00", location: "트랙" });
  assert.equal(legacy.mapUrl, "");

  // 가상 정기런 기본 내용에 지도 링크가 실린다
  const content = rr.regularRunDefaultContent(schedule);
  assert.equal(content.map_url, "https://map.naver.com/p/entry/place/9");
  const decided = rr.decideRegularRunDay(schedule, "2027-01-05", null);
  assert.equal(decided.kind, "virtual");
  assert.equal(decided.content.map_url, "https://map.naver.com/p/entry/place/9");

  // 설정 → 프리셋 필드
  const fields = ti.presetFieldsFromRegularSchedule(schedule);
  assert.equal(fields.training_time, "19:00");
  assert.equal(fields.map_url, "https://map.naver.com/p/entry/place/9");
  assert.equal(fields.repeat_training, true);
  assert.equal(fields.memo, "우천 시 실내");
});

test("저장 전 초안 검사 — 시간 자동 변환 + 문제 요일·칸 안내", () => {
  const days = [
    { weekday: 0, training_summary: "월요일 훈련", training_time: "1730", map_url: "https://map.naver.com/x" },
    { weekday: 1, training_summary: "화요일", training_time: null, map_url: "map.kakao.com/link/map/1" },
  ];
  const checked = ti.sanitizeTrainingDayInputs(days);
  assert.equal(checked.ok, true);
  assert.equal(checked.days[0].training_time, "17:30");
  assert.equal(checked.days[1].map_url, "https://map.kakao.com/link/map/1");

  const badTime = ti.sanitizeTrainingDayInputs([
    { weekday: 0, training_time: null, map_url: "" },
    { weekday: 2, training_time: "2500", map_url: "" },
  ]);
  assert.equal(badTime.ok, false);
  assert.deepEqual(badTime.error, { weekday: 2, field: "time", code: "range", raw: "2500" });

  const badMap = ti.sanitizeTrainingDayInputs([{ weekday: 4, training_time: "930", map_url: "javascript:alert(1)" }]);
  assert.equal(badMap.ok, false);
  assert.equal(badMap.error.weekday, 4);
  assert.equal(badMap.error.field, "map_url");
  assert.equal(badMap.error.code, "protocol");
});
