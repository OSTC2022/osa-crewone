/**
 * 크루원 「3D 모션 스튜디오」 — 운동별 커스텀 모션 localStorage 저장소 (초기 MVP 유틸)
 *
 *  · 키: crewone:strength-motion:v1:<exerciseId> — 운동 1종 = 모션 1개
 *  · 값: MotionClip JSON (파서 lib/strength-motion-engine.ts parseMotionClipJSON 으로 검증 후 반환)
 *  · 지금은 관리자 저장분을 서버(crew_site_settings key = strength_motion_overrides ·
 *    /api/strength/motions · lib/strength-motion-overrides.ts)에 보관해 전 회원 자세 가이드 모달에 반영한다.
 *    이 모듈은 초기 MVP 의 브라우저 저장 유틸(백업·오프라인 초안용)로만 남아 있다 — 스튜디오 저장 경로는 서버다.
 *  · 테스트용으로 StorageLike 를 주입할 수 있다(기본 window.localStorage).
 */
import { parseMotionClipJSON, serializeMotionClip } from "@/lib/strength-motion-engine";
import type { MotionClip } from "@/lib/strength-motion-types";

export const STRENGTH_MOTION_STORAGE_PREFIX = "crewone:strength-motion:v1:";

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
};

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    // 사파리 프라이빗 모드 등 저장소 접근 불가
  }
  return null;
}

export function sanitizeMotionExerciseKey(exerciseId: string): string {
  const clean = (exerciseId || "custom")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return clean || "custom";
}

export function strengthMotionStorageKey(exerciseId: string): string {
  return `${STRENGTH_MOTION_STORAGE_PREFIX}${sanitizeMotionExerciseKey(exerciseId)}`;
}

/** 저장된 모션 불러오기 — 없거나 깨진 JSON 이면 null */
export function loadStoredMotion(exerciseId: string, storage: StorageLike | null = defaultStorage()): MotionClip | null {
  if (!storage || !exerciseId) return null;
  try {
    const raw = storage.getItem(strengthMotionStorageKey(exerciseId));
    if (!raw) return null;
    return parseMotionClipJSON(raw);
  } catch {
    return null;
  }
}

/** 저장 성공 여부 (용량 초과·저장소 차단 시 false) */
export function saveStoredMotion(clip: MotionClip, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage || !clip.exerciseId) return false;
  try {
    storage.setItem(strengthMotionStorageKey(clip.exerciseId), serializeMotionClip(clip));
    return true;
  } catch {
    return false;
  }
}

export function removeStoredMotion(exerciseId: string, storage: StorageLike | null = defaultStorage()): void {
  if (!storage || !exerciseId) return;
  try {
    storage.removeItem(strengthMotionStorageKey(exerciseId));
  } catch {
    // ignore
  }
}

export function hasStoredMotion(exerciseId: string, storage: StorageLike | null = defaultStorage()): boolean {
  return Boolean(loadStoredMotion(exerciseId, storage));
}

/** 저장된 모션 exerciseId 목록 — JSON 이 깨졌거나 스키마를 통과하지 못한 값은 제외한다 */
export function listStoredMotionExerciseIds(storage: StorageLike | null = defaultStorage()): string[] {
  if (!storage) return [];
  const out: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(STRENGTH_MOTION_STORAGE_PREFIX)) continue;
      const raw = storage.getItem(key);
      const parsed = raw ? parseMotionClipJSON(raw) : null;
      if (!parsed) continue;
      const id = parsed.exerciseId || key.slice(STRENGTH_MOTION_STORAGE_PREFIX.length);
      if (id) out.push(id);
    }
  } catch {
    // ignore
  }
  return out.sort();
}
