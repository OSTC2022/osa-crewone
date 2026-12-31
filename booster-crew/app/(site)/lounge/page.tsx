import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CrewDirectory } from "@/components/crew-directory";
import { HChipStrip } from "@/components/h-scroll-chips";
import { LoungeBoard } from "@/components/lounge-board";
import { SharedMarathonBoard } from "@/components/shared-marathon-board";
import { approvedMemberships, getSession, isPendingCrewMember, isPlatformAdmin } from "@/lib/auth";
import { getDb } from "@/lib/supabase";
import { SITE_NAME } from "@/lib/site-brand";
import { getCrewDirectory } from "@/lib/crew-directory";
import { LOUNGE_CATEGORIES, isLoungeCategory } from "@/lib/lounge";
import { getLoungeBoardPosts } from "@/lib/lounge-data";
import { loadSharedMarathonBundle } from "@/lib/shared-marathon-data";
import { getRequestLocale } from "@/lib/i18n/server";
import { formatMessage, getMessages } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const lg = getMessages(await getRequestLocale()).lounge;
  const site = (await getRequestLocale()) === "en" ? "CrewOne" : SITE_NAME;
  return {
    title: formatMessage(lg.metaTitle, { site }),
    description: formatMessage(lg.metaDescription, { site }),
    alternates: { canonical: "/lounge" },
  };
}

type LoungeTab = "crews" | "marathon" | "feed";

