-- =============================================================================
-- 067_shared_marathon_signup_crew_scope.sql
-- 크루원(CrewOne) — 공용 대회 '대회 일정' 참여 신청의 스코프(크루방 / 광장·무소속) 저장
--
--   1) crew_shared_marathon_signups.crew_id UUID NULL REFERENCES crews(id) ON DELETE CASCADE
--        · 값 있음 = 그 크루방(crew_id) 스코프 참여  · NULL = 광장(무소속) 참여
--   2) 기존 행 백필
--        · distances 끝의 스코프 토큰(@crew:<uuid> / @square)을 crew_id 로 옮긴다
--        · 토큰이 없는 기존 행은 신청 회원의 대표 크루(승인 is_primary → crew_members.crew_id)
--   3) distances 에서 스코프 토큰 제거 → 종목 목록만 남긴다
--   4) 유니크 재설계 — 같은 회원이 대회마다 크루별(또는 광장)로 한 번씩
--        · 기존 UNIQUE(event_id, member_id) 제거
--        · UNIQUE(event_id, member_id, crew_id) WHERE crew_id IS NOT NULL
--        · UNIQUE(event_id, member_id) WHERE crew_id IS NULL
--
--   · RLS·권한 변경 없음(기존 전면 차단 유지 — 앱 서버 service role 만 접근)
--   · 재실행 안전(idempotent)
--   · 적용 전에 앱이 이미 배포돼 있어도 무방하다 — 앱은 crew_id 컬럼 유무를 자동 감지해
--     없으면 distances 토큰 호환 모드, 있으면 crew_id 컬럼 모드로 동작한다.
-- =============================================================================

ALTER TABLE public.crew_shared_marathon_signups
  ADD COLUMN IF NOT EXISTS crew_id UUID REFERENCES public.crews(id) ON DELETE CASCADE;

COMMENT ON COLUMN public.crew_shared_marathon_signups.crew_id IS
  '참여 스코프 크루 id — NULL 이면 광장(무소속) 참여. 값이 있으면 그 크루방 참여자로만 집계된다';

-- 1) 스코프 토큰(@crew:<uuid>) → crew_id 백필 (존재하는 크루만)
UPDATE public.crew_shared_marathon_signups s
SET crew_id = c.id
FROM (
  SELECT id, (SELECT substring(d FROM 7) FROM unnest(distances) d WHERE d LIKE '@crew:%' LIMIT 1) AS crew_text
  FROM public.crew_shared_marathon_signups
) t
JOIN public.crews c ON c.id::text = t.crew_text
WHERE s.id = t.id
  AND t.crew_text IS NOT NULL
  AND s.crew_id IS NULL;

-- 2) 토큰이 전혀 없는 기존 행 → 신청 회원의 대표 크루(승인 is_primary 우선, 없으면 crew_members.crew_id)
UPDATE public.crew_shared_marathon_signups s
SET crew_id = primary_crew.crew_id
FROM (
  SELECT m.id AS member_id,
         COALESCE(
           (SELECT mbr.crew_id
              FROM public.crew_memberships mbr
             WHERE mbr.member_id = m.id
               AND mbr.join_status = 'approved'
               AND mbr.is_primary = true
             ORDER BY mbr.joined_at ASC
             LIMIT 1),
           m.crew_id
         ) AS crew_id
    FROM public.crew_members m
) primary_crew
WHERE s.member_id = primary_crew.member_id
  AND s.crew_id IS NULL
  AND primary_crew.crew_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM unnest(s.distances) d WHERE d LIKE '@%');

-- 3) distances 에서 스코프 토큰 제거
UPDATE public.crew_shared_marathon_signups
SET distances = ARRAY(SELECT d FROM unnest(distances) d WHERE d NOT LIKE '@%')
WHERE EXISTS (SELECT 1 FROM unnest(distances) d WHERE d LIKE '@%');

-- 4) 유니크 제약 재설계 (기존 UNIQUE(event_id, member_id) 제거 포함)
DO $$
DECLARE
  con record;
BEGIN
  FOR con IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.crew_shared_marathon_signups'::regclass
       AND c.contype = 'u'
  LOOP
    EXECUTE format('ALTER TABLE public.crew_shared_marathon_signups DROP CONSTRAINT IF EXISTS %I', con.conname);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS crew_shared_marathon_signups_crew_uq
  ON public.crew_shared_marathon_signups (event_id, member_id, crew_id)
  WHERE crew_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crew_shared_marathon_signups_square_uq
  ON public.crew_shared_marathon_signups (event_id, member_id)
  WHERE crew_id IS NULL;
CREATE INDEX IF NOT EXISTS crew_shared_marathon_signups_crew_event_idx
  ON public.crew_shared_marathon_signups (crew_id, event_id);

NOTIFY pgrst, 'reload schema';
