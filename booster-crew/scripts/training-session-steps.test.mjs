/**
 * 훈련 세션 실행 방법 공용 컴포넌트 — 파서 단위 테스트 + 정적 UI 검증
 *   실행: node --test scripts/training-session-steps.test.mjs   (booster-crew 폴더에서)
 *
 *  · lib/training-session-steps.ts — main 줄을 1️⃣~5️⃣ 색상 배지 단계 카드 · 페이스 미니 칩 · 📖 용어 박스로 분해
 *  · components/training-session-steps.tsx — /home 이번 주 스케줄 팝업 아코디언 + /my-plan 날짜 상세 시트 공용
 *  · 이중 불릿 금지(• 1️⃣) · 단계별 카드 분리(space-y-2.5) · 색상 배지(sky/blue/emerald/amber/slate)
 *  · 세트·반복 숫자(총 ○세트 · ○km × ○ · ○m × ○) 굵은 강조 · 회복 문구("걷지 말고") 굵은 강조
 *  · 옛 플랜(1️⃣~5️⃣ 없는 짧은 문장) 도 불릿/문단 카드로 깨짐 없이 폴백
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

const steps = await import("../lib/training-session-steps.ts");
const { parseSessionLines, sessionStepTone, splitSessionEmphasis } = steps;

const COMPONENT = readFileSync(path.join(root, "components/training-session-steps.tsx"), "utf8");
const HOME_SLIDER = readFileSync(path.join(root, "components/home-schedule-race-slider.tsx"), "utf8");
const MY_PLAN = readFileSync(path.join(root, "components/my-plan-view.tsx"), "utf8");

// 실제 플래너가 만드는 문장 그대로 (training-planner.ts 1️⃣~5️⃣ 템플릿)
const TEMPO_MAIN = [
  '1️⃣ 워밍업: 조깅 15분 · E 5\'22"~6\'25"/km (대화가 편하게 가능한 아주 편안한 속도) + 드릴 4~5종(다리 스윙·A스킵 등) → 몸이 따뜻해지고 호흡이 편해지면 출발',
  '2️⃣ 본훈련: 30분 동안 쉬지 않고 대화는 짧게 가능하지만 집중이 필요한 "여유 있게 힘든" 속도 페이스로 달리기 — M 1km당 4\'51"~5\'18"/km · 400m(1바퀴) 1\'56"~2\'07" · 1회 1km 4\'51"~5\'18"',
  '3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 한 번에 이어서 달립니다!',
  '4️⃣ 피니시: 마지막 1~2분은 페이스를 유지한 채 자연스럽게 속도를 낮춰 마무리',
  '5️⃣ 쿨다운: 10분 천천히 조깅 · E 5\'22"~6\'25"/km → 마지막 2분은 걷기 + 스트레칭 5분',
  '📖 용어 설명 — M 페이스(Marathon pace): 마라톤 목표 기록을 그대로 나눈 대회 페이스. \'여유 있지만 집중이 필요한\' 속도로, 지구력과 페이스 감각을 함께 기릅니다.',
];

const INTERVAL_MAIN = [
  '1️⃣ 워밍업: 조깅 15분 · E 5\'22"~6\'25"/km (대화가 편하게 가능한 아주 편안한 속도) + 드릴 4~5종(다리 스윙·A스킵 등) → 몸이 따뜻해지고 호흡이 편해지면 출발',
  '2️⃣ 본훈련: 1km를 한두 단어만 겨우 말할 정도로 매우 힘든 속도(숨이 가쁨) 페이스로 달리기 — I 1km당 4\'12"~4\'23"/km · 400m(1바퀴) 1\'41"~1\'45" · 1회 1km 4\'12"~4\'23" (세트마다 같은 속도 유지)',
  '3️⃣ 세트 사이 회복: 200m 조깅 2분 — 멈추거나 걷지 말고 아주 가벼운 조깅으로 호흡을 고른 뒤 바로 다음 세트 출발!',
  '4️⃣ 반복: 총 6세트 — 회복을 끼고 6번째 세트까지 같은 페이스로 마무리 (마지막 세트도 힘을 아끼지 말고 일정하게)',
  '5️⃣ 쿨다운: 10분 천천히 조깅 · E 5\'22"~6\'25"/km → 마지막 2분은 걷기 + 스트레칭 5분',
  '📖 용어 설명 — VO₂max(I) 인터벌: 최대산소섭취량(몸이 1분간 쓸 수 있는 최대 산소량)을 자극하는 강한 페이스로 심폐 엔진 크기를 키우는 훈련입니다.',
];

test("단계 이름 → 색상 톤 — 워밍업 sky · 본훈련 blue · 회복 emerald · 반복/세트 amber · 쿨다운 slate", () => {
  assert.equal(sessionStepTone("워밍업"), "sky");
  assert.equal(sessionStepTone("워밍업 겸 조깅"), "sky");
  assert.equal(sessionStepTone("본훈련"), "blue");
  assert.equal(sessionStepTone("본훈련 1부"), "blue");
  assert.equal(sessionStepTone("2부 피니시"), "blue");
  assert.equal(sessionStepTone("회복"), "emerald");
  assert.equal(sessionStepTone("세트 사이 회복"), "emerald");
  assert.equal(sessionStepTone("구간 사이 회복"), "emerald");
  assert.equal(sessionStepTone("2부 전환·회복"), "emerald");
  assert.equal(sessionStepTone("반복"), "amber");
  assert.equal(sessionStepTone("반복/피니시"), "amber");
  assert.equal(sessionStepTone("쿨다운"), "slate");
  assert.equal(sessionStepTone("쿨다운/마무리"), "slate");
  assert.equal(sessionStepTone("스트라이드"), "blue");
});

test("템포 세션 — 5단계 카드 분리 · 페이스는 문장에서 빠져 칩으로 · 📖 용어 설명은 맨 아래 박스", () => {
  const parsed = parseSessionLines(TEMPO_MAIN);
  assert.equal(parsed.items.length, 5, "1️⃣~5️⃣ 다섯 단계");
  assert.equal(parsed.glossary.length, 1, "📖 줄은 items 에 섞이지 않는다");
  assert.deepEqual(
    parsed.items.map((it) => [it.type, it.order, it.label, it.tone]),
    [
      ["step", 1, "워밍업", "sky"],
      ["step", 2, "본훈련", "blue"],
      ["step", 3, "회복", "emerald"],
      ["step", 4, "피니시", "blue"],
      ["step", 5, "쿨다운", "slate"],
    ],
  );

  // 2️⃣ 본훈련 — 문장에 섞여 있던 페이스 3개가 칩으로 빠지고 본문은 깔끔해진다
  const main = parsed.items[1];
  assert.deepEqual(
    main.paceChips.map((c) => c.text),
    ['M 1km당 4\'51"~5\'18"/km', '400m(1바퀴) 1\'56"~2\'07"', "1회 1km 4'51\"~5'18\""],
  );
  assert.deepEqual(
    main.paceChips.map((c) => c.key),
    ["M", "M", "M"],
    "400m·1회 칩은 앞 칩의 존(M)을 이어받는다",
  );
  assert.equal(main.body, '30분 동안 쉬지 않고 대화는 짧게 가능하지만 집중이 필요한 "여유 있게 힘든" 속도 페이스로 달리기');
  for (const chipLike of ["1km당", "400m(1바퀴)", "1회 1km"]) {
    assert.equal(main.body.includes(chipLike), false, `본문에 페이스가 남지 않는다(${chipLike})`);
  }

  // 1️⃣ 워밍업 — "E 5'22"~6'25"/km" 칩 + 남은 문장에 빈 괄호·덧붙은 구분자 없음
  assert.deepEqual(parsed.items[0].paceChips.map((c) => c.text), ['E 5\'22"~6\'25"/km']);
  assert.equal(
    parsed.items[0].body,
    "조깅 15분 (대화가 편하게 가능한 아주 편안한 속도) + 드릴 4~5종(다리 스윙·A스킵 등) → 몸이 따뜻해지고 호흡이 편해지면 출발",
  );

  // 5️⃣ 쿨다운 — "조깅 · → 마지막" 처럼 구분자가 덩그러니 남지 않는다
  assert.deepEqual(parsed.items[4].paceChips.map((c) => c.text), ['E 5\'22"~6\'25"/km']);
  assert.equal(parsed.items[4].body, "10분 천천히 조깅 → 마지막 2분은 걷기 + 스트레칭 5분");

  // 📖 용어 설명 — 제목과 본문이 분리된 항목
  assert.equal(parsed.glossary[0].term, "M 페이스(Marathon pace)");
  assert.ok(parsed.glossary[0].desc.startsWith("마라톤 목표 기록을 그대로 나눈 대회 페이스"));
  assert.equal(parsed.glossary[0].desc.includes("용어 설명"), false, "라벨은 떨어져 나간다");
});

test("인터벌 세션 — 회복 문구 '걷지 말고' · 세트 숫자 '총 6세트'/'6번째 세트' 강조 조각", () => {
  const parsed = parseSessionLines(INTERVAL_MAIN);
  assert.equal(parsed.items.length, 5);

  // 3️⃣ 세트 사이 회복 — emerald + "걷지 말고" 굵게
  const recovery = parsed.items[2];
  assert.equal(recovery.tone, "emerald");
  assert.ok(recovery.segments.some((s) => s.kind === "recover" && s.text === "걷지 말고"), "걷지 말고 강조");
  assert.equal(recovery.body.includes("멈추거나 걷지 말고 아주 가벼운 조깅"), true);

  // 4️⃣ 반복 — amber + 세트 숫자 강조
  const repeat = parsed.items[3];
  assert.equal(repeat.tone, "amber");
  const setTexts = repeat.segments.filter((s) => s.kind === "set").map((s) => s.text);
  assert.deepEqual(setTexts, ["총 6세트", "6번째 세트"]);
  assert.equal(
    repeat.body,
    "총 6세트 — 회복을 끼고 6번째 세트까지 같은 페이스로 마무리 (마지막 세트도 힘을 아끼지 말고 일정하게)",
  );

  // 2️⃣ 본훈련 — I 존 칩 3개 · 끝의 괄호 안내는 남는다
  const main = parsed.items[1];
  assert.deepEqual(main.paceChips.map((c) => c.key), ["I", "I", "I"]);
  assert.ok(main.body.endsWith("(세트마다 같은 속도 유지)"));
  assert.equal(main.body.includes("1km당"), false);
});

test("세트·반복 숫자 강조 — '○km × ○' · '○m × ○' · '총 ○세트' · '○회'", () => {
  const setsOf = (text) => splitSessionEmphasis(text).filter((s) => s.kind === "set").map((s) => s.text);
  assert.deepEqual(setsOf("스트라이드 100m × 3~4 (80~90%, 걷기 회복 90초)"), ["100m × 3~4"]);
  assert.deepEqual(setsOf("1km × 6 세트로 달리기"), ["1km × 6 세트"]);
  assert.deepEqual(setsOf("총 4회 반복 — 마지막 회차까지"), ["총 4회"]);
  assert.deepEqual(setsOf("총 10세트 — 회복을 끼고 10번째 세트까지"), ["총 10세트", "10번째 세트"]);
  assert.deepEqual(setsOf("20분 × 2세트로 달리기"), ["2세트"]);
  // 회복 문구 강조
  const rec = splitSessionEmphasis("멈추거나 걷지 말고 완전히 숨을 고르며 회복").filter((s) => s.kind === "recover").map((s) => s.text);
  assert.deepEqual(rec, ["걷지 말고", "완전히 숨을 고르며"]);
});

test("옛 플랜(1️⃣~5️⃣ 없는 짧은 문장) 폴백 — 불릿/문단 카드로 깨짐 없이 그대로", () => {
  const oldPlan = ['조깅 65분 · E 5\'22"~6\'25"/km', "스트라이드 100m × 3~4 (80~90%, 걷기 회복 90초)"];
  const parsed = parseSessionLines(oldPlan);
  assert.equal(parsed.items.length, 2);
  assert.deepEqual(parsed.items.map((it) => it.type), ["note", "note"]);
  assert.equal(parsed.items[0].text, "조깅 65분");
  assert.deepEqual(parsed.items[0].paceChips.map((c) => c.text), ['E 5\'22"~6\'25"/km']);
  assert.equal(parsed.items[1].text, "스트라이드 100m × 3~4 (80~90%, 걷기 회복 90초)");
  assert.deepEqual(parsed.items[1].segments.filter((s) => s.kind === "set").map((s) => s.text), ["100m × 3~4"]);
  // 빈 입력 · 이상한 값도 버틴다
  assert.deepEqual(parseSessionLines([]), { items: [], glossary: [] });
  assert.deepEqual(parseSessionLines(null), { items: [], glossary: [] });
  assert.deepEqual(parseSessionLines([null, "", "   ", 42]), { items: [], glossary: [] });
});

test("줄 순서 보존 — LSD 의 번호 없는 팁 줄이 4️⃣ 와 5️⃣ 사이에 그대로 남는다", () => {
  const lsd = [
    "1️⃣ 워밍업: 처음 1km는 아주 천천히 조깅(E 1km당 5'22\"~6'25\"/km · 400m(1바퀴) 2'09\"~2'34\")으로 몸을 풀며 출발",
    "2️⃣ 본훈련: 19.5km LSD — E 1km당 5'22\"~6'25\"/km · 400m(1바퀴) 2'09\"~2'34\" (대화가 편하게 가능한 아주 편안한 속도, 대화 가능한 페이스)",
    "3️⃣ 회복: 없음 — 중간에 멈추거나 걷지 말고 대화 가능한 페이스로 끊지 않고 이어서 달립니다!",
    "4️⃣ 피니시: 후반 5km M 페이스 피니시 — 1km당 4'51\"~5'18\"/km · 400m(1바퀴) 1'56\"~2'07\" (대화는 짧게 가능하지만 집중이 필요한 \"여유 있게 힘든\" 속도, 지친 다리로 대회 후반 페이스 감각 익히기)",
    "5km마다 물 · 필요 시 에너지젤 · 후반 피니시 전 젤 1개로 탄수 보충",
    "5️⃣ 쿨다운: 마지막 1km는 속도를 낮춰 정리 조깅(E) → 걷기 2분 + 스트레칭 5분",
  ];
  const parsed = parseSessionLines(lsd);
  assert.deepEqual(parsed.items.map((it) => (it.type === "step" ? it.order : "note")), [1, 2, 3, 4, "note", 5]);
  const warmup = parsed.items[0];
  assert.equal(warmup.body, "처음 1km는 아주 천천히 조깅으로 몸을 풀며 출발", "빈 괄호 없이 매끄럽게");
  assert.deepEqual(warmup.paceChips.map((c) => c.key), ["E", "E"]);
  const finish = parsed.items[3];
  assert.deepEqual(finish.paceChips.map((c) => c.key), ["M", "M"], "존 표기가 없어도 앞 문장의 M 페이스에서 존을 고른다");
  assert.ok(finish.body.startsWith("후반 5km M 페이스 피니시 (대화는"));
});

test("레이스 데이 — '목표 페이스: …' 줄은 페이스 전부를 칩으로", () => {
  const parsed = parseSessionLines([
    '목표 페이스: 4\'56"~5\'02"/km (평균 4\'59"/km)',
    "전반: 목표보다 5~10초 여유 있게 · 중반 이후 목표 페이스 유지",
  ]);
  assert.equal(parsed.items[0].text, "목표 페이스");
  assert.deepEqual(parsed.items[0].paceChips.map((c) => c.text), ['4\'56"~5\'02"/km', '평균 4\'59"/km']);
  assert.equal(parsed.items[1].text, "전반: 목표보다 5~10초 여유 있게 · 중반 이후 목표 페이스 유지");
});

test("공용 컴포넌트 — 이중 불릿 금지 · 단계별 색상 카드 · space-y-2.5 · 페이스 미니 칩 · 슬레이트 용어 박스", () => {
  // 이중 불릿(• 1️⃣) 금지 — 불릿 문자 자체를 쓰지 않는다
  assert.equal(COMPONENT.includes("•"), false, "• 불릿 문자 없음");
  assert.equal(COMPONENT.includes("<span aria-hidden=\"true\" className=\"mt-1.5"), false, "단계 앞에 점 불릿 없음");
  // 단계별 카드 분리 + 충분한 여백
  assert.ok(COMPONENT.includes("space-y-2.5"), "단계 카드 사이 여백 space-y-2.5");
  assert.ok(COMPONENT.includes("rounded-xl border px-3 py-2.5"), "단계별 독립 둥근 카드");
  assert.ok(COMPONENT.includes("{item.badgeEmoji}") && COMPONENT.includes("{item.label}"), "번호+단계 이름 색상 배지");
  // 5색 배지 + 본훈련 진한 테두리
  for (const tone of ["sky", "blue", "emerald", "amber", "slate"]) {
    assert.ok(COMPONENT.includes(`${tone}: {`) || COMPONENT.includes(`${tone}:`), `${tone} 톤 스타일`);
  }
  assert.ok(COMPONENT.includes("border-blue-300 bg-blue-50/70"), "본훈련 blue 카드 살짝 진한 테두리");
  assert.ok(COMPONENT.includes("bg-amber-500 text-white"), "반복/세트 amber 배지");
  assert.ok(COMPONENT.includes("bg-emerald-100 text-emerald-800"), "회복 emerald 배지");
  assert.ok(COMPONENT.includes("bg-sky-100 text-sky-800"), "워밍업 sky 배지");
  assert.ok(COMPONENT.includes("bg-slate-600 text-white"), "쿨다운 slate 배지");
  // 강조 — 세트 숫자(앰버) · 회복 문구(에메랄드)
  assert.ok(COMPONENT.includes('seg.kind === "set"') && COMPONENT.includes("font-extrabold text-amber-700"), "세트 숫자 굵은 앰버 강조");
  assert.ok(COMPONENT.includes('seg.kind === "recover"') && COMPONENT.includes("font-extrabold text-emerald-700"), "회복 문구 굵은 에메랄드 강조");
  // 페이스 미니 컬러 칩 (존별 색)
  assert.ok(COMPONENT.includes("function PaceChips(") && COMPONENT.includes("CHIP_TONE_STYLE[chip.key]"), "페이스 미니 칩");
  assert.ok(COMPONENT.includes("E: \"bg-sky-50 text-sky-700 ring-sky-200\""));
  assert.ok(COMPONENT.includes("M: \"bg-blue-50 text-blue-700 ring-blue-200\""));
  assert.ok(COMPONENT.includes("T: \"bg-violet-50 text-violet-700 ring-violet-200\""));
  assert.ok(COMPONENT.includes("I: \"bg-rose-50 text-rose-700 ring-rose-200\""));
  assert.ok(COMPONENT.includes("R: \"bg-amber-50 text-amber-800 ring-amber-300\""));
  // 📖 용어 설명 — 맨 아래 은은한 슬레이트 박스 + 제목/본문 두 줄
  assert.ok(COMPONENT.includes("function GlossaryBox("), "용어 박스");
  assert.ok(COMPONENT.includes("rounded-xl bg-slate-100/80"), "은은한 슬레이트 배경");
  assert.ok(COMPONENT.includes("{title}") && COMPONENT.includes("{g.term}") && COMPONENT.includes("{g.desc}"), "제목·용어·본문 분리");
  // 옛 플랜 문단 카드
  assert.ok(COMPONENT.includes("function NoteCard(") && COMPONENT.includes("rounded-xl border border-slate-200 bg-white"), "옛 문장 문단 카드");
  // step 안에 불릿 점을 찍지 않는다 — 점(bg-sky-400)은 NoteCard 안에만 있다
  const stepCard = COMPONENT.slice(COMPONENT.indexOf("function StepCard("), COMPONENT.indexOf("function NoteCard("));
  assert.equal(stepCard.includes("rounded-full"), false, "단계 카드에는 불릿 점 없음(이중 불릿 금지)");
});

test("/home 팝업 아코디언 + /my-plan 날짜 상세 시트가 같은 공용 컴포넌트를 쓴다", () => {
  assert.ok(
    HOME_SLIDER.includes('import { TrainingSessionSteps } from "@/components/training-session-steps"'),
    "홈 팝업 import",
  );
  assert.ok(HOME_SLIDER.includes("<TrainingSessionSteps") && HOME_SLIDER.includes("lines={mainLines}"), "홈 팝업 사용");
  assert.ok(MY_PLAN.includes('import { TrainingSessionSteps } from "@/components/training-session-steps"'), "마이플랜 import");
  assert.ok(
    MY_PLAN.includes("<TrainingSessionSteps") && MY_PLAN.includes("lines={card.day.main}"),
    "마이플랜 날짜 상세 시트 사용",
  );
  // 마이플랜 날짜 상세의 옛 main 불릿 리스트는 공용 컴포넌트로 교체됐다
  assert.equal(MY_PLAN.includes("card.day.main.map("), false, "옛 main.map 리스트 제거");
});
