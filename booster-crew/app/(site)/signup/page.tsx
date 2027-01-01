import { redirect } from "next/navigation";

import { buildSignupRedirectUrl } from "@/lib/signup-redirect";

export const dynamic = "force-dynamic";

/**
 * /signup → /login?tab=signup (라우트 부재로 404 가 뜨던 주소를 가입 탭으로 연결)
 *  · 기존 /login?tab=signup 링크·?country= 딥링크·초대 코드(?code=)는 그대로 두고
 *    /signup 으로 들어온 주소만 같은 가입 화면으로 보낸다.
 *  · 나머지 쿼리(?country=SG · ?code= · ?next= 등)는 유지한다.
 */
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(buildSignupRedirectUrl(await searchParams));
}
