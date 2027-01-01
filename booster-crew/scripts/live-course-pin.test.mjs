/**
 * lib/live-course-pin.ts 단위 테스트 — 라이브 코스 지도 출발·골인 핀 통합 규칙
 *   실행: node --test scripts/live-course-pin.test.mjs   (booster-crew 폴더에서)
 *
 *  · 왕복 코스(출발↔골인 ≤ 150m — 예: 제21회 여수해양마라톤) → 「출발 · 골인」 통합 핀 1개
 *  · 편도 코스(출발≠골인 — 예: 2027 서울마라톤) → 「출발」·「골인」 핀 2개 유지
 *  · live-course-map.tsx · /live 페이지가 이 헬퍼와 카피(data-testid 유지)를 실제로 쓰는지 소스 가드
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  COURSE_PIN_META,
  ROUND_TRIP_PIN_THRESHOLD_M,
  coursePinLabel,
  courseStartFinishMeters,
  haversineMeters,
  isRoundTripCourse,
  resolveCoursePins,
} from "../lib/live-course-pin.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Haversine — 같은 좌표 0m · 위도 0.001° ≈ 111.2m", () => {
  assert.equal(haversineMeters([37.5, 127.0], [37.5, 127.0]), 0);
  const d = haversineMeters([37.5, 127.0], [37.501, 127.0]);
  assert.ok(d > 110.5 && d < 112, `0.001° 위도 거리 ≈ 111.2m (실측 ${d})`);
  const dLng = haversineMeters([37.5, 127.0], [37.5, 127.001]);
  assert.ok(dLng > 87 && dLng < 89, `0.001° 경도(위도 37.5) ≈ 88m (실측 ${dLng})`);
});

test("왕복 코스 — 출발=골인(여수해양마라톤) → 「출발 · 골인」 통합 핀 1개", () => {
  // 실제 제21회 여수해양마라톤 GPX: 첫 좌표와 끝 좌표가 같음 (진남경기장 출발·골인)
  const points = [
    [34.76137, 127.72604, 0],
    [34.761909, 127.72515, 0.141],
    [34.76137, 127.72604, 42.2],
  ];
  assert.equal(courseStartFinishMeters(points), 0);
  assert.equal(isRoundTripCourse(points), true);

  const pins = resolveCoursePins(points);
  assert.equal(pins.length, 1, "겹치는 출발·골인 핀은 1개로 통합");
  assert.equal(pins[0].kind, "round-trip");
  assert.equal(pins[0].label, "출발 · 골인");
  assert.equal(pins[0].lat, 34.76137);
  assert.equal(pins[0].lng, 127.72604);
  assert.equal(pins[0].color, COURSE_PIN_META["round-trip"].color);
  assert.match(pins[0].color, /linear-gradient/, "통합 핀은 출발(초록)→골인(파랑) 그라디언트");
  assert.equal(COURSE_PIN_META["round-trip"].label, "출발 · 골인");
});

test("왕복 임계값 — 150m 이내(90m·딱 150m)는 통합, 150m 초과(≈151m)는 편도 2개", () => {
  assert.equal(ROUND_TRIP_PIN_THRESHOLD_M, 150);

  // ≈ 89m — 2027 영주소백산마라톤(90.5m)·울산 런 페스타(79.3m) 같은 근접 왕복
  const near = [
    [37.5, 127.0, 0],
    [37.5008, 127.0, 5],
  ];
  const nearPins = resolveCoursePins(near);
  assert.equal(nearPins.length, 1);
  assert.equal(nearPins[0].kind, "round-trip");
  assert.ok(Math.abs(nearPins[0].lat - 37.5004) < 1e-9, "통합 핀은 출발·골인 중점");
  assert.ok(Math.abs(nearPins[0].lng - 127.0) < 1e-9);

  // 딱 임계값(≤ 150m) — 포함
  const atThreshold = resolveCoursePins(near, { thresholdM: 89 });
  assert.equal(atThreshold.length, 1, "임계값과 같으면 왕복으로 통합");
  assert.equal(isRoundTripCourse(near, 89), true);
  assert.equal(isRoundTripCourse(near, 88.9), false, "임계값을 넘으면 편도");

  // ≈ 151m — 2개 핀
  const far = [
    [37.5, 127.0, 0],
    [37.50136, 127.0, 5],
  ];
  const farPins = resolveCoursePins(far);
  assert.equal(farPins.length, 2);
  assert.deepEqual(
    farPins.map((p) => p.kind),
    ["start", "finish"],
  );
  assert.deepEqual(
    farPins.map((p) => p.label),
    ["출발", "골인"],
  );
});

test("편도 코스 — 출발≠골인(2027 서울마라톤 ≈ 11.1km) → 출발·골인 2개 핀 유지", () => {
  // 실제 2027 서울마라톤 GPX: 출발(광화문 일대)과 골인(잠실)이 약 11km 떨어짐
  const points = [
    [37.572, 126.9769, 0],
    [37.55, 127.05, 20],
    [37.512, 127.072, 42.195],
  ];
  const dist = courseStartFinishMeters(points);
  assert.ok(dist > 10_000, `출발·골인 거리 10km 이상 (실측 ${dist})`);
  assert.equal(isRoundTripCourse(points), false);

  const pins = resolveCoursePins(points);
  assert.equal(pins.length, 2);
  const [start, finish] = pins;
  assert.equal(start.kind, "start");
  assert.equal(start.label, "출발");
  assert.equal(start.color, "#10b981");
  assert.equal(start.lat, 37.572);
  assert.equal(start.lng, 126.9769);
  assert.equal(finish.kind, "finish");
  assert.equal(finish.label, "골인");
  assert.equal(finish.color, "#2563eb");
  assert.equal(finish.lat, 37.512);
  assert.equal(finish.lng, 127.072);
});

test("유효 좌표 2개 미만·비숫자 → 빈 핀 목록 (크래시 없음)", () => {
  assert.deepEqual(resolveCoursePins([]), []);
  assert.deepEqual(resolveCoursePins(null), []);
  assert.deepEqual(resolveCoursePins([[34.76, 127.72, 0]]), []);
  assert.deepEqual(
    resolveCoursePins([
      [Number.NaN, 127.72],
      [34.77, 127.73],
    ]),
    [],
  );
  assert.equal(courseStartFinishMeters([[34.76, 127.72]]), null);
  assert.equal(isRoundTripCourse([]), false);
});

test("로케일 — 핀 라벨 ko(출발/골인/출발 · 골인) · en(Start/Finish/Start · Finish)", () => {
  const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;
  const roundTrip = [
    [34.76137, 127.72604, 0],
    [34.761909, 127.72515, 0.141],
    [34.76137, 127.72604, 42.2],
  ];
  const oneWay = [
    [37.572, 126.9769, 0],
    [37.55, 127.05, 20],
    [37.512, 127.072, 42.195],
  ];

  // 기본(로케일 없음 · ko)은 기존 한국어 원문 그대로
  assert.equal(resolveCoursePins(roundTrip)[0].label, "출발 · 골인");
  assert.deepEqual(resolveCoursePins(oneWay, { locale: "ko" }).map((p) => p.label), ["출발", "골인"]);

  // 영문(en) — 핀 문구에 한글이 남지 않는다
  const enRound = resolveCoursePins(roundTrip, { locale: "en" });
  assert.equal(enRound.length, 1);
  assert.equal(enRound[0].label, "Start · Finish");
  assert.doesNotMatch(enRound[0].label, HANGUL);
  assert.equal(enRound[0].color, COURSE_PIN_META["round-trip"].color, "색은 로케일과 무관하게 그대로");

  const enOneWay = resolveCoursePins(oneWay, { locale: "en" });
  assert.deepEqual(enOneWay.map((p) => p.kind), ["start", "finish"]);
  assert.deepEqual(enOneWay.map((p) => p.label), ["Start", "Finish"]);
  for (const pin of enOneWay) assert.doesNotMatch(pin.label, HANGUL);
  assert.equal(enOneWay[0].color, "#10b981");
  assert.equal(enOneWay[1].color, "#2563eb");

  // 종류별 라벨 헬퍼 — 영문 외 로케일은 한국어
  assert.equal(coursePinLabel("start", "en"), "Start");
  assert.equal(coursePinLabel("finish", "en"), "Finish");
  assert.equal(coursePinLabel("round-trip", "en"), "Start · Finish");
  assert.equal(coursePinLabel("start", "ko"), "출발");
  assert.equal(coursePinLabel("finish", "ko"), "골인");
  assert.equal(coursePinLabel("round-trip", null), "출발 · 골인");
  assert.equal(COURSE_PIN_META.start.labelEn, "Start");
  assert.equal(COURSE_PIN_META.finish.labelEn, "Finish");
  assert.equal(COURSE_PIN_META["round-trip"].labelEn, "Start · Finish");
  assert.equal(COURSE_PIN_META["round-trip"].label, "출발 · 골인", "한국어 원문 유지");
});

test("소스 가드 — live-course-map 은 하드코딩 출발/골인 마커 대신 resolveCoursePins 를 쓰고, 로케일을 넘긴다", () => {
  const mapSrc = readSrc("components/live-course-map.tsx");
  assert.match(mapSrc, /from "@\/lib\/live-course-pin"/);
  assert.match(mapSrc, /for \(const pin of resolveCoursePins\(points, \{ locale \}\)\)/, "로케일별 핀 라벨");
  assert.match(mapSrc, /data-live-pin=/);
  assert.doesNotMatch(mapSrc, /makeLabelIcon\("출발"/, "출발 핀 하드코딩 제거");
  assert.doesNotMatch(mapSrc, /makeLabelIcon\("골인"/, "골인 핀 하드코딩 제거");
  assert.match(mapSrc, /pin\.kind/, "핀 종류를 아이콘에 전달");
  assert.match(mapSrc, /aria-label=\{locale === "en" \? "Course map" : "코스 지도"\}/, "지도 aria-label 로케일 분기");
  assert.match(mapSrc, /useI18n\(\)/, "클라이언트 로케일 컨텍스트 사용");
});

test("소스 가드 — /live 1탭 기록증 CTA (사진 넣기 가치 · testId 유지 · PR #85 모달 연결)", () => {
  const pageSrc = readSrc("app/(site)/live/page.tsx");
  assert.match(pageSrc, /testId="live-cert-launcher"/, "기존 E2E 훅 유지");
  assert.match(pageSrc, /📷 사진 넣어 완주 기록증 만들기/);
  assert.match(pageSrc, /내 사진 한 장 \+ 완주 기록 → 인스타 스토리용 기록증 카드/);
  assert.match(pageSrc, /Make a finish certificate with your photo/, "영문 로케일 카피");
  // 배치: 3단계 안내(</ol>) 뒤 전폭 카드형 버튼
  const olIdx = pageSrc.indexOf("</ol>");
  const launcherIdx = pageSrc.indexOf('testId="live-cert-launcher"');
  assert.ok(olIdx > 0 && launcherIdx > olIdx, "기록증 CTA 는 3단계 안내 뒤에 배치");
  assert.match(pageSrc, /<RaceCertificateLauncher[\s\S]*?hint=\{/, "2줄 카드형(제목+보조설명)");

  const modalSrc = readSrc("components/race-certificate-modal.tsx");
  assert.match(modalSrc, /hint\?: ReactNode/);
  assert.match(modalSrc, /<RaceCertificateModal[\s\S]*?prefill=\{prefill\}/, "PR #85 사진 합성 모달 연결 유지");
});
