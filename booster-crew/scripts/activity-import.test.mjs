/**
 * .FIT / .GPX 파일 업로드 · 원스텝 가민 기록 가져오기 단위 테스트
 *   실행: node --test scripts/activity-import.test.mjs   (booster-crew 폴더에서)
 *
 *  · GPX: 거리(하버사인)·운동시간·KST 날짜 경계·심박/케이던스/고도·km 랩·200점 경로 샘플링·오류 메시지
 *  · FIT: 실제 FIT 바이너리(정의/데이터/압축 타임스탬프/CRC)를 직접 만들어 파싱 검증
 *  · 중복 판정(±60초 · ±2%/50m) · 클라이언트 JSON 검증 · 원스텝↔크루원 동일인 매칭 규칙
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// @/ 별칭 · 확장자 없는 상대 import 를 node --test 에서 그대로 해석하기 위한 훅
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

import {
  MAX_ACTIVITY_FILE_BYTES,
  MAX_ACTIVITY_ROUTE_POINTS,
  buildKmSplits,
  haversineMeters,
  kstDateKeyFromUtcMs,
  parseActivityFile,
  sampleRoutePoints,
} from "../lib/activity-file-parser.ts";
import { buildRunDetailViewModel } from "../lib/run-detail.ts";

const { extractLogStartMs, isDuplicateActivity, validateClientParsedActivity } = await import(
  "../lib/activity-import.ts"
);
const { buildOneStepCandidate, normalizePhoneDigits, resolveOneStepCrewMatch } = await import(
  "../lib/garmin-onestep-import.ts"
);

/* ── GPX 픽스처 헬퍼 ────────────────────────────────────────── */

function buildGpx({ points, type = "running", name = "QA Run" }) {
  const body = points
    .map((p) => {
      const ext = `<extensions><gpxtpx:TrackPointExtension>${p.hr != null ? `<gpxtpx:hr>${p.hr}</gpxtpx:hr>` : ""}${p.cad != null ? `<gpxtpx:cad>${p.cad}</gpxtpx:cad>` : ""}</gpxtpx:TrackPointExtension></extensions>`;
      return `<trkpt lat="${p.lat}" lon="${p.lng}">${p.ele != null ? `<ele>${p.ele}</ele>` : ""}${p.time ? `<time>${p.time}</time>` : ""}${ext}</trkpt>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="unit-test"><trk><name>${name}</name><type>${type}</type><trkseg>${body}</trkseg></trk></gpx>`;
}

/** 위도 1도 ≈ 111.195km → 0.0001도 ≈ 11.12m. 동쪽으로 일정 거리만큼 이동한 트랙포인트 생성 */
function straightTrack({ count, stepDeg = 0.00045, startLat = 37.19865, startLng = 127.09833, startUtcMs = Date.UTC(2026, 11, 27, 10, 0, 0), intervalMs = 5000, hr, cad = 172 }) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      lat: (startLat).toFixed(6),
      lng: (startLng + i * stepDeg).toFixed(6),
      ele: (50 + i * 0.1).toFixed(1),
      time: new Date(startUtcMs + i * intervalMs).toISOString(),
      hr: hr != null ? hr(i) : undefined,
      cad,
    });
  }
  return out;
}

/* ── 1. GPX 파싱 ─────────────────────────────────────────────── */

