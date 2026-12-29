import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StrengthMotionStudioLoader } from "@/components/strength-motion-studio-loader";
import { StrengthLibraryAdminOnlyNotice } from "@/components/strength-video-library";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { resolveStrengthLibraryAccess } from "@/lib/strength-library-access";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "3D 모션 스튜디오 · CrewOne",
  description: "보강운동 3D 모션 컨트롤러 — 관절 각도를 잡고 키프레임·루프 영상으로 저장하는 관리자 전용 스튜디오",
  robots: { index: false, follow: false },
};

/**
 * /strength/studio — 보강운동 3D 모션 에디터 MVP (관리자 전용)
 *  · 접근 정책은 /strength 보관함과 동일한 resolveStrengthLibraryAccess 를 그대로 재사용한다.
 *      - 비로그인 → /login?next=/strength/studio (vdot 레이아웃이라 실제 307 redirect)
 *      - 로그인·비관리자 → 「관리자 전용 메뉴예요.」 안내만 (에디터·3D 청크 비노출)
 *      - 플랫폼 총관리자(platform_role === "admin") → 3D 모션 스튜디오
 *  · QA 전용: Vercel production 이 아닌 환경에서는 ?preview=admin · ?preview=member 로
 *    실DB 세션 없이 관리자/일반 회원 화면을 결정론적으로 검증한다 (/strength 와 같은 방식).
 *  · ?exercise=<id> 로 보강운동 보관함 카드/모달의 「모션 편집」에서 바로 해당 운동을 연다.
 *  · 에디터 본체는 next/dynamic(..., { ssr:false }) 클라이언트 전용 — three.js 번들 분리.
 */
export default async function StrengthMotionStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; exercise?: string }>;
}) {
  const sp = await searchParams;
  const requested = typeof sp.exercise === "string" ? sp.exercise : "";
  const initialExerciseId = /^[a-z0-9_-]{1,64}$/i.test(requested) ? requested : "bird-dog";

  // CI·로컬 QA 전용 미리보기 — Vercel production 에서는 무시한다
  const preview = process.env.VERCEL_ENV === "production" ? null : sp.preview;
  if (preview === "admin") {
    return <StrengthMotionStudioLoader initialExerciseId={initialExerciseId} />;
  }
  if (preview === "member") {
    return <StrengthLibraryAdminOnlyNotice />;
  }

  const session = await getSession();
  const access = resolveStrengthLibraryAccess({
    hasSession: Boolean(session),
    isPlatformAdmin: isPlatformAdmin(session?.member),
  });
  if (access === "login" || !session) redirect("/login?next=/strength/studio");
  if (access === "member") return <StrengthLibraryAdminOnlyNotice />;

  return <StrengthMotionStudioLoader initialExerciseId={initialExerciseId} />;
}
