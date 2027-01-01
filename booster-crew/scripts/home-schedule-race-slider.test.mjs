/**
 * 크루원 /home 하단 「이번 주 훈련 스케줄 ↔ 최근 참가 대회」 슬라이드 단위 테스트
 *   실행: node --test scripts/home-schedule-race-slider.test.mjs   (booster-crew 폴더에서)
 *
 *  · lib/home-weekly-schedule.ts — 활성 플랜(MemberAssignedPlan)에서 오늘(KST)이 속한 공개 주차의
 *    월~일 7일 러닝 스케줄만 추리고, 플랜이 없으면 empty·시작 전이면 upcoming·미공개 주차면 locked 로만 내려준다.
 *  · 066 주간 공개 게이트(매주 토요일 18:00 KST) 100% 준수 —
 *      - 토 17:59 KST 잠김 / 토 18:00 KST 열림 / 월요일은 새 주차
 *      - 미공개 주차의 날짜·제목·거리·세션은 어떤 상태에서도 모델에 없다
 *  · 근력·보강운동(strength)은 모델에 담지 않는다 — 러닝 스케줄만
 *  · 가로 카드 스트립 컴포넌트 구성([주간 스케줄 가로 카드] → [대회 1] → [대회 2] → … · snap-x mandatory ·
 *    섹션 헤더 하나 · 탭 제거 · 점/카운터 인디케이터 · 기존 대회 카드·상세 모달 보존)와
 *    /home 페이지 연결, KO/EN 문구를 정적으로 검증한다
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
    return nextResolve(specifier, context);
  },
});

const ap = await import("../lib/assigned-training-plans.ts");
const tp = await import("../lib/training-planner.ts");
const hws = await import("../lib/home-weekly-schedule.ts");
const { KO, EN } = await import("../lib/i18n/messages.ts");

const ms = (iso) => Date.parse(iso);
const HANGUL = /[\uAC00-\uD7A3]/;

// 2026-12-28(월) 시작 4주 플랜 — 1주 12/28~1/3 · 2주 1/4~1/10 · 3주 1/11~1/17 · 4주 1/18~1/24
const PLAN = tp.buildTrainingPlan({
  athleteName: "테스트회원",
  goalDistance: "full",
  goalSeconds: 3 * 3600 + 30 * 60,
  currentDistance: null,
  currentSeconds: null,
  weeklyKm: null,
  daysPerWeek: 5,
  pointDays: ["목", "일"],
  gender: "male",
  heightCm: 175,
  weightKg: 72,
  strengthLevel: 3,
  muscleCondition: "good",
  age: null,
  bodyFatPct: null,
  maxHr: null,
  duration: "1m",
  startDate: "2026-12-28",
});

function makeRow({ plan = PLAN, ...overrides } = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000707",
    member_id: "11111111-1111-4111-8111-111111111111",
    assigned_by: null,
    title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
    goal_event: plan.goal.distance,
    goal_time_sec: Math.round(plan.goal.seconds),
    weeks: plan.weeksCount,
    start_date: plan.weeks[0].startDate,
    race_date: plan.weeks[plan.weeks.length - 1].days.slice(-1)[0].date,
    plan_json: plan,
    completed_dates: [],
    status: "active",
    delivery_mode: "weekly",
    released_until_week: 1,
    created_at: "2026-12-27T00:00:00.000Z",
    updated_at: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

// KST 기준 시각(UTC ms)
const SAT_1759 = ms("2027-01-02T08:59:59Z"); // 2027-01-02(토) 17:59:59 KST
const SAT_1800 = ms("2027-01-02T09:00:00Z"); // 2027-01-02(토) 18:00:00 KST
const SUN_AM = ms("2027-01-03T00:00:00Z"); // 2027-01-03(일) 09:00 KST
const MON_AM = ms("2027-01-04T00:00:00Z"); // 2027-01-04(월) 09:00 KST
const FRI_AM = ms("2027-01-01T03:00:00Z"); // 2027-01-01(금) 12:00 KST

test("플랜이 없으면 empty — 안내문·만들기 CTA 상태", () => {
  const view = hws.buildHomeWeeklySchedule({ plan: null, todayKst: "2027-01-01" });
  assert.deepEqual(view, { state: "empty" });
});

test("이번 주(오늘 KST 포함 주차) 월~일 7일 — 오늘 강조 · 휴식 · 거리 라벨", () => {
  const model = ap.buildMemberAssignedPlan(makeRow(), "2027-01-01", { nowMs: FRI_AM });
  assert.ok(model);
  const view = hws.buildHomeWeeklySchedule({ plan: model, todayKst: "2027-01-01" });
  assert.equal(view.state, "schedule");
  assert.equal(view.planId, "00000000-0000-4000-8000-000000000707");
  assert.equal(view.weekIndex, 1);
  assert.equal(view.totalWeeks, 4);
  assert.equal(view.weekStart, "2026-12-28");
  assert.equal(view.weekEnd, "2027-01-03");
  assert.equal(view.days.length, 7);
  assert.equal(view.dayCount, 7);
  assert.equal(view.doneCount, 0);

  // 월~일 순서 · 요일 번호(0=월 … 6=일) · 날짜
  assert.deepEqual(
    view.days.map((d) => d.date),
    ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"],
  );
  assert.deepEqual(
    view.days.map((d) => d.weekday),
    [0, 1, 2, 3, 4, 5, 6],
  );
  // 오늘(금 2027-01-01)만 isToday
  assert.deepEqual(
    view.days.map((d) => d.isToday),
    [false, false, false, false, true, false, false],
  );
  assert.equal(view.days[4].month, 1);
  assert.equal(view.days[4].day, 1);

  // 원본 주차(1주차)와 같은 날·같은 종류·같은 세션 제목
  const sourceDays = PLAN.weeks[0].days;
  for (let i = 0; i < 7; i += 1) {
    const day = view.days[i];
    const src = sourceDays[i];
    assert.equal(day.kind, src.kind, `${day.date} 종류`);
    assert.equal(day.distanceKm, src.distanceKm, `${day.date} 거리`);
    if (src.kind === "rest") {
      assert.equal(day.isRest, true);
      assert.equal(day.summary, "");
      assert.equal(day.distanceLabel, null);
    } else {
      assert.equal(day.isRest, false);
      assert.equal(day.summary, src.title);
      // 제목에 이미 km 가 있으면 보조 거리 라벨은 없다(중복 표시 금지)
      if (/\d+(?:[.,]\d+)?\s*km/i.test(src.title)) assert.equal(day.distanceLabel, null, `${day.date} 중복 거리 금지`);
      else assert.equal(day.distanceLabel, `${src.distanceKm}km`, `${day.date} 보조 거리`);
    }
  }
  // 실제 샘플: 화(휴식) · 목(템포 — 제목에 km 없음 → 보조 거리) · 금(이지런 10km + 스트라이드 → 중복 없음)
  assert.equal(view.days[1].isRest, true);
  assert.equal(view.days[3].kind, "tempo");
  assert.equal(view.days[3].isKey, true);
  assert.equal(view.days[3].distanceLabel, `${PLAN.weeks[0].days[3].distanceKm}km`);
  assert.equal(view.days[4].distanceLabel, null);
  assert.equal(view.weeklyKm, PLAN.weeks[0].totalKm);
});

test("완료 체크(completedDates) 표시 — 완료한 날만 isDone · doneCount 반영", () => {
  const row = makeRow({ completed_dates: ["2026-12-28", "2026-12-30", "2027-02-01"] });
  const model = ap.buildMemberAssignedPlan(row, "2027-01-01", { nowMs: FRI_AM });
  const view = hws.buildHomeWeeklySchedule({ plan: model, todayKst: "2027-01-01" });
  assert.equal(view.state, "schedule");
  assert.deepEqual(
    view.days.map((d) => d.isDone),
    [true, false, true, false, false, false, false],
  );
  assert.equal(view.doneCount, 2);
});

test("플랜 시작 전 — upcoming(시작 D-N) 안내, 미래 주차 날짜·세션은 노출하지 않는다", () => {
  const nextWeekPlan = tp.buildTrainingPlan({
    ...PLAN.input,
    startDate: "2027-01-04",
  });
  const model = ap.buildMemberAssignedPlan(makeRow({ plan: nextWeekPlan }), "2027-01-01", { nowMs: FRI_AM });
  assert.ok(model);
  const view = hws.buildHomeWeeklySchedule({ plan: model, todayKst: "2027-01-01" });
  assert.equal(view.state, "upcoming");
  assert.equal(view.startDate, "2027-01-04");
  assert.equal(view.daysUntilStart, 3);
  // 시작일만 안내하고, 그 주의 요일별 날짜·세션·테마는 어떤 필드에도 담지 않는다
  assert.equal("days" in view, false, "시작 전에는 요일별 스케줄 없음");
  const json = JSON.stringify(view);
  assert.equal(json.includes(nextWeekPlan.weeks[0].theme), false, "시작 전 주차 테마 노출 금지");
  for (const d of nextWeekPlan.weeks[0].days) {
    // 시작일(startDate) 자체는 D-N 안내에 쓰이므로 허용 — 그 외 날짜·세션 제목은 노출하지 않는다
    if (d.date !== view.startDate) assert.equal(json.includes(d.date), false, `시작 전 일자 노출 금지(${d.date})`);
    if (d.title && d.title !== "휴식") assert.equal(json.includes(d.title), false, "시작 전 세션 제목 노출 금지");
  }
});

test("066 공개 게이트 — 토요일 18:00 KST 전에는 다음 주차를 절대 보여 주지 않는다(locked)", () => {
  // 토 17:59 KST 기준 모델(1주차까지만 공개) → 오늘이 2주차 월요일로 넘어간 상황을 가정하면 잠김 상태
  const gated = ap.buildMemberAssignedPlan(makeRow(), "2027-01-02", { nowMs: SAT_1759 });
  assert.equal(gated.releasedUntilWeek, 1);
  assert.equal(gated.plan.weeks.length, 1);
  assert.equal(gated.nextReleaseAtMs, SAT_1800);

  const week2 = PLAN.weeks[1];
  const lockedView = hws.buildHomeWeeklySchedule({ plan: gated, todayKst: week2.days[0].date });
  assert.equal(lockedView.state, "locked");
  assert.equal(lockedView.nextReleaseAtMs, SAT_1800);
  const json = JSON.stringify(lockedView);
  assert.equal(json.includes(week2.days[0].date), false, "미공개 2주차 날짜 노출 금지");
  for (const d of week2.days) {
    if (d.title && d.title !== "휴식") assert.equal(json.includes(d.title), false, "미공개 2주차 세션 노출 금지");
  }
  for (const day of lockedView.days ?? []) assert.equal(day, undefined);
});

test("066 공개 게이트 — 모델에 미공개 주차가 섞여 들어와도 일반 회원에게는 locked(방어)", () => {
  const model = ap.buildMemberAssignedPlan(makeRow(), "2027-01-01", { nowMs: FRI_AM });
  // 비정상 데이터 가정: releasedUntilWeek=1 인데 2주차까지 들어 있는 모델
  const tampered = {
    ...model,
    releasedUntilWeek: 1,
    totalWeeks: 4,
    plan: { ...model.plan, weeks: PLAN.weeks.slice(0, 2) },
  };
  const memberView = hws.buildHomeWeeklySchedule({ plan: tampered, todayKst: "2027-01-04" });
  assert.equal(memberView.state, "locked");
  assert.equal(JSON.stringify(memberView).includes(PLAN.weeks[1].days[0].date), false);
  // 관리자는 전체 검수용으로 그대로 본다
  const adminView = hws.buildHomeWeeklySchedule({ plan: tampered, todayKst: "2027-01-04", isAdmin: true });
  assert.equal(adminView.state, "schedule");
  assert.equal(adminView.weekIndex, 2);
});

test("066 공개 게이트 100% — 시각별 '오늘 표시 주차 = 그 날짜가 속한 주차' 이고, 열린 주차만 보인다", () => {
  const cases = [
    // [nowMs, todayKst, 기대 주차]
    [FRI_AM, "2027-01-01", 1], // 금 — 1주차
    [SAT_1759, "2027-01-02", 1], // 토 17:59 — 오늘은 아직 1주차(2주차 잠김)
    [SAT_1800, "2027-01-02", 1], // 토 18:00 — 2주차가 열려도 오늘은 1주차
    [SUN_AM, "2027-01-03", 1], // 일 09:00 — 1주차 마지막 날
    [MON_AM, "2027-01-04", 2], // 월 09:00 — 2주차(토 18:00 에 열림)
  ];
  for (const [nowMs, todayKst, expectWeek] of cases) {
    const model = ap.buildMemberAssignedPlan(makeRow(), todayKst, { nowMs });
    assert.ok(model, `${todayKst} 모델`);
    const view = hws.buildHomeWeeklySchedule({ plan: model, todayKst });
    assert.equal(view.state, "schedule", `${todayKst} 상태`);
    assert.equal(view.weekIndex, expectWeek, `${todayKst} 주차`);
    assert.ok(view.weekIndex <= model.releasedUntilWeek, `${todayKst} 공개 주차만`);
    assert.equal(view.days.filter((d) => d.isToday).length, 1, `${todayKst} 오늘 하루만 강조`);
    // 그 날짜가 속한 실제 주차의 7일과 정확히 일치한다
    assert.deepEqual(
      view.days.map((d) => d.date),
      PLAN.weeks[expectWeek - 1].days.map((d) => d.date),
      `${todayKst} 7일`,
    );
  }
});

test("근력·보강운동 항목은 모델에 담지 않는다(러닝 스케줄만)", () => {
  const model = ap.buildMemberAssignedPlan(makeRow(), "2027-01-01", { nowMs: FRI_AM });
  const withStrength = {
    ...model,
    // 강력한 문자열의 보강운동이 붙어 있는 플랜을 가정
    strengthIncluded: true,
    plan: {
      ...model.plan,
      weeks: model.plan.weeks.map((w) => ({
        ...w,
        days: w.days.map((d, i) => (i === 0 ? { ...d, strength: "스쿼트 3세트 · 런지 12회" } : d)),
      })),
    },
  };
  const view = hws.buildHomeWeeklySchedule({ plan: withStrength, todayKst: "2027-01-01" });
  assert.equal(view.state, "schedule");
  const json = JSON.stringify(view);
  assert.equal(json.includes("스쿼트"), false, "보강운동 문자열 노출 금지");
  assert.equal("strength" in view.days[0], false, "strength 필드 없음");
  assert.equal("strengthIncluded" in view, false);
});

test("가로 카드 스트립 컴포넌트 — [주간 스케줄 가로 카드] → [대회 1] → [대회 2] · snap-x mandatory · 점 인디케이터 · 탭 제거", () => {
  const src = readFileSync(path.join(root, "components/home-schedule-race-slider.tsx"), "utf8");
  assert.ok(src.includes('"use client"'));
  assert.ok(src.includes("snap-x snap-mandatory"));
  // 큰 2탭 제거 → 섹션 헤더 하나
  assert.equal(src.includes('role="tablist"'), false, "2탭 제거");
  assert.equal(src.includes("home-slider-tab-"), false, "탭 버튼 제거");
  assert.ok(src.includes("t.header"), "섹션 헤더(이번 주 스케줄 · 참가 대회)");
  assert.ok(src.includes("t.headerAll"), "헤더 전체 →");
  assert.ok(src.includes('href="/me"'), "헤더 전체 → /me");
  // 카드 순서: 카드 1 주간 스케줄 → 대회 1 → 대회 2 … (races.map)
  assert.ok(src.indexOf('id: "schedule"') > -1);
  assert.ok(src.indexOf("races.map(") > src.indexOf('id: "schedule"'), "주간 스케줄 다음에 대회 카드들이 순서대로");
  assert.ok(src.includes("<HomeRaceCard item={race}"), "기존 대회 배너 카드 그대로 한 장씩");
  assert.ok(src.includes("<HomeRaceDetailModal"), "대회 상세 모달 보존");
  assert.equal(src.includes("<HomeRaceList"), false, "대회는 목록이 아니라 카드 스트립");
  // 주간 스케줄 가로 카드: 7칸 그리드 · 링크 · 상태별 카드
  assert.ok(src.includes("grid-cols-7"), "월~일 가로 7칸");
  assert.ok(src.includes("shortKmLabel"), "간략 거리(8k)");
  assert.ok(src.includes("dayRest"), "휴식 라벨(휴)");
  assert.ok(src.includes('href="/my-plan"'), "상세 팝업 전체 보기 · 전체 보기 링크 → /my-plan");
  assert.ok(src.includes('href="/my-plan/create"'), "빈 상태 만들기 → /my-plan/create");
  assert.ok(src.includes("home-weekly-day-"), "요일 칸");
  assert.ok(src.includes("home-weekly-done-"), "완료 ✓ 점");
  assert.ok(src.includes("aria-current={day.isToday ? \"date\" : undefined}"), "오늘 요일 강조");
  assert.ok(src.includes("home-weekly-card"), "스케줄 카드");
  assert.ok(src.includes("home-weekly-empty"), "빈 상태 안내");
  assert.ok(src.includes("home-weekly-upcoming"), "시작 전 안내");
  assert.ok(src.includes("home-weekly-locked"), "미공개 잠김 안내");
  assert.ok(src.includes("home-slider-dot-"), "점 인디케이터");
  assert.ok(src.includes("home-slider-counter"), "카드가 많을 때 간략 카운터");
  assert.ok(src.includes("const count = cards.length;"), "카드 개수 = 1(주간 스케줄) + 대회 수");
  assert.equal(src.includes("const count = 2;"), false, "2장 고정 아님");
  assert.ok(src.includes("useI18n"), "문구는 i18n 사용");
  assert.equal(src.includes("strength"), false, "보강운동 렌더링 없음");
});

test("주간 스케줄 카드 클릭 → 대회 상세 모달과 같은 CrewModal 팝업 · 전체 보기 → /my-plan 분리", () => {
  const src = readFileSync(path.join(root, "components/home-schedule-race-slider.tsx"), "utf8");
  // 카드 본문은 /my-plan 링크가 아니라 팝업을 여는 버튼(모델 · 7일 셀도 같은 팝업)
  assert.ok(src.includes("function WeeklyScheduleDetailModal("), "주간 스케줄 상세 팝업 모달 컴포넌트");
  assert.ok(src.includes('from "@/components/crew-modal"'), "대회 상세 모달과 같은 공용 CrewModal");
  assert.ok(src.includes("<CrewModal"), "CrewModal 사용");
  assert.ok(src.includes('data-testid="home-weekly-card"'), "카드 본문 클릭 버튼");
  assert.ok(src.includes("aria-label={t.modalOpenAria}"), "카드 본문 버튼 접근성 라벨");
  assert.ok(src.includes("onClick={() => onOpen(null)}"), "카드 본문 클릭 → 오늘 기준 팝업");
  assert.ok(src.includes("onClick={() => onOpen(day.date)}"), "특정 요일 칸 클릭 → 그 요일 강조 팝업");
  assert.ok(src.includes("onOpen={(date) => onOpen(date)}"), "요일 셀에 열기 핸들러 전달");
  // 우상단 전체 보기 → stopPropagation 후 바로 /my-plan 이동
  assert.ok(src.includes("onClick={(e) => e.stopPropagation()}"), "전체 보기 링크 버블링 차단");
  assert.ok(/data-testid="home-weekly-all"[\s\S]{0,260}href="\/my-plan"/.test(src) || /href="\/my-plan"[\s\S]{0,260}data-testid="home-weekly-all"/.test(src), "카드 우상단 전체 보기 → /my-plan");
  // 팝업 내용 — 제목·메타(주차 범위 · N/M주차 · 주간 총 km)·7일 행·오늘/완료/종류 칩/거리/휴식·하단 버튼
  assert.ok(src.includes("<span aria-hidden=\"true\">🏃</span>"), "팝업 상단 🏃 이번 주 스케줄");
  assert.ok(src.includes('data-testid="home-weekly-modal-meta"'), "팝업 메타(주차 범위·N/M주차·주간 총 km)");
  assert.ok(src.includes("formatMessage(t.modalWeeklyKm, { km: schedule.weeklyKm })"), "주간 총 km");
  assert.ok(src.includes('data-testid="home-weekly-modal"'), "팝업 본문 목록");
  assert.ok(src.includes("data-testid={`home-weekly-modal-day-${day.date}`}"), "7일 각 행");
  assert.ok(src.includes("data-testid={`home-weekly-modal-done-${day.date}`}"), "완료 ✓ 표시");
  assert.ok(src.includes("planKindStyle(day.kind).chip"), "종류 칩");
  assert.ok(src.includes("day.summary || kindLabel"), "세션 제목");
  assert.ok(src.includes("day.distanceLabel"), "거리 라벨");
  assert.ok(src.includes("t.modalRest"), "휴식일 표시");
  assert.ok(src.includes("t.todayLabel"), "오늘 강조 배지");
  assert.ok(src.includes("focusDate === day.date") && src.includes('data-focus={focused ? "1" : undefined}'), "특정 요일 강조/포커스");
  assert.ok(src.includes("scrollIntoView"), "선택 요일 보이게 스크롤");
  // 하단 버튼 — [전체 보기 →](/my-plan) + [닫기]
  assert.ok(/data-testid="home-weekly-modal-all"[\s\S]{0,200}href="\/my-plan"/.test(src) || /href="\/my-plan"[\s\S]{0,200}data-testid="home-weekly-modal-all"/.test(src), "팝업 하단 전체 보기 → /my-plan");
  assert.ok(src.includes('data-testid="home-weekly-modal-close"'), "팝업 하단 닫기");
  assert.ok(src.includes("m.common.close"), "닫기 문구");
  // 공개 게이트·빈 상태 유지 — schedule 상태일 때만 팝업 렌더, empty 는 기존 /my-plan/create 링크 그대로
  assert.ok(src.includes('weekly.state === "schedule" ? weekly : null'), "공개된 schedule 상태만 팝업 내용");
  assert.ok(src.includes("open={open && schedule !== null}"), "schedule 아닌 상태는 팝업 안 엶");
  assert.ok(src.includes("href=\"/my-plan/create\""), "empty 카드는 기존 /my-plan/create 이동 유지");
  assert.equal(src.includes("strength"), false, "팝업에도 보강운동 렌더링 없음");
});

test("대회 카드·상세 모달을 HomeRaceList 에서 그대로 추출해 공유한다", () => {
  const src = readFileSync(path.join(root, "components/home-race-list.tsx"), "utf8");
  assert.ok(src.includes("export function HomeRaceCard("), "개별 대회 배너 카드 export");
  assert.ok(src.includes("export function HomeRaceDetailModal("), "대회 상세 모달 export");
  // 기존 마크업·testid·모달 내용 그대로
  assert.ok(src.includes("data-testid={`home-race-bar-${item.kind}`}"));
  assert.ok(src.includes('data-testid="home-race-modal"'));
  assert.ok(src.includes("<HomeRaceCard key={item.id}"));
  assert.ok(src.includes("<HomeRaceDetailModal"));
});

test("/home 페이지 — MY CARD 아래 슬라이드를 연결하고, 활성 플랜을 공개 게이트 옵션과 함께 불러온다", () => {
  const src = readFileSync(path.join(root, "app/(site)/home/page.tsx"), "utf8");
  assert.ok(src.includes('import { HomeScheduleRaceSlider } from "@/components/home-schedule-race-slider";'));
  assert.ok(src.includes('import { loadMemberAssignedPlan } from "@/lib/assigned-training-plans-server";'));
  assert.ok(src.includes("loadMemberAssignedPlan(db, member.id, today, { isAdmin })"));
  assert.ok(src.includes("const isAdmin = isPlatformAdmin(member);"));
  assert.ok(src.includes("buildHomeWeeklySchedule({ plan: myAssignedPlan, todayKst: today, isAdmin })"));
  assert.ok(src.includes("<HomeScheduleRaceSlider weekly={homeWeekly} races={homeRaces} />"));
  assert.equal(src.includes("<HomeRaceList"), false, "대회 목록은 슬라이드 2번 안에서만 렌더링");
  // 슬라이드는 MY CARD(HomeDualCarousel) 아래에 온다
  assert.ok(src.indexOf("<HomeDualCarousel") < src.indexOf("<HomeScheduleRaceSlider"));
});

test("i18n — homeSchedule KO/EN 키·placeholder 일치, EN 에 한글 없음, 요청 문구 그대로", () => {
  const ko = KO.homeSchedule;
  const en = EN.homeSchedule;
  assert.ok(ko && typeof ko === "object", "KO.homeSchedule 없음");
  assert.ok(en && typeof en === "object", "EN.homeSchedule 없음");
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(ko)) {
    assert.ok(ko[key].trim(), `KO.homeSchedule.${key} 빈 값`);
    assert.ok(en[key].trim(), `EN.homeSchedule.${key} 빈 값`);
    assert.deepEqual(placeholders(ko[key]), placeholders(en[key]), `${key} placeholder 불일치`);
    assert.equal(HANGUL.test(en[key]), false, `EN.homeSchedule.${key} 에 한글`);
  }
  assert.equal(ko.header, "이번 주 스케줄 · 참가 대회");
  assert.equal(ko.headerAll, "전체 →");
  assert.equal(ko.title, "이번 주 스케줄");
  assert.equal(ko.viewAll, "전체 보기 →");
  assert.equal(ko.dayRest, "휴");
  assert.equal(ko.emptyTitle, "주간 러닝 스케줄이 없어요");
  assert.ok(ko.emptyHint.includes("토 18시"), "빈 상태 안내문 — 토 18시 1주씩 공개");
  assert.ok(ko.emptyCta.includes("만들기"), "빈 상태 CTA — 만들기 →");
  assert.equal(ko.tabSchedule, undefined, "2탭 문구 제거");
  assert.equal(ko.tabRaces, undefined, "2탭 문구 제거");
  // 상세 팝업 문구
  assert.equal(ko.modalWeeklyKm, "주간 총 {km}km");
  assert.equal(ko.modalRest, "휴식");
  assert.ok(ko.modalOpenAria.trim());
  assert.ok(ko.modalListAria.trim());
});

/* ------------------------------------------------------------------ */
/*  PR: 이번 주 스케줄 팝업 — 요일 행 아코디언 + 상세 훈련 풀            */
/* ------------------------------------------------------------------ */

