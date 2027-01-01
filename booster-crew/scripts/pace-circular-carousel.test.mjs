/**
 * 크루원 트레이닝 랩(/pace) 상단 4장 무한 순환 슬라이드 단위 테스트
 *   실행: node --test scripts/pace-circular-carousel.test.mjs   (booster-crew 폴더에서)
 *
 *  · 순환 인덱스 계산 — wrapIndex(0, -1, 4) === 3, wrapIndex(3, +1, 4) === 0
 *  · 클론 트랙 [clone(4), 1, 2, 3, 4, clone(1)] — 정지 시 실제 칸으로 seamless 점프
 *  · 1~4번 슬라이드 순서 (주간 스케줄·예상 기록 → 최근 러닝 분석 → 훈련 페이스 존 → 심박·LT 존)
 *  · 주간 스케줄은 러닝 전용 — 근력·보강운동(strength) 미노출
 *  · 미설정 안내 조건 — 플랜 없음(empty) / 시작 전(upcoming) / 공개 전(locked) / VDOT 없음(안내)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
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

const carousel = await import("../lib/pace-top-carousel.ts");
const weeklyLib = await import("../lib/pace-weekly-schedule.ts");

const {
  PACE_TOP_SLIDE_IDS,
  PACE_TOP_SLIDE_COUNT,
  wrapIndex,
  buildPaceTopTrack,
  realIndexToTrackIndex,
  trackIndexToRealIndex,
  resolveTrackSettle,
  nearestTrackIndex,
  stepSlideIndex,
  stepTargetTrack,
  getPaceTopMessages,
} = carousel;
const { buildPaceWeeklySchedule } = weeklyLib;

const read = (rel) => readFileSync(path.join(root, rel), "utf8");

function day(date, weekday, kind, extra = {}) {
  return {
    date,
    weekday,
    kind,
    kindLabel: kind,
    isKey: false,
    isRace: kind === "race",
    title: "이지런 8km",
    main: [],
    paceText: null,
    hrText: null,
    distanceKm: 8,
    durationMin: 50,
    note: null,
    strength: null,
    ...extra,
  };
}

function makePlan(overrides = {}) {
  const week1Days = [
    day("2026-12-28", "월", "easy", { title: "이지런 8km" }),
    day("2026-12-29", "화", "interval", { title: "인터벌 400m × 8", isKey: true, distanceKm: 10 }),
    day("2026-12-30", "수", "rest", { title: "휴식", distanceKm: 0, durationMin: 0 }),
    day("2026-12-31", "목", "tempo", { title: "템포런", isKey: true, distanceKm: 9 }),
    day("2027-01-01", "금", "easy", { title: "이지런 6km", distanceKm: 6 }),
    day("2027-01-02", "토", "recovery", { title: "회복 조깅 5km", distanceKm: 5 }),
    day("2027-01-03", "일", "long", { title: "LSD 18.5km (후반 빌드업)", isKey: true, distanceKm: 18.5 }),
  ];
  const week2Days = Array.from({ length: 7 }, (_, i) =>
    day(`2027-01-0${4 + i}`, "월화수목금토일"[i], "easy", { title: "비공개 세션", distanceKm: 7 }),
  );
  return {
    id: "plan-1",
    title: "서브3 풀 마라톤 9주",
    goalEvent: "full",
    goalTimeSec: 3 * 3600,
    weeks: 9,
    startDate: "2026-12-28",
    raceDate: "2027-03-01",
    completedDates: ["2026-12-28"],
    progress: { done: 1, total: 64, percent: 2 },
    today: "2027-01-01",
    phase: "ongoing",
    ddayLabel: "D-59",
    startDdayLabel: null,
    assignedAt: "2026-12-20T00:00:00Z",
    updatedAt: "2026-12-20T00:00:00Z",
    deliveryMode: "weekly",
    totalWeeks: 9,
    releasedUntilWeek: 1,
    nextLockedWeek: 2,
    lockedWeeksCount: 8,
    nextReleaseAtMs: Date.parse("2027-01-02T09:00:00Z"),
    weekNotes: {},
    feedbackByWeek: {},
    raceSetup: {},
    strengthIncluded: false,
    eliteStrengthMode: false,
    plan: {
      weeks: [
        {
          index: 1,
          phase: "base",
          phaseName: "베이스",
          phaseWeek: 1,
          phaseWeeks: 4,
          isDeload: false,
          isRaceWeek: false,
          startDate: "2026-12-28",
          endDate: "2027-01-03",
          theme: "적응",
          focus: "유산소",
          totalKm: 64.5,
          trainingKm: 64.5,
          keySession: "인터벌",
          weightKg: 70,
          vdot: 48,
          days: week1Days,
        },
        {
          index: 2,
          phase: "base",
          phaseName: "베이스",
          phaseWeek: 2,
          phaseWeeks: 4,
          isDeload: false,
          isRaceWeek: false,
          startDate: "2027-01-04",
          endDate: "2027-01-10",
          theme: "적응 2",
          focus: "유산소",
          totalKm: 49,
          trainingKm: 49,
          keySession: "템포",
          weightKg: 70,
          vdot: 48,
          days: week2Days,
        },
      ],
    },
    ...overrides,
  };
}

/* ── ① 순환 인덱스 계산 ─────────────────────────────────────────── */

