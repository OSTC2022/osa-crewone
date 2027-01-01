/**
 * 크루방 메뉴 순환 스와이프 & MY CREW CARD 하단 3장 슬라이드 단위 테스트
 *   실행: node --test scripts/room-menu-swipe-card-slider.test.mjs   (booster-crew 폴더에서)
 *
 *  · 상단 메뉴 순서(room_tab_order) 그대로 좌우 스와이프 + 양 끝 순환(첫 탭 ← → 마지막 메뉴, 마지막 메뉴 → → 첫 탭)
 *  · 크루장이 순서를 바꿔 저장하면(order 변경) 스와이프 순서도 자동으로 따라간다
 *  · 세로 스크롤과 충돌 방지: 가로 이동이 명확히 우세할 때만(|dx| > |dy| * 1.35, |dx| ≥ 56px) 전환
 *  · 안쪽 가로 스크롤 요소 · 입력칸 · data-room-swipe-ignore(카드 3장 슬라이드) 위 제스처는 무시
 *  · MY CREW CARD 하단 3장: 마일리지 → 출석 → 크루 메인 대회(무한 순환 트랙 [clone3,1,2,3,clone1])
 *  · 출석은 이번 달 실제 출석 행만 집계(가짜 수치 0), 대회는 크루 ⭐ 상단 고정 · 오늘 이후만
 *  · i18n ko/en 키 정렬 · 레이아웃/헤더/슬라이더 소스 구조 회귀 방지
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

const roomTabs = await import("../lib/room-tabs.ts");
const roomSwipe = await import("../lib/room-swipe.ts");
const cardSlider = await import("../lib/room-card-slider.ts");
const heroCard = await import("../lib/room-hero-card.ts");
const messages = await import("../lib/i18n/messages.ts");

const read = (rel) => readFileSync(path.join(root, rel), "utf8");

const {
  DEFAULT_ROOM_TAB_ORDER,
  normalizeRoomTabOrder,
  resolveActiveRoomTab,
  resolveRoomTabSwipeTarget,
  roomTabHref,
} = roomTabs;

const ALT_ORDER = [
  "ranking",
  "training",
  "calendar",
  "challenge",
  "board",
  "marathon",
  "votes",
  "members",
  "mileage",
];

/* ───────────────────────── 1. 메뉴 순서 연동 스와이프 · 양 끝 순환 ───────────────────────── */

test("기본 메뉴 순서 — 첫 탭(크루방)에서 왼쪽(이전)은 반대 끝 마지막 메뉴(마일리지)로 순환한다", () => {
  const order = normalizeRoomTabOrder(null);
  assert.deepEqual(order, [...DEFAULT_ROOM_TAB_ORDER]);
  assert.equal(order[0], "ranking", "기본 첫 화면은 크루방(MY CREW CARD)");
  assert.equal(order[order.length - 1], "mileage");

  const prev = resolveRoomTabSwipeTarget(order, "ranking", -1);
  assert.deepEqual(prev, { key: "mileage", index: order.length - 1 });

  const next = resolveRoomTabSwipeTarget(order, "ranking", 1);
  assert.deepEqual(next, { key: "board", index: 1 }, "크루방에서 오른쪽은 메뉴 두 번째 탭");
});

test("마지막 메뉴에서 오른쪽(다음)은 다시 크루방(첫 탭)으로 순환한다", () => {
  const order = normalizeRoomTabOrder(null);
  const last = order[order.length - 1];
  assert.deepEqual(resolveRoomTabSwipeTarget(order, last, 1), { key: "ranking", index: 0 });
  // 중간 메뉴는 그대로 이웃 이동
  assert.deepEqual(resolveRoomTabSwipeTarget(order, "board", 1), { key: "training", index: 2 });
  assert.deepEqual(resolveRoomTabSwipeTarget(order, "board", -1), { key: "ranking", index: 0 });
});

