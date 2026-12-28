-- =============================================================================
-- 066_crew_memberships_limit_approved_only.sql
-- 크루원(CrewOne) — 최대 2개 크루 제한 트리거를 「실제 가입(승인)된 크루」 기준으로 수정
--
--   · 기존(040): crew_memberships INSERT 시 join_status 와 무관하게 전체 행 수 >= 2 → CREW_LIMIT_REACHED
--   · 변경      : join_status = 'approved' 인 행만 카운트한다
--                  - pending(승인 대기) · rejected · left · 기타 상태는 세지 않는다
--                  - 자기 자신(NEW 행 / 같은 crew_id)은 세지 않는다
--                  - pending → approved 로 바뀌는 UPDATE 에서도 승인 크루가 2개를 넘지 않도록 검사
--   · 재실행 안전(idempotent)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.crew_memberships_enforce_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_count INTEGER;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.join_status, 'approved') = 'approved' THEN
      SELECT COUNT(*) INTO v_count
        FROM public.crew_memberships
       WHERE member_id = NEW.member_id
         AND join_status = 'approved'
         AND crew_id <> NEW.crew_id;
      IF v_count >= 2 THEN
        RAISE EXCEPTION 'CREW_LIMIT_REACHED';
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF COALESCE(NEW.join_status, 'approved') = 'approved'
       AND COALESCE(OLD.join_status, '') <> 'approved' THEN
      SELECT COUNT(*) INTO v_count
        FROM public.crew_memberships
       WHERE member_id = NEW.member_id
         AND join_status = 'approved'
         AND id <> NEW.id;
      IF v_count >= 2 THEN
        RAISE EXCEPTION 'CREW_LIMIT_REACHED';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS crew_memberships_limit_trg ON public.crew_memberships;
CREATE TRIGGER crew_memberships_limit_trg
  BEFORE INSERT OR UPDATE OF join_status ON public.crew_memberships
  FOR EACH ROW EXECUTE FUNCTION public.crew_memberships_enforce_limit();

NOTIFY pgrst, 'reload schema';