test("상세 데이터 — 훈련일마다 목표 페이스·실행 방법·코칭 메모·예상 시간·심박이 담기고, 휴식일은 비어 있다", () => {
  const model = ap.buildMemberAssignedPlan(makeRow(), "2027-01-01", { nowMs: FRI_AM });
  const view = hws.buildHomeWeeklySchedule({ plan: model, todayKst: "2027-01-01" });
  assert.equal(view.state, "schedule");
  const srcDays = PLAN.weeks[0].days;
  for (let i = 0; i < 7; i += 1) {
    const day = view.days[i];
    const src = srcDays[i];
    assert.equal(Array.isArray(day.main), true, `${day.date} main 배열`);
    assert.equal("strength" in day, false, `${day.date} strength 필드 없음`);
    if (src.kind === "rest") {
      assert.deepEqual(day.main, [], `${day.date} 휴식일 실행 방법 없음`);
      assert.equal(day.paceText, null);
      assert.equal(day.hrText, null);
      assert.equal(day.note, null);
      assert.equal(day.durationMin, null);
    } else {
      assert.deepEqual(day.main, src.main, `${day.date} 실행 방법 그대로`);
      assert.ok(day.main.length > 0, `${day.date} 실행 방법 있음`);
      assert.ok(day.main.every((line) => typeof line === "string" && line.trim().length > 0));
      assert.equal(day.paceText, src.paceText, `${day.date} 목표 페이스`);
      assert.equal(day.hrText, src.hrText, `${day.date} 목표 심박`);
      assert.equal(day.note, src.note, `${day.date} 코칭 메모`);
      assert.equal(day.durationMin, src.durationMin, `${day.date} 예상 시간`);
    }
  }
  // 목요일 템포 — "1km당 ○○/km · 400m(1바퀴) ○○" 포함 페이스 + 1️⃣~5️⃣ 단계 + 📖 용어 설명
  const tempo = view.days[3];
  assert.equal(tempo.kind, "tempo");
  assert.ok(tempo.paceText.includes("1km당") && tempo.paceText.includes("400m(1바퀴)"), tempo.paceText);
  for (const mark of ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"]) {
    assert.ok(tempo.main.some((line) => line.startsWith(mark)), `템포 ${mark} 단계`);
  }
  assert.ok(tempo.main.some((line) => line.startsWith("📖 용어 설명")), "📖 용어 설명 줄");
  assert.ok(tempo.note && tempo.note.length > 0, "코칭 메모");
  assert.ok(tempo.durationMin > 0, "예상 시간(분)");
  // 근력·보강운동 문자열은 상세 데이터 어디에도 없다
  const json = JSON.stringify(view);
  for (const word of ["스쿼트", "근력:", "레그컬", "strength"]) {
    assert.equal(json.includes(word), false, `보강운동 문자열 노출 금지(${word})`);
  }
});