test("GPX: 거리·시간·심박·케이던스·고도·km 랩·좌표 샘플을 실제 값으로 계산한다", () => {
  const points = straightTrack({ count: 120, hr: (i) => 140 + (i % 11) });
  const gpx = buildGpx({ points });
  const res = parseActivityFile({ fileName: "morning_run.gpx", bytes: new TextEncoder().encode(gpx) });
  assert.equal(res.ok, true, res.ok ? "" : res.error);
  const a = res.activity;

  assert.equal(a.kind, "gpx");
  assert.equal(a.category, "OUTDOOR_RUN");
  assert.equal(a.deviceName, "GPX 파일");
  assert.equal(a.memo, "morning_run.gpx");
  // 하버사인 누적 거리가 4km 이상, 5.5km 이하 (120점 · 약 40m 간격)
  assert.ok(a.distanceKm > 4 && a.distanceKm < 5.5, `distanceKm=${a.distanceKm}`);
  assert.equal(a.durationSeconds, 595); // 119 intervals × 5s
  assert.equal(a.avgHr, Math.round(points.reduce((s, p) => s + p.hr, 0) / points.length));
  assert.equal(a.maxHr, 150);
  assert.equal(a.cadenceSpm, 172);
  assert.ok(a.elevationGainM > 0);
  assert.equal(a.laps.length, Math.ceil(a.distanceMeters / 1000));
  assert.ok(a.laps[0].distanceKm > 0.99 && a.laps[0].durationSeconds > 0);
  assert.ok(a.laps[0].avgHr >= 140 && a.laps[0].avgHr <= 150);
  assert.equal(a.routePoints.length, points.length);
  assert.equal(a.rawPayload.averageHR, a.avgHr);
  assert.equal(a.rawPayload.averageRunCadenceInStepsPerMinute, 172);
  assert.ok(Array.isArray(a.rawPayload.laps) && a.rawPayload.laps[0].averageHR >= 140);
  assert.equal(a.rawPayload.laps[0].lapIndex, 1);
  assert.ok(Array.isArray(a.rawPayload.routePoints) && a.rawPayload.routePoints.length === points.length);
  // 3장 상세 카드(뷰모델)과 연결 확인
  const vm = buildRunDetailViewModel({
    id: "r1",
    activity_date: a.activityDate,
    distance_km: a.distanceKm,
    duration_seconds: a.durationSeconds,
    activity_type: a.category,
    source: "file_upload",
    memo: a.memo,
    avg_hr: a.avgHr,
    max_hr: a.maxHr,
    cadence_spm: a.cadenceSpm,
    elevation_gain_m: a.elevationGainM,
    laps: a.laps.map((l) => ({ ...l })),
    route_points: a.routePoints,
    start_time: a.startTimeUtc,
    device_name: a.deviceName,
  });
  assert.equal(vm.sourceLabel, "파일 업로드");
  assert.equal(vm.hasRoute, true);
  assert.equal(vm.hasLaps, true);
  assert.equal(vm.deviceName, undefined); // 뷰모델엔 없고 stats.device 에 나온다
  assert.equal(vm.stats.find((s) => s.key === "device").value, "GPX 파일");
  assert.equal(vm.dateLabel.includes("7월") || vm.dateLabel.includes("12월"), true);
});

test("GPX: KST 날짜 경계 — UTC 14:59:59 는 같은 날, 15:00:00 은 다음 날(KST)", () => {
  assert.equal(kstDateKeyFromUtcMs(Date.UTC(2026, 11, 27, 14, 59, 59)), "2026-12-27");
  assert.equal(kstDateKeyFromUtcMs(Date.UTC(2026, 11, 27, 15, 0, 0)), "2026-12-28");
  const gpx = buildGpx({
    points: straightTrack({ count: 10, startUtcMs: Date.UTC(2026, 11, 27, 15, 0, 0) }),
  });
  const res = parseActivityFile({ fileName: "late.gpx", bytes: new TextEncoder().encode(gpx) });
  assert.equal(res.ok, true);
  assert.equal(res.activity.activityDate, "2026-12-28");
  assert.equal(res.activity.startTimeUtc, "2026-12-27T15:00:00.000Z");
});

test("GPX: 좌표가 200개를 넘으면 양 끝을 포함해 200점으로 균등 샘플링한다", () => {
  const pts = [];
  for (let i = 0; i < 500; i += 1) pts.push([37.19 + i * 0.00001, 127.09 + i * 0.00001]);
  const out = sampleRoutePoints(pts, MAX_ACTIVITY_ROUTE_POINTS);
  assert.equal(out.length, 200);
  assert.equal(out[0][0], Math.round(pts[0][0] * 1e5) / 1e5);
  assert.equal(out[0][1], Math.round(pts[0][1] * 1e5) / 1e5);
  assert.equal(out[out.length - 1][0], Math.round(pts[pts.length - 1][0] * 1e5) / 1e5);
  assert.equal(out[out.length - 1][1], Math.round(pts[pts.length - 1][1] * 1e5) / 1e5);
});

