"use client";

/**
 * 크루원 「3D 모션 스튜디오」 — 관리자 전용 모션 에디터 (next/dynamic ssr:false 로만 로드)
 *
 *  · 왼쪽(데스크톱)/위(모바일 sticky): three.js 절차적 아바타 3D 뷰어 + 재생·스크러버.
 *  · 오른쪽(데스크톱 2단)/아래(모바일 탭형): 관절 · 키프레임 · 소품/카메라 · 저장/내보내기.
 *  · 모션 컨트롤러처럼 관절 각도를 잡아 키프레임으로 저장 → 60fps Quaternion Slerp 루프 재생
 *    → 1루프 WebM/MP4 영상 저장(canvas.captureStream + MediaRecorder) / JSON 백업.
 *  · 저장: 서버(crew_site_settings key=strength_motion_overrides · PATCH/DELETE /api/strength/motions) —
 *    관리자가 저장하면 모든 회원의 자세 가이드 모달이 그 운동의 실사 영상 대신 저장된 3D 모션을 먼저 재생한다.
 *  · AI 이미지·영상 생성 호출 0회.
 */

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { StrengthMotionViewer, type StrengthMotionViewerHandle } from "@/components/strength-motion-viewer";
import { buildStrengthLibraryEntries } from "@/lib/strength-video-library";
import {
  addKeyframe,
  alignLinkedLimbsOnEnable,
  clamp,
  createDefaultMotionClip,
  duplicateKeyframe,
  EMPTY_JOINT_LINK_STATE,
  findNearestKeyframeIndex,
  isJointLinked,
  linkGroupForJoint,
  linkReferenceSide,
  mirrorJointPartner,
  mirrorPoseSide,
  motionExportFileName,
  moveKeyframeTime,
  parseMotionClipJSON,
  removeKeyframe,
  resetJointWithLink,
  roundTo,
  sampleMotionPoseEuler,
  serializeMotionClip,
  setClipDuration,
  setClipInterpolation,
  setClipProp,
  setJointAxisWithLink,
  setKeyframeLabel,
  toggleAllJointLinks,
  toggleJointLink,
  updateKeyframePose,
  type JointLinkGroup,
  type JointLinkState,
  type MirrorDirection,
} from "@/lib/strength-motion-engine";
import { getMotionPreset, hasMotionPreset } from "@/lib/strength-motion-presets";
import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";
import { sanitizeMotionExerciseKey } from "@/lib/strength-motion-storage";
import {
  buildLiveActionReferenceManifest,
  buildReferenceExportStatusMessage,
  computeReferenceCutTimes,
  serializeLiveActionReferenceManifest,
  type ReferenceCutTime,
} from "@/lib/strength-motion-export";
import {
  MOTION_CAMERA_PRESET_IDS,
  MOTION_CAMERA_PRESET_LABELS,
  MOTION_JOINTS,
  MOTION_JOINT_IDS,
  MOTION_LIMITS,
  MOTION_PROP_IDS,
  MOTION_PROP_LABELS,
  cloneMotionPose,
  createDefaultMotionPose,
  type JointEuler,
  type JointId,
  type MotionCameraPresetId,
  type MotionClip,
  type MotionInterpolation,
  type MotionPose,
  type MotionPropId,
} from "@/lib/strength-motion-types";

type ClipSource = "saved" | "preset" | "default";
type MobileTab = "joint" | "keyframe" | "prop" | "save";

const AXIS_LABELS: Array<{ axis: 0 | 1 | 2; key: "x" | "y" | "z"; label: string; hint: string }> = [
  { axis: 0, key: "x", label: "X · 앞뒤로 굽히기 / 펴기", hint: "＋ 뒤로 젖힘 · − 앞으로 굽힘" },
  { axis: 1, key: "y", label: "Y · 좌우로 비틀기", hint: "안쪽 · 바깥쪽 회전" },
  { axis: 2, key: "z", label: "Z · 옆으로 벌리기 / 모으기", hint: "몸통 기준 좌우 기울기" },
];

const JOINT_GROUPS: Array<{ key: string; label: string; ids: JointId[] }> = [
  { key: "core", label: "몸통", ids: ["pelvis", "spine", "chest", "neck", "head"] },
  { key: "leftArm", label: "왼팔", ids: ["leftShoulder", "leftElbow", "leftWrist"] },
  { key: "rightArm", label: "오른팔", ids: ["rightShoulder", "rightElbow", "rightWrist"] },
  { key: "leftLeg", label: "왼다리", ids: ["leftHip", "leftKnee", "leftAnkle"] },
  { key: "rightLeg", label: "오른다리", ids: ["rightHip", "rightKnee", "rightAnkle"] },
];

const MIME_CANDIDATES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];

function resolveClipForExercise(
  exerciseId: string,
  savedMotions: StrengthMotionOverrides,
  fallbackName?: string,
): { clip: MotionClip; source: ClipSource; updatedAt: string | null } {
  const saved = savedMotions[exerciseId] ?? null;
  if (saved) return { clip: { ...saved, exerciseId }, source: "saved", updatedAt: saved.updatedAt };
  const preset = getMotionPreset(exerciseId);
  if (preset) return { clip: preset, source: "preset", updatedAt: null };
  return {
    clip: createDefaultMotionClip(exerciseId, fallbackName || "커스텀 모션"),
    source: "default",
    updatedAt: null,
  };
}

/** PATCH/DELETE /api/strength/motions 응답 — 성공이면 돌려받은 clip(또는 null) */
async function requestMotionApi(
  method: "PATCH" | "DELETE",
  body: Record<string, unknown>,
): Promise<{ ok: true; clip: MotionClip | null } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/strength/motions", {
      method,
      headers: method === "PATCH" ? { "Content-Type": "application/json" } : undefined,
      body: method === "PATCH" ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; error?: string; clip?: MotionClip }
      | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || "3D 모션 저장에 실패했어요 — 잠시 뒤 다시 시도해 주세요." };
    }
    return { ok: true, clip: data.clip ?? null };
  } catch {
    return { ok: false, error: "3D 모션 저장에 실패했어요 — 네트워크 연결을 확인해 주세요." };
  }
}

/** 한국어 목적격 조사 — 받침 유무에 따라 을/를 ("목을" · "머리를") */
function withObjectParticle(label: string): string {
  const code = label.charCodeAt(label.length - 1);
  const hasFinalConsonant = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
  return label + (hasFinalConsonant ? "을" : "를");
}

/** 두 자세(관절 각도 + 골반 위치)가 완전히 같은지 — 묶기 ON 정렬로 실제로 바뀐 경우에만 dirty 표시하려고 */
function isSameMotionPose(a: MotionPose, b: MotionPose): boolean {
  if ((a.pelvisOffset?.height ?? 0) !== (b.pelvisOffset?.height ?? 0)) return false;
  if ((a.pelvisOffset?.foreAft ?? 0) !== (b.pelvisOffset?.foreAft ?? 0)) return false;
  for (const id of MOTION_JOINT_IDS) {
    const ja = a.joints[id] ?? [0, 0, 0];
    const jb = b.joints[id] ?? [0, 0, 0];
    if (ja[0] !== jb[0] || ja[1] !== jb[1] || ja[2] !== jb[2]) return false;
  }
  return true;
}

/** 묶기 ON 직후 알림 — 어느 쪽 사지를 기준으로 반대쪽 사지를 맞췄는지 */
function describeLinkOnStatus(links: JointLinkState, selectedJoint: JointId): string {
  const armText = linkReferenceSide("arms", selectedJoint) === "right" ? "오른팔 기준으로 왼팔" : "왼팔 기준으로 오른팔";
  const legText = linkReferenceSide("legs", selectedJoint) === "right" ? "오른다리 기준으로 왼다리" : "왼다리 기준으로 오른다리";
  if (links.arms && links.legs) {
    return `양팔·양다리 묶기 ON — ${armText}, ${legText}를 같은 대칭 위치로 맞췄어요.`;
  }
  if (links.arms) return `양팔 묶기 ON — ${armText} 전체(어깨·팔꿈치·손목)를 같은 대칭 위치로 맞췄어요.`;
  return `양다리 묶기 ON — ${legText} 전체(고관절·무릎·발목)를 같은 대칭 위치로 맞췄어요.`;
}

function formatClock(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
}

/* ------------------------------------------------------------------ */
/*  실사 재현 3컷 저장 도우미 (캔버스 캡처 → PNG · 합성 참조 시트)          */
/* ------------------------------------------------------------------ */

type CapturedReferenceCut = { cut: ReferenceCutTime; dataUrl: string };

const REF_SHEET_MAX_CELL_HEIGHT = 520;
const REF_SHEET_GAP = 8;
const REF_SHEET_PAD = 14;
const REF_SHEET_HEADER = 46;
const REF_SHEET_LABEL = 38;
const REF_SHEET_FONT = '"Apple SD Gothic Neo", "Noto Sans KR", system-ui, -apple-system, sans-serif';

/** 두 번의 프레임을 기다려 일시정지·진행 문구가 화면에 반영된 뒤 캡처하도록 양보한다 */
function yieldToNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      window.setTimeout(resolve, 16);
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