test("옛 플랜(짧은 main·필드 누락·비정상 값)도 깨지지 않는다 — 없는 필드는 빈 배열/null 폴백", () => {
  const base = structuredClone(ap.buildMemberAssignedPlan(makeRow(), "2027-01-01", { nowMs: FRI_AM }));
  const srcDays = base.plan.weeks[0].days;
  // 월: 옛 플랜처럼 짧은 한 줄 + 상세 필드 아예 없음
  srcDays[0] = { ...srcDays[0], main: ["조깅 30분"], paceText: undefined, hrText: undefined, note: undefined, durationMin: undefined };
  // 수: 비문자열·빈 문자열·공백 섞임 → 유효한 줄만 남긴다
  srcDays[2] = { ...srcDays[2], main: ["  조깅 25분  ", "", null, 42, "   "], paceText: "   ", hrText: undefined, note: "", durationMin: "abc" };
  // 목: 아주 긴 줄(400자 상한) + 1️⃣ 단계 줄 유지
  srcDays[3] = { ...srcDays[3], main: ["가".repeat(500), "1️⃣ 워밍업: 길게", ...Array.from({ length: 30 }, (_, k) => `줄 ${k + 1}`)] };
  // 금: 24줄 상한
  srcDays[4] = { ...srcDays[4], main: Array.from({ length: 30 }, (_, k) => `줄 ${k + 1}`), durationMin: -5 };
  // 토(휴식): 무슨 값이 들어 있어도 휴식일은 비운다
  srcDays[5] = { ...srcDays[5], paceText: "E 페이스", main: ["뭔가"], note: "메모", durationMin: 40, hrText: "x" };

  const view = hws.buildHomeWeeklySchedule({ plan: base, todayKst: "2027-01-01" });
  assert.equal(view.state, "schedule");
  const [mon, , wed, thu, fri, sat] = view.days;
  assert.deepEqual(mon.main, ["조깅 30분"], "짧은 옛 문장 그대로");
  assert.equal(mon.paceText, null);
  assert.equal(mon.hrText, null);
  assert.equal(mon.note, null);
  assert.equal(mon.durationMin, null);
  assert.deepEqual(wed.main, ["조깅 25분"], "비문자열·빈 줄 제거 후 유효 줄만");
  assert.equal(wed.paceText, null);
  assert.equal(wed.note, null);
  assert.equal(wed.durationMin, null, "숫자가 아닌 durationMin 은 null");
  assert.equal(thu.main.length, 24, "main 줄 수 상한 24");
  assert.equal(thu.main[0].length, 400, "긴 줄 400자 상한");
  assert.ok(thu.main[0].endsWith("…"));
  assert.equal(thu.main[1], "1️⃣ 워밍업: 길게");
  assert.equal(fri.main.length, 24);
  assert.equal(fri.main[0], "줄 1");
  assert.equal(fri.durationMin, null, "음수 durationMin 은 null");
  assert.deepEqual(sat.main, [], "휴식일은 상세 비움");
  assert.equal(sat.paceText, null);
  assert.equal(sat.note, null);
  assert.equal(sat.durationMin, null);
  assert.equal(sat.hrText, null);
});