export default async function LoungePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string; tab?: string; page?: string; crew?: string; event?: string }>;
}) {
  const sp = await searchParams;
  const lg = getMessages(await getRequestLocale()).lounge;
  const tab: LoungeTab = sp.tab === "marathon" ? "marathon" : sp.tab === "feed" ? "feed" : "crews";
  // 대회 일정 딥링크 — ?event={대회 id} 그 대회 카드로 바로 스크롤·강조
  const focusMarathonEventId =
    typeof sp.event === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sp.event) ? sp.event : null;
  const category = isLoungeCategory(sp.category) ? sp.category : null;
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  // 공개 캘린더·라이브 CTA 딥링크 — ?crew={id} 면 크루 탐색 탭에서 그 크루 소개(가입 신청) 모달을 바로 연다
  const initialSelectedCrewId = /^[0-9a-f-]{36}$/i.test(sp.crew ?? "") ? (sp.crew as string) : null;
  const session = await getSession();
  if (isPendingCrewMember(session)) redirect("/home");
  // 광장 대회 일정(marathon)은 비로그인 방문자도 공개 — 전국 일정·공식 링크만 보이고 참여 명단·카운트는 비노출
  if (!session && tab !== "crews" && tab !== "marathon") {
    redirect(`/login?tab=login&next=${encodeURIComponent(`/lounge?tab=${tab}`)}`);
  }

  // 로그인 회원의 승인 크루 목록(최대 2개, 주 크루 우선) — 광장 대회 일정 참여 현황 스코프·참여 크루 선택
  const viewerCrews = approvedMemberships(session).map((ms) => ({
    id: ms.crewId,
    name: ms.crew.name,
    color: ms.crew.color ?? null,
    isPrimary: ms.isPrimary,
  }));

  const [directory, board, marathonBundle] = await Promise.all([
    tab === "crews" ? getCrewDirectory() : Promise.resolve(null),
    tab === "feed" ? getLoungeBoardPosts({ category, q, page, viewerId: session?.member.id ?? null }) : Promise.resolve(null),
    tab === "marathon" ? loadSharedMarathonBundle(session?.member ?? null, null, viewerCrews) : Promise.resolve(null),
  ]);
  const tabItems: { id: LoungeTab; href: string; label: string; testId: string }[] = [
    { id: "crews", href: "/lounge?tab=crews", label: lg.tabCrews, testId: "lounge-tab-crews" },
    { id: "marathon", href: "/lounge?tab=marathon", label: lg.tabMarathon, testId: "lounge-tab-marathon" },
    { id: "feed", href: "/lounge?tab=feed", label: lg.tabFeed, testId: "lounge-tab-feed" },
  ];

  // 광장 크루 상세 모달 ⚙ 크루 설정 — 해당 크루의 크루장·운영진(또는 플랫폼 총관리자)에게만 노출된다.
  // 관리할 수 있는 크루 id → 초대 코드(로그인한 본인에게만 서버 렌더로 전달 — 페이지 소스에도 관리 크루만 포함)
  const platformAdmin = Boolean(session && isPlatformAdmin(session.member));
  const manageableCrews: Record<string, { inviteCode: string }> = {};
  if (session) {
    if (platformAdmin) {
      const { data: crewRows } = await getDb().from("crews").select("id, invite_code");
      for (const row of (crewRows ?? []) as { id: string; invite_code: string }[]) {
        manageableCrews[row.id] = { inviteCode: row.invite_code };
      }
    } else {
      for (const ms of approvedMemberships(session)) {
        if (ms.role === "owner" || ms.role === "manager") {
          manageableCrews[ms.crewId] = { inviteCode: ms.crew.invite_code };
        }
      }
    }
  }

  return (
    <div className="space-y-4">
      {/* 상단 메뉴 — 크루방 상단 탭과 같은 톤·높이의 한 줄 가로 슬라이드 탭 바 (제목·설명 박스 없이) */}
      <div className="relative" data-testid="lounge-tabs-wrap">
        <h1 className="sr-only">{lg.pageTitle}</h1>
        <HChipStrip
          items={tabItems.map((item) => ({
            key: item.id,
            href: item.href,
            label: item.label,
            active: tab === item.id,
            testId: item.testId,
          }))}
          ariaLabel={lg.tabsAria}
          testId="lounge-tabs"
          compact
        />
      </div>

      {tab === "crews" && directory ? (
        <CrewDirectory
          data={directory}
          initialSelectedCrewId={initialSelectedCrewId}
          viewer={{
            loggedIn: Boolean(session),
            myCrewId: session?.crew?.id ?? null,
            memberStatus: session?.member.join_status ?? "approved",
            isPlatformAdmin: platformAdmin,
            manageableCrews,
          }}
        />
      ) : null}

      {tab === "marathon" && marathonBundle ? (
        <SharedMarathonBoard initialBundle={marathonBundle} focusEventId={focusMarathonEventId} />
      ) : null}

      {tab === "feed" ? (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={lg.categoryAria}>
              {LOUNGE_CATEGORIES.map((c) => {
                const active = category === c.id;
                // 선택된 말머리 칩을 한 번 더 누르면 토글 해제되어 전체 글 목록으로 돌아간다
                const chipParams = new URLSearchParams({ tab: "feed" });
                if (!active) chipParams.set("category", c.id);
                if (q) chipParams.set("q", q);
                return (
                  <Link
                    key={c.id}
                    href={`/lounge?${chipParams.toString()}`}
                    aria-current={active ? "page" : undefined}
                    aria-pressed={active}
                    data-testid={`lounge-cat-${c.id}`}
                    className={`rounded-xl border px-3.5 py-2 text-[12px] font-bold ${
                      active
                        ? c.id === "notice"
                          ? "border-red-400 bg-red-50 text-red-600"
                          : "border-blue-500 bg-blue-50 text-blue-700"
                        : c.id === "notice"
                          ? "border-red-100 bg-red-50/50 text-red-600 hover:border-red-300"
                          : "border-sky-100 bg-sky-50 text-slate-700 hover:border-sky-300"
                    }`}
                  >
                    {c.icon} {lg.categories[c.id] ?? c.label}
                  </Link>
                );
              })}
            </div>

            <form action="/lounge" method="get" className="flex items-center gap-1.5">
              <input type="hidden" name="tab" value="feed" />
              {category && <input type="hidden" name="category" value={category} />}
              <input
                name="q"
                defaultValue={q}
                data-testid="lounge-search-input"
                className="field min-w-0 flex-1"
                placeholder={lg.searchPlaceholder}
                aria-label={lg.searchAria}
              />
              <button
                type="submit"
                data-testid="lounge-search-btn"
                className="btn-ghost shrink-0 !px-3 whitespace-nowrap"
              >
                {lg.search}
              </button>
              {session ? (
                <Link
                  href={`/lounge/new${category ? `?category=${category}` : ""}`}
                  data-testid="lounge-write-button"
                  className="btn-primary shrink-0 !px-3 !py-2 !text-[12.5px] whitespace-nowrap"
                >
                  {lg.write}
                </Link>
              ) : null}
            </form>
          </section>

          {board ? (
            <LoungeBoard
              key={`${category ?? "all"}-${q}-${board.page}`}
              initialData={board}
              category={category}
              q={q}
              viewer={{
                memberId: session?.member.id ?? null,
                isPlatformAdmin: Boolean(session && isPlatformAdmin(session.member)),
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