test("크루장이 저장한 순서(room_tab_order)를 그대로 따른다 — 순서를 바꾸면 스와이프 순서도 자동으로 바뀐다", () => {
  const alt = normalizeRoomTabOrder(ALT_ORDER);
  assert.deepEqual(alt, ALT_ORDER);
  // 기본 순서에서는 크루방 다음이 게시판이지만, 저장된 순서에서는 주간 훈련표다
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "ranking", 1).key, "training");
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "training", 1).key, "calendar");
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "calendar", -1).key, "training");
  // 양 끝 순환은 저장된 순서의 양 끝 기준
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "ranking", -1).key, "mileage");
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "mileage", 1).key, "ranking");
  // 크루방으로 돌아오는 순환: 마지막 메뉴 → 첫 메뉴(크루방)
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "mileage", 1).index, 0);
});

test("기존 저장 순서에 빠진 탭이 있어도 normalizeRoomTabOrder 가 보이는 탭 순서를 채운다(크루방은 첫 탭 유지)", () => {
  const legacy = normalizeRoomTabOrder(["ranking", "board", "training"]);
  assert.equal(legacy.length, 9, "탭 9개 전부(누락 보충)");
  assert.equal(legacy[0], "ranking");
  assert.ok(legacy.includes("mileage"));
  // 보충된 탭까지 스와이프 순서에 포함된다
  const target = resolveRoomTabSwipeTarget(legacy, "ranking", -1);
  assert.equal(target.key, legacy[legacy.length - 1]);
});

test("탭이 하나뿐이거나 활성 탭이 목록 밖이어도 안전하게 동작한다", () => {
  assert.equal(resolveRoomTabSwipeTarget(["ranking"], "ranking", 1).key, "ranking");
  assert.equal(resolveRoomTabSwipeTarget(["ranking"], "ranking", -1).key, "ranking");
  assert.equal(resolveRoomTabSwipeTarget(ALT_ORDER, "ranking", 1).key, "training");
  // 빈 order 는 기본 순서로 폴백
  assert.equal(resolveRoomTabSwipeTarget([], "ranking", 1).key, "board");
});

test("활성 탭 해석(resolveActiveRoomTab) — 경로 탭 · ?tab= · 기본값이 상단 메뉴와 스와이프에서 같은 규칙", () => {
  const order = normalizeRoomTabOrder(null);
  assert.equal(resolveActiveRoomTab("/crews/c1/room", null, order), "ranking");
  assert.equal(resolveActiveRoomTab("/crews/c1/room", "board", order), "board");
  assert.equal(resolveActiveRoomTab("/crews/c1/room", "nope", order), "ranking");
  assert.equal(resolveActiveRoomTab("/crews/c1/training", null, order), "training");
  assert.equal(resolveActiveRoomTab("/crews/c1/marathon", null, order), "marathon");
  assert.equal(resolveActiveRoomTab("/crews/c1/calendar", null, order), "calendar");
  assert.equal(resolveActiveRoomTab("/crews/c1/votes", null, order), "votes");
  assert.equal(resolveActiveRoomTab("/crews/c1/challenge", null, order), "challenge");
  // 저장 순서의 맨 앞이 다른 탭이면 ?tab= 없는 첫 화면도 그 탭
  assert.equal(resolveActiveRoomTab("/crews/c1/room", null, ALT_ORDER), "ranking");
  const rotated = ["board", "ranking", ...ALT_ORDER.filter((k) => k !== "board" && k !== "ranking")];
  assert.equal(resolveActiveRoomTab("/crews/c1/room", null, rotated), "board");
});