test("GPX: 랩 분할은 1km 경계와 마지막 자투리 거리·시간을 실제 누적값으로 나눈다", () => {
  const samples = [];
  for (let i = 0; i <= 100; i += 1) {
    samples.push({ lat: 0, lng: 0, cumM: i * 25, timeMs: i * 60_000, hr: 150, ele: i });
  }
  const laps = buildKmSplits(samples, 2500);
  assert.equal(laps.length, 3);
  assert.equal(laps[0].distanceKm, 1);
  assert.equal(laps[0].durationSeconds, 2400); // 1000m / 25m per min = 40분
  assert.equal(laps[2].distanceKm, 0.5);
  assert.equal(laps[2].durationSeconds, 1200);
  assert.equal(laps[0].avgHr, 150);
});

test("GPX: 잘못된 파일은 친절한 한글 오류로 거부한다", () => {
  const enc = (s) => new TextEncoder().encode(s);
  const cases = [
    [parseActivityFile({ fileName: "note.txt", bytes: enc("hello") }), "지원하지 않는 파일 형식"],
    [parseActivityFile({ fileName: "empty.gpx", bytes: new Uint8Array() }), "빈 파일"],
    [parseActivityFile({ fileName: "bad.gpx", bytes: enc("<html>nope</html>") }), "GPX 파일 형식이 올바르지"],
    [parseActivityFile({ fileName: "short.gpx", bytes: enc("<gpx><trk><trkpt lat='1' lon='2'><time>2026-12-27T10:00:00Z</time></trkpt></trk></gpx>") }), "2개 미만"],
    [parseActivityFile({ fileName: "zero.gpx", bytes: enc(buildGpx({ points: [
      { lat: 37.1, lng: 127.1, time: "2026-12-27T10:00:00Z" },
      { lat: 37.1, lng: 127.1, time: "2026-12-27T10:01:00Z" },
    ] })) }), "0m"],
    [parseActivityFile({ fileName: "notime.gpx", bytes: enc(buildGpx({ points: [
      { lat: 37.1, lng: 127.1 }, { lat: 37.1005, lng: 127.1005 },
    ] })) }), "시간 정보"],
    [parseActivityFile({ fileName: "xxe.gpx", bytes: enc(`<!DOCTYPE x [<!ENTITY a "b">]>${buildGpx({ points: straightTrack({ count: 3 }) })}`) }), "엔티티"],
    [parseActivityFile({ fileName: "bike.gpx", bytes: enc(buildGpx({ points: straightTrack({ count: 20 }), type: "cycling" })) }), "러닝 활동이 아닌"],
  ];
  for (const [res, expected] of cases) {
    assert.equal(res.ok, false);
    assert.ok(res.error.includes(expected), `expected "${expected}" in "${res.error}"`);
  }
  // 크기 제한 (maxBytes 옵션으로 소형 검증)
  const big = parseActivityFile({ fileName: "a.gpx", bytes: new Uint8Array(2048), maxBytes: 1024 });
  assert.equal(big.ok, false);
  assert.ok(big.error.includes("크기가"));
  assert.equal(MAX_ACTIVITY_FILE_BYTES, 10 * 1024 * 1024);
});

/* ── 2. FIT 바이너리 픽스처 빌더 ─────────────────────────────── */

const CRC_TABLE = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
function fitCrc(bytes) {
  let crc = 0;
  for (const b of bytes) {
    let tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[b & 0xf];
    tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf];
  }
  return crc & 0xffff;
}
const FIT_EPOCH = 631065600;

