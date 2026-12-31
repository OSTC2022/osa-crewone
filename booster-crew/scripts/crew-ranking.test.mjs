/**
 * lib/crew-ranking.ts 단위 테스트 — 크루방 메인 마일리지·출석 랭킹 카드 + 이달의 상품 순수 로직
 *   실행: node --test scripts/crew-ranking.test.mjs   (booster-crew 폴더에서)
 *
 *  · 출석 집계: 이 크루(crew_id) · 승인 크루원 · 기간 내 · attended 만 — 타 크루·기간 밖·비승인 기록 제외(크루 격리)
 *  · 출석 랭킹: 출석 1회 이상만 · 출석 횟수 ↓ · 동점은 km ↓·달린 횟수 ↓·이름 가나다 → 공동 순위(1, 2, 2, 4)
 *  · 마일리지 랭킹: 기존 정렬 기준 그대로 (km ↓ · 달린 횟수 ↓ · 출석 ↓ · 이름 가나다) · 원본 불변
 *  · 상품 저장 검증: kind · 빈 값(삭제) · 100자 상한 · 공백 정리 · 잘못된 저장값 안전 정규화
 *  · 크루별 키: crew_ranking_prizes:<crewId> — 크루가 다르면 키가 달라 서로 섞이지 않는다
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

const lib = await import("../lib/crew-ranking.ts");

const CREW_A = "aaaaaaaa-1111-4111-8111-111111111111";
const CREW_B = "bbbbbbbb-2222-4222-8222-222222222222";

function member(over = {}) {
  return {
    id: "m1",
    name: "가나다",
    avatarUrl: null,
    avatarFrame: null,
    crewRole: "member",
    monthlyKm: 0,
    runCount: 0,
    attendanceCount: 0,
    garminConnected: false,
    ...over,
  };
}

function rec(over = {}) {
  return {
    crew_id: CREW_A,
    member_id: "m1",
    status: "attended",
    attended_date: "2026-12-05",
    ...over,
  };
}

/* ------------------------------------------------------------------ */
/*  출석 집계 — 크루 격리                                               */
/* ------------------------------------------------------------------ */

test("aggregateCrewAttendance — 이 크루 · attended · 기간 내 · 승인 크루원 기록만 센다", () => {
  const counts = lib.aggregateCrewAttendance(
    [
      rec({ member_id: "m1", attended_date: "2026-12-01" }),
      rec({ member_id: "m1", attended_date: "2026-12-31" }),
      rec({ member_id: "m2", attended_date: "2026-12-15" }),
      // 제외 대상 ① 다른 크루 기록 (크루 격리)
      rec({ crew_id: CREW_B, member_id: "m1", attended_date: "2026-12-10" }),
      // 제외 대상 ② 이 크루 목록에 없는 회원(타 크루원)
      rec({ member_id: "outsider", attended_date: "2026-12-10" }),
      // 제외 대상 ③ 불참(absent) 기록
      rec({ member_id: "m2", status: "absent", attended_date: "2026-12-16" }),
      // 제외 대상 ④ 기간 밖 (11월·1월)
      rec({ member_id: "m2", attended_date: "2026-11-30" }),
      rec({ member_id: "m2", attended_date: "2027-01-01" }),
      // 제외 대상 ⑤ crew_id 누락
      rec({ crew_id: null, member_id: "m1", attended_date: "2026-12-10" }),
    ],
    { crewId: CREW_A, memberIds: ["m1", "m2"], start: "2026-12-01", end: "2026-12-31" },
  );
  assert.equal(counts.get("m1"), 2);
  assert.equal(counts.get("m2"), 1);
  assert.equal(counts.get("outsider"), undefined);
  assert.equal(counts.size, 2);
});

test("aggregateCrewAttendance — 다른 크루의 같은 회원 기록도 이 크루 집계에 섞이지 않는다 (다중 크루 격리)", () => {
  const records = [
    rec({ crew_id: CREW_A, member_id: "m1", attended_date: "2026-12-02" }),
    rec({ crew_id: CREW_B, member_id: "m1", attended_date: "2026-12-03" }),
    rec({ crew_id: CREW_B, member_id: "m1", attended_date: "2026-12-04" }),
  ];
  const a = lib.aggregateCrewAttendance(records, {
    crewId: CREW_A,
    memberIds: ["m1"],
    start: "2026-12-01",
    end: "2026-12-31",
  });
  const b = lib.aggregateCrewAttendance(records, {
    crewId: CREW_B,
    memberIds: ["m1"],
    start: "2026-12-01",
    end: "2026-12-31",
  });
  assert.equal(a.get("m1"), 1);
  assert.equal(b.get("m1"), 2);
});