test("탭 이동 주소는 기존 상단 메뉴와 완전히 동일하다(URL ?tab= · 별도 경로 동기화)", () => {
  assert.equal(roomTabHref("c1", "ranking"), "/crews/c1/room?tab=ranking");
  assert.equal(roomTabHref("c1", "board"), "/crews/c1/room?tab=board");
  assert.equal(roomTabHref("c1", "members"), "/crews/c1/room?tab=members");
  assert.equal(roomTabHref("c1", "mileage"), "/crews/c1/room?tab=mileage");
  assert.equal(roomTabHref("c1", "training"), "/crews/c1/training");
  assert.equal(roomTabHref("c1", "marathon"), "/crews/c1/marathon");
  assert.equal(roomTabHref("c1", "calendar"), "/crews/c1/calendar");
  assert.equal(roomTabHref("c1", "votes"), "/crews/c1/votes");
  assert.equal(roomTabHref("c1", "challenge"), "/crews/c1/challenge");
});

/* ───────────────────────── 2. 스와이프 제스처 판정 · 중첩 스와이프 가드 ───────────────────────── */

test("가로 이동이 명확히 우세할 때만 가로 스와이프로 확정한다(세로 스크롤 방해 0)", () => {
  const { resolveRoomSwipeAxis, resolveRoomSwipeStep } = roomSwipe;
  assert.equal(resolveRoomSwipeAxis(4, 3), null, "아직 임계값 전 — 판단 보류");
  assert.equal(resolveRoomSwipeAxis(-40, 12), "x");
  assert.equal(resolveRoomSwipeAxis(20, 60), "y", "세로가 우세하면 세로 스크롤");
  assert.equal(resolveRoomSwipeAxis(80, 70), "y", "가로가 세로의 1.35배 미만이면 가로 스와이프 아님");
  assert.equal(resolveRoomSwipeAxis(-100, 20), "x");

  assert.equal(resolveRoomSwipeStep(-60, 10), 1, "손가락 왼쪽 → 다음 메뉴");
  assert.equal(resolveRoomSwipeStep(60, 10), -1, "손가락 오른쪽 → 이전 메뉴");
  assert.equal(resolveRoomSwipeStep(-55, 0), 0, "기준 56px 미만이면 전환 없음");
  assert.equal(resolveRoomSwipeStep(-56, 0), 1);
  assert.equal(resolveRoomSwipeStep(-80, -70), 0, "대각선(세로 비중 큼)은 전환 없음");
  assert.equal(resolveRoomSwipeStep(0, -120), 0, "세로 스와이프는 전환 없음");
  assert.equal(resolveRoomSwipeStep(-70, 0, 56, 1.35), 1);
});

test("드래그 중 화면 피드백은 좌우 대칭이고 최대 48px 로 제한된다", () => {
  const { dragFeedbackPx } = roomSwipe;
  assert.equal(dragFeedbackPx(0), 0);
  assert.equal(dragFeedbackPx(20), 9);
  assert.equal(dragFeedbackPx(-20), -9);
  assert.ok(dragFeedbackPx(10000) <= 48 && dragFeedbackPx(10000) > 0);
  assert.ok(dragFeedbackPx(-10000) >= -48 && dragFeedbackPx(-10000) < 0);
});

