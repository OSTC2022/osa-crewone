/**
 * 크루원 「3D 모션 스튜디오」 — 실사 재현용 키프레임 3컷 + 모션 데이터 추출 (순수 모듈)
 *
 *  · 스튜디오에서 편집한 3D 모션을 실제 사람이 똑같이 재현할 수 있도록
 *    시작·정점·마무리 3개 시점과 그 시점의 관절 각도(모션 데이터) · 카메라 · 소품 · 루프 길이를 manifest JSON 으로 묶는다.
 *  · 3컷 시점: 키프레임이 3개 이상이면 첫/중간/마지막 키프레임의 시각, 아니면 정규화 진행률 0 / 0.5 / 0.99.
 *  · 파일 이름 · 3컷 시점 · manifest 구조는 부수효과 없는 순수 함수 — 단위 테스트(scripts/strength-motion-export.test.mjs) 공용.
 *  · 실제 캔버스 캡처(components/strength-motion-studio.tsx · strength-motion-viewer.tsx)는 이 모듈의 결과를 그대로 쓴다.
 */
import { clamp, roundTo, sampleMotionPoseEuler } from "@/lib/strength-motion-engine";
import { sanitizeMotionExerciseKey } from "@/lib/strength-motion-storage";
import {
  MOTION_CAMERA_PRESET_LABELS,
  MOTION_JOINT_IDS,
  MOTION_PROP_LABELS,
  type JointEuler,
  type JointId,
  type MotionCameraPresetId,
  type MotionClip,
  type MotionInterpolation,
  type MotionPropId,
} from "@/lib/strength-motion-types";

export const REFERENCE_CUT_IDS = ["start", "peak", "end"] as const;
export type ReferenceCutId = (typeof REFERENCE_CUT_IDS)[number];

/** 3컷 표시 이름 — 참조 시트 라벨 · manifest · 안내 문구 공용 */
export const REFERENCE_CUT_LABELS: Record<ReferenceCutId, string> = {
  start: "시작",
  peak: "정점",
  end: "마무리",
};

/** 키프레임이 3개 미만일 때 쓰는 정규화 진행률(0~1) — 시작 / 중간 / 루프 직전 */
export const DEFAULT_CUT_NORMS: Record<ReferenceCutId, number> = {
  start: 0,
  peak: 0.5,
  end: 0.99,
};

/** 실사 재현 참조 시트 가로 컷 수 */
export const REFERENCE_SHEET_COLUMNS = 3;

export const LIVE_ACTION_REFERENCE_KIND = "crewone-strength-live-action-reference";
export const LIVE_ACTION_REFERENCE_VERSION = 1;

/** 내보내기 파일 종류 — 개별 3컷 · 합성 시트 · manifest */
export type ExportFileKind = ReferenceCutId | "sheet" | "manifest";

const EXPORT_FILE_EXT: Record<ExportFileKind, "png" | "json"> = {
  start: "png",
  peak: "png",
  end: "png",
  sheet: "png",
  manifest: "json",
};

/**
 * 일관된 실사 재현 참조 파일명.
 *  · start → `{exerciseId}-ref-start.png` · peak → `-ref-peak.png` · end → `-ref-end.png`
 *  · sheet → `{exerciseId}-ref-sheet.png` · manifest → `{exerciseId}-ref-manifest.json`
 *  · exerciseId 는 영상 저장(`{exerciseId}-motion.webm`)과 같은 슬러그 규칙(sanitizeMotionExerciseKey)을 쓴다.
 */
export function buildExportFilename(exerciseId: string, kind: ExportFileKind): string {
  const slug = sanitizeMotionExerciseKey(exerciseId);
  return `${slug}-ref-${kind}.${EXPORT_FILE_EXT[kind] ?? "png"}`;
}

export type ReferenceCutTime = {
  id: ReferenceCutId;
  label: string;
  /** 클립 안 시각(초) — 0 이상 duration 미만 */
  time: number;
  /** 정규화 진행률(0~1) */
  timeNorm: number;
  /** 개별 PNG 파일명 */
  file: string;
};

/**
 * 3컷 추출 시점 계산.
 *  · 키프레임이 3개 이상이면 시간순 정렬 후 첫 · 중간(floor(n/2)) · 마지막 키프레임 시각
 *  · 2개 이하면 정규화 진행률 0 / 0.5 / 0.99 × duration
 *  · 시각은 항상 [0, duration − 0.01] 안으로 자른다(뷰어 seek 이 duration 에서 0 으로 wrap 되지 않도록).
 */
