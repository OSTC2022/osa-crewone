/**
 * 주간 훈련표 — ✅ 출석 N명 클릭 → 통합 참여/출석 명단(합집합) 모달 · 운영진 편집 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/training-attendance-unified-modal.test.mjs)
 *
 *  · lib/crew-events.ts — buildUnifiedCalendarParticipantList · countUnifiedParticipants (캘린더 PR #133 공용 헬퍼 재사용)
 *  · components/crew-training-board.tsx
 *    - 요일 상세의 ✅ 출석 N명 정적 텍스트 → 클릭 가능한 버튼(ChevronRight) → 그 날짜 통합 명단 모달
 *    - [🙋 N] 요일 행 버튼도 같은 통합 명단 모달을 연다
 *    - 모달: 참여 신청자 ∪ 출석 기록자 전원 · 상단 요약 칩(참여 N명 · 출석 M명) · 행마다 ✅ 출석/미출석
 *    - 운영진: 상단 이름·초성 검색 + [추가](staff-add-signup) · 행 출석 취소/복구(toggle-attendance)
 *              · ✕ → 인라인 「명단에서 제외할까요? [예] [아니요]」 확인 후 제외(toggle-attendance + staff-remove-signup)
 *    - 일반 크루원: 검색·추가·제외·출석 토글 없이 이름 목록만 조회
 *  · app/api/crew/training/route.ts · lib/crew-training-data.ts — staff-add/remove-signup 응답에 attendedMemberIds 포함
 *  · lib/i18n/messages.ts — trainingBoard 새 문구 KO/EN 키·placeholder 일치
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

const { buildUnifiedCalendarParticipantList, countUnifiedParticipants } = await import("../lib/crew-events.ts");
const { KO, EN } = await import("../lib/i18n/messages.ts");

const BOARD = fs.readFileSync(path.join(ROOT, "components/crew-training-board.tsx"), "utf8");
const DATA = fs.readFileSync(path.join(ROOT, "lib/crew-training-data.ts"), "utf8");
const ROUTE = fs.readFileSync(path.join(ROOT, "app/api/crew/training/route.ts"), "utf8");

const MEMBERS = [
  { id: "m1", name: "홍길동", crew_role: "member" },
  { id: "m2", name: "김철수", crew_role: "member" },
  { id: "m3", name: "최석진", crew_role: "manager" },
  { id: "m4", name: "박영희", crew_role: "owner" },
  { id: "m5", name: "이민수", crew_role: "member" },
  { id: "m6", name: "정하늘", crew_role: "member" },
  { id: "m7", name: "강보람", crew_role: "member" },
];

/* ── ① 합집합 명단 ── */

test("통합 명단 — 수 12.30 처럼 참여 신청 1명 + 출석만 6명 = 7명 전원이 리스트에 보인다", () => {
  const signedUp = ["m1"];
  const attended = ["m2", "m3", "m4", "m5", "m6", "m7"];
  const rows = buildUnifiedCalendarParticipantList({
    signedUpMemberIds: signedUp,
    attendedMemberIds: attended,
    members: MEMBERS,
    unknownName: "크루원",
  });
  assert.equal(rows.length, 7);
  assert.deepEqual(
    rows.map((r) => r.name),
    ["홍길동", "김철수", "최석진", "박영희", "이민수", "정하늘", "강보람"],
  );
  // 참여 신청한 크루원이 먼저, 이어서 출석으로만 명단에 있는 크루원
  assert.deepEqual(rows[0], { id: "m1", name: "홍길동", crewRole: "member", attended: false, signedUp: true });
  assert.equal(rows.slice(1).every((r) => r.attended === true && r.signedUp === false), true);
  // 상단 요약 칩 인원수 — 참여(합집합) 7명 · 출석 7명
  assert.equal(countUnifiedParticipants(signedUp, attended), 7);
});

