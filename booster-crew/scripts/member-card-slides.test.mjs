/**
 * lib/member-card-slides.ts 단위 테스트 (외부 의존성 0 — Node 내장 test runner + 타입 스트리핑)
 *   실행: node --experimental-strip-types --test scripts/member-card-slides.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  MEMBER_CARD_SLIDE_LABELS,
  buildCrewSlideInfoRows,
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

test("크루 카드 부수 정보 — 값이 있는 항목만 순서대로(크루장→역할→멤버 수→지역→장소→정기런→소개)", () => {
  const rows = buildCrewSlideInfoRows({
    ownerName: " 김크루장 ",
    crewRoleLabel: "운영진",
    memberCount: 17,
    regionText: "울산광역시 남구",
    spotText: "태화강 둔치",
    regularRunInfo: "매주 토요일 07:00",
    aboutText: "같이 달리는 사람들",
  });
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.value]),
    [
      ["owner", "크루장", "김크루장"],
      ["role", "크루 내 역할", "운영진"],
      ["members", "멤버 수", "17명"],
      ["region", "활동 지역", "울산광역시 남구"],
      ["place", "활동 장소", "태화강 둔치"],
      ["regularRun", "정기런 안내", "매주 토요일 07:00"],
      ["about", "크루 소개", "같이 달리는 사람들"],
    ],
  );
});

test("크루 카드 부수 정보 — 비어 있는 항목·멤버 수 비공개(null)는 행 자체를 만들지 않는다", () => {
  const rows = buildCrewSlideInfoRows({
    ownerName: "  ",
    crewRoleLabel: "크루원",
    memberCount: null,
    regionText: "울산광역시",
    spotText: "",
    regularRunInfo: null,
    aboutText: undefined,
  });
  assert.deepEqual(
    rows.map((r) => r.key),
    ["role", "region"],
  );
  assert.deepEqual(
    buildCrewSlideInfoRows({ crewRoleLabel: "크루원", memberCount: 0 }).map((r) => [r.key, r.value]),
    [
      ["role", "크루원"],
      ["members", "0명"],
    ],
  );
});
