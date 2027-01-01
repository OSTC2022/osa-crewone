/**
 * /signup → /login?tab=signup 리다이렉트 대상 계산 (순수 함수 — React·Next 의존 없음)
 *
 *  · 가입 화면은 /login 의 [회원가입] 탭이다. 외부 링크·광고·직접 입력으로 /signup 에 들어와도
 *    404 대신 가입 탭으로 보낸다.
 *  · tab 은 항상 signup 으로 고정하고, ?country=SG · ?code=ABC123 · ?next=... 같은 나머지 쿼리는 그대로 유지한다.
 */
export function buildSignupRedirectUrl(
  searchParams: Record<string, string | string[] | undefined> | URLSearchParams | null | undefined,
): string {
  const params = new URLSearchParams();
  params.set("tab", "signup");
  if (searchParams instanceof URLSearchParams) {
    for (const [key, value] of searchParams.entries()) {
      if (key === "tab") continue;
      params.append(key, value);
    }
    return `/login?${params.toString()}`;
  }
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (key === "tab" || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else {
      params.set(key, value);
    }
  }
  return `/login?${params.toString()}`;
}
