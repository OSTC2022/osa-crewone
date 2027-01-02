/**
 * /me(러닝 기록 · 마일리지) 빈 화면 P0 회귀 방지 + 시계 미연동/기록 0건 빈 상태 카드 단위 테스트
 *   실행: node --test scripts/me-empty-state.test.mjs   (booster-crew 폴더에서)
 *
 *  회귀 원인: 무소속(crewless) 회원이 MY CARD 「마일리지」(/me?tab=logs&focus=1)로 들어오면
 *    focusSection="records" 인데 모든 본문 카드가 `!crewless` 안에 있어 헤더(← 러닝 기록)와 푸터 사이가 빈 화면이었다.
 *
 *  · lib/me-sections.ts 계획 함수를 무소속 × 시계/기록 × 모든 tab(vdot/records/badges) × focus × 뱃지 유무 전수 조합으로 검증
 *    → hasBody 항상 true(본문이 절대 비지 않음) · 목적 섹션 노출 · 기록 0건이면 ⌚ 시계 연동하기 빈 상태 카드 노출
 *  · i18n meEmptyState (KO/EN): 문구 고정 · 키 구조 일치 · 빈 값 없음 · placeholder 일치 · EN 한글 0
 *  · components/me-view.tsx: 모든 본문 섹션이 plan 으로만 렌더 · ⌚ 시계 연동하기(기존 모달) · ActivityFileUpload 재사용
 *  · components/activity-file-upload.tsx: cta 변형(.FIT/.GPX multiple 파일 선택기 바로 열림)
 *  · app/(site)/me/page.tsx: 무소속 분기에서도 focusMode · initialTab 을 MeView 로 그대로 전달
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

const { planMeSections, resolveFocusSection } = await import("../lib/me-sections.ts");
const { KO, EN } = await import("../lib/i18n/messages.ts");

const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const HANGUL = /[\uAC00-\uD7A3]/;

function placeholders(value) {
  return [...String(value).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

const TABS = ["vdot", "records", "badges"];
const COUNTS = [0, 1, 3];
const BADGES = [0, 2];

test("planMeSections — 모든 조합(무소속 × focus × tab × 기록 수 × 뱃지 수)에서 본문이 절대 비지 않는다", () => {
  let combos = 0;
  for (const crewless of [false, true]) {
    for (const focusMode of [false, true]) {
      for (const initialTab of TABS) {
        for (const recordsCount of COUNTS) {
          for (const badgesCount of BADGES) {
            combos += 1;
            const label = JSON.stringify({ crewless, focusMode, initialTab, recordsCount, badgesCount });
            const plan = planMeSections({ crewless, focusMode, initialTab, recordsCount, badgesCount });

            // 1) 불변식 — 본문 섹션이 하나 이상 반드시 그려진다(빈 흰 화면 0)
            const bodyFlags = [
              plan.showSummary,
              plan.showWatchSections,
              plan.showCardSlider,
              plan.showManualInput,
              plan.showVdotFocus,
              plan.showRecords || plan.showBadges || plan.showBadgesEmpty,
              plan.showBadges,
            ];
            assert.equal(plan.hasBody, true, `hasBody=false ${label}`);
            assert.ok(bodyFlags.some(Boolean), `본문 섹션 0개 ${label}`);
            // 2) 시계 연동 모달은 누구에게나 항상 마운트
            assert.equal(plan.showWatchModal, true, `showWatchModal=false ${label}`);
            // 3) 포커스 모드 — 목적 섹션을 정확히 연다
            if (focusMode) {
              assert.equal(plan.focusSection, initialTab, `focusSection ${label}`);
              if (initialTab === "records") assert.equal(plan.showRecords, true, `포커스 러닝 기록 ${label}`);
              if (initialTab === "vdot") assert.equal(plan.showVdotFocus, true, `포커스 VDOT ${label}`);
              if (initialTab === "badges") {
                assert.equal(plan.showBadges, badgesCount > 0, `포커스 뱃지 ${label}`);
                assert.equal(plan.showBadgesEmpty, badgesCount === 0, `포커스 뱃지 빈 상태 ${label}`);
              }
            } else {
              assert.equal(plan.focusSection, null, `focusSection null ${label}`);
            }
            // 4) 무소속도 크루원과 같은 개인 기록 화면 — 일반 화면은 2장 슬라이더(VDOT ↔ 러닝 기록),
            //    포커스 러닝 기록은 러닝 기록 카드 단독으로 반드시 보인다.
            if (crewless && !focusMode) {
              assert.equal(plan.showCardSlider, true, `무소속 일반 화면 슬라이더 ${label}`);
              assert.equal(plan.showWatchSections, true, `무소속 가민 연동 섹션 ${label}`);
              assert.equal(plan.showSummary, true, `무소속 개인 요약 ${label}`);
              assert.equal(plan.showRecords, false, `무소속 일반 화면 기록은 슬라이더 안 ${label}`);
            }
            if (crewless && focusMode && initialTab === "records") {
              assert.equal(plan.showRecords, true, `무소속 포커스 러닝 기록 카드 ${label}`);
            }
            // 5) 기록 0건이면 ⌚ 시계 연동하기 빈 상태 카드 (러닝 기록 카드가 단독으로 보이든 슬라이더 안에 있든)
            assert.equal(
              plan.showWatchEmptyCard,
              recordsCount === 0 && (plan.showRecords || plan.showCardSlider),
              `빈 상태 카드 ${label}`,
            );
          }
        }
      }
    }
  }
  assert.equal(combos, 2 * 2 * 3 * 3 * 2, "전수 조합 수");
});

test("빈 화면 회귀 시나리오 — 무소속 + 시계 미연동 + 기록 0건 + tab=logs/focus=1", () => {
  for (const initialTab of ["records", "vdot", "badges"]) {
    for (const focusMode of [true, false]) {
      for (const recordsCount of [0, 5]) {
        const plan = planMeSections({ crewless: true, focusMode, initialTab, recordsCount, badgesCount: 0 });
        // 회귀 당시: crewless + focusSection="records" → 모든 카드가 !crewless 안이라 아무것도 안 그려졌다
        assert.equal(plan.showRecords, initialTab === "records" && focusMode, "무소속 포커스 러닝 기록 카드");
        assert.equal(plan.showCardSlider, !focusMode, "무소속 일반 화면 2장 슬라이더(VDOT ↔ 러닝 기록)");
        if (recordsCount === 0) {
          assert.equal(plan.showWatchEmptyCard, plan.showRecords || plan.showCardSlider, "기록 0건 → 시계 연동하기 빈 상태 카드");
        } else {
          assert.equal(plan.showWatchEmptyCard, false, "기록 있으면 빈 상태 카드 없음");
        }
        // 무소속 일반 화면도 개인 기록 화면 전체(요약·시계 섹션·슬라이더·직접 입력)를 본다
        if (!focusMode) {
          assert.equal(plan.showSummary, true);
          assert.equal(plan.showWatchSections, true);
          assert.equal(plan.showCardSlider, true);
          assert.equal(plan.showManualInput, true);
        }
      }
    }
  }
  assert.equal(resolveFocusSection(true, "records"), "records");
  assert.equal(resolveFocusSection(true, "badges"), "badges");
  assert.equal(resolveFocusSection(true, "vdot"), "vdot");
  assert.equal(resolveFocusSection(false, "records"), null);
});

test("크루원 일반 화면 무회귀 — 요약 · 시계 섹션 · 2장 슬라이더 · 직접 입력 · 뱃지", () => {
  const plan = planMeSections({ crewless: false, focusMode: false, initialTab: "vdot", recordsCount: 13, badgesCount: 4 });
  assert.equal(plan.focusSection, null);
  assert.equal(plan.showSummary, true);
  assert.equal(plan.showWatchSections, true);
  assert.equal(plan.showCardSlider, true);
  assert.equal(plan.showManualInput, true);
  assert.equal(plan.showBadges, true);
  assert.equal(plan.showBadgesEmpty, false);
  assert.equal(plan.showVdotFocus, false);
  assert.equal(plan.showRecords, false);
  assert.equal(plan.showWatchEmptyCard, false);
  // 크루원 + 기록 0건 (일반 화면) → 슬라이더 안 러닝 기록 카드에 ⌚ 빈 상태 카드
  const zero = planMeSections({ crewless: false, focusMode: false, initialTab: "vdot", recordsCount: 0, badgesCount: 0 });
  assert.equal(zero.showCardSlider, true);
  assert.equal(zero.showWatchEmptyCard, true, "슬라이더 안 러닝 기록 카드도 기록 0건이면 빈 상태 카드");
  assert.equal(zero.hasBody, true);
  // 크루원 + 기록 0건 + 포커스 러닝 기록 → 빈 상태 카드
  const zeroFocus = planMeSections({ crewless: false, focusMode: true, initialTab: "records", recordsCount: 0, badgesCount: 0 });
  assert.equal(zeroFocus.showRecords, true);
  assert.equal(zeroFocus.showWatchEmptyCard, true);
});

test("meEmptyState 사전 — KO·EN 키 구조 · 빈 값 · placeholder · EN 한글 0 · 필수 문구 고정", () => {
  const ko = KO.meEmptyState;
  const en = EN.meEmptyState;
  assert.ok(ko && typeof ko === "object", "KO.meEmptyState 없음");
  assert.ok(en && typeof en === "object", "EN.meEmptyState 없음");
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort(), "KO/EN 키 구조 불일치");
  for (const key of Object.keys(ko)) {
    assert.ok(typeof ko[key] === "string" && ko[key].trim(), `KO.meEmptyState.${key} 빈 값`);
    assert.ok(typeof en[key] === "string" && en[key].trim(), `EN.meEmptyState.${key} 빈 값`);
    assert.deepEqual(placeholders(ko[key]), placeholders(en[key]), `${key} placeholder 불일치`);
    assert.equal(HANGUL.test(en[key]), false, `EN.meEmptyState.${key} 에 한글`);
  }
  // 브리프 고정 문구
  assert.equal(KO.meEmptyState.title, "아직 연동된 시계·러닝 기록이 없어요");
  assert.equal(EN.meEmptyState.title, "No watch linked or running logs yet");
  assert.equal(KO.meEmptyState.watchButton, "시계 연동하기");
  assert.equal(EN.meEmptyState.watchButton, "Connect a watch");
  // 보조 버튼 — .FIT / .GPX 파일 올리기 (KO) / 영문에는 한글 0
  assert.equal(KO.meQuickActions.uploadLabelFull, ".FIT / .GPX 파일 올리기");
  assert.match(EN.meQuickActions.uploadLabelFull, /\.FIT \/ \.GPX/);
  assert.equal(HANGUL.test(EN.meQuickActions.uploadLabelFull), false);
  assert.equal(KO.meQuickActions.uploadLabel, "파일 올리기", "기존 컴팩트 칩 라벨 유지");
});

test("me-view.tsx — 본문 섹션이 모두 plan 으로만 렌더 · 무소속 게이트 제거 · 빈 상태 카드/모달 공용", () => {
  const src = read("components/me-view.tsx");
  // 계획 함수 사용
  assert.match(src, /import \{ planMeSections \} from "@\/lib\/me-sections"/);
  assert.match(src, /const plan = planMeSections\(\{[\s\S]{0,220}recordsCount: records\.length,[\s\S]{0,80}badgesCount: badges\.length,/);
  assert.match(src, /const focusSection = plan\.focusSection;/);
  // 회귀의 원인이던 게이트가 남아 있지 않다
  assert.doesNotMatch(src, /\{!crewless && \(/, "본문 전체를 감싸던 !crewless 게이트 제거");
  assert.doesNotMatch(src, /\{crewless && focusSection === null && recordsCard\}/, "무소속 단독 recordsCard 분기 제거");
  assert.doesNotMatch(src, /아직 기록이 없습니다\./, "옛 빈 문구 제거 — ⌚ 빈 상태 카드로 대체");
  // 모든 본문 섹션이 plan boolean 으로 렌더
  assert.match(src, /\{plan\.showWatchSections \? watchSections : null\}/);
  assert.match(src, /\{plan\.showCardSlider \? \(/);
  assert.match(src, /\{plan\.showVdotFocus \? <div data-testid="me-focus-vdot">\{vdotCardNode\}<\/div> : null\}/);
  assert.match(src, /\{plan\.showRecords \? \([\s\S]{0,160}recordsCard/);
  assert.match(src, /\{plan\.showManualInput \? \(/);
  assert.match(src, /\{plan\.showBadges \? \(/);
  assert.match(src, /\{plan\.showBadgesEmpty \? \(/);
  assert.match(src, /\{plan\.showSummary \? \(/, "요약 섹션도 plan");
  assert.match(src, /\{plan\.showWatchModal \? \([\s\S]{0,200}<CrewModal/, "시계 연동 모달은 무소속 포함 공용");
  // 포커스 러닝 기록 포커스 바(헤더) 유지
  assert.match(src, /data-testid="me-focus-bar"/);
  assert.match(src, /focusSection === "records" \? "러닝 기록"/);
  assert.match(src, /data-testid=\{focusSection === "records" \? "me-focus-records" : undefined\}/);
  // 빈 상태 카드 — ⌚ 아이콘 · 제목 · [⌚ 시계 연동하기](setWatchOpen) · [📁 .FIT / .GPX 파일 올리기](ActivityFileUpload cta)
  const cardStart = src.indexOf('data-testid="me-watch-empty"');
  assert.ok(cardStart > 0, "me-watch-empty 카드 없음");
  const card = src.slice(cardStart - 400, cardStart + 3600);
  assert.match(card, /data-testid="me-watch-empty-icon"[\s\S]{0,400}⌚/, "⌚ 아이콘");
  assert.match(card, /\{meEmpty\.title\}/, "빈 상태 제목 i18n");
  assert.match(card, /data-testid="me-watch-empty-connect"[\s\S]{0,400}onClick=\{\(\) => setWatchOpen\(true\)\}/, "⌚ 시계 연동하기 → 기존 시계 연동 모달");
  assert.match(card, /\{meEmpty\.watchButton\}/, "시계 연동하기 문구");
  assert.match(card, /<ActivityFileUpload[\s\S]{0,200}testId="me-empty-activity-import"[\s\S]{0,120}variant="cta"/, ".FIT/.GPX 파일 올리기 보조 버튼");
  assert.match(src, /\{plan\.showWatchEmptyCard \? \(\s*watchEmptyCard/, "기록 0건이면 빈 상태 카드 렌더");
  // 빈 상태일 때 액션 바 [파일 올리기] 칩은 중복하지 않는다(신발장 · 월 공유와 조화)
  assert.match(src, /const showUploadChip = records\.length > 0;/);
  assert.match(src, /\{showUploadChip \? \(\s*<ActivityFileUpload testId="activity-import" variant="chip"/);
  // 기존 컴팩트 액션 바의 신발장 · 월 공유 버튼은 그대로
  assert.match(src, /data-testid="shoe-collapsed-bar"/);
  assert.match(src, /data-testid="monthly-share-button"/);
});

test("activity-file-upload.tsx — cta 변형: .FIT/.GPX multiple 파일 선택기 바로 열림", () => {
  const src = read("components/activity-file-upload.tsx");
  assert.match(src, /variant\?: "bar" \| "chip" \| "cta"/, "cta 변형 타입");
  const start = src.indexOf('if (variant === "cta")');
  assert.ok(start > 0, "cta 분기 없음");
  const cta = src.slice(start, src.indexOf('if (variant === "chip")', start));
  assert.match(cta, /data-testid=\{`\$\{testId\}-button`\}/, "버튼 testid");
  assert.match(cta, /onClick=\{\(\) => inputRef\.current\?\.click\(\)\}/, "버튼 탭 → 파일 입력 click");
  assert.match(cta, /accept="\.fit,\.gpx"/, ".fit/.gpx 만 허용");
  assert.match(cta, /\bmultiple\b/, "여러 파일 동시 선택");
  assert.match(cta, /data-testid=\{`\$\{testId\}-input`\}/, "파일 입력 testid");
  assert.match(cta, /\{busy \? qa\.uploadBusyShort : qa\.uploadLabelFull\}/, ".FIT / .GPX 파일 올리기 라벨");
  assert.match(cta, /\{summaryNode\}/, "업로드 결과 요약 유지");
});

test("/me page — 무소속도 하드코딩 없이 실제 가민 연동·러닝 기록을 읽어 focusMode · initialTab 을 그대로 전달", () => {
  const src = read("app/(site)/me/page.tsx");
  assert.match(src, /const focusMode = sp\.focus === "1";/);
  assert.match(src, /sp\.tab === "logs" \|\| sp\.tab === "records" \? "records"/);
  // 무소속 판별 — 별도 빈 화면 분기 없이 같은 로더를 쓰고, 크루 전용 조회만 건너뛴다
  assert.match(src, /const crewless = !crew \|\| !isApprovedMember\(member\);/);
  assert.match(src, /const activeCrew = crewless \? null : crew;/);
  assert.doesNotMatch(src, /if \(!crew \|\| !isApprovedMember\(member\)\) \{/, "무소속 별도 빈 화면 분기 제거");
  // 하드코딩 제거 — 실제 DB 연동 상태·기록을 그대로 넘긴다
  assert.doesNotMatch(src, /garmin=\{\{ connected: false, connectedAt: null, garminUserId: null \}\}/, "가민 상태 하드코딩 제거");
  assert.doesNotMatch(src, /records=\{\[\]\}/, "기록 빈 배열 하드코딩 제거");
  assert.match(src, /const myRecords: MyRecord\[\] = buildMyRecordRows\(/);
  assert.match(src, /records=\{myRecords\}/);
  assert.match(src, /connected: true,\s*connectedAt: conn\.connected_at/, "실제 가민 연결 상태 전달");
  assert.match(src, /crewless=\{crewless\}/);
  assert.match(src, /initialTab=\{initialTab\}/);
  assert.match(src, /focusMode=\{focusMode\}/);
  assert.match(src, /returnTo=\{returnTo\}/);
  // 무소속도 가민 연동 직후 원스텝 기록 자동 가져오기 대상
  assert.match(src, /if \(sp\.garmin === "connected"\) \{\s*try \{\s*const imported = await importOneStepGarminForCrewMember\(db, member\.id\);/);
});