test("066 공개 게이트 — 미공개 주차의 상세(페이스·실행 방법·메모)도 잠김 상태에서 절대 노출하지 않는다", () => {
  const base = structuredClone(ap.buildMemberAssignedPlan(makeRow(), "2027-01-01", { nowMs: FRI_AM }));
  const week2 = PLAN.weeks[1];
  const tampered = {
    ...base,
    releasedUntilWeek: 1,
    totalWeeks: 4,
    plan: { ...base.plan, weeks: structuredClone(PLAN.weeks.slice(0, 2)) },
  };
  const locked = hws.buildHomeWeeklySchedule({ plan: tampered, todayKst: week2.days[0].date });
  assert.equal(locked.state, "locked");
  const json = JSON.stringify(locked);
  for (const d of week2.days) {
    if (d.title && d.title !== "휴식") assert.equal(json.includes(d.title), false, "미공개 2주차 제목 노출 금지");
    if (d.paceText) assert.equal(json.includes(d.paceText), false, "미공개 2주차 페이스 노출 금지");
    if (d.note) assert.equal(json.includes(d.note), false, "미공개 2주차 메모 노출 금지");
    for (const line of d.main ?? []) {
      if (line.length >= 8) assert.equal(json.includes(line), false, "미공개 2주차 실행 방법 노출 금지");
    }
  }
  assert.equal("days" in locked, false, "잠김 상태에는 요일 상세 자체가 없다");
});

