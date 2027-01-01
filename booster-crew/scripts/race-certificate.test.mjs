/**
 * lib/race-certificate.ts 단위 테스트 (Canvas 없이 순수 데이터·포맷·페이스·코스·완주 기록 매핑만 검증)
 *   실행: node --test scripts/race-certificate.test.mjs   (booster-crew 폴더에서)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CERT_BRAND,
  CERT_DEFAULT_THEME,
  CERT_EVENTS,
  CERT_FORMATS,
  CERT_SAMPLE,
  CERT_THEMES,
  CERT_WATERMARK,
  buildCertViewModel,
  buildLiveRoomFinishRecords,
  calcCertPaceSeconds,
  certBibLabel,
  certCustomEvent,
  certDistanceLabel,
  certEventFromDistanceKm,
  certFileName,
  certFormatById,
  certPaceLabel,
  certRankingHref,
  certThemeById,
  filterFinishRecords,
  formatCertDate,
  formatCertPace,
  formatCertTime,
  mergeFinishRecords,
  normalizeRaceKey,
  officialFinishRecordsForRoom,
  officialRecordMatchesRoom,
  parseCertTime,
  projectCertCourse,
  roomStartMsKst,
} from "../lib/race-certificate.ts";

test("포맷 3종 — 9:16 STORY(1080×1920) · 4:5 FEED(1080×1350) · STICKER 투명 PNG(1080×1920)", () => {
  assert.equal(CERT_FORMATS.length, 3);
  assert.deepEqual(
    CERT_FORMATS.map((f) => f.id),
    ["story", "feed", "sticker"],
  );
  assert.equal(CERT_FORMATS[0].name, "9:16 STORY");
  assert.equal(CERT_FORMATS[0].width, 1080);
  assert.equal(CERT_FORMATS[0].height, 1920);
  assert.equal(CERT_FORMATS[1].name, "4:5 FEED");
  assert.equal(CERT_FORMATS[1].width, 1080);
  assert.equal(CERT_FORMATS[1].height, 1350);
  assert.equal(CERT_FORMATS[2].name, "STICKER (PNG)");
  assert.equal(CERT_FORMATS[2].transparent, true);
  assert.equal(CERT_FORMATS[2].width, 1080);
  assert.equal(CERT_FORMATS[2].height, 1920);
  // 포스터(STORY/FEED)는 투명이 아니다
  assert.equal(CERT_FORMATS[0].transparent, false);
  assert.equal(CERT_FORMATS[1].transparent, false);
  assert.equal(certFormatById("feed").id, "feed");
  assert.equal(certFormatById("nope").id, "story");
});

test("테마 5종 — 블루(기본) · 화이트 · 블랙 · 오렌지 · 라임", () => {
  assert.equal(CERT_THEMES.length, 5);
  assert.deepEqual(
    CERT_THEMES.map((t) => t.id),
    ["blue", "white", "black", "orange", "lime"],
  );
  assert.equal(CERT_DEFAULT_THEME, "blue");
  assert.equal(certThemeById("blue").accent, "#5B9BFF");
  assert.equal(certThemeById("orange").accent, "#F95D1F");
  assert.equal(certThemeById("lime").accent, "#A3E635");
  // 화이트 테마는 흰 잉크(다크 체크보드 미리보기), 블랙 테마는 검은 잉크
  assert.equal(certThemeById("white").stickerInk, "white");
  assert.equal(certThemeById("black").stickerInk, "black");
  // 워터마크·브랜드 문구
  assert.equal(CERT_BRAND, "CREWONE");
  assert.equal(CERT_WATERMARK, "crewone.co.kr");
});

test("종목 프리셋 · 대회 거리 매칭 · 직접입력 종목", () => {
  assert.deepEqual(
    CERT_EVENTS.map((e) => e.label),
    ["FULL", "HALF", "10K", "5K", "ULTRA"],
  );
  assert.equal(certEventFromDistanceKm(42.2).id, "full");
  assert.equal(certEventFromDistanceKm(42.195).id, "full");
  assert.equal(certEventFromDistanceKm(21.1).id, "half");
  assert.equal(certEventFromDistanceKm(10).id, "10k");
  assert.equal(certEventFromDistanceKm(5).id, "5k");
  assert.equal(certEventFromDistanceKm(100).id, "ultra");
  // 화성 궁평항 32K 같은 비표준 거리는 프리셋 없음 → 직접입력 종목
  assert.equal(certEventFromDistanceKm(32), null);
  const custom = certCustomEvent(32);
  assert.equal(custom.label, "32K");
  assert.equal(custom.km, 32);
  assert.equal(custom.distanceLabel, "32 KM");
  assert.equal(certDistanceLabel(42.195), "42.195 KM");
  assert.equal(certDistanceLabel(21.0975), "21.0975 KM");
  assert.equal(certDistanceLabel(10), "10 KM");
  assert.equal(certDistanceLabel(32.5), "32.5 KM");
  assert.equal(certDistanceLabel(0), "");
});

test("완주 기록 파싱 — 콜론·점·따옴표·h/m/s 형식 허용, 모호한 숫자열 거부", () => {
  assert.equal(parseCertTime("3:14:22"), 11662);
  assert.equal(parseCertTime("3.14.22"), 11662);
  assert.equal(parseCertTime("3:14'22\""), 11662);
  assert.equal(parseCertTime("3h14m22s"), 11662);
  assert.equal(parseCertTime("38:12"), 2292);
  assert.equal(parseCertTime(" 3:14:22 "), 11662);
  assert.equal(parseCertTime("0:01"), 1);
  assert.equal(parseCertTime(""), null);
  assert.equal(parseCertTime(null), null);
  assert.equal(parseCertTime("abc"), null);
  assert.equal(parseCertTime("31422"), null);
  assert.equal(parseCertTime("3:99:00"), null);
  assert.equal(parseCertTime("3:14:60"), null);
  assert.equal(parseCertTime("0:00"), null);
});

test("완주 타임 표기 — 1시간 이상 h:mm:ss, 미만 m:ss", () => {
  assert.equal(formatCertTime(11662), "3:14:22");
  assert.equal(formatCertTime(2292), "38:12");
  assert.equal(formatCertTime(41040), "11:24:00");
  assert.equal(formatCertTime(0), "");
  assert.equal(formatCertTime(null), "");
});

test("평균 페이스 자동 계산 — 시간 ÷ 거리(km)", () => {
  // 3:14:22 풀코스 = 11662s / 42.195km = 276.4s/km → 4:36 /KM
  const fullPace = calcCertPaceSeconds(11662, 42.195);
  assert.ok(Math.abs(fullPace - 276.38) < 0.05);
  assert.equal(formatCertPace(fullPace), "4:36");
  assert.equal(certPaceLabel(fullPace), "4:36 /KM");
  // 1:32:00 하프 = 5520s / 21.0975km = 261.6s/km → 4:22 /KM
  assert.equal(formatCertPace(calcCertPaceSeconds(5520, 21.0975)), "4:22");
  // 11:24:00 울트라 100K = 41040s / 100km = 410.4s/km → 6:50 /KM
  assert.equal(formatCertPace(calcCertPaceSeconds(41040, 100)), "6:50");
  // 38:12 10K = 2292s / 10km = 229.2s/km → 3:49 /KM
  assert.equal(formatCertPace(calcCertPaceSeconds(2292, 10)), "3:49");
  assert.equal(calcCertPaceSeconds(null, 10), null);
  assert.equal(calcCertPaceSeconds(100, 0), null);
  assert.equal(formatCertPace(null), "");
  assert.equal(certPaceLabel(null), "");
});

test("날짜 표기 — YYYY-MM-DD → MON D YYYY", () => {
  assert.equal(formatCertDate("2027-03-21"), "MAR 21 2027");
  assert.equal(formatCertDate("2027-01-10"), "JAN 10 2027");
  assert.equal(formatCertDate("2027-12-31"), "DEC 31 2027");
  assert.equal(formatCertDate(""), "");
  assert.equal(formatCertDate("2027-13-01"), "");
  assert.equal(formatCertDate("not-a-date"), "");
});

test("코스 라인 투영 — cos(위도) 보정 · 0..1 정규화 · 긴 변=1 · 점 2개 미만은 빈 배열", () => {
  const pts = projectCertCourse([
    [37.5, 127.0, 0],
    [37.5, 127.1, 10],
    [37.6, 127.1, 20],
  ]);
  assert.equal(pts.length, 3);
  for (const p of pts) {
    assert.ok(p.x >= -1e-9 && p.x <= 1 + 1e-9, `x in 0..1: ${p.x}`);
    assert.ok(p.y >= -1e-9 && p.y <= 1 + 1e-9, `y in 0..1: ${p.y}`);
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  // 경도 0.1도 × cos(37.55°) ≈ 0.079 vs 위도 0.1도 → 긴 변(위도)이 0..1, 가로는 cos 만큼
  const cosMid = Math.cos((37.55 * Math.PI) / 180);
  assert.ok(Math.abs(Math.min(...ys) - 0) < 1e-9 && Math.abs(Math.max(...ys) - 1) < 1e-9);
  assert.ok(Math.abs(Math.min(...xs) - (0.5 - cosMid / 2)) < 0.01, `x min=${Math.min(...xs)}`);
  assert.ok(Math.abs(Math.max(...xs) - (0.5 + cosMid / 2)) < 0.01, `x max=${Math.max(...xs)} cos=${cosMid}`);
  // 위도 보정: 같은 도(度) 차이면 세로(위도)가 가로(경도×cos)보다 길다
  const vertical = projectCertCourse([
    [37.5, 127.0],
    [37.5, 127.02],
    [37.54, 127.02],
  ]);
  const vx = Math.max(...vertical.map((p) => p.x)) - Math.min(...vertical.map((p) => p.x));
  const vy = Math.max(...vertical.map((p) => p.y)) - Math.min(...vertical.map((p) => p.y));
  assert.ok(Math.abs(vy - 1) < 1e-9);
  assert.ok(Math.abs(vx - (0.02 * Math.cos((37.52 * Math.PI) / 180)) / 0.04) < 0.01, `cos(37.52°) 보정 x span=${vx}`);
  // 잘못된 입력
  assert.deepEqual(projectCertCourse(null), []);
  assert.deepEqual(projectCertCourse([[37.5, 127.0]]), []);
  assert.deepEqual(
    projectCertCourse([
      [999, 999],
      [37.5, 127.0],
    ]),
    [],
  );
  // 최대 점 수 리샘플
  const many = Array.from({ length: 1000 }, (_, i) => [37.5 + i * 0.0001, 127 + i * 0.0001]);
  assert.equal(projectCertCourse(many, 200).length, 200);
});

test("뷰모델 — 빈 입력은 플레이스홀더 · 대회명+기록이 있으면 ready", () => {
  const empty = buildCertViewModel({});
  assert.equal(empty.raceName, "RACE NAME");
  assert.equal(empty.timeLabel, "--:--:--");
  assert.equal(empty.paceLabel, "--:-- /KM");
  assert.equal(empty.runnerName, "YOUR NAME");
  assert.equal(empty.ready, false);
  assert.equal(empty.bibLabel, "");
  assert.equal(empty.crewLabel, "");
  assert.deepEqual(empty.course, []);

  const vm = buildCertViewModel({
    raceName: "  seoul marathon 2027 ",
    eventLabel: "full",
    eventKm: 42.195,
    dateKey: "2027-03-21",
    finishTime: "3:14:22",
    runnerName: "hong gildong",
    bibNumber: "1225",
    crewName: "running crew",
    coursePoints: [
      { x: 0.1, y: 0.2 },
      { x: 0.9, y: 0.8 },
    ],
    useCourse: true,
  });
  assert.equal(vm.raceName, "SEOUL MARATHON 2027");
  assert.equal(vm.eventLabel, "FULL");
  assert.equal(vm.distanceLabel, "42.195 KM");
  assert.equal(vm.dateLabel, "MAR 21 2027");
  assert.equal(vm.timeLabel, "3:14:22");
  assert.equal(vm.paceValue, "4:36");
  assert.equal(vm.paceLabel, "4:36 /KM");
  assert.equal(vm.runnerName, "HONG GILDONG");
  assert.equal(vm.bibLabel, "NO. 1225");
  assert.equal(vm.crewLabel, "RUNNING CREW");
  assert.equal(vm.course.length, 2);
  assert.equal(vm.ready, true);

  // 코스 토글 끄면 코스 빠짐
  const noCourse = buildCertViewModel({ raceName: "A", finishTime: "1:00:00", eventKm: 10, coursePoints: vm.course, useCourse: false });
  assert.deepEqual(noCourse.course, []);
  // 기록만 있고 대회명이 없으면 ready 아님
  assert.equal(buildCertViewModel({ finishTime: "1:00:00" }).ready, false);
  // 대회명만 있고 기록이 없으면 ready 아님
  assert.equal(buildCertViewModel({ raceName: "X" }).ready, false);
});

test("배번 표기 — NO. 1225 · 중복 접두어 제거", () => {
  assert.equal(certBibLabel("1225"), "NO. 1225");
  assert.equal(certBibLabel("NO. 1225"), "NO. 1225");
  assert.equal(certBibLabel("no.1225"), "NO. 1225");
  assert.equal(certBibLabel("#1225"), "NO. 1225");
  assert.equal(certBibLabel("A-12"), "NO. A-12");
  assert.equal(certBibLabel(""), "");
  assert.equal(certBibLabel(null), "");
});

test("파일 이름 · 공식랭킹 인증 URL · 샘플", () => {
  assert.equal(
    certFileName({ raceName: "Seoul Marathon 2027", timeLabel: "3:14:22", format: "story" }),
    "crewone-finisher-seoul-marathon-2027-31422-story.png",
  );
  assert.equal(certFileName({ raceName: "2027 서울마라톤", timeLabel: "3:14:22", format: "sticker" }), "crewone-finisher-race-31422-sticker.png");
  assert.equal(CERT_SAMPLE.time, "3:14:22");
  assert.equal(CERT_SAMPLE.eventId, "full");
  // 예시로 채우기 — 실제 회원·운영자 이름이 아닌 중립 예시(홍길동)만 쓴다
  assert.equal(CERT_SAMPLE.runnerName, "HONG GILDONG");
  assert.equal(CERT_SAMPLE.crewName, "RUNNING CREW");

  const href = certRankingHref({ eventId: "full", raceName: "2027 서울마라톤", finishTime: "3:14:22", dateKey: "2027-03-21" });
  const url = new URL(href, "https://crewone.co.kr");
  assert.equal(url.pathname, "/ranking");
  assert.equal(url.searchParams.get("submit"), "1");
  assert.equal(url.searchParams.get("event"), "full");
  assert.equal(url.searchParams.get("race"), "2027 서울마라톤");
  assert.equal(url.searchParams.get("time"), "3:14:22");
  assert.equal(url.searchParams.get("date"), "2027-03-21");
  // ultra·custom 은 공식 랭킹 4종목이 아니라서 event·time 을 비운다
  const ultra = new URL(certRankingHref({ eventId: "ultra", raceName: "금강울트라", finishTime: "11:24:00", dateKey: "2027-05-22" }), "https://crewone.co.kr");
  assert.equal(ultra.searchParams.get("submit"), "1");
  assert.equal(ultra.searchParams.get("event"), null);
  assert.equal(ultra.searchParams.get("time"), null);
  assert.equal(ultra.searchParams.get("date"), "2027-05-22");
});

test("대회 출발 시각(KST) → epoch ms", () => {
  assert.equal(roomStartMsKst("2027-03-21", "07:30"), Date.parse("2027-03-21T07:30:00+09:00"));
  assert.equal(roomStartMsKst("2027-01-10", "09:00"), Date.parse("2027-01-10T09:00:00+09:00"));
  assert.ok(Number.isNaN(roomStartMsKst("", "09:00")));
  assert.ok(Number.isNaN(roomStartMsKst("2027-01-10", "")));
});

test("라이브 완주 기록 — 골인 통과 기록에서 완주 타임 계산 (출발 오프셋 반영)", () => {
  const room = { id: "r1", title: "2027 서울마라톤", race_date: "2027-03-21", start_time: "07:30", distance_km: 42.2 };
  const runners = [
    { id: "a", display_name: "홍길동", bib_number: "1225", start_offset_sec: 0, member_id: "m1" },
    { id: "b", display_name: "장성진", bib_number: "77", start_offset_sec: 60, member_id: null },
    { id: "c", display_name: "미완주", bib_number: "9", start_offset_sec: 0 },
  ];
  const splits = [
    { runner_id: "a", checkpoint_km: 40, passed_at: "2027-03-21T10:40:00+09:00" }, // 40km 는 골인 아님
    { runner_id: "a", checkpoint_km: 42.2, passed_at: "2027-03-21T10:44:22+09:00" }, // 3:14:22
    { runner_id: "b", checkpoint_km: 42.2, passed_at: "2027-03-21T11:00:00+09:00" }, // 3:30:00 − 1분 = 3:29:00
    { runner_id: "c", checkpoint_km: 21.1, passed_at: "2027-03-21T09:05:00+09:00" },
  ];
  const recs = buildLiveRoomFinishRecords(room, runners, splits);
  assert.equal(recs.length, 2);
  // 빠른 기록이 먼저
  assert.equal(recs[0].name, "홍길동");
  assert.equal(recs[0].timeLabel, "3:14:22");
  assert.equal(recs[0].paceLabel, "4:36 /KM");
  assert.equal(recs[0].bibNumber, "1225");
  assert.equal(recs[0].source, "live");
  assert.equal(recs[0].memberId, "m1");
  assert.equal(recs[1].name, "장성진");
  assert.equal(recs[1].timeLabel, "3:29:00");
  // 48시간 초과는 버린다
  const bad = buildLiveRoomFinishRecords(
    { ...room, race_date: "2027-03-19" },
    [{ id: "x", display_name: "X", bib_number: "1", start_offset_sec: 0 }],
    [{ runner_id: "x", checkpoint_km: 42.2, passed_at: "2027-03-21T10:44:22+09:00" }],
  );
  assert.equal(bad.length, 0);
});

test("공식기록 ↔ 대회방 매칭 — 대회명 또는 날짜(±2일)+종목", () => {
  const room = { title: "2027 서울마라톤", race_date: "2027-03-21", distance_km: 42.2 };
  assert.equal(normalizeRaceKey("제21회 2027 서울마라톤"), "서울마라톤");
  // 이름 매칭
  assert.equal(officialRecordMatchesRoom(room, { raceName: "서울마라톤", distance: "full", raceDate: null }), true);
  assert.equal(officialRecordMatchesRoom(room, { raceName: "2026 서울마라톤", distance: "full", raceDate: "2026-03-15" }), true);
  // 다른 대회
  assert.equal(officialRecordMatchesRoom(room, { raceName: "2024 춘천마라톤", distance: "full", raceDate: "2024-10-27" }), false);
  // 이름은 달라도 같은 날짜 + 같은 종목
  assert.equal(officialRecordMatchesRoom(room, { raceName: "서울 국제마라톤", distance: "full", raceDate: "2027-03-22" }), true);
  // 같은 날짜라도 종목이 다르면 아님
  assert.equal(officialRecordMatchesRoom(room, { raceName: "서울 국제마라톤", distance: "half", raceDate: "2027-03-21" }), false);
  // 날짜가 멀면 아님
  assert.equal(officialRecordMatchesRoom(room, { raceName: "부산마라톤", distance: "full", raceDate: "2027-04-10" }), false);

  const official = [
    { id: "o1", memberId: "m9", memberName: "장성진", crewName: "러닝크루", distance: "full", recordSeconds: 9537, raceName: "2027 서울마라톤", raceDate: "2027-03-21" },
    { id: "o2", memberId: "m8", memberName: "김철수", crewName: "다른크루", distance: "full", recordSeconds: 10000, raceName: "2024 춘천마라톤", raceDate: "2024-10-27" },
  ];
  const mapped = officialFinishRecordsForRoom({ id: "r1", title: "2027 서울마라톤", race_date: "2027-03-21", start_time: "07:30", distance_km: 42.2 }, official);
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].name, "장성진");
  assert.equal(mapped[0].crewName, "러닝크루");
  assert.equal(mapped[0].timeLabel, "2:38:57");
  assert.equal(mapped[0].source, "official");
  assert.equal(mapped[0].paceLabel, "3:46 /KM");
});

test("완주 기록 합치기·검색 — 같은 이름·타임 중복 제거, 이름/크루/배번 검색", () => {
  const live = [
    { id: "live:1", name: "홍길동", crewName: null, bibNumber: "1225", finishSeconds: 11662, timeLabel: "3:14:22", paceValue: "4:36", paceLabel: "4:36 /KM", source: "live", memberId: "m1" },
  ];
  const official = [
    { id: "official:1", name: "홍길동", crewName: "러닝크루", bibNumber: null, finishSeconds: 11662, timeLabel: "3:14:22", paceValue: "4:36", paceLabel: "4:36 /KM", source: "official", memberId: "m1" },
    { id: "official:2", name: "장성진", crewName: "러닝크루", bibNumber: null, finishSeconds: 9537, timeLabel: "2:38:57", paceValue: "3:46", paceLabel: "3:46 /KM", source: "official", memberId: "m2" },
  ];
  const merged = mergeFinishRecords(live, official);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].name, "장성진");
  assert.equal(merged[1].source, "live"); // 실측 우선

  assert.deepEqual(filterFinishRecords(merged, "").length, 2);
  assert.equal(filterFinishRecords(merged, "1225")[0].name, "홍길동");
  assert.equal(filterFinishRecords(merged, "길동")[0].name, "홍길동");
  assert.equal(filterFinishRecords(merged, "러닝크루").length, 2);
  assert.equal(filterFinishRecords(merged, "러닝크루 2:38").length, 1);
  assert.equal(filterFinishRecords(merged, "없는사람").length, 0);
});

test("예시·플레이스홀더 정화 — 기록증 소스·모달에 운영자·실제 회원 이름이 남지 않는다", () => {
  const FORBIDDEN = [/GYOJIK/i, /이교직/, /교직/, /allakj/i, /861213/, /BOOSTER RC/i, /부스터/];
  for (const rel of [
    "lib/race-certificate.ts",
    "components/race-certificate-modal.tsx",
    "components/race-certificate-canvas.ts",
  ]) {
    const src = readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
    for (const re of FORBIDDEN) {
      assert.equal(re.test(src), false, `${rel} 에 남은 값: ${re}`);
    }
  }
  // 예시 값 · placeholder 는 중립 예시(홍길동 · RUNNING CREW)
  const modal = readFileSync(new URL("../components/race-certificate-modal.tsx", import.meta.url), "utf8");
  assert.ok(modal.includes('placeholder="예: HONG GILDONG"'));
  assert.ok(modal.includes('placeholder="예: RUNNING CREW"'));
});
