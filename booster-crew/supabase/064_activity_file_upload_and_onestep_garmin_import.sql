-- =============================================================================
-- 064_activity_file_upload_and_onestep_garmin_import.sql
--  ① .FIT / .GPX 파일 업로드 기록 — crew_mileage_logs.source / verification_status 확장
--     · source += 'file_upload'            (파일에서 직접 올린 기록)
--     · verification_status += 'file_verified'
--     · external_id = 'file:<memberId>:<sha256>' (같은 파일 재업로드 차단, source 와 함께 UNIQUE 인덱스 사용)
--  ② 원스텝(OneStep-Coach) 가민 기록 → 크루원 1회 동기화는 source='garmin' · garmin_summary_id 그대로 적재
--     (기존 crew_mileage_logs_garmin_summary_uidx 로 중복 방지 — 스키마 변경 없음)
--
--  · 기존 데이터 무손상 / 재실행 안전(idempotent)
-- =============================================================================

ALTER TABLE public.crew_mileage_logs DROP CONSTRAINT IF EXISTS crew_mileage_logs_source_check;
ALTER TABLE public.crew_mileage_logs
  ADD CONSTRAINT crew_mileage_logs_source_check
  CHECK (source IN ('garmin', 'manual', 'suunto', 'coros', 'file_upload'));

ALTER TABLE public.crew_mileage_logs DROP CONSTRAINT IF EXISTS crew_mileage_logs_verification_status_check;
ALTER TABLE public.crew_mileage_logs
  ADD CONSTRAINT crew_mileage_logs_verification_status_check
  CHECK (verification_status IN ('garmin_verified', 'manual', 'suunto_verified', 'coros_verified', 'file_verified'));

COMMENT ON COLUMN public.crew_mileage_logs.external_id
  IS '외부 연동 기록 고유 id — 순토는 workoutKey, 코로스는 labelId, 파일 업로드는 file:<memberId>:<sha256> (source 와 함께 UNIQUE)';
COMMENT ON COLUMN public.crew_mileage_logs.source
  IS '기록 출처 — garmin | manual | suunto | coros | file_upload(.FIT/.GPX 파일 업로드)';

NOTIFY pgrst, 'reload schema';
