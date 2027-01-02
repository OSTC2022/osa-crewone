/**
 * 크루방 랭킹 슬라이드(탭 순서 · 양방향 순환) · Sub-3 vs 크루원 · 진행 중 이벤트 요약 단위 테스트
 *   실행: node --test scripts/room-ranking-slides.test.mjs   (booster-crew 폴더에서)
 *
 *  1) lib/room-ranking-slides.ts — 순수 로직
 *      · 탭 순서: 평소 마일리지 → 출석 → Sub-3 vs 크루원 · 이벤트(챌린지) 진행 중이면 이벤트가 맨 앞
 *      · 양방향 순환 이동: 마지막 → 첫 번째, 첫 번째 → 마지막 (인덱스 · id · 3장/4장)
 *      · Sub-3 vs 크루원 맞대결: 팀 분리 · 합계/1인 평균 · 우세/동률 · 비중 · 상위 멤버 · 빈 팀 · 입력 불변
 *  2) lib/crew-sub3.ts — Sub-3 주자 판정 (프로필 PB ∪ 공식 풀코스 기록 3:00:00 미만)
 *  3) lib/room-event.ts — 진행 중 챌린지 선택 · 이벤트 카드 요약
 *  4) lib/crew-monthly-ranking.ts — 월간 랭킹 Payload 멤버에 sub3 실림(SSR·API 파싱 모두)
 *  5) UI 소스 회귀 방지 — 무한 순환 트랙 · 접힘 카드 · 이벤트/Sub-3 카드 · 스와이프 가드 · i18n ko/en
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

const slidesLib = await import("../lib/room-ranking-slides.ts");
const sub3Lib = await import("../lib/crew-sub3.ts");
const eventLib = await import("../lib/room-event.ts");
const cardSlider = await import("../lib/room-card-slider.ts");
const monthlyLib = await import("../lib/crew-monthly-ranking.ts");
const messages = await import("../lib/i18n/messages.ts");

const read = (rel) => readFileSync(path.join(root, rel), "utf8");

const {
  ROOM_RANKING_BASE_ORDER,
  ROOM_RANKING_EVENT_ORDER,
  resolveRoomRankingSlideOrder,
  stepRoomRankingSlideIndex,
  stepRoomRankingSlideId,
  buildSub3Battle,
} = slidesLib;

/* -------------------------------------------------------------------------- */
/*  1. 탭 순서 · 양방향 순환                                                     */
/* -------------------------------------------------------------------------- */

test("탭 순서 — 평소: 마일리지 → 출석 → Sub-3 vs 크루원 · 이벤트(챌린지) 진행 중: 이벤트 → 마일리지 → 출석 → Sub-3 vs 크루원", () => {
  assert.deepEqual(resolveRoomRankingSlideOrder({ hasActiveEvent: false }), ["mileage", "attendance", "sub3"]);
  assert.deepEqual(resolveRoomRankingSlideOrder({}), ["mileage", "attendance", "sub3"]);
  assert.deepEqual(resolveRoomRankingSlideOrder(), ["mileage", "attendance", "sub3"]);
  assert.deepEqual(resolveRoomRankingSlideOrder({ hasActiveEvent: true }), ["event", "mileage", "attendance", "sub3"]);
  assert.deepEqual([...ROOM_RANKING_BASE_ORDER], ["mileage", "attendance", "sub3"]);
  assert.deepEqual([...ROOM_RANKING_EVENT_ORDER], ["event", "mileage", "attendance", "sub3"]);
  // 호출마다 새 배열 — 결과를 바꿔도 상수는 그대로
  const order = resolveRoomRankingSlideOrder({ hasActiveEvent: true });
  order.pop();
  assert.deepEqual(resolveRoomRankingSlideOrder({ hasActiveEvent: true }), ["event", "mileage", "attendance", "sub3"]);
});

test("양방향 순환 이동 — 마지막 → 첫 번째 · 첫 번째 → 마지막 (3장·4장 공통)", () => {
  // 3장 (평소)
  assert.equal(stepRoomRankingSlideIndex(0, 1, 3), 1);
  assert.equal(stepRoomRankingSlideIndex(1, 1, 3), 2);
  assert.equal(stepRoomRankingSlideIndex(2, 1, 3), 0, "마지막에서 다음 → 첫 번째");
  assert.equal(stepRoomRankingSlideIndex(0, -1, 3), 2, "첫 번째에서 이전 → 마지막");
  assert.equal(stepRoomRankingSlideIndex(1, -1, 3), 0);
  assert.equal(stepRoomRankingSlideIndex(2, -1, 3), 1);
  // 4장 (이벤트 진행 중)
  assert.equal(stepRoomRankingSlideIndex(3, 1, 4), 0);
  assert.equal(stepRoomRankingSlideIndex(0, -1, 4), 3);
  // 2장
  assert.equal(stepRoomRankingSlideIndex(0, -1, 2), 1);
  assert.equal(stepRoomRankingSlideIndex(1, 1, 2), 0);
  // 한 바퀴 돌면 제자리
  let i = 0;
  for (let k = 0; k < 3; k += 1) i = stepRoomRankingSlideIndex(i, 1, 3);
  assert.equal(i, 0);
  // 잘못된 입력 안전
  assert.equal(stepRoomRankingSlideIndex(0, 1, 0), 0);
  assert.equal(stepRoomRankingSlideIndex(NaN, 1, 3), 1);
});