test("aggregateCrewAttendance — crewId 없음 · 빈 기록 · 날짜 형식(시간 포함) 안전 처리", () => {
  assert.equal(
    lib.aggregateCrewAttendance([rec()], { crewId: "", memberIds: ["m1"], start: "2026-12-01", end: "2026-12-31" }).size,
    0,
  );
  assert.equal(
    lib.aggregateCrewAttendance([], { crewId: CREW_A, memberIds: ["m1"], start: "2026-12-01", end: "2026-12-31" }).size,
    0,
  );
  const counts = lib.aggregateCrewAttendance(
    [rec({ attended_date: "2026-12-10T09:30:00+09:00" })],
    { crewId: CREW_A, memberIds: ["m1"], start: "2026-12-01", end: "2026-12-31" },
  );
  assert.equal(counts.get("m1"), 1);
});

/* ------------------------------------------------------------------ */
/*  출석 랭킹 — 정렬 · 동점 · 공동 순위                                 */
/* ------------------------------------------------------------------ */

test("rankAttendanceMembers — 출석 0회는 제외하고 출석 횟수 내림차순으로 정렬한다", () => {
  const ranked = lib.rankAttendanceMembers([
    member({ id: "a", name: "가", attendanceCount: 0, monthlyKm: 99 }),
    member({ id: "b", name: "나", attendanceCount: 2, monthlyKm: 10 }),
    member({ id: "c", name: "다", attendanceCount: 5, monthlyKm: 1 }),
    member({ id: "d", name: "라", attendanceCount: 1, monthlyKm: 3 }),
  ]);
  assert.deepEqual(
    ranked.map((r) => [r.member.id, r.rank, r.attendanceCount]),
    [
      ["c", 1, 5],
      ["b", 2, 2],
      ["d", 3, 1],
    ],
  );
});

test("rankAttendanceMembers — 동점은 월간 km ↓ · 달린 횟수 ↓ · 이름 가나다 순, 같은 출석 횟수는 공동 순위(1, 2, 2, 4)", () => {
  const ranked = lib.rankAttendanceMembers([
    member({ id: "kim", name: "김철수", attendanceCount: 3, monthlyKm: 20, runCount: 4 }),
    member({ id: "lee", name: "이영희", attendanceCount: 3, monthlyKm: 20, runCount: 5 }),
    member({ id: "park", name: "박민수", attendanceCount: 3, monthlyKm: 35, runCount: 1 }),
    member({ id: "choi", name: "최고수", attendanceCount: 6, monthlyKm: 5, runCount: 1 }),
    member({ id: "han", name: "한별", attendanceCount: 1, monthlyKm: 100, runCount: 10 }),
  ]);
  assert.deepEqual(
    ranked.map((r) => [r.member.id, r.rank, r.attendanceCount]),
    [
      ["choi", 1, 6],
      ["park", 2, 3],
      ["lee", 2, 3], // 동점 3회 — km 20·달린 횟수 5 → 김철수보다 앞
      ["kim", 2, 3],
      ["han", 5, 1], // 공동 2위가 3명이라 다음은 5위 (competition ranking)
    ],
  );
});

test("rankAttendanceMembers — 이름이 같으면 원래 순서를 유지(안정 정렬)하고 원본 배열을 바꾸지 않는다", () => {
  const input = [
    member({ id: "x", name: "동명", attendanceCount: 2 }),
    member({ id: "y", name: "동명", attendanceCount: 2 }),
  ];
  const snapshot = input.map((m) => m.id);
  const ranked = lib.rankAttendanceMembers(input);
  assert.deepEqual(
    ranked.map((r) => [r.member.id, r.rank]),
    [
      ["x", 1],
      ["y", 1],
    ],
  );
  assert.deepEqual(
    input.map((m) => m.id),
    snapshot,
  );
});

test("rankAttendanceMembers — 출석 기록이 없으면 빈 배열 (빈 상태 안내용)", () => {
  assert.deepEqual(
    lib.rankAttendanceMembers([member({ attendanceCount: 0 }), member({ id: "m2", attendanceCount: 0 })]),
    [],
  );
  assert.deepEqual(lib.rankAttendanceMembers([]), []);
});

/* ------------------------------------------------------------------ */
/*  마일리지 랭킹 정렬                                                 */
/* ------------------------------------------------------------------ */

test("sortMileageRanking — km ↓ · 달린 횟수 ↓ · 출석 ↓ · 이름 가나다 (기존 기준 유지) · 원본 불변", () => {
  const input = [
    member({ id: "a", name: "나", monthlyKm: 12.5, runCount: 2, attendanceCount: 1 }),
    member({ id: "b", name: "가", monthlyKm: 12.5, runCount: 2, attendanceCount: 1 }),
    member({ id: "c", name: "다", monthlyKm: 12.5, runCount: 3, attendanceCount: 0 }),
    member({ id: "d", name: "라", monthlyKm: 30, runCount: 1, attendanceCount: 0 }),
  ];
  const ranked = lib.sortMileageRanking(input);
  assert.deepEqual(
    ranked.map((m) => m.id),
    ["d", "c", "b", "a"],
  );
  assert.deepEqual(
    input.map((m) => m.id),
    ["a", "b", "c", "d"],
  );
});

/* ------------------------------------------------------------------ */
/*  상품 저장 검증 · 정규화                                             */
/* ------------------------------------------------------------------ */

