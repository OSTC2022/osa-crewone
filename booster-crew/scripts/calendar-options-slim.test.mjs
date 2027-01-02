/**
 * 크루원 캘린더 — 일정별 참여 옵션(참여 버튼 · 메뉴 투표) + 달력 슬림화 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/calendar-options-slim.test.mjs)
 *
 *  · lib/crew-event-options.ts — crews.card_customization.calendarEventOptions (새 DB 컬럼/테이블 없음)
 *  · 일정 만들기/수정 폼 — 모든 유형 공통 [참여 옵션] 섹션(참여 버튼 · 투표 만들기 · 제목 · 메뉴 추가/삭제)
 *  · 일정 카드 — 연결된 투표(제목·메뉴·득표·내 선택) · 참여 버튼 OFF 면 참여 스위치 숨김 · 기존 투표 API 재사용
 *  · 달력 슬림화 — 셀 44/56px · 헤더/여백/갭 축소 · 달력 접기/펼쳐보기 버튼 유지
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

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
  CREW_EVENT_OPTIONS_KEY,
  parseCrewEventOptionsMap,
  withCrewEventOptions,
  defaultEventRsvpEnabled,
  resolveEventRsvpEnabled,
  resolveEventPollId,
  setEventOption,
  detachPollFromOptions,
  parseEventPollInput,
} = await import("../lib/crew-event-options.ts");
const { KO, EN } = await import("../lib/i18n/messages.ts");

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const BOARD = read("components/crew-calendar-board.tsx");
const MESSAGES = read("lib/i18n/messages.ts");
const EVENTS_API = read("app/api/crew/events/route.ts");
const VOTES_API = read("app/api/crew/votes/route.ts");
const VOTE_ID_API = read("app/api/crew/votes/[id]/route.ts");
const VOTES_SERVER = read("lib/crew-votes-server.ts");
const LOADER = read("lib/crew-events-server.ts");
const TRAINING_DATA = read("lib/crew-training-data.ts");
const CARD_STYLE_API = read("app/api/crew/card-style/route.ts");

/* ── ① 일정별 참여 옵션 순수 로직 ── */

test("옵션 맵 파싱 — 깨진 값·모르는 형식은 버리고 유효한 일정 옵션만 남긴다", () => {
  assert.deepEqual(parseCrewEventOptionsMap(null), {});
  assert.deepEqual(parseCrewEventOptionsMap("not-json"), {});
  assert.deepEqual(parseCrewEventOptionsMap({ [CREW_EVENT_OPTIONS_KEY]: [] }), {});
  const parsed = parseCrewEventOptionsMap({
    [CREW_EVENT_OPTIONS_KEY]: {
      "ev-1": { rsvp: true },
      "ev-2": { rsvp: true, pollId: " vote-9 " },
      "ev-3": { rsvp: false, pollId: "" },
      "ev-4": { rsvp: "yes" },
      "ev-5": null,
      "  ": { rsvp: true },
    },
  });
  assert.deepEqual(parsed, {
    "ev-1": { rsvp: true },
    "ev-2": { rsvp: true, pollId: "vote-9" },
    "ev-3": { rsvp: false },
  });
  // JSON 문자열(DB JSONB 가 문자열로 온 경우)도 읽는다
  assert.deepEqual(parseCrewEventOptionsMap(JSON.stringify({ [CREW_EVENT_OPTIONS_KEY]: { a: { rsvp: false } } })), {
    a: { rsvp: false },
  });
});

test("옵션 저장 — card_customization 의 다른 키(ddaySetting·꾸미기)를 보존하고, 빈 맵이면 키를 지운다", () => {
  const raw = { topColor: "blue", ddaySetting: { enabled: true, sourceType: "auto" } };
  const next = withCrewEventOptions(raw, { "ev-1": { rsvp: true, pollId: "p-1" } });
  assert.equal(next.topColor, "blue");
  assert.deepEqual(next.ddaySetting, { enabled: true, sourceType: "auto" });
  assert.deepEqual(next[CREW_EVENT_OPTIONS_KEY], { "ev-1": { rsvp: true, pollId: "p-1" } });
  // 원본은 바꾸지 않는다
  assert.equal(CREW_EVENT_OPTIONS_KEY in raw, false);
  const cleared = withCrewEventOptions(next, {});
  assert.equal(CREW_EVENT_OPTIONS_KEY in cleared, false);
  assert.equal(cleared.topColor, "blue");
});

