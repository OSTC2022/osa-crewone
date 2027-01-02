-- =============================================================================
-- 071_crewless_personal_records.sql
--   무소속 회원(대항전 대표 크루 없음)도 개인 러닝 기록을 저장할 수 있게 한다.
--
--   ① crew_mileage_logs.crew_id NOT NULL 해제
--        · crew_id NULL  = 무소속 회원의 개인 기록 (가민 · .FIT/.GPX 파일 업로드 · 직접 입력)
--        · season_id/team_id 도 NULL — 어느 크루의 시즌·팀·랭킹 집계에도 섞이지 않는다.
--        · 크루 소속 회원의 기록은 기존처럼 대표 크루(crew_id 있음) 1곳에 적재된다 (변경 없음).
--   ② crew_garmin_connections.crew_id NOT NULL 해제
--        · 무소속 회원이 가민 OAuth 연동을 마치면 원스텝 가민 콜백이 crew_members.crew_id(NULL)를
--          그대로 넘겨 저장한다. 연동 상태·토큰은 member_id 기준으로 읽고 쓰므로 crew_id 는 NULL 이어도 된다.
--
--   · 기존 데이터 무손상 · 재실행 안전(idempotent) · 파괴적 변경 없음(NOT NULL 제약만 해제)
--   · FK(crews.id, ON DELETE CASCADE)는 그대로 유지된다 — NULL 은 FK 검사를 통과한다.
-- =============================================================================

ALTER TABLE public.crew_mileage_logs ALTER COLUMN crew_id DROP NOT NULL;
ALTER TABLE public.crew_garmin_connections ALTER COLUMN crew_id DROP NOT NULL;

COMMENT ON COLUMN public.crew_mileage_logs.crew_id IS
  '대항전 대표 크루 id — NULL 이면 무소속 회원의 개인 기록(어느 크루 집계에도 포함하지 않는다)';
COMMENT ON COLUMN public.crew_garmin_connections.crew_id IS
  '연동 당시 대표 크루 id — NULL 이면 무소속 회원의 개인 가민 연동(member_id 기준으로 동작)';

NOTIFY pgrst, 'reload schema';