test("validateRankingPrizeInput — 올바른 상품 문구는 공백을 정리해 통과한다", () => {
  const res = lib.validateRankingPrizeInput("mileage", "  1등 스타벅스 아메리카노 2잔\n · 월 10회 이상 러닝 양말  ");
  assert.equal(res.ok, true);
  assert.equal(res.kind, "mileage");
  assert.equal(res.text, "1등 스타벅스 아메리카노 2잔 · 월 10회 이상 러닝 양말");

  const att = lib.validateRankingPrizeInput("attendance", "월 8회 이상 출석 시 러닝 양말");
  assert.equal(att.ok, true);
  assert.equal(att.kind, "attendance");
});

test("validateRankingPrizeInput — 빈 값·공백·null 은 삭제(null) 로 통과한다", () => {
  for (const input of ["", "   ", " \n\t ", null, undefined]) {
    const res = lib.validateRankingPrizeInput("attendance", input);
    assert.equal(res.ok, true);
    assert.equal(res.text, null);
  }
});

test("validateRankingPrizeInput — 잘못된 입력은 한국어 안내와 함께 거절한다", () => {
  const cases = [
    ["prize", "선물", /상품 종류/],
    [null, "선물", /상품 종류/],
    ["mileage", 123, /상품 문구를 확인해 주세요/],
    ["mileage", { text: "x" }, /상품 문구를 확인해 주세요/],
    ["mileage", ["a"], /상품 문구를 확인해 주세요/],
    ["mileage", "가".repeat(lib.RANKING_PRIZE_MAX_LEN + 1), /100자 이내/],
  ];
  for (const [kind, text, pattern] of cases) {
    const res = lib.validateRankingPrizeInput(kind, text);
    assert.equal(res.ok, false);
    assert.match(res.error, pattern);
  }
  // 정확히 100자는 통과
  const ok = lib.validateRankingPrizeInput("mileage", "가".repeat(lib.RANKING_PRIZE_MAX_LEN));
  assert.equal(ok.ok, true);
  assert.equal(ok.text.length, lib.RANKING_PRIZE_MAX_LEN);
});

test("parseCrewRankingPrizes — 어떤 저장값이 와도 throw 없이 정규화한다", () => {
  assert.deepEqual(lib.parseCrewRankingPrizes({ mileage: " 스타벅스 2잔 ", attendance: "러닝 양말" }), {
    mileage: "스타벅스 2잔",
    attendance: "러닝 양말",
  });
  // JSON 문자열도 허용
  assert.deepEqual(lib.parseCrewRankingPrizes('{"mileage":"아메리카노","attendance":null}'), {
    mileage: "아메리카노",
    attendance: null,
  });
  // 한쪽이 비었거나 이상하면 그쪽만 null
  assert.deepEqual(lib.parseCrewRankingPrizes({ mileage: 5, attendance: "양말" }), {
    mileage: null,
    attendance: "양말",
  });
  // 빈 값 · 배열 · 깨진 JSON · null → 빈 상품
  for (const bad of [null, undefined, "", "{", "[]", [], 42, "text"]) {
    assert.deepEqual(lib.parseCrewRankingPrizes(bad), { mileage: null, attendance: null });
  }
  // 너무 긴 값은 최대 길이로 자른다
  const long = lib.parseCrewRankingPrizes({ mileage: "가".repeat(150), attendance: null });
  assert.equal(long.mileage.length, lib.RANKING_PRIZE_MAX_LEN);
});

test("applyRankingPrize — 한쪽 상품만 바꾸고 반대쪽은 유지한다 (원본 불변)", () => {
  const base = { mileage: "아메리카노", attendance: "양말" };
  const next = lib.applyRankingPrize(base, "mileage", "마라톤 신발");
  assert.deepEqual(next, { mileage: "마라톤 신발", attendance: "양말" });
  assert.deepEqual(base, { mileage: "아메리카노", attendance: "양말" });
  // 출석 상품 삭제(null) — 마일리지 상품은 그대로
  assert.deepEqual(lib.applyRankingPrize(base, "attendance", null), { mileage: "아메리카노", attendance: null });
  assert.deepEqual(lib.crewRankingPrizesValue({ mileage: "  a  b ", attendance: "" }), {
    mileage: "a b",
    attendance: null,
  });
});

/* ------------------------------------------------------------------ */
/*  크루별 독립 저장 키                                                 */
/* ------------------------------------------------------------------ */

test("rankingPrizeSettingKey — 크루마다 다른 키(크루 격리) · 접두사 · 공백 정리", () => {
  const a = lib.rankingPrizeSettingKey(CREW_A);
  const b = lib.rankingPrizeSettingKey(CREW_B);
  assert.equal(a, `${lib.RANKING_PRIZE_SETTING_KEY_PREFIX}${CREW_A}`);
  assert.notEqual(a, b);
  assert.equal(lib.rankingPrizeSettingKey(`  ${CREW_A}  `), a);
  assert.equal(lib.isRankingKind("mileage"), true);
  assert.equal(lib.isRankingKind("attendance"), true);
  assert.equal(lib.isRankingKind("other"), false);
});
