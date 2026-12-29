/**
 * 크루원 「근력·보강 실사 루프 영상」 — 1차 7종 + 2차 10종 + 3차 8종 + 4차 8종 = 33종 (전량)
 *
 *  · public/strength/videos/{id}.mp4  — 5초 · 무음(-an) · H.264 Main yuv420p · 1138×640 · 24fps · +faststart · 110~230KB
 *  · public/strength/videos/{id}.webp — 중간 프레임 포스터 (640×360) — 로딩 전 0.1초에 깔끔하게 표시
 *  · 라이브러리 33종 전부가 실사 MP4 — 자세 가이드 모달에서 무한 루프 재생한다.
 *    (일러스트 3컷 프레임은 영상 로딩 전·실패 시 폴백으로만 남아 있다.)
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
  // 4차 배치 (8종) — 발목·발바닥 2종 + 코어 3종 + 워밍업 3종
  "towel-toe-curl", // 발가락 수건 집기
  "pogo-hop", // 발바닥 탄성 점프 (고급)
  "side-plank", // 사이드 플랭크 (옆으로 버티기)
  "plank", // 플랭크 (팔꿈치로 바닥 버티기)
  "shoulder-tap-plank", // 플랭크 어깨 터치
  "leg-swing", // 레그 스윙 (다리 앞뒤로 흔들기)
  "ankle-circle", // 발목 돌리기
  "high-knees", // 제자리 무릎 들기
] as const;

export const STRENGTH_VIDEO_ASSETS: Record<string, StrengthVideoAsset> = Object.fromEntries(
  VIDEO_IDS.map((id) => [id, { src: `/strength/videos/${id}.mp4`, poster: `/strength/videos/${id}.webp` }]),
);

/** 실사 영상 등록 운동 id 목록 (1차 7종 + 2차 10종 + 3차 8종 + 4차 8종 = 33종) */
export const STRENGTH_VIDEO_IDS: string[] = [...VIDEO_IDS];

export function getStrengthVideoAsset(exerciseId: string | null | undefined): StrengthVideoAsset | null {
  if (!exerciseId) return null;
  return STRENGTH_VIDEO_ASSETS[exerciseId] ?? null;
}

export function hasStrengthVideo(exerciseId: string | null | undefined): boolean {
  return Boolean(getStrengthVideoAsset(exerciseId));
}