test("id 기준 순환 — 이벤트가 맨 앞에 있어도 마지막(Sub-3)에서 다음은 이벤트로 돌아온다", () => {
  const order = resolveRoomRankingSlideOrder({ hasActiveEvent: true });
  assert.equal(stepRoomRankingSlideId(order, "sub3", 1), "event", "마지막 Sub-3 → 첫 이벤트");
  assert.equal(stepRoomRankingSlideId(order, "event", -1), "sub3", "첫 이벤트 → 마지막 Sub-3");
  assert.equal(stepRoomRankingSlideId(order, "mileage", 1), "attendance");
  assert.equal(stepRoomRankingSlideId(order, "attendance", 1), "sub3");
  const base = resolveRoomRankingSlideOrder({ hasActiveEvent: false });
  assert.equal(stepRoomRankingSlideId(base, "sub3", 1), "mileage");
  assert.equal(stepRoomRankingSlideId(base, "mileage", -1), "sub3");
  assert.equal(stepRoomRankingSlideId([], "mileage", 1), null);
});

test("무한 순환 트랙(공용 순수 함수)과 함께 — 3장·4장 모두 양 끝 복제 칸이 실제 칸으로 점프한다", () => {
  for (const count of [2, 3, 4]) {
    const track = cardSlider.buildRoomCardTrack(count);
    assert.equal(track.length, count + 2, `${count}장 → 트랙 ${count + 2}칸`);
    assert.equal(track[0].isClone, true);
    assert.equal(track[0].realIndex, count - 1);
    assert.equal(track[count + 1].isClone, true);
    assert.equal(track[count + 1].realIndex, 0);
    // 마지막에서 › → clone(첫) 경유
    const lastToFirst = cardSlider.stepCardTarget(count - 1, 1, count);
    assert.deepEqual(lastToFirst, { targetReal: 0, targetTrack: count + 1 });
    // 첫 번째에서 ‹ → clone(마지막) 경유
    const firstToLast = cardSlider.stepCardTarget(0, -1, count);
    assert.deepEqual(firstToLast, { targetReal: count - 1, targetTrack: 0 });
    // 복제 칸에 멈추면 실제 칸으로 즉시 점프
    assert.deepEqual(cardSlider.resolveCardTrackSettle(count + 1, count), { activeReal: 0, jumpToTrack: 1 });
    assert.deepEqual(cardSlider.resolveCardTrackSettle(0, count), { activeReal: count - 1, jumpToTrack: count });
    assert.deepEqual(cardSlider.resolveCardTrackSettle(1, count), { activeReal: 0, jumpToTrack: null });
  }
});

/* -------------------------------------------------------------------------- */
/*  2. Sub-3 vs 크루원 맞대결                                                    */
/* -------------------------------------------------------------------------- */

function rankMember(over = {}) {
  return {
    id: "m",
    name: "가나다",
    avatarUrl: null,
    avatarFrame: null,
    crewRole: "member",
    monthlyKm: 0,
    runCount: 0,
    attendanceCount: 0,
    garminConnected: false,
    sub3: false,
    ...over,
  };
}

test("buildSub3Battle — sub3=true 는 Sub-3 주자 팀, 나머지는 크루원 팀으로 나뉘고 합계·1인 평균·우세가 맞다", () => {
  const members = [
    rankMember({ id: "a", name: "김서브", monthlyKm: 200, runCount: 10, sub3: true }),
    rankMember({ id: "b", name: "이서브", monthlyKm: 100, runCount: 5, sub3: true }),
    rankMember({ id: "c", name: "박크루", monthlyKm: 90, runCount: 4 }),
    rankMember({ id: "d", name: "최크루", monthlyKm: 60, runCount: 3 }),
    rankMember({ id: "e", name: "정크루", monthlyKm: 30, runCount: 2 }),
    rankMember({ id: "f", name: "한크루", monthlyKm: 0, runCount: 0 }),
  ];
  const snapshot = structuredClone(members);
  const battle = buildSub3Battle(members);

  assert.equal(battle.sub3Count, 2);
  assert.equal(battle.sub3.memberCount, 2);
  assert.equal(battle.sub3.totalKm, 300);
  assert.equal(battle.sub3.avgKm, 150);
  assert.equal(battle.crew.memberCount, 4);
  assert.equal(battle.crew.totalKm, 180);
  assert.equal(battle.crew.avgKm, 45);
  // 1인 평균 기준 우세: Sub-3 150 > 크루원 45
  assert.equal(battle.leader, "sub3");
  assert.equal(battle.leadKm, 105);
  assert.equal(battle.totalKm, 480);
  assert.equal(battle.sub3SharePct, 63, "300 / 480 = 62.5% → 반올림 63");
  // 상위 멤버 — km 높은 순, 0km 제외
  assert.deepEqual(battle.sub3.top.map((m) => [m.id, m.monthlyKm]), [
    ["a", 200],
    ["b", 100],
  ]);
  assert.deepEqual(battle.crew.top.map((m) => [m.id, m.monthlyKm]), [
    ["c", 90],
    ["d", 60],
    ["e", 30],
  ]);
  // 입력 불변
  assert.deepEqual(members, snapshot);
});