test("wrapIndex — 1 ↔ 4 양방향 순환 (음수·범위 초과도 자연스럽게 wrap)", () => {
  assert.equal(wrapIndex(0, -1, 4), 3, "1번에서 왼쪽(이전) → 4번");
  assert.equal(wrapIndex(3, 1, 4), 0, "4번에서 오른쪽(다음) → 1번");
  assert.equal(wrapIndex(1, -1, 4), 0);
  assert.equal(wrapIndex(2, 1, 4), 3);
  assert.equal(wrapIndex(0, -4, 4), 0);
  assert.equal(wrapIndex(3, 5, 4), 0);
  assert.equal(wrapIndex(2, -6, 4), 0);
  // 기본 count = 4
  assert.equal(wrapIndex(0, -1), 3);
  assert.equal(wrapIndex(3, 1), 0);
  // 잘못된 count 는 0
  assert.equal(wrapIndex(0, 1, 0), 0);
});

test("stepSlideIndex — 버튼·키보드 한 칸 이동도 1 ↔ 4 로 순환한다", () => {
  assert.equal(stepSlideIndex(0, -1, 4), 3);
  assert.equal(stepSlideIndex(3, 1, 4), 0);
  assert.equal(stepSlideIndex(0, 1, 4), 1);
  assert.equal(stepSlideIndex(3, -1, 4), 2);
});

/* ── ② 클론 트랙 [clone(4), 1, 2, 3, 4, clone(1)] ──────────────── */

test("buildPaceTopTrack(4) — [clone(4), 1, 2, 3, 4, clone(1)] 6칸", () => {
  const track = buildPaceTopTrack(4);
  assert.equal(track.length, 6);
  assert.deepEqual(
    track.map((s) => s.realIndex),
    [3, 0, 1, 2, 3, 0],
  );
  assert.deepEqual(
    track.map((s) => s.isClone),
    [true, false, false, false, false, true],
  );
  assert.equal(new Set(track.map((s) => s.key)).size, 6, "트랙 키는 모두 달라야 한다");
});

test("트랙 인덱스 ↔ 실제 슬라이드 인덱스 변환", () => {
  assert.equal(realIndexToTrackIndex(0, 4), 1, "1번 슬라이드는 트랙 1번 칸");
  assert.equal(realIndexToTrackIndex(3, 4), 4, "4번 슬라이드는 트랙 4번 칸");
  assert.equal(trackIndexToRealIndex(0, 4), 3, "트랙 0번 칸은 clone(4)");
  assert.equal(trackIndexToRealIndex(1, 4), 0);
  assert.equal(trackIndexToRealIndex(4, 4), 3);
  assert.equal(trackIndexToRealIndex(5, 4), 0, "트랙 5번 칸은 clone(1)");
});

test("resolveTrackSettle — clone 칸에 멈추면 실제 칸으로 즉시 점프(seamless wrap)", () => {
  // 1번에서 오른쪽 스와이프 → clone(4)(0번 칸) → 실제 4번(4번 칸)으로 점프
  assert.deepEqual(resolveTrackSettle(0, 4), { activeReal: 3, jumpToTrack: 4 });
  // 4번에서 왼쪽 스와이프 → clone(1)(5번 칸) → 실제 1번(1번 칸)으로 점프
  assert.deepEqual(resolveTrackSettle(5, 4), { activeReal: 0, jumpToTrack: 1 });
  // 실제 칸이면 점프 없음
  assert.deepEqual(resolveTrackSettle(1, 4), { activeReal: 0, jumpToTrack: null });
  assert.deepEqual(resolveTrackSettle(2, 4), { activeReal: 1, jumpToTrack: null });
  assert.deepEqual(resolveTrackSettle(3, 4), { activeReal: 2, jumpToTrack: null });
  assert.deepEqual(resolveTrackSettle(4, 4), { activeReal: 3, jumpToTrack: null });
});