test("아코디언 UI — 훈련일 행 탭으로 펼침(aria-expanded·▾) · 한 번에 하나 · 요일 칸/오늘 기본 펼침 · 휴식일은 조용한 안내", () => {
  const src = readFileSync(path.join(root, "components/home-schedule-race-slider.tsx"), "utf8");
  // 행 자체가 버튼 + aria-expanded/aria-controls + 우측 ▾ 화살표(펼치면 회전)
  assert.ok(src.includes("aria-expanded={expanded}"), "aria-expanded");
  assert.ok(src.includes("aria-controls={`home-weekly-modal-detail-${day.date}`}"), "aria-controls");
  assert.ok(src.includes("data-testid={`home-weekly-modal-toggle-${day.date}`}"), "요일 행 토글 버튼");
  assert.ok(src.includes("data-testid={`home-weekly-modal-chevron-${day.date}`}"), "우측 ▾ 화살표");
  assert.ok(src.includes("▾"), "▾ 화살표 문자");
  assert.ok(src.includes('expanded ? "rotate-180" : ""'), "펼치면 화살표 회전");
  assert.ok(src.includes("onClick={() => onToggleDay(day.date)}"), "탭하면 그 요일 토글");
  // 한 번에 하나만 열기 · 다시 누르면 접기
  assert.ok(src.includes("const expanded = expandable && expandedDate === day.date;"), "한 번에 하나만 펼침");
  assert.ok(src.includes("cur.expandedDate === date ? null : date"), "다시 누르면 접기");
  assert.ok(src.includes("setWeeklyModal({ focusDate: focus, expandedDate: initialExpandedDate(weekly, focus) })"), "열 때 초기 펼침 요일 결정");
  assert.ok(src.includes("function initialExpandedDate(weekly: HomeWeeklyScheduleModel, focusDate: string | null)"), "초기 펼침 헬퍼");
  assert.ok(src.includes("const day = days.find((d) => d.date === focusDate);") && src.includes("return day && hasDayDetail(day) ? day.date : null;"), "요일 칸(focusDate)으로 열면 그 요일이 처음부터 펼쳐짐");
  assert.ok(src.includes("const today = days.find((d) => d.isToday);") && src.includes("return today && hasDayDetail(today) ? today.date : null;"), "카드 본문으로 열면 오늘이 훈련일일 때 펼침");
  assert.ok(src.includes("data-expanded={expanded ? \"1\" : undefined}"), "펼침 상태 표시");
  // 휴식일 — 아코디언 없이 조용한 안내 한 줄
  assert.ok(src.includes("if (day.isRest) return false;"), "휴식일은 아코디언 없음");
  assert.ok(src.includes("t.modalRestHint"), "휴식 안내 한 줄");
  assert.ok(KO.homeSchedule.modalRestHint.includes("회복을 위한 휴식일이에요"), "휴식 안내 문구");
  // 펼쳐진 상세 — 목표 페이스 · 1️⃣~5️⃣ 실행 방법 · 📖 용어 설명 박스 · 코칭 메모 · 예상 시간 · 심박
  assert.ok(src.includes("function WeeklyDayDetail("), "상세 패널 컴포넌트");
  assert.ok(src.includes("home-weekly-modal-pace-"), "🎯 목표 페이스 박스");
  assert.ok(src.includes("t.modalPaceTitle") && src.includes("day.paceText"), "paceText 표시");
  // 실행 방법 + 📖 용어 설명은 /my-plan 날짜 상세와 같은 공용 컴포넌트로 렌더한다
  assert.ok(src.includes('import { TrainingSessionSteps } from "@/components/training-session-steps"'), "공용 실행 방법 컴포넌트 import");
  assert.ok(src.includes("<TrainingSessionSteps") && src.includes("lines={mainLines}"), "공용 컴포넌트로 main 렌더");
  assert.ok(src.includes("testIdPrefix={`home-weekly-modal-${dateKey}`}"), "공용 컴포넌트 testId 접두사");
  assert.ok(src.includes("glossaryTitle={t.modalGlossaryTitle}"), "📖 용어 설명 제목");
  assert.ok(src.includes("t.modalStepsTitle"), "실행 방법 섹션 제목");
  assert.ok(src.includes("home-weekly-modal-note-") && src.includes("day.note") && src.includes("t.modalNoteTitle"), "코칭 메모");
  assert.ok(src.includes("home-weekly-modal-duration-") && src.includes("day.durationMin") && src.includes("formatPlanDurationLabel"), "예상 시간");
  assert.ok(src.includes("formatPlanKm(day.distanceKm)"), "거리 칩");
  assert.ok(src.includes("day.hrText"), "목표 심박");
  assert.ok(src.includes("weekly-day-detail-in"), "부드럽게 펼쳐지는 애니메이션");
  assert.ok(src.includes("row?.scrollIntoView({ block: \"nearest\" })"), "펼친 요일 행이 보이게 스크롤");
  // 상세는 펼쳐진 요일 아래에만 렌더 · 상세 없는 옛 플랜은 버튼 없이 그대로
  assert.ok(src.includes("{expanded ? <WeeklyDayDetail day={day} dateKey={day.date} panelRef={expandedRef} /> : null}"), "펼쳐진 요일에만 상세 렌더");
  assert.ok(src.includes("function hasDayDetail(day: HomeWeeklyDayModel)"), "상세 유무 판별");
  assert.ok(src.includes("const expandable = hasDayDetail(day);"), "상세 있을 때만 토글 버튼");
  // CSS 애니메이션
  const css = readFileSync(path.join(root, "app/globals.css"), "utf8");
  assert.ok(css.includes("@keyframes weekly-day-detail-in") && css.includes(".weekly-day-detail-in"), "아코디언 펼침 keyframe");
  // 보강운동 미노출 유지
  assert.equal(src.includes("strength"), false, "보강운동 렌더링 없음");
});

test("i18n — 아코디언 상세 문구 KO/EN 키 추가", () => {
  const ko = KO.homeSchedule;
  const en = EN.homeSchedule;
  assert.equal(ko.modalRestHint, "회복을 위한 휴식일이에요. 가벼운 스트레칭만 해 주세요.");
  assert.equal(ko.modalPaceTitle, "목표 페이스");
  assert.equal(ko.modalStepsTitle, "실행 방법");
  assert.equal(ko.modalGlossaryTitle, "용어 설명");
  assert.equal(ko.modalNoteTitle, "코칭 메모");
  assert.equal(ko.modalDurationChip, "예상 {duration}");
  assert.equal(en.modalPaceTitle, "Target pace");
  assert.equal(en.modalDurationChip, "About {duration}");
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
});