test("buildSub3Battle — 인원이 많아도 1인 평균으로 공정하게 판정 · 동률은 tie · 합계 비중은 분할 바용", () => {
  // Sub-3 1명 120km vs 크루원 4명 각 30km(합 120) → 1인 평균은 Sub-3 우세
  const battle = buildSub3Battle([
    rankMember({ id: "s", name: "서브", monthlyKm: 120, sub3: true }),
    rankMember({ id: "c1", name: "크루1", monthlyKm: 30 }),
    rankMember({ id: "c2", name: "크루2", monthlyKm: 30 }),
    rankMember({ id: "c3", name: "크루3", monthlyKm: 30 }),
    rankMember({ id: "c4", name: "크루4", monthlyKm: 30 }),
  ]);
  assert.equal(battle.leader, "sub3");
  assert.equal(battle.leadKm, 90);
  assert.equal(battle.sub3SharePct, 50, "합계는 동일해 비중 50%");

  // 1인 평균 동률 → tie
  const tied = buildSub3Battle([
    rankMember({ id: "s", name: "서브", monthlyKm: 40, sub3: true }),
    rankMember({ id: "c1", name: "크루1", monthlyKm: 40 }),
  ]);
  assert.equal(tied.leader, "tie");
  assert.equal(tied.leadKm, 0);

  // 크루원 우세
  const crewAhead = buildSub3Battle([
    rankMember({ id: "s", name: "서브", monthlyKm: 10, sub3: true }),
    rankMember({ id: "c1", name: "크루1", monthlyKm: 80 }),
    rankMember({ id: "c2", name: "크루2", monthlyKm: 60 }),
  ]);
  assert.equal(crewAhead.leader, "crew");
  assert.equal(crewAhead.leadKm, 60);
});

test("buildSub3Battle — Sub-3 주자가 0명 · 크루원 팀이 0명(전원 Sub-3) · 빈 목록도 안전하다", () => {
  const none = buildSub3Battle([
    rankMember({ id: "c1", name: "크루1", monthlyKm: 50 }),
    rankMember({ id: "c2", name: "크루2", monthlyKm: 20 }),
  ]);
  assert.equal(none.sub3Count, 0);
  assert.equal(none.sub3.avgKm, 0);
  assert.equal(none.leader, "tie", "비교할 Sub-3 주자가 없으면 우세 없음");
  assert.equal(none.sub3SharePct, 0);
  assert.deepEqual(none.sub3.top, []);

  const allSub = buildSub3Battle([
    rankMember({ id: "s1", name: "서브1", monthlyKm: 70, sub3: true }),
    rankMember({ id: "s2", name: "서브2", monthlyKm: 50, sub3: true }),
  ]);
  assert.equal(allSub.crew.memberCount, 0);
  assert.equal(allSub.crew.avgKm, 0);
  assert.equal(allSub.leader, "tie");
  assert.equal(allSub.sub3SharePct, 100);

  const empty = buildSub3Battle([]);
  assert.equal(empty.sub3Count, 0);
  assert.equal(empty.totalKm, 0);
  assert.equal(empty.sub3SharePct, 0);
  assert.equal(empty.leader, "tie");
});

/* -------------------------------------------------------------------------- */
/*  3. Sub-3 주자 판정 (lib/crew-sub3.ts)                                        */
/* -------------------------------------------------------------------------- */

test("parseFullMarathonMinutes — 풀코스 PB 문자열 형식별 분 변환 · 잘못된 형식은 null", () => {
  assert.equal(sub3Lib.parseFullMarathonMinutes("02:55:00"), 175);
  assert.equal(sub3Lib.parseFullMarathonMinutes("2:59:59"), 180 - 1 / 60);
  assert.equal(sub3Lib.parseFullMarathonMinutes("3:00:00"), 180);
  assert.equal(sub3Lib.parseFullMarathonMinutes("2:55"), 175);
  assert.equal(sub3Lib.parseFullMarathonMinutes("2시 55분"), 175);
  assert.equal(sub3Lib.parseFullMarathonMinutes(""), null);
  assert.equal(sub3Lib.parseFullMarathonMinutes(null), null);
  assert.equal(sub3Lib.parseFullMarathonMinutes("2:75:00"), null, "분 60 이상은 형식 오류");
  assert.equal(sub3Lib.parseFullMarathonMinutes("빠름"), null);
});

