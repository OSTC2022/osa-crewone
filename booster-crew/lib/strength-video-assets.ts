/**
 * 크루원 「근력·보강 실사 루프 영상」 1차 배치 (7종)
 *
 *  · public/strength/videos/{id}.mp4  — 5초 · 무음(-an) · H.264 yuv420p · 640×360 · +faststart · 135~225KB
 *  · public/strength/videos/{id}.webp — 중간 프레임 포스터 (640×360) — 로딩 전 0.1초에 깔끔하게 표시
 *  · 여기 등록된 운동만 자세 가이드 모달에서 실사 MP4 를 무한 루프 재생한다.
 *    등록되지 않은 운동(2차 이후 제작분)은 기존 슬레이트+블루 플랫 일러스트(2~3컷 스톱모션)로 자연스럽게 폴백한다.
 *
 *  순수 모듈 — 서버·클라이언트·단위 테스트 공용.
 */

export type StrengthVideoAsset = {
  /** /strength/videos/{id}.mp4 */
  src: string;
  /** /strength/videos/{id}.webp — <video poster> */
  poster: string;
};

const VIDEO_IDS = [
  "calf-raise-straight", // 양발 카프레이즈 (기존 완성본 재사용)
  "squat", // 스쿼트 (신규)
  "split-squat", // 스플릿 스쿼트 (신규)
  "dead-bug", // 데드버그
  "clamshell", // 클램쉘
  "bird-dog", // 버드독
  "hip-circle", // 힙 서클
] as const;

export const STRENGTH_VIDEO_ASSETS: Record<string, StrengthVideoAsset> = Object.fromEntries(
  VIDEO_IDS.map((id) => [id, { src: `/strength/videos/${id}.mp4`, poster: `/strength/videos/${id}.webp` }]),
);

/** 1차 배치 실사 영상 운동 id 목록 */
export const STRENGTH_VIDEO_IDS: string[] = [...VIDEO_IDS];

export function getStrengthVideoAsset(exerciseId: string | null | undefined): StrengthVideoAsset | null {
  if (!exerciseId) return null;
  return STRENGTH_VIDEO_ASSETS[exerciseId] ?? null;
}

export function hasStrengthVideo(exerciseId: string | null | undefined): boolean {
  return Boolean(getStrengthVideoAsset(exerciseId));
}
