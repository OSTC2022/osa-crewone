/**
 * lib/crew-limit.ts 단위 테스트 — 크루 최대 2개 한도(승인 판정 / 신청 슬롯) (외부 의존성 0)
 *   실행: node --test scripts/crew-limit.test.mjs   (booster-crew 폴더에서)
 *
 *  · 2026-12-28 버그 회귀 방지: 박희원 님처럼 승인된 크루 0개 + 추가 크루 신청 2건(대기)일 때
 *    1번째 승인 OK · 2번째 승인 OK, 이미 승인된 크루 2개면 3번째 승인 차단.
 *  · pending · rejected · left · 자기 자신(현재 승인하려는 크루)은 승인 카운트에서 제외.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_CREWS_ERROR,
  MAX_CREWS_ERROR_EN,
  MAX_CREWS_PER_MEMBER,
  countApprovedMemberCrews,
  countMemberCrewSlots,
  evaluateCrewApproval,
  isApprovedCrewMembership,
  isPendingCrewMembership,
} from "../lib/crew-limit.ts";

const A = "crew-a";
const B = "crew-b";
const C = "crew-c";
const D = "crew-d";

test("상수 — 최대 2개 · 오류 문구", () => {
  assert.equal(MAX_CREWS_PER_MEMBER, 2);
  assert.equal(MAX_CREWS_ERROR, "크루는 최대 2개까지 가입할 수 있어요.");
  assert.equal(MAX_CREWS_ERROR_EN, "MAX_CREWS_REACHED");
});

test("승인 크루 수 — approved 만 센다 (pending·rejected·left·중복·빈 값 제외)", () => {
  assert.equal(countApprovedMemberCrews([]), 0);
  assert.equal(countApprovedMemberCrews(null), 0);
  assert.equal(
    countApprovedMemberCrews([
      { crew_id: A, join_status: "approved" },
      { crew_id: B, join_status: "pending" },
      { crew_id: C, join_status: "rejected" },
      { crew_id: D, join_status: "left" },
    ]),
    1,
  );
  // 같은 크루 중복 행은 1개로
  assert.equal(
    countApprovedMemberCrews([
      { crew_id: A, join_status: "approved" },
      { crew_id: A, join_status: "approved" },
    ]),
    1,
  );
  // 레거시(join_status 없음)는 approved 취급
  assert.equal(countApprovedMemberCrews([{ crew_id: A }]), 1);
  // excludeCrewId(현재 승인하려는 크루) 제외
  assert.equal(
    countApprovedMemberCrews(
      [
        { crew_id: A, join_status: "approved" },
        { crew_id: B, join_status: "approved" },
      ],
      B,
    ),
    1,
  );
  // 대소문자·공백 정리
  assert.equal(isApprovedCrewMembership({ crew_id: A, join_status: " Approved " }), true);
  assert.equal(isPendingCrewMembership({ crew_id: A, join_status: "PENDING" }), true);
  assert.equal(isApprovedCrewMembership({ crew_id: A, join_status: "pending" }), false);
});

test("회귀 — 박희원 케이스: 승인 크루 0개 + 추가 신청 2건(대기) → 1번째 승인 OK, 2번째 승인 OK", () => {
  // 처음: crew_memberships 0행. 대기 중인 추가 크루 신청 2건은 crew_join_applications 에만 있다.
  //  · evaluateCrewApproval 은 멤버십만 본다 → 승인 대기 신청은 카운트에 끼지 않는다.
  const step1 = evaluateCrewApproval({ memberships: [], targetCrewId: A });
  assert.equal(step1.allowed, true);
  assert.equal(step1.approvedCount, 0);
  assert.equal(step1.limitReached, false);

  // 1번째 승인 후: 부스터 러닝크루(A) approved 1개. 다른 신청(B)은 여전히 pending 신청.
  const afterFirst = [{ crew_id: A, join_status: "approved" }];
  const step2 = evaluateCrewApproval({ memberships: afterFirst, targetCrewId: B });
  assert.equal(step2.allowed, true);
  assert.equal(step2.approvedCount, 1);

  // 2번째 승인 후: approved 2개
  const afterSecond = [
    { crew_id: A, join_status: "approved" },
    { crew_id: B, join_status: "approved" },
  ];
  assert.equal(evaluateCrewApproval({ memberships: afterSecond, targetCrewId: B }).approvedCount, 1);
});

test("이미 승인된 크루 2개면 3번째 승인은 차단 (MAX_CREWS_ERROR · limitReached)", () => {
  const twoApproved = [
    { crew_id: A, join_status: "approved" },
    { crew_id: B, join_status: "approved" },
  ];
  const blocked = evaluateCrewApproval({ memberships: twoApproved, targetCrewId: C });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.limitReached, true);
  assert.equal(blocked.approvedCount, 2);
  assert.equal(blocked.error, MAX_CREWS_ERROR);
});

test("승인 카운트 제외 — pending·rejected·left 멤버십과 자기 자신(같은 crew_id)", () => {
  // pending 멤버십 2개만 있어도 승인은 막지 않는다
  const twoPending = [
    { crew_id: A, join_status: "pending" },
    { crew_id: B, join_status: "pending" },
  ];
  const allowed = evaluateCrewApproval({ memberships: twoPending, targetCrewId: A });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.approvedCount, 0);

  // approved 1 + rejected 1 + left 1 → 여전히 승인 가능
  const mixed = [
    { crew_id: A, join_status: "approved" },
    { crew_id: B, join_status: "rejected" },
    { crew_id: C, join_status: "left" },
  ];
  assert.equal(evaluateCrewApproval({ memberships: mixed, targetCrewId: D }).allowed, true);

  // 승인 대상 크루에 이미 approved 행이 있으면 멱등 허용(다시 승인해도 오류 아님)
  const twoApproved = [
    { crew_id: A, join_status: "approved" },
    { crew_id: B, join_status: "approved" },
  ];
  const idempotent = evaluateCrewApproval({ memberships: twoApproved, targetCrewId: A });
  assert.equal(idempotent.allowed, true);
  assert.equal(idempotent.approvedCount, 1);
});

test("신청 슬롯(countMemberCrewSlots) — 승인+대기 합계, rejected·left 제외, 신청과 멤버십 중복은 1개", () => {
  assert.equal(countMemberCrewSlots([], []), 0);
  // 승인 0 + 대기 신청 2건 → 2 (3번째 신청 차단 기준)
  assert.equal(countMemberCrewSlots([], [A, B]), 2);
  // 승인 1 + 대기 신청 1 → 2
  assert.equal(countMemberCrewSlots([{ crew_id: A, join_status: "approved" }], [B]), 2);
  // pending 멤버십(크루 코드 신청 후 승인 대기)도 슬롯에 포함
  assert.equal(countMemberCrewSlots([{ crew_id: A, join_status: "pending" }], []), 1);
  // 같은 크루의 pending 멤버십 + pending 신청은 1개
  assert.equal(
    countMemberCrewSlots(
      [{ crew_id: A, join_status: "pending" }],
      [A],
    ),
    1,
  );
  // rejected·left 는 세지 않는다
  assert.equal(
    countMemberCrewSlots(
      [
        { crew_id: A, join_status: "approved" },
        { crew_id: B, join_status: "rejected" },
        { crew_id: C, join_status: "left" },
      ],
      [],
    ),
    1,
  );
});
