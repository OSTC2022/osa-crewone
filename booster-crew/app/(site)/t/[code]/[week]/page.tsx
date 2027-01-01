import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CrewTrainingBoard } from "@/components/crew-training-board";
import { getSession, isPendingCrewMember, sessionMemberForCrew } from "@/lib/auth";
import { findCrewByInviteCode, loadTrainingWeekBundle } from "@/lib/crew-training-data";
import { todayKstDateKey } from "@/lib/kst";
import {
  CREW_OG_HEIGHT,
  CREW_OG_WIDTH,
  buildCrewOgImageUrl,
  crewOgAltText,
  crewOgVersion,
  formatTrainingShareTitle,
} from "@/lib/crew-og";
import { SITE_LOCALE, SITE_NAME_EN, SITE_URL } from "@/lib/site-brand";
import { formatWeekRangeLabel, getMondayKeyForDateKey, normalizeDateKey } from "@/lib/training-shared";

export const dynamic = "force-dynamic";

/** 주차 파라미터 → 그 주 월요일(YYYY-MM-DD). 잘못된 값이면 이번 주 */
function resolveWeekStart(weekParam: string | undefined): string {
  let decoded = weekParam ?? "";
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // ignore malformed encoding
  }
  const raw = normalizeDateKey(decoded) ?? todayKstDateKey();
  return getMondayKeyForDateKey(raw);
}

/**
 * 카톡 미리보기 — 제목은 괄호가 찢어지지 않는 `부스터 러닝크루 · 주간 훈련표 (12.28–1.3)` 형식,
 * 이미지는 기본 크루원 배너 대신 그 크루의 엠블럼 + 크루 이름 + 주간 범위를 그린 동적 OG 이미지(/og/crew/...).
 *  · `?v=` 버전 해시에 엠블럼(avatar_url) · updated_at · 크루 이름 · 대표색이 들어가서
 *    크루장이 엠블럼을 바꾸면 og:image URL 도 달라져 카톡이 새 이미지를 바로 받아간다.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string; week: string }>;
}): Promise<Metadata> {
  const { code, week } = await params;
  const crew = await findCrewByInviteCode(code);
  if (!crew) return { title: "주간 훈련표" };
  const weekStart = resolveWeekStart(week);
  const title = formatTrainingShareTitle(crew.name, weekStart);
  const description = "눌러서 일정 확인하고 정기런 참여하기";
  const crewCode = (crew.invite_code ?? code).toUpperCase();
  const url = `${SITE_URL}/t/${encodeURIComponent(crewCode)}/${weekStart}`;
  const ogImage = buildCrewOgImageUrl(SITE_URL, {
    type: "crew",
    key: crewCode,
    week: weekStart,
    version: crewOgVersion({
      crewName: crew.name,
      crewColor: crew.color,
      avatarUrl: crew.avatar_url,
      updatedAt: crew.updated_at,
      extra: `training:${weekStart}`,
    }),
  });
  const ogAlt = crewOgAltText(crew.name, "training");
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME_EN,
      locale: SITE_LOCALE,
      type: "website",
      ...(ogImage
        ? { images: [{ url: ogImage, width: CREW_OG_WIDTH, height: CREW_OG_HEIGHT, alt: ogAlt }] }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

/**
 * 주간 훈련표 공유 링크 — `/t/{crewCode}/{weekStart}`
 *  · 승인 크루원: 로그인 상태면 메뉴 없이 바로 그 크루·그 주차 주간 훈련표(참여/취소 즉시 가능)
 *  · 비로그인 방문자: 그 주 일정을 읽기 전용으로 미리 보여 주고 [로그인하고 참여하기] → 로그인 후 이 링크로 자동 복귀
 *  · 로그인했지만 다른 크루/비크루원: 크루원 전용 안내
 */
export default async function SharedTrainingPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string; week: string }>;
  searchParams?: Promise<{ date?: string }>;
}) {
  const sp = await params;
  const query = searchParams ? await searchParams : {};
  const focusDate = normalizeDateKey(query.date);
  const crew = await findCrewByInviteCode(sp.code);
  if (!crew) notFound();
  const code = (crew.invite_code ?? "").toUpperCase();
  const weekStart = resolveWeekStart(sp.week);
  const weekLabel = formatWeekRangeLabel(weekStart);
  const session = await getSession();
  if (session && isPendingCrewMember(session) && session.crew?.id === crew.id) redirect("/home");

  const scoped = session ? sessionMemberForCrew(session, crew.id) : null;
  const isMember = Boolean(scoped && (scoped.membership.joinStatus ?? "approved") === "approved");
  const weekHrefBase = `/t/${encodeURIComponent(code)}`;
  const hrefForWeek = (ws: string) => `${weekHrefBase}/${ws}`;

  if (isMember && scoped) {
    const bundle = await loadTrainingWeekBundle(crew, scoped.member, weekStart);
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={`/crews/${crew.id}/room`}
            data-testid="shared-training-room-link"
            className="inline-flex h-9 shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-white text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700"
            aria-label={`${crew.name} 크루방으로 돌아가기`}
            title={`${crew.name} 크루방으로`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="M11 18l-6-6 6-6" />
            </svg>
          </Link>
          <span className="text-[12px] font-bold text-slate-500">{crew.name} 주간 훈련표 공유 링크</span>
        </div>
        <CrewTrainingBoard initialBundle={bundle} weekHrefBase={weekHrefBase} focusDate={focusDate} />
      </div>
    );
  }

  const loginHref = `/login?next=${encodeURIComponent(hrefForWeek(weekStart))}`;

  if (session) {
    // 로그인했지만 이 크루의 승인 크루원이 아닌 경우 — 크루원 전용 안내
    return (
      <div className="panel mx-auto max-w-lg p-8 text-center" data-testid="shared-training-gate">
        <h1 className="text-lg font-extrabold text-slate-900">🔒 {crew.name} 주간 훈련표</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
          <b className="text-slate-800">{weekLabel}</b> 주간 훈련표는 이 크루의 승인 크루원만 참여 신청할 수 있어요.
          <br />
          크루 코드 <b className="font-mono text-slate-800">{code}</b>로 크루에 합류하면 일정 확인과 참여가 가능해요.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={`/crews/${crew.id}`} className="btn-primary">
            크루 페이지로
          </Link>
        </div>
      </div>
    );
  }

  // 비로그인 방문자 — 그 주 일정만 읽기 전용으로 미리 보여 주고, 로그인 후 원래 공유 링크로 자동 복귀
  const previewBundle = await loadTrainingWeekBundle(crew, null, weekStart);
  return (
    <div className="space-y-4">
      <div
        className="panel flex flex-wrap items-center justify-between gap-2 p-3.5"
        data-testid="shared-training-guest-banner"
      >
        <div className="min-w-0">
          <p className="text-[13.5px] font-extrabold text-slate-900">
            {crew.name} · {weekLabel}
          </p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
            이번 주 훈련 일정을 미리 볼 수 있어요. 로그인하면 이 화면에서 바로 참여 신청할 수 있어요.
          </p>
        </div>
        <Link
          href={loginHref}
          data-testid="shared-training-login-button"
          className="btn-primary !h-9 !px-3.5 !py-0 !text-[12.5px]"
        >
          🔑 로그인하고 참여하기
        </Link>
      </div>
      <CrewTrainingBoard
        initialBundle={previewBundle}
        guestLoginHref={loginHref}
        weekHrefBase={weekHrefBase}
        focusDate={focusDate}
      />
    </div>
  );
}
