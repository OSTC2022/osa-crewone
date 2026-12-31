/**
 * 정기런 참여 ↔ 출석 인정 · 출석률/랭킹 동시 반영 · 카톡용 5곳 직링크 — 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/attendance-sync-share-links.test.mjs)
 *
 *  대상 순수 모듈 (외부 의존성 0 — Node 내장 test runner + 타입 스트리핑)
 *   · lib/crew-attendance-sync.ts — 참여→자동 출석 · 본인 취소→자동 출석 제거 · 운영진 수동 추가/제외 · 접근 권한(401/403) · 체크리스트
 *   · lib/attendance.ts           — 기간 출석 통계(출석률) 계산
 *   · lib/crew-ranking.ts         — 출석 랭킹 집계 (같은 crew_attendance_records 레코드를 읽는다)
 *   · lib/share-links.ts          — 훈련표 · 캘린더 · 대회 · 투표 · 게시판 5곳 직링크 URL 생성
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  ATTENDANCE_SOURCE_MANUAL,
  ATTENDANCE_SOURCE_RSVP,
  ATTENDANCE_STATUS_ABSENT,
  ATTENDANCE_STATUS_ATTENDED,
  TRAINING_MANAGER_ACTIONS,
  assessTrainingActionAccess,
  buildAttendanceChecklist,
  buildParticipationState,
  canRemoveAttendanceOnSignupCancel,
  planAutoAttendanceOnSignup,
  planManagerAttendanceToggle,
  sortMembersByRole,
} from "../lib/crew-attendance-sync.ts";
import { attendanceDateLabel, buildAttendancePeriodStats, resolveAttendancePeriod, shiftDateKey } from "../lib/attendance.ts";
import { aggregateCrewAttendance, rankAttendanceMembers } from "../lib/crew-ranking.ts";
import { DEFAULT_ROOM_TAB_ORDER, isRoomTabKey, normalizeRoomTabOrder } from "../lib/room-tabs.ts";
import {
  SHARE_COPY_TOAST,
  SHARE_PRIMARY_ORIGIN,
  buildBoardShareUrl,
  buildCalendarShareUrl,
  buildMarathonShareUrl,
  buildTrainingShareUrl,
  buildVoteShareUrl,
  resolveShareOrigin,
  shareWeekStartOfDateKey,
} from "../lib/share-links.ts";

/* ─────────────────────────── 공통 픽스처 ─────────────────────────── */

const CREW_A = "crew-a";
const CREW_B = "crew-b";
const DAY_A = "day-a-1229";
const DAY_B = "day-b-1229";
const MEMBER_1 = "member-1";
const MEMBER_2 = "member-2";
const OWNER = { id: "owner-1", crew_id: CREW_A, crew_role: "owner" };
const MANAGER = { id: "manager-1", crew_id: CREW_A, crew_role: "manager" };
const PLAIN = { id: MEMBER_1, crew_id: CREW_A, crew_role: "member" };

const dayA = { id: DAY_A, crew_id: CREW_A, schedule_date: "2026-12-29", is_regular_run: true, is_hidden: false };
const dayB = { id: DAY_B, crew_id: CREW_B, schedule_date: "2026-12-29", is_regular_run: true, is_hidden: false };
const NOW = "2026-12-29T10:00:00.000Z";

/** 메모리 위 출석 기록 저장소 — 서버가 crew_attendance_records 에 하는 일을 그대로 흉내 낸다 */
function makeStore(seed = []) {
  let seq = 0;
  const records = [...seed];
  return {
    records,
    insert(record) {
      seq += 1;
      const row = { id: `rec-${seq}`, ...record };
      records.push(row);
      return row;
    },
    update(id, patch) {
      const row = records.find((r) => r.id === id);
      if (!row) throw new Error(`record not found: ${id}`);
      Object.assign(row, patch);
      return row;
    },
    removeWhere(predicate) {
      for (let i = records.length - 1; i >= 0; i -= 1) {
        if (predicate(records[i])) records.splice(i, 1);
      }
    },
  };
}

/** 참여 신청 1회 — planAutoAttendanceOnSignup 결과를 저장소에 반영 */
function signupForRegularRun(store, { crewId = CREW_A, day = dayA, memberId = MEMBER_1 } = {}) {
  const existing =
    store.records.find((r) => r.schedule_id === day.id && r.member_id === memberId) ?? null;
  const plan = planAutoAttendanceOnSignup({ crewId, day, memberId, existing, nowIso: NOW });
  if (plan.kind === "insert") store.insert(plan.record);
  return plan;
}

