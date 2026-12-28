-- =============================================================================
-- 065_assigned_training_plan_seen.sql
-- 크루원 「오늘의 훈련」 헤더 아이콘 알림 — 읽음(확인) 방식으로 전환
--
--   1) assigned_training_plans 확장 (기존 행 호환 · NULL 허용)
--      · member_seen_at   — 회원이 마지막으로 아이콘/페이지를 확인한 시각
--      · member_seen_date — 회원이 마지막으로 확인한 KST 날짜(YYYY-MM-DD)
--      · last_notified_at — 회원에게 알릴 실제 변경(신규 배정 · 코치 스케줄/근력 수정 ·
--                           다음 주차 공개 등)이 일어난 시각.
--                           회원 본인이 완료 체크(completed_dates)를 바꿀 때는 갱신하지 않는다.
--   2) 기존 행은 last_notified_at = COALESCE(updated_at, created_at) 로 채움
--      → 이미 배정된 기존 회원도 최초 1회 불 ON → 눌러서 보면 OFF
--   3) RLS·권한은 062 그대로(앱 서버 service role 전용)
--   4) 재실행 안전(idempotent) · 기존 데이터 보존
-- =============================================================================

ALTER TABLE public.assigned_training_plans
  ADD COLUMN IF NOT EXISTS member_seen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS member_seen_date DATE,
  ADD COLUMN IF NOT EXISTS last_notified_at TIMESTAMPTZ;

-- 기존 배정 행: 마지막으로 바뀐 시각을 '알림 시각'으로 1회 채워 최초 1회 불이 켜지게 한다
UPDATE public.assigned_training_plans
  SET last_notified_at = COALESCE(updated_at, created_at)
  WHERE last_notified_at IS NULL;

COMMENT ON COLUMN public.assigned_training_plans.member_seen_at IS
  '회원이 헤더 「오늘의 훈련」 아이콘 또는 /my-plan 을 마지막으로 확인(읽음)한 시각';
COMMENT ON COLUMN public.assigned_training_plans.member_seen_date IS
  '회원이 마지막으로 확인(읽음)한 KST 날짜(YYYY-MM-DD) — 오늘 날짜와 다르면 새 날짜 알림 불 ON';
COMMENT ON COLUMN public.assigned_training_plans.last_notified_at IS
  '회원에게 알릴 실제 변경(신규 배정·코치 수정·다음 주차 공개)이 일어난 시각 — member_seen_at 보다 나중이면 불 ON. 회원 완료 체크(completed_dates) 변경으로는 갱신하지 않음';

NOTIFY pgrst, 'reload schema';