test("isFullMarathonDistance — 풀코스 종목만 인정한다", () => {
  assert.equal(sub3Lib.isFullMarathonDistance("full"), true);
  assert.equal(sub3Lib.isFullMarathonDistance("FULL"), true);
  assert.equal(sub3Lib.isFullMarathonDistance("42k"), true);
  assert.equal(sub3Lib.isFullMarathonDistance("42KM"), true);
  assert.equal(sub3Lib.isFullMarathonDistance("풀"), true);
  assert.equal(sub3Lib.isFullMarathonDistance(" marathon "), true);
  assert.equal(sub3Lib.isFullMarathonDistance("half"), false);
  assert.equal(sub3Lib.isFullMarathonDistance("10k"), false);
  assert.equal(sub3Lib.isFullMarathonDistance(null), false);
});

test("collectSub3MemberIds — 프로필 PB 3시간 미만 ∪ 공식 풀코스 기록 3시간 미만 (크루원만 · 하프/10k 기록 제외)", () => {
  const members = [
    { id: "pb-fast", pb_full: "02:48:30" },
    { id: "pb-3h", pb_full: "3:00:00" }, // 딱 3시간 → 제외
    { id: "pb-slow", pb_full: "3:30:00" },
    { id: "pb-none", pb_full: null },
    { id: "official-only", pb_full: null },
    { id: "official-half", pb_full: "" },
  ];
  const officials = [
    { member_id: "official-only", distance: "full", record_seconds: 10799 }, // 2:59:59 → 포함
    { member_id: "pb-slow", distance: "full", record_seconds: 10800 }, // 딱 3시간 → 제외
    { member_id: "official-half", distance: "half", record_seconds: 5000 }, // 하프 → 제외
    { member_id: "outsider", distance: "full", record_seconds: 9000 }, // 이 크루원 아님 → 제외
    { member_id: "pb-fast", distance: "full", record_seconds: "10600" }, // 문자열 초 → 이미 포함
  ];
  assert.deepEqual(sub3Lib.collectSub3MemberIds(members, officials), ["official-only", "pb-fast"]);
  // 공식 기록 없이도 PB 만으로 판정
  assert.deepEqual(sub3Lib.collectSub3MemberIds(members), ["pb-fast"]);
  assert.deepEqual(sub3Lib.collectSub3MemberIds([], officials), []);
  // 기준 상수 — 3시간
  assert.equal(sub3Lib.SUB3_MAX_MINUTES, 180);
  assert.equal(sub3Lib.SUB3_MAX_SECONDS, 10800);
});

/* -------------------------------------------------------------------------- */
/*  4. 진행 중 이벤트 요약 (lib/room-event.ts)                                    */
/* -------------------------------------------------------------------------- */

test("pickRoomActiveChallenge — status='active' 이고 end_date 가 오늘 이후(당일 포함)인 첫 챌린지", () => {
  const today = "2027-01-02";
  const rows = [
    { id: "ended", status: "ended", start_date: "2027-01-01", end_date: "2027-01-31" },
    { id: "past", status: "active", start_date: "2026-12-01", end_date: "2027-01-01" },
    { id: "live", status: "active", start_date: "2027-01-01", end_date: "2027-01-31" },
    { id: "older", status: "active", start_date: "2027-01-01", end_date: "2027-02-28" },
  ];
  assert.equal(eventLib.pickRoomActiveChallenge(rows, today)?.id, "live");
  // 마지막 날(당일)까지는 진행 중
  assert.equal(eventLib.pickRoomActiveChallenge([{ id: "lastday", status: "active", end_date: "2027-01-02" }], today)?.id, "lastday");
  // 다음 날부터는 제외
  assert.equal(eventLib.pickRoomActiveChallenge([{ id: "lastday", status: "active", end_date: "2027-01-02" }], "2027-01-03"), null);
  // Date 객체 · ISO 타임스탬프도 같은 날짜로 해석
  assert.equal(
    eventLib.pickRoomActiveChallenge([{ id: "iso", status: "active", end_date: "2027-01-31T00:00:00.000Z" }], today)?.id,
    "iso",
  );
  // 이벤트 없음 · 빈 목록
  assert.equal(eventLib.pickRoomActiveChallenge([{ id: "ended", status: "ended", end_date: "2027-01-31" }], today), null);
  assert.equal(eventLib.pickRoomActiveChallenge([], today), null);
  assert.equal(eventLib.pickRoomActiveChallenge(null, today), null);
});

