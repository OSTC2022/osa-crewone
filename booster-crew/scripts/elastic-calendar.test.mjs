/**
 * 고무줄 달력(elastic calendar) — 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/elastic-calendar.test.mjs)
 *
 *  · lib/elastic-calendar.ts — 드래그 클램프 · 러버밴드 감쇠 · 1주 접힘/펼침 스냅 · 제목 미리보기 줄 수 · 저장값 파싱
 *  · components/use-elastic-calendar.ts · components/elastic-calendar-handle.tsx — 훅·핸들 연결 확인
 *  · components/crew-calendar-board.tsx · components/public-calendar-rsvp.tsx — 두 달력 모두 같은 핸들을 쓴다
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
  ELASTIC_BOARD_CONFIG,
  ELASTIC_PUBLIC_CONFIG,
  ELASTIC_SETTLE_CSS,
  ELASTIC_STORAGE_PREFIX,
  clampElasticRowPx,
  elasticDefaultRowPx,
  elasticDragUpdate,
  elasticPreviewLineCount,
  elasticRelease,
  elasticRowHeight,
  elasticStorageKey,
  elasticTapToggle,
  parseElasticStoredState,
  serializeElasticState,
} = await import("../lib/elastic-calendar.ts");

const CFG = ELASTIC_BOARD_CONFIG;

/* ── 기본값 · 클램프 ── */

test("기본 한 주 높이 — 모바일/데스크톱 분리, 크루 캘린더 54/68 · 공개 캘린더 46/56", () => {
  assert.equal(elasticDefaultRowPx(CFG, false), 54);
  assert.equal(elasticDefaultRowPx(CFG, true), 68);
  assert.equal(elasticDefaultRowPx(ELASTIC_PUBLIC_CONFIG, false), 46);
  assert.equal(elasticDefaultRowPx(ELASTIC_PUBLIC_CONFIG, true), 56);
});

test("클램프 — 범위 안은 그대로 · 아래는 최소 · 위는 최대 · 이상값은 기본값", () => {
  assert.equal(clampElasticRowPx(80, CFG), 80);
  assert.equal(clampElasticRowPx(10, CFG), CFG.minRowPx);
  assert.equal(clampElasticRowPx(999, CFG), CFG.maxRowPx);
  assert.equal(clampElasticRowPx(Number.NaN, CFG), CFG.defaultRowPx);
  assert.equal(clampElasticRowPx(Number.POSITIVE_INFINITY, CFG), CFG.defaultRowPx);
});

/* ── 러버밴드 감쇠 ── */

test("러버밴드 — 범위 안이면 그대로, 최대 밖은 감쇠되어 늘어나고 상한(maxOverflowPx)에서 멈춘다", () => {
  const inside = elasticRowHeight(90, CFG);
  assert.deepEqual(inside, { rowPx: 90, overshootPx: 0, phase: "normal" });
  assert.equal(elasticRowHeight(CFG.maxRowPx, CFG).phase, "normal");

  // 최대 +20 당김 → 20 × 0.32 = 6.4 만 늘어난다 (전부 반영되지 않음)
  const over = elasticRowHeight(CFG.maxRowPx + 20, CFG);
  assert.equal(over.phase, "rubber-max");
  assert.equal(over.overshootPx, 20);
  assert.ok(over.rowPx > CFG.maxRowPx && over.rowPx < CFG.maxRowPx + 20);
  assert.ok(Math.abs(over.rowPx - (CFG.maxRowPx + 20 * CFG.rubberFactor)) < 1e-9);

  // 아무리 당겨도 시각 초과분은 maxOverflowPx 를 넘지 않는다
  const far = elasticRowHeight(CFG.maxRowPx + 5000, CFG);
  assert.equal(far.phase, "rubber-max");
  assert.ok(Math.abs(far.rowPx - (CFG.maxRowPx + CFG.maxOverflowPx)) < 1e-9);

  // 저항이 점점 세진다 — 같은 추가 당김에 대한 높이 증가분이 첫 구간보다 작다
  const first = elasticRowHeight(CFG.maxRowPx + 10, CFG).rowPx - CFG.maxRowPx;
  const second = elasticRowHeight(CFG.maxRowPx + 20, CFG).rowPx - elasticRowHeight(CFG.maxRowPx + 10, CFG).rowPx;
  assert.ok(second <= first + 1e-9);
});

