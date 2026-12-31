-- =============================================================================
-- 069_global_country_signup.sql
-- 🌐 크루원 지구본 국가 스위처 + 국가별 빠른 가입(SG · MY · PH) — 선택(nullable) 스키마 확장
--
--  · 이 파일은 "선택" 마이그레이션이다. 적용하지 않아도 KR 기존 가입/로그인과
--    SG·MY·PH 의 크루 없이 시작(solo) · 크루 코드로 가입 신청(join) 은 그대로 동작한다.
--    (phone 은 E.164 '+6591234567' 형식으로 기존 crew_members.phone TEXT 컬럼에 저장,
--     birth_date6 은 YYYY-MM-DD → YYMMDD 6자리, gender_digit 은 male→'1' · female→'2' · 미선택→NULL)
--
--  · 이 마이그레이션을 적용하면 추가로 열리는 것:
--     1) crew_members.country · time_zone 에 가입 국가/시간대를 기록한다(기존 행은 NULL).
--     2) crews.country · time_zone 컬럼 + 해외 지역(싱가포르·말레이시아·필리핀) 크루 개설 허용.
--        (기존 crews_region_check 는 한국 17개 시/도만 허용하므로 해외 지역명은 이 제약을 완화해야 저장된다)
--  · 재실행 안전(idempotent) — Supabase SQL Editor / Management API 에서 실행.
-- =============================================================================

-- 1) 회원 국가/시간대 (nullable — 기존 회원은 NULL = KR 로 간주)
alter table public.crew_members add column if not exists country text;
alter table public.crew_members add column if not exists time_zone text;

alter table public.crew_members drop constraint if exists crew_members_country_check;
alter table public.crew_members add constraint crew_members_country_check
  check (country is null or country in ('KR', 'SG', 'MY', 'PH'));

comment on column public.crew_members.country is '가입 국가 코드(KR·SG·MY·PH) — NULL 이면 KR';
comment on column public.crew_members.time_zone is '가입 시 선택한 IANA 시간대(예: Asia/Singapore) — NULL 이면 Asia/Seoul';

-- 2) 크루 국가/시간대 + 해외 지역명 허용
alter table public.crews add column if not exists country text;
alter table public.crews add column if not exists time_zone text;

alter table public.crews drop constraint if exists crews_country_check;
alter table public.crews add constraint crews_country_check
  check (country is null or country in ('KR', 'SG', 'MY', 'PH'));

alter table public.crews drop constraint if exists crews_region_check;
alter table public.crews add constraint crews_region_check
  check (
    region in (
      '서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시', '대전광역시', '울산광역시', '세종특별자치시',
      '경기도', '강원특별자치도', '충청북도', '충청남도', '전북특별자치도', '전라남도', '경상북도', '경상남도', '제주특별자치도'
    )
    or (
      country in ('SG', 'MY', 'PH')
      and char_length(region) between 2 and 60
    )
  );

comment on column public.crews.country is '크루 국가 코드(KR·SG·MY·PH) — NULL 이면 KR';
comment on column public.crews.time_zone is '크루 시간대(예: Asia/Singapore) — NULL 이면 Asia/Seoul';

create index if not exists crew_members_country_idx on public.crew_members (country) where country is not null;
create index if not exists crews_country_idx on public.crews (country) where country is not null;

notify pgrst, 'reload schema';