test("안쪽 가로 스크롤 요소 · 입력칸 · data-room-swipe-ignore 위 제스처는 바깥 메뉴 스와이프가 무시한다", () => {
  const { shouldIgnoreRoomSwipeTarget, isHorizontalScrollContainer, isEditableTag, ROOM_SWIPE_IGNORE_ATTR } = roomSwipe;
  assert.equal(ROOM_SWIPE_IGNORE_ATTR, "data-room-swipe-ignore");
  assert.equal(shouldIgnoreRoomSwipeTarget({}), false);
  assert.equal(shouldIgnoreRoomSwipeTarget({ ignoreAttr: true }), true, "카드 하단 3장 슬라이드 등 자체 제스처 요소");
  assert.equal(shouldIgnoreRoomSwipeTarget({ editable: true }), true);
  assert.equal(shouldIgnoreRoomSwipeTarget({ horizontalScrollable: true }), true, "안쪽 가로 스크롤 컨테이너");

  assert.equal(isHorizontalScrollContainer({ overflowX: "auto", scrollWidth: 700, clientWidth: 350 }), true);
  assert.equal(isHorizontalScrollContainer({ overflowX: "scroll", scrollWidth: 700, clientWidth: 350 }), true);
  assert.equal(isHorizontalScrollContainer({ overflowX: "auto", scrollWidth: 350, clientWidth: 350 }), false);
  assert.equal(isHorizontalScrollContainer({ overflowX: "hidden", scrollWidth: 700, clientWidth: 350 }), false);
  assert.equal(isHorizontalScrollContainer({ overflowX: "visible", scrollWidth: 700, clientWidth: 350 }), false);

  assert.equal(isEditableTag("INPUT"), true);
  assert.equal(isEditableTag("textarea"), true);
  assert.equal(isEditableTag("select"), true);
  assert.equal(isEditableTag("div"), false);
});

/* ───────────────────────── 3. MY CREW CARD 하단 3장 슬라이드 순환 ───────────────────────── */

test("카드 슬라이드 3장(마일리지 → 출석 → 크루 메인 대회) 트랙은 [clone3, 1, 2, 3, clone1] 무한 순환이다", () => {
  const { ROOM_CARD_SLIDE_IDS, ROOM_CARD_SLIDE_COUNT, buildRoomCardTrack, resolveCardTrackSettle, stepCardTarget } = cardSlider;
  assert.deepEqual([...ROOM_CARD_SLIDE_IDS], ["mileage", "attendance", "main-races"]);
  assert.equal(ROOM_CARD_SLIDE_COUNT, 3);

  const track = buildRoomCardTrack(3);
  assert.equal(track.length, 5);
  assert.deepEqual(track.map((s) => s.realIndex), [2, 0, 1, 2, 0]);
  assert.deepEqual(track.map((s) => s.isClone), [true, false, false, false, true]);

  // 3번에서 다음 → clone(1) 칸(4)에 멈추면 실제 1번으로 즉시 점프
  assert.deepEqual(resolveCardTrackSettle(4, 3), { activeReal: 0, jumpToTrack: 1 });
  // 1번에서 이전 → clone(3) 칸(0)에 멈추면 실제 3번으로 즉시 점프
  assert.deepEqual(resolveCardTrackSettle(0, 3), { activeReal: 2, jumpToTrack: 3 });
  // 가운데 칸은 그대로
  assert.deepEqual(resolveCardTrackSettle(2, 3), { activeReal: 1, jumpToTrack: null });
  assert.deepEqual(resolveCardTrackSettle(3, 3), { activeReal: 2, jumpToTrack: null });

  // 버튼 이동도 양 끝 순환
  assert.deepEqual(stepCardTarget(0, -1, 3), { targetReal: 2, targetTrack: 0 });
  assert.deepEqual(stepCardTarget(2, 1, 3), { targetReal: 0, targetTrack: 4 });
  assert.deepEqual(stepCardTarget(1, 1, 3), { targetReal: 2, targetTrack: 3 });
});

test("카드 슬라이드 스크롤 위치 → 가장 가까운 트랙 칸 계산", () => {
  const { nearestCardTrack, wrapCardIndex } = cardSlider;
  assert.equal(nearestCardTrack(0, 350, 3), 0);
  assert.equal(nearestCardTrack(340, 350, 3), 1);
  assert.equal(nearestCardTrack(1050, 350, 3), 3);
  assert.equal(nearestCardTrack(99999, 350, 3), 4, "트랙 끝(4)을 넘지 않는다");
  assert.equal(nearestCardTrack(100, 0, 3), 0, "폭 0 이면 안전하게 0");
  assert.equal(wrapCardIndex(0, -1, 3), 2);
  assert.equal(wrapCardIndex(2, 1, 3), 0);
});