/** 참여 취소 1회 — canRemoveAttendanceOnSignupCancel 로 지워도 되는 기록만 제거 */
function cancelSignup(store, { crewId = CREW_A, dayId = DAY_A, memberId = MEMBER_1 } = {}) {
  const removed = store.records.filter((record) =>
    canRemoveAttendanceOnSignupCancel({ record, crewId, dayId, memberId }),
  );
  store.removeWhere((record) => canRemoveAttendanceOnSignupCancel({ record, crewId, dayId, memberId }));
  return removed;
}

/** 운영진 출석 추가/제외 1회 */
function managerToggle(store, { crewId = CREW_A, actor = OWNER, day = dayA, memberId = MEMBER_2, memberIsApproved = true } = {}) {
  const existing =
    store.records.find((r) => r.schedule_id === day.id && r.member_id === memberId) ?? null;
  const plan = planManagerAttendanceToggle({
    crewId,
    actor,
    day,
    memberId,
    memberIsApproved,
    existing,
    nowIso: NOW,
  });
  if (plan.kind === "insert") store.insert(plan.record);
  if (plan.kind === "update") store.update(plan.id, plan.patch);
  return plan;
}

/** 이 크루의 이번 달(2026-12) 출석 랭킹·출석률을 같은 레코드에서 함께 계산 */
function aggregatesForDecember(store, members) {
  const memberIds = members.map((m) => m.id);
  const attendanceByMember = aggregateCrewAttendance(store.records, {
    crewId: CREW_A,
    memberIds,
    start: "2026-12-01",
    end: "2026-12-31",
  });
  const rankingMembers = members.map((m) => ({
    id: m.id,
    name: m.name,
    avatarUrl: null,
    crewRole: "member",
    monthlyKm: 0,
    runCount: 0,
    attendanceCount: attendanceByMember.get(m.id) ?? 0,
    garminConnected: false,
  }));
  const stats = buildAttendancePeriodStats({
    crewId: CREW_A,
    members: members.map((m) => ({ id: m.id, name: m.name, role: "member", avatarUrl: null })),
    runs: [{ id: DAY_A, schedule_date: "2026-12-29" }],
    records: store.records,
    period: { start: "2026-12-01", end: "2026-12-31" },
  });
  return {
    attendanceByMember,
    attendanceRanking: rankAttendanceMembers(rankingMembers),
    stats,
  };
}

/* ─────────────────────────── 1) 참여 → 자동 출석 ─────────────────────────── */

test("정기런 참여를 누르면 그 날짜 출석이 자동 인정된다 (rsvp · attended · attended_date = 일정 날짜)", () => {
  const store = makeStore();
  const plan = signupForRegularRun(store);
  assert.equal(plan.kind, "insert");
  assert.equal(store.records.length, 1);
  const rec = store.records[0];
  assert.equal(rec.crew_id, CREW_A);
  assert.equal(rec.schedule_id, DAY_A);
  assert.equal(rec.member_id, MEMBER_1);
  assert.equal(rec.status, ATTENDANCE_STATUS_ATTENDED);
  assert.equal(rec.source, ATTENDANCE_SOURCE_RSVP);
  assert.equal(rec.attended_date, "2026-12-29");
});

test("정기런이 아닌 훈련·다른 크루 일정·이미 기록이 있는 경우에는 자동 출석하지 않는다", () => {
  const notRegular = planAutoAttendanceOnSignup({
    crewId: CREW_A,
    day: { ...dayA, is_regular_run: false },
    memberId: MEMBER_1,
    existing: null,
    nowIso: NOW,
  });
  assert.deepEqual(notRegular, { kind: "none", reason: "not-regular-run" });

  const otherCrew = planAutoAttendanceOnSignup({
    crewId: CREW_A,
    day: dayB, // crew_id = CREW_B
    memberId: MEMBER_1,
    existing: null,
    nowIso: NOW,
  });
  assert.deepEqual(otherCrew, { kind: "none", reason: "crew-mismatch" });

  // 운영진이 '출석 제외'해 둔 기록(absent)이 있으면 참여 버튼으로 되살아나지 않는다
  const excluded = planAutoAttendanceOnSignup({
    crewId: CREW_A,
    day: dayA,
    memberId: MEMBER_1,
    existing: { id: "rec-existing", status: ATTENDANCE_STATUS_ABSENT },
    nowIso: NOW,
  });
  assert.deepEqual(excluded, { kind: "none", reason: "already-recorded" });
});

