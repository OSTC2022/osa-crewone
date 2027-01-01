/**
 * 최종 i18n 스위프(PR #74 10개 파일) 단위 테스트 — /my-plan · 주간 피드백 · 배정 관리 · RED-S · 대회 설정 · 훈련 검증
 *   실행: node --test scripts/i18n-final-pr74.test.mjs   (booster-crew 폴더에서)
 *
 *  · 새 KO/EN 네임스페이스(myPlan · redsBrake · assignedPlan · assignedAdmin · weeklyReview ·
 *    assignedPlanServer · raceSetup · plannerValidate)가 같은 키 구조 · 빈 값 없음 · {placeholder} 일치
 *  · 영문 값에 한글 음절이 남아 있지 않다
 *  · 기본 locale(ko) 결과는 기존 한국어 원문 그대로(1글자도 훼손 없음)
 *  · locale="en" 이면 영문으로 전환된다 (elite-reds-brake · assigned-training-plans · training-plan-race-setup · training-planner)
 *  · 3개 컴포넌트는 useI18n 을 사용하고, feedback API 라우트는 요청 locale 을 쓴다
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

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-dummy-service-role-key";

const { KO, EN } = await import("../lib/i18n/messages.ts");
const rb = await import("../lib/elite-reds-brake.ts");
const ap = await import("../lib/assigned-training-plans.ts");
const rs = await import("../lib/training-plan-race-setup.ts");
const tp = await import("../lib/training-planner.ts");

const readSrc = (rel) => readFileSync(path.join(root, rel), "utf8");
const HANGUL = /[\uAC00-\uD7A3]/;

const SWEEP_NAMESPACES = [
  "myPlan",
  "redsBrake",
  "assignedPlan",
  "assignedAdmin",
  "weeklyReview",
  "assignedPlanServer",
  "raceSetup",
  "plannerValidate",
];

function placeholders(s) {
  return Array.from(s.matchAll(/\{(\w+)\}/g)).map((m) => m[1]).sort();
}

function compareShape(ko, en, pathStr, errors) {
  if (typeof ko !== typeof en) {
    errors.push(`${pathStr}: type ${typeof ko} vs ${typeof en}`);
    return;
  }
  if (typeof ko === "string") {
    if (!ko.trim()) errors.push(`${pathStr}: empty KO`);
    if (!en.trim()) errors.push(`${pathStr}: empty EN`);
    const pk = placeholders(ko).join(",");
    const pe = placeholders(en).join(",");
    if (pk !== pe) errors.push(`${pathStr}: placeholders [${pk}] vs [${pe}]`);
    if (HANGUL.test(en)) errors.push(`${pathStr}: EN contains Hangul`);
    return;
  }
  const kk = Object.keys(ko).sort();
  const ek = Object.keys(en).sort();
  if (kk.join(",") !== ek.join(",")) {
    errors.push(`${pathStr}: keys differ`);
    return;
  }
  for (const k of kk) compareShape(ko[k], en[k], `${pathStr}.${k}`, errors);
}

test("① PR #74 스위프 8개 네임스페이스 — KO/EN 키 구조 · 빈 값 · placeholder 일치 · EN 한글 0", () => {
  const errors = [];
  for (const ns of SWEEP_NAMESPACES) {
    assert.ok(KO[ns], `KO.${ns}`);
    assert.ok(EN[ns], `EN.${ns}`);
    compareShape(KO[ns], EN[ns], ns, errors);
  }
  assert.deepEqual(errors, []);
  // KO 원문 무회귀 — 대표 문구 1글자 확인
  assert.equal(KO.redsBrake.memberHeadline, "지금은 먹이는 게 훈련이에요 — 2~3일 탄수 +400kcal, 이번 주는 조금 가볍게");
  assert.equal(KO.myPlan.feedbackSignalsPrompt, "이번 주에 해당하는 게 있으면 눌러 주세요");
  assert.equal(KO.weeklyReview.title, "주간 피드백 · 다음 주 발행");
  assert.equal(KO.assignedAdmin.weeklyBtn, "주간 피드백 · 다음 주 발행");
});

test("② elite-reds-brake — 기본 ko 원문 그대로 · en 이면 회원/관리자 문구 영문 전환", () => {
  const orange = rb.evaluateRedsBrake({
    currentWeek: 1,
    signalsByWeek: { 1: { sleep: true, morningFatigue: true, niggle: true, performanceDrop: false } },
  });
  const koCard = rb.buildRedsMemberRefuel(orange);
  assert.equal(koCard.headline, rb.REDS_MEMBER_HEADLINE);
  assert.equal(koCard.title, "리퓨얼 모드 — 회복이 먼저예요");
  assert.equal(koCard.checkupLine, rb.REDS_MEMBER_CHECKUP_LINE);
  assert.deepEqual(koCard.signalLabels, ["잠을 잘 못 잤다", "아침에 몸이 무겁다", "뻐근함·아픔이 남는다"]);

  const enCard = rb.buildRedsMemberRefuel(orange, "en");
  assert.equal(enCard.level, "orange");
  for (const s of [enCard.headline, enCard.title, enCard.checkupLine, ...enCard.signalLabels]) {
    assert.equal(HANGUL.test(s), false, s);
  }
  assert.deepEqual(enCard.signalLabels, ["Slept poorly", "Body feels heavy in the morning", "Soreness or pain lingers"]);
  // 회원 문구 노하우 보호 — 영문에도 REDs CAT2 · 논문 · hold 미노출
  const memberText = [enCard.headline, enCard.title, enCard.checkupLine ?? "", ...enCard.signalLabels].join(" ");
  for (const word of ["RED-S", "REDs", "CAT2", "Mountjoy", "BJSM", "IOC", "consensus", "hold"]) {
    assert.equal(memberText.includes(word), false, word);
  }

  const koAdmin = rb.buildRedsAdminSummary(orange, { trainingPhase: "taper" });
  assert.equal(koAdmin.badgeLabel, "RED-S 3개↑ · 주황");
  assert.equal(koAdmin.levelLabel, "주황 — 3개↑ 또는 2주 연속 2개↑");
  assert.equal(koAdmin.signalLine, "1주차 · 3개 — 수면 질 저하 (2일 이상) · 아침 피로 (2일 이상) · 잔부상 — 뻐근함·아픔 지속");
  assert.equal(koAdmin.actions[0], "+400kcal × 3일 + 회복 주간 — 적자 완전 중단");
  assert.equal(koAdmin.actions[2], rb.REDS_ADMIN_CHECKUP_LINE);
  assert.equal(koAdmin.criteriaLine, rb.REDS_ADMIN_CRITERIA_LINE);
  assert.equal(koAdmin.phaseNote, "테이퍼 구간 — 컷 금지. 적자 중단 유지 · 리퓨얼 우선");

  const enAdmin = rb.buildRedsAdminSummary(orange, { trainingPhase: "taper", locale: "en" });
  assert.equal(enAdmin.badgeLabel, "RED-S 3+ · orange");
  assert.equal(enAdmin.levelLabel, "Orange — 3+ or 2+ two weeks running");
  assert.equal(enAdmin.signalLine, "Week 1 · 3 signals — Poor sleep quality (2+ days) · Morning fatigue (2+ days) · Niggle — lingering soreness or pain");
  for (const s of [enAdmin.badgeLabel, enAdmin.levelLabel, enAdmin.signalLine, enAdmin.checkupLine ?? "", enAdmin.criteriaLine, enAdmin.evidenceLine, enAdmin.phaseNote ?? "", ...enAdmin.actions]) {
    assert.equal(HANGUL.test(s), false, s);
  }
  // EN 신호 정의 라벨/힌트에도 한글 없음
  for (const d of rb.REDS_SIGNAL_DEFS) {
    assert.equal(HANGUL.test(d.labelEn), false, d.labelEn);
    assert.equal(HANGUL.test(d.hintEn), false, d.hintEn);
    assert.equal(HANGUL.test(d.adminLabelEn), false, d.adminLabelEn);
  }
});

test("③ assigned-training-plans — 기본 ko 포맷/라벨 원문 그대로 · en 전환", () => {
  assert.equal(ap.formatPlanDateLabel("2026-12-28"), "2026.12.28 (월)");
  assert.equal(ap.formatPlanDateLong("2026-12-28"), "2026년 12월 28일 (월)");
  assert.equal(ap.formatPlanDurationLabel(80), "1시간 20분");
  assert.equal(ap.formatPlanDurationLabel(45), "45분");
  const ms = Date.parse("2027-01-02T09:00:00Z"); // 2027-01-02 18:00 KST (토)
  assert.equal(ap.formatWeeklyReleaseLabel(ms), "1월 2일 (토) 18:00");
  assert.equal(ap.releaseBadgeLabel({ deliveryMode: "weekly", totalWeeks: 17, releasedUntilWeek: 3 }), "1~3주차 공개 중 / 총 17주차");
  assert.equal(ap.releaseBadgeLabel({ deliveryMode: "full", totalWeeks: 17, releasedUntilWeek: 17 }), "전체 공개 · 총 17주차");
  assert.equal(ap.assignedPlanAdminBadge({ status: "paused", start_date: "2026-12-28", race_date: "2027-04-25" }, "2027-01-01").label, "중지됨");
  assert.equal(ap.applyCompletedDateToggle({ start_date: "2026-12-28", race_date: "2027-04-25" }, [], "bad").error, "날짜 형식이 올바르지 않습니다.");
  assert.equal(ap.normalizeAssignPlanPayload(null).error, "훈련 스케줄 데이터가 없습니다.");

  assert.equal(ap.formatPlanDateLabel("2026-12-28", "en"), "2026.12.28 (Mon)");
  assert.equal(ap.formatPlanDateLong("2026-12-28", "en"), "Dec 28, 2026 (Mon)");
  assert.equal(ap.formatPlanDurationLabel(80, "en"), "1h 20m");
  assert.equal(ap.formatPlanDurationLabel(45, "en"), "45m");
  assert.equal(ap.formatWeeklyReleaseLabel(ms, "en"), "Jan 2 (Sat) 18:00");
  assert.equal(ap.releaseBadgeLabel({ deliveryMode: "weekly", totalWeeks: 17, releasedUntilWeek: 3 }, "en"), "Weeks 1–3 released / 17 weeks total");
  assert.equal(ap.releaseBadgeLabel({ deliveryMode: "full", totalWeeks: 17, releasedUntilWeek: 17 }, "en"), "All released · 17 weeks total");
  assert.equal(ap.assignedPlanAdminBadge({ status: "active", start_date: "2026-12-28", race_date: "2027-04-25" }, "2027-01-01", "en").label, "In progress");
  assert.equal(ap.applyCompletedDateToggle({ start_date: "2026-12-28", race_date: "2027-04-25" }, [], "2027-05-01", "en").error, "That date is not within this training period.");
  assert.equal(ap.normalizeAssignPlanPayload(null, "en").error, "Training schedule data is missing.");
  for (const s of [
    ap.formatPlanDateLong("2026-12-28", "en"),
    ap.formatWeeklyReleaseLabel(ms, "en"),
    ap.releaseBadgeLabel({ deliveryMode: "weekly", totalWeeks: 17, releasedUntilWeek: 3 }, "en"),
    ap.assignedPlanAdminBadge({ status: "paused", start_date: "2026-12-28", race_date: "2027-04-25" }, "2027-01-01", "en").label,
  ]) {
    assert.equal(HANGUL.test(s), false, s);
  }
});

test("④ training-plan-race-setup · training-planner — ko 원문 유지 · en 오류 메시지 전환", () => {
  assert.equal(rs.normalizeRaceSetupRequest(null).error, "대회 설정 데이터가 없습니다.");
  assert.equal(rs.normalizeRaceSetupRequest({ event: "full", mainDate: "2027-04-25", subs: [] }, { today: "2027-01-01" }).ok, true);
  const koErr = rs.normalizeRaceSetupRequest(
    { event: "full", mainDate: "2027-04-25", subs: [{ name: "A", date: "2027-04-25", distance: "10k", intensity: "training" }] },
    { today: "2027-01-01" },
  );
  assert.equal(koErr.error, "1번째 서브 대회는 메인 대회(2027-04-25)보다 앞서야 해요.");
  const enErr = rs.normalizeRaceSetupRequest(
    { event: "full", mainDate: "2027-04-25", subs: [{ name: "A", date: "2027-04-25", distance: "10k", intensity: "training" }] },
    { today: "2027-01-01", locale: "en" },
  );
  assert.equal(enErr.error, "Sub race 1 must be before the main race (2027-04-25).");
  assert.equal(HANGUL.test(enErr.error), false);

  assert.equal(rs.eventLabelOf("full"), "풀코스");
  assert.equal(rs.eventLabelOf("full", "en"), "Full");
  assert.equal(rs.subRaceIntensityLabels("en").training, "Training pace");
  assert.equal(rs.subRaceDistanceLabels("en").half, "Half");
  const dday = rs.formatRaceDday("2026-12-31", "2027-01-01");
  assert.equal(dday.ddayLabel, "완료");
  assert.equal(rs.formatRaceDday("2026-12-31", "2027-01-01", "en").ddayLabel, "Done");

  const base = {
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
    weightKg: 65,
    weightTier: "general",
    strengthLevel: 3,
    muscleCondition: "good",
    age: 40,
    bodyFatPct: null,
    maxHr: null,
    duration: "4m",
    startDate: "2026-12-28",
  };
  const bad = { ...base, heightCm: 50, weightTier: "superhuman" };
  const koV = tp.validatePlannerInput(bad);
  assert.equal(koV.ok, false);
  assert.ok(koV.errors.includes("키는 120~220cm 사이로 입력해 주세요."));
  assert.ok(koV.errors.includes("체중 기준 수준을 선택해 주세요."));
  const enV = tp.validatePlannerInput(bad, "en");
  assert.equal(enV.ok, false);
  assert.ok(enV.errors.includes("Please enter a height between 120 and 220 cm."));
  assert.ok(enV.errors.includes("Please choose a weight standard tier."));
  for (const e of enV.errors) {
    if (e.startsWith("Goal time:") || e.startsWith("Current record:")) continue; // vdot 검증 내부 메시지(별도 모듈)
    assert.equal(HANGUL.test(e), false, e);
  }
});

test("⑤ 컴포넌트·라우트 i18n 연결 — my-plan-view · assigned-plans-admin · weekly-review-modal · feedback/preview", () => {
  const myPlan = readSrc("components/my-plan-view.tsx");
  assert.match(myPlan, /useI18n\(\)/);
  assert.match(myPlan, /buildRedsMemberRefuel\(redsBrake, locale\)/);
  assert.match(myPlan, /s\.labelEn/);
  assert.match(myPlan, /subRaceIntensityLabels\(locale\)/);

  const admin = readSrc("components/training-planner/assigned-plans-admin.tsx");
  assert.match(admin, /useI18n\(\)/);
  assert.match(admin, /m\.assignedAdmin/);
  assert.match(admin, /formatPlanDateLabel\(plan\.startDate, locale\)/);

  const modal = readSrc("components/training-planner/weekly-review-modal.tsx");
  assert.match(modal, /useI18n\(\)/);
  assert.match(modal, /m\.weeklyReview/);
  assert.match(modal, /d\.adminLabelEn/);

  const route = readSrc("app/api/training-plans/me/feedback/route.ts");
  assert.match(route, /getRequestLocale\(\)/);
  assert.match(route, /t\.feedbackErrCondition/);

  const preview = readSrc("app/(vdot)/my-plan/preview/page.tsx");
  assert.match(preview, /generateMetadata/);
  assert.match(preview, /previewTitle/);
});