test("러버밴드 — 최소 밖은 감쇠되어 줄고 0 아래로 내려가지 않는다", () => {
  const under = elasticRowHeight(CFG.minRowPx - 20, CFG);
  assert.equal(under.phase, "rubber-min");
  assert.equal(under.overshootPx, 20);
  assert.ok(under.rowPx < CFG.minRowPx && under.rowPx > 0);
  assert.ok(Math.abs(under.rowPx - (CFG.minRowPx - 20 * CFG.rubberFactor)) < 1e-9);

  const far = elasticRowHeight(-1000, CFG);
  assert.ok(far.rowPx >= 0);
});

/* ── 드래그(펼침) ── */

test("펼침 드래그 아래로 → 주 높이가 따라 늘고 최대 밖은 러버밴드", () => {
  const grow = elasticDragUpdate({ mode: "expanded", startRowPx: 54, deltaY: 30 }, CFG);
  assert.equal(grow.phase, "normal");
  assert.equal(grow.rawRowPx, 84);
  assert.equal(grow.rowPx, 84);
  assert.equal(grow.willCollapse, false);
  assert.equal(grow.overshootPx, 0);

  const over = elasticDragUpdate({ mode: "expanded", startRowPx: CFG.maxRowPx, deltaY: 40 }, CFG);
  assert.equal(over.phase, "rubber-max");
  assert.ok(over.rowPx < CFG.maxRowPx + 40);
  assert.ok(over.rowPx <= CFG.maxRowPx + CFG.maxOverflowPx);
});

test("펼침 드래그 위로 → 부드럽게 줄고, 최소 높이까지는 접히지 않는다", () => {
  const shrink = elasticDragUpdate({ mode: "expanded", startRowPx: 100, deltaY: -30 }, CFG);
  assert.equal(shrink.phase, "normal");
  assert.equal(shrink.rawRowPx, 70);
  assert.equal(shrink.rowPx, 70);
  assert.equal(shrink.willCollapse, false);

  // 최소 높이에 닿은 직후 — 아직 접힘 아님, 진행률만 오른다
  const atMin = elasticDragUpdate({ mode: "expanded", startRowPx: 54, deltaY: -(54 - CFG.minRowPx) }, CFG);
  assert.equal(atMin.rawRowPx, CFG.minRowPx);
  assert.equal(atMin.willCollapse, false);
  assert.equal(atMin.collapseProgress, 0);

  const pull = elasticDragUpdate({ mode: "expanded", startRowPx: CFG.minRowPx, deltaY: -10 }, CFG);
  assert.equal(pull.phase, "rubber-min");
  assert.ok(pull.rowPx < CFG.minRowPx);
  assert.equal(pull.willCollapse, false);
  assert.ok(pull.collapseProgress > 0 && pull.collapseProgress < 1);
});

test("펼침 드래그 — 최소 높이보다 collapsePullPx 더 위로 당기면 1주 접힘 스냅 예고", () => {
  const threshold = CFG.collapsePullPx;
  const justBefore = elasticDragUpdate(
    { mode: "expanded", startRowPx: CFG.minRowPx, deltaY: -(threshold - 1) },
    CFG,
  );
  assert.equal(justBefore.willCollapse, false);
  const atThreshold = elasticDragUpdate({ mode: "expanded", startRowPx: CFG.minRowPx, deltaY: -threshold }, CFG);
  assert.equal(atThreshold.willCollapse, true);
  assert.equal(atThreshold.collapseProgress, 1);

  // 기본 높이(54)에서 한 번에 위로 쭉 — 최소(34)까지 20 + 접힘 문턱 44 = 64px 부터
  assert.equal(elasticDragUpdate({ mode: "expanded", startRowPx: 54, deltaY: -63 }, CFG).willCollapse, false);
  assert.equal(elasticDragUpdate({ mode: "expanded", startRowPx: 54, deltaY: -64 }, CFG).willCollapse, true);
});

/* ── 손을 뗀 뒤 ── */

