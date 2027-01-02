/**
 * 주간 훈련표(정기런) 참여자 모달 — 크루원 이름 검색 · 참여 스위치 통일 · 출석 관리 제거 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/training-rsvp-modal.test.mjs)
 *
 *  · components/crew-training-board.tsx
 *    - 참여자 추가(대리 처리): <select>크루원 선택</select> 대신 이름 검색(부분 일치 + 한글 초성) + 결과 목록
 *    - 참여/취소 버튼: 캘린더와 같은 RsvpSwitchToggle (CompactRsvpToggle 제거)
 *    - 별도 [👥 출석 관리] 버튼 · 체크리스트 모달 제거 (출석 데이터/토글 자체는 유지)
 *  · lib/i18n/messages.ts — trainingBoard 검색 문구 KO/EN 키
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BOARD = fs.readFileSync(path.join(ROOT, "components/crew-training-board.tsx"), "utf8");
const MESSAGES = fs.readFileSync(path.join(ROOT, "lib/i18n/messages.ts"), "utf8");
const COMPACT_UI = fs.readFileSync(path.join(ROOT, "lib/compact-ui.ts"), "utf8");

test("대리 추가 — <select> 드롭다운을 이름 검색 입력칸(부분 일치 + 초성) + 결과 목록으로 교체했다", () => {
  assert.ok(!BOARD.includes("staffMemberId"), "옛 선택 state(staffMemberId)가 남아 있음");
  assert.ok(!BOARD.includes("staff-add-member-select"), "옛 select testid 가 남아 있음");
  assert.ok(!BOARD.includes("<option value=\"\">{rb.staffMemberNone}"), "옛 크루원 선택 option 이 남아 있음");
  assert.match(BOARD, /data-testid="staff-add-member-search"/);
  assert.match(BOARD, /const staffSearchMatches = staffQueryTrimmed\s*\n?\s*\? filterRowsByName\(addableMembers, staffQueryTrimmed, \(member\) => member\.name\)/);
  assert.match(BOARD, /data-testid="staff-add-member-results"/);
  assert.match(BOARD, /data-testid=\{`staff-add-member-btn-\$\{member\.id\}`\}/);
  // 결과에서 탭하면 기존 대리 추가 API(staff-add-signup)를 그대로 탄다
  assert.match(BOARD, /onClick=\{\(\) => void staffAddSignup\(participantDay, member\.id\)\}/);
  assert.match(BOARD, /action: "staff-add-signup"/);
  // 이미 참여 중인 크루원은 addableMembers 에서 빠져 결과에 나오지 않는다
  assert.match(BOARD, /bundle\.members\.filter\(\(m\) => !signed\.has\(m\.id\)\)/);
  // 검색어는 추가 성공·모달 닫기 때 초기화
  assert.match(BOARD, /setStaffQuery\(""\)/);
});

test("참여/취소 — 훈련표 요일 행·참여자 모달 하단 모두 캘린더와 같은 RsvpSwitchToggle", () => {
  assert.ok(!BOARD.includes("CompactRsvpToggle"), "옛 CompactRsvpToggle 이 남아 있음");
  assert.match(BOARD, /import \{ RsvpSwitchToggle \} from "@\/components\/rsvp-switch-toggle"/);
  assert.match(BOARD, /<RsvpSwitchToggle\s+testId=\{`signup-toggle-\$\{day\.weekday\}`\}/);
  assert.match(BOARD, /<RsvpSwitchToggle\s+testId="modal-signup-toggle"/);
  assert.match(BOARD, /testId="modal-signup-toggle"[\s\S]*?onToggle=\{\(\) => toggleSignup\(participantDay\)\}/);
  // 라벨은 캘린더 스위치와 동일 — 켜짐/꺼짐 모두 "참여" / "Join" (폭 고정, 켜짐은 파란 불·glow 로만)
  assert.match(MESSAGES, /trainingBoard: \{[\s\S]*?toggleJoined: "참여"/);
  assert.match(MESSAGES, /trainingBoard: \{[\s\S]*?toggleJoined: "Join"/);
  assert.ok(!MESSAGES.includes("✓ 참여중"), "옛 긴 켜짐 라벨(✓ 참여중)이 남아 있음");
  assert.ok(!MESSAGES.includes("✓ Joined"), "옛 긴 켜짐 라벨(✓ Joined)이 남아 있음");
});

test("출석 관리 — 별도 진입 버튼·체크리스트 모달·안내 문구를 제거하고, 출석 토글/데이터는 유지한다", () => {
  assert.ok(!BOARD.includes("attendance-manage"), "출석 관리 버튼 testid 가 남아 있음");
  assert.ok(!BOARD.includes("attendanceManage"), "출석 관리 라벨 참조가 남아 있음");
  assert.ok(!BOARD.includes("attendanceNote"), "출석 관리 안내 문구 참조가 남아 있음");
  assert.ok(!BOARD.includes("training-attendance-modal"), "출석 관리 체크리스트 모달이 남아 있음");
  assert.ok(!BOARD.includes("buildAttendanceChecklist"), "출석 관리 체크리스트 생성 참조가 남아 있음");
  assert.ok(!BOARD.includes("attendanceDayId") && !BOARD.includes("attendanceQuery"));
  // 참여자 명단의 출석 인정/취소 토글과 API 는 그대로 유지
  assert.match(BOARD, /data-testid=\{`attendance-toggle-\$\{signup\.member_id\}`\}/);
  assert.match(BOARD, /action: "toggle-attendance"/);
  // 공통 이름 검색 규칙(부분 일치 · 한글 초성)을 그대로 쓴다
  assert.match(COMPACT_UI, /export function filterRowsByName/);
});

test("i18n — trainingBoard 검색 문구 KO/EN 키가 모두 있다", () => {
  const keys = [
    "staffSearchPh",
    "staffSearchAria",
    "staffSearchClear",
    "staffSearchTitle",
    "staffSearchEmpty",
    "staffAddAria",
  ];
  const koStart = MESSAGES.indexOf("  trainingBoard: {\n    roleOwner: \"크루장\"");
  const koEnd = MESSAGES.indexOf("  settingsGear:", koStart);
  const enStart = MESSAGES.indexOf("  trainingBoard: {\n    roleOwner: \"Leader\"");
  const enEnd = MESSAGES.indexOf("  settingsGear:", enStart);
  const ko = MESSAGES.slice(koStart, koEnd);
  const en = MESSAGES.slice(enStart, enEnd);
  for (const key of keys) {
    assert.ok(ko.includes(`    ${key}:`), `KO trainingBoard.${key} 누락`);
    assert.ok(en.includes(`    ${key}:`), `EN trainingBoard.${key} 누락`);
  }
});