/* ───────────────────────── 4. 출석 · 크루 메인 대회 — 실제 데이터만 ───────────────────────── */

test("출석 집계 — 이번 달 실제 출석 행만 세고 참여 크루원 비율을 계산한다(가짜 수치 없음)", () => {
  const { summarizeMonthlyAttendance } = heroCard;
  const rows = [
    { member_id: "m1", attended_date: "2027-01-01" },
    { member_id: "m1", attended_date: "2027-01-02" },
    { member_id: "m2", attended_date: "2027-01-02" },
    { member_id: "m3", attended_date: "2026-12-31" }, // 지난달 — 제외
    { member_id: "m4", attended_date: "2027-02-01" }, // 다음 달 — 제외
    { member_id: null, attended_date: "2027-01-02" }, // 회원 없는 행 — 횟수만
    { member_id: "m5", attended_date: null },
  ];
  const summary = summarizeMonthlyAttendance(rows, "2027-01-01", "2027-01-31", 8);
  assert.deepEqual(summary, { count: 4, memberCount: 2, ratePct: 25 });

  // 기록이 없으면 0회 · 0% (가짜 수치 금지)
  assert.deepEqual(summarizeMonthlyAttendance([], "2027-01-01", "2027-01-31", 22), {
    count: 0,
    memberCount: 0,
    ratePct: 0,
  });
  // 크루원 수 0 이어도 0 나눗셈 없음
  assert.deepEqual(summarizeMonthlyAttendance(rows, "2027-01-01", "2027-01-31", 0), {
    count: 4,
    memberCount: 2,
    ratePct: 0,
  });
});

test("크루 메인 대회 — ⭐ 상단 고정 대회 중 오늘 이후 · 숨김/취소 아님만 날짜순 최대 3개", () => {
  const { pickUpcomingMainRaces } = heroCard;
  const rows = [
    { id: "past", title: "지난 대회", event_date: "2026-12-20", status: "scheduled", is_hidden: false },
    { id: "c", title: "서울국제마라톤", event_date: "2027-03-28", status: "scheduled", is_hidden: false },
    { id: "hidden", title: "숨긴 대회", event_date: "2027-02-01", status: "scheduled", is_hidden: true },
    { id: "cancel", title: "취소 대회", event_date: "2027-02-02", status: "cancelled", is_hidden: false },
    { id: "blank", title: "   ", event_date: "2027-02-03", status: "scheduled", is_hidden: false },
    { id: "today", title: "오늘 대회", event_date: "2027-01-02", status: "scheduled", is_hidden: false },
    { id: "a", title: "여수해양마라톤", event_date: "2027-01-10", location_label: "여수", status: "scheduled", is_hidden: false },
    { id: "b", title: "오산독산성 하프", event_date: "2027-03-21", location_label: "오산", status: "scheduled", is_hidden: false },
    { id: "bad", title: "날짜 없음", event_date: null, status: "scheduled", is_hidden: false },
  ];
  const races = pickUpcomingMainRaces(rows, "2027-01-02", 3);
  assert.deepEqual(races.map((r) => r.id), ["today", "a", "b"], "오늘 이후 날짜순 · 최대 3개");
  assert.equal(races[0].ddayLabel, "D-DAY");
  assert.equal(races[0].daysUntil, 0);
  assert.equal(races[1].ddayLabel, "D-8");
  assert.equal(races[1].dateShort, "01.10");
  assert.equal(races[1].locationLabel, "여수");
  assert.equal(races[1].title, "여수해양마라톤");

  // 고정된 대회가 없으면 빈 배열(빈 상태 안내)
  assert.deepEqual(pickUpcomingMainRaces([], "2027-01-02", 3), []);
  assert.deepEqual(pickUpcomingMainRaces(rows, "2027-01-02", 0), []);
});