/* ─────────────────────────── 2) 본인 참여 취소 → 자동 출석 제거 ─────────────────────────── */

test("본인이 참여를 취소하면 자동 인정된 출석이 즉시 제거된다", () => {
  const store = makeStore();
  signupForRegularRun(store);
  assert.equal(store.records.length, 1);

  const removed = cancelSignup(store);
  assert.equal(removed.length, 1);
  assert.equal(store.records.length, 0);

  const after = aggregatesForDecember(store, [
    { id: MEMBER_1, name: "김러너" },
    { id: MEMBER_2, name: "이러너" },
  ]);
  assert.equal(after.attendanceByMember.get(MEMBER_1) ?? 0, 0);
  assert.equal(after.attendanceRanking.length, 0);
  assert.equal(after.stats.totalAttendance, 0);
});

test("운영진이 손으로 인정·제외한 기록은 본인 취소로 지워지지 않는다 (다른 크루·다른 회원 기록도 불변)", () => {
  const store = makeStore();
  managerToggle(store, { memberId: MEMBER_1 }); // 운영진 수동 출석(manual)
  const manual = store.records[0];
  assert.equal(manual.source, ATTENDANCE_SOURCE_MANUAL);

  const removed = cancelSignup(store);
  assert.equal(removed.length, 0);
  assert.equal(store.records.length, 1);

  // 같은 회원이라도 다른 크루 기록은 이 크루 참여 취소로 지워지지 않는다 (crew_id 격리)
  const store2 = makeStore();
  signupForRegularRun(store2, { crewId: CREW_B, day: dayB });
  const removedByA = cancelSignup(store2, { crewId: CREW_A, dayId: DAY_A, memberId: MEMBER_1 });
  assert.equal(removedByA.length, 0);
  assert.equal(store2.records.length, 1);
  assert.equal(store2.records[0].crew_id, CREW_B);
});

/* ─────────────────────────── 3) 운영진 수동 출석 추가 / 제외 ─────────────────────────── */

test("운영진은 참여 신청을 안 누른 크루원도 출석 추가하고, 출석한 크루원을 출석 제외할 수 있다", () => {
  const store = makeStore();
  // MEMBER_2 는 참여 신청(자동 출석) 없음 → 운영진이 수동으로 출석 추가
  const added = managerToggle(store, { actor: MANAGER, memberId: MEMBER_2 });
  assert.equal(added.kind, "insert");
  assert.equal(added.attended, true);
  const rec = store.records[0];
  assert.equal(rec.member_id, MEMBER_2);
  assert.equal(rec.status, ATTENDANCE_STATUS_ATTENDED);
  assert.equal(rec.source, ATTENDANCE_SOURCE_MANUAL);
  assert.equal(rec.approved_by, MANAGER.id);
  assert.equal(rec.attended_date, "2026-12-29");

  // 다시 누르면 출석 제외 → status absent · manual (참여 신청이 있어도 자동 출석이 살아나지 않는다)
  const excluded = managerToggle(store, { actor: MANAGER, memberId: MEMBER_2 });
  assert.equal(excluded.kind, "update");
  assert.equal(excluded.attended, false);
  assert.equal(store.records[0].status, ATTENDANCE_STATUS_ABSENT);
  assert.equal(store.records[0].source, ATTENDANCE_SOURCE_MANUAL);

  // 다시 누르면 출석 추가(복구)
  const restored = managerToggle(store, { actor: OWNER, memberId: MEMBER_2 });
  assert.equal(restored.kind, "update");
  assert.equal(restored.attended, true);
  assert.equal(store.records[0].status, ATTENDANCE_STATUS_ATTENDED);
});

test("비관리자·다른 크루 일정·정기런 아닌 일정·승인 안 된 크루원은 출석 추가/제외가 거부된다", () => {
  const store = makeStore();
  const notManager = managerToggle(store, { actor: PLAIN, memberId: MEMBER_2 });
  assert.equal(notManager.kind, "error");
  assert.equal(notManager.status, 403);

  const otherCrewActor = managerToggle(store, {
    actor: { id: "owner-b", crew_id: CREW_B, crew_role: "owner" },
    memberId: MEMBER_2,
  });
  assert.equal(otherCrewActor.kind, "error");
  assert.equal(otherCrewActor.status, 403);

  const wrongCrewDay = managerToggle(store, { day: dayB });
  assert.equal(wrongCrewDay.kind, "error");
  assert.equal(wrongCrewDay.status, 404);

  const notRegular = managerToggle(store, { day: { ...dayA, is_regular_run: false } });
  assert.equal(notRegular.kind, "error");
  assert.equal(notRegular.status, 400);

  const notApproved = managerToggle(store, { memberIsApproved: false });
  assert.equal(notApproved.kind, "error");
  assert.equal(notApproved.status, 404);

  assert.equal(store.records.length, 0);
});

