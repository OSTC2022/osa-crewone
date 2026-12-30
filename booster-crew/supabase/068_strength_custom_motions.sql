-- =============================================================================
-- 068_strength_custom_motions.sql
-- 크루원 「3D 모션 스튜디오」 — 보강운동별 커스텀 3D 모션(관절 키프레임) 전용 테이블 (참고용 · 아직 미적용)
--
--   · 현재 저장은 이미 운영 중인 crew_site_settings(key = strength_motion_overrides) JSONB 로 이전했다
--     (lib/strength-motion-overrides.ts · /api/strength/motions · 자세 가이드 글 수정과 같은 방식 → 새 테이블 불필요).
--   · 이 SQL 은 모션이 수십~수백 종으로 늘어 별도 테이블·인덱스가 필요해질 때의 참고안으로만 커밋한다(이번 변경에서 적용 안 함).
--   · 추후 적용하면 MotionClip JSON(lib/strength-motion-types.ts)을 clip_json 에 그대로 보관한다:
--       { version:1, exerciseId, name, duration(2~10), interpolation(smooth|linear), prop,
--         keyframes:[{ id, time, label?, pose:{ joints:{ <17 관절>:[x,y,z] }, pelvisOffset:{height,foreAft} } }],
--         updatedAt }
--   · 운동 1종(exercise_id) = 모션 1개(UNIQUE) — 저장 시 덮어쓰기(upsert).
--   · RLS 전면 차단(정책 없음) + anon/authenticated REVOKE → 앱 서버(service role)만 접근 (062 와 동일).
--   · 재실행 안전(idempotent) · 기존 테이블/데이터 변경 없음(새 테이블만 추가).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.strength_custom_motions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exercise_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  clip_json JSONB NOT NULL,
  updated_by UUID REFERENCES public.crew_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT strength_custom_motions_exercise_id_check CHECK (char_length(btrim(exercise_id)) > 0),
  CONSTRAINT strength_custom_motions_clip_json_check CHECK (jsonb_typeof(clip_json) = 'object')
);

CREATE UNIQUE INDEX IF NOT EXISTS strength_custom_motions_exercise_uq
  ON public.strength_custom_motions (exercise_id);

CREATE INDEX IF NOT EXISTS strength_custom_motions_updated_at_idx
  ON public.strength_custom_motions (updated_at DESC);

COMMENT ON TABLE public.strength_custom_motions IS
  '크루원 3D 모션 스튜디오 — 보강운동별 관리자 커스텀 3D 모션(MotionClip JSON). MVP 는 localStorage, 서버 이관 시 사용';
COMMENT ON COLUMN public.strength_custom_motions.clip_json IS
  'MotionClip JSON (version 1 · 17개 관절 오일러 XYZ 도(degree) · pelvisOffset(m) · duration 2~10초 · keyframes)';

ALTER TABLE public.strength_custom_motions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.strength_custom_motions FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
