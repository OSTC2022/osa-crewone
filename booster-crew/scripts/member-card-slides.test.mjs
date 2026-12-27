/**
 * lib/member-card-slides.ts 단위 테스트 (외부 의존성 0 — Node 내장 test runner + 타입 스트리핑)
 *   실행: node --experimental-strip-types --test scripts/member-card-slides.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  MEMBER_CARD_SLIDE_LABELS,
  clampMemberCardSlide,
  memberCardDragOffset,
  memberCardSlideCount,
  resolveMemberCardSwipe,
  stepMemberCardSlide,
} from "../lib/member-card-slides.ts";

test("탭 라벨 — 개인 카드 | 크루 카드 순서", () => {
  assert.deepEqual([...MEMBER_CARD_SLIDE_LABELS], ["개인 카드", "크루 카드"]);
});

test("슬라이드 수 — 소속 크루가 있으면 2장, 없으면 개인 카드 1장 단독(빈 크루 슬라이드 없음)", () => {
  assert.equal(memberCardSlideCount(true), 2);
  assert.equal(memberCardSlideCount(false), 1);
});

test("슬라이드 정규화 — 크루가 없으면 항상 개인 카드(0), 범위 밖 값도 0", () => {
  assert.equal(clampMemberCardSlide(0, false), 0);
  assert.equal(clampMemberCardSlide(1, false), 0);
  assert.equal(clampMemberCardSlide(1, true), 1);
  assert.equal(clampMemberCardSlide(2, true), 0);
  assert.equal(clampMemberCardSlide(-1, true), 0);
});

test("탭 클릭 전환 — 바뀔 때만 이동 방향과 함께, 크루 없으면 null", () => {
  assert.deepEqual(stepMemberCardSlide(0, 1, true), { next: 1, dir: 1 });
  assert.deepEqual(stepMemberCardSlide(1, 0, true), { next: 0, dir: -1 });
  assert.equal(stepMemberCardSlide(0, 0, true), null);
  assert.equal(stepMemberCardSlide(1, 1, true), null);
  assert.equal(stepMemberCardSlide(0, 1, false), null);
  assert.equal(stepMemberCardSlide(1, 0, false), null);
});

test("드래그 저항 — 안쪽 방향은 그대로, 양 끝 바깥 방향은 0.25배", () => {
  assert.equal(memberCardDragOffset(0, -40, true), -40); // 개인 → 크루 방향
  assert.equal(memberCardDragOffset(0, 40, true), 10); // 왼쪽 끝 저항
  assert.equal(memberCardDragOffset(1, 40, true), 40); // 크루 → 개인 방향
  assert.equal(memberCardDragOffset(1, -40, true), -10); // 오른쪽 끝 저항
  assert.equal(memberCardDragOffset(0, -40, false), 0); // 크루 없으면 끌리지 않음
});

test("스와이프 종료 — 임계값 54px 넘어야 전환 · 방향 맞을 때만", () => {
  assert.deepEqual(resolveMemberCardSwipe(0, -60, true), { next: 1, dir: 1 });
  assert.deepEqual(resolveMemberCardSwipe(1, 60, true), { next: 0, dir: -1 });
  assert.equal(resolveMemberCardSwipe(0, -53, true), null); // 임계 미달
  assert.equal(resolveMemberCardSwipe(0, 60, true), null); // 개인에서 오른쪽은 끝
  assert.equal(resolveMemberCardSwipe(1, -60, true), null); // 크루에서 왼쪽은 끝
  assert.equal(resolveMemberCardSwipe(0, -200, false), null); // 크루 없으면 스와이프 무시
  assert.deepEqual(resolveMemberCardSwipe(0, -30, true, 20), { next: 1, dir: 1 }); // 임계값 지정
});