class FitBuilder {
  constructor() {
    this.bytes = [];
    this.local = 0;
  }
  u8(v) { this.bytes.push(v & 0xff); }
  u16(v) { this.bytes.push(v & 0xff, (v >> 8) & 0xff); }
  u32(v) { this.bytes.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff); }
  i32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); this.bytes.push(...b); }
  define(global, fields, localType = null) {
    const lt = localType == null ? this.local++ : localType;
    this.u8(0x40 | (lt & 0x0f));
    this.u8(0); // reserved
    this.u8(0); // little endian
    this.u16(global);
    this.u8(fields.length);
    for (const f of fields) {
      this.u8(f.num);
      this.u8(f.size);
      this.u8(f.bt);
    }
    return lt;
  }
  data(lt, fields, values) {
    this.u8(lt & 0x0f);
    for (const f of fields) {
      const v = values[f.num] ?? (f.invalid ?? 0xffffffff);
      if (f.bt === 6 || f.bt === 12) this.u32(v);
      else if (f.bt === 5) this.i32(v);
      else if (f.bt === 4 || f.bt === 11) this.u16(v);
      else if (f.bt === 2 || f.bt === 0 || f.bt === 1 || f.bt === 13) this.u8(v);
      else throw new Error("unsupported test type");
    }
  }
  compressed(lt, offset, fields, values) {
    this.u8(0x80 | ((lt & 0x03) << 5) | (offset & 0x1f));
    for (const f of fields) {
      const v = values[f.num] ?? 0;
      if (f.bt === 6 || f.bt === 12) this.u32(v);
      else if (f.bt === 5) this.i32(v);
      else if (f.bt === 4) this.u16(v);
      else this.u8(v);
    }
  }
  build() {
    const data = Uint8Array.from(this.bytes);
    const out = new Uint8Array(14 + data.length + 2);
    out[0] = 14;
    out[1] = 0x10;
    out[2] = 0x40; out[3] = 0x0c;
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set([0x2e, 0x46, 0x49, 0x54], 8); // ".FIT"
    // 헤더 CRC (bytes 0..11)
    const hcrc = fitCrc(out.subarray(0, 12));
    new DataView(out.buffer).setUint16(12, hcrc, true);
    out.set(data, 14);
    const fcrc = fitCrc(out.subarray(0, 14 + data.length));
    new DataView(out.buffer).setUint16(14 + data.length, fcrc, true);
    return out;
  }
}

function buildRunningFit({ sport = 1, subSport = 0, startFit = 1798359779, laps = 3, compressed = false, corruptCrc = false } = {}) {
  const fb = new FitBuilder();
  const recordFields = [
    { num: 253, size: 4, bt: 6 },
    { num: 0, size: 4, bt: 5 },
    { num: 1, size: 4, bt: 5 },
    { num: 3, size: 1, bt: 2 },
    { num: 4, size: 1, bt: 2 },
    { num: 5, size: 4, bt: 6 },
    { num: 73, size: 4, bt: 6 },
    { num: 78, size: 4, bt: 6 },
  ];
  const recLt = fb.define(20, recordFields);
  // 압축 타임스탬프용 레코드 정의 (timestamp 필드 없음)
  const compFields = recordFields.filter((f) => f.num !== 253);
  let compLt = null;
  if (compressed) compLt = fb.define(20, compFields);

  const sessionFields = [
    { num: 253, size: 4, bt: 6 },
    { num: 2, size: 4, bt: 6 },
    { num: 5, size: 1, bt: 0 },
    { num: 6, size: 1, bt: 0 },
    { num: 7, size: 4, bt: 6 },
    { num: 8, size: 4, bt: 6 },
    { num: 9, size: 4, bt: 6 },
    { num: 11, size: 2, bt: 4 },
    { num: 16, size: 1, bt: 2 },
    { num: 17, size: 1, bt: 2 },
    { num: 18, size: 1, bt: 2 },
    { num: 22, size: 2, bt: 4 },
    { num: 23, size: 2, bt: 4 },
  ];
  const sessionLt = fb.define(18, sessionFields);
  const lapFields = [
    { num: 253, size: 4, bt: 6 },
    { num: 8, size: 4, bt: 6 },
    { num: 9, size: 4, bt: 6 },
    { num: 15, size: 1, bt: 2 },
    { num: 16, size: 1, bt: 2 },
    { num: 21, size: 2, bt: 4 },
    { num: 22, size: 2, bt: 4 },
  ];
  const lapLt = fb.define(19, lapFields);

  // 3km 러닝: 1km 씩 300초(5분), 심박 140→150, 케이던스 88(stride)→176spm
  const totalSec = laps * 300;
  const totalM = laps * 1000;
  const startLatDec = 37.19865;
  const startLngDec = 127.09833;
  const N = laps * 30; // 30 points per km
  for (let i = 0; i <= N; i += 1) {
    const frac = i / N;
    const ts = startFit + Math.round(frac * totalSec);
    const distM = frac * totalM;
    // 동쪽으로 ~ 총 2km 수준의 경도 이동 (37.2도 위도: 1도 경도≈88.5km → 3km ≈ 0.0339도)
    const lat = startLatDec + Math.sin(frac * Math.PI * 2) * 0.001;
    const lng = startLngDec + frac * 0.0339;
    const latSc = Math.round((lat * 2 ** 31) / 180);
    const lngSc = Math.round((lng * 2 ** 31) / 180);
    const values = {
      253: ts,
      0: latSc,
      1: lngSc,
      3: 140 + Math.round(frac * 10),
      4: 88,
      5: Math.round(distM * 100),
      73: 3200,
      78: Math.round((50 + frac * 20 + 500) * 5),
    };
    if (compressed && compLt != null && i % 2 === 1) {
      // 직전 레코드 타임스탬프(ts-? ) 기준 5초 후라고 가정하고 offset 으로 기록
      fb.compressed(compLt, ts & 0x1f, compFields, values);
    } else {
      fb.data(recLt, recordFields, values);
    }
  }
  for (let i = 0; i < laps; i += 1) {
    fb.data(lapLt, lapFields, {
      253: startFit + (i + 1) * 300,
      8: 300000,
      9: 100000,
      15: 142,
      16: 148,
      21: 10,
      22: 8,
    });
  }
  fb.data(sessionLt, sessionFields, {
    253: startFit + totalSec,
    2: startFit,
    5: sport,
    6: subSport,
    7: (totalSec + 2) * 1000,
    8: totalSec * 1000,
    9: totalM * 100,
    11: 210,
    16: 145,
    17: 150,
    18: 88,
    22: 30,
    23: 24,
  });
  const out = fb.build();
  if (corruptCrc) out[out.length - 1] ^= 0xff;
  return out;
}