/* ─────────────────────────── 4) 출석률 · 랭킹(출석 챌린지 집계) 동시 반영 ─────────────────────────── */

test("참여·취소·수동 추가/제외가 출석 랭킹과 기간 출석률(출석 챌린지 집계)에 같은 레코드로 함께 반영된다", () => {
  const members = [
    { id: MEMBER_1, name: "김러너" },
    { id: MEMBER_2, name: "이러너" },
  ];
  const store = makeStore();

  // MEMBER_1 참여 → 자동 출석 / MEMBER_2 는 못 누르고 와서 운영진이 출석 추가
  signupForRegularRun(store, { memberId: MEMBER_1 });
  managerToggle(store, { actor: OWNER, memberId: MEMBER_2 });

  let agg = aggregatesForDecember(store, members);
  assert.equal(agg.attendanceByMember.get(MEMBER_1), 1);
  assert.equal(agg.attendanceByMember.get(MEMBER_2), 1);
  assert.deepEqual(
    agg.attendanceRanking.map((e) => [e.member.name, e.rank, e.attendanceCount]),
    [
      ["김러너", 1, 1],
      ["이러너", 1, 1],
    ],
  );
  const row1 = agg.stats.rows.find((r) => r.id === MEMBER_1);
  const row2 = agg.stats.rows.find((r) => r.id === MEMBER_2);
  assert.equal(row1.attended, 1);
  assert.equal(row1.rate, 100);
  assert.equal(row2.attended, 1);
  assert.equal(row2.rate, 100);
  assert.equal(agg.stats.regularRunCount, 1);
  assert.equal(agg.stats.avgRate, 100);

  // MEMBER_1 이 못 오게 되어 본인 취소 → 랭킹·출석률에서 즉시 빠진다
  cancelSignup(store, { memberId: MEMBER_1 });
  agg = aggregatesForDecember(store, members);
  assert.equal(agg.attendanceByMember.get(MEMBER_1) ?? 0, 0);
  assert.equal(agg.attendanceRanking.length, 1);
  assert.equal(agg.attendanceRanking[0].member.id, MEMBER_2);
  assert.equal(agg.stats.rows.find((r) => r.id === MEMBER_1).attended, 0);
  assert.equal(agg.stats.rows.find((r) => r.id === MEMBER_1).rate, 0);
  assert.equal(agg.stats.avgRate, 50);

  // MEMBER_2 를 운영진이 출석 제외 → 둘 다 0
  managerToggle(store, { actor: OWNER, memberId: MEMBER_2 });
  agg = aggregatesForDecember(store, members);
  assert.equal(agg.attendanceRanking.length, 0);
  assert.equal(agg.stats.totalAttendance, 0);
});

test("다른 크루의 출석 기록은 이 크루 랭킹·출석률에 섞이지 않는다 (crew_id 격리)", () => {
  const store = makeStore([
    // 같은 회원·같은 날짜지만 다른 크루 기록
    {
      id: "rec-b",
      crew_id: CREW_B,
      schedule_id: DAY_B,
      member_id: MEMBER_1,
      status: "attended",
      attended_date: "2026-12-29",
      source: "rsvp",
    },
    // 다른 크루 일정 id 를 가리키는 위장 기록
    {
      id: "rec-b2",
      crew_id: CREW_B,
      schedule_id: DAY_A,
      member_id: MEMBER_1,
      status: "attended",
      attended_date: "2026-12-29",
      source: "manual",
    },
  ]);
  const agg = aggregatesForDecember(store, [{ id: MEMBER_1, name: "김러너" }]);
  assert.equal(agg.attendanceByMember.get(MEMBER_1) ?? 0, 0);
  assert.equal(agg.attendanceRanking.length, 0);
  assert.equal(agg.stats.totalAttendance, 0);
});

/* ─────────────────────────── 5) 접근 권한 (401 / 403) ─────────────────────────── */