test("통합 명단 — 참여 신청과 출석이 겹치면 중복 없이 한 번만 · 출석 상태는 합쳐서 표시", () => {
  const signedUp = ["m1", "m2", "m2", " "];
  const attended = ["m2", "m3", "m3", ""];
  const rows = buildUnifiedCalendarParticipantList({
    signedUpMemberIds: signedUp,
    attendedMemberIds: attended,
    members: MEMBERS,
    unknownName: "크루원",
  });
  assert.deepEqual(
    rows.map((r) => [r.id, r.attended, r.signedUp]),
    [
      ["m1", false, true],
      ["m2", true, true],
      ["m3", true, false],
    ],
  );
  assert.equal(countUnifiedParticipants(signedUp, attended), 3);
  assert.equal(countUnifiedParticipants([], []), 0);
  assert.equal(countUnifiedParticipants(null, ["m2"]), 1);
});

test("통합 명단 — 승인 크루원 목록에 없는 id 는 대체 이름 · 역할은 crewRole 로 유지", () => {
  const rows = buildUnifiedCalendarParticipantList({
    signedUpMemberIds: ["ghost"],
    attendedMemberIds: ["m4"],
    members: MEMBERS,
    unknownName: "크루원",
  });
  assert.equal(rows[0].name, "크루원");
  assert.equal(rows[0].crewRole, null);
  assert.equal(rows[1].crewRole, "owner");
});

/* ── ② ✅ 출석 N명 클릭 연결 ── */