test("FIT: 세션·랩·레코드(좌표/심박/케이던스/고도)를 파싱해 크루원 기록으로 정규화한다", () => {
  const bytes = buildRunningFit({ subSport: 1 }); // 트레드밀
  const res = parseActivityFile({ fileName: "garmin_run.fit", bytes });
  assert.equal(res.ok, true, res.ok ? "" : res.error);
  const a = res.activity;
  assert.equal(a.kind, "fit");
  assert.equal(a.category, "TREADMILL_RUN");
  assert.equal(a.deviceName, "FIT 파일");
  assert.equal(a.distanceKm, 3);
  assert.equal(a.durationSeconds, 900);
  assert.equal(a.avgHr, 145);
  assert.equal(a.maxHr, 150);
  assert.equal(a.cadenceSpm, 176); // 88 strides × 2
  assert.equal(a.caloriesKcal, 210);
  assert.equal(a.elevationGainM, 30);
  assert.equal(a.elevationLossM, 24);
  assert.equal(a.laps.length, 3);
  assert.equal(a.laps[0].distanceKm, 1);
  assert.equal(a.laps[0].durationSeconds, 300);
  assert.equal(a.laps[0].elevationDiffM, 2);
  assert.equal(a.routePoints.length, 91); // 3km × 30점/km + 시작점
  assert.equal(a.activityDate, kstDateKeyFromUtcMs((1798359779 + FIT_EPOCH) * 1000));
  assert.equal(a.rawPayload.averageHR, 145);
  assert.equal(a.rawPayload.averageRunCadenceInStepsPerMinute, 176);
});

test("FIT: 압축 타임스탬프 헤더 레코드도 정상 파싱한다", () => {
  const bytes = buildRunningFit({ subSport: 3, compressed: true }); // 트레일
  const res = parseActivityFile({ fileName: "trail.fit", bytes });
  assert.equal(res.ok, true, res.ok ? "" : res.error);
  assert.equal(res.activity.category, "TRAIL_RUN");
  assert.equal(res.activity.distanceKm, 3);
  assert.ok(res.activity.routePoints.length > 50);
});