test("비로그인 401 · 다른 크루/일반 크루원의 운영진 전용 액션 403 · 운영진은 통과", () => {
  const noSession = assessTrainingActionAccess({
    hasSession: false,
    member: PLAIN,
    crewId: CREW_A,
    action: "toggle-signup",
  });
  assert.equal(noSession.ok, false);
  assert.equal(noSession.status, 401);

  const notMember = assessTrainingActionAccess({
    hasSession: true,
    member: null,
    crewId: CREW_A,
    action: "toggle-signup",
  });
  assert.equal(notMember.ok, false);
  assert.equal(notMember.status, 403);

  // 다른 크루 권한(crew_id 불일치)으로는 이 크루를 건드릴 수 없다
  const wrongCrew = assessTrainingActionAccess({
    hasSession: true,
    member: { ...OWNER, crew_id: CREW_B },
    crewId: CREW_A,
    action: "toggle-signup",
  });
  assert.equal(wrongCrew.ok, false);
  assert.equal(wrongCrew.status, 403);

  // 일반 크루원은 참여/참여 취소는 가능하지만 운영진 전용(출석 관리·수정)은 403
  const memberSelf = assessTrainingActionAccess({
    hasSession: true,
    member: PLAIN,
    crewId: CREW_A,
    action: "toggle-signup",
  });
  assert.deepEqual(memberSelf, { ok: true, manager: false });

  for (const action of [
    "toggle-attendance",
    "toggle-event-attendance",
    "toggle-date-attendance",
    "save-week",
    "save-regular-run",
    "save-regular-run-week",
    "skip-regular-run-week",
    "staff-add-signup",
  ]) {
    assert.ok(TRAINING_MANAGER_ACTIONS.includes(action));
    const denied = assessTrainingActionAccess({ hasSession: true, member: PLAIN, crewId: CREW_A, action });
    assert.equal(denied.ok, false, action);
    assert.equal(denied.status, 403, action);
  }

  const managerOk = assessTrainingActionAccess({
    hasSession: true,
    member: MANAGER,
    crewId: CREW_A,
    action: "toggle-attendance",
  });
  assert.deepEqual(managerOk, { ok: true, manager: true });

  // 플랫폼 총관리자(platform_role 'admin')는 크루 역할이 'member' 여도 운영진 전용 액션을 쓸 수 있다
  const PLATFORM_ADMIN = { id: "admin-1", crew_id: CREW_A, crew_role: "member", platform_role: "admin" };
  for (const action of ["save-regular-run", "toggle-attendance", "toggle-date-attendance", "save-week"]) {
    const adminOk = assessTrainingActionAccess({ hasSession: true, member: PLATFORM_ADMIN, crewId: CREW_A, action });
    assert.deepEqual(adminOk, { ok: true, manager: true }, action);
  }
  // 다른 크루 권한(crew_id 불일치)은 총관리자라도 이 판정에서는 막힌다 — 서버가 resolveManagedCrew 로 crew_id 를 맞춰 준다
  const adminWrongCrew = assessTrainingActionAccess({
    hasSession: true,
    member: { ...PLATFORM_ADMIN, crew_id: CREW_B },
    crewId: CREW_A,
    action: "toggle-attendance",
  });
  assert.equal(adminWrongCrew.ok, false);
  assert.equal(adminWrongCrew.status, 403);

  const unknown = assessTrainingActionAccess({
    hasSession: true,
    member: OWNER,
    crewId: CREW_A,
    action: "no-such-action",
  });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, 400);
});

/* ─────────────────────────── 6) 캘린더 참여 상태 · 출석 관리 체크리스트 ─────────────────────────── */