test("손을 떼면 — 범위 안은 그 높이 유지 · 러버밴드로 넘친 값은 범위 안으로 스프링 복원", () => {
  assert.deepEqual(elasticRelease({ mode: "expanded", startRowPx: 54, deltaY: 26 }, CFG), {
    mode: "expanded",
    rowPx: 80,
  });
  // 최대 밖으로 80px 더 당겼다 놓으면 → 딱 최대 높이로 복원
  assert.deepEqual(elasticRelease({ mode: "expanded", startRowPx: CFG.maxRowPx, deltaY: 80 }, CFG), {
    mode: "expanded",
    rowPx: CFG.maxRowPx,
  });
  // 최소 밖으로 10px 더 당겼다 놓으면 → 딱 최소 높이로 복원
  assert.deepEqual(elasticRelease({ mode: "expanded", startRowPx: CFG.minRowPx, deltaY: -10 }, CFG), {
    mode: "expanded",
    rowPx: CFG.minRowPx,
  });
});

test("손을 떼면 — 접힘 문턱을 넘겼으면 선택 주 1주 뷰로 스냅(기본 높이), 아니면 펼침", () => {
  assert.deepEqual(elasticRelease({ mode: "expanded", startRowPx: 54, deltaY: -70 }, CFG), {
    mode: "collapsed",
    rowPx: CFG.defaultRowPx,
  });
  // 접힘 문턱 직전(−63)은 펼침 유지 · 최소 높이로 스냅
  assert.deepEqual(elasticRelease({ mode: "expanded", startRowPx: 54, deltaY: -63 }, CFG), {
    mode: "expanded",
    rowPx: CFG.minRowPx,
  });
});

test("접힘 상태 — 아래로 expandPullPx 이상 당기면 펼침(마지막 펼침 높이 복원), 아니면 접힘 유지", () => {
  const small = elasticDragUpdate({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: 8 }, CFG);
  assert.equal(small.willExpand, false);
  assert.equal(small.willCollapse, false);
  assert.ok(small.rowPx > CFG.defaultRowPx && small.rowPx <= CFG.defaultRowPx + CFG.maxOverflowPx);

  const at = elasticDragUpdate({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: CFG.expandPullPx }, CFG);
  assert.equal(at.willExpand, true);
  assert.equal(at.willCollapse, false);

  // 위로 더 밀면 아무 일도 없다
  const up = elasticDragUpdate({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: -50 }, CFG);
  assert.equal(up.willExpand, false);
  assert.equal(up.rowPx, CFG.defaultRowPx);

  assert.deepEqual(
    elasticRelease({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: 30, restoreRowPx: 96 }, CFG),
    { mode: "expanded", rowPx: 96 },
  );
  // restoreRowPx 가 없으면 기본 높이로, 범위 밖이면 클램프
  assert.deepEqual(elasticRelease({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: 30 }, CFG), {
    mode: "expanded",
    rowPx: CFG.defaultRowPx,
  });
  assert.deepEqual(
    elasticRelease({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: 30, restoreRowPx: 9999 }, CFG),
    { mode: "expanded", rowPx: CFG.maxRowPx },
  );
  assert.deepEqual(elasticRelease({ mode: "collapsed", startRowPx: CFG.defaultRowPx, deltaY: 4 }, CFG), {
    mode: "collapsed",
    rowPx: CFG.defaultRowPx,
  });
});

test("탭 토글 — 펼침 → 접힘(기본 높이) · 접힘 → 펼침(마지막 펼침 높이 복원·클램프)", () => {
  assert.deepEqual(elasticTapToggle("expanded", 88, CFG), { mode: "collapsed", rowPx: CFG.defaultRowPx });
  assert.deepEqual(elasticTapToggle("collapsed", 88, CFG), { mode: "expanded", rowPx: 88 });
  assert.deepEqual(elasticTapToggle("collapsed", 9999, CFG), { mode: "expanded", rowPx: CFG.maxRowPx });
  assert.deepEqual(elasticTapToggle("collapsed", Number.NaN, CFG), { mode: "expanded", rowPx: CFG.defaultRowPx });
});

/* ── 제목 미리보기 줄 수 ── */