test("FIT: 러닝이 아닌 종목·CRC 손상·서명 오류·거리 0 을 거부한다", () => {
  const cycling = parseActivityFile({ fileName: "bike.fit", bytes: buildRunningFit({ sport: 2 }) });
  assert.equal(cycling.ok, false);
  assert.ok(cycling.error.includes("러닝 활동이 아닌"));

  const corrupt = parseActivityFile({ fileName: "bad.fit", bytes: buildRunningFit({ corruptCrc: true }) });
  assert.equal(corrupt.ok, false);
  assert.ok(corrupt.error.includes("CRC"));

  const garbage = parseActivityFile({ fileName: "x.fit", bytes: new TextEncoder().encode("not a fit file at all") });
  assert.equal(garbage.ok, false);
  assert.ok(garbage.error.includes(".FIT"));

  const tiny = parseActivityFile({ fileName: "t.fit", bytes: new Uint8Array([14, 16, 0x40, 0x0c]) });
  assert.equal(tiny.ok, false);
  assert.ok(tiny.error.includes("손상"));

  const zero = parseActivityFile({ fileName: "zero.fit", bytes: buildRunningFit({ laps: 0 }) });
  assert.equal(zero.ok, false);
  assert.ok(zero.error.includes("거리") || zero.error.includes("0m"));

  const empty = parseActivityFile({ fileName: "e.fit", bytes: new Uint8Array() });
  assert.equal(empty.ok, false);
  assert.ok(empty.error.includes("빈 파일"));
});

/* ── 3. 중복 판정 · 시작 시각 추출 ───────────────────────────── */

test("중복 판정: 시작 시각 ±60초 + 거리 ±2%(또는 50m) 가 겹치면 중복", () => {
  const base = Date.UTC(2026, 11, 27, 10, 0, 0);
  const candidate = { activityDate: "2026-12-27", distanceKm: 5.0, startMs: base };
  // 같은 시각, 거리 40m 차이 (50m 이내) → 중복
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-27", distanceKm: 5.04, startMs: base + 30_000 }, candidate), true);
  // 61초 차이 → 중복 아님
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-27", distanceKm: 5.0, startMs: base + 61_000 }, candidate), false);
  // 거리 0.2km 차이 (2% = 0.1km, 50m 보다 큼) → 중복 아님
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-27", distanceKm: 5.2, startMs: base + 10_000 }, candidate), false);
  // 10km 기록은 2% = 200m 까지 허용
  const longRun = { activityDate: "2026-12-27", distanceKm: 10, startMs: base };
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-27", distanceKm: 10.15, startMs: base }, longRun), true);
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-27", distanceKm: 10.3, startMs: base }, longRun), false);
  // 시작 시각이 없는 기존 기록(직접 입력)은 같은 날짜 + 거리면 중복
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-27", distanceKm: 5.02, startMs: null }, candidate), true);
  assert.equal(isDuplicateActivity({ activityDate: "2026-12-26", distanceKm: 5.0, startMs: null }, candidate), false);
});

test("extractLogStartMs: raw_payload.startTimeInSeconds · start_time_utc 에서 시작 시각을 읽는다", () => {
  assert.equal(extractLogStartMs({ startTimeInSeconds: 1798359779 }), 1798359779 * 1000);
  assert.equal(extractLogStartMs({}, "2026-12-27T10:00:00.000Z"), Date.UTC(2026, 11, 27, 10, 0, 0));
  assert.equal(extractLogStartMs({ memo: "수동 기록" }), null);
});

/* ── 4. 클라이언트 JSON 검증 ─────────────────────────────────── */

