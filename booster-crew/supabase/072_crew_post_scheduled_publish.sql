-- =============================================================================
-- 072_crew_post_scheduled_publish.sql
-- ⏰ 크루방 공지·게시물 예약 발행 — crew_posts.scheduled_at (nullable timestamptz)
--
--  · 이 파일은 "선택" 마이그레이션 초안이다. 운영 DB 에 자동 적용하지 않는다(사람 승인 후 실행).
--  · 적용하지 않아도 앱은 100% 그대로 동작한다(안전 폴백):
--      - lib/room-schedule-server.ts 가 scheduled_at 컬럼 존재를 프로세스당 1회 probe(select scheduled_at limit 1).
--      - 컬럼이 없으면(42703 · PGRST204 · PGRST205) 즉시 일반 모드로 폴백 — 기존 목록·글쓰기는 scheduled_at 을 쓰지 않는다.
--      - 예약 발행을 시도하면 500 대신 "지금은 예약 발행을 사용할 수 없습니다" 안내를 돌려준다.
--  · 적용하면 추가로 열리는 것:
--      1) 크루장·운영진이 글 작성·수정 시 예약 발행 일시(KST → UTC ISO) 저장.
--      2) 목록·상세 조회는 서버에서 `scheduled_at IS NULL OR scheduled_at <= now()` 만 일반 크루원에게 노출
--         (예약 시각이 지나면 별도 cron 없이 그 즉시 자동 공개).
--      3) 크루장·운영진은 예약 중인 글을 `⏰ 예약됨 · 1월 5일 (화) 09:00` 배지로 보고 수정·즉시 발행·삭제할 수 있다.
--  · 재실행 안전(idempotent) — Supabase SQL Editor / Management API 에서 실행.
--  · 기존 행은 scheduled_at NULL = 즉시 공개(기존과 동일).
-- =============================================================================

-- 1) 예약 발행 시각 (nullable) — NULL 이면 즉시 공개(기존 글 전부 해당)
alter table public.crew_posts add column if not exists scheduled_at timestamptz;

comment on column public.crew_posts.scheduled_at is
  '예약 발행 시각(UTC) — NULL 이면 즉시 공개. scheduled_at <= now() 가 되면 일반 크루원에게 자동 노출된다. lib/room-schedule.ts isScheduledPostPending 참고';

-- 2) 예약 대기 글 조회·정렬용 부분 인덱스
create index if not exists idx_crew_posts_scheduled_at
  on public.crew_posts (scheduled_at)
  where scheduled_at is not null;

notify pgrst, 'reload schema';