test("캘린더 정기런 참여 상태 — 이 크루·이 일정만 세고, 내 참여 여부와 출석 인원을 계산한다", () => {
  const state = buildParticipationState({
    crewId: CREW_A,
    dayId: DAY_A,
    viewerMemberId: MEMBER_1,
    signups: [
      { crew_id: CREW_A, day_id: DAY_A, member_id: MEMBER_1 },
      { crew_id: CREW_A, day_id: DAY_A, member_id: MEMBER_2 },
      // 다른 크루·다른 일정·중복 신청은 세지 않는다
      { crew_id: CREW_B, day_id: DAY_A, member_id: "member-x" },
      { crew_id: CREW_A, day_id: DAY_B, member_id: "member-y" },
      { crew_id: CREW_A, day_id: DAY_A, member_id: MEMBER_1 },
    ],
    attendance: [
      { crew_id: CREW_A, schedule_id: DAY_A, member_id: MEMBER_1, status: "attended" },
      { crew_id: CREW_A, schedule_id: DAY_A, member_id: MEMBER_2, status: "absent" },
      { crew_id: CREW_B, schedule_id: DAY_A, member_id: MEMBER_2, status: "attended" },
    ],
  });
  assert.equal(state.dayId, DAY_A);
  assert.equal(state.signupCount, 2);
  assert.equal(state.isSignedUp, true);
  assert.deepEqual(state.signedUpMemberIds, [MEMBER_1, MEMBER_2]);
  assert.deepEqual(state.attendedMemberIds, [MEMBER_1]);
  assert.equal(state.attendedCount, 1);

  // 아직 훈련표 정기런 행이 없는 캘린더 정기런 일정 → 빈 상태 (참여를 누를 때 행이 만들어진다)
  const empty = buildParticipationState({ crewId: CREW_A, dayId: null, viewerMemberId: MEMBER_1 });
  assert.deepEqual(empty, {
    dayId: null,
    signupCount: 0,
    isSignedUp: false,
    signedUpMemberIds: [],
    attendedMemberIds: [],
    attendedCount: 0,
  });
});

test("출석 관리 체크리스트 — 참여 신청을 안 누른 크루원까지 전원 표시하고 다음 동작(추가/제외)을 정한다", () => {
  const members = [
    { id: "m-plain", name: "박크루원", crew_role: "member" },
    { id: "m-owner", name: "정크루장", crew_role: "owner" },
    { id: "m-manager", name: "최운영진", crew_role: "manager" },
  ];
  assert.deepEqual(
    sortMembersByRole(members).map((m) => m.id),
    ["m-owner", "m-manager", "m-plain"],
  );
  const rows = buildAttendanceChecklist({
    members,
    signedUpMemberIds: ["m-plain"],
    attendedMemberIds: ["m-plain", "m-owner"],
  });
  assert.deepEqual(
    rows.map((r) => [r.memberId, r.attended, r.signedUp, r.nextAction, r.label]),
    [
      ["m-owner", true, false, "remove", "출석 인정"],
      ["m-manager", false, false, "add", "참여 신청 없음"],
      ["m-plain", true, true, "remove", "참여 신청 → 자동 출석"],
    ],
  );
  const excluded = buildAttendanceChecklist({
    members,
    signedUpMemberIds: ["m-manager"],
    attendedMemberIds: [],
  });
  assert.equal(excluded.find((r) => r.memberId === "m-manager").label, "참여 신청 · 출석 제외됨");
  assert.equal(excluded.find((r) => r.memberId === "m-manager").nextAction, "add");
});

/* ─────────────────────────── 7) 기간(월/분기) 출석 통계 ─────────────────────────── */

test("출석률 = 기간 출석 인정 횟수 ÷ 기간 정기런 횟수 · 분기 기간도 같은 계산", () => {
  const quarter = resolveAttendancePeriod("quarter", "2026-Q4", "2026-12-29");
  assert.equal(quarter.key, "2026-Q4");
  assert.equal(quarter.start, "2026-10-01");
  assert.equal(quarter.end, "2026-12-31");

  const stats = buildAttendancePeriodStats({
    crewId: CREW_A,
    members: [
      { id: MEMBER_1, name: "김러너", role: "member", avatarUrl: null },
      { id: MEMBER_2, name: "이러너", role: "member", avatarUrl: null },
    ],
    runs: [
      { id: "run-1", schedule_date: "2026-10-05" },
      { id: "run-2", schedule_date: "2026-12-29" },
    ],
    records: [
      { crew_id: CREW_A, schedule_id: "run-1", member_id: MEMBER_1, attended_date: "2026-10-05", status: "attended" },
      { crew_id: CREW_A, schedule_id: "run-2", member_id: MEMBER_1, attended_date: "2026-12-29", status: "attended" },
      { crew_id: CREW_A, schedule_id: "run-2", member_id: MEMBER_2, attended_date: "2026-12-29", status: "attended" },
      // 기간 밖 일정·결석 기록은 세지 않는다
      { crew_id: CREW_A, schedule_id: "run-other", member_id: MEMBER_1, attended_date: "2026-09-01", status: "attended" },
      { crew_id: CREW_A, schedule_id: "run-2", member_id: MEMBER_2, attended_date: "2026-12-29", status: "absent" },
      { crew_id: CREW_B, schedule_id: "run-2", member_id: MEMBER_2, attended_date: "2026-12-29", status: "attended" },
    ],
    period: { start: quarter.start, end: quarter.end },
  });
  const r1 = stats.rows.find((r) => r.id === MEMBER_1);
  const r2 = stats.rows.find((r) => r.id === MEMBER_2);
  assert.equal(stats.regularRunCount, 2);
  assert.equal(r1.attended, 2);
  assert.equal(r1.rate, 100);
  assert.equal(r1.lastAttended, "2026-12-29");
  assert.equal(r2.attended, 1); // absent·다른 크루 기록 제외
  assert.equal(r2.rate, 50);
  assert.equal(stats.totalAttendance, 3);
  assert.equal(stats.avgRate, 75);
  assert.deepEqual(stats.topAttender, { name: "김러너", count: 2 });
});