test("이번 달(KST) 키 범위 계산 — 윤년 2월 포함", () => {
  const { monthRangeKeys } = heroCard;
  assert.deepEqual(monthRangeKeys("2027-01-02"), {
    monthKey: "2027-01",
    monthStart: "2027-01-01",
    monthEnd: "2027-01-31",
  });
  assert.equal(monthRangeKeys("2028-02-10").monthEnd, "2028-02-29");
  assert.equal(monthRangeKeys("2027-02-10").monthEnd, "2027-02-28");
});

/* ───────────────────────── 5. 화면 구조 · i18n 정렬 회귀 방지 ───────────────────────── */

test("크루방 레이아웃 — 본문을 CrewRoomSwipeArea(메뉴 순서 room_tab_order)로 감싸고 상단 메뉴는 그대로 둔다", () => {
  const layout = read("app/(site)/crews/[id]/(tabs)/layout.tsx");
  assert.ok(layout.includes('import { CrewRoomSwipeArea } from "@/components/crew-room-swipe-area"'));
  assert.ok(layout.includes("<CrewRoomTabsShell"));
  assert.ok(layout.includes("<CrewRoomSwipeArea crewId={crew.id} tabOrder={crew.room_tab_order}>"));
  assert.ok(layout.includes("<TabContentTransition>{children}</TabContentTransition>"));
  // 스와이프 영역이 본문(TabContentTransition)을 감싼다
  assert.ok(layout.indexOf("<CrewRoomSwipeArea") < layout.indexOf("<TabContentTransition"));
  // 기존 크루방 탭 줄·비로그인/미가입 차단 로직 유지
  assert.ok(layout.includes("if (!session) return <>{children}</>;"));
  assert.ok(layout.includes("if (!viewer) return <>{children}</>;"));
});

test("상단 메뉴 셸 — 활성 탭을 스와이프와 같은 resolveActiveRoomTab 규칙으로 읽는다", () => {
  const shell = read("components/crew-room-tabs-shell.tsx");
  assert.ok(shell.includes("resolveActiveRoomTab(pathname, searchParams.get(\"tab\"), order)"));
  assert.ok(shell.includes("<CrewRoomTabs"));
});

test("스와이프 영역 — 순환 타깃 · 가로 스크롤 가드 · URL 동기화 · 클릭 억제를 모두 갖춘다", () => {
  const src = read("components/crew-room-swipe-area.tsx");
  assert.ok(src.includes("resolveRoomTabSwipeTarget(order, resolvedActive, dir)"));
  assert.ok(src.includes("router.push(href)"));
  assert.ok(src.includes("roomTabHref(crewId, target.key)"));
  assert.ok(src.includes("ROOM_SWIPE_IGNORE_ATTR"));
  assert.ok(src.includes("isHorizontalScrollContainer"));
  assert.ok(src.includes("isEditableTag"));
  assert.ok(src.includes("resolveRoomSwipeAxis"));
  assert.ok(src.includes("resolveRoomSwipeStep"));
  assert.ok(src.includes("onTouchCancel"));
  assert.ok(src.includes("onClickCapture"));
  assert.ok(src.includes("router.prefetch"));
  // 터치 이동을 막지 않아 세로 스크롤을 그대로 허용하고, 스와이프 직후 클릭만 억제한다
  assert.ok(!src.includes("onTouchMove" + "(e) => e.preventDefault"));
  assert.ok(src.includes("suppressClickUntilRef"));
  assert.ok(src.includes('data-testid="crew-room-swipe-area"'));
});