test("요일 상세의 ✅ 출석 N명 — 정적 텍스트가 아니라 클릭 가능한 칩(ChevronRight) 버튼으로 그 날짜 통합 명단을 연다", () => {
  // 훈련표는 캘린더와 같은 공용 합집합 헬퍼를 재사용한다
  assert.match(
    BOARD,
    /import \{ buildUnifiedCalendarParticipantList, countUnifiedParticipants \} from "@\/lib\/crew-events";/,
  );
  assert.match(BOARD, /function openParticipantModal\(dayId: string \| null\) \{/);
  assert.match(BOARD, /setParticipantDayId\(dayId\)/);

  // ✅ 출석 배지 자리: day.id 가 있으면 <button>, 없으면 기존 정적 span 유지
  const badgeAt = BOARD.indexOf("data-testid={`view-day-attendance-${day.weekday}`}");
  assert.ok(badgeAt > 0, "view-day-attendance testid 없음");
  const buttonWindow = BOARD.slice(BOARD.lastIndexOf("<button", badgeAt), BOARD.indexOf("</button>", badgeAt) + 9);
  assert.match(buttonWindow, /aria-haspopup="dialog"/);
  assert.match(buttonWindow, /onClick=\{\(\) => openParticipantModal\(day\.id\)\}/);
  // 작은 화살표 ChevronRight — 누를 수 있음이 한눈에 보인다
  assert.match(buttonWindow, /<path d="M9 6l6 6-6 6" \/>/);
  assert.match(BOARD, /\{day\.id \? \(\s*<button\s+type="button"\s+data-testid=\{`view-day-attendance-\$\{day\.weekday\}`\}/);
  // 정적 텍스트 span 은 day.id 가 없는 가상 정기런 날에만 남는다
  assert.match(BOARD, /\{day\.id \? \([\s\S]*?\) : \(\s*<span\s+data-testid=\{`view-day-attendance-\$\{day\.weekday\}`\}/);
});

test("요일 행 [🙋 N] 버튼도 같은 통합 명단 모달(openParticipantModal)을 연다", () => {
  const countAt = BOARD.indexOf("data-testid={`view-day-count-${day.weekday}`}");
  assert.ok(countAt > 0);
  const window = BOARD.slice(countAt, countAt + 700);
  assert.match(window, /onClick=\{\(\) => openParticipantModal\(day\.id\)\}/);
  // 예전 직접 setParticipantDayId(day.id) 호출이 남아 있지 않다
  assert.ok(!BOARD.includes("onClick={() => setParticipantDayId(day.id)}"));
});

/* ── ③ 모달 — 합집합 명단 · 요약 칩 · 상태 배지 ── */

test("통합 명단 모달 — participantRoster(합집합)를 그대로 그리고 상단 요약 칩은 참여 N명 · 출석 M명", () => {
  assert.match(BOARD, /buildUnifiedCalendarParticipantList\(\{\s*signedUpMemberIds: participantDay\.signups\.map\(\(s\) => s\.member_id\),\s*attendedMemberIds: participantDay\.attended_member_ids,\s*members: bundle\.members,\s*unknownName: rb\.participantUnknown,/);
  assert.match(BOARD, /countUnifiedParticipants\(\s*participantDay\.signups\.map\(\(s\) => s\.member_id\),\s*participantDay\.attended_member_ids,\s*\)/);
  assert.match(BOARD, /const participantAttendedCount = participantDay\?\.attended_member_ids\.length \?\? 0;/);
  assert.match(BOARD, /data-testid="training-participants-modal"/);
  assert.match(BOARD, /data-testid="training-participants-summary"/);
  assert.match(BOARD, /formatMessage\(rb\.participantsChip, \{ count: participantCount \}\)/);
  assert.match(BOARD, /formatMessage\(rb\.attendCount, \{ n: participantAttendedCount \}\)/);
  // 예전 signups 만 그리던 목록이 남아 있지 않다
  assert.ok(!BOARD.includes("participantDay.signups.map((signup)"));
  // 합집합 행마다 이름·아바타·역할 배지 + ✅ 출석 / 미출석 상태
  assert.match(BOARD, /\{participantRoster\.map\(\(row\) => \{/);
  assert.match(BOARD, /data-testid=\{`participant-row-\$\{row\.id\}`\}/);
  assert.match(BOARD, /data-attended=\{row\.attended \? "true" : "false"\}/);
  assert.match(BOARD, /data-signed-up=\{row\.signedUp \? "true" : "false"\}/);
  assert.match(BOARD, /<MemberAvatar name=\{row\.name\} avatarUrl=\{null\}/);
  assert.match(BOARD, /\{row\.attended \? rb\.participantAttendedBadge : rb\.participantAbsentBadge\}/);
});

/* ── ④ 운영진 편집 — 검색 · 추가 · 출석 토글 · ✕ 예/아니요 확인 ── */

test("운영진 — 상단 이름·초성 실시간 검색(filterRowsByName) + [+ 추가] 는 staff-add-signup 재사용", () => {
  assert.match(BOARD, /import \{ filterRowsByName \} from "@\/lib\/compact-ui";/);
  assert.match(BOARD, /const staffAddCandidates = staffSearchMatches\.filter\(\(member\) => !staffAttendedIds\.has\(member\.id\)\);/);
  assert.match(BOARD, /data-testid="staff-add-member-search"/);
  assert.match(BOARD, /value=\{staffQuery\}/);
  assert.match(BOARD, /onChange=\{\(e\) => \{\s*setStaffQuery\(e\.target\.value\);/);
  assert.match(BOARD, /data-testid="staff-add-member-results"/);
  assert.match(BOARD, /data-testid=\{`staff-add-member-btn-\$\{member\.id\}`\}/);
  assert.match(BOARD, /onClick=\{\(\) => void staffAddSignup\(participantDay, member\.id\)\}/);
  assert.match(BOARD, /action: "staff-add-signup"/);
  // 검색 결과가 없음 vs 이미 모두 명단에 있음 안내 구분
  assert.match(BOARD, /\{staffSearchAllCount === 0 \? rb\.staffSearchEmpty : rb\.participantSearchAllAdded\}/);
  // 추가 후에는 서버가 돌려준 출석 명단까지 바로 반영
  assert.match(BOARD, /Array\.isArray\(result\.attendedMemberIds\) \? \{ attended_member_ids: result\.attendedMemberIds \} : \{\}/);
});

test("운영진 — 각 행 출석 취소/복구는 toggle-attendance 재사용", () => {
  assert.match(BOARD, /data-testid=\{`attendance-toggle-\$\{row\.id\}`\}/);
  assert.match(BOARD, /aria-pressed=\{row\.attended\}/);
  assert.match(BOARD, /onClick=\{\(\) => void toggleAttendance\(participantDay, row\.id\)\}/);
  assert.match(BOARD, /\{row\.attended \? rb\.attendanceUndo : rb\.attendanceRedo\}/);
  assert.match(BOARD, /action: "toggle-attendance"/);
  // 참여 신청 토글도 자동 출석이 붙거나 정리된 목록을 그대로 반영
  assert.match(BOARD, /if \(Array\.isArray\(result\.attendedMemberIds\)\) patch\.attended_member_ids = result\.attendedMemberIds;/);
});

test("운영진 — ✕ → 인라인 「명단에서 제외할까요? [예] [아니요]」 확인 후에만 제외(출석 취소 + 참여 신청 삭제)", () => {
  assert.match(BOARD, /data-testid=\{`participant-remove-\$\{row\.id\}`\}/);
  assert.match(BOARD, /setParticipantConfirmId\(row\.id\)/);
  assert.match(BOARD, /const confirming = canEdit && participantConfirmId === row\.id;/);
  assert.match(BOARD, /data-testid=\{`participant-remove-confirm-\$\{row\.id\}`\}/);
  assert.match(BOARD, /\{rb\.participantRemoveConfirm\}/);
  assert.match(BOARD, /data-testid=\{`participant-remove-yes-\$\{row\.id\}`\}/);
  assert.match(BOARD, /onClick=\{\(\) => void removeParticipant\(participantDay, row\)\}/);
  assert.match(BOARD, /data-testid=\{`participant-remove-no-\$\{row\.id\}`\}/);
  assert.match(BOARD, /onClick=\{\(\) => setParticipantConfirmId\(null\)\}/);
  assert.match(BOARD, /rb\.participantRemoveYes/);
  assert.match(BOARD, /\{rb\.participantRemoveNo\}/);
  // 제외 실행 — 출석 중이면 먼저 toggle-attendance, 참여 신청이 있으면 staff-remove-signup
  const removeAt = BOARD.indexOf("async function removeParticipant(");
  assert.ok(removeAt > 0);
  const removeFn = BOARD.slice(removeAt, removeAt + 2600);
  assert.match(removeFn, /if \(row\.attended\) \{/);
  assert.match(removeFn, /action: "toggle-attendance"/);
  assert.match(removeFn, /if \(ok && row\.signedUp\) \{/);
  assert.match(removeFn, /action: "staff-remove-signup"/);
  assert.match(removeFn, /setParticipantConfirmId\(null\)/);
  // 확인 전에는 삭제 API 를 부르지 않는다 — ✕ 는 확인 대기 상태만 세운다
  const removeBtnAt = BOARD.indexOf("data-testid={`participant-remove-${row.id}`}");
  const btnWindow = BOARD.slice(removeBtnAt, removeBtnAt + 500);
  assert.match(btnWindow, /setParticipantConfirmId\(row\.id\)/);
  assert.ok(!btnWindow.includes("removeParticipant(participantDay, row)"));
});

/* ── ⑤ 일반 크루원 — 조회 전용 ── */

test("일반 크루원 — 검색·추가·제외·출석 토글은 모두 canEdit(운영진) 뒤에만 있고 이름 목록만 조회한다", () => {
  // 검색/추가 패널은 canEdit 일 때만
  assert.match(BOARD, /\{canEdit \? \(\s*<div className="space-y-2" data-testid="staff-add-panel">/);
  // 출석 토글은 운영진 + 정기런일 때만
  assert.match(BOARD, /\{canEdit && participantDay\.is_regular_run \? \(\s*<button\s+type="button"\s+data-testid=\{`attendance-toggle-\$\{row\.id\}`\}/);
  // ✕ 제외 버튼도 운영진일 때만
  assert.match(BOARD, /\{canEdit \? \(\s*<button\s+type="button"\s+data-testid=\{`participant-remove-\$\{row\.id\}`\}/);
  // 확인 줄도 운영진만
  assert.match(BOARD, /const confirming = canEdit && participantConfirmId === row\.id;/);
  // 명단 목록 자체는 canEdit 와 무관하게 그려진다
  assert.match(BOARD, /\{participantRoster\.length === 0 \? \(/);
});

/* ── ⑥ API 응답 — 대리 추가/삭제 뒤 출석 명단까지 돌려준다 ── */

test("API — staff-add-signup · staff-remove-signup 응답에 attendedMemberIds 를 포함해 명단이 바로 최신이 된다", () => {
  // 서버 헬퍼
  const addAt = DATA.indexOf("export async function staffAddTrainingSignup(");
  const addFn = DATA.slice(addAt, addAt + 2400);
  assert.match(addFn, /attendedMemberIds: string\[\]/);
  assert.match(addFn, /const attendedMemberIds = await fetchDayAttendanceIds\(crewId, day\.id\);/);
  assert.match(addFn, /alreadySignedUp: true, signupCount: signups\.length, signups, attendedMemberIds/);
  assert.match(addFn, /alreadySignedUp: false, signupCount: signups\.length, signups, attendedMemberIds/);
  const removeAt = DATA.indexOf("export async function staffRemoveTrainingSignup(");
  const removeFn = DATA.slice(removeAt, removeAt + 1200);
  assert.match(removeFn, /attendedMemberIds: string\[\]/);
  assert.match(removeFn, /const attendedMemberIds = await fetchDayAttendanceIds\(crewId, dayId\);/);
  assert.match(removeFn, /return \{ ok: true, signupCount: signups\.length, signups, attendedMemberIds \};/);
  // 라우트 응답
  const routeAdd = ROUTE.slice(ROUTE.indexOf('case "staff-add-signup"'), ROUTE.indexOf('case "staff-remove-signup"'));
  assert.match(routeAdd, /attendedMemberIds: result\.attendedMemberIds/);
  const routeRemove = ROUTE.slice(ROUTE.indexOf('case "staff-remove-signup"'), ROUTE.indexOf('case "toggle-attendance"'));
  assert.match(routeRemove, /attendedMemberIds: result\.attendedMemberIds/);
});

/* ── ⑦ i18n — trainingBoard 새 문구 KO/EN 키·자리표시자 일치 ── */

test("i18n — trainingBoard 통합 명단 문구가 KO/EN 모두 있고 자리표시자가 일치한다", () => {
  const keys = [
    "participantUnknown",
    "participantsChip",
    "attendCountAria",
    "participantAttendedBadge",
    "participantAbsentBadge",
    "participantSearchAllAdded",
    "participantRemoveAria",
    "participantRemoveConfirm",
    "participantRemoveYes",
    "participantRemoveNo",
  ];
  const ko = KO.trainingBoard;
  const en = EN.trainingBoard;
  const placeholders = (v) => [...String(v).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of keys) {
    assert.equal(typeof ko[key], "string", `KO trainingBoard.${key} 누락`);
    assert.equal(typeof en[key], "string", `EN trainingBoard.${key} 누락`);
    assert.ok(ko[key].trim().length > 0 && en[key].trim().length > 0, `${key} 빈 값`);
    assert.deepEqual(placeholders(ko[key]), placeholders(en[key]), `${key} placeholder 불일치`);
    assert.ok(!/[\uAC00-\uD7A3]/.test(en[key]), `EN trainingBoard.${key} 에 한글이 남음`);
  }
  assert.equal(ko.participantsChip, "👥 참여 {count}명");
  assert.equal(ko.participantRemoveConfirm, "명단에서 제외할까요?");
  assert.equal(ko.participantRemoveYes, "예");
  assert.equal(ko.participantRemoveNo, "아니요");
  assert.equal(ko.participantAttendedBadge, "✅ 출석");
  assert.equal(ko.participantAbsentBadge, "미출석");
});