test("‹ › 버튼 — 1번에서 ‹ 는 clone(4) 칸으로, 4번에서 › 는 clone(1) 칸으로 넘긴다", () => {
  assert.deepEqual(stepTargetTrack(0, -1, 4), { targetReal: 3, targetTrack: 0 });
  assert.deepEqual(stepTargetTrack(3, 1, 4), { targetReal: 0, targetTrack: 5 });
  assert.deepEqual(stepTargetTrack(0, 1, 4), { targetReal: 1, targetTrack: 2 });
  assert.deepEqual(stepTargetTrack(1, -1, 4), { targetReal: 0, targetTrack: 1 });
  assert.deepEqual(stepTargetTrack(3, -1, 4), { targetReal: 2, targetTrack: 3 });
  assert.deepEqual(stepTargetTrack(2, 1, 4), { targetReal: 3, targetTrack: 4 });
});

test("nearestTrackIndex — scrollLeft 를 가장 가까운 트랙 칸으로 스냅 계산", () => {
  const w = 358;
  assert.equal(nearestTrackIndex(0, w, 4), 0);
  assert.equal(nearestTrackIndex(w * 0.4, w, 4), 0);
  assert.equal(nearestTrackIndex(w * 0.6, w, 4), 1);
  assert.equal(nearestTrackIndex(w, w, 4), 1);
  assert.equal(nearestTrackIndex(w * 4.1, w, 4), 4);
  assert.equal(nearestTrackIndex(w * 5, w, 4), 5);
  assert.equal(nearestTrackIndex(w * 9, w, 4), 5, "최대 트랙(5)을 넘지 않는다");
  assert.equal(nearestTrackIndex(120, 0, 4), 0, "폭이 0이면 안전하게 0");
});

/* ── ③ 1~4번 슬라이드 순서 ──────────────────────────────────────── */

test("슬라이드 순서 — ① 주간 스케줄·예상 기록 → ② 최근 러닝 분석 → ③ 훈련 페이스 존 → ④ 심박·LT 존", () => {
  assert.equal(PACE_TOP_SLIDE_COUNT, 4);
  assert.deepEqual([...PACE_TOP_SLIDE_IDS], ["weekly", "recent-run", "pace-zones", "hr-lt"]);

  const view = read("components/vdot-detail-view.tsx");
  const order = ['id: "weekly"', 'id: "recent-run"', 'id: "pace-zones"', 'id: "hr-lt"'].map((needle) =>
    view.indexOf(needle),
  );
  assert.ok(order.every((i) => i >= 0), "4장 슬라이드 id 가 모두 있어야 한다");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "슬라이드 순서가 1→4 여야 한다");
  assert.ok(view.includes("<PaceTopCircularCarousel"), "상단에 순환 캐러셀을 렌더한다");
  assert.ok(view.includes("<PaceWeeklyScheduleCard"), "1번 슬라이드에 주간 스케줄 카드");
  // 1번 슬라이드(주간 스케줄)가 예상 완주 기록 카드보다 먼저 온다
  assert.ok(view.indexOf("<PaceWeeklyScheduleCard") < view.indexOf('data-testid="vdot-race-predictions"'));

  const cards = read("components/pace-top-slide-cards.tsx");
  const cardTests = ['data-testid="pace-top-weekly"', 'data-testid="pace-top-recent-run"', 'data-testid="pace-top-zones"', 'data-testid="pace-top-hr-lt"'];
  const cardPos = cardTests.map((needle) => cards.indexOf(needle));
  assert.ok(cardPos.every((i) => i >= 0), "4장 카드 컴포넌트가 모두 있어야 한다");
  assert.deepEqual([...cardPos].sort((a, b) => a - b), cardPos, "카드 정의 순서도 1→4");
});