/* ─────────────────────────── 7-2) 멤버 탭 출석 날짜 선택기 · 탭 정리 ─────────────────────────── */

test("멤버 탭 출석 날짜 선택기 — ◀ ▶ 날짜 이동·라벨, 오늘 기본값 계산에 쓰는 헬퍼", () => {
  assert.equal(shiftDateKey("2026-12-31", -1), "2026-12-30");
  assert.equal(shiftDateKey("2027-01-01", -1), "2026-12-31"); // 연도 경계
  assert.equal(shiftDateKey("2026-02-28", 1), "2026-03-01");
  assert.equal(attendanceDateLabel("2026-12-31"), "12/31 (목)");
  assert.equal(attendanceDateLabel("2026-12-29"), "12/29 (화)");
});

test("출석체크 탭은 사라지고 — 멤버 탭이 출석 메인 동선 (저장된 탭 순서에 남은 attendance 는 정리)", () => {
  assert.equal(isRoomTabKey("attendance"), false);
  assert.equal(isRoomTabKey("members"), true);
  assert.equal(DEFAULT_ROOM_TAB_ORDER.includes("attendance"), false);
  assert.equal(DEFAULT_ROOM_TAB_ORDER.includes("members"), true);
  // 예전에 저장된 순서( attendance 포함·mileage 없음 ) → attendance 는 빠지고 mileage 는 멤버 뒤로 들어온다
  const normalized = normalizeRoomTabOrder(["ranking", "board", "training", "marathon", "calendar", "votes", "challenge", "members", "attendance"]);
  assert.deepEqual(normalized, [
    "ranking",
    "board",
    "training",
    "marathon",
    "calendar",
    "votes",
    "challenge",
    "members",
    "mileage",
  ]);
  assert.equal(new Set(normalized).size, normalized.length);
});

/* ─────────────────────────── 8) 카톡 공지용 5곳 직링크 URL ─────────────────────────── */

