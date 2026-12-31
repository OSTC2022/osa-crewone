/**
 * lib/strength-motion-export.ts 단위 테스트 — 실사 재현용 키프레임 3컷 · 파일명 · manifest(모션 데이터·프롬프트 가이드)
 *   실행: node --test scripts/strength-motion-export.test.mjs   (booster-crew 폴더에서)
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

const types = await import("../lib/strength-motion-types.ts");
const engine = await import("../lib/strength-motion-engine.ts");
const storage = await import("../lib/strength-motion-storage.ts");
const exporter = await import("../lib/strength-motion-export.ts");

function poseWith(joints, height = 0, foreAft = 0) {
  const p = types.createDefaultMotionPose();
  for (const [id, e] of Object.entries(joints)) p.joints[id] = e;
  p.pelvisOffset = { height, foreAft };
  return p;
}

function kf(time, pose, label, id) {
  return { id: id ?? `kf-${time}`, time, pose: pose ?? types.createDefaultMotionPose(), ...(label ? { label } : {}) };
}

function makeClip(keyframes, overrides = {}) {
  return {
    version: 1,
    exerciseId: "bird-dog",
    name: "버드독",
    duration: 4,
    interpolation: "smooth",
    prop: "mat",
    keyframes,
    updatedAt: "2026-12-31T00:00:00.000Z",
    ...overrides,
  };
}

// ── 파일명 ─────────────────────────────────────────────────────────────
test("파일명 — {exerciseId}-ref-start/peak/end.png · -ref-sheet.png · -ref-manifest.json", () => {
  assert.equal(exporter.buildExportFilename("bird-dog", "start"), "bird-dog-ref-start.png");
  assert.equal(exporter.buildExportFilename("bird-dog", "peak"), "bird-dog-ref-peak.png");
  assert.equal(exporter.buildExportFilename("bird-dog", "end"), "bird-dog-ref-end.png");
  assert.equal(exporter.buildExportFilename("bird-dog", "sheet"), "bird-dog-ref-sheet.png");
  assert.equal(exporter.buildExportFilename("bird-dog", "manifest"), "bird-dog-ref-manifest.json");
});

test("파일명 — 슬러그 규칙(영상 저장과 동일) · 대문자/공백/빈 값 처리", () => {
  assert.equal(exporter.buildExportFilename("Single Leg Hip Thrust", "peak"), "single-leg-hip-thrust-ref-peak.png");
  assert.equal(exporter.buildExportFilename("Calf_Raise 2", "manifest"), "calf_raise-2-ref-manifest.json");
  assert.equal(exporter.buildExportFilename("", "sheet"), "custom-ref-sheet.png");
  assert.equal(exporter.buildExportFilename("   ", "start"), "custom-ref-start.png");
  // 영상 파일 이름({id}-motion.webm)과 같은 슬러그(sanitizeMotionExerciseKey)를 쓴다
  for (const id of ["bird-dog", "single-leg-hip-thrust", "Wall_Sit"]) {
    const slug = storage.sanitizeMotionExerciseKey(id);
    assert.ok(exporter.buildExportFilename(id, "sheet").startsWith(`${slug}-ref-`));
  }
});

// ── 3컷 시점 계산 ──────────────────────────────────────────────────────
test("3컷 시점 — 키프레임 4개면 첫 · 중간(floor(4/2)=2) · 마지막 키프레임 시각", () => {
  const clip = makeClip([kf(0.2, null, "시작"), kf(1.1, null, "올림"), kf(2.4, null, "정점"), kf(3.6, null, "복귀")], { duration: 4 });
  const cuts = exporter.computeReferenceCutTimes(clip);
  assert.deepEqual(cuts.map((c) => c.id), ["start", "peak", "end"]);
  assert.deepEqual(cuts.map((c) => c.label), ["시작", "정점", "마무리"]);
  assert.deepEqual(cuts.map((c) => c.time), [0.2, 2.4, 3.6]);
  assert.deepEqual(cuts.map((c) => c.timeNorm), [0.05, 0.6, 0.9]);
  assert.deepEqual(cuts.map((c) => c.file), [
    "bird-dog-ref-start.png",
    "bird-dog-ref-peak.png",
    "bird-dog-ref-end.png",
  ]);
});

test("3컷 시점 — 키프레임 3개면 그대로 첫 · 가운데 · 마지막", () => {
  const clip = makeClip([kf(0, null), kf(1.5, null), kf(3, null)], { duration: 4 });
  const cuts = exporter.computeReferenceCutTimes(clip);
  assert.deepEqual(cuts.map((c) => c.time), [0, 1.5, 3]);
  assert.deepEqual(cuts.map((c) => c.timeNorm), [0, 0.375, 0.75]);
});

test("3컷 시점 — 키프레임 5개면 중간은 index 2(floor(5/2))", () => {
  const clip = makeClip([kf(0, null), kf(0.5, null), kf(1.2, null), kf(2.5, null), kf(3.8, null)], { duration: 4 });
  const cuts = exporter.computeReferenceCutTimes(clip);
  assert.deepEqual(cuts.map((c) => c.time), [0, 1.2, 3.8]);
});

test("3컷 시점 — 키프레임 2개 이하면 정규화 0 / 0.5 / 0.99 × 길이", () => {
  for (const keyframes of [[kf(0, null), kf(2, null)], [kf(1, null)], []]) {
    const cuts = exporter.computeReferenceCutTimes(makeClip(keyframes, { duration: 4 }));
    assert.deepEqual(cuts.map((c) => c.time), [0, 2, 3.96]);
    assert.deepEqual(cuts.map((c) => c.timeNorm), [0, 0.5, 0.99]);
  }
  const cuts5 = exporter.computeReferenceCutTimes(makeClip([kf(1, null)], { duration: 5 }));
  assert.deepEqual(cuts5.map((c) => c.time), [0, 2.5, 4.95]);
  assert.deepEqual(cuts5.map((c) => c.timeNorm), [0, 0.5, 0.99]);
});

test("3컷 시점 — 키프레임이 시간순이 아니어도 정렬해서 고른다", () => {
  const clip = makeClip([kf(3.6, null), kf(0.2, null), kf(2.4, null), kf(1.1, null)], { duration: 4 });
  const cuts = exporter.computeReferenceCutTimes(clip);
  assert.deepEqual(cuts.map((c) => c.time), [0.2, 2.4, 3.6]);
});

test("3컷 시점 — 키프레임 시각은 [0, duration − 0.01] 안으로 자른다(뷰어 wrap 방지)", () => {
  const clip = makeClip([kf(-1, null), kf(2, null), kf(9, null)], { duration: 4 });
  const cuts = exporter.computeReferenceCutTimes(clip);
  assert.deepEqual(cuts.map((c) => c.time), [0, 2, 3.99]);
  for (const c of cuts) {
    assert.ok(c.time >= 0 && c.time < 4, `time ${c.time} 은 0 이상 4 미만`);
    assert.ok(c.timeNorm >= 0 && c.timeNorm <= 1, `timeNorm ${c.timeNorm} 은 0~1`);
  }
  // 반올림으로 duration 에 닿는 경우도 한 칸 안쪽으로
  const near = exporter.computeReferenceCutTimes(makeClip([kf(0, null), kf(1, null), kf(3.996, null)], { duration: 4 }));
  assert.equal(near[2].time, 3.99);
  assert.ok(near[2].time < 4);
});

test("3컷 시점 — 길이가 0·NaN 이어도 예외 없이 0~duration 안의 값을 돌려준다", () => {
  for (const duration of [0, NaN]) {
    const cuts = exporter.computeReferenceCutTimes(makeClip([], { duration }));
    assert.equal(cuts.length, 3);
    for (const c of cuts) {
      assert.ok(Number.isFinite(c.time) && c.time >= 0);
      assert.ok(Number.isFinite(c.timeNorm) && c.timeNorm >= 0 && c.timeNorm <= 1);
    }
  }
});

// ── manifest 구조 ──────────────────────────────────────────────────────
const sampleClip = makeClip(
  [
    kf(0.2, poseWith({ leftKnee: [20, 0, 0], leftHip: [10, 0, 0] }, -0.1, 0), "시작"),
    kf(1.1, poseWith({ leftKnee: [60, 0, 0], leftHip: [45, 0, 0] }, 0.05, 0.02), "올림"),
    kf(2.4, poseWith({ leftKnee: [95, 0, 0], leftHip: [70, 0, 0] }, 0.2, 0.05), "정점"),
    kf(3.6, poseWith({ leftKnee: [30, 0, 0], leftHip: [15, 0, 0] }, -0.05, 0), "복귀"),
  ],
  { exerciseId: "single-leg-hip-thrust", name: "한발 힙쓰러스트", duration: 4, prop: "mat" },
);

const sampleMeta = {
  exerciseName: "한발 힙쓰러스트",
  cameraPreset: "three-quarter",
  generatedAt: "2026-12-31T12:00:00.000Z",
};

test("manifest — 운동 ID · 이름 · 길이 · 키프레임 시점 · 3컷 시점/파일 · 카메라 · 소품", () => {
  const m = exporter.buildLiveActionReferenceManifest(sampleClip, sampleMeta);
  assert.equal(m.version, 1);
  assert.equal(m.kind, "crewone-strength-live-action-reference");
  assert.equal(m.exerciseId, "single-leg-hip-thrust");
  assert.equal(m.exerciseName, "한발 힙쓰러스트");
  assert.equal(m.generatedAt, "2026-12-31T12:00:00.000Z");
  assert.equal(m.duration, 4);
  assert.equal(m.interpolation, "smooth");
  assert.equal(m.prop, "mat");
  assert.equal(m.propLabel, "매트");
  assert.deepEqual(m.camera, { preset: "three-quarter", label: "3/4 사선" });

  assert.equal(m.keyframes.length, 4);
  assert.deepEqual(m.keyframes.map((k) => k.index), [1, 2, 3, 4]);
  assert.deepEqual(m.keyframes.map((k) => k.time), [0.2, 1.1, 2.4, 3.6]);
  assert.deepEqual(m.keyframes.map((k) => k.timeNorm), [0.05, 0.275, 0.6, 0.9]);
  assert.deepEqual(m.keyframes.map((k) => k.label), ["시작", "올림", "정점", "복귀"]);

  assert.equal(m.cuts.length, 3);
  assert.deepEqual(m.cuts.map((c) => c.id), ["start", "peak", "end"]);
  assert.deepEqual(m.cuts.map((c) => c.label), ["시작", "정점", "마무리"]);
  assert.deepEqual(m.cuts.map((c) => c.time), [0.2, 2.4, 3.6]);
  assert.deepEqual(m.cuts.map((c) => c.timeNorm), [0.05, 0.6, 0.9]);
  assert.deepEqual(m.cuts.map((c) => c.file), [
    "single-leg-hip-thrust-ref-start.png",
    "single-leg-hip-thrust-ref-peak.png",
    "single-leg-hip-thrust-ref-end.png",
  ]);

  assert.deepEqual(m.files, {
    start: "single-leg-hip-thrust-ref-start.png",
    peak: "single-leg-hip-thrust-ref-peak.png",
    end: "single-leg-hip-thrust-ref-end.png",
    sheet: "single-leg-hip-thrust-ref-sheet.png",
    manifest: "single-leg-hip-thrust-ref-manifest.json",
  });
  assert.deepEqual(m.sheet, {
    file: "single-leg-hip-thrust-ref-sheet.png",
    columns: 3,
    order: ["start", "peak", "end"],
    labels: ["시작", "정점", "마무리"],
  });
  assert.deepEqual(m.notes, []);
});

test("manifest — 키프레임 3개 미만이면 0 / 0.5 / 0.99 시점 · cuts[].pose 는 그 시점의 샘플 자세", () => {
  const clip = makeClip([kf(0, poseWith({ leftKnee: [90, 0, 0] }), "시작"), kf(2, null, "끝")], { duration: 4 });
  const m = exporter.buildLiveActionReferenceManifest(clip, sampleMeta);
  assert.deepEqual(m.cuts.map((c) => c.time), [0, 2, 3.96]);
  assert.deepEqual(m.cuts.map((c) => c.timeNorm), [0, 0.5, 0.99]);
  // start 컷 = 0초 자세(무릎 90도)
  assert.ok(Math.abs(m.cuts[0].pose.joints.leftKnee[0] - 90) < 0.11, `start 무릎 ${m.cuts[0].pose.joints.leftKnee[0]}`);
  // peak 컷 = 2초 자세(끝 키프레임과 같은 0도)
  assert.ok(Math.abs(m.cuts[1].pose.joints.leftKnee[0]) < 0.11, `peak 무릎 ${m.cuts[1].pose.joints.leftKnee[0]}`);
});

test("manifest — cuts[].pose 는 17개 관절 전부 · sampleMotionPoseEuler 를 소수 1자리로 반올림한 값", () => {
  const m = exporter.buildLiveActionReferenceManifest(sampleClip, sampleMeta);
  for (const cut of m.cuts) {
    assert.deepEqual(Object.keys(cut.pose.joints).sort(), [...types.MOTION_JOINT_IDS].sort());
    const sampled = engine.sampleMotionPoseEuler(sampleClip, cut.time);
    for (const id of types.MOTION_JOINT_IDS) {
      for (let axis = 0; axis < 3; axis++) {
        const raw = engine.roundTo(sampled.joints[id][axis], 1);
        const expected = raw === 0 ? 0 : raw; // -0 정규화
        assert.equal(cut.pose.joints[id][axis], expected, `${cut.id} ${id}[${axis}]`);
      }
    }
    const rawHeight = engine.roundTo(sampled.pelvisOffset.height, 3);
    const rawForeAft = engine.roundTo(sampled.pelvisOffset.foreAft, 3);
    assert.equal(cut.pose.pelvisOffset.height, rawHeight === 0 ? 0 : rawHeight);
    assert.equal(cut.pose.pelvisOffset.foreAft, rawForeAft === 0 ? 0 : rawForeAft);
  }
  // 정점 컷(2.4초)은 정점 키프레임 자세 그대로 — 무릎 95도 · 골반 높이 0.2
  assert.ok(Math.abs(m.cuts[1].pose.joints.leftKnee[0] - 95) < 0.11);
  assert.ok(Math.abs(m.cuts[1].pose.pelvisOffset.height - 0.2) < 0.001);
  // 세 컷의 자세는 서로 다르다
  assert.notDeepEqual(m.cuts[0].pose.joints, m.cuts[1].pose.joints);
  assert.notDeepEqual(m.cuts[1].pose.joints, m.cuts[2].pose.joints);
  // -0 이 섞이지 않는다
  for (const cut of m.cuts) {
    for (const id of types.MOTION_JOINT_IDS) {
      for (const v of cut.pose.joints[id]) assert.ok(!Object.is(v, -0), `${cut.id} ${id} 에 -0`);
    }
  }
});

test("manifest — 카메라 기본값(3/4 사선) · 프리셋 라벨 · 직접 지정 라벨 · 소품 라벨 · 이름 대체 순서", () => {
  const noMeta = exporter.buildLiveActionReferenceManifest(sampleClip);
  assert.deepEqual(noMeta.camera, { preset: "three-quarter", label: "3/4 사선" });
  assert.equal(noMeta.exerciseName, "한발 힙쓰러스트");
  assert.ok(!Number.isNaN(Date.parse(noMeta.generatedAt)), "generatedAt 은 ISO 시각");
  // generatedAt 은 호출 시각
  assert.ok(Math.abs(Date.parse(noMeta.generatedAt) - Date.now()) < 5000);

  const left = exporter.buildLiveActionReferenceManifest(sampleClip, { cameraPreset: "left" });
  assert.deepEqual(left.camera, { preset: "left", label: "좌측면" });
  const custom = exporter.buildLiveActionReferenceManifest(sampleClip, { cameraPreset: "front", cameraLabel: "정면 고정 카메라" });
  assert.deepEqual(custom.camera, { preset: "front", label: "정면 고정 카메라" });
  for (const preset of types.MOTION_CAMERA_PRESET_IDS) {
    const m = exporter.buildLiveActionReferenceManifest(sampleClip, { cameraPreset: preset });
    assert.equal(m.camera.label, types.MOTION_CAMERA_PRESET_LABELS[preset]);
  }

  // meta.exerciseName 없으면 clip.name, 이름까지 비면 exerciseId
  const byClipName = exporter.buildLiveActionReferenceManifest(sampleClip, {});
  assert.equal(byClipName.exerciseName, "한발 힙쓰러스트");
  const byId = exporter.buildLiveActionReferenceManifest({ ...sampleClip, name: "", exerciseId: "single-leg-hip-thrust" }, {});
  assert.equal(byId.exerciseName, "single-leg-hip-thrust");

  // 소품 라벨 — 모든 소품 id 가 표시 이름으로 바뀐다
  for (const prop of types.MOTION_PROP_IDS) {
    const m = exporter.buildLiveActionReferenceManifest({ ...sampleClip, prop });
    assert.equal(m.prop, prop);
    assert.equal(m.propLabel, types.MOTION_PROP_LABELS[prop]);
  }

  // 메모는 공백 제거 · 빈 값 제외
  const withNotes = exporter.buildLiveActionReferenceManifest(sampleClip, { notes: ["  손목 각도 유지  ", "", "  "] });
  assert.deepEqual(withNotes.notes, ["손목 각도 유지"]);
});

test("manifest — 실사 재현 프롬프트 가이드(요약 · 프롬프트 · 체크리스트 · 루루 요청 문구)", () => {
  const m = exporter.buildLiveActionReferenceManifest(sampleClip, sampleMeta);
  const g = m.liveActionGuide;
  assert.match(g.summary, /한발 힙쓰러스트/);
  assert.match(g.summary, /single-leg-hip-thrust/);
  assert.match(g.summary, /시작 · 정점 · 마무리/);
  // 프롬프트 — 운동명 · 카메라 · 소품 · 길이 · 3컷 시각 · 참조 파일 이름
  assert.match(g.prompt, /한발 힙쓰러스트/);
  assert.match(g.prompt, /3\/4 사선/);
  assert.match(g.prompt, /매트/);
  assert.match(g.prompt, /4초/);
  assert.match(g.prompt, /0\.20초/);
  assert.match(g.prompt, /2\.40초/);
  assert.match(g.prompt, /3\.60초/);
  assert.match(g.prompt, /single-leg-hip-thrust-ref-sheet\.png/);
  assert.match(g.prompt, /3D 아바타 표시용/);
  assert.equal(g.checklist.length, 5);
  assert.ok(g.checklist.some((line) => line.includes("3/4 사선") && line.includes("매트")));
  assert.ok(g.checklist.some((line) => line.includes("4초") && line.includes("부드럽게")));
  assert.ok(g.checklist.some((line) => line.includes("cuts[].pose")));
  assert.equal(g.assistantRequest, "방금 수정한 한발 힙쓰러스트 실사로 바꿔줘");
});

test("manifest — linear 보간이면 체크리스트에 일정한 속도로 안내", () => {
  const m = exporter.buildLiveActionReferenceManifest({ ...sampleClip, interpolation: "linear" }, sampleMeta);
  assert.equal(m.interpolation, "linear");
  assert.ok(m.liveActionGuide.checklist.some((line) => line.includes("일정한 속도")));
});

test("직렬화 — 2칸 들여쓰기 JSON · 그대로 파싱하면 manifest 와 완전히 같다 (NaN/undefined 없음)", () => {
  const m = exporter.buildLiveActionReferenceManifest(sampleClip, sampleMeta);
  const text = exporter.serializeLiveActionReferenceManifest(m);
  assert.ok(text.includes("\n  \"version\": 1,"));
  const parsed = JSON.parse(text);
  assert.deepEqual(parsed, m);
  assert.ok(!text.includes("NaN"));
  assert.ok(!text.includes("undefined"));
  assert.equal(parsed.camera.label, "3/4 사선");
  assert.equal(parsed.cuts.length, 3);
  assert.equal(parsed.liveActionGuide.assistantRequest, "방금 수정한 한발 힙쓰러스트 실사로 바꿔줘");
});

// ── 완료 안내 문구 ─────────────────────────────────────────────────────
test("완료 안내 — 시트 포함/미포함 문구 · 루루에게 전달할 요청 문구 포함", () => {
  const m = exporter.buildLiveActionReferenceManifest(sampleClip, sampleMeta);
  const withSheet = exporter.buildReferenceExportStatusMessage(m);
  assert.match(withSheet, /실사 재현용 3컷 \+ 참조 시트 \+ manifest JSON 저장 완료/);
  assert.ok(withSheet.includes("방금 수정한 한발 힙쓰러스트 실사로 바꿔줘"));
  assert.match(withSheet, /루루에게/);

  const noSheet = exporter.buildReferenceExportStatusMessage(m, { sheetIncluded: false });
  assert.match(noSheet, /실사 재현용 3컷 \+ manifest JSON 저장 완료/);
  assert.ok(!noSheet.includes("참조 시트"));
  assert.ok(noSheet.includes("방금 수정한 한발 힙쓰러스트 실사로 바꿔줘"));
});

// ── 실제 프리셋으로도 동작 ──────────────────────────────────────────────
test("실제 프리셋 「버드독」 — 3컷 시점이 길이 안에 있고 manifest 가 정상 생성된다", async () => {
  const presets = await import("../lib/strength-motion-presets.ts");
  const preset = presets.getMotionPreset("bird-dog");
  assert.ok(preset, "버드독 프리셋 존재");
  const cuts = exporter.computeReferenceCutTimes(preset);
  assert.equal(cuts.length, 3);
  assert.ok(cuts[0].time < cuts[1].time && cuts[1].time < cuts[2].time, "시작 < 정점 < 마무리");
  for (const c of cuts) assert.ok(c.time >= 0 && c.time < preset.duration);
  const m = exporter.buildLiveActionReferenceManifest(preset, { exerciseName: "버드독", cameraPreset: "left" });
  assert.equal(m.exerciseId, "bird-dog");
  assert.equal(m.duration, preset.duration);
  assert.equal(m.camera.label, "좌측면");
  assert.equal(m.cuts.length, 3);
  assert.equal(m.keyframes.length, preset.keyframes.length);
  assert.ok(m.liveActionGuide.prompt.includes("버드독"));
  assert.ok(m.liveActionGuide.assistantRequest.includes("버드독"));
});

// ── UI 배선(소스) ──────────────────────────────────────────────────────
test("스튜디오 저장 영역 — 「실사 재현 3컷 저장」 버튼 · 진행/완료 안내 · 기존 1루프 영상·JSON 유지", () => {
  const studio = readFileSync(path.join(root, "components/strength-motion-studio.tsx"), "utf8");
  assert.match(studio, /data-testid="motion-export-ref-btn"/);
  assert.match(studio, /실사 재현 3컷 저장/);
  assert.match(studio, /handleExportReferenceCuts/);
  assert.match(studio, /data-testid="motion-ref-export-status"/);
  assert.match(studio, /data-testid="motion-ref-export-message"/);
  assert.match(studio, /data-testid="motion-ref-export-files"/);
  assert.match(studio, /computeReferenceCutTimes\(clip\)/);
  assert.match(studio, /buildLiveActionReferenceManifest\(clip/);
  assert.match(studio, /captureFrame\(cut\.time\)/);
  assert.match(studio, /composeReferenceSheetDataUrl\(/);
  assert.match(studio, /setPlaying\(prevPlaying\)/);
  // 기존 내보내기(1루프 영상 · JSON) 그대로 유지
  assert.match(studio, /data-testid="motion-record-btn"/);
  assert.match(studio, /data-testid="motion-export-json"/);
  assert.match(studio, /data-testid="motion-import-json"/);
  // manifest · 파일명 헬퍼를 실제로 불러 쓴다
  assert.match(studio, /from "@\/lib\/strength-motion-export"/);
});

test("뷰어 — captureFrame 이 지정 시각 자세를 동기 렌더 후 캔버스 PNG data URL 로 돌려준다", () => {
  const viewer = readFileSync(path.join(root, "components/strength-motion-viewer.tsx"), "utf8");
  assert.match(viewer, /captureFrame:\s*\(time:\s*number\)\s*=>\s*string\s*\|\s*null/);
  assert.match(viewer, /captureFrameRef/);
  assert.match(viewer, /toDataURL\("image\/png"\)/);
  assert.match(viewer, /renderer\.render\(scene, camera\);/);
});