export function computeReferenceCutTimes(
  clip: Pick<MotionClip, "exerciseId" | "duration" | "keyframes">,
): ReferenceCutTime[] {
  const duration = Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : 0.01;
  const maxTime = Math.max(0, duration - 0.01);
  const kfs = (clip.keyframes ?? [])
    .filter((k) => k && Number.isFinite(k.time))
    .slice()
    .sort((a, b) => a.time - b.time);

  const rawTimes: Record<ReferenceCutId, number> = { start: 0, peak: 0, end: 0 };
  if (kfs.length >= 3) {
    rawTimes.start = kfs[0].time;
    rawTimes.peak = kfs[Math.floor(kfs.length / 2)].time;
    rawTimes.end = kfs[kfs.length - 1].time;
  } else {
    for (const id of REFERENCE_CUT_IDS) rawTimes[id] = duration * DEFAULT_CUT_NORMS[id];
  }

  const cuts: ReferenceCutTime[] = [];
  for (const id of REFERENCE_CUT_IDS) {
    let time = roundTo(clamp(rawTimes[id], 0, maxTime), 2);
    // 반올림으로 duration 에 닿으면 한 칸 안쪽으로 당긴다
    if (time >= duration) time = roundTo(maxTime, 2);
    cuts.push({
      id,
      label: REFERENCE_CUT_LABELS[id],
      time,
      timeNorm: roundTo(clamp(time / duration, 0, 1), 3),
      file: buildExportFilename(clip.exerciseId, id),
    });
  }
  return cuts;
}

/* ------------------------------------------------------------------ */
/*  manifest                                                           */
/* ------------------------------------------------------------------ */

export type ReferenceCutPose = {
  /** 관절별 오일러 회전각(도, XYZ) — 17개 관절 */
  joints: Record<JointId, JointEuler>;
  /** 골반 오프셋(미터) — height: + 위 / foreAft: + 앞 */
  pelvisOffset: { height: number; foreAft: number };
};

export type LiveActionReferenceMeta = {
  /** 운동 표시 이름(짧은 이름) — 없으면 clip.name → exerciseId 순 */
  exerciseName?: string;
  /** 스튜디오에서 고른 카메라 구도 — 없으면 "three-quarter" */
  cameraPreset?: MotionCameraPresetId;
  /** 카메라 구도 라벨 직접 지정(선택) */
  cameraLabel?: string;
  /** ISO 시각 — 없으면 현재 시각 */
  generatedAt?: string;
  /** 추가 메모(선택) */
  notes?: string[];
};

export type LiveActionReferenceCut = ReferenceCutTime & {
  /** 이 시점의 모션 데이터(관절 각도 · 골반 오프셋) */
  pose: ReferenceCutPose;
};

export type LiveActionReferenceManifest = {
  version: typeof LIVE_ACTION_REFERENCE_VERSION;
  kind: typeof LIVE_ACTION_REFERENCE_KIND;
  exerciseId: string;
  exerciseName: string;
  generatedAt: string;
  duration: number;
  interpolation: MotionInterpolation;
  prop: MotionPropId;
  propLabel: string;
  camera: { preset: MotionCameraPresetId; label: string };
  keyframes: Array<{ index: number; time: number; timeNorm: number; label: string }>;
  cuts: LiveActionReferenceCut[];
  sheet: { file: string; columns: number; order: ReferenceCutId[]; labels: string[] };
  files: { start: string; peak: string; end: string; sheet: string; manifest: string };
  liveActionGuide: {
    summary: string;
    prompt: string;
    checklist: string[];
    /** 루루에게 전달하면 되는 요청 문구 */
    assistantRequest: string;
  };
  notes: string[];
};

function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** 시점 t 의 자세를 오일러(도)로 샘플링해 manifest 용으로 반올림한다 */
function sampleCutPose(clip: MotionClip, time: number): ReferenceCutPose {
  const sampled = sampleMotionPoseEuler(clip, time);
  const joints = {} as Record<JointId, JointEuler>;
  for (const id of MOTION_JOINT_IDS) {
    const e = sampled.joints[id] ?? [0, 0, 0];
    joints[id] = [cleanZero(roundTo(e[0], 1)), cleanZero(roundTo(e[1], 1)), cleanZero(roundTo(e[2], 1))];
  }
  return {
    joints,
    pelvisOffset: {
      height: cleanZero(roundTo(sampled.pelvisOffset?.height ?? 0, 3)),
      foreAft: cleanZero(roundTo(sampled.pelvisOffset?.foreAft ?? 0, 3)),
    },
  };
}

/**
 * 실사 재현용 manifest 생성 — 운동 ID · 이름 · 총 길이(초) · 키프레임 시점 ·
 * 3컷 정규화 시점(start/peak/end) · 카메라 정보 · 실사 재현 프롬프트 메모/가이드.
 */