test("공유 origin — 비어 있으면 공식 주소, Vercel preview·옛 도메인은 공식 주소로 교정된다", () => {
  assert.equal(SHARE_PRIMARY_ORIGIN, "https://crewone.co.kr");
  assert.equal(SHARE_COPY_TOAST, "링크 복사했어요! 카톡에 바로 붙여 넣으세요");
  assert.equal(resolveShareOrigin(""), "https://crewone.co.kr");
  assert.equal(resolveShareOrigin(null), "https://crewone.co.kr");
  assert.equal(resolveShareOrigin("https://crewone.co.kr/"), "https://crewone.co.kr");
  assert.equal(
    resolveShareOrigin("https://osa-booster-git-feat-x-allakj11.vercel.app"),
    "https://crewone.co.kr",
  );
  assert.equal(resolveShareOrigin("https://osa-booster.vercel.app"), "https://crewone.co.kr");
  assert.equal(resolveShareOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.equal(shareWeekStartOfDateKey("2026-12-31"), "2026-12-28"); // 목요일 → 그 주 월요일
  assert.equal(shareWeekStartOfDateKey("2027-01-03"), "2026-12-28"); // 일요일 → 그 주 월요일(연도 경계)
  assert.equal(shareWeekStartOfDateKey("bad"), null);
});

test("훈련표 직링크 — /t/{크루코드}/{주} 와 특정 날짜(?date=) 딥링크", () => {
  const base = buildTrainingShareUrl("https://crewone.co.kr", {
    crewCode: "step",
    crewId: "crew-uuid",
    weekStart: "2026-12-28",
  });
  assert.equal(base, "https://crewone.co.kr/t/STEP/2026-12-28");

  // 특정 날짜/정기런 — 주차를 따로 안 줘도 날짜가 속한 주로 계산
  const dayLink = buildTrainingShareUrl("https://crewone.co.kr", {
    crewCode: "STEP",
    date: "2026-12-31",
  });
  assert.equal(dayLink, "https://crewone.co.kr/t/STEP/2026-12-28?date=2026-12-31");

  // 크루 코드가 없으면 크루방 훈련표 경로로 폴백
  const fallback = buildTrainingShareUrl("https://crewone.co.kr", {
    crewId: "crew-uuid",
    weekStart: "2026-12-28",
    date: "2026-12-29",
  });
  assert.equal(fallback, "https://crewone.co.kr/crews/crew-uuid/training?week=2026-12-28&date=2026-12-29");

  // 잘못된 날짜는 URL 에 넣지 않는다
  const invalid = buildTrainingShareUrl("https://crewone.co.kr", {
    crewCode: "STEP",
    weekStart: "2026-12-28",
    date: "<script>",
  });
  assert.equal(invalid, "https://crewone.co.kr/t/STEP/2026-12-28");
});

test("크루 캘린더 직링크 — 공개 토큰 /cal/{token} + 월·날짜·일정 딥링크, 토큰 없으면 크루방 경로", () => {
  const token = "AbCdEfGhIjKlMnOpQrStUvWx"; // 24자 URL-safe
  const month = buildCalendarShareUrl("https://crewone.co.kr", { token, month: "2026-12" });
  assert.equal(month, `https://crewone.co.kr/cal/${token}?month=2026-12`);

  const event = buildCalendarShareUrl("https://crewone.co.kr", {
    token,
    date: "2026-12-31",
    eventId: "ev-123",
  });
  assert.equal(event, `https://crewone.co.kr/cal/${token}?month=2026-12&date=2026-12-31&event=ev-123`);

  const member = buildCalendarShareUrl("https://crewone.co.kr", {
    crewId: "crew-uuid",
    month: "2026-12",
    date: "2026-12-29",
  });
  assert.equal(member, "https://crewone.co.kr/crews/crew-uuid/calendar?month=2026-12&date=2026-12-29");

  // 토큰 형식이 아니면 공개 링크로 쓰지 않는다
  const badToken = buildCalendarShareUrl("https://crewone.co.kr", { token: "short", crewId: "crew-uuid" });
  assert.equal(badToken, "https://crewone.co.kr/crews/crew-uuid/calendar");
});

test("대회 일정 · 투표 · 게시판 직링크 — 목록과 개별 항목 딥링크", () => {
  assert.equal(
    buildMarathonShareUrl("https://crewone.co.kr", { mode: "crew", crewId: "crew-uuid" }),
    "https://crewone.co.kr/crews/crew-uuid/marathon",
  );
  assert.equal(
    buildMarathonShareUrl("https://crewone.co.kr", { mode: "crew", crewId: "crew-uuid", eventId: "race-1" }),
    "https://crewone.co.kr/crews/crew-uuid/marathon?event=race-1",
  );
  assert.equal(
    buildMarathonShareUrl("https://crewone.co.kr", { mode: "lounge", eventId: "race-1" }),
    "https://crewone.co.kr/lounge?tab=marathon&event=race-1",
  );

  assert.equal(
    buildVoteShareUrl("https://crewone.co.kr", { crewId: "crew-uuid" }),
    "https://crewone.co.kr/crews/crew-uuid/votes",
  );
  assert.equal(
    buildVoteShareUrl("https://crewone.co.kr", { crewId: "crew-uuid", voteId: "vote-9" }),
    "https://crewone.co.kr/crews/crew-uuid/votes?vote=vote-9",
  );

  assert.equal(
    buildBoardShareUrl("https://crewone.co.kr", { crewId: "crew-uuid" }),
    "https://crewone.co.kr/crews/crew-uuid/room?tab=board",
  );
  assert.equal(
    buildBoardShareUrl("https://crewone.co.kr", { crewId: "crew-uuid", postId: "post-77" }),
    "https://crewone.co.kr/crews/crew-uuid/room/post-77",
  );
  // 잘못된 id 는 무시하고 목록 링크로
  assert.equal(
    buildBoardShareUrl("https://crewone.co.kr", { crewId: "crew-uuid", postId: "a/b?c" }),
    "https://crewone.co.kr/crews/crew-uuid/room?tab=board",
  );
});
