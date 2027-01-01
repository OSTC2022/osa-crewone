import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { VdotDetailView } from "@/components/vdot-detail-view";
import { loadMemberAssignedPlan } from "@/lib/assigned-training-plans-server";
import { getSession, isPlatformAdmin } from "@/lib/auth";
import { getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";
import { todayKstDateKey } from "@/lib/kst";
import { buildPaceWeeklySchedule } from "@/lib/pace-weekly-schedule";
import { getDb } from "@/lib/supabase";
import { loadVdotDetailData } from "@/lib/vdot-detail-data";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const pt = getMessages(await getRequestLocale()).pace;
  // 로그인 회원 전용(비회원 미공개) 페이지 — 검색엔진에는 수집하지 않는다
  return { title: pt.metaTitle, description: pt.metaDesc, robots: { index: false, follow: false } };
}

/** 카카오톡 인앱 브라우저 UA — 이 경우에만 짧은 「브라우저에서 열기」 보조 안내 1줄을 보여 준다 */
function isKakaoTalkUserAgent(ua: string | null | undefined): boolean {
  return /KAKAOTALK/i.test(String(ua ?? ""));
}

/**
 * CrewOne 트레이닝 랩 (/pace) — 로그인한 모든 회원(member · admin) 전용 페이지.
 *  · 비로그인 방문자는 /login?next=/pace 로 보내고 로그인 후 자동으로 /pace 로 돌아온다.
 *  · 데이터 격리: 로그인한 본인(session.member.id)의 가민 러닝 기록·PB·VDOT·가민 연동 여부만 조회한다.
 *    가민 연동이 없으면 「직접 입력」 탭이 기본으로 열리고 가민 연동 버튼을 보여 준다.
 *    가민 연동은 돼 있는데 기록이 0건이면 「연동 완료 · 새로 뛴 러닝부터 자동 업로드」 배지를 보여 준다.
 *  · 메뉴 링크(트레이닝 랩)도 components/site-nav.tsx 에서 로그인한 회원에게만 보인다.
 */
export default async function PacePage({
  searchParams,
}: {
  searchParams: Promise<{ garmin?: string; bf?: string; reason?: string }>;
}) {
  const [session, sp, hdrs, locale] = await Promise.all([getSession(), searchParams, headers(), getRequestLocale()]);
  if (!session) redirect("/login?next=/pace");

  const isKakaoTalk = isKakaoTalkUserAgent(hdrs.get("user-agent"));
  const garminResult =
    sp.garmin === "connected" ? "connected" : sp.garmin === "error" ? "error" : null;
  const isAdmin = isPlatformAdmin(session.member);
  const today = todayKstDateKey();
  // 상단 슬라이드 ① 「이번 주 주간 스케줄」 — /my-plan 과 같은 배정 플랜(토 18:00 KST 공개 게이트 적용 · 러닝 전용)
  //  · 플랜 조회가 실패해도 트레이닝 랩 본체는 그대로 뜨도록 null 로 폴백한다
  const [data, plan] = await Promise.all([
    loadVdotDetailData(session.member, locale),
    loadMemberAssignedPlan(getDb(), session.member.id, today, { isAdmin }).catch((error: unknown) => {
      console.warn("[pace] loadMemberAssignedPlan failed", error instanceof Error ? error.message : error);
      return null;
    }),
  ]);
  const weeklySchedule = buildPaceWeeklySchedule({ plan, todayKst: today, isAdmin });

  return (
    <VdotDetailView
      memberId={session.member.id}
      isPlatformAdmin={isAdmin}
      runs={data.runs}
      vdot={data.vdot}
      vdotHint={data.vdotHint}
      vdotSource={data.vdotSource}
      pbVdot={data.pbVdot}
      checklist={data.checklist}
      defaultRunId={data.defaultRunId}
      defaultHrMax={data.defaultHrMax}
      defaultHrMaxSource={data.defaultHrMaxSource}
      ageYears={data.ageYears}
      garminMaxHr={data.garminMaxHr}
      garminRestingHr={data.garminRestingHr}
      predictionRuns={data.predictionRuns}
      isGarminConnected={data.isGarminConnected}
      garminVo2Max={data.garminVo2Max}
      isKakaoTalk={isKakaoTalk}
      garminResult={garminResult}
      weeklySchedule={weeklySchedule}
    />
  );
}