test("summarizeRoomEvent — ChallengeBoard 를 이벤트 카드 요약으로 줄인다 (topTeams 3개 · topIndividuals 3명 · km 0 제외)", () => {
  const board = {
    id: "ch-1",
    crewId: "crew-1",
    title: "부스터배 마일리지 챌린지",
    mode: "team",
    status: "active",
    startDate: "2027-01-01",
    endDate: "2027-01-31",
    targetKm: 400,
    minDistanceKm: 0,
    dailyMaxKm: null,
    scope: "all",
    rewardText: "1등 러닝화",
    unlockedDates: [],
    periodLabel: "2027.01.01 ~ 2027.01.31",
    dayLabel: "D-29",
    periodPct: 6,
    totalKm: 123.4,
    totalRuns: 9,
    memberCount: 5,
    activeMemberCount: 3,
    individual: [
      { memberId: "m1", name: "홍길동", avatarUrl: null, crewRole: "member", teamId: "t1", teamName: "A팀", teamColor: "#2563eb", totalKm: 50, runCount: 3, adjustmentKm: 0, progressPct: 12, rank: 1 },
      { memberId: "m2", name: "김러너", avatarUrl: "https://example.com/a.png", crewRole: "member", teamId: "t2", teamName: "B팀", teamColor: "#f97316", totalKm: 40, runCount: 2, adjustmentKm: 0, progressPct: 10, rank: 2 },
      { memberId: "m3", name: "이페이스", avatarUrl: null, crewRole: "owner", teamId: "t2", teamName: "B팀", teamColor: "#f97316", totalKm: 33.4, runCount: 2, adjustmentKm: 0, progressPct: 8, rank: 3 },
      { memberId: "m4", name: "박기록없음", avatarUrl: null, crewRole: "member", teamId: "t1", teamName: "A팀", teamColor: "#2563eb", totalKm: 0, runCount: 0, adjustmentKm: 0, progressPct: 0, rank: null },
    ],
    teams: [
      { teamId: "t2", name: "B팀", color: "#f97316", description: null, totalKm: 73.4, avgPerMemberKm: 36.7, memberCount: 2, runCount: 4, adjustmentKm: 0, progressPct: 18, rank: 1, contributors: [] },
      { teamId: "t1", name: "A팀", color: "#2563eb", description: null, totalKm: 50, avgPerMemberKm: 25, memberCount: 1, runCount: 3, adjustmentKm: 0, progressPct: 12, rank: 2, contributors: [] },
      { teamId: "t3", name: "C팀", color: "#10b981", description: null, totalKm: 0, avgPerMemberKm: 0, memberCount: 0, runCount: 0, adjustmentKm: 0, progressPct: 0, rank: null, contributors: [] },
      { teamId: "t4", name: "D팀", color: "#8b5cf6", description: null, totalKm: 0, avgPerMemberKm: 0, memberCount: 0, runCount: 0, adjustmentKm: 0, progressPct: 0, rank: null, contributors: [] },
    ],
    unassignedCount: 0,
    winner: null,
    endedAtLabel: null,
    createdAt: "2027-01-01T00:00:00.000Z",
    adjustments: [],
  };
  const summary = eventLib.summarizeRoomEvent(board);
  assert.equal(summary.id, "ch-1");
  assert.equal(summary.title, "부스터배 마일리지 챌린지");
  assert.equal(summary.mode, "team");
  assert.equal(summary.dayLabel, "D-29");
  assert.equal(summary.periodPct, 6);
  assert.equal(summary.totalKm, 123.4);
  assert.equal(summary.activeMemberCount, 3);
  assert.equal(summary.memberCount, 5);
  assert.equal(summary.rewardText, "1등 러닝화");
  // 상위 팀 — totalKm 내림차순 상위 3개만
  assert.deepEqual(summary.topTeams.map((t) => [t.name, t.totalKm, t.rank]), [
    ["B팀", 73.4, 1],
    ["A팀", 50, 2],
    ["C팀", 0, null],
  ]);
  // 상위 개인 — km 0 제외, 최대 3명
  assert.deepEqual(summary.topIndividuals.map((m) => [m.name, m.totalKm, m.teamName]), [
    ["홍길동", 50, "A팀"],
    ["김러너", 40, "B팀"],
    ["이페이스", 33.4, "B팀"],
  ]);
  // JSON 직렬화 가능 · 원본 불변
  assert.deepEqual(JSON.parse(JSON.stringify(summary)), summary);
  assert.equal(board.teams[0].name, "B팀");
  // 개인전 · 보상 없음
  const individual = eventLib.summarizeRoomEvent({ ...board, mode: "individual", rewardText: null, teams: [] });
  assert.equal(individual.mode, "individual");
  assert.equal(individual.rewardText, null);
  assert.deepEqual(individual.topTeams, []);
});

/* -------------------------------------------------------------------------- */
/*  5. 월간 랭킹 Payload — 멤버별 sub3 실림                                        */
/* -------------------------------------------------------------------------- */