test("카드 3장 슬라이드 — 무한 순환 · stopPropagation + data-room-swipe-ignore 이중 방어 · 점/화살표", () => {
  const src = read("components/room-hero-card-slider.tsx");
  assert.ok(src.includes("buildRoomCardTrack"));
  assert.ok(src.includes("resolveCardTrackSettle"));
  assert.ok(src.includes("ROOM_SWIPE_IGNORE_ATTR"));
  // 바깥 메뉴 스와이프로 터치가 새지 않도록 네 터치 이벤트 모두 stopPropagation
  assert.ok(src.includes("onTouchStart={stopTouch}"));
  assert.ok(src.includes("onTouchMove={stopTouch}"));
  assert.ok(src.includes("onTouchEnd={stopTouch}"));
  assert.ok(src.includes("onTouchCancel={stopTouch}"));
  assert.ok(src.includes("e.stopPropagation()"));
  assert.ok(src.includes("room-hero-card-prev"));
  assert.ok(src.includes("room-hero-card-next"));
  assert.ok(src.includes("room-hero-card-dot-"));
  assert.ok(src.includes("inert={slot.isClone ? true : undefined}"));
});

test("MY CREW CARD 하단 — 마일리지(기존 게이지 유지) → 출석 → 크루 메인 대회 3장 슬라이드", () => {
  const src = read("components/room-unified-header.tsx");
  assert.ok(src.includes("<RoomHeroCardSlider"));
  assert.ok(src.includes('id: "mileage"'));
  assert.ok(src.includes('id: "attendance"'));
  assert.ok(src.includes('id: "main-races"'));
  // 1장 마일리지: 기존 목표/진행바 그대로
  assert.ok(src.includes("data-testid=\"room-hero-gauge\""));
  assert.ok(src.includes("<MonthlyMileageGauge"));
  assert.ok(src.includes("variant=\"simple\""));
  // 2장 출석: 실제 집계값(hero.monthlyAttendanceCount / monthlyAttendanceMemberCount)만 사용
  assert.ok(src.includes("hero.monthlyAttendanceCount"));
  assert.ok(src.includes("hero.monthlyAttendanceMemberCount"));
  assert.ok(src.includes("cardAttendanceEmpty"));
  // 3장 대회: 실제 고정 대회 목록 + 빈 상태 안내
  assert.ok(src.includes("hero.mainRaces ?? []"));
  assert.ok(src.includes("cardRacesEmpty"));
  assert.ok(src.includes("room-hero-card-races-list"));
  assert.ok(src.includes("room-hero-card-attendance"));
  assert.ok(src.includes("room-hero-card-races"));
  // 슬라이드 전체가 크루 설정의 gauge 숨김을 존중한다
  assert.ok(src.includes('!hideCrewItem("gauge") ? ('));
});

test("크루방 서버 로더 — 실제 출석 집계 함수와 ⭐ 상단 고정 대회 조회를 쓴다", () => {
  const src = read("lib/room-hero.ts");
  assert.ok(src.includes("summarizeMonthlyAttendance(attendanceRows, monthStart, monthEnd, members.length)"));
  assert.ok(src.includes("pickUpcomingMainRaces(pinnedRaces.rows, today, 3)"));
  assert.ok(src.includes('from("crew_pinned_marathons")'));
  assert.ok(src.includes('from("crew_shared_marathons")'));
  assert.ok(src.includes(".gte(\"event_date\", today)"));
  assert.ok(src.includes("monthlyAttendanceMemberCount,"));
  assert.ok(src.includes("mainRaces,"));
});