test("제목 미리보기 — 기본 높이(≤60)에서는 0줄, 늘린 만큼 15px 마다 한 줄, 최대 3줄", () => {
  assert.equal(elasticPreviewLineCount(CFG.defaultRowPx), 0);
  assert.equal(elasticPreviewLineCount(60), 0);
  assert.equal(elasticPreviewLineCount(74), 0);
  assert.equal(elasticPreviewLineCount(75), 1);
  assert.equal(elasticPreviewLineCount(90), 2);
  assert.equal(elasticPreviewLineCount(105), 3);
  assert.equal(elasticPreviewLineCount(CFG.maxRowPx), 3);
  assert.equal(elasticPreviewLineCount(Number.NaN), 0);
  // 공개 캘린더 기본(46px)도 점만
  assert.equal(elasticPreviewLineCount(ELASTIC_PUBLIC_CONFIG.defaultRowPx), 0);
  // 임계값을 바꿀 수 있다
  assert.equal(elasticPreviewLineCount(54, 40, 10, 2), 1);
});

/* ── localStorage 기억 ── */

test("저장/복원 — 모드·마지막 펼침 높이를 왕복하고, 깨진 값·이상한 모드는 null · 범위 밖은 클램프", () => {
  assert.equal(elasticStorageKey("board"), `${ELASTIC_STORAGE_PREFIX}:board`);

  const saved = serializeElasticState("expanded", 88.4, CFG);
  assert.deepEqual(parseElasticStoredState(saved, CFG), { mode: "expanded", rowPx: 88 });
  const collapsed = serializeElasticState("collapsed", 100, CFG);
  assert.deepEqual(parseElasticStoredState(collapsed, CFG), { mode: "collapsed", rowPx: 100 });

  assert.equal(parseElasticStoredState(null, CFG), null);
  assert.equal(parseElasticStoredState("", CFG), null);
  assert.equal(parseElasticStoredState("not-json", CFG), null);
  assert.equal(parseElasticStoredState("null", CFG), null);
  assert.equal(parseElasticStoredState(JSON.stringify({ mode: "weird", rowPx: 80 }), CFG), null);
  assert.equal(parseElasticStoredState(JSON.stringify({ rowPx: 80 }), CFG), null);

  // 범위 밖 높이는 클램프 · 숫자가 아니면 기본값
  assert.deepEqual(parseElasticStoredState(JSON.stringify({ mode: "expanded", rowPx: 9999 }), CFG), {
    mode: "expanded",
    rowPx: CFG.maxRowPx,
  });
  assert.deepEqual(parseElasticStoredState(JSON.stringify({ mode: "expanded", rowPx: 1 }), CFG), {
    mode: "expanded",
    rowPx: CFG.minRowPx,
  });
  assert.deepEqual(parseElasticStoredState(JSON.stringify({ mode: "expanded", rowPx: "oops" }), CFG), {
    mode: "expanded",
    rowPx: CFG.defaultRowPx,
  });
  // 문자열 숫자는 받아 준다
  assert.deepEqual(parseElasticStoredState(JSON.stringify({ mode: "expanded", rowPx: "76" }), CFG), {
    mode: "expanded",
    rowPx: 76,
  });
  // 직렬화는 항상 범위 안·반올림
  assert.equal(JSON.parse(serializeElasticState("expanded", 9999, CFG)).rowPx, CFG.maxRowPx);
  assert.equal(JSON.parse(serializeElasticState("expanded", 70.6, CFG)).rowPx, 71);
});

