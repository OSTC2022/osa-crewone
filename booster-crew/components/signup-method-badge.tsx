import type { QuickSignupMethod } from "@/lib/admin-quick-access";

/**
 * 가입 수단 배지 — 운영자 콘솔(총회원 목록·회원 상세)과 /admin(전체 회원 통합 조회)이 함께 쓴다.
 *  · 카카오 · 구글 · 네이버 · 일반 — 작고 깔끔한 연한 색 배지(기존 역할·상태 배지와 같은 톤)
 *  · 상세 문구(일반(아이디·이메일) 등)는 배지가 아니라 가입 수단 필드에서 쓴다.
 */

const SIGNUP_METHOD_TONE: Record<string, string> = {
  kakao: "bg-amber-50 text-amber-800",
  google: "bg-blue-50 text-blue-700",
  naver: "bg-emerald-50 text-emerald-700",
  general: "bg-slate-100 text-slate-600",
};

export function signupMethodTone(key: string): string {
  return SIGNUP_METHOD_TONE[key] ?? "bg-sky-50 text-sky-700";
}

export function SignupMethodBadge({ method }: { method: QuickSignupMethod }) {
  return (
    <span
      data-signup-method={method.key}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] leading-4 font-bold ${signupMethodTone(method.key)}`}
    >
      {method.badge}
    </span>
  );
}

export function SignupMethodBadges({ methods }: { methods?: QuickSignupMethod[] | null }) {
  const list = methods ?? [];
  if (list.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-field="signup-method">
      {list.map((method) => (
        <SignupMethodBadge key={method.key} method={method} />
      ))}
    </span>
  );
}