test("크루방 페이지 — 상단 큰 크루 카드(RoomUnifiedHeader)는 크루방 홈(ranking) 탭에서만 그린다(게시판·멤버·마일리지 탭은 메뉴바 아래 탭 본문이 바로 나온다)", () => {
  const page = read("app/(site)/crews/[id]/(tabs)/room/page.tsx");
  // 카드 컴포넌트는 크루방 홈(ranking) 분기 한 곳에서만 렌더한다
  assert.equal((page.match(/<RoomUnifiedHeader/g) ?? []).length, 1);
  const rankingAt = page.indexOf('if (activeTab === "ranking")');
  const mileageAt = page.indexOf('if (activeTab === "mileage")');
  const headerAt = page.indexOf("<RoomUnifiedHeader");
  assert.ok(rankingAt >= 0 && mileageAt > rankingAt, "ranking 분기 다음에 mileage 분기");
  assert.ok(headerAt > rankingAt && headerAt < mileageAt, "RoomUnifiedHeader 는 ranking 분기 안에만 있다");
  // 표시 조건: ranking(크루방 홈)에서만 true
  assert.ok(page.includes('const showRoomHeader = activeTab === "ranking";'));
  // 마일리지·멤버·게시판 분기에는 카드/공지 바 렌더가 없고 탭 본문이 곧장 나온다
  const rest = page.slice(mileageAt);
  assert.ok(!rest.includes("<RoomUnifiedHeader"));
  assert.ok(!rest.includes("renderCaptainNotice(captainNotice)"));
  assert.ok(rest.includes("<ShoeCloset initialBoard={viewerShoeBoard} />"));
  assert.ok(rest.includes("<CrewMembersPanel"));
  assert.ok(rest.includes("<RoomBoardList"));
  // 기존 기능 유지 — 크루방 홈 랭킹(PR #101)·보강운동 블라인드(PR #115) 등 다른 변경과 충돌 없음
  assert.ok(page.includes("loadRoomHeroExtras(crew)"));
  assert.ok(page.includes("CrewMonthlyRankingPanel"));
});

test("i18n — 새 문구 키가 ko/en 양쪽에 모두 있고 빈 값이 없다", () => {
  const newKeys = [
    "cardSliderAria",
    "cardSliderPrevAria",
    "cardSliderNextAria",
    "cardSliderDotAria",
    "cardSlideMileage",
    "cardSlideAttendance",
    "cardSlideMainRaces",
    "cardAttendanceTitle",
    "cardAttendanceValue",
    "cardAttendanceMembers",
    "cardAttendanceEmpty",
    "cardAttendanceHint",
    "cardAttendanceCta",
    "cardRacesTitle",
    "cardRacesEmpty",
    "cardRacesEmptyHint",
    "cardRacesCta",
  ];
  const ko = messages.KO.roomHeader;
  const en = messages.EN.roomHeader;
  for (const key of newKeys) {
    assert.equal(typeof ko[key], "string", `KO.roomHeader.${key}`);
    assert.ok(ko[key].trim().length > 0, `KO.roomHeader.${key} 비어 있음`);
    assert.equal(typeof en[key], "string", `EN.roomHeader.${key}`);
    assert.ok(en[key].trim().length > 0, `EN.roomHeader.${key} 비어 있음`);
  }
  // ko/en 키 집합 완전 일치(누락 0)
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  // FormatMessage 자리표시자 확인
  assert.equal(messages.formatMessage(ko.cardAttendanceValue, { count: 12 }), "12회");
  assert.equal(messages.formatMessage(en.cardAttendanceValue, { count: 12 }), "12×");
  assert.equal(
    messages.formatMessage(ko.cardAttendanceMembers, { count: 8, pct: 36 }),
    "크루원 8명 참여 · 36%",
  );
  assert.equal(messages.formatMessage(ko.cardSliderDotAria, { n: 2, label: ko.cardSlideAttendance }), "2번 카드 보기: 출석");
});

test("미리보기(/preview/room-swipe) — 프로덕션 404 가드 · 실제 헤더/스와이프 컴포넌트 렌더", () => {
  const page = read("app/(site)/preview/room-swipe/page.tsx");
  assert.ok(page.includes('if (process.env.VERCEL_ENV === "production") notFound();'));
  assert.ok(page.includes("await RoomUnifiedHeader("));
  assert.ok(page.includes("<RoomSwipePreview"));
  const shell = read("app/(site)/preview/room-swipe/room-swipe-preview.tsx");
  assert.ok(shell.includes("<CrewRoomSwipeArea"));
  assert.ok(shell.includes("active={activeKey}"));
  assert.ok(shell.includes("onNavigate="));
});