/** PNG data URL → Blob (캔버스가 아니라 이미 캡처된 문자열이라 재생 루프와 경합하지 않는다) */
function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  const header = comma >= 0 ? dataUrl.slice(0, comma) : "";
  const body = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? "image/png";
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image-load-failed"));
    img.src = src;
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * 3컷을 가로로 합친 「실사 재현 참조 시트」 PNG(data URL)를 오프스크린 캔버스로 만든다.
 *  · 시작 | 정점 | 마무리 순서 · 각 칸 아래 라벨 바(자세 이름 · 시각) · 위쪽에 운동명 헤더.
 *  · 실패하면 null 을 돌려주고 개별 3컷 + manifest 저장만으로 안전하게 폴백한다.
 */
async function composeReferenceSheetDataUrl(captured: CapturedReferenceCut[], exerciseName: string): Promise<string | null> {
  try {
    if (captured.length === 0) return null;
    const images = await Promise.all(captured.map((item) => loadImageElement(item.dataUrl)));
    const srcW = images[0].naturalWidth || images[0].width;
    const srcH = images[0].naturalHeight || images[0].height;
    if (!srcW || !srcH) return null;
    const scale = Math.min(1, REF_SHEET_MAX_CELL_HEIGHT / srcH);
    const cellW = Math.max(1, Math.round(srcW * scale));
    const cellH = Math.max(1, Math.round(srcH * scale));
    const width = REF_SHEET_PAD * 2 + cellW * captured.length + REF_SHEET_GAP * (captured.length - 1);
    const height = REF_SHEET_PAD * 2 + REF_SHEET_HEADER + cellH + REF_SHEET_LABEL;
    const sheet = document.createElement("canvas");
    sheet.width = width;
    sheet.height = height;
    const ctx = sheet.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, width, height);
    // 헤더 — 운동명
    ctx.fillStyle = "#0f172a";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `800 ${Math.round(REF_SHEET_HEADER * 0.46)}px ${REF_SHEET_FONT}`;
    ctx.fillText(`${exerciseName} · 실사 재현 참조 3컷`, REF_SHEET_PAD, REF_SHEET_PAD + REF_SHEET_HEADER / 2);
    // 컷 3장 + 라벨 바(시작 | 정점 | 마무리)
    captured.forEach((item, i) => {
      const x = REF_SHEET_PAD + i * (cellW + REF_SHEET_GAP);
      const y = REF_SHEET_PAD + REF_SHEET_HEADER;
      ctx.drawImage(images[i], x, y, cellW, cellH);
      ctx.strokeStyle = "#93c5fd";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);
      ctx.fillStyle = i === 1 ? "#2563eb" : "#0f172a";
      ctx.fillRect(x, y + cellH, cellW, REF_SHEET_LABEL);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 ${Math.round(REF_SHEET_LABEL * 0.5)}px ${REF_SHEET_FONT}`;
      ctx.fillText(`${item.cut.label} · ${item.cut.time.toFixed(2)}초`, x + cellW / 2, y + cellH + REF_SHEET_LABEL / 2);
    });
    return sheet.toDataURL("image/png");
  } catch {
    return null;
  }
}

export function StrengthMotionStudio({
  initialExerciseId,
  initialMotionOverrides,
}: {
  initialExerciseId: string;
  /** 서버(crew_site_settings)에서 미리 읽어 온 운동별 저장된 3D 모션 — 없으면 빈 맵 */
  initialMotionOverrides?: StrengthMotionOverrides;
}) {
  const exercises = useMemo(() => buildStrengthLibraryEntries(), []);
  const exerciseIds = useMemo(() => new Set(exercises.map((e) => e.id)), [exercises]);
  const safeInitialId = useMemo(() => {
    if (exerciseIds.has(initialExerciseId)) return initialExerciseId;
    return exerciseIds.has("bird-dog") ? "bird-dog" : (exercises[0]?.id ?? "bird-dog");
  }, [exerciseIds, exercises, initialExerciseId]);
  const exerciseLabel = (id: string) => exercises.find((e) => e.id === id)?.shortName ?? id;

  // 운동 id 별 저장된 3D 모션(서버) — 저장·삭제 직후 이 상태로 즉시 갱신한다
  const [savedMotions, setSavedMotions] = useState<StrengthMotionOverrides>(() => ({ ...(initialMotionOverrides ?? {}) }));
  const [exerciseId, setExerciseId] = useState(safeInitialId);
  const [init] = useState(() =>
    resolveClipForExercise(safeInitialId, { ...(initialMotionOverrides ?? {}) }, exercises.find((e) => e.id === safeInitialId)?.shortName),
  );
  const [clip, setClip] = useState<MotionClip>(init.clip);
  const [clipSource, setClipSource] = useState<ClipSource>(init.source);
  const [savedAt, setSavedAt] = useState<string | null>(init.updatedAt);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [selectedJoint, setSelectedJoint] = useState<JointId>("pelvis");
  // 좌우 묶기 — 편집기 UI 상태로만 유지한다(저장 클립·DB 스키마 무관)
  const [linkState, setLinkState] = useState<JointLinkState>(EMPTY_JOINT_LINK_STATE);
  const [selectedKfIndex, setSelectedKfIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekTime, setSeekTime] = useState(0);
  const [seekToken, setSeekToken] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<MotionCameraPresetId>("three-quarter");
  const [tab, setTab] = useState<MobileTab>("joint");
  const [status, setStatus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [recordState, setRecordState] = useState<{ progress: number } | null>(null);
  // 실사 재현 3컷 저장 진행/완료 상태 — 완료 문구는 그때 캡처한 clip 객체를 기억해 두고, 모션이 편집돼 새 clip 이 되면 숨긴다
  const [exportState, setExportState] = useState<{
    phase: "working" | "done";
    step: number;
    total: number;
    label: string;
    message?: string;
    files?: string[];
    clip?: MotionClip;
  } | null>(null);

  const viewerRef = useRef<StrengthMotionViewerHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportBusyRef = useRef(false);
  const recordRef = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    raf: number;
    prevT: number;
    startedAt: number;
    duration: number;
    lastProgress: number;
  } | null>(null);
  const recordCleanupRef = useRef<(() => void) | null>(null);

  const activeKfIndex = Math.min(Math.max(selectedKfIndex, 0), Math.max(0, clip.keyframes.length - 1));
  const activeKf = clip.keyframes[activeKfIndex] ?? null;
  const activeJointMeta = MOTION_JOINTS.find((j) => j.id === selectedJoint) ?? MOTION_JOINTS[0];
  const jointEuler: JointEuler = activeKf?.pose.joints[selectedJoint] ?? [0, 0, 0];
  const pelvisOffset = activeKf?.pose.pelvisOffset ?? { height: 0, foreAft: 0 };
  const selectedPartner = mirrorJointPartner(selectedJoint);
  const selectedLinked = isJointLinked(selectedJoint, linkState);
  const bothLinked = linkState.arms && linkState.legs;

  // 상태 메시지 자동 사라짐
  useEffect(() => {
    if (!status) return;
    const t = window.setTimeout(() => setStatus(null), 3800);
    return () => window.clearTimeout(t);
  }, [status]);

  // 삭제 2단계 확인 자동 해제
  useEffect(() => {
    if (!confirmDelete) return;
    const t = window.setTimeout(() => setConfirmDelete(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmDelete]);

  // 언마운트 시 녹화 정리
  useEffect(() => {
    return () => {
      recordCleanupRef.current?.();
      const rec = recordRef.current;
      if (rec) {
        cancelAnimationFrame(rec.raf);
        try {
          if (rec.recorder.state !== "inactive") rec.recorder.stop();
        } catch {
          // ignore
        }
        rec.stream.getTracks().forEach((tr) => tr.stop());
        recordRef.current = null;
      }
    };
  }, []);

  function seekTo(time: number, keepPlaying = false) {
    const dur = Math.max(clip.duration, 0.01);
    const wrapped = clamp(time, 0, Math.max(0, dur - 0.001));
    if (!keepPlaying) setPlaying(false);
    setCurrentTime(wrapped);
    setSeekTime(wrapped);
    setSeekToken((v) => v + 1);
  }

  function handleScrub(value: number) {
    setPlaying(false);
    setCurrentTime(value);
    setSeekTime(value);
    setSeekToken((v) => v + 1);
    const nearest = findNearestKeyframeIndex(clip, value);
    if (nearest >= 0) setSelectedKfIndex(nearest);
  }

  function mutateSelectedPose(mutator: (pose: ReturnType<typeof cloneMotionPose>) => ReturnType<typeof cloneMotionPose>) {
    if (!activeKf) return;
    const nextPose = mutator(cloneMotionPose(activeKf.pose));
    setClip(updateKeyframePose(clip, activeKfIndex, nextPose));
    setDirty(true);
    setPlaying(false);
    if (Math.abs(currentTime - activeKf.time) > 0.015) {
      setCurrentTime(activeKf.time);
      setSeekTime(activeKf.time);
      setSeekToken((v) => v + 1);
    }
  }

  function updateJointAxis(axis: 0 | 1 | 2, value: number) {
    if (!Number.isFinite(value)) return;
    const v = roundTo(clamp(value, MOTION_LIMITS.rotationMin, MOTION_LIMITS.rotationMax), 1);
    // 묶기 ON 이면 반대쪽 짝꿍도 mirrorJointEuler(X 유지 · Y·Z 반전) 규칙으로 즉시 같이 바뀐다
    mutateSelectedPose((p) => setJointAxisWithLink(p, selectedJoint, axis, v, linkState));
  }

  /**
   * 좌우 묶기 토글 — 켜는 순간 선택한 관절 쪽 사지(팔=어깨+팔꿈치+손목, 다리=고관절+무릎+발목)를 기준으로
   * 반대쪽 사지 전체를 즉시 대칭 정렬한다. 끌 때는 자세를 건드리지 않는다.
   */
  function applyLinkToggle(next: JointLinkState) {
    const turnedOn = (next.arms && !linkState.arms) || (next.legs && !linkState.legs);
    setLinkState(next);
    if (!turnedOn) return;
    if (activeKf) {
      const aligned = alignLinkedLimbsOnEnable(activeKf.pose, next, selectedJoint);
      // 켜기 전에 이미 대칭이었으면 자세·dirty 상태를 건드리지 않는다
      if (!isSameMotionPose(aligned, activeKf.pose)) mutateSelectedPose(() => aligned);
    }
    setStatus(describeLinkOnStatus(next, selectedJoint));
  }

  function handleToggleLinkGroup(group: JointLinkGroup) {
    applyLinkToggle(toggleJointLink(linkState, group));
  }

  function handleToggleAllLinks() {
    applyLinkToggle(toggleAllJointLinks(linkState));
  }

  function updatePelvisOffset(key: "height" | "foreAft", value: number) {
    if (!Number.isFinite(value)) return;
    const min = key === "height" ? MOTION_LIMITS.pelvisHeightMin : MOTION_LIMITS.pelvisForeAftMin;
    const max = key === "height" ? MOTION_LIMITS.pelvisHeightMax : MOTION_LIMITS.pelvisForeAftMax;
    const v = roundTo(clamp(value, min, max), 3);
    mutateSelectedPose((p) => {
      p.pelvisOffset[key] = v;
      return p;
    });
  }

  function handleMirror(direction: MirrorDirection) {
    mutateSelectedPose((p) => mirrorPoseSide(p, direction));
    setStatus(direction === "left-to-right" ? "왼쪽 팔·다리를 오른쪽에 대칭 복사했어요." : "오른쪽 팔·다리를 왼쪽에 대칭 복사했어요.");
  }

  function handleResetJoint() {
    mutateSelectedPose((p) => resetJointWithLink(p, selectedJoint, linkState));
    const partnerLabel = selectedPartner
      ? (MOTION_JOINTS.find((j) => j.id === selectedPartner)?.label ?? selectedPartner)
      : null;
    setStatus(
      selectedLinked && partnerLabel
        ? `${activeJointMeta.label} + ${partnerLabel} 함께 0°로 되돌렸어요.`
        : `${withObjectParticle(activeJointMeta.label)} 0°로 되돌렸어요.`,
    );
  }

  function handleResetAll() {
    mutateSelectedPose(() => createDefaultMotionPose());
    setStatus("이 키프레임의 자세를 모두 0°로 되돌렸어요.");
  }

  function handleSelectKeyframe(index: number) {
    const kf = clip.keyframes[index];
    if (!kf) return;
    setSelectedKfIndex(index);
    seekTo(kf.time, false);
  }

  function handleAddKeyframe() {
    const t = roundTo(clamp(currentTime, 0, Math.max(0, clip.duration - 0.01)), 2);
    const pose = sampleMotionPoseEuler(clip, t);
    const next = addKeyframe(clip, t, pose, `자세 ${clip.keyframes.length + 1}`);
    if (next === clip) {
      setStatus("키프레임을 더 넣을 빈 자리가 없어요 — 루프 길이를 늘려 보세요.");
      return;
    }
    const oldIds = new Set(clip.keyframes.map((k) => k.id));
    const added = next.keyframes.find((k) => !oldIds.has(k.id));
    const idx = added ? next.keyframes.findIndex((k) => k.id === added.id) : 0;
    setClip(next);
    setDirty(true);
    setSelectedKfIndex(idx);
    if (added) seekTo(added.time, false);
    setStatus(`${added?.time.toFixed(2) ?? t.toFixed(2)}초 자리에 키프레임을 추가했어요.`);
  }

  function handleDuplicateKeyframe() {
    const src = clip.keyframes[activeKfIndex];
    if (!src) return;
    const next = duplicateKeyframe(clip, activeKfIndex);
    if (next === clip) {
      setStatus("복제할 빈 자리가 없어요 — 루프 길이를 늘려 보세요.");
      return;
    }
    const oldIds = new Set(clip.keyframes.map((k) => k.id));
    const added = next.keyframes.find((k) => !oldIds.has(k.id));
    const idx = added ? next.keyframes.findIndex((k) => k.id === added.id) : 0;
    setClip(next);
    setDirty(true);
    setSelectedKfIndex(idx);
    if (added) seekTo(added.time, false);
    setStatus("키프레임을 복제했어요.");
  }

  function handleDeleteKeyframe() {
    const next = removeKeyframe(clip, activeKfIndex);
    if (next === clip) {
      setStatus("키프레임은 최소 1개는 있어야 해요.");
      return;
    }
    const idx = Math.min(activeKfIndex, next.keyframes.length - 1);
    setClip(next);
    setDirty(true);
    setSelectedKfIndex(idx);
    const kf = next.keyframes[idx];
    if (kf) seekTo(kf.time, false);
    setStatus("키프레임을 삭제했어요.");
  }

  function handleKeyframeTime(value: number) {
    if (!activeKf || !Number.isFinite(value)) return;
    const kfId = activeKf.id;
    const next = moveKeyframeTime(clip, activeKfIndex, value);
    const moved = next.keyframes.find((k) => k.id === kfId);
    const idx = moved ? next.keyframes.findIndex((k) => k.id === kfId) : 0;
    setClip(next);
    setDirty(true);
    setSelectedKfIndex(idx);
    if (moved) seekTo(moved.time, false);
  }

  function handleKeyframeLabel(value: string) {
    setClip(setKeyframeLabel(clip, activeKfIndex, value));
    setDirty(true);
  }

  function handleDuration(value: number) {
    if (!Number.isFinite(value)) return;
    const kfId = activeKf?.id;
    const next = setClipDuration(clip, value);
    setClip(next);
    setDirty(true);
    if (kfId) {
      const idx = next.keyframes.findIndex((k) => k.id === kfId);
      if (idx >= 0) setSelectedKfIndex(idx);
    }
    if (currentTime > next.duration - 0.01 || seekTime > next.duration - 0.01) {
      const t = Math.max(0, next.duration - 0.01);
      setCurrentTime(t);
      setSeekTime(t);
      setSeekToken((v) => v + 1);
    }
  }

  function handleInterpolation(value: MotionInterpolation) {
    setClip(setClipInterpolation(clip, value));
    setDirty(true);
  }

  function handleProp(value: MotionPropId) {
    setClip(setClipProp(clip, value));
    setDirty(true);
  }

  function handleSelectExercise(id: string) {
    if (!id || id === exerciseId) return;
    // 3컷 캡처 중에는 운동을 바꾸지 않는다 — 캡처가 끝나면 다시 고를 수 있어요
    if (exportBusyRef.current) {
      setStatus("실사 재현 3컷을 저장하는 중이에요 — 끝나면 운동을 바꿀 수 있어요.");
      return;
    }
    // 묶기 상태는 편집기 도구 설정이라 운동을 바꿔도 그대로 둔다
    const res = resolveClipForExercise(id, savedMotions, exercises.find((e) => e.id === id)?.shortName);
    setExerciseId(id);
    setClip(res.clip);
    setClipSource(res.source);
    setSavedAt(res.updatedAt);
    setSelectedKfIndex(0);
    setSelectedJoint("pelvis");
    setDirty(false);
    setConfirmDelete(false);
    setPlaying(true);
    setCurrentTime(0);
    setSeekTime(0);
    setSeekToken((v) => v + 1);
    try {
      window.history.replaceState(null, "", `/strength/studio?exercise=${encodeURIComponent(id)}`);
    } catch {
      // ignore
    }
    setStatus(`${exercises.find((e) => e.id === id)?.shortName ?? id} 모션을 열었어요.`);
  }

  async function handleSave() {
    if (saving) return;
    const stamped: MotionClip = { ...clip, exerciseId, updatedAt: new Date().toISOString() };
    setSaving(true);
    const result = await requestMotionApi("PATCH", { exerciseId, clip: stamped });
    setSaving(false);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    const savedClip: MotionClip = result.clip ? { ...result.clip, exerciseId } : stamped;
    setClip(savedClip);
    setSavedMotions((prev) => ({ ...prev, [exerciseId]: savedClip }));
    setClipSource("saved");
    setSavedAt(savedClip.updatedAt);
    setDirty(false);
    setStatus(`저장됨 · ${formatClock(savedClip.updatedAt)} — 모든 회원의 자세 가이드에 3D 모션으로 바로 보여요.`);
  }

  async function handleDeleteStored() {
    if (deleting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      setStatus("한 번 더 누르면 이 운동에 저장된 3D 모션이 삭제되고, 자세 가이드는 실사 영상으로 돌아가요.");
      return;
    }
    setDeleting(true);
    const result = await requestMotionApi("DELETE", { exerciseId });
    setDeleting(false);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    setSavedMotions((prev) => {
      const next = { ...prev };
      delete next[exerciseId];
      return next;
    });
    const preset = getMotionPreset(exerciseId);
    const fallback =
      preset ?? createDefaultMotionClip(exerciseId, exercises.find((e) => e.id === exerciseId)?.shortName ?? "커스텀 모션");
    setClip(fallback);
    setClipSource(preset ? "preset" : "default");
    setSavedAt(null);
    setDirty(false);
    setConfirmDelete(false);
    setSelectedKfIndex(0);
    setPlaying(true);
    setCurrentTime(0);
    setSeekTime(0);
    setSeekToken((v) => v + 1);
    setStatus(
      preset
        ? "저장된 3D 모션을 삭제했어요 — 자세 가이드는 실사 영상으로 돌아가고, 스튜디오는 기본 프리셋을 보여요."
        : "저장된 3D 모션을 삭제했어요 — 자세 가이드는 실사 영상으로 돌아가요.",
    );
  }

  function handleLoadPreset() {
    const preset = getMotionPreset(exerciseId);
    if (!preset) return;
    setClip(preset);
    setClipSource("preset");
    setDirty(true);
    setSelectedKfIndex(0);
    setPlaying(true);
    setCurrentTime(0);
    setSeekTime(0);
    setSeekToken((v) => v + 1);
    setStatus("기본 프리셋을 불러왔어요 — 「저장」을 누르면 이 자세가 보관돼요.");
  }

  function handleExportJson() {
    const out: MotionClip = { ...clip, exerciseId, updatedAt: new Date().toISOString() };
    const fileName = motionExportFileName(out);
    try {
      const blob = new Blob([serializeMotionClip(out)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setStatus(`모션 JSON을 내보냈어요 (${fileName})`);
    } catch {
      setStatus("JSON 내보내기에 실패했어요.");
    }
  }

  async function handleImportFile(file: File) {
    try {
      const text = await file.text();
      const parsed = parseMotionClipJSON(text);
      if (!parsed) {
        setStatus("모션 JSON 파일이 아니에요 — 내보낸 파일 형식을 확인해 주세요.");
        return;
      }
      const targetId = parsed.exerciseId && exerciseIds.has(parsed.exerciseId) ? parsed.exerciseId : exerciseId;
      const nextClip: MotionClip = { ...parsed, exerciseId: targetId, name: parsed.name || exerciseLabel(targetId) };
      if (targetId !== exerciseId) {
        setExerciseId(targetId);
        try {
          window.history.replaceState(null, "", `/strength/studio?exercise=${encodeURIComponent(targetId)}`);
        } catch {
          // ignore
        }
      }
      setClip(nextClip);
      setClipSource("default");
      setSelectedKfIndex(0);
      setPlaying(false);
      setDirty(true);
      const t0 = nextClip.keyframes[0]?.time ?? 0;
      setCurrentTime(t0);
      setSeekTime(t0);
      setSeekToken((v) => v + 1);
      setSavedAt(savedMotions[targetId]?.updatedAt ?? null);
      setStatus("모션 JSON을 불러왔어요 — 「저장」을 누르면 이 운동에 보관되고 전 회원 자세 가이드에 반영돼요.");
    } catch {
      setStatus("파일을 읽지 못했어요.");
    }
  }

  function stopRecordingInternal() {
    const rec = recordRef.current;
    if (!rec) return;
    recordRef.current = null;
    cancelAnimationFrame(rec.raf);
    setPlaying(false);
    try {
      if (rec.recorder.state !== "inactive") rec.recorder.stop();
    } catch {
      // ignore
    }
  }

  function handleRecordVideo() {
    if (recordRef.current) {
      stopRecordingInternal();
      setStatus("녹화를 중지했어요.");
      return;
    }
    const handle = viewerRef.current;
    const canvas = handle?.getCanvas();
    if (!handle || !canvas) {
      setStatus("3D 뷰어가 아직 준비되지 않았어요 — 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setStatus("이 브라우저는 영상 녹화를 지원하지 않아요 — 크롬·엣지에서 시도해 주세요.");
      return;
    }
    const mime = MIME_CANDIDATES.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    });
    let stream: MediaStream;
    try {
      stream = canvas.captureStream(30);
    } catch {
      setStatus("캔버스 녹화를 시작하지 못했어요.");
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
        : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((tr) => tr.stop());
      setStatus("녹화기를 만들지 못했어요.");
      return;
    }
    const chunks: Blob[] = [];
    const idForFile = sanitizeMotionExerciseKey(exerciseId);
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const outMime = recorder.mimeType || mime || "video/webm";
      const blob = new Blob(chunks, { type: outMime });
      const ext = outMime.includes("mp4") ? "mp4" : "webm";
      try {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${idForFile}-motion.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch {
        // ignore download errors
      }
      stream.getTracks().forEach((tr) => tr.stop());
      setRecordState(null);
      setStatus(`영상 저장 완료 · ${(blob.size / 1024).toFixed(0)}KB ${ext.toUpperCase()} (1루프 ${clip.duration}초)`);
    };

    handle.seek(0);
    setCurrentTime(0);
    setSeekTime(0);
    setSeekToken((v) => v + 1);
    setPlaying(true);
    recordRef.current = {
      recorder,
      stream,
      raf: 0,
      prevT: 0,
      startedAt: performance.now(),
      duration: clip.duration,
      lastProgress: 0,
    };
    recordCleanupRef.current = () => {
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      stream.getTracks().forEach((tr) => tr.stop());
    };
    try {
      recorder.start(100);
    } catch {
      recordRef.current = null;
      stream.getTracks().forEach((tr) => tr.stop());
      setStatus("녹화를 시작하지 못했어요.");
      return;
    }
    setRecordState({ progress: 0 });
    setStatus(`1루프(${clip.duration}초) 영상을 녹화하고 있어요…`);

    const watch = () => {
      const rec = recordRef.current;
      if (!rec) return;
      const t = viewerRef.current?.getTime() ?? 0;
      const elapsed = (performance.now() - rec.startedAt) / 1000;
      // 한 바퀴 돌아 0 부근으로 wrap 되었거나, 안전 시간(루프+0.8초)을 넘으면 종료
      if (elapsed > rec.duration * 0.5 && t < rec.prevT - rec.duration / 2) {
        stopRecordingInternal();
        return;
      }
      rec.prevT = t;
      const progress = Math.min(1, elapsed / rec.duration);
      if (progress - rec.lastProgress >= 0.05 || progress >= 1) {
        rec.lastProgress = progress;
        setRecordState({ progress });
      }
      if (elapsed > rec.duration + 0.8) {
        stopRecordingInternal();
        return;
      }
      rec.raf = requestAnimationFrame(watch);
    };
    recordRef.current.raf = requestAnimationFrame(watch);
  }

  /**
   * 「실사 재현 3컷 저장」 — 지금 편집된 clip 기준으로 시작·정점·마무리 3시점을 뷰어 캔버스에서 순차 캡처해
   * 개별 PNG 3장 + 가로 합성 참조 시트 1장 + manifest JSON 을 내려받는다. 끝나면 원래 재생 상태·시각으로 돌아간다.
   */
  async function handleExportReferenceCuts() {
    if (exportBusyRef.current) return;
    const handle = viewerRef.current;
    const canvas = handle?.getCanvas();
    if (!handle || !canvas) {
      setStatus("3D 뷰어가 아직 준비되지 않았어요 — 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    if (typeof handle.captureFrame !== "function") {
      setStatus("이 브라우저에서는 3컷 캡처를 지원하지 않아요 — 크롬·엣지에서 시도해 주세요.");
      return;
    }
    if (recordRef.current) {
      setStatus("1루프 영상 녹화 중에는 3컷을 저장할 수 없어요 — 녹화를 먼저 중지해 주세요.");
      return;
    }
    exportBusyRef.current = true;
    const prevPlaying = playing;
    const prevTime = handle.getTime();
    const exerciseName = exerciseLabel(exerciseId);
    const cuts = computeReferenceCutTimes(clip);
    const totalSteps = cuts.length + 2; // 3컷 + 참조 시트 + manifest
    // 재생을 잠시 멈추고 캡처한다
    setPlaying(false);
    setExportState({ phase: "working", step: 0, total: totalSteps, label: "실사 재현 3컷 캡처 준비 중…" });
    try {
      await yieldToNextPaint();
      const captured: CapturedReferenceCut[] = [];
      for (let i = 0; i < cuts.length; i++) {
        const cut = cuts[i];
        setExportState({
          phase: "working",
          step: i,
          total: totalSteps,
          label: `${cut.label} 자세 캡처 중… (${i + 1}/${cuts.length})`,
        });
        await yieldToNextPaint();
        const dataUrl = handle.captureFrame(cut.time);
        if (!dataUrl) throw new Error("capture-failed");
        captured.push({ cut, dataUrl });
      }
      // 가로 합성 참조 시트 — 실패해도 개별 3컷 + manifest 로 계속
      setExportState({ phase: "working", step: cuts.length, total: totalSteps, label: "참조 시트 합성 중…" });
      await yieldToNextPaint();
      const sheetDataUrl = await composeReferenceSheetDataUrl(captured, exerciseName);
      // manifest (모션 데이터 · 프롬프트 가이드)
      setExportState({ phase: "working", step: cuts.length + 1, total: totalSteps, label: "manifest JSON 만드는 중…" });
      const manifest = buildLiveActionReferenceManifest(clip, { exerciseName, cameraPreset });
      const manifestBlob = new Blob([serializeLiveActionReferenceManifest(manifest)], { type: "application/json" });
      // 다운로드 — 참조 시트 → 개별 3컷 → manifest
      const savedFiles: string[] = [];
      if (sheetDataUrl) {
        triggerBlobDownload(dataUrlToBlob(sheetDataUrl), manifest.files.sheet);
        savedFiles.push(manifest.files.sheet);
      }
      for (const item of captured) {
        triggerBlobDownload(dataUrlToBlob(item.dataUrl), item.cut.file);
        savedFiles.push(item.cut.file);
      }
      triggerBlobDownload(manifestBlob, manifest.files.manifest);
      savedFiles.push(manifest.files.manifest);
      const message = buildReferenceExportStatusMessage(manifest, { sheetIncluded: Boolean(sheetDataUrl) });
      setExportState({ phase: "done", step: totalSteps, total: totalSteps, label: "완료", message, files: savedFiles, clip });
      setStatus(message);
    } catch {
      setExportState(null);
      setStatus("실사 재현 3컷 저장에 실패했어요 — 잠시 뒤 다시 시도해 주세요.");
    } finally {
      // 원래 재생 상태·시각 복원 (뷰어 seekToken 으로 그 시점 자세를 다시 적용)
      const dur = Math.max(clip.duration, 0.01);
      const restored = clamp(prevTime, 0, Math.max(0, dur - 0.001));
      setCurrentTime(restored);
      setSeekTime(restored);
      setSeekToken((v) => v + 1);
      setPlaying(prevPlaying);
      exportBusyRef.current = false;
    }
  }

  const exporting = exportState?.phase === "working";
  // 완료 안내는 그때 캡처한 clip 그대로일 때만 보여 준다(편집·운동 전환·저장되돌리기로 clip 이 바뀌면 자동으로 숨김)
  const visibleExportState = exportState && (exportState.phase === "working" || exportState.clip === clip) ? exportState : null;
  const hasPreset = hasMotionPreset(exerciseId);
  const sourceLabel =
    clipSource === "saved"
      ? `저장됨 · ${formatClock(savedAt)}`
      : clipSource === "preset"
        ? "기본 프리셋 (아직 저장 전)"
        : "기본 자세 (아직 저장 전)";

  /* ─────────────────────────── 공통 섹션 JSX ─────────────────────────── */

  const jointSection = (
    <section
      data-motion-section="joint"
      data-testid="motion-section-joint"
      className={(tab === "joint" ? "block" : "hidden") + " p-3.5 lg:block"}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-extrabold tracking-tight text-slate-900">1 · 관절 모션 컨트롤</h2>
        <span data-testid="motion-selected-joint-label" className="rounded-full bg-blue-600 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-white">
          {activeJointMeta.label}
        </span>
      </div>
      <p className="mt-1 text-[10.5px] leading-relaxed font-semibold text-slate-500">
        3D 아바타의 관절을 직접 누르거나 아래에서 골라 각도를 잡으세요. 슬라이더를 움직이면 선택한 키프레임({activeKf?.time.toFixed(2) ?? "0.00"}초)의 자세가 바뀝니다.
      </p>

      {/* 좌우 묶기 토글 — 양팔 / 양다리 / 양쪽 다 */}
      <div data-testid="motion-link-controls" className="mt-2.5" role="group" aria-label="좌우 묶어 움직이기">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            data-testid="motion-link-arms"
            aria-pressed={linkState.arms}
            onClick={() => handleToggleLinkGroup("arms")}
            className={
              "h-9 rounded-xl border px-1 text-[10.5px] leading-none font-extrabold whitespace-nowrap transition active:scale-[0.98] " +
              (linkState.arms
                ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                : "border-sky-200 bg-white text-sky-700 hover:bg-sky-50")
            }
          >
            🔗 양팔 묶기
          </button>
          <button
            type="button"
            data-testid="motion-link-legs"
            aria-pressed={linkState.legs}
            onClick={() => handleToggleLinkGroup("legs")}
            className={
              "h-9 rounded-xl border px-1 text-[10.5px] leading-none font-extrabold whitespace-nowrap transition active:scale-[0.98] " +
              (linkState.legs
                ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                : "border-sky-200 bg-white text-sky-700 hover:bg-sky-50")
            }
          >
            🔗 양다리 묶기
          </button>
          <button
            type="button"
            data-testid="motion-link-both"
            aria-pressed={bothLinked}
            onClick={() => handleToggleAllLinks()}
            className={
              "h-9 rounded-xl border px-1 text-[10.5px] leading-none font-extrabold whitespace-nowrap transition active:scale-[0.98] " +
              (bothLinked
                ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                : "border-sky-200 bg-white text-sky-700 hover:bg-sky-50")
            }
          >
            🔗 양쪽 다 묶기
          </button>
        </div>
        {linkState.arms || linkState.legs ? (
          <p
            data-testid="motion-link-hint"
            className="mt-1.5 rounded-xl bg-blue-50 px-2.5 py-1.5 text-[10px] leading-relaxed font-bold text-blue-700"
          >
            {bothLinked
              ? "양팔·양다리를 묶는 중 — 왼팔·오른팔, 왼다리·오른다리가 같은 대칭 위치로 함께 움직여요."
              : linkState.arms
                ? "양팔 묶는 중 — 왼팔·오른팔(어깨·팔꿈치·손목)이 같은 대칭 위치로 함께 움직여요."
                : "양다리 묶는 중 — 왼다리·오른다리(고관절·무릎·발목)가 같은 대칭 위치로 함께 움직여요."}
          </p>
        ) : null}
      </div>

      {/* 관절 선택 드롭다운 + 칩 */}
      <select
        data-testid="motion-joint-select"
        aria-label="관절 선택"
        value={selectedJoint}
        onChange={(e) => setSelectedJoint(e.target.value as JointId)}
        className="mt-2.5 h-10 w-full rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
      >
        {JOINT_GROUPS.map((g) => (
          <optgroup key={g.key} label={g.label}>
            {g.ids.map((id) => (
              <option key={id} value={id}>
                {MOTION_JOINTS.find((j) => j.id === id)?.label ?? id}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <div className="mt-2 space-y-1.5">
        {JOINT_GROUPS.map((g) => (
          <div key={g.key} className="flex flex-wrap items-center gap-1">
            <span className="w-12 shrink-0 text-[10px] leading-none font-extrabold text-slate-400">{g.label}</span>
            {g.ids.map((id) => {
              const active = id === selectedJoint;
              const groupOfChip = linkGroupForJoint(id);
              const chipGroupLinked = groupOfChip ? linkState[groupOfChip] : false;
              // 지금 선택한 관절과 그 반대쪽 짝꿍 — 묶여 있으면 파란 테두리 + 🔗 배지로 표시
              const linkedPair = selectedLinked && (id === selectedJoint || id === selectedPartner);
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`motion-joint-chip-${id}`}
                  data-motion-linked={chipGroupLinked ? "true" : "false"}
                  data-motion-link-pair={linkedPair ? "true" : "false"}
                  aria-pressed={active}
                  onClick={() => setSelectedJoint(id)}
                  className={
                    "h-7 rounded-full border px-2.5 text-[10.5px] leading-none font-extrabold whitespace-nowrap transition " +
                    (active
                      ? "border-blue-600 bg-blue-600 text-white" + (selectedLinked ? " ring-2 ring-blue-300 ring-offset-1" : "")
                      : linkedPair
                        ? "border-blue-400 bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                        : chipGroupLinked
                          ? "border-sky-300 bg-sky-50/70 text-sky-700 hover:bg-sky-100"
                          : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {MOTION_JOINTS.find((j) => j.id === id)?.label.replace(/^왼쪽 |^오른쪽 /, (m) => (m === "왼쪽 " ? "L·" : "R·")) ?? id}
                  {linkedPair ? (
                    <span
                      data-testid={`motion-joint-link-badge-${id}`}
                      aria-label="좌우 연동"
                      className="ml-1 text-[8.5px] leading-none"
                    >
                      🔗
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* X/Y/Z 회전 슬라이더 */}
      <div className="mt-3 space-y-2.5 rounded-2xl border border-sky-100 bg-sky-50/40 p-3">
        {AXIS_LABELS.map(({ axis, key, label, hint }) => {
          const value = jointEuler[axis] ?? 0;
          return (
            <div key={key}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`motion-rot-${key}`} className="text-[11px] leading-none font-extrabold text-slate-700">
                  {label}
                </label>
                <div className="flex items-center gap-1">
                  <input
                    data-testid={`motion-rot-num-${key}`}
                    type="number"
                    inputMode="decimal"
                    step={1}
                    min={MOTION_LIMITS.rotationMin}
                    max={MOTION_LIMITS.rotationMax}
                    aria-label={`${activeJointMeta.label} ${key.toUpperCase()} 회전각(도)`}
                    value={Math.round(value * 10) / 10}
                    onChange={(e) => updateJointAxis(axis, Number(e.target.value))}
                    className="h-8 w-[68px] rounded-lg border border-sky-200 bg-white px-2 text-right text-[12px] font-extrabold text-slate-800 tabular-nums outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                  />
                  <span className="text-[11px] font-extrabold text-slate-400">°</span>
                </div>
              </div>
              <input
                id={`motion-rot-${key}`}
                data-testid={`motion-rot-slider-${key}`}
                type="range"
                min={-180}
                max={180}
                step={1}
                value={clamp(value, -180, 180)}
                onChange={(e) => updateJointAxis(axis, Number(e.target.value))}
                className="mt-1.5 h-6 w-full accent-blue-600"
              />
              <p className="text-[9.5px] leading-none font-bold text-slate-400">{hint}</p>
            </div>
          );
        })}
      </div>

      {/* 골반 높낮이 · 전후 */}
      <div className="mt-2.5 space-y-2.5 rounded-2xl border border-sky-100 bg-white p-3">
        <p className="text-[11px] leading-none font-extrabold text-slate-700">골반 위치 (높낮이 · 전후)</p>
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="motion-pelvis-height" className="text-[10.5px] leading-none font-extrabold text-slate-600">
              Y · 높낮이 (아래 − / 위 ＋)
            </label>
            <div className="flex items-center gap-1">
              <input
                data-testid="motion-pelvis-height-num"
                type="number"
                inputMode="decimal"
                step={0.01}
                min={MOTION_LIMITS.pelvisHeightMin}
                max={MOTION_LIMITS.pelvisHeightMax}
                aria-label="골반 높낮이(미터)"
                value={roundTo(pelvisOffset.height, 2)}
                onChange={(e) => updatePelvisOffset("height", Number(e.target.value))}
                className="h-8 w-[76px] rounded-lg border border-sky-200 bg-white px-2 text-right text-[12px] font-extrabold text-slate-800 tabular-nums outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
              <span className="text-[10.5px] font-extrabold text-slate-400">m</span>
            </div>
          </div>
          <input
            id="motion-pelvis-height"
            data-testid="motion-pelvis-height"
            type="range"
            min={MOTION_LIMITS.pelvisHeightMin}
            max={MOTION_LIMITS.pelvisHeightMax}
            step={0.005}
            value={pelvisOffset.height}
            onChange={(e) => updatePelvisOffset("height", Number(e.target.value))}
            className="mt-1.5 h-6 w-full accent-blue-600"
          />
        </div>
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="motion-pelvis-foreaft" className="text-[10.5px] leading-none font-extrabold text-slate-600">
              Z · 전후 (뒤 − / 앞 ＋)
            </label>
            <div className="flex items-center gap-1">
              <input
                data-testid="motion-pelvis-foreaft-num"
                type="number"
                inputMode="decimal"
                step={0.01}
                min={MOTION_LIMITS.pelvisForeAftMin}
                max={MOTION_LIMITS.pelvisForeAftMax}
                aria-label="골반 전후 위치(미터)"
                value={roundTo(pelvisOffset.foreAft, 2)}
                onChange={(e) => updatePelvisOffset("foreAft", Number(e.target.value))}
                className="h-8 w-[76px] rounded-lg border border-sky-200 bg-white px-2 text-right text-[12px] font-extrabold text-slate-800 tabular-nums outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
              <span className="text-[10.5px] font-extrabold text-slate-400">m</span>
            </div>
          </div>
          <input
            id="motion-pelvis-foreaft"
            data-testid="motion-pelvis-foreaft"
            type="range"
            min={MOTION_LIMITS.pelvisForeAftMin}
            max={MOTION_LIMITS.pelvisForeAftMax}
            step={0.005}
            value={pelvisOffset.foreAft}
            onChange={(e) => updatePelvisOffset("foreAft", Number(e.target.value))}
            className="mt-1.5 h-6 w-full accent-blue-600"
          />
        </div>
      </div>

      {/* 대칭 복사 · 리셋 */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid="motion-mirror-l2r"
          onClick={() => handleMirror("left-to-right")}
          className="h-9 rounded-xl border border-sky-200 bg-white px-2 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50 active:scale-[0.98]"
        >
          좌 → 우 대칭 복사
        </button>
        <button
          type="button"
          data-testid="motion-mirror-r2l"
          onClick={() => handleMirror("right-to-left")}
          className="h-9 rounded-xl border border-sky-200 bg-white px-2 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50 active:scale-[0.98]"
        >
          우 → 좌 대칭 복사
        </button>
        <button
          type="button"
          data-testid="motion-reset-joint"
          onClick={handleResetJoint}
          className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-[11.5px] font-extrabold text-slate-600 hover:bg-slate-50 active:scale-[0.98]"
        >
          선택 관절 0° 리셋
        </button>
        <button
          type="button"
          data-testid="motion-reset-all"
          onClick={handleResetAll}
          className="h-9 rounded-xl border border-slate-200 bg-white px-2 text-[11.5px] font-extrabold text-slate-600 hover:bg-slate-50 active:scale-[0.98]"
        >
          전체 자세 리셋
        </button>
      </div>
    </section>
  );

  const keyframeSection = (
    <section
      data-motion-section="keyframe"
      data-testid="motion-section-keyframe"
      className={(tab === "keyframe" ? "block" : "hidden") + " border-t border-sky-100 p-3.5 lg:block"}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-extrabold tracking-tight text-slate-900">2 · 키프레임 타임라인</h2>
        <button
          type="button"
          data-testid="motion-kf-add"
          onClick={handleAddKeyframe}
          className="h-8 rounded-xl bg-blue-600 px-3 text-[11px] leading-none font-extrabold text-white hover:bg-blue-700 active:scale-[0.98]"
        >
          ＋ 현재 시각에 키프레임 추가
        </button>
      </div>

      {/* 루프 길이 · 보간 */}
      <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-2xl border border-sky-100 bg-sky-50/40 p-3 sm:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="motion-duration-range" className="text-[10.5px] leading-none font-extrabold text-slate-600">
              루프 길이 (2~10초)
            </label>
            <div className="flex items-center gap-1">
              <input
                data-testid="motion-duration-num"
                type="number"
                inputMode="decimal"
                step={0.5}
                min={MOTION_LIMITS.durationMin}
                max={MOTION_LIMITS.durationMax}
                aria-label="루프 길이(초)"
                value={clip.duration}
                onChange={(e) => handleDuration(Number(e.target.value))}
                className="h-8 w-[64px] rounded-lg border border-sky-200 bg-white px-2 text-right text-[12px] font-extrabold text-slate-800 tabular-nums outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
              <span className="text-[10.5px] font-extrabold text-slate-400">초</span>
            </div>
          </div>
          <input
            id="motion-duration-range"
            data-testid="motion-duration-range"
            type="range"
            min={MOTION_LIMITS.durationMin}
            max={MOTION_LIMITS.durationMax}
            step={0.5}
            value={clip.duration}
            onChange={(e) => handleDuration(Number(e.target.value))}
            className="mt-1.5 h-6 w-full accent-blue-600"
          />
        </div>
        <div>
          <p className="text-[10.5px] leading-none font-extrabold text-slate-600">보간 방식</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label="보간 방식">
            <button
              type="button"
              data-testid="motion-interp-smooth"
              aria-pressed={clip.interpolation === "smooth"}
              onClick={() => handleInterpolation("smooth")}
              className={
                "h-8 rounded-xl border text-[11px] font-extrabold transition " +
                (clip.interpolation === "smooth"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
              }
            >
              smooth · 부드럽게
            </button>
            <button
              type="button"
              data-testid="motion-interp-linear"
              aria-pressed={clip.interpolation === "linear"}
              onClick={() => handleInterpolation("linear")}
              className={
                "h-8 rounded-xl border text-[11px] font-extrabold transition " +
                (clip.interpolation === "linear"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
              }
            >
              linear · 일정하게
            </button>
          </div>
        </div>
      </div>

      {/* 키프레임 목록 */}
      <ul data-testid="motion-kf-list" className="mt-2.5 space-y-1">
        {clip.keyframes.map((k, i) => {
          const active = i === activeKfIndex;
          return (
            <li key={k.id}>
              <button
                type="button"
                data-testid={`motion-kf-row-${i}`}
                aria-pressed={active}
                onClick={() => handleSelectKeyframe(i)}
                className={
                  "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition " +
                  (active
                    ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                    : "border-sky-100 bg-white hover:bg-sky-50")
                }
              >
                <span className="min-w-0 text-[11.5px] font-extrabold text-slate-800">
                  <span className={"mr-1.5 tabular-nums " + (active ? "text-blue-700" : "text-slate-400")}>#{i + 1}</span>
                  {k.label || "자세"}
                </span>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-slate-600 tabular-nums">
                  {k.time.toFixed(2)}초
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* 선택 키프레임 편집 */}
      {activeKf ? (
        <div className="mt-2.5 rounded-2xl border border-sky-100 bg-white p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] leading-none font-extrabold text-slate-500">키프레임 이름</span>
              <input
                data-testid="motion-kf-label"
                type="text"
                value={activeKf.label ?? ""}
                maxLength={24}
                placeholder="예: 정점 · 복귀"
                onChange={(e) => handleKeyframeLabel(e.target.value)}
                className="mt-1 h-9 w-full rounded-xl border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <label className="block">
              <span className="text-[10px] leading-none font-extrabold text-slate-500">시간 (초)</span>
              <input
                data-testid="motion-kf-time"
                type="number"
                inputMode="decimal"
                step={0.05}
                min={0}
                max={Math.max(0, clip.duration - 0.01)}
                value={roundTo(activeKf.time, 2)}
                onChange={(e) => handleKeyframeTime(Number(e.target.value))}
                className="mt-1 h-9 w-full rounded-xl border border-sky-200 bg-white px-2.5 text-[11.5px] font-extrabold text-slate-800 tabular-nums outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </label>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              data-testid="motion-kf-duplicate"
              onClick={handleDuplicateKeyframe}
              className="h-9 flex-1 rounded-xl border border-sky-200 bg-white px-2 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50 active:scale-[0.98]"
            >
              복제
            </button>
            <button
              type="button"
              data-testid="motion-kf-delete"
              onClick={handleDeleteKeyframe}
              disabled={clip.keyframes.length <= 1}
              className="h-9 flex-1 rounded-xl border border-rose-200 bg-white px-2 text-[11.5px] font-extrabold text-rose-600 hover:bg-rose-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:border-slate-100 disabled:text-slate-300"
            >
              삭제
            </button>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed font-semibold text-slate-400">
            타임라인을 드래그하면 그 시각의 보간된 자세를 미리 볼 수 있어요. 슬라이더를 움직이면 선택한 키프레임(#{activeKfIndex + 1})이 수정됩니다.
          </p>
        </div>
      ) : null}
    </section>
  );

  const propSection = (
    <section
      data-motion-section="prop"
      data-testid="motion-section-prop"
      className={(tab === "prop" ? "block" : "hidden") + " border-t border-sky-100 p-3.5 lg:block"}
    >
      <h2 className="text-[13px] font-extrabold tracking-tight text-slate-900">3 · 소품 · 카메라</h2>
      <p className="mt-1 text-[10.5px] leading-relaxed font-semibold text-slate-500">운동에 맞는 소품을 깔고, 카메라 구도를 골라 보세요. 마우스·터치로 직접 회전·확대도 됩니다.</p>

      <p className="mt-2.5 text-[10.5px] leading-none font-extrabold text-slate-500">소품</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="소품 선택">
        {MOTION_PROP_IDS.map((id) => {
          const active = clip.prop === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`motion-prop-${id}`}
              aria-pressed={active}
              onClick={() => handleProp(id)}
              className={
                "h-8 rounded-full border px-3 text-[11px] font-extrabold whitespace-nowrap transition " +
                (active ? "border-blue-600 bg-blue-600 text-white" : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
              }
            >
              {MOTION_PROP_LABELS[id]}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-[10.5px] leading-none font-extrabold text-slate-500">카메라 구도</p>
      <div className="mt-1.5 grid grid-cols-5 gap-1" role="group" aria-label="카메라 구도">
        {MOTION_CAMERA_PRESET_IDS.map((id) => {
          const active = cameraPreset === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`motion-camera-${id}`}
              aria-pressed={active}
              onClick={() => setCameraPreset(id)}
              className={
                "h-9 rounded-xl border px-1 text-[10.5px] leading-tight font-extrabold transition " +
                (active ? "border-blue-600 bg-blue-600 text-white" : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
              }
            >
              {MOTION_CAMERA_PRESET_LABELS[id]}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[10px] leading-relaxed font-semibold text-slate-400">
        드래그: 회전 · 휠/핀치: 확대 · 관절 클릭: 선택 · 빈 곳 드래그: 시점 이동
      </p>
    </section>
  );

  const saveSection = (
    <section
      data-motion-section="save"
      data-testid="motion-section-save"
      className={(tab === "save" ? "block" : "hidden") + " border-t border-sky-100 p-3.5 lg:block"}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-extrabold tracking-tight text-slate-900">4 · 저장 · 내보내기</h2>
        <span
          data-testid="motion-saved-badge"
          className={
            "rounded-full px-2.5 py-1 text-[10px] leading-none font-extrabold " +
            (clipSource === "saved" && !dirty ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")
          }
        >
          {dirty ? "● 저장 안 됨" : sourceLabel}
        </span>
      </div>
      <p data-testid="motion-save-info" className="mt-1.5 text-[10.5px] leading-relaxed font-semibold text-slate-500">
        현재 운동: <b className="text-slate-700">{exerciseLabel(exerciseId)}</b> ({exerciseId}) · {clip.keyframes.length}개 키프레임 · {clip.duration}초 루프 ·{" "}
        {clip.interpolation === "smooth" ? "smooth (Quaternion Slerp)" : "linear"}
      </p>
      {savedMotions[exerciseId] ? (
        <p data-testid="motion-live-note" className="mt-1 rounded-xl border border-emerald-100 bg-emerald-50 px-2.5 py-1.5 text-[10px] leading-relaxed font-bold text-emerald-700">
          🟢 이 운동은 저장된 3D 모션이 있어요 — 모든 회원의 자세 가이드 모달이 실사 영상 대신 이 3D 모션을 먼저 재생해요.
        </p>
      ) : null}

      <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        <button
          type="button"
          data-testid="motion-save-btn"
          onClick={handleSave}
          disabled={saving}
          className="h-11 rounded-xl bg-blue-600 px-3 text-[12.5px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 sm:col-span-2"
        >
          {saving ? "⏳ 저장 중…" : "💾 이 운동에 저장 (전 회원 자세 가이드 반영)"}
        </button>
        <button
          type="button"
          data-testid="motion-export-ref-btn"
          onClick={() => void handleExportReferenceCuts()}
          disabled={exporting}
          className="h-11 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-[12px] font-extrabold text-emerald-800 hover:bg-emerald-100 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 sm:col-span-2"
        >
          {exporting ? "⏳ 실사 재현 3컷 저장 중…" : "🖼 실사 재현 3컷 저장 (시작·정점·마무리 + 시트 + manifest)"}
        </button>
        <button
          type="button"
          data-testid="motion-record-btn"
          onClick={handleRecordVideo}
          className={
            "h-10 rounded-xl px-3 text-[11.5px] font-extrabold active:scale-[0.98] " +
            (recordState
              ? "bg-rose-600 text-white hover:bg-rose-700"
              : "border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100")
          }
        >
          {recordState ? "■ 녹화 중지" : "🎬 1루프 영상 저장 (WebM/MP4)"}
        </button>
        <button
          type="button"
          data-testid="motion-export-json"
          onClick={handleExportJson}
          className="h-10 rounded-xl border border-sky-200 bg-white px-3 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50 active:scale-[0.98]"
        >
          ⬇ JSON 내보내기
        </button>
        <button
          type="button"
          data-testid="motion-import-json"
          onClick={() => fileInputRef.current?.click()}
          className="h-10 rounded-xl border border-sky-200 bg-white px-3 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50 active:scale-[0.98]"
        >
          ⬆ JSON 불러오기
        </button>
        <input
          ref={fileInputRef}
          data-testid="motion-import-file"
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImportFile(f);
            e.target.value = "";
          }}
        />
        {hasPreset ? (
          <button
            type="button"
            data-testid="motion-preset-btn"
            onClick={handleLoadPreset}
            className="h-10 rounded-xl border border-sky-200 bg-white px-3 text-[11.5px] font-extrabold text-sky-700 hover:bg-sky-50 active:scale-[0.98]"
          >
            ↺ 기본 프리셋 불러오기
          </button>
        ) : null}
        <button
          type="button"
          data-testid="motion-delete-btn"
          onClick={handleDeleteStored}
          disabled={deleting}
          className={
            "h-10 rounded-xl border px-3 text-[11.5px] font-extrabold active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 " +
            (confirmDelete
              ? "border-rose-400 bg-rose-50 text-rose-700"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50") +
            (hasPreset ? "" : " sm:col-span-2")
          }
        >
          {deleting ? "⏳ 삭제 중…" : confirmDelete ? "정말 삭제할까요? 한 번 더 누르세요" : "🗑 저장된 모션 삭제 · 기본으로 되돌리기"}
        </button>
      </div>

      {recordState ? (
        <div data-testid="motion-record-progress" className="mt-2.5 rounded-2xl border border-rose-100 bg-rose-50/60 p-2.5">
          <div className="flex items-center justify-between text-[10.5px] leading-none font-extrabold text-rose-700">
            <span>● 녹화 중 — 1루프({clip.duration}초) 저장</span>
            <span className="tabular-nums">{Math.round(recordState.progress * 100)}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-rose-100">
            <div className="h-full rounded-full bg-rose-500 transition-[width] duration-100" style={{ width: `${Math.round(recordState.progress * 100)}%` }} />
          </div>
        </div>
      ) : null}

      {visibleExportState ? (
        <div
          data-testid="motion-ref-export-status"
          data-phase={visibleExportState.phase}
          className={
            "mt-2.5 rounded-2xl border p-2.5 " +
            (visibleExportState.phase === "done" ? "border-emerald-200 bg-emerald-50/70" : "border-sky-200 bg-sky-50/70")
          }
        >
          {visibleExportState.phase === "done" ? (
            <>
              <p data-testid="motion-ref-export-message" className="text-[10.5px] leading-relaxed font-extrabold break-keep text-emerald-800">
                ✅ {visibleExportState.message}
              </p>
              {visibleExportState.files && visibleExportState.files.length > 0 ? (
                <p data-testid="motion-ref-export-files" className="mt-1 text-[9.5px] leading-relaxed font-bold break-all text-emerald-700">
                  저장 파일: {visibleExportState.files.join(" · ")}
                </p>
              ) : null}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-[10.5px] leading-none font-extrabold text-sky-700">
                <span>🖼 {visibleExportState.label}</span>
                <span className="tabular-nums">{Math.round((visibleExportState.step / Math.max(1, visibleExportState.total)) * 100)}%</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sky-100">
                <div
                  className="h-full rounded-full bg-sky-500 transition-[width] duration-100"
                  style={{ width: `${Math.round((visibleExportState.step / Math.max(1, visibleExportState.total)) * 100)}%` }}
                />
              </div>
            </>
          )}
        </div>
      ) : null}

      <p className="mt-2.5 text-[10px] leading-relaxed font-semibold text-slate-400">
        「저장」을 누르면 이 운동의 3D 모션이 서버에 저장돼 모든 회원의 자세 가이드 모달에서 바로 보여요(모달에서 🎬 실사 영상으로 전환 가능).
        🗑 삭제를 누르면 저장값이 빠지고 자세 가이드는 실사 영상으로 돌아가요. JSON 파일로 백업하거나 PC↔폰으로 옮길 수 있어요. 영상은 지금 화면 구도·소품 그대로 1루프가 저장됩니다.
        🖼 「실사 재현 3컷 저장」은 지금 편집한 모션의 시작·정점·마무리 자세를 PNG 3장({exerciseId}-ref-start/peak/end.png) · 가로 합성 시트({exerciseId}-ref-sheet.png) 1장 · manifest JSON({exerciseId}-ref-manifest.json)으로 내보내요.
        여러 파일이 한 번에 저장되니 브라우저가 ‘여러 파일 다운로드’를 물으면 허용을 눌러 주세요.
      </p>
    </section>
  );

  return (
    <div className="min-w-0 space-y-3" data-testid="motion-studio">
      {/* ── 헤더 ── */}
      <header className="panel relative overflow-hidden p-4 sm:p-5" data-testid="motion-studio-header">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400" />
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700">
              🧊 3D 모션 스튜디오 · 관리자 전용
            </span>
            <h1 data-testid="motion-studio-title" className="mt-2 text-xl leading-snug font-extrabold tracking-tight text-slate-900 sm:text-2xl">
              모션 컨트롤러 <span className="text-blue-600">{exercises.length}종</span> 보강운동
            </h1>
            <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">
              관절 각도를 잡고 키프레임으로 저장하면 60fps 루프로 재생·녹화되고, 저장하면 모든 회원 자세 가이드 모달에 바로 반영돼요. AI 생성 크레딧 0원.
            </p>
          </div>
          <Link
            href="/strength"
            data-testid="motion-studio-back"
            className="shrink-0 rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] leading-none font-bold text-sky-700 hover:bg-sky-50"
          >
            ← 보강운동 보관함
          </Link>
        </div>

        {/* 운동 선택 드롭다운 — 390px 에서도 상태 문구에 밀려 찌그러지지 않게 한 줄을 다 쓴다 */}
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor="motion-exercise-select" className="shrink-0 text-[10.5px] leading-none font-extrabold text-slate-500">
            운동 선택
          </label>
          <select
            id="motion-exercise-select"
            data-testid="motion-exercise-select"
            value={exerciseId}
            onChange={(e) => handleSelectExercise(e.target.value)}
            className="h-9 min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 sm:flex-none sm:basis-[260px]"
          >
            {exercises.map((e) => (
              <option key={e.id} value={e.id}>
                {e.shortName} · {e.bodyPart}
              </option>
            ))}
          </select>
        </div>
        {/* 상태 알림은 운동 선택 줄 아래 별도 줄에 표시 */}
        <p
          data-testid="motion-status"
          role="status"
          aria-live="polite"
          className="mt-1.5 text-[10.5px] leading-snug font-bold break-keep text-blue-700 empty:hidden"
        >
          {status ?? ""}
        </p>
      </header>

      <div className="flex min-w-0 flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_430px]">
        {/* ── 3D 뷰어 + 재생 바 (모바일 sticky — section 은 display:contents 로 감싸기만 해 sticky 기준을 전체 높이로) ── */}
        <section className="contents lg:block lg:min-w-0">
          <div
            data-testid="motion-viewer-card"
            className="sticky top-0 z-30 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_14px_36px_-26px_rgba(37,99,235,0.45)] lg:static lg:z-auto lg:rounded-3xl"
          >
            <div className="relative h-[236px] w-full bg-[#f1f5f9] sm:h-[330px] lg:h-[500px] xl:h-[540px]">
              <StrengthMotionViewer
                ref={viewerRef}
                clip={clip}
                playing={playing}
                seekTime={seekTime}
                seekToken={seekToken}
                selectedJoint={selectedJoint}
                onSelectJoint={(id) => setSelectedJoint(id)}
                cameraPreset={cameraPreset}
                onTimeChange={(t) => setCurrentTime(t)}
              />
              <div className="pointer-events-none absolute top-2 left-2 flex max-w-[70%] flex-wrap items-center gap-1">
                <span data-testid="motion-viewer-exercise" className="rounded-full bg-slate-900/80 px-2.5 py-1 text-[10px] leading-none font-extrabold text-white">
                  {exerciseLabel(exerciseId)}
                </span>
                <span className="rounded-full bg-white/90 px-2.5 py-1 text-[10px] leading-none font-extrabold text-slate-600">
                  {clip.keyframes.length} 키프레임 · {clip.duration}초 루프
                </span>
              </div>
              <div className="pointer-events-none absolute top-2 right-2">
                <span data-testid="motion-viewer-selected" className="rounded-full bg-blue-600/90 px-2.5 py-1 text-[10px] leading-none font-extrabold text-white">
                  선택: {activeJointMeta.label}
                </span>
              </div>
              <div className="pointer-events-none absolute bottom-2 left-1/2 hidden -translate-x-1/2 rounded-full bg-white/85 px-3 py-1 text-[10px] leading-none font-bold text-slate-500 shadow-sm lg:block">
                관절을 클릭해 선택 · 드래그로 회전 · 휠로 확대
              </div>
            </div>

            {/* 재생 바 — 스크러버 · 시간 · 재생/일시정지 */}
            <div className="flex items-center gap-2 border-t border-sky-100 bg-white px-2.5 py-2 sm:px-3" data-testid="motion-playbar">
              <button
                type="button"
                data-testid="motion-play-toggle"
                aria-pressed={playing}
                onClick={() => setPlaying((p) => !p)}
                className="flex h-10 w-[88px] shrink-0 items-center justify-center rounded-xl bg-blue-600 px-3 text-[12px] leading-none font-extrabold text-white hover:bg-blue-700 active:scale-[0.98]"
              >
                {playing ? "⏸ 일시정지" : "▶ 재생"}
              </button>
              <input
                data-testid="motion-scrubber"
                type="range"
                aria-label="타임라인 스크러버"
                min={0}
                max={Math.max(0, clip.duration - 0.01)}
                step={0.01}
                value={clamp(currentTime, 0, Math.max(0, clip.duration - 0.01))}
                onChange={(e) => handleScrub(Number(e.target.value))}
                className="h-6 min-w-0 flex-1 accent-blue-600"
              />
              <span data-testid="motion-current-time" className="shrink-0 text-[11px] leading-none font-extrabold text-slate-700 tabular-nums">
                {currentTime.toFixed(2)}
                <span className="font-bold text-slate-400"> / {clip.duration.toFixed(2)}초</span>
              </span>
            </div>
          </div>
        </section>

        {/* ── 컨트롤 패널 (모바일 탭형 · 데스크톱 전체 펼침) ── */}
        <aside className="min-w-0" data-testid="motion-controls">
          <div className="panel overflow-hidden">
            {/* 모바일 탭 */}
            <div className="grid grid-cols-4 gap-1 border-b border-sky-100 bg-white p-1.5 lg:hidden" role="tablist" aria-label="모션 스튜디오 컨트롤 탭">
              {(
                [
                  { key: "joint", label: "관절" },
                  { key: "keyframe", label: "키프레임" },
                  { key: "prop", label: "소품" },
                  { key: "save", label: "저장" },
                ] as Array<{ key: MobileTab; label: string }>
              ).map((t) => {
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    data-testid={`motion-tab-${t.key}`}
                    aria-selected={active}
                    onClick={() => setTab(t.key)}
                    className={
                      "h-9 rounded-xl text-[11.5px] leading-none font-extrabold transition " +
                      (active ? "bg-blue-600 text-white" : "bg-sky-50 text-slate-600 hover:bg-sky-100")
                    }
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {jointSection}
            {keyframeSection}
            {propSection}
            {saveSection}
          </div>

          <p className="mt-2 px-1 text-[10px] leading-relaxed font-semibold text-slate-400">
            단축키 없이 마우스·터치만으로 17개 관절을 잡습니다. 기본 프리셋 69종(버드독 · 카프레이즈 · 힙 쓰러스트 · 브릿지 · 스쿼트 · 런지·스플릿 · 데드리프트·스윙 · 스텝업 · 플랭크·코어 · 사이드 런지·커시 런지 · 클램쉘·크런치 · 워밍업 등)은 운동을 고르면 바로 재생돼요.
          </p>
        </aside>
      </div>
    </div>
  );
}
