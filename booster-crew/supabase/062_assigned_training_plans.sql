-- =============================================================================
-- 062_assigned_training_plans.sql
-- 크루원 「회원 배정 맞춤 훈련」 — 관리자가 회원에게 배정한 훈련 스케줄
--
--   1) assigned_training_plans
--      · title            — 예: "풀 마라톤 3:30:00 (26주)"
--      · goal_event       — 목표 종목 키(full | half | 10k | 5k)
--      · goal_time_sec    — 목표 기록(초)
--      · weeks            — 주수
--      · start_date       — 시작일 (KST, YYYY-MM-DD)
--      · race_date        — 대회일 = 플랜 마지막 날 (KST, YYYY-MM-DD)
--      · plan_json        — 생성된 스케줄 전체(TrainingPlan JSON — 주간·일간·페이스·코칭)
--      · completed_dates  — 회원이 완료 체크한 날짜 목록 JSONB 배열(["YYYY-MM-DD", ...])
--      · status           — 'active' | 'paused' | 'archived' (기본 active)
--      · 자동 만료: KST 오늘 > race_date 이면 회원 화면·회원 API 에서 100% 숨김(서버 필터).
--                   관리자 /pace/planner 목록에서는 「종료됨(만료)」 배지로 기록 확인·삭제 가능.
--   2) 회원당 status = 'active' 행은 최대 1건(보조 유니크 인덱스)
--      — 같은 회원에게 새 플랜을 배정하면 기존 active 플랜은 archived(보관)로 교체된다.
--   3) RLS 전면 차단(정책 없음) + anon/authenticated REVOKE → 앱 서버(service role)만 접근
--   4) 재실행 안전(idempotent) · 기존 테이블/데이터 변경 없음(새 테이블만 추가)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.assigned_training_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.crew_members(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES public.crew_members(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  goal_event TEXT,
  goal_time_sec INTEGER,
  weeks INTEGER,
  start_date DATE NOT NULL,
  race_date DATE NOT NULL,
  plan_json JSONB NOT NULL,
  completed_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT assigned_training_plans_title_check CHECK (char_length(btrim(title)) > 0),
  CONSTRAINT assigned_training_plans_status_check CHECK (status IN ('active', 'paused', 'archived')),
  CONSTRAINT assigned_training_plans_dates_check CHECK (race_date >= start_date),
  CONSTRAINT assigned_training_plans_weeks_check CHECK (weeks IS NULL OR weeks > 0),
  CONSTRAINT assigned_training_plans_completed_dates_check CHECK (jsonb_typeof(completed_dates) = 'array'),
  CONSTRAINT assigned_training_plans_plan_json_check CHECK (jsonb_typeof(plan_json) = 'object')
);

-- 회원 화면·회원 API: member_id + status='active' + race_date >= KST 오늘
CREATE INDEX IF NOT EXISTS assigned_training_plans_member_status_race_idx
  ON public.assigned_training_plans (member_id, status, race_date);

-- 관리자 목록(기간·상태 정렬)
CREATE INDEX IF NOT EXISTS assigned_training_plans_status_race_idx
  ON public.assigned_training_plans (status, race_date);

-- 회원당 활성(active) 플랜 1건 — 새 배정은 기존 active 를 archived 로 바꾼 뒤 넣는다
CREATE UNIQUE INDEX IF NOT EXISTS assigned_training_plans_one_active_per_member_idx
  ON public.assigned_training_plans (member_id)
  WHERE status = 'active';

CREATE OR REPLACE FUNCTION public.assigned_training_plans_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.title := btrim(NEW.title);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS assigned_training_plans_before_write ON public.assigned_training_plans;
CREATE TRIGGER assigned_training_plans_before_write
  BEFORE INSERT OR UPDATE ON public.assigned_training_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.assigned_training_plans_before_write();

ALTER TABLE public.assigned_training_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assigned_training_plans FROM anon, authenticated;

COMMENT ON TABLE public.assigned_training_plans IS
  '크루원 회원 배정 맞춤 훈련 — 관리자가 회원에게 배정한 훈련 스케줄. race_date(KST) < 오늘 또는 status <> active 이면 회원 화면·API 에서 자동 숨김';
COMMENT ON COLUMN public.assigned_training_plans.assigned_by IS
  '배정한 관리자(crew_members.id) — 관리자 삭제 시 NULL';
COMMENT ON COLUMN public.assigned_training_plans.race_date IS
  '대회일 = 플랜 마지막 날(KST). 다음 날(race_date < 오늘)부터 회원 화면·회원 API 응답에서 100% 자동 숨김';
COMMENT ON COLUMN public.assigned_training_plans.plan_json IS
  'lib/training-planner.ts buildTrainingPlan() 결과(TrainingPlan JSON) — 주간·일간 스케줄·페이스·심박·코칭 가이드';
COMMENT ON COLUMN public.assigned_training_plans.completed_dates IS
  '회원이 완료 체크한 날짜(YYYY-MM-DD, KST) JSONB 배열 — start_date ~ race_date 범위만 유효';
COMMENT ON COLUMN public.assigned_training_plans.status IS
  'active = 활성 / paused = 관리자 중지 / archived = 보관(새 배정으로 교체됨)';

NOTIFY pgrst, 'reload schema';
