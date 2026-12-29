/**
 * 크루원 「근력·보강 실사 루프 영상」 — 1차 7종 + 2차 10종 + 3차 8종 = 25종
 *
 *  · public/strength/videos/{id}.mp4  — 5초 · 무음(-an) · H.264 Main yuv420p · 1138×640 · 24fps · +faststart · 110~230KB
 *  · public/strength/videos/{id}.webp — 중간 프레임 포스터 (640×360) — 로딩 전 0.1초에 깔끔하게 표시
 *  · 여기 등록된 운동만 자세 가이드 모달에서 실사 MP4 를 무한 루프 재생한다.
 *    등록되지 않은 운동(4차 제작분)은 기존 슬레이트+블루 플랫 일러스트(2~3컷 스톱모션)로 자연스럽게 폴백한다.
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
  // 1차 배치 (7종)
  "calf-raise-straight", // 양발 카프레이즈 (기존 완성본 재사용)
  "squat", // 스쿼트
  "split-squat", // 스플릿 스쿼트
  "dead-bug", // 데드버그
  "clamshell", // 클램쉘
  "bird-dog", // 버드독
  "hip-circle", // 힙 써클 (팔꿈치 지지 두 다리 원 그리기)
  // 2차 배치 (10종) — 신규 3종 + 스트레칭·회복 7종
  "seated-calf-raise", // 시티드 카프레이즈 (신규)
  "single-leg-hip-thrust", // 한발 힙쓰러스트 (신규)
  "rotational-back-extension", // 백익스텐션 (좌우 회전) (신규)
  "pigeon-stretch", // 비둘기 엉덩이 스트레칭
  "hamstring-stretch", // 햄스트링 스트레칭
  "calf-stretch-wall", // 종아리 벽 스트레칭
  "quad-stretch", // 앞허벅지 스트레칭
  "knee-hug-stretch", // 무릎 가슴으로 당기기
  "foam-roller-thigh", // 폼롤러 허벅지 풀기
  "recovery-breathing", // 회복 호흡
  // 3차 배치 (8종) — 하체 6종 + 발목 2종
  "step-down", // 스텝다운 (계단 한 발 내려가기)
  "lunge", // 런지
  "reverse-lunge", // 리버스 런지
  "bulgarian-split-squat", // 의자에 뒷발 올린 스플릿 스쿼트
  "glute-bridge", // 글루트 브릿지
  "wall-sit", // 월싯
  "calf-raise-bent", // 계단 카프레이즈 (무릎 살짝 굽힌)
  "single-leg-calf-raise", // 한 발 카프레이즈
] as const;

export const STRENGTH_VIDEO_ASSETS: Record<string, StrengthVideoAsset> = Object.fromEntries(
  VIDEO_IDS.map((id) => [id, { src: `/strength/videos/${id}.mp4`, poster: `/strength/videos/${id}.webp` }]),
);

/** 실사 영상 등록 운동 id 목록 (1차 7종 + 2차 10종 + 3차 8종 = 25종) */
export const STRENGTH_VIDEO_IDS: string[] = [...VIDEO_IDS];

export function getStrengthVideoAsset(exerciseId: string | null | undefined): StrengthVideoAsset | null {
  if (!exerciseId) return null;
  return STRENGTH_VIDEO_ASSETS[exerciseId] ?? null;
}

export function hasStrengthVideo(exerciseId: string | null | undefined): boolean {
  return Boolean(getStrengthVideoAsset(exerciseId));
}
