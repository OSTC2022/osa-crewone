import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { StrengthLibraryAdminOnlyNotice, StrengthVideoLibraryView } from "@/components/strength-video-library";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { previewMotionOverrides } from "@/lib/strength-motion-presets";
import { loadStrengthGuideOverrides } from "@/lib/strength-guide-overrides-server";
import { loadStrengthMotionOverrides } from "@/lib/strength-motion-overrides-server";
import { loadStrengthHiddenExerciseIds } from "@/lib/strength-visibility-server";
import { resolveStrengthLibraryAccess } from "@/lib/strength-library-access";
import { DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS } from "@/lib/training-strength-library";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const st = getMessages(await getRequestLocale()).strength;
  return { title: st.metaTitle, description: st.metaDesc, robots: { index: false, follow: false } };
}

/**
 * /strength — 보강운동 영상만 모아 둔 전용 보관함 (관리자 전용)
 *  · 100종 라이브러리 전부 실사 루프 영상 — 2열 카드 그리드 · 부위 필터 칩 · 검색 · 자세 가이드 모달
 *  · 비로그인 → /login?next=/strength 로 보낸다 (vdot 레이아웃이라 실제 307)
 *  · 일반 회원(비관리자) → 그리드 없이 「관리자 전용 메뉴예요.」 안내 + ← 내 플랜 / ← 홈
 *    (일반 회원은 본인 /my-plan 스케줄에 뜬 운동의 영상 모달만 본다)
 *  · 관리자(platform_role === "admin") → 100/100 보관함 + 「+ 오늘 루틴에 담기」(localStorage) · DB 쓰기 0
 *
 *  · QA 전용: Vercel production 이 아닌 환경에서는 `?preview=admin` · `?preview=member` 로
 *    실DB 세션 없이 관리자/일반 회원 화면을 결정론적으로 검증한다 (/my-plan/preview 와 같은 방식).
 */
export default async function StrengthVideosPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; motion?: string }>;
}) {
  const sp = await searchParams;
  const today = todayKstDateKey();

  // CI·로컬 QA 전용 미리보기 — Vercel production 에서는 무시한다
  const preview = process.env.VERCEL_ENV === "production" ? null : sp.preview;
  if (preview === "admin") {
    return (
      <StrengthVideoLibraryView
        memberId="preview-admin"
        today={today}
        initialMotionOverrides={previewMotionOverrides(sp.motion)}
        initialHiddenIds={[...DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS]}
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
  if (access === "login" || !session) redirect("/login?next=/strength");
  if (access === "member") return <StrengthLibraryAdminOnlyNotice />;

  // 관리자가 고친 자세 가이드 글 수정값·저장된 3D 모션·공개/비공개 목록(crew_site_settings) — 실패해도 기본값으로 내려간다
  const [guideLoad, motionLoad, visibilityLoad] = await Promise.all([
    loadStrengthGuideOverrides(),
    loadStrengthMotionOverrides(),
    loadStrengthHiddenExerciseIds(),
  ]);

  return (
    <StrengthVideoLibraryView
      memberId={session.member.id}
      today={today}
      initialGuideOverrides={guideLoad.overrides}
      initialMotionOverrides={motionLoad.overrides}
      initialHiddenIds={visibilityLoad.hiddenIds}
    />
  );
}