export function buildLiveActionReferenceManifest(
  clip: MotionClip,
  meta: LiveActionReferenceMeta = {},
): LiveActionReferenceManifest {
  const exerciseId = clip.exerciseId || "custom";
  const exerciseName = (meta.exerciseName || clip.name || exerciseId).trim() || exerciseId;
  const duration = Number.isFinite(clip.duration) && clip.duration > 0 ? roundTo(clip.duration, 2) : 0.01;
  const maxTime = Math.max(0, duration - 0.01);
  const cameraPreset: MotionCameraPresetId = meta.cameraPreset ?? "three-quarter";
  const cameraLabel = meta.cameraLabel || MOTION_CAMERA_PRESET_LABELS[cameraPreset] || cameraPreset;
  const propLabel = MOTION_PROP_LABELS[clip.prop] ?? clip.prop ?? "없음";

  const cuts: LiveActionReferenceCut[] = computeReferenceCutTimes(clip).map((cut) => ({
    ...cut,
    pose: sampleCutPose(clip, cut.time),
  }));
  const [startCut, peakCut, endCut] = cuts;

  const keyframes = (clip.keyframes ?? [])
    .filter((k) => k && Number.isFinite(k.time))
    .slice()
    .sort((a, b) => a.time - b.time)
    .map((k, i) => ({
      index: i + 1,
      time: roundTo(clamp(k.time, 0, maxTime), 2),
      timeNorm: roundTo(clamp(k.time / duration, 0, 1), 3),
      label: (k.label ?? "").trim(),
    }));

  const files = {
    start: buildExportFilename(exerciseId, "start"),
    peak: buildExportFilename(exerciseId, "peak"),
    end: buildExportFilename(exerciseId, "end"),
    sheet: buildExportFilename(exerciseId, "sheet"),
    manifest: buildExportFilename(exerciseId, "manifest"),
  };

  const summary = `${exerciseName}(${exerciseId}) 3D 모션을 실사 영상으로 재현하기 위한 참조 3컷(${startCut.label} · ${peakCut.label} · ${endCut.label}) + 모션 데이터`;
  const prompt = [
    `첨부한 참조 시트(${files.sheet})와 개별 3컷(${files.start} · ${files.peak} · ${files.end})은 「${exerciseName}」 3D 모션의 ${startCut.label}(${startCut.time.toFixed(2)}초) · ${peakCut.label}(${peakCut.time.toFixed(2)}초) · ${endCut.label}(${endCut.time.toFixed(2)}초) 자세다.`,
    `실제 사람이 하는 실사 영상으로 재현할 때는 ① 카메라 구도(${cameraLabel})와 소품(${propLabel})을 참조 컷과 똑같이 유지하고, ② 세 컷의 관절 각도 · 골반 높이 · 몸통 기울기를 그대로 맞추며, ③ ${duration}초 한 루프가 자연스럽게 이어지도록 ${startCut.label} → ${peakCut.label} → ${endCut.label} 순서로 움직인다.`,
    `참조 시트의 밝은 배경 · 블루 관절 마커 · 그리드 매트는 3D 아바타 표시용이므로 실사 영상에는 등장하지 않는다.`,
  ].join(" ");
  const checklist = [
    `${startCut.label}(${startCut.time.toFixed(2)}초) · ${peakCut.label}(${peakCut.time.toFixed(2)}초) · ${endCut.label}(${endCut.time.toFixed(2)}초) 3컷의 자세를 그대로 맞춘다.`,
    `카메라 구도: ${cameraLabel} · 소품: ${propLabel}`,
    `루프 길이: ${duration}초 (${clip.interpolation === "smooth" ? "부드럽게 가속·감속" : "일정한 속도"})`,
    `${startCut.label} 자세와 ${endCut.label} 자세가 자연스럽게 이어져 한 바퀴 루프가 끊기지 않게 한다.`,
    `manifest 의 cuts[].pose 관절 각도(도)로 세부 자세를 검수한다.`,
  ];
  const assistantRequest = `방금 수정한 ${exerciseName} 실사로 바꿔줘`;

  return {
    version: LIVE_ACTION_REFERENCE_VERSION,
    kind: LIVE_ACTION_REFERENCE_KIND,
    exerciseId,
    exerciseName,
    generatedAt: meta.generatedAt || new Date().toISOString(),
    duration,
    interpolation: clip.interpolation,
    prop: clip.prop,
    propLabel,
    camera: { preset: cameraPreset, label: cameraLabel },
    keyframes,
    cuts,
    sheet: {
      file: files.sheet,
      columns: REFERENCE_SHEET_COLUMNS,
      order: [...REFERENCE_CUT_IDS],
      labels: REFERENCE_CUT_IDS.map((id) => REFERENCE_CUT_LABELS[id]),
    },
    files,
    liveActionGuide: { summary, prompt, checklist, assistantRequest },
    notes: (meta.notes ?? []).map((n) => String(n).trim()).filter(Boolean),
  };
}

/** manifest JSON 문자열(2칸 들여쓰기) */
export function serializeLiveActionReferenceManifest(manifest: LiveActionReferenceManifest): string {
  return JSON.stringify(manifest, null, 2);
}

/** 3컷 저장 완료 안내 문구 — 참조 시트 합성에 실패하면 개별 3컷 + manifest 만 저장됐다고 안내한다 */
export function buildReferenceExportStatusMessage(
  manifest: LiveActionReferenceManifest,
  options: { sheetIncluded?: boolean } = {},
): string {
  const sheetIncluded = options.sheetIncluded !== false;
  const filesText = sheetIncluded ? "3컷 + 참조 시트 + manifest JSON" : "3컷 + manifest JSON";
  return `실사 재현용 ${filesText} 저장 완료 — 루루에게 '${manifest.liveActionGuide.assistantRequest}'라고 전달하면 바로 맞춰서 교체할 수 있어요.`;
}