test("buildCrewMonthlyRankingPayload — sub3MemberIds 가 ranked · 출석 랭킹 멤버에 sub3 로 실린다 (SSR·API 파싱 공통)", () => {
  const payload = monthlyLib.buildCrewMonthlyRankingPayload({
    crewId: "crew-a",
    monthKey: "2027-01",
    currentMonthKey: "2027-01",
    members: [
      { id: "m1", name: "홍길동", avatarUrl: null, crewRole: "member" },
      { id: "m2", name: "김러너", avatarUrl: null, crewRole: "owner" },
      { id: "m3", name: "이주자", avatarUrl: null, crewRole: "member", sub3: true },
    ],
    mileageLogs: [
      { member_id: "m1", distance_km: 30, activity_date: "2027-01-01" },
      { member_id: "m2", distance_km: 20, activity_date: "2027-01-01" },
    ],
    attendanceRecords: [
      { crew_id: "crew-a", member_id: "m1", status: "attended", attended_date: "2027-01-01" },
      { crew_id: "crew-a", member_id: "m2", status: "attended", attended_date: "2027-01-01" },
      { crew_id: "crew-a", member_id: "m3", status: "attended", attended_date: "2027-01-01" },
    ],
    sub3MemberIds: ["m1", "ghost"],
  });
  const byId = Object.fromEntries(payload.ranked.map((m) => [m.id, m.sub3]));
  assert.deepEqual(byId, { m1: true, m2: false, m3: true }, "sub3MemberIds ∪ 시드의 sub3=true");
  // 출석 랭킹 멤버 객체에도 같은 sub3
  const attBy = Object.fromEntries(payload.attendanceRanking.map((e) => [e.member.id, e.member.sub3]));
  assert.equal(attBy.m1, true);
  assert.equal(attBy.m2, false);
  assert.equal(attBy.m3, true);
  // JSON 직렬화 가능
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), payload);

  // API 응답 파싱 — sub3=true 만 true 로 살리고 나머지는 false
  const parsed = monthlyLib.parseCrewMonthlyRankingApiResponse({
    ok: true,
    monthKey: "2027-01",
    prevMonth: "2026-12",
    nextMonth: "2027-02",
    currentMonthKey: "2027-01",
    ranked: [
      { id: "m1", name: "홍길동", monthlyKm: 30, runCount: 1, attendanceCount: 1, sub3: true },
      { id: "m2", name: "김러너", monthlyKm: 20, runCount: 1, attendanceCount: 1, sub3: "yes" },
    ],
    attendanceRanking: [],
    rankingPrizes: { mileage: null, attendance: null },
    rouletteEnabled: { mileage: false, attendance: false },
  });
  assert.equal(parsed.ranked[0].sub3, true);
  assert.equal(parsed.ranked[1].sub3, false, "문자열 'yes' 같은 느슨한 값은 false");
});

/* -------------------------------------------------------------------------- */
/*  6. 화면 구조 · i18n 회귀 방지                                                */
/* -------------------------------------------------------------------------- */

test("랭킹 캐러셀 — 무한 순환 트랙 · ‹ › 화살표 없음 · 스와이프 가드 · 탭 자동 정렬", () => {
  const src = read("components/ranking-carousel.tsx");
  assert.ok(src.includes("buildRoomCardTrack"));
  assert.ok(src.includes("resolveCardTrackSettle"));
  assert.ok(src.includes("nearestCardTrack"));
  assert.ok(src.includes("ROOM_SWIPE_IGNORE_ATTR"));
  // 2027-01-02 — 탭 줄 오른쪽 원형 ‹ › 화살표 버튼을 없앴다(탭 직접 클릭 + 좌우 무한 순환 스와이프는 그대로)
  assert.ok(!src.includes("ranking-carousel-prev"));
  assert.ok(!src.includes("ranking-carousel-next"));
  assert.ok(!src.includes("stepCardTarget"));
  assert.ok(!src.includes("rankingCarouselPrev"));
  // 화살표 자리를 비워 탭이 줄 전체 폭을 나눠 갖는다 (390px에서 3개 탭이 잘리지 않게)
  assert.ok(src.includes("flex-1"));
  // 바깥 메뉴 스와이프로 터치가 새지 않도록 네 터치 이벤트 모두 stopPropagation
  assert.ok(src.includes("onTouchStart={stopTouch}"));
  assert.ok(src.includes("onTouchMove={stopTouch}"));
  assert.ok(src.includes("onTouchEnd={stopTouch}"));
  assert.ok(src.includes("onTouchCancel={stopTouch}"));
  assert.ok(src.includes("e.stopPropagation()"));
  // 기존 testid 유지 + 새 순환용 속성
  for (const id of [
    'data-testid="ranking-carousel-wrap"',
    'data-testid="ranking-carousel-viewport"',
    'data-testid="ranking-carousel"',
    'data-testid="ranking-active-bar"',
    "ranking-tab-${slide.id}",
    "ranking-slide-${slide.id}",
  ]) {
    assert.ok(src.includes(id), `랭킹 캐러셀에 ${id} 가 있어야 한다`);
  }
  // 복제 칸 — inert · aria-hidden · data-clone, 복제 칸 안 testid/id 제거
  assert.ok(src.includes("inert={slot.isClone ? true : undefined}"));
  assert.ok(src.includes('data-clone="1"'));
  // 활성 탭 자동 가운데 정렬 (가로 스크롤 탭 줄)
  assert.ok(src.includes("tabStripRef"));
  assert.ok(src.includes("scrollTo({ left: Math.max(0, target), behavior: \"smooth\" })"));
  // 슬라이드 수가 2~4장으로 달라져도 grid-cols-2 고정이 아니다
  assert.ok(!src.includes("grid-cols-2"));
});