/* ── 연결 확인 (훅 · 핸들 · 두 달력) ── */

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("공용 훅 — 포인터드래그·탭·localStorage 복원·스프링 전환을 lib/elastic-calendar 순수 함수로 처리", () => {
  const HOOK = read("components/use-elastic-calendar.ts");
  assert.match(HOOK, /elasticDragUpdate\(/);
  assert.match(HOOK, /elasticRelease\(/);
  assert.match(HOOK, /elasticTapToggle\(/);
  assert.match(HOOK, /parseElasticStoredState\(/);
  assert.match(HOOK, /serializeElasticState\(/);
  assert.match(HOOK, /setPointerCapture\(event\.pointerId\)/);
  // 마운트 후 useEffect 에서만 복원 — 서버 렌더와 첫 클라이언트 렌더가 같은 기본값(hydration 안전)
  assert.match(HOOK, /useEffect\(\(\) => \{[\s\S]*window\.localStorage\.getItem\(fullStorageKey\)/);
  assert.match(HOOK, /rowTransition: isDragging \? "none" : ELASTIC_SETTLE_CSS/);
  assert.ok(HOOK.includes("addEventListener(\"pointermove\""));
  assert.ok(HOOK.includes("addEventListener(\"pointercancel\""));
});

test("공용 핸들 — touch-action none · 슬림 파란 `=` 두 줄 · 접힘/펼침 예고 강조", () => {
  const HANDLE = read("components/elastic-calendar-handle.tsx");
  assert.match(HANDLE, /touch-none/);
  assert.match(HANDLE, /cursor-row-resize/);
  // `=` 블루톤 슬림 바 두 줄
  const bars = HANDLE.match(/block h-\[3px\] rounded-full/g) ?? [];
  assert.equal(bars.length, 2);
  assert.match(HANDLE, /bg-sky-300/);
  assert.match(HANDLE, /willCollapse/);
  assert.match(HANDLE, /willExpand/);
  assert.match(HANDLE, /aria-expanded=\{mode === "expanded"\}/);
  assert.ok(ELASTIC_SETTLE_CSS.includes("cubic-bezier"));
});

test("두 달력 모두 같은 고무줄 핸들·훅을 쓰고, 주(행)를 6주로 나눠 grid-template-rows 0fr ↔ 1fr 로 접는다", () => {
  const BOARD = read("components/crew-calendar-board.tsx");
  const PUBLIC = read("components/public-calendar-rsvp.tsx");

  for (const [name, src] of [
    ["crew-calendar-board", BOARD],
    ["public-calendar-rsvp", PUBLIC],
  ]) {
    assert.ok(src.includes("<ElasticCalendarHandle"), `${name}: ElasticCalendarHandle 미사용`);
    assert.ok(src.includes("useElasticCalendar("), `${name}: useElasticCalendar 미사용`);
    assert.ok(src.includes("ELASTIC_ROW_COLLAPSE_CSS"), `${name}: 주 접힘 전환 미사용`);
    assert.ok(src.includes("gridTemplateRows: collapsed ? \"0fr\" : \"1fr\""), `${name}: 0fr 접힘 누락`);
    assert.ok(src.includes("height: elasticCalendar.rowPx"), `${name}: 한 주 높이 동적 스타일 누락`);
    assert.ok(src.includes("isWeekRowCollapsed("), `${name}: 선택 주 1주 뷰 판정 누락`);
    // 고정 높이 셀 클래스가 남아 있으면 늘어나지 않는다
    assert.ok(!src.includes("h-[54px]"), `${name}: 고정 셀 높이 h-[54px] 잔존`);
    assert.ok(!src.includes("h-[46px]"), `${name}: 고정 셀 높이 h-[46px] 잔존`);
  }

  // 크루 캘린더 — 반짝 핸들(testId) + 늘리면 점 아래 제목 미리보기
  assert.ok(BOARD.includes("testId=\"calendar-elastic-handle\""));
  assert.ok(BOARD.includes("elasticPreviewLineCount(elasticCalendar.rowPx)"));
  assert.ok(BOARD.includes("calendar-cell-preview-"));
  assert.ok(BOARD.includes("storageKey: \"board\""));
  // 공개 캘린더 — 기존 핸들 testId·data-view 유지(하위 호환)
  assert.ok(PUBLIC.includes("testId=\"public-calendar-view-toggle\""));
  assert.ok(PUBLIC.includes("data-view={calView}"));
  assert.ok(PUBLIC.includes("storageKey: \"public\""));
});

test("QA 미리보기 — 두 달력을 실DB 없이 렌더하고 production 에서는 404", () => {
  const PREVIEW = read("app/(site)/preview/calendar-elastic/page.tsx");
  assert.ok(PREVIEW.includes("CrewCalendarBoard"));
  assert.ok(PREVIEW.includes("PublicCalendarRsvp"));
  assert.ok(PREVIEW.includes('surface === "public"'));
  assert.ok(PREVIEW.includes('process.env.VERCEL_ENV === "production"'));
  assert.ok(PREVIEW.includes("notFound()"));
});
