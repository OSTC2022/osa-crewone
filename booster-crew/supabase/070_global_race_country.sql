-- =============================================================================
-- 070_global_race_country.sql
-- 🌏 국가별(지구본 선택 지역별) 대회 일정 — 지역 필터용 국가 코드 + 접수 플랫폼 표시명 (nullable)
--
--  · 이 파일은 "선택" 마이그레이션 초안이다. 운영 DB 에 자동 적용하지 않는다(사람 승인 후 실행).
--  · 적용하지 않아도 앱은 100% 그대로 동작한다:
--      - lib/shared-marathon-data.ts 는 select("*") 로 읽고 country 가 없으면(undefined) "KR" 로 간주한다.
--      - source_platform 이 없으면 배지가 표시되지 않는다.
--      - 이 파일이 없을 때 쓰기(insert/update) 코드는 country·source_platform 컬럼을 건드리지 않는다.
--  · 적용하면 추가로 열리는 것:
--      1) crew_shared_marathons.country (KR·SG·MY·PH) 로 지구본에서 고른 지역의 대회만 기본 표시.
--      2) crew_shared_marathons.source_platform (Race Roster · JustRunLah Connect · Howei …) 카드 배지 표시.
--      3) (country, event_date) 인덱스로 국가별 일정 조회 가속.
--  · 재실행 안전(idempotent) — Supabase SQL Editor / Management API 에서 실행.
-- =============================================================================

-- 1) 컬럼 2개 (nullable) — 기존 행은 NULL
alter table public.crew_shared_marathons add column if not exists country text;
alter table public.crew_shared_marathons add column if not exists source_platform text;

alter table public.crew_shared_marathons drop constraint if exists crew_shared_marathons_country_check;
alter table public.crew_shared_marathons add constraint crew_shared_marathons_country_check
  check (country is null or country in ('KR', 'SG', 'MY', 'PH'));

comment on column public.crew_shared_marathons.country is
  '지역(지구본) 필터용 국가 코드(KR·SG·MY·PH) — NULL 은 레거시(KR 로 간주). lib/shared-marathon-country.ts normalizeSharedMarathonCountry 가 NULL·미지값을 KR 로 읽는다';
comment on column public.crew_shared_marathons.source_platform is
  '접수/일정 출처 플랫폼 표시명(예: Race Roster, JustRunLah Connect, RaceXasia, JomRun, Howei, CheckPointSpot, RUNRIO) — 카드의 "via {platform}" 배지에 표시. NULL 이면 배지 없음';

-- 2) 기존 KR 행 백필 — 해외·기타(레거시)는 NULL 유지 (코드에서 country ?? "KR" 로 기존 화면 유지)
update public.crew_shared_marathons
   set country = 'KR'
 where country is null
   and coalesce(region, '') not in ('해외', '기타');

-- 3) 국가별 일정 조회용 인덱스
create index if not exists crew_shared_marathons_country_date_idx
  on public.crew_shared_marathons (country, event_date);

notify pgrst, 'reload schema';