test("랭킹 패널 — 순서 결정 순수 함수 · 이벤트/Sub-3 슬라이드 카드 연결", () => {
  const src = read("components/crew-monthly-ranking-panel.tsx");
  assert.ok(src.includes("resolveRoomRankingSlideOrder({ hasActiveEvent: Boolean(activeEvent) })"));
  assert.ok(src.includes("activeEvent?: RoomEventSummary | null"));
  assert.ok(src.includes("<RoomEventCard"));
  assert.ok(src.includes("<Sub3BattleCard"));
  assert.ok(src.includes("<MileageRankingCard"));
  assert.ok(src.includes("<AttendanceRankingCard"));
  assert.ok(src.includes('data-active-event={activeEvent ? "true" : "false"}'));
  assert.ok(src.includes("id: \"event\""));
  assert.ok(src.includes("id: \"mileage\""));
  assert.ok(src.includes("id: \"attendance\""));
  assert.ok(src.includes("id: \"sub3\""));
  // 슬라이드가 4장이어도 세그먼트 탭을 임의로 2등분하지 않는다
  assert.ok(!src.includes("grid-cols-2"));
});

test("크루방 페이지 — 진행 중 이벤트 요약을 SSR 로 불러 랭킹 패널에 넘긴다", () => {
  const page = read("app/(site)/crews/[id]/(tabs)/room/page.tsx");
  assert.ok(page.includes("import { loadRoomActiveEvent } from \"@/lib/room-event-server\""));
  assert.ok(page.includes("loadRoomActiveEvent(crew.id)"));
  assert.ok(page.includes("activeEvent={activeEvent}"));
  // ranking(크루방 홈) 분기 안에서만 호출
  const rankingAt = page.indexOf('if (activeTab === "ranking")');
  const mileageAt = page.indexOf('if (activeTab === "mileage")');
  const loadAt = page.indexOf("loadRoomActiveEvent(crew.id)");
  assert.ok(rankingAt >= 0 && loadAt > rankingAt && loadAt < mileageAt);
});

test("크루 카드 접힘 — 기본 접힘(요약 바) · 펼치기/접기 토글 · grid-rows 전환 · 접힌 동안 inert", () => {
  const collapsible = read("components/room-header-collapsible.tsx");
  assert.ok(collapsible.includes("useState(defaultExpanded)"));
  assert.ok(collapsible.includes('data-testid="room-header-toggle"'));
  assert.ok(collapsible.includes('data-testid="room-header-full"'));
  assert.ok(collapsible.includes("grid-rows-[1fr]"));
  assert.ok(collapsible.includes("grid-rows-[0fr]"));
  assert.ok(collapsible.includes("inert={open ? undefined : true}"));
  assert.ok(collapsible.includes("aria-expanded={open}"));
  assert.ok(collapsible.includes("aria-controls={panelId}"));
  assert.ok(collapsible.includes("rh.collapseExpand"));
  assert.ok(collapsible.includes("rh.collapseFold"));
  assert.ok(collapsible.includes("rh.nextRegularRun"));
  assert.ok(collapsible.includes("rh.memberCountUnit"));
  assert.ok(collapsible.includes("showMemberCount"));

  const header = read("components/room-unified-header.tsx");
  assert.ok(header.includes('import { RoomHeaderCollapsible } from "@/components/room-header-collapsible"'));
  assert.ok(header.includes("<RoomHeaderCollapsible"));
  assert.ok(header.includes("defaultExpanded={defaultExpanded}"));
  assert.ok(header.includes("defaultExpanded = false"), "기본값은 접힘");
  assert.ok(header.includes("nextRun={run ? { ddayLabel: run.ddayLabel, dateLabel: `${run.weekdayLabel} ${run.dateShort}` } : null}"));
  assert.ok(header.includes("emblemVisualId={emblemDisplay.visualId}"));
  // 전체 카드 본문은 그대로 유지(기존 testid·구성요소)
  assert.ok(header.includes('data-testid="room-unified-header"'));
  assert.ok(header.includes("<RoomHeroCardSlider"));
  assert.ok(header.includes("</RoomHeaderCollapsible>"));

  // QA 미리보기·E2E 는 기존처럼 펼친 상태로 시작
  const preview = read("app/(site)/preview/room-swipe/page.tsx");
  assert.ok(preview.includes("await RoomUnifiedHeader("));
  assert.ok(preview.includes("defaultExpanded: true"));
});

