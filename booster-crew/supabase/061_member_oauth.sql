-- =============================================================================
-- 061_member_oauth.sql
-- 크루원(CrewOne) — 카카오·구글 소셜 회원가입 / 로그인 / 계정 연결
--
--   1) crew_member_oauth : 회원(crew_members) ↔ 소셜 계정(provider + provider_user_id) 연결
--      · provider          — 'kakao' | 'google'
--      · provider_user_id  — 카카오 회원번호(id) · 구글 sub (문자열)
--      · provider_email    — 소셜 계정에서 받은 이메일(없을 수 있음 — 카카오 이메일 미동의 계정)
--      · provider_nickname — 소셜 프로필 닉네임/이름(참고용 · 온보딩 프리필에만 사용)
--      · UNIQUE(provider, provider_user_id) — 한 소셜 계정은 크루원 1명에게만 연결
--   2) RLS 전면 차단(정책 없음) + anon/authenticated REVOKE → 앱 서버(service role)만 접근
--   3) 재실행 안전(idempotent) · 기존 회원·비밀번호·세션 데이터 변경 없음(새 테이블만 추가)
--
--   ※ 크루원은 Supabase Auth 가 아닌 자체 crew_session 쿠키 + crew_members 구조를 유지한다.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.crew_member_oauth (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.crew_members(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  provider_email TEXT,
  provider_nickname TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT crew_member_oauth_provider_check CHECK (provider IN ('kakao', 'google')),
  CONSTRAINT crew_member_oauth_provider_user_id_check CHECK (char_length(btrim(provider_user_id)) > 0),
  CONSTRAINT crew_member_oauth_provider_user_key UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS crew_member_oauth_member_idx
  ON public.crew_member_oauth (member_id, created_at DESC);

COMMENT ON TABLE public.crew_member_oauth IS '크루원 소셜 로그인 연결(카카오·구글) — provider + provider_user_id 유일';
COMMENT ON COLUMN public.crew_member_oauth.provider_user_id IS '카카오 회원번호(id) · 구글 sub';
COMMENT ON COLUMN public.crew_member_oauth.provider_email IS '소셜 계정 이메일(카카오는 미동의 계정이면 NULL)';

ALTER TABLE public.crew_member_oauth ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crew_member_oauth FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
