-- =============================================================================
-- 063_weekly_adaptive_coaching.sql
-- 크루원 「주간 적응형 코칭 루프」 — 회원에게 1주씩 공개 + 주간 피드백·조정·발행
--
--   1) assigned_training_plans 확장
--      · delivery_mode       — 'weekly'(1주씩 공개, 기본) | 'full'(전체 한 번에 공개)
--      · released_until_week — 회원에게 공개된 마지막 주차(1-based, 기본 1)
--        → 회원 API·화면은 week > released_until_week 인 주차의 상세 days 를 응답에서 제외한다.
--      · 컬럼을 처음 추가할 때 이미 존재하던 배정 행은 예전처럼 전체 공개('full')로 유지(하위호환).
--
--   2) assigned_plan_week_reviews — 플랜 × 주차 1행 (UNIQUE plan_id, week_number)
--      · 회원 피드백(그 주차): member_condition good|normal|tired|pain, member_memo, member_submitted_at
--      · 코치 발행/조정(같은 주차): coach_note, adjustment_kind, adjusted_days_json(그 주차 7일 일정),
--        published_at, published_by
--      · 흐름: 회원이 N주차 컨디션 저장 → 코치가 N주차를 보고 N+1주차 행에 adjusted_days_json·coach_note
--              를 저장하며 published_at 기록 + released_until_week = N+1 로 올린다.
--
--   3) RLS 전면 차단(정책 없음) + anon/authenticated REVOKE → 앱 서버(service role)만 접근
--   4) 재실행 안전(idempotent) · 기존 데이터 보존
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'assigned_training_plans'
      AND column_name = 'delivery_mode'
  ) THEN
    ALTER TABLE public.assigned_training_plans
      ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT 'weekly',
      ADD COLUMN released_until_week INTEGER NOT NULL DEFAULT 1;

    -- 기존 배정 행은 이 기능 이전처럼 전체 공개 유지 (신규 배정만 기본 weekly)
    UPDATE public.assigned_training_plans
      SET delivery_mode = 'full',
          released_until_week = GREATEST(1, COALESCE(weeks, 1));
  ELSE
    ALTER TABLE public.assigned_training_plans
      ADD COLUMN IF NOT EXISTS delivery_mode TEXT NOT NULL DEFAULT 'weekly',
      ADD COLUMN IF NOT EXISTS released_until_week INTEGER NOT NULL DEFAULT 1;
  END IF;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'assigned_training_plans_delivery_mode_check'
  ) THEN
    ALTER TABLE public.assigned_training_plans
      ADD CONSTRAINT assigned_training_plans_delivery_mode_check
      CHECK (delivery_mode IN ('weekly', 'full'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'assigned_training_plans_released_until_week_check'
  ) THEN
    ALTER TABLE public.assigned_training_plans
      ADD CONSTRAINT assigned_training_plans_released_until_week_check
      CHECK (released_until_week >= 1);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.assigned_plan_week_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.assigned_training_plans(id) ON DELETE CASCADE,
  week_number INTEGER NOT NULL,
  member_condition TEXT,
  member_memo TEXT,
  member_submitted_at TIMESTAMPTZ,
  coach_note TEXT,
  adjustment_kind TEXT,
  adjusted_days_json JSONB,
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES public.crew_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT assigned_plan_week_reviews_week_check CHECK (week_number >= 1),
  CONSTRAINT assigned_plan_week_reviews_condition_check
    CHECK (member_condition IS NULL OR member_condition IN ('good', 'normal', 'tired', 'pain')),
  CONSTRAINT assigned_plan_week_reviews_adjustment_check
    CHECK (adjustment_kind IS NULL OR adjustment_kind IN ('keep', 'reduce_15', 'reduce_25_recovery', 'boost_5', 'custom')),
  CONSTRAINT assigned_plan_week_reviews_days_check
    CHECK (adjusted_days_json IS NULL OR jsonb_typeof(adjusted_days_json) = 'array')
);

CREATE UNIQUE INDEX IF NOT EXISTS assigned_plan_week_reviews_plan_week_idx
  ON public.assigned_plan_week_reviews (plan_id, week_number);

CREATE INDEX IF NOT EXISTS assigned_plan_week_reviews_plan_idx
  ON public.assigned_plan_week_reviews (plan_id);

CREATE OR REPLACE FUNCTION public.assigned_plan_week_reviews_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.member_memo IS NOT NULL THEN
    NEW.member_memo := NULLIF(btrim(NEW.member_memo), '');
  END IF;
  IF NEW.coach_note IS NOT NULL THEN
    NEW.coach_note := NULLIF(btrim(NEW.coach_note), '');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS assigned_plan_week_reviews_before_write ON public.assigned_plan_week_reviews;
CREATE TRIGGER assigned_plan_week_reviews_before_write
  BEFORE INSERT OR UPDATE ON public.assigned_plan_week_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.assigned_plan_week_reviews_before_write();

ALTER TABLE public.assigned_plan_week_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assigned_plan_week_reviews FROM anon, authenticated;

COMMENT ON COLUMN public.assigned_training_plans.delivery_mode IS
  'weekly = 회원에게 1주씩 공개(기본) / full = 전체 주차 한 번에 공개';
COMMENT ON COLUMN public.assigned_training_plans.released_until_week IS
  '회원에게 공개된 마지막 주차(1-based). weekly 모드에서 week > released_until_week 인 주차 상세는 회원 응답에서 제외';
COMMENT ON TABLE public.assigned_plan_week_reviews IS
  '크루원 주간 적응형 코칭 — 플랜×주차별 회원 컨디션/메모와 코치 발행(조정 일정·메모·발행시각)';
COMMENT ON COLUMN public.assigned_plan_week_reviews.member_condition IS
  '회원이 그 주차에 고른 컨디션: good | normal | tired | pain';
COMMENT ON COLUMN public.assigned_plan_week_reviews.adjustment_kind IS
  '코치 발행 시 조정 종류: keep | reduce_15 | reduce_25_recovery | boost_5 | custom';
COMMENT ON COLUMN public.assigned_plan_week_reviews.adjusted_days_json IS
  '해당 주차의 조정된 7일 일정(PlannerDay[]) — 있으면 회원 화면에서 원본 대신 사용';

NOTIFY pgrst, 'reload schema';