test("Sub-3 · 이벤트 카드 — 가짜 수치 없이 실제 요약/랭킹 데이터만 그리고 링크·testid 를 갖춘다", () => {
  const cards = read("components/crew-ranking-extra-cards.tsx");
  assert.ok(cards.includes("buildSub3Battle(members)"));
  assert.ok(cards.includes('data-testid="ranking-card-sub3"'));
  assert.ok(cards.includes('data-testid="sub3-battle-versus"'));
  assert.ok(cards.includes('data-testid="sub3-battle-bar"'));
  assert.ok(cards.includes('data-testid="sub3-battle-empty"'));
  assert.ok(cards.includes('data-testid="sub3-leader"'));
  assert.ok(cards.includes('data-testid="ranking-card-event"'));
  assert.ok(cards.includes('data-testid="ranking-event-link"'));
  assert.ok(cards.includes("href={`/crews/${crewId}/challenge`}"));
  assert.ok(cards.includes('data-testid="ranking-event-versus"'));
  assert.ok(cards.includes('data-testid="ranking-event-top"'));
  // 이름 하드코딩 · VDOT 문구 없음
  assert.ok(!cards.includes("VDOT"));
  assert.ok(!cards.includes("이교직"));
});

test("로더 — 월간 랭킹 로더는 공식 풀코스 기록으로 Sub-3 를 판정하고 이벤트 로더는 진행 중일 때만 무거운 집계를 읽는다", () => {
  const rankingLoader = read("lib/crew-monthly-ranking-server.ts");
  assert.ok(rankingLoader.includes("collectSub3MemberIds"));
  assert.ok(rankingLoader.includes('from("crew_official_records")'));
  assert.ok(rankingLoader.includes("sub3MemberIds,"));

  const eventLoader = read("lib/room-event-server.ts");
  assert.ok(eventLoader.includes("pickRoomActiveChallenge(challenges, today)"));
  assert.ok(eventLoader.includes("if (!active) return null;"));
  assert.ok(eventLoader.indexOf("if (!active) return null;") < eventLoader.indexOf("getChallengeSourceLogs(crewId)"));
  assert.ok(eventLoader.includes("buildChallengeBoard("));
  assert.ok(eventLoader.includes("summarizeRoomEvent(board)"));
});

test("i18n — 새 문구 키가 ko/en 양쪽에 모두 있고 빈 값이 없다 (영문에 한글 없음)", () => {
  const rpKeys = ["slideEvent", "slideSub3", "rankingCarouselAria", "rankingCarouselPrev", "rankingCarouselNext"];
  const rhKeys = ["collapseExpand", "collapseFold", "collapseAriaExpand", "collapseAriaFold", "noRegularRun"];
  const rcKeys = [
    "sub3NameSub3",
    "sub3NameCrew",
    "sub3Tie",
    "sub3Leads",
    "sub3LeadDiff",
    "sub3MemberCount",
    "sub3Total",
    "sub3ShareAria",
    "sub3ShareSub3",
    "sub3ShareCrew",
    "sub3EmptyTitle",
    "sub3EmptyBody",
    "sub3EmptyCrewTitle",
    "sub3NoKm",
    "sub3Footnote",
    "sub3BarHint",
    "eventBadge",
    "eventModeTeam",
    "eventModeIndividual",
    "eventPeriod",
    "eventTotalKm",
    "eventParticipants",
    "eventParticipantsValue",
    "eventLeading",
    "eventTied",
    "eventNoRecords",
    "eventMore",
    "eventBarHint",
  ];
  const groups = [
    ["crewRoomPage", rpKeys],
    ["roomHeader", rhKeys],
    ["crewRanking", rcKeys],
  ];
  const hangul = /[\u3131-\u318e\uac00-\ud7a3]/;
  for (const [ns, keys] of groups) {
    const ko = messages.KO[ns];
    const en = messages.EN[ns];
    for (const key of keys) {
      assert.equal(typeof ko[key], "string", `KO.${ns}.${key}`);
      assert.ok(ko[key].trim().length > 0, `KO.${ns}.${key} 비어 있음`);
      assert.equal(typeof en[key], "string", `EN.${ns}.${key}`);
      assert.ok(en[key].trim().length > 0, `EN.${ns}.${key} 비어 있음`);
      assert.ok(!hangul.test(en[key]), `EN.${ns}.${key} 에 한글이 남음: ${en[key]}`);
      const koPh = (ko[key].match(/\{[a-z0-9]+\}/gi) ?? []).sort();
      const enPh = (en[key].match(/\{[a-z0-9]+\}/gi) ?? []).sort();
      assert.deepEqual(enPh, koPh, `EN.${ns}.${key} 자리표시자가 KO 와 다름`);
    }
    // ko/en 키 집합 완전 일치(누락 0)
    assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort(), `${ns} ko/en 키 정렬`);
  }
  assert.equal(messages.formatMessage(messages.KO.crewRoomPage.slideSub3), "Sub-3 vs 크루원");
  assert.equal(messages.formatMessage(messages.KO.crewRanking.sub3Leads, { team: "Sub-3 주자" }), "Sub-3 주자 리드 중");
  assert.equal(messages.formatMessage(messages.KO.crewRanking.eventParticipantsValue, { active: 3, total: 5 }), "3/5명");
  assert.equal(messages.formatMessage(messages.KO.roomHeader.memberCountUnit, {}), "크루원");
});
