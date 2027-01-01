/**
 * lib/kakao-entry.ts 단위 테스트 — 카톡 1탭 진입용 공유 문구 · OG 메타 · 다음 정기런 고르기
 *   실행: npm run test:unit (또는 node --test scripts/kakao-entry.test.mjs)
 *
 *  · 크루명 · 정기런 일시 · 장소 · 거리/페이스 · 지금 N명 참석 중 · 1탭 링크가 한 문구에 담긴다
 *  · 0명/빈 값은 문구에서 빠지고, 잘못된 날짜는 날짜 줄 자체가 빠진다
 *  · OG 제목/설명은 카톡 미리보기용 한 줄 — 실제 데이터(일정 · 장소 · 인원)를 그대로 보여 준다
 *  · 다음 정기런은 오늘( todayKey ) 이후 · 날짜 → 시간 → 정기런 우선 순으로 고른다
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
  ENTRY_OG_DESCRIPTION_MAX,
  ENTRY_TEXT,
  buildEntryHeadline,
  buildEntryOgDescription,
  buildEntryOgTitle,
  buildKakaoEntryMessage,
  clampEntryDescription,
  entryDateLabel,
  entryRelativeDay,
  entryRunFromRsvpItem,
  entryText,
  formatEntryAttendees,
  formatEntryRosterPreview,
  formatEntryTarget,
  formatEntryWhen,
  pickNextEntryRun,
} = await import("../lib/kakao-entry.ts");

test("날짜 라벨 — 한국어 '1월 2일 (토)' · 영어 'Jan 2 (Sat)', 잘못된 날짜는 빈 문자열", () => {
  assert.equal(entryDateLabel("2027-01-02", "ko"), "1월 2일 (토)");
  assert.equal(entryDateLabel("2027-01-02", "en"), "Jan 2 (Sat)");
  assert.equal(entryDateLabel("2026-12-25", "ko"), "12월 25일 (금)");
  assert.equal(entryDateLabel("", "ko"), "");
  assert.equal(entryDateLabel("2027-1-2", "ko"), "");
  assert.equal(entryDateLabel(null, "en"), "");
});

test("오늘·내일·D-n 배지 — 오늘/내일만 이름, 2~6일은 D-n, 나머지는 null", () => {
  assert.equal(entryRelativeDay("2027-01-01", "2027-01-01", "ko"), "오늘");
  assert.equal(entryRelativeDay("2027-01-02", "2027-01-01", "ko"), "내일");
  assert.equal(entryRelativeDay("2027-01-04", "2027-01-01", "ko"), "D-3");
  assert.equal(entryRelativeDay("2027-01-07", "2027-01-01", "ko"), "D-6");
  assert.equal(entryRelativeDay("2027-01-08", "2027-01-01", "ko"), null);
  assert.equal(entryRelativeDay("2026-12-31", "2027-01-01", "ko"), null);
  assert.equal(entryRelativeDay("2027-01-02", "2027-01-01", "en"), "Tomorrow");
});

test("일시 · 목표(거리·페이스) · 참석 인원 표기", () => {
  assert.equal(formatEntryWhen({ dateKey: "2027-01-02", startTime: "07:00" }, "ko"), "1월 2일 (토) 07:00");
  assert.equal(formatEntryWhen({ dateKey: "2027-01-02", startTime: "" }, "ko"), "1월 2일 (토)");
  assert.equal(formatEntryWhen({ dateKey: "", startTime: "07:00" }, "ko"), "");
  assert.equal(formatEntryTarget({ distance: "10km", pace: "5'30\"/km" }), "10km · 5'30\"/km");
  assert.equal(formatEntryTarget({ distance: "10km", pace: "" }), "10km");
  assert.equal(formatEntryTarget({ distance: "", pace: "" }), "");
  assert.equal(formatEntryAttendees(12, "ko"), "🙋 지금 12명 참석 중");
  assert.equal(formatEntryAttendees(1, "en"), "🙋 1 going now");
  assert.equal(formatEntryAttendees(0, "ko"), null);
  assert.equal(formatEntryAttendees(null, "ko"), null);
  assert.equal(formatEntryAttendees(-3, "ko"), null);
  assert.equal(formatEntryRosterPreview(["김러너", "박러너", "이러너", "최러너"], "ko"), "김러너, 박러너, 이러너 외 1명");
  assert.equal(formatEntryRosterPreview(["김러너", "박러너"], "ko"), "김러너, 박러너");
  assert.equal(formatEntryRosterPreview(["김러너", "박러너", "이러너", "최러너"], "en"), "김러너, 박러너, 이러너 +1");
  assert.equal(formatEntryRosterPreview([], "ko"), "");
});

test("카톡 공유 문구 — 다음 정기런 일시 · 장소 · 거리/페이스 · 지금 N명 · 1탭 링크가 한 덩어리로", () => {
  const message = buildKakaoEntryMessage({
    crewName: "남문부지런크루",
    title: "정기런",
    isRegularRun: true,
    dateKey: "2027-01-02",
    startTime: "07:00",
    location: "진해루",
    distance: "10km",
    pace: "5'30\"/km",
    attendeeCount: 12,
    url: "https://crewone.co.kr/cal/token-1234567890abcdef?date=2027-01-02",
    locale: "ko",
  });
  assert.equal(
    message,
    [
      "🏃 남문부지런크루 정기런",
      "",
      "📅 1월 2일 (토) 07:00",
      "📍 진해루",
      "🎯 10km · 5'30\"/km",
      "🙋 지금 12명 참석 중",
      "",
      "👇 링크 누르고 이름만 남기면 참석 체크 완료!",
      "https://crewone.co.kr/cal/token-1234567890abcdef?date=2027-01-02",
    ].join("\n"),
  );
  // 링크는 마지막 줄 — 카톡에서 눌러 바로 열린다
  assert.equal(message.split("\n").at(-1), "https://crewone.co.kr/cal/token-1234567890abcdef?date=2027-01-02");
});

test("카톡 공유 문구 — 0명·빈 장소·빈 페이스는 생략하고, 이름 있는 정기런은 제목으로", () => {
  const message = buildKakaoEntryMessage({
    crewName: "남문부지런크루",
    title: "10km LSD",
    isRegularRun: true,
    dateKey: "2027-01-05",
    startTime: null,
    location: "진해루",
    attendeeCount: 0,
    url: "https://crewone.co.kr/cal/abcdef1234567890abcdef",
    locale: "ko",
  });
  assert.match(message, /^🏃 남문부지런크루 · 10km LSD$/m);
  assert.match(message, /^📅 1월 5일 \(화\)$/m);
  assert.doesNotMatch(message, /참석 중/);
  assert.doesNotMatch(message, /🎯/);
  assert.doesNotMatch(message, /📍 진해루\n.*📍/);
});

test("카톡 공유 문구 — 다음 일정(정모)과 일정 없는 초대 링크 폴백, 영어 문구", () => {
  const eventMsg = buildKakaoEntryMessage({
    crewName: "남문부지런크루",
    title: "주말 정모",
    isRegularRun: false,
    eventType: "정모",
    dateKey: "2027-01-03",
    startTime: "09:00",
    location: "오산천",
    attendeeCount: 3,
    url: "https://crewone.co.kr/cal/abcdef1234567890abcdef",
  });
  assert.match(eventMsg, /^🏃 남문부지런크루 · 주말 정모$/m);
  assert.match(eventMsg, /^📅 1월 3일 \(일\) 09:00$/m);
  assert.match(eventMsg, /^🙋 지금 3명 참석 중$/m);

  const fallback = buildKakaoEntryMessage({
    crewName: "남문부지런크루",
    regularRunInfo: "매주 토·일요일 진해루",
    url: "https://crewone.co.kr/cal/abcdef1234567890abcdef",
  });
  assert.equal(
    fallback,
    [
      "🏃 남문부지런크루 크루 일정",
      "",
      "🗓 매주 토·일요일 진해루",
      "",
      "👇 링크 누르고 이름만 남기면 참석 체크 완료!",
      "https://crewone.co.kr/cal/abcdef1234567890abcdef",
    ].join("\n"),
  );

  const en = buildKakaoEntryMessage({
    crewName: "Nam-mun Crew",
    title: "정기런",
    isRegularRun: true,
    dateKey: "2027-01-02",
    startTime: "07:00",
    location: "Jinhae-ru",
    attendeeCount: 5,
    url: "https://crewone.co.kr/cal/abcdef1234567890abcdef",
    locale: "en",
  });
  assert.match(en, /^🏃 Nam-mun Crew weekly run$/m);
  assert.match(en, /^📅 Jan 2 \(Sat\) 07:00$/m);
  assert.match(en, /^🙋 5 going now$/m);
  assert.match(en, /Tap the link and leave just your name to RSVP!/);
});

test("OG 제목/설명 — 실제 데이터(일시 · 장소 · 인원)가 카톡 미리보기에 그대로 보인다", () => {
  const input = {
    crewName: "남문부지런크루",
    title: "정기런",
    isRegularRun: true,
    dateKey: "2027-01-02",
    startTime: "07:00",
    location: "진해루",
    attendeeCount: 12,
    url: "https://crewone.co.kr/cal/abcdef1234567890abcdef",
  };
  assert.equal(buildEntryOgTitle(input), "남문부지런크루 정기런 · 1월 2일 (토) 07:00");
  assert.equal(
    buildEntryOgDescription(input),
    "다음 정기런 1월 2일 (토) 07:00 · 진해루 · 지금 12명 참석 중 — 로그인 없이 이름만 남기면 참석 체크!",
  );
  assert.ok(buildEntryOgDescription(input).length <= ENTRY_OG_DESCRIPTION_MAX);

  // 인원 0·장소 없음 → 있는 것만
  assert.equal(
    buildEntryOgDescription({ ...input, attendeeCount: 0, location: "", startTime: "" }),
    "다음 정기런 1월 2일 (토) — 로그인 없이 이름만 남기면 참석 체크!",
  );
  // 일정 자체가 없으면 일반 안내로 폴백
  assert.equal(
    buildEntryOgDescription({ crewName: "남문부지런크루", url: input.url }),
    "크루 일정과 정기런을 한눈에 — 로그인 없이 이름만 남기면 참석 체크!",
  );
  // 정모(비정기런)는 "다음 일정"
  assert.equal(
    buildEntryOgDescription({ ...input, title: "주말 정모", isRegularRun: false, startTime: "09:00", attendeeCount: 3 }),
    "다음 일정 1월 2일 (토) 09:00 · 진해루 · 지금 3명 참석 중 — 로그인 없이 이름만 남기면 참석 체크!",
  );
  // 영어
  assert.equal(
    buildEntryOgTitle({ ...input, locale: "en" }),
    "남문부지런크루 weekly run · Jan 2 (Sat) 07:00",
  );
  assert.equal(
    buildEntryOgDescription({ ...input, locale: "en" }),
    "Next weekly run Jan 2 (Sat) 07:00 · 진해루 · 12 going now — tap the link and leave your name to RSVP",
  );
  // 너무 길면 말줄임
  const long = clampEntryDescription("가".repeat(200));
  assert.equal(long.length, ENTRY_OG_DESCRIPTION_MAX);
  assert.ok(long.endsWith("…"));
});

test("공유 문구 첫 줄 헤드라인 규칙", () => {
  assert.equal(buildEntryHeadline({ crewName: "A", title: "정기런", isRegularRun: true }), "A 정기런");
  assert.equal(buildEntryHeadline({ crewName: "A", title: "", isRegularRun: true }), "A 정기런");
  assert.equal(buildEntryHeadline({ crewName: "A", title: "10km LSD", isRegularRun: true }), "A · 10km LSD");
  assert.equal(buildEntryHeadline({ crewName: "A", title: "주말 정모", isRegularRun: false }), "A · 주말 정모");
  assert.equal(buildEntryHeadline({ crewName: "A", title: "", isRegularRun: false }), "A 크루 일정");
});

test("다음 정기런 고르기 — 오늘 이후 · 날짜 → 시간 → 정기런 우선, 지난 항목은 제외", () => {
  const candidates = [
    { dateKey: "2026-12-31", startTime: "07:00", title: "지난 정기런", isRegularRun: true },
    { dateKey: "2027-01-02", startTime: "08:00", title: "늦은 정기런", isRegularRun: true },
    { dateKey: "2027-01-02", startTime: "07:00", title: "이른 정기런", isRegularRun: true },
    { dateKey: "2027-01-02", startTime: "07:00", title: "이른 정모", isRegularRun: false },
    { dateKey: "2027-01-03", startTime: "09:00", title: "다음 날", isRegularRun: false },
  ];
  const picked = pickNextEntryRun(candidates, "2027-01-01");
  assert.equal(picked?.title, "이른 정기런");
  // 오늘 항목도 포함된다
  assert.equal(pickNextEntryRun(candidates, "2027-01-02")?.title, "이른 정기런");
  // 남은 항목이 없으면 null
  assert.equal(pickNextEntryRun(candidates, "2027-02-01"), null);
  assert.equal(pickNextEntryRun([{ dateKey: "bad" }], "2027-01-01"), null);
  // 시간이 없는 항목은 뒤로
  const noTime = pickNextEntryRun(
    [
      { dateKey: "2027-01-02", startTime: null, title: "시간 미정" },
      { dateKey: "2027-01-02", startTime: "19:00", title: "저녁" },
    ],
    "2027-01-01",
  );
  assert.equal(noTime?.title, "저녁");
});

test("공개 캘린더 참여 체크 항목(PublicRsvpItem 모양) → EntryRunInfo 변환", () => {
  const run = entryRunFromRsvpItem({
    occurrenceDate: "2027-01-02",
    title: "10km LSD",
    eventType: null,
    startTime: "07:00",
    location: "진해루",
    distance: "10km",
    pace: "5'30\"/km",
    isRegularRun: true,
    count: 4,
  });
  assert.deepEqual(run, {
    dateKey: "2027-01-02",
    title: "10km LSD",
    eventType: null,
    startTime: "07:00",
    location: "진해루",
    distance: "10km",
    pace: "5'30\"/km",
    attendeeCount: 4,
    isRegularRun: true,
  });
  const event = entryRunFromRsvpItem({
    occurrenceDate: "2027-01-03",
    title: "주말 정모",
    eventType: "정모",
    startTime: null,
    location: null,
    isRegularRun: false,
  });
  assert.equal(event.eventType, "정모");
  assert.equal(event.attendeeCount, 0);
});

test("UI 문구 — ko/en 두 벌이 모두 있고, 자리표시자({count} · {name})가 짝을 이룬다", () => {
  const ko = entryText("ko");
  const en = entryText("en");
  assert.equal(ko, ENTRY_TEXT.ko);
  assert.equal(entryText("SG"), ENTRY_TEXT.ko);
  assert.equal(entryText(null), ENTRY_TEXT.ko);
  assert.equal(entryText("en"), ENTRY_TEXT.en);
  for (const key of Object.keys(ko)) {
    assert.ok(ko[key].length > 0, `ko ${key}`);
    assert.ok(en[key].length > 0, `en ${key}`);
    const koVars = [...ko[key].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const enVars = [...en[key].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(enVars, koVars, `vars ${key}`);
  }
  assert.match(ko.attendingAs, /\{name\}/);
});

test("i18n 사전 정렬 — kakaoEntry 는 lib/i18n/messages.ts 가 원본이고 KO 문구는 그대로, EN 키·자리표시자가 짝을 이룬다", async () => {
  const { KO, EN, getMessages } = await import("../lib/i18n/messages.ts");
  assert.equal(KO.kakaoEntry, ENTRY_TEXT.ko);
  assert.equal(EN.kakaoEntry, ENTRY_TEXT.en);
  assert.equal(getMessages("ko").kakaoEntry, entryText("ko"));
  assert.equal(getMessages("en").kakaoEntry, entryText("en"));
  assert.deepEqual(Object.keys(EN.kakaoEntry).sort(), Object.keys(KO.kakaoEntry).sort());
  for (const key of Object.keys(EN.kakaoEntry)) {
    assert.ok(EN.kakaoEntry[key].length > 0, `en ${key}`);
    assert.equal(/[\uAC00-\uD7A3]/.test(EN.kakaoEntry[key]), false, `en ${key} 에 한글 잔존`);
  }
  // KO 원문 무회귀 — 카톡 공유 토스트 문구는 메시지 사전으로 옮겨도 한 글자 그대로다
  assert.equal(KO.kakaoEntry.kakaoShareCopied, "카톡 공유 문구를 복사했어요! 카톡방에 그대로 붙여 넣으세요");
  assert.equal(KO.kakaoEntry.kakaoShareLabel, "💬 카톡 공유");
});