test("참여 버튼 기본값 — 기존 유형 규칙: 정기런·번개 ON, 정모·훈련·대회·기타 OFF", () => {
  assert.equal(defaultEventRsvpEnabled("번개", false), true);
  assert.equal(defaultEventRsvpEnabled("기타", true), true);
  assert.equal(defaultEventRsvpEnabled("정모", false), false);
  assert.equal(defaultEventRsvpEnabled("훈련", false), false);
  assert.equal(defaultEventRsvpEnabled("대회", false), false);
  assert.equal(defaultEventRsvpEnabled("기타", false), false);
});

test("참여 버튼 저장값이 있으면 유형 기본값보다 우선 — 번개를 OFF, 공지(기타)를 ON 으로 바꿀 수 있다", () => {
  const map = { "ev-1": { rsvp: false }, "ev-2": { rsvp: true }, "ev-3": { rsvp: true, pollId: "p-3" } };
  assert.equal(resolveEventRsvpEnabled(map, "ev-1", "번개", false), false);
  assert.equal(resolveEventRsvpEnabled(map, "ev-2", "기타", false), true);
  assert.equal(resolveEventRsvpEnabled(map, "ev-3", "정모", false), true);
  // 저장값이 없는 기존 일정은 유형 기본값
  assert.equal(resolveEventRsvpEnabled(map, "ev-new", "번개", false), true);
  assert.equal(resolveEventRsvpEnabled(map, "ev-new", "기타", false), false);
  // 연결 투표 id
  assert.equal(resolveEventPollId(map, "ev-3"), "p-3");
  assert.equal(resolveEventPollId(map, "ev-1"), null);
});

test("옵션 맵 갱신 — 일정 옵션 추가/교체/삭제 · 투표 삭제 시 연결만 끊고 참여 버튼 설정은 유지", () => {
  let map = setEventOption({}, "ev-1", { rsvp: true, pollId: "p-1" });
  map = setEventOption(map, "ev-2", { rsvp: false });
  assert.deepEqual(map, { "ev-1": { rsvp: true, pollId: "p-1" }, "ev-2": { rsvp: false } });
  map = setEventOption(map, "ev-1", { rsvp: false });
  assert.deepEqual(map["ev-1"], { rsvp: false });
  map = setEventOption(map, "ev-2", null);
  assert.equal("ev-2" in map, false);
  const detached = detachPollFromOptions({ "ev-1": { rsvp: true, pollId: "p-1" }, "ev-2": { rsvp: false, pollId: "p-2" } }, "p-1");
  assert.deepEqual(detached, { "ev-1": { rsvp: true }, "ev-2": { rsvp: false, pollId: "p-2" } });
});