test("캐러셀 — 클론 트랙·scrollend·정지 디바운스·이전/다음 버튼·1·2·3·4 점 인디케이터를 모두 쓴다", () => {
  const src = read("components/pace-top-circular-carousel.tsx");
  assert.ok(src.includes("buildPaceTopTrack"));
  assert.ok(src.includes("snap-x snap-mandatory"));
  assert.ok(src.includes('addEventListener("scrollend"'));
  assert.ok(src.includes("SCROLL_SETTLE_DELAY_MS"));
  assert.ok(src.includes('data-testid="pace-top-prev"'));
  assert.ok(src.includes('data-testid="pace-top-next"'));
  assert.ok(src.includes('data-testid={`pace-top-dot-${i + 1}`}'));
  assert.ok(src.includes("resolveTrackSettle"));
  assert.ok(src.includes("visibility: aligned"), "첫 정렬 전에는 복제 칸이 보이지 않게 숨긴다");
  // 복제 칸은 사본이므로 data-testid 를 제거해 같은 식별자가 두 번 생기지 않게 한다
  assert.ok(src.includes('[data-clone="1"] [data-testid]'));
  assert.ok(src.includes('removeAttribute("data-testid")'));
});

/* ── ④ 주간 스케줄 — 러닝 전용 (근력·보강운동 미포함) ──────────── */

test("buildPaceWeeklySchedule — 이번 주 월~일 7일 러닝 스케줄 · 오늘 표시 · 완료 표시", () => {
  const model = buildPaceWeeklySchedule({ plan: makePlan(), todayKst: "2027-01-01" });
  assert.equal(model.state, "schedule");
  assert.equal(model.weekIndex, 1);
  assert.equal(model.totalWeeks, 9);
  assert.equal(model.weekStart, "2026-12-28");
  assert.equal(model.weekEnd, "2027-01-03");
  assert.equal(model.days.length, 7);
  assert.deepEqual(
    model.days.map((d) => d.weekday),
    [0, 1, 2, 3, 4, 5, 6],
    "월요일(0) 시작 ~ 일요일(6)",
  );
  const fri = model.days.find((d) => d.date === "2027-01-01");
  assert.equal(fri.isToday, true);
  assert.equal(model.days.filter((d) => d.isToday).length, 1);
  assert.equal(model.days[0].isDone, true, "completedDates 완료 체크");
  assert.equal(model.doneCount, 1);
  assert.equal(model.weeklyKm, 64.5);

  const wed = model.days.find((d) => d.date === "2026-12-30");
  assert.equal(wed.isRest, true);
  assert.equal(wed.summary, "", "휴식일은 세션 요약 없음");
  const tue = model.days.find((d) => d.date === "2026-12-29");
  assert.equal(tue.isKey, true);
  assert.equal(tue.summary, "인터벌 400m × 8");
  assert.equal(tue.distanceLabel, "10km", "제목에 km 가 없으면 거리 라벨 보조");
  assert.equal(model.days[0].distanceLabel, null, "제목에 이미 8km 가 있으면 보조 라벨 없음");
});

test("주간 스케줄은 러닝 전용 — 근력·보강운동(strength)은 모델에 절대 담기지 않는다", () => {
  const plan = makePlan();
  // 원본 플랜에 근력·보강운동이 들어 있어도
  plan.plan.weeks[0].days[1].strength = "스쿼트 3세트 × 10 · 런지 20회";
  plan.plan.weeks[0].days[2].strength = "플랭크 3세트 · 힙쓰러스트";
  plan.strengthIncluded = true;

  const model = buildPaceWeeklySchedule({ plan, todayKst: "2027-01-01" });
  assert.equal(model.state, "schedule");
  const json = JSON.stringify(model);
  assert.ok(!json.includes("스쿼트"), "근력 운동 내용이 새면 안 된다");
  assert.ok(!json.includes("런지"));
  assert.ok(!json.includes("플랭크"));
  assert.ok(!json.includes('"strength"'), "모델에 strength 필드가 없어야 한다");
  for (const d of model.days) {
    assert.equal("strength" in d, false);
  }
  // 슬라이드 카드 컴포넌트도 strength 를 읽지 않는다
  const cards = read("components/pace-top-slide-cards.tsx");
  assert.ok(!cards.includes(".strength"));
});

/* ── ⑤ 공개 게이트 · 미설정 안내 조건 ───────────────────────────── */