test("validateClientParsedActivity: 정상 파싱 결과를 통과시키고 raw_payload 를 서버에서 다시 만든다", () => {
  const res = parseActivityFile({
    fileName: "qa.gpx",
    bytes: new TextEncoder().encode(buildGpx({ points: straightTrack({ count: 40 }) })),
  });
  assert.equal(res.ok, true);
  // 클라이언트가 paceSecPerKm 나 rawPayload 를 조작해 보내도 서버가 다시 계산한다
  const tampered = { ...res.activity, rawPayload: { hacked: true }, laps: res.activity.laps.map((l) => ({ ...l, paceSecPerKm: 1 })) };
  const validated = validateClientParsedActivity(tampered);
  assert.equal(validated.ok, true);
  assert.equal(validated.activity.rawPayload.hacked, undefined);
  assert.equal(validated.activity.rawPayload.averageHR, res.activity.avgHr);
  assert.ok(validated.activity.laps[0].paceSecPerKm > 60);

  // 잘못된 값 거부
  assert.equal(validateClientParsedActivity({ ...res.activity, distanceKm: 0 }).ok, false);
  assert.equal(validateClientParsedActivity({ ...res.activity, category: "CYCLING" }).ok, false);
  assert.equal(validateClientParsedActivity({ ...res.activity, fileName: "a.exe" }).ok, false);
  assert.equal(validateClientParsedActivity({ ...res.activity, durationSeconds: -5 }).ok, false);
  assert.equal(validateClientParsedActivity(null).ok, false);
});

/* ── 5. 원스텝 ↔ 크루원 동일인 매칭 ──────────────────────────── */

test("resolveOneStepCrewMatch: 가민 계정·이메일+이름·전화번호+이름 매칭과 보류 규칙", () => {
  const crewMembers = [
    { id: "c1", name: "김유나", email: "myjjelove@naver.com", phone: "01041088036" },
    { id: "c2", name: "이유창", email: "jetomic@naver.com", phone: "01038380026" },
    { id: "c3", name: "이교직", email: "allakj@naver.com", phone: "01056826161" },
    { id: "c4", name: "동명이인", email: "a@b.com", phone: "01011112222" },
    { id: "c5", name: "동명이인", email: "a@b.com", phone: "01011112222" },
  ];
  // 1) 같은 garmin_user_id
  const m1 = resolveOneStepCrewMatch({
    oneStep: { id: "o1", name: "이유창", phone: "010-3838-0026", invite_email: "jetomic@naver.com" },
    garminUserId: "g-1",
    crewMembers,
    crewGarminMemberByUserId: { "g-1": "c2" },
  });
  assert.deepEqual(m1, { status: "matched", crewMemberId: "c2", method: "garmin_user_id" });

  // 2) 이메일 + 이름 (+전화 일치)
  const m2 = resolveOneStepCrewMatch({
    oneStep: { id: "o2", name: "김유나", phone: "010-4108-8036", invite_email: "MYJJELOVE@naver.com" },
    garminUserId: "g-2",
    crewMembers,
    crewGarminMemberByUserId: {},
  });
  assert.deepEqual(m2, { status: "matched", crewMemberId: "c1", method: "email+name" });

  // 이메일은 같지만 이름이 다르면 보류
  const m3 = resolveOneStepCrewMatch({
    oneStep: { id: "o3", name: "다른사람", phone: null, invite_email: "myjjelove@naver.com" },
    garminUserId: null,
    crewMembers,
    crewGarminMemberByUserId: {},
  });
  assert.equal(m3.status, "mismatch");

  // 후보가 여러 명이면 보류
  const m4 = resolveOneStepCrewMatch({
    oneStep: { id: "o4", name: "동명이인", phone: "010-1111-2222", invite_email: "a@b.com" },
    garminUserId: null,
    crewMembers,
    crewGarminMemberByUserId: {},
  });
  assert.equal(m4.status, "ambiguous");

  // 3) 이름 + 전화번호 일치 (이메일 없음)
  const m5 = resolveOneStepCrewMatch({
    oneStep: { id: "o5", name: "이유창", phone: "+82 10-3838-0026", invite_email: null },
    garminUserId: null,
    crewMembers,
    crewGarminMemberByUserId: {},
  });
  assert.deepEqual(m5, { status: "matched", crewMemberId: "c2", method: "phone+name" });

  // 일치하는 회원 없음
  const m6 = resolveOneStepCrewMatch({
    oneStep: { id: "o6", name: "김창민", phone: "010-6262-8511", invite_email: "ckddls1223@naver.com" },
    garminUserId: "g-6",
    crewMembers,
    crewGarminMemberByUserId: {},
  });
  assert.equal(m6.status, "no_member");
  assert.equal(normalizePhoneDigits("+82 10-3838-0026"), "01038380026");
});

