/**
 * lib/me-monthly.ts 단위 테스트 — /me 상단 3칸 '이번 달' 대체 지표
 *   실행: node --test scripts/me-monthly.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildMonthlyMemberStats,
  monthLabelKo,
  monthlyDistanceKm,
  monthlyRankOf,
} from "../lib/me-monthly.ts";
import * as i18nMod from "../lib/i18n/messages.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const members = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

test("monthlyDistanceKm: 실제 원거리(distance_km) 우선, 없으면 credited_km, 음수/NaN 은 0", () => {
  assert.equal(monthlyDistanceKm({ distance_km: 10.5, credited_km: 5 }), 10.5);
  assert.equal(monthlyDistanceKm({ distance_km: 0, credited_km: 7.2 }), 7.2);
  assert.equal(monthlyDistanceKm({ distance_km: "12.3", credited_km: null }), 12.3);
  assert.equal(monthlyDistanceKm({ distance_km: null, credited_km: null }), 0);
  assert.equal(monthlyDistanceKm({ distance_km: -3, credited_km: 0 }), 0);
});

test("buildMonthlyMemberStats: 이번 달 로그만 집계 · 승인 크루원만 · km 내림차순 정렬", () => {
  const logs = [
    { member_id: "a", activity_date: "2026-12-02", distance_km: 10, credited_km: 10 },
    { member_id: "a", activity_date: "2026-12-20T21:00:00+09:00", distance_km: 5.5, credited_km: 5.5 },
    { member_id: "b", activity_date: "2026-12-05", distance_km: 20, credited_km: 20 },
    { member_id: "c", activity_date: "2026-11-30", distance_km: 99, credited_km: 99 }, // 지난달 — 제외
    { member_id: "c", activity_date: "2026-12-11", distance_km: 0, credited_km: 4 }, // credited 대체
    { member_id: "x", activity_date: "2026-12-01", distance_km: 50, credited_km: 50 }, // 승인 크루원 아님 — 제외
    { member_id: "b", activity_date: "2026-12-31", distance_km: 3, credited_km: 3 },
  ];
  const stats = buildMonthlyMemberStats({ members, logs, monthKey: "2026-12" });
  assert.deepEqual(
    stats.map((s) => [s.memberId, s.km, s.runCount]),
    [
      ["b", 23, 2],
      ["a", 15.5, 2],
      ["c", 4, 1],
      ["d", 0, 0],
    ],
  );
});

test("monthlyRankOf: 이번 달 기록이 있는 회원은 1-based 순위, 기록 0 이면 null", () => {
  const logs = [
    { member_id: "a", activity_date: "2026-12-02", distance_km: 10 },
    { member_id: "b", activity_date: "2026-12-03", distance_km: 25 },
    { member_id: "c", activity_date: "2026-12-04", distance_km: 10 },
  ];
  const stats = buildMonthlyMemberStats({ members, logs, monthKey: "2026-12" });
  assert.equal(monthlyRankOf(stats, "b"), 1);
  assert.equal(monthlyRankOf(stats, "a"), 2); // 동점(10km) → b 다음 a(id 순)
  assert.equal(monthlyRankOf(stats, "d"), null); // 이번 달 기록 없음
  assert.equal(monthlyRankOf(stats, "없는회원"), null);
});

test("시즌 0개(로컬 데이터 없음)일 때도 이번 달 숫자가 0이 아닌 실제 기록으로 채워진다", () => {
  // prod 상태처럼 시즌이 없는 경우: season 기반 summary 는 0 이지만 monthly 는 실제 값
  const logs = [{ member_id: "a", activity_date: "2026-12-27", distance_km: 8.4, credited_km: 8.4 }];
  const stats = buildMonthlyMemberStats({ members, logs, monthKey: "2026-12" });
  const mine = stats.find((s) => s.memberId === "a");
  assert.deepEqual([mine.km, mine.runCount, monthlyRankOf(stats, "a")], [8.4, 1, 1]);
});

test("monthLabelKo: YYYY-MM → '12월' (이상한 값은 원문 유지)", () => {
  assert.equal(monthLabelKo("2026-12"), "12월");
  assert.equal(monthLabelKo("2027-01"), "1월");
  assert.equal(monthLabelKo("2027-09"), "9월");
  assert.equal(monthLabelKo(""), "");
  assert.equal(monthLabelKo("2026-13"), "2026-13");
});

test("서버 /me: 시즌이 없을 때만 crew_mileage_logs 이번 달 조회로 monthlySummary 를 채운다", () => {
  const src = readFileSync(path.join(root, "app/(site)/me/page.tsx"), "utf8");
  assert.ok(src.includes("buildMonthlyMemberStats"));
  assert.ok(src.includes("monthlyRankOf"));
  assert.ok(src.includes(".from(\"crew_mileage_logs\")"));
  assert.ok(src.includes("`${monthKey}-01`"));
  assert.ok(/const monthlySummary = season && activeCrew\s*\? null\s*: crewless\s*\? \(\(\) => \{[\s\S]{0,400}\}\)\(\)\s*: \(\(\) => \{/.test(src), "season 이 있을 때는 monthlySummary=null · 무소속은 개인 기록으로 계산");
  assert.ok(src.includes("monthlySummary={monthlySummary}"));
});

test("/me 상단 3칸: 시즌이 없으면 이번 달 마일리지·이번 달 기록·크루 월간 순위, 시즌이 있으면 기존 시즌 라벨", () => {
  const src = readFileSync(path.join(root, "components/me-view.tsx"), "utf8");
  assert.ok(src.includes("\"이번 달 마일리지\""));
  assert.ok(src.includes("\"이번 달 기록\""));
  assert.ok(src.includes("\"크루 월간 순위\""));
  assert.ok(src.includes("\"이번 시즌\"") && src.includes("\"크루 내 순위\""));
  assert.ok(src.includes("const monthScope = !season && monthlySummary ? monthlySummary : null"));
  assert.ok(src.includes("진행 중인 시즌 없음 · ${monthLabelKo(monthScope.monthKey)} 기록 기준"));
});

test("가민 연동 안내 한 줄: /me 연동 설정·연동 완료 카드·배너 / VDOT / 시계 연동 설정에 모두 들어간다", () => {
  const note = "연동 이후 새로 뛴 러닝부터 자동 반영됩니다. (연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요)";
  const me = readFileSync(path.join(root, "components/me-view.tsx"), "utf8");
  assert.ok(me.includes(note));
  assert.ok(me.includes("GARMIN_SYNC_NOTE"));
  assert.ok(me.includes("💡 원스텝에서 이미 가민을 연동했어도 이름·전화번호(또는 이메일)가 같으면 크루원에 자동 반영됩니다."));
  assert.ok(me.includes("원스텝 가민 자동 반영 중"));
  // (i18n Batch 3-2) VDOT 화면 문구는 lib/i18n/messages.ts 의 KO.pace 로 분기한다 — 한국어 원문 유지 확인
  const vdot = readFileSync(path.join(root, "components/vdot-detail-view.tsx"), "utf8");
  assert.ok(vdot.includes("pm.garminPolicyNoteShort"));
  assert.equal(i18nMod.KO.pace.garminPolicyNoteShort, "연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요.");
  const gear = readFileSync(path.join(root, "components/member-settings-gear.tsx"), "utf8");
  assert.ok(gear.includes(note));
});