test("투표 입력 검증 — 제목 비우면 일정 제목 · 메뉴 2개 이상 · 중복 금지 · 기존 parseCrewVoteInput 재사용", () => {
  const ok = parseEventPollInput({ title: "", options: ["아메리카노", "라떼"] }, "정모 메뉴");
  assert.deepEqual(ok, { ok: true, value: { title: "정모 메뉴", options: ["아메리카노", "라떼"] } });
  const titled = parseEventPollInput({ title: "  뭐 마실까? ", options: [" 아메리카노 ", "라떼", "주스"] }, "정모");
  assert.deepEqual(titled, { ok: true, value: { title: "뭐 마실까?", options: ["아메리카노", "라떼", "주스"] } });
  assert.equal(parseEventPollInput({ title: "t", options: ["하나"] }, "일정").ok, false);
  assert.equal(parseEventPollInput({ title: "t", options: ["같음", "같음"] }, "일정").ok, false);
  assert.equal(parseEventPollInput({ title: "t", options: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"] }, "일정").ok, false);
  assert.equal(parseEventPollInput(null, "일정").ok, false);
  assert.equal(parseEventPollInput({ title: "가".repeat(121), options: ["a", "b"] }, "일정").ok, false);
});

/* ── ② 일정 API — 기존 크루 투표 테이블/API 재사용, DB 변경 없음 ── */

test("일정 API — rsvpEnabled · poll 을 받아 기존 crew_votes 를 만들고/고치고/지운다", () => {
  assert.match(EVENTS_API, /parseEventPollInput\(rawPoll, title\)/);
  assert.match(EVENTS_API, /body\.rsvpEnabled === true/);
  assert.match(EVENTS_API, /defaultEventRsvpEnabled\(eventTypeRaw, isRegularRun\)/);
  assert.match(EVENTS_API, /createCrewVoteRecord\(/);
  assert.match(EVENTS_API, /updateCrewVoteRecord\(crew\.id, linkedPollId/);
  assert.match(EVENTS_API, /deleteCrewVoteRecord\(crew\.id, linkedPollId\)/);
  assert.match(EVENTS_API, /parseCrewEventOptionsMap\(crew\.card_customization\)/);
  assert.match(EVENTS_API, /setEventOption\(optionMap, saved\.id/);
  assert.match(EVENTS_API, /withCrewEventOptions\(crew\.card_customization, nextOptions\)/);
  // 일정 삭제 — 연결 투표도 함께 삭제하고 옵션 맵에서 뺀다
  assert.match(EVENTS_API, /deletedOption\?\.pollId/);
  assert.match(EVENTS_API, /deleteCrewVoteRecord\(crew\.id, deletedOption\.pollId\)/);
  assert.match(EVENTS_API, /setEventOption\(optionMap, id, null\)/);
  // 새 DB 컬럼에 기대지 않는다 (fallback 없는 select/insert 없음)
  assert.ok(!EVENTS_API.includes("enable_rsvp"), "enable_rsvp 컬럼 의존이 남아 있음");
  assert.ok(!EVENTS_API.includes("poll_id"), "poll_id 컬럼 의존이 남아 있음");
});

test("투표 API — 기존 POST 가 공용 createCrewVoteRecord 를 쓰고, 투표 삭제 시 일정 연결을 끊는다", () => {
  assert.match(VOTES_API, /createCrewVoteRecord\(/);
  assert.ok(!VOTES_API.includes('.from("crew_votes")\n    .insert('), "투표 생성 insert 가 중복 구현으로 남아 있음");
  assert.match(VOTES_SERVER, /export async function createCrewVoteRecord/);
  assert.match(VOTES_SERVER, /export async function updateCrewVoteRecord/);
  assert.match(VOTES_SERVER, /export async function deleteCrewVoteRecord/);
  assert.match(VOTES_SERVER, /onlyIds/);
  assert.match(VOTE_ID_API, /detachPollFromOptions\(eventOptions, id\)/);
  assert.match(VOTE_ID_API, /withCrewEventOptions\(crewCustomization, detachPollFromOptions/);
  // 카드 꾸미기 저장(card-style)도 calendarEventOptions 를 보존한다
  assert.match(CARD_STYLE_API, /parseCrewEventOptionsMap\(crew\.card_customization\)/);
  assert.match(CARD_STYLE_API, /withCrewEventOptions\(\{\}, eventOptions\)/);
});

test("캘린더 로더 — 일정마다 rsvpEnabled·poll 을 붙이고, 참여 버튼 켠 일반 일정도 참여 상태를 계산한다", () => {
  assert.match(LOADER, /parseCrewEventOptionsMap\(crew\.card_customization\)/);
  assert.match(LOADER, /resolveEventRsvpEnabled\(eventOptionMap, row\.id, row\.event_type, isRegularRun\)/);
  assert.match(LOADER, /resolveEventPollId\(eventOptionMap, row\.id\)/);
  assert.match(LOADER, /onlyIds: Array\.from\(eventPollIds\)/);
  assert.match(LOADER, /rsvpEnabled,\n\s+poll,/);
  assert.match(LOADER, /const anyDayIdByDate = new Map<string, string>\(\)/);
  assert.match(LOADER, /regularDayIdByDate\.get\(dateKey\) \?\? null\s*:\s*anyDayIdByDate\.get\(dateKey\) \?\? null/);
  assert.match(LOADER, /!publicView && rsvpEnabled/);
});

test("참여 저장 — 참여 버튼 켠 일반 일정(번개 등)은 일반 훈련표 행으로 참여를 받고, OFF 면 거부한다", () => {
  assert.match(TRAINING_DATA, /parseCrewEventOptionsMap\(/);
  assert.match(TRAINING_DATA, /resolveEventRsvpEnabled\(optionMap, ev\.id, ev\.event_type \?\? null, false\)/);
  assert.match(TRAINING_DATA, /이 일정은 참여 받기를 꺼 두었어요/);
  assert.match(TRAINING_DATA, /is_regular_run: isRegularRunEvent/);
  assert.match(TRAINING_DATA, /is_regular_run: isRegularRunEvent,\n  \}\);/);
});

/* ── ③ 일정 폼 — 참여 옵션 섹션 ── */

test("일정 폼 — 모든 유형 공통 [참여 옵션] 섹션: 참여 버튼 스위치 · 투표 만들기 스위치 · 제목 · 메뉴 추가/삭제", () => {
  assert.match(BOARD, /data-testid="calendar-event-options-section"/);
  assert.equal(KO.calBoard.optionsSectionTitle, "참여 옵션");
  assert.match(BOARD, /data-testid="calendar-event-rsvp-toggle"[\s\S]*?checked=\{form\.rsvpEnabled\}/);
  assert.match(BOARD, /data-testid="calendar-event-poll-toggle"[\s\S]*?checked=\{form\.pollEnabled\}/);
  assert.match(BOARD, /data-testid="calendar-event-poll-fields"/);
  assert.match(BOARD, /data-testid="calendar-event-poll-title"[\s\S]*?placeholder=\{cb\.pollTitlePlaceholder\}/);
  assert.match(BOARD, /form\.pollOptions\.map\(\(value, idx\) =>/);
  assert.match(BOARD, /data-testid=\{`calendar-event-poll-option-\$\{idx\}`\}/);
  assert.match(BOARD, /data-testid=\{`calendar-event-poll-option-remove-\$\{idx\}`\}[\s\S]*?onClick=\{\(\) => removePollOption\(idx\)\}/);
  assert.match(BOARD, /data-testid="calendar-event-poll-add"[\s\S]*?onClick=\{addPollOption\}/);
  assert.equal(KO.calBoard.pollOptionAdd, "+ 메뉴 추가");
  // 메뉴 최소 2개 · 최대 10개 (기존 크루 투표 규칙 재사용)
  assert.match(BOARD, /import \{\n\s+CREW_VOTE_OPTION_LABEL_MAX,\n\s+CREW_VOTE_OPTION_MAX,\n\s+CREW_VOTE_OPTION_MIN,\n\s+CREW_VOTE_TITLE_MAX,/);
  assert.match(BOARD, /enabled && form\.pollOptions\.length < CREW_VOTE_OPTION_MIN\s*\?\s*\["", ""\]/);
  assert.match(BOARD, /form\.pollOptions\.length >= CREW_VOTE_OPTION_MAX/);
  // 저장 payload — rsvpEnabled · poll(끄면 null → 연결 투표 삭제)
  assert.match(BOARD, /rsvpEnabled: form\.rsvpEnabled,/);
  assert.match(BOARD, /poll: pollPayload && form\.pollEnabled \? pollPayload : null,/);
  // 유형을 바꾸면 기존 유형 규칙 기본값 동기화 · 정기런 체크하면 참여 버튼 자동 ON
  assert.match(BOARD, /rsvpEnabled: defaultEventRsvpEnabled\(t\.id, form\.isRegularRun\)/);
  assert.match(BOARD, /rsvpEnabled: checked \? true : form\.rsvpEnabled/);
  // 끄고 저장하면 연결 투표가 지워진다는 안내
  assert.match(BOARD, /data-testid="calendar-event-poll-remove-note"[\s\S]*?cb\.pollRemoveNote/);
});

/* ── ④ 일정 카드 — 연결 투표 표시·투표 · 참여 스위치 ON/OFF ── */

test("일정 카드 — 연결된 투표 제목·메뉴·득표·내 선택 표시, 누르면 기존 투표 API 로 바로 투표", () => {
  assert.match(BOARD, /function renderEventPoll\(ev: CrewCalendarEventItem\)/);
  assert.match(BOARD, /\{!isPublicView \? renderEventPoll\(ev\) : null\}/);
  assert.match(BOARD, /data-testid=\{`calendar-event-poll-\$\{ev\.id\}`\}/);
  assert.match(BOARD, /🗳️ \{poll\.title\}/);
  assert.match(BOARD, /poll\.options\.map\(\(opt\) =>/);
  assert.match(BOARD, /data-testid=\{`calendar-event-poll-option-\$\{ev\.id\}-\$\{opt\.id\}`\}/);
  assert.match(BOARD, /data-selected=\{selected \? "true" : "false"\}/);
  assert.match(BOARD, /data-count=\{opt\.count\}/);
  assert.match(BOARD, /aria-pressed=\{selected\}/);
  assert.match(BOARD, /formatMessage\(cb\.pollOptionCount, \{ count: opt\.count, percent: opt\.percent \}\)/);
  // 기존 투표 API 재사용 — 새 투표 API 없음
  assert.match(BOARD, /fetch\(`\/api\/crew\/votes\/\$\{encodeURIComponent\(poll\.id\)\}\/vote`/);
  assert.match(BOARD, /body: JSON\.stringify\(\{ crewId, optionIds: \[optionId\] \}\)/);
  assert.match(BOARD, /events: prev\.events\.map\(\(ev\) => \(ev\.poll && ev\.poll\.id === updated\.id \? \{ \.\.\.ev, poll: updated \} : ev\)\)/);
  // 마감된 투표는 결과만 (버튼 비활성)
  assert.match(BOARD, /disabled=\{poll\.isClosed \|\| pollBusy !== null\}/);
});

test("일정 카드 — 참여 버튼 OFF(rsvpEnabled=false) 면 참여 스위치·명단 버튼을 숨긴다", () => {
  assert.match(BOARD, /\{!isPublicView && ev\.rsvpEnabled\n\s+\? renderParticipationActions\(\{/);
  assert.ok(
    !BOARD.includes("{!isPublicView && ev.isRegularRun\n                    ? renderParticipationActions("),
    "정기런 전용 조건이 남아 있음",
  );
  // 일반 일정(번개 등) 참여 토스트는 자동 출석 안내가 아닌 명단 안내
  assert.match(BOARD, /cb\.joinEventDoneToast/);
  assert.match(BOARD, /cb\.joinEventCancelToast/);
  // 일반 일정(번개 등)도 참여 스위치 토글 후 상태가 반영된다
  assert.match(BOARD, /const isTarget = Boolean\(input\.eventId && ev\.id === input\.eventId && ev\.dateKey === input\.dateKey\);/);
});

/* ── ⑤ 달력 슬림화 ── */

test("달력 슬림화 — 셀 44/56px · 요일 헤더/갭/여백 한 단계 축소 · 접기/펼쳐보기 버튼 유지", () => {
  assert.match(BOARD, /h-\[44px\][\s\S]*sm:h-\[56px\]/);
  assert.ok(!BOARD.includes("h-[54px]") && !BOARD.includes("sm:h-[68px]"), "옛 셀 높이가 남아 있음");
  assert.match(BOARD, /grid grid-cols-7 gap-0\.5 text-center text-\[10\.5px\] font-extrabold sm:gap-1/);
  assert.match(BOARD, /className=\{`py-0\.5 \$\{i === 0 \? "text-rose-400"/);
  assert.match(BOARD, /gap-0\.5 sm:gap-1 \$\{collapsed \? "pointer-events-none" : ""\}/);
  assert.match(BOARD, /"mt-0\.5 sm:mt-1" : ""/);
  assert.match(BOARD, /<section className="panel relative overflow-hidden p-3 sm:p-3\.5">/);
  // 선택 날짜 원형 강조·오늘 강조·일정 도트는 그대로
  assert.match(BOARD, /border-blue-500 bg-blue-50 ring-2 ring-blue-400\/70/);
  assert.match(BOARD, /cell\.isToday\s*\?\s*"bg-blue-600 text-white"/);
  assert.match(BOARD, /data-testid=\{`calendar-cell-dots-\$\{cell\.dateKey\}`\}/);
  // 달력 접기/펼쳐보기 단순 2상태 토글은 그대로
  assert.match(BOARD, /data-testid="calendar-view-toggle"/);
  assert.match(BOARD, /calendarView === "month" \? cb\.calendarCollapse : cb\.calendarExpand/);
});

/* ── ⑥ 새 문구 KO/EN 키·자리표시자 일치 ── */

test("calBoard 새 참여 옵션 문구 — KO/EN 키·자리표시자 일치 · EN 에 한글 없음", () => {
  const KEYS = [
    "optionsSectionTitle",
    "optionRsvpLabel",
    "optionRsvpNote",
    "optionPollLabel",
    "optionPollNote",
    "pollTitleLabel",
    "pollTitlePlaceholder",
    "pollTitleTooLong",
    "pollOptionsLabel",
    "pollOptionPlaceholder",
    "pollOptionRemoveAria",
    "pollOptionAdd",
    "pollMinOptions",
    "pollDupOptions",
    "pollOptionTooLong",
    "pollEditNote",
    "pollRemoveNote",
    "pollClosed",
    "pollTotalVoters",
    "pollOptionCount",
    "pollVoteHint",
    "pollVotedToast",
    "pollChangedToast",
    "pollVoteError",
    "pollEmptyVotes",
    "joinEventDoneToast",
    "joinEventCancelToast",
  ];
  const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of KEYS) {
    const ko = KO.calBoard[key];
    const en = EN.calBoard[key];
    assert.ok(typeof ko === "string" && ko.trim(), `KO.calBoard.${key} 없음`);
    assert.ok(typeof en === "string" && en.trim(), `EN.calBoard.${key} 없음`);
    assert.deepEqual(placeholders(ko), placeholders(en), `calBoard.${key} placeholder 불일치`);
    assert.ok(!/[\uAC00-\uD7A3]/.test(en), `EN.calBoard.${key} 에 한글`);
  }
  assert.ok(MESSAGES.includes('optionsSectionTitle: "참여 옵션"'));
  assert.ok(MESSAGES.includes('optionsSectionTitle: "Participation options"'));
});
