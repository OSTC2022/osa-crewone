/**
 * 크루원 「근력·보강 실사 루프 영상」 — 1차 7종 + 2차 10종 + 3차 8종 + 4차 8종 + 5차 16종(웨이트) + 6차 8종(맨몸·코어) + 7차 10종 + 8차 26종(맨몸·밴드·덤벨) + 9차 7종(맨몸·밴드·덤벨) = 100종 (전량)
 *
 *  · public/strength/videos/{id}.mp4  — 종목별 5~8초(동작 가동범위에 맞춘 길이) · 무음(-an) · H.264 Main yuv420p · 1138×640 · 24fps · +faststart · 110~330KB
 *  · public/strength/videos/{id}.webp — 중간 프레임 포스터 (640×360) — 로딩 전 0.1초에 깔끔하게 표시
 *  · 라이브러리 100종 전부가 실사 MP4 — 자세 가이드 모달에서 무한 루프 재생한다.
 *    (3컷 폴백 프레임은 영상 로딩 전·실패 시 폴백으로만 남아 있다.)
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
  "recovery-breathing", // 복식호흡 연습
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
  // 5차 배치 (16종) — 웨이트 보강: 하체 12종 + 발목·종아리 1종 + 코어·밸런스 3종
  "goblet-squat", // 고블릿 스쿼트
  "dumbbell-romanian-deadlift", // 덤벨 루마니안 데드리프트
  "single-leg-dumbbell-rdl", // 한 발 덤벨 데드리프트
  "dumbbell-reverse-lunge", // 덤벨 리버스 런지
  "dumbbell-step-up", // 덤벨 스텝업
  "dumbbell-split-squat", // 덤벨 스플릿 스쿼트
  "barbell-back-squat", // 바벨 백 스쿼트
  "barbell-hip-thrust", // 바벨 힙 쓰러스트
  "kettlebell-swing", // 케틀벨 스윙
  "kettlebell-sumo-squat", // 케틀벨 스모 스쿼트
  "leg-press", // 레그 프레스
  "seated-leg-curl", // 시티드 레그 컬
  "weighted-seated-calf-raise", // 중량 시티드 카프레이즈
  "dumbbell-russian-twist", // 덤벨 러시안 트위스트
  "cable-pallof-press", // 케이블 팔로프 프레스
  "dumbbell-farmer-carry", // 덤벨 파머스 홀드·스텝
  // 6차 배치 (8종) — 맨몸 하체 4종 + 코어 2종 + 워밍업 1종 + 스트레칭 1종
  "sit-to-stand", // 의자 앉았다 일어나기 (박스 스쿼트)
  "kettlebell-deadlift", // 케틀벨 데드리프트
  "single-leg-glute-bridge", // 한 발 글루트 브릿지
  "donkey-kick", // 네발기기 다리 들기 (도니키 킥)
  "hollow-body-hold", // 할로우 바디 홀드
  "mountain-climber", // 마운틴 클라이머
  "inchworm", // 인치웜
  "kneeling-hip-flexor-stretch", // 무릎 꿇고 고관절 스트레칭
  // 7차 배치 (10종) — 하체 3종 + 발목·종아리 3종 + 워밍업 1종 + 스트레칭·회복 3종
  "frog-pump", // 개구리 펌프 (발바닥 붙여 엉덩이 들기)
  "glute-bridge-march", // 브릿지 마치 (브릿지에서 발 번갈아 들기)
  "bodyweight-step-up", // 맨몸 박스 스텝업
  "tibialis-raise", // 정강이 앞 들기 (발끝 들기)
  "heel-drop-eccentric", // 천천히 내려가는 카프레이즈 (편심)
  "single-leg-balance", // 한 발 서서 균형 잡기
  "cat-cow", // 고양이-소 스트레칭 (등 굽히고 펴기)
  "figure-four-stretch", // 누워서 4자 엉덩이 스트레칭
  "child-pose", // 차일드 포즈 (아이 자세)
  "foam-roller-calf", // 폼롤러 종아리 풀기
  // 8차 배치 (26종) — 하체 7종 + 발목·종아리 2종 + 코어 8종 + 워밍업 6종 + 스트레칭·회복 3종
  "box-squat-touch", // 터치 앤 고 박스 스쿼트
  "squat-jump", // 스쿼트 점프
  "curtsy-lunge", // 뒤로 교차 내딛는 런지 (커시 런지)
  "lateral-lunge", // 옆으로 내딛는 런지 (사이드 런지)
  "band-lateral-walk", // 밴드 옆걸음 (몬스터 워크)
  "single-leg-hip-hinge", // 한 발 맨몸 힙 힌지
  "hip-airplane", // 힙 에어플레인 (한 발로 골반 회전)
  "heel-walk", // 뒤꿈치로 걷기
  "toe-walk", // 발끝으로 걷기
  "side-plank-hip-dip", // 사이드 플랭크 힙 딥
  "superman", // 슈퍼맨 (엎드려 팔다리 들기)
  "plank-up-down", // 플랭크 업다운
  "reverse-crunch", // 리버스 크런치
  "bicycle-crunch", // 바이시클 크런치
  "side-lying-leg-lift", // 옆으로 누워 다리 들기
  "suitcase-carry", // 한 손 무게 들고 걷기 (수트케이스 캐리)
  "dumbbell-side-bend", // 덤벨 옆구리 굽히기
  "worlds-greatest-stretch", // 월즈 그레이티스트 스트레칭
  "knee-hug-walk", // 무릎 안아 올리며 걷기
  "butt-kick", // 뒤꿈치로 엉덩이 차며 걷기
  "arm-circle", // 팔 돌리기
  "leg-cradle", // 다리 안아 흔들기 (레그 크래들)
  "toy-soldier", // 토이 솔저 (앞차기 걷기)
  "butterfly-stretch", // 나비 스트레칭 (안쪽 허벅지)
  "foot-ball-roll", // 골프볼로 발바닥 풀기
  "supine-twist", // 누워서 허리 비틀기
  // 9차 배치 (7종) — 하체 1종 + 발목·발바닥 4종 + 코어 2종 → 100종 완주
  "dumbbell-bulgarian-split-squat", // 덤벨 불가리안 스플릿 스쿼트
  "ankle-rock-dorsiflexion", // 무릎 벽으로 (발목 앞쪽 가동성)
  "copenhagen-plank", // 코펜하겐 플랭크
  "short-foot", // 발 아치 만들기 (숏 풋)
  "band-ankle-eversion", // 밴드로 발목 바깥으로 돌리기
  "toe-lift", // 엄지발가락만 들기
  "bear-crawl", // 베어 크롤 (무릎 띄우고 네발 걷기)
] as const;

export const STRENGTH_VIDEO_ASSETS: Record<string, StrengthVideoAsset> = Object.fromEntries(
  VIDEO_IDS.map((id) => [id, { src: `/strength/videos/${id}.mp4`, poster: `/strength/videos/${id}.webp` }]),
);

/** 실사 영상 등록 운동 id 목록 (1차 7 + 2차 10 + 3차 8 + 4차 8 + 5차 웨이트 16 + 6차 8 + 7차 10 + 8차 26 + 9차 7 = 100종) */
export const STRENGTH_VIDEO_IDS: string[] = [...VIDEO_IDS];

export function getStrengthVideoAsset(exerciseId: string | null | undefined): StrengthVideoAsset | null {
  if (!exerciseId) return null;
  return STRENGTH_VIDEO_ASSETS[exerciseId] ?? null;
}

export function hasStrengthVideo(exerciseId: string | null | undefined): boolean {
  return Boolean(getStrengthVideoAsset(exerciseId));
}
