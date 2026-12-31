import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StrengthMotionStudioLoader } from "@/components/strength-motion-studio-loader";
import { StrengthLibraryAdminOnlyNotice } from "@/components/strength-video-library";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { previewMotionOverrides } from "@/lib/strength-motion-presets";
import { loadStrengthMotionOverrides } from "@/lib/strength-motion-overrides-server";
import { resolveStrengthLibraryAccess } from "@/lib/strength-library-access";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const st = getMessages(await getRequestLocale()).strength;
  return { title: st.studioMetaTitle, description: st.studioMetaDesc, robots: { index: false, follow: false } };
}

/**
 * /strength/studio — 보강운동 3D 모션 에디터 MVP (관리자 전용)
 *  · 접근 정책은 /strength 보관함과 동일한 resolveStrengthLibraryAccess 를 그대로 재사용한다.
 *      - 비로그인 → /login?next=/strength/studio (vdot 레이아웃이라 실제 307 redirect)
 *      - 로그인·비관리자 → 「관리자 전용 메뉴예요.」 안내만 (에디터·3D 청크 비노출)
 *      - 플랫폼 총관리자(platform_role === "admin") → 3D 모션 스튜디오
 *  · 저장된 3D 모션은 crew_site_settings(key=strength_motion_overrides)에서 서버가 미리 읽어 내려보낸다 —
 *    저장(PATCH)·삭제(DELETE)는 /api/strength/motions (관리자 전용) · 모든 회원 자세 가이드 모달에 즉시 반영.
 *  · QA 전용: Vercel production 이 아닌 환경에서는 ?preview=admin · ?preview=member 로
 *    실DB 세션 없이 관리자/일반 회원 화면을 결정론적으로 검증한다 (/strength 와 같은 방식).
 *    ?preview=admin&motion=<exerciseId> 는 그 운동의 기본 프리셋을 "저장된 3D 모션"으로 보여 준다(QA 픽스처).
 *  · ?exercise=<id> 로 보강운동 보관함 카드/모달의 「모션 편집」에서 바로 해당 운동을 연다.
 *  · 에디터 본체는 next/dynamic(..., { ssr:false }) 클라이언트 전용 — three.js 번들 분리.
 */
export default async function StrengthMotionStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; exercise?: string; motion?: string }>;
}) {
  const sp = await searchParams;
  const requested = typeof sp.exercise === "string" ? sp.exercise : "";
  const initialExerciseId = /^[a-z0-9_-]{1,64}$/i.test(requested) ? requested : "bird-dog";

  // CI·로컬 QA 전용 미리보기 — Vercel production 에서는 무시한다
  const preview = process.env.VERCEL_ENV === "production" ? null : sp.preview;
  if (preview === "admin") {
    return (
      <StrengthMotionStudioLoader
        initialExerciseId={initialExerciseId}
        initialMotionOverrides={previewMotionOverrides(sp.motion)}
      />
    );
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

  // 관리자가 저장한 3D 모션 맵(crew_site_settings) — 실패해도 빈 맵으로 내려가 기본 프리셋을 보여 준다
  const motionOverrides = (await loadStrengthMotionOverrides()).overrides;

  return <StrengthMotionStudioLoader initialExerciseId={initialExerciseId} initialMotionOverrides={motionOverrides} />;
}