test("미설정 — 플랜이 없으면(또는 비로그인 폴백 null) empty 안내 + 주간 스케줄 만들기 CTA", () => {
  assert.deepEqual(buildPaceWeeklySchedule({ plan: null, todayKst: "2027-01-01" }), { state: "empty" });
  assert.deepEqual(buildPaceWeeklySchedule({ plan: undefined, todayKst: "2027-01-01" }), { state: "empty" });

  const cards = read("components/pace-top-slide-cards.tsx");
  const view = read("components/vdot-detail-view.tsx");
  // 미설정 안내 카드 — 제목·힌트·[🗓 주간 러닝 스케줄 만들기] → /my-plan/create
  assert.ok(cards.includes('data-testid="pace-weekly-empty"'));
  assert.ok(cards.includes('href="/my-plan/create"'));
  assert.ok(cards.includes('data-testid="pace-weekly-create"'));
  assert.ok(cards.includes("t.weeklyEmptyTitle"));
  assert.ok(cards.includes("t.weeklyCreateCta"));
  // 플랜이 없으면 카드가 empty 상태를 그린다 (weeklySchedule 기본 null → empty)
  assert.ok(view.includes("weeklySchedule = null"));
  assert.ok(view.includes("<PaceWeeklyScheduleCard weekly={weeklySchedule} />"));
  // 예상 완주 기록이 없을 때(VDOT·PB 둘 다 없음) 안내 카드
  assert.ok(view.includes("hasGarminVdot || hasPbVdot"));
  assert.ok(view.includes('data-testid="vdot-race-predictions-empty"'));
  // ② 최근 러닝 기록 없음 · ③ VDOT 페이스 없음 안내
  assert.ok(cards.includes('data-testid="pace-recent-go-detail-empty"'));
  assert.ok(cards.includes("t.recentEmptyTitle"));
  assert.ok(cards.includes("t.zonesEmptyTitle"));
  assert.ok(cards.includes('data-testid="pace-zones-go-detail"'));
  // 한국어 기본 CTA 문구
  assert.match(getPaceTopMessages("ko").weeklyCreateCta, /주간 러닝 스케줄 만들기/);
  assert.match(getPaceTopMessages("en").weeklyCreateCta, /weekly running schedule/i);
});

test("플랜 시작 전 — upcoming (시작일 D-N 안내만, 미래 주차 세션은 노출하지 않는다)", () => {
  const model = buildPaceWeeklySchedule({ plan: makePlan(), todayKst: "2026-12-25" });
  assert.equal(model.state, "upcoming");
  assert.equal(model.startDate, "2026-12-28");
  assert.equal(model.daysUntilStart, 3);
  assert.ok(!JSON.stringify(model).includes("인터벌"), "시작 전에는 세션 내용을 노출하지 않는다");
});

test("공개 게이트 — 오늘 주차가 releasedUntilWeek 밖이면 locked (미공개 주차 제목·날짜 비노출)", () => {
  const plan = makePlan();
  // releasedUntilWeek=1 인데 오늘은 2주차(2027-01-05) — plan.weeks 에 2주차가 남아 있어도 노출 금지
  const locked = buildPaceWeeklySchedule({ plan, todayKst: "2027-01-05" });
  assert.equal(locked.state, "locked");
  assert.equal(locked.nextReleaseAtMs, plan.nextReleaseAtMs);
  const json = JSON.stringify(locked);
  assert.ok(!json.includes("비공개 세션"), "미공개 주차 세션이 새면 안 된다");
  assert.ok(!json.includes("2027-01-04"), "미공개 주차 날짜가 새면 안 된다");

  // 같은 상황에서 관리자는 전체 검수로 2주차를 볼 수 있다
  const admin = buildPaceWeeklySchedule({ plan, todayKst: "2027-01-05", isAdmin: true });
  assert.equal(admin.state, "schedule");
  assert.equal(admin.weekIndex, 2);

  // 066 토요일 18:00 KST 이후 다음 주 공개 — 서버가 공개 주차를 내려주면 schedule
  const released = makePlan({
    releasedUntilWeek: 2,
    plan: {
      weeks: [
        makePlan().plan.weeks[0],
        makePlan().plan.weeks[1],
      ],
    },
  });
  const nextWeek = buildPaceWeeklySchedule({ plan: released, todayKst: "2027-01-05" });
  assert.equal(nextWeek.state, "schedule");
  assert.equal(nextWeek.weekIndex, 2);
  assert.equal(nextWeek.days.length, 7);
});