test("buildOneStepCandidate: 러닝만 후보로 만들고 비러닝은 제외 · 랩 상세 fallback 병합", () => {
  const running = buildOneStepCandidate(
    {
      id: "a1",
      member_id: "o1",
      garmin_user_id: "g1",
      summary_id: "25506433148",
      activity_type: "TREADMILL_RUNNING",
      activity_name: "트레드밀 러닝",
      start_time_utc: "2026-12-26T01:38:10+00:00",
      duration_seconds: 7571,
      distance_meters: 21200,
      raw_payload: {
        activityType: "TREADMILL_RUNNING",
        activityName: "트레드밀 러닝",
        startTimeInSeconds: 1798249090,
        durationInSeconds: 7571,
        distanceInMeters: 21200,
        averageHR: 136,
      },
    },
    {
      summary_id: "25506433148",
      activity_id: "25506433148",
      laps: [{ lapIndex: 1, distanceKm: 1.002, durationSeconds: 356, averageHR: 131, maxHR: 143 }],
      route_points: [],
      detail_summary: { deviceName: "Garmin Forerunner 970" },
    },
  );
  assert.ok(running);
  assert.equal(running.category, "TREADMILL_RUN");
  assert.equal(running.activityDate, "2026-12-26");
  assert.equal(running.distanceKm, 21.2);
  assert.equal(running.startMs, 1798249090 * 1000);
  assert.equal(running.rawPayload.laps.length, 1);
  assert.equal(running.rawPayload.activityDetails.summary.deviceName, "Garmin Forerunner 970");

  const strength = buildOneStepCandidate({
    id: "a2",
    member_id: "o1",
    garmin_user_id: "g1",
    summary_id: "s2",
    activity_type: "STRENGTH_TRAINING",
    activity_name: "근력 훈련",
    start_time_utc: "2026-12-20T08:58:19+00:00",
    duration_seconds: 4043,
    distance_meters: null,
    raw_payload: { activityType: "STRENGTH_TRAINING", activityName: "근력 훈련", startTimeInSeconds: 1797325099 },
  });
  assert.equal(strength, null);

  const noDistance = buildOneStepCandidate({
    id: "a3",
    member_id: "o1",
    garmin_user_id: "g1",
    summary_id: "s3",
    activity_type: "RUNNING",
    activity_name: "러닝",
    start_time_utc: "2026-12-20T08:58:19+00:00",
    duration_seconds: 1000,
    distance_meters: 0,
    raw_payload: { activityType: "RUNNING", startTimeInSeconds: 1797325099 },
  });
  assert.equal(noDistance, null);

  // 휠체어 푸시런(가민 API 샘플 활동)은 이름에 RUN 이 있어도 러닝이 아니다
  const wheelchair = buildOneStepCandidate({
    id: "a4",
    member_id: "o1",
    garmin_user_id: "g1",
    summary_id: "13976479",
    activity_type: "WHEELCHAIR_PUSH_RUN",
    activity_name: "SampleActivity",
    start_time_utc: "2026-12-18T21:25:00+00:00",
    duration_seconds: 4681,
    distance_meters: 4410.92,
    raw_payload: { activityType: "WHEELCHAIR_PUSH_RUN", activityName: "SampleActivity", startTimeInSeconds: 1797629100, distanceInMeters: 4410.92 },
  });
  assert.equal(wheelchair, null);
});

test("haversineMeters: 알려진 거리(위도 0.009도 ≈ 1000m)와 대칭성", () => {
  const d = haversineMeters(37.19865, 127.09833, 37.207643, 127.09833); // 위도 0.008993도 ≈ 1000m
  assert.ok(d > 995 && d < 1005, `d=${d}`);
  assert.equal(haversineMeters(37.1, 127.1, 37.2, 127.2), haversineMeters(37.2, 127.2, 37.1, 127.1));
});
