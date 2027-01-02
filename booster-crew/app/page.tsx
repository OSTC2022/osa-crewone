import Link from "next/link";
import { redirect } from "next/navigation";

import { CrewCodeForm, CrewCodeJoinButton } from "@/components/crew-code-entry";
import {
  IconArrowRight,
  IconBolt,
  IconCalendar,
  IconChat,
  IconCheck,
  IconCheckCircle,
  IconCode,
  IconCopy,
  IconFlag,
  IconLink,
  IconShield,
  IconTrophy,
  IconUsers,
  IconWatch,
} from "@/components/crewone-icons";
import { CrewOneLogo } from "@/components/crewone-logo";
import { SeasonCountdown } from "@/components/season-countdown";
import { rankCrewStats, type PodiumEntry } from "@/lib/season-ranking";
import { getSession } from "@/lib/auth";
import { getCurrentSeason, getEndedSeasons, getSeasonEntries, getSeasonLogs } from "@/lib/data";
import { formatKm } from "@/lib/format";
import { getRequestLocale } from "@/lib/i18n/server";
import { diffDateKeys, formatKoreanDate, todayKstDateKey } from "@/lib/kst";
import { seasonWindow, type SeasonPhase } from "@/lib/season";
import { CREW_PLANS } from "@/lib/plans";
import { buildCrewStats, type CrewSeasonStats } from "@/lib/stats";
import { getDb } from "@/lib/supabase";
import type { CrewMemberRow, CrewRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

const MOCK_RANKING = [
  { rank: 1, name: "새벽 러닝클럽", km: "128.4", color: "#2563eb", pct: 100, meta: "크루원 34명 · 1인 평균 3.8km" },
  { rank: 2, name: "한강 러너스", km: "96.2", color: "#0ea5e9", pct: 75, meta: "크루원 28명 · 1인 평균 3.4km" },
  { rank: 3, name: "주말 트랙클럽", km: "71.8", color: "#22c55e", pct: 56, meta: "크루원 19명 · 1인 평균 3.8km" },
];

const CREW_TYPES = ["마라톤 크루", "러닝 클럽", "육상 팀", "직장인 러닝 동호회", "트레일 러닝", "조깅 모임"];

type LiveSummary = {
  seasonName: string | null;
  seasonRange: string | null;
  phase: SeasonPhase | null;
  startsAt: string | null;
  daysLeft: number | null;
  seasonPct: number;
  byTotal: CrewSeasonStats[];
  byAvg: CrewSeasonStats[];
  crewCount: number;
  defending: { seasonName: string; ranked: PodiumEntry[] } | null;
};

async function loadLiveSummary(): Promise<LiveSummary> {
  const empty: LiveSummary = {
    seasonName: null,
    seasonRange: null,
    phase: null,
    startsAt: null,
    daysLeft: null,
    seasonPct: 0,
    byTotal: [],
    byAvg: [],
    crewCount: 0,
    defending: null,
  };
  try {
    const db = getDb();
    const today = todayKstDateKey();
    const current = await getCurrentSeason();
    const season = current?.season ?? null;
    const entries = current?.entries ?? [];
    if (!season) return empty;

    const [{ data: crewsData }, { data: membersData }] = await Promise.all([
      db.from("crews").select(CREW_PUBLIC_COLUMNS).order("created_at", { ascending: true }),
      db
        .from("crew_members")
        .select("id, crew_id, name, team_id")
        .eq("join_status", "approved")
        .order("created_at", { ascending: true }),
    ]);
    const crews = ((crewsData as CrewRow[]) ?? []).filter(
      (c) => (c.approval_status ?? "approved") === "approved",
    );
    const approvedIds = new Set(crews.map((c) => c.id));
    const approvedEntries = entries.filter((e) => approvedIds.has(e.crew_id));
    const members =
      (membersData as Pick<CrewMemberRow, "id" | "crew_id" | "name" | "team_id">[]) ?? [];
    const logs = await getSeasonLogs(season);
    const crewStats = buildCrewStats({ crews, entries: approvedEntries, members, logs });
    const participating = crewStats
      .filter((s) => s.entry !== null)
      .sort((a, b) => b.totalKm - a.totalKm || b.avgPerMemberKm - a.avgPerMemberKm);
    const byAvg = [...participating].sort(
      (a, b) => b.avgPerMemberKm - a.avgPerMemberKm || b.totalKm - a.totalKm,
    );
    const daysLeft = diffDateKeys(today, season.end_date);
    const seasonLen = diffDateKeys(season.start_date, season.end_date) + 1;
    const elapsed = diffDateKeys(season.start_date, today) + 1;
    const phase = current?.phase ?? "ended";
    let defending: LiveSummary["defending"] = null;
    if (phase !== "ended") {
      for (const prev of await getEndedSeasons()) {
        if (prev.id === season.id) continue;
        const [prevEntries, prevLogs] = await Promise.all([
          getSeasonEntries(prev.id),
          getSeasonLogs(prev),
        ]);
        const prevRanked = rankCrewStats(
          buildCrewStats({
            crews,
            entries: prevEntries.filter((e) => approvedIds.has(e.crew_id)),
            members,
            logs: prevLogs,
          }),
        );
        if (prevRanked.length > 0 && prevRanked[0].stat.totalKm > 0) {
          defending = { seasonName: prev.name, ranked: prevRanked };
          break;
        }
      }
    }
    const { startsAt } = seasonWindow(season);
    return {
      seasonName: season.name,
      seasonRange: `${formatKoreanDate(season.start_date)} ~ ${formatKoreanDate(season.end_date)}`,
      phase,
      startsAt: startsAt.toISOString(),
      daysLeft,
      seasonPct: phase === "scheduled" ? 0 : Math.min(100, Math.max(0, (elapsed / Math.max(1, seasonLen)) * 100)),
      byTotal: participating.slice(0, 5),
      byAvg: byAvg.slice(0, 5),
      crewCount: participating.length,
      defending,
    };
  } catch {
    return empty;
  }
}

export default async function LandingPage() {
  const session = await getSession();
  if (session) redirect("/home");
  // 🌍 글로벌 모드(SG·MY·PH)는 영문 랜딩(/en)으로 — 한국(KR·쿠키 없음)은 기존 한국어 랜딩 100% 그대로
  if ((await getRequestLocale()) === "en") redirect("/en");

  const live = await loadLiveSummary();

  return (
    <div className="flex min-h-screen flex-col bg-[#f1f7ff] text-slate-900 break-keep">
      <LandingHeader />
      <main className="flex-1">
        <Hero />
        <Features />
        <LivePreview live={live} />
        <HowItWorks />
        <Pricing />
        <FinalCta />
      </main>
      <LandingFooter />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Header                                                                     */
/* -------------------------------------------------------------------------- */

function LandingHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-sky-100/80 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-5">
        <CrewOneLogo href="/" sizeClassName="h-7 sm:h-9" />
        <nav
          className="hidden items-center gap-6 text-[14px] font-semibold text-slate-600 lg:flex xl:gap-8"
          aria-label="주요 메뉴"
        >
          <a href="#features" className="transition hover:text-brand-700">
            핵심 기능
          </a>
          <a href="#live" className="transition hover:text-brand-700">
            실시간 대항전
          </a>
          <a href="#pricing" className="transition hover:text-brand-700">
            요금제
          </a>
          <Link href="/lounge" className="transition hover:text-brand-700">
            크루 광장
          </Link>
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/login?tab=login"
            className="inline-flex items-center rounded-full px-2.5 py-2.5 text-[13px] font-bold text-slate-600 transition hover:bg-slate-100 hover:text-brand-700 sm:px-3.5 sm:text-[13.5px]"
          >
            로그인
          </Link>
          <Link
            href="/login?tab=signup"
            className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3.5 py-2.5 text-[12.5px] font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)] transition hover:bg-brand-700 sm:px-4 sm:text-[13.5px]"
          >
            회원가입
            <IconArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </header>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Hero                                                                    */
/* -------------------------------------------------------------------------- */

function Hero() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-[#e5f1ff] via-[#f1f8ff] to-[#f1f7ff]">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-grid-fade" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -top-32 right-[-10%] -z-10 h-[460px] w-[460px] rounded-full bg-sky-200/50 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute top-40 -left-24 -z-10 h-[320px] w-[320px] rounded-full bg-blue-200/40 blur-3xl"
        aria-hidden="true"
      />

      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-14 px-4 pt-12 pb-20 sm:px-5 sm:pt-16 sm:pb-24 lg:grid-cols-[1.04fr_0.96fr] lg:gap-8 lg:pt-24 lg:pb-28">
        {/* Copy */}
        <div className="animate-rise">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand-100 bg-brand-50/80 px-3.5 py-1.5 text-[12.5px] font-bold text-brand-700">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-600" />
            </span>
            가민 자동 연동 · 전국 러닝 크루가 모이는 크루원
          </span>

          <h1 className="mt-6 text-[32px] leading-[1.24] font-extrabold tracking-[-0.035em] text-slate-950 sm:text-[44px] lg:text-[50px] lg:leading-[1.22]">
            전국 러닝 크루가
            <br className="hidden sm:block" /> 모이는 곳,{" "}
            <span className="relative inline-block whitespace-nowrap text-brand-600">
              크루원
              <svg
                viewBox="0 0 220 12"
                className="absolute -bottom-1.5 left-0 h-2.5 w-full text-brand-300 sm:-bottom-2"
                fill="none"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d="M3 8.5C48 3.5 150 2.5 217 7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
              </svg>
            </span>
          </h1>

          <p className="mt-6 max-w-xl text-[16px] leading-[1.8] text-slate-500 sm:text-[18px]">
            가민 자동 연동부터 크루방 카페, 전체 광장, 주간 훈련표, 대회 일정까지. 달리는 것만으로 크루가
            하나가 되는 곳,{" "}
            <strong className="font-bold text-slate-900">크루원</strong>
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <CrewCodeJoinButton />
            <Link
              href="/login?tab=signup"
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[14.5px] leading-snug font-extrabold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 sm:px-6 sm:text-[15.5px]"
            >
              회원가입 · 무료로 시작
            </Link>
          </div>

          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px] font-semibold text-slate-500">
            {["무료로 시작", "카드 등록 없이 시작", "가민 시계만 차면 자동 인증"].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-brand-100 text-brand-700">
                  <IconCheck className="h-3 w-3" strokeWidth={2.6} />
                </span>
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[13px] font-semibold text-slate-500">
            이미 크루가 있으신가요?{" "}
            <a href="#how" className="font-bold text-brand-700 underline-offset-4 hover:underline">
              크루 코드로 입장하는 방법
            </a>{" "}
            ·{" "}
            <Link href="/board" className="font-bold text-slate-700 underline-offset-4 hover:underline">
              대항전 보드 먼저 보기
            </Link>
          </p>
        </div>

        {/* Product mock */}
        <div className="animate-rise [animation-delay:120ms]">
          <div className="relative mx-auto mb-14 w-full max-w-[420px] sm:mb-14 lg:mr-0 lg:max-w-[470px]">
            <div
              className="absolute -inset-6 -z-10 rounded-[40px] bg-gradient-to-br from-sky-200/70 via-white to-blue-100/70 blur-2xl"
              aria-hidden="true"
            />

            {/* Main window */}
            <div className="relative rounded-[26px] border border-sky-100 bg-white p-2 shadow-card lg:rotate-[-1.2deg]">
              <div className="rounded-[20px] bg-slate-50/80 p-4 pb-14 sm:p-5 sm:pb-14">
                <div className="flex items-center justify-between gap-2.5">
                  <CrewOneLogo href={null} sizeClassName="h-5 sm:h-6" />
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-slate-500 shadow-sm">
                    <IconTrophy className="h-3.5 w-3.5 text-brand-600" />
                    실시간 크루대항전
                  </span>
                </div>

                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <p className="text-[11.5px] font-semibold text-slate-400">2026 크루대항전 · 12월 시즌</p>
                    <p className="mt-0.5 text-[17px] font-extrabold tracking-tight text-slate-950">
                      총 누적 거리 랭킹
                    </p>
                  </div>
                  <span className="inline-flex rounded-full bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white">
                    D-10
                  </span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {MOCK_RANKING.map((row) => (
                    <div
                      key={row.rank}
                      className="rounded-2xl border border-sky-100/80 bg-white px-3 py-2.5 shadow-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold text-white"
                          style={{ background: row.color }}
                        >
                          {row.rank}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-slate-900">{row.name}</span>
                          <span className="block truncate text-[11px] text-slate-400">{row.meta}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[13px] font-extrabold text-slate-900">
                          {row.km}
                          <span className="ml-0.5 text-[10.5px] font-bold text-slate-400">km</span>
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${row.pct}%`, background: row.color }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <p className="mt-3.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-400">
                  <IconWatch className="h-3.5 w-3.5 text-emerald-500" />
                  가민 자동 인증 · 직접 입력 · 20초마다 자동 갱신
                </p>
              </div>
            </div>

            {/* Floating: 가민 자동 연동 */}
            <div className="animate-float absolute -top-4 right-0 w-[172px] rounded-2xl border border-slate-200 bg-white p-3.5 shadow-float sm:-top-6 sm:-right-5 sm:w-[190px] sm:p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <IconWatch className="h-4 w-4" />
                </span>
                <span className="text-[11.5px] font-bold text-slate-500">가민 자동 연동</span>
              </div>
              <p className="mt-2.5 text-[17px] font-extrabold tracking-tight text-slate-950">
                +8.0<span className="text-[12px] font-bold text-slate-400"> km 인증</span>
              </p>
              <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                <IconCheckCircle className="h-3.5 w-3.5" />
                시계만 차면 자동으로 올라감
              </p>
            </div>

            {/* Floating: 크루 코드 입장 */}
            <div className="animate-float-slow absolute -bottom-7 -left-1 w-[240px] rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 p-3.5 text-white shadow-[0_18px_40px_-18px_rgba(37,99,235,0.65)] sm:-bottom-9 sm:-left-6 sm:w-[256px] sm:p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/20 text-white">
                  <IconCode className="h-4 w-4" />
                </span>
                <span className="text-[11.5px] font-bold text-blue-50">크루 코드로 입장</span>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate rounded-lg bg-white/20 px-2.5 py-1.5 text-center font-mono text-[13px] font-bold tracking-[0.3em] text-white">
                  ••••••
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2 py-1.5 text-[11px] font-bold text-blue-700">
                  <IconCopy className="h-3 w-3" />
                  복사
                </span>
              </div>
              <p className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-sky-100">
                <IconCheck className="h-3 w-3" strokeWidth={2.6} />
                발급된 코드는 크루 안에서만 확인할 수 있어요
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 업종 스트립 */}
      <div className="border-y border-sky-100 bg-white/70">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-2 px-4 py-4 text-[12.5px] font-semibold text-slate-400 sm:px-5">
          <span className="text-slate-500">이런 크루에 잘 맞아요</span>
          {CREW_TYPES.map((type) => (
            <span key={type} className="rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-500">
              {type}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. 핵심 기능                                                                */
/* -------------------------------------------------------------------------- */

function Features() {
  return (
    <section id="features" className="scroll-mt-20 bg-white py-20 sm:py-28">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-5">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[12.5px] font-extrabold tracking-[0.16em] text-brand-600">핵심 기능</p>
          <h2 className="mt-3 text-[28px] leading-tight font-extrabold tracking-[-0.03em] text-slate-950 sm:text-[36px]">
            달리기만 하면, 크루 운영은 크루원이 합니다.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-slate-500 sm:text-[16.5px]">
            가민 자동 인증 · 크루방 카페 · 전체 광장 · 주간 훈련표 · 대회 일정까지 한 곳에서.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-6">
          {/* 1. 가민 자동 연동 크루대항전 */}
          <FeatureCard
            className="lg:col-span-3"
            icon={IconWatch}
            step="01"
            title="가민 자동 연동 크루대항전"
            description="가민 시계에 저장한 러닝이 크루 룰에 맞춰 자동으로 인증·집계됩니다. 가민이 없어도 직접 입력으로 참여할 수 있어요."
          >
            <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-soft">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-[13px] font-extrabold text-brand-700">
                  김
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold text-slate-900">김러너 · 새벽 러닝클럽</p>
                  <p className="text-[11.5px] text-slate-400">일요일 트레일 러닝 · 5.0km · 주말 1.2배</p>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700">
                  가민 인증
                </span>
              </div>
              <div className="mt-3.5 flex items-end justify-between">
                <span className="text-[11.5px] font-semibold text-slate-400">자동 인정 거리</span>
                <span className="font-mono text-[18px] font-extrabold text-slate-950">
                  +6.0<span className="ml-0.5 text-[11.5px] font-bold text-slate-400">km</span>
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full w-[72%] rounded-full bg-gradient-to-r from-brand-400 to-brand-600" />
              </div>
              <p className="mt-2.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-400">
                <IconCheckCircle className="h-3.5 w-3.5 text-emerald-500" />
                최소 거리·일일 상한·주말 배율까지 크루 룰대로 자동 계산
              </p>
            </div>
          </FeatureCard>

          {/* 2. 공정한 2종 랭킹 */}
          <FeatureCard
            className="lg:col-span-3"
            icon={IconTrophy}
            step="02"
            title="총 누적 + 1인 평균, 공정한 2종 랭킹"
            description="크루 전체가 달린 총 거리와 크루원 수로 나눈 1인 평균 거리를 함께 집계해, 규모가 달라도 공정하게 겨룹니다."
          >
            <div className="space-y-2.5 rounded-2xl border border-sky-100 bg-white p-4 shadow-soft">
              <RankRow label="총 누적 거리 1위" name="새벽 러닝클럽" value="128.4 km" pct={100} color="#2563eb" />
              <RankRow label="1인 평균 거리 1위" name="주말 트랙클럽" value="3.8 km" pct={86} color="#0ea5e9" />
              <p className="flex items-center gap-1.5 pt-1 text-[11.5px] font-semibold text-slate-400">
                <IconBolt className="h-3.5 w-3.5 text-amber-500" />
                시즌마다 초기화 · 실시간 자동 갱신
              </p>
            </div>
          </FeatureCard>

          {/* 3. 크루방 카페 */}
          <FeatureCard
            className="lg:col-span-3"
            icon={IconChat}
            step="03"
            title="크루방 카페"
            description="공지·정기런 참석·훈련인증·코스·대회·장비까지. 카톡방에서 놓치기 쉬운 것을 크루방에 차곡차곡 쌓아 둡니다."
          >
            <div className="rounded-2xl border border-sky-100 bg-white p-4 shadow-soft">
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span className="rounded-full bg-brand-50 px-2.5 py-1 text-brand-700">📢 공지</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">🏃 정기런·번개</span>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">🔥 훈련인증</span>
                <span className="rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">🗺️ 코스·대회</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">🎽 장비·질문</span>
              </div>
              <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-extrabold text-slate-900">📅 토요일 아침 정기런</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700">
                    <IconCheck className="h-3 w-3" strokeWidth={2.8} />
                    참석 12 / 20명
                  </span>
                </div>
                <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-semibold text-slate-500">
                  <span>📍 여의도 한강공원</span>
                  <span>⚡ 5&apos;30&quot; 페이스</span>
                  <span>🕖 오전 7시</span>
                </p>
              </div>
            </div>
          </FeatureCard>

          {/* 4. 팀전 + 광장 + 프로필 */}
          <FeatureCard
            className="lg:col-span-3"
            icon={IconUsers}
            step="04"
            title="크루 내부 팀전 · 전체 광장"
            description="크루 안에서는 A팀 vs B팀 팀전을, 크루 밖에서는 모든 크루가 모이는 광장에서 정보를 나눕니다. 이름을 누르면 누적 거리와 PB가 담긴 프로필 카드가 열립니다."
          >
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-2xl border border-sky-100 bg-white p-3.5 shadow-soft">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                  <span>이번 주 팀전</span>
                  <span className="text-brand-600">A팀 리드</span>
                </div>
                <div className="mt-2.5 space-y-2">
                  <div>
                    <div className="flex justify-between text-[12px] font-bold text-slate-800">
                      <span>A팀</span>
                      <span>42.6 km</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full w-[100%] rounded-full bg-brand-500" />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[12px] font-bold text-slate-800">
                      <span>B팀</span>
                      <span>31.4 km</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full w-[74%] rounded-full bg-sky-400" />
                    </div>
                  </div>
                </div>
              </div>
              <div className="rounded-2xl border border-sky-100 bg-white p-3.5 shadow-soft">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-[12px] font-extrabold text-brand-700">
                    박
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-extrabold text-slate-900">박러너</p>
                    <p className="truncate text-[10.5px] font-semibold text-brand-600">한강 러너스 · A팀</p>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1 text-[10.5px] font-bold text-slate-600">
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5">5K 18:42</span>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5">10K 39:15</span>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5">하프 1:27:30</span>
                </div>
              </div>
            </div>
          </FeatureCard>
        </div>
      </div>
    </section>
  );
}

function RankRow({
  label,
  name,
  value,
  pct,
  color,
}: {
  label: string;
  name: string;
  value: string;
  pct: number;
  color: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="font-bold text-slate-400">{label}</span>
        <span className="font-mono font-extrabold text-slate-900">{value}</span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-extrabold text-white" style={{ background: color }}>
          1
        </span>
        <span className="flex-1 text-[12.5px] font-bold text-slate-800">{name}</span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

function FeatureCard({
  className = "",
  icon: Icon,
  step,
  title,
  description,
  children,
}: {
  className?: string;
  icon: typeof IconChat;
  step: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <article
      className={`group flex flex-col rounded-3xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/60 p-6 shadow-soft transition duration-300 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card sm:p-7 ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-[0_10px_22px_-10px_rgba(37,99,235,0.55)]">
          <Icon className="h-6 w-6" />
        </span>
        <span className="text-[12px] font-extrabold tracking-[0.18em] text-slate-300">{step}</span>
      </div>
      <h3 className="mt-5 text-[18.5px] font-extrabold tracking-tight text-slate-950 sm:text-[19.5px]">
        {title}
      </h3>
      <p className="mt-2 flex-1 text-[14.5px] leading-[1.75] text-slate-500">{description}</p>
      <div className="mt-5">{children}</div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. 실시간 크루대항전 미리보기                                                */
/* -------------------------------------------------------------------------- */

function LivePreview({ live }: { live: LiveSummary }) {
  const dLabel =
    live.daysLeft === null
      ? null
      : live.daysLeft >= 0
        ? `D-${live.daysLeft}`
        : live.daysLeft === -1
          ? "종료"
          : `+${Math.abs(live.daysLeft)}일`;

  return (
    <section id="live" className="scroll-mt-20 border-y border-sky-100/70 bg-sky-50/60 py-20 sm:py-24">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 text-[12.5px] font-extrabold tracking-[0.16em] text-brand-600">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-600" />
              </span>
              {live.phase === "ended" ? "FINAL 크루대항전" : "LIVE 크루대항전"}
            </p>
            <h2 className="mt-3 text-[28px] leading-tight font-extrabold tracking-[-0.03em] text-slate-950 sm:text-[36px]">
              {live.phase === "ended"
                ? "종료된 시즌 최종 결과"
                : live.phase === "scheduled"
                  ? "곧 시작되는 크루대항전"
                  : "지금 크루원에서 벌어지는 대항전"}
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-500 sm:text-[16px]">
              실제 크루원 대항전 보드에 올라와 있는 기록을 그대로 보여 드립니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/board"
              className="group inline-flex shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-blue-600 px-5 py-3.5 text-[14px] font-extrabold text-white shadow-[0_14px_28px_-16px_rgba(37,99,235,0.8)] transition hover:bg-blue-700"
            >
              대항전 보드 전체 보기
              <IconArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/hall"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-[14px] font-extrabold text-slate-700 transition hover:border-brand-300 hover:text-brand-700"
            >
              🏆 명예의 전당
            </Link>
          </div>
        </div>

        {live.defending && live.defending.ranked.length > 0 && live.phase !== "ended" && (
          <div className="mt-4 flex flex-col gap-3 rounded-3xl border border-sky-200 bg-gradient-to-r from-sky-50 via-white to-blue-50 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-[11.5px] font-extrabold tracking-wide text-amber-600">
                👑 지난 시즌 챔피언 · {live.defending.seasonName}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[18px] font-extrabold tracking-tight text-slate-950 sm:text-[22px]">
                <span>🏆</span>
                <span className="text-amber-600">{live.defending.ranked[0].stat.crew.name}</span>
                <span className="text-[13px] font-bold text-slate-500 sm:text-[14px]">
                  — {live.phase === "scheduled" ? "곧 시작되는 이번 시즌, 왕좌 방어전!" : "이번 시즌 왕좌 방어전!"}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-1.5">
              {live.defending.ranked.slice(0, 3).map((e) => (
                <span
                  key={e.stat.crew.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-slate-700"
                >
                  <span>{e.rank === 1 ? "🥇" : e.rank === 2 ? "🥈" : "🥉"}</span>
                  <span className="max-w-[8rem] truncate">{e.stat.crew.name}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {live.seasonName ? (
          <div className="mt-8 rounded-3xl border border-sky-100 bg-white p-5 shadow-soft sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-brand-50 px-3 py-1 text-[11.5px] font-extrabold text-brand-700">
                  {live.phase === "active" ? "진행 중인 시즌" : live.phase === "scheduled" ? "시작 예정 시즌" : "종료된 시즌"}
                </span>
                <span className="text-[15px] font-extrabold text-slate-950 sm:text-[17px]">
                  {live.seasonName}
                </span>
                {live.seasonRange && (
                  <span className="text-[12px] font-semibold text-slate-400">{live.seasonRange}</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-slate-100 px-3 py-1 text-[12px] font-bold text-slate-600">
                  참전 크루 {live.crewCount}개
                </span>
                {live.phase === "scheduled" && live.startsAt && (
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-[12px] font-extrabold text-amber-800">
                    ⏳ <SeasonCountdown targetIso={live.startsAt} prefix="시작까지" doneLabel="시작!" />
                  </span>
                )}
                {live.phase === "active" && dLabel && (
                  <span className="rounded-full bg-slate-900 px-3 py-1 text-[12px] font-extrabold text-white">
                    {dLabel}
                  </span>
                )}
                {live.phase === "ended" && (
                  <span className="rounded-full bg-slate-900 px-3 py-1 text-[12px] font-extrabold text-white">
                    최종 결과 확정
                  </span>
                )}
              </div>
            </div>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                style={{ width: `${live.seasonPct}%` }}
              />
            </div>
          </div>
        ) : null}

        {live.byTotal.length === 0 ? (
          <div className="mt-4 rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-[15px] font-extrabold text-slate-900">아직 이번 시즌에 참전한 크루가 없습니다.</p>
            <p className="mt-1.5 text-[13.5px] text-slate-500">
              첫 번째 크루가 되어 크루원을 채워 보세요. 새 크루는 무료로 시작할 수 있어요.
            </p>
            <Link href="/login?tab=signup&mode=create" className="mt-5 inline-flex items-center gap-1.5 rounded-2xl bg-brand-600 px-5 py-3 text-[14px] font-extrabold text-white transition hover:bg-brand-700">
              첫 크루 개설하기
              <IconArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <LiveRankCard
              title="🏆 총 누적 거리 랭킹"
              caption="참전 크루 총 인정 거리"
              rows={live.byTotal.map((s) => ({
                id: s.crew.id,
                name: s.crew.name,
                color: s.crew.color,
                km: s.totalKm,
                meta: `크루원 ${s.memberCount}명 · 1인 평균 ${formatKm(s.avgPerMemberKm)}km`,
              }))}
            />
            <LiveRankCard
              title="⚖️ 1인당 평균 거리 랭킹"
              caption="총 거리 ÷ 크루원 수"
              rows={live.byAvg.map((s) => ({
                id: s.crew.id,
                name: s.crew.name,
                color: s.crew.color,
                km: s.avgPerMemberKm,
                meta: `크루원 ${s.memberCount}명 · 총 ${formatKm(s.totalKm)}km`,
              }))}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function LiveRankCard({
  title,
  caption,
  rows,
}: {
  title: string;
  caption: string;
  rows: { id: string; name: string; color: string; km: number; meta: string }[];
}) {
  const max = rows[0]?.km ?? 0;
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-soft sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-extrabold text-slate-950">{title}</h3>
        <span className="text-[11px] font-semibold text-slate-400">{caption}</span>
      </div>
      <div className="mt-3 space-y-1">
        {rows.map((row, i) => (
          <Link
            key={row.id}
            href={`/crews/${row.id}`}
            className="group flex items-center gap-3 rounded-2xl px-2 py-2.5 transition hover:bg-slate-50"
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold ${
                i === 0
                  ? "bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950"
                  : i === 1
                    ? "bg-slate-300 text-slate-950"
                    : i === 2
                      ? "bg-brand-400 text-slate-950"
                      : "bg-slate-100 text-slate-500"
              }`}
            >
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-[14px] font-bold text-slate-900 group-hover:text-brand-700">
                  {row.name}
                </span>
                <span className="shrink-0 font-mono text-[13px] font-extrabold text-slate-900">
                  {formatKm(row.km)} km
                </span>
              </span>
              <span className="mt-1.5 block h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${max > 0 ? Math.min(100, Math.max(row.km > 0 ? 4 : 0, (row.km / max) * 100)) : 0}%`,
                    background: row.color,
                  }}
                />
              </span>
              <span className="mt-1 block text-[11px] text-slate-400">{row.meta}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. 이용 방법                                                                */
/* -------------------------------------------------------------------------- */

const STEPS = [
  {
    number: "1",
    title: "새 크루 개설",
    body: `새 크루를 개설하면 고유 크루 코드가 무작위로 자동 발급됩니다. 발급된 코드는 해당 크루 안에서만 확인할 수 있어요.`,
    icon: IconFlag,
  },
  {
    number: "2",
    title: "크루원에게 코드 공유",
    body: "카톡방에 크루 코드나 입장 링크를 그대로 붙여 넣으면 됩니다. 인원 걱정 없이 코드 하나면 끝.",
    icon: IconLink,
  },
  {
    number: "3",
    title: "코드 입력 → 크루방 자동 입장",
    body: "크루원은 회원가입하면서 크루 코드를 입력하면, 그 크루의 크루방으로 바로 들어갑니다.",
    icon: IconCode,
  },
];

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-20 bg-white py-20 sm:py-24">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-5">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[12.5px] font-extrabold tracking-[0.16em] text-brand-600">이용 방법</p>
          <h2 className="mt-3 text-[28px] leading-tight font-extrabold tracking-[-0.03em] text-slate-950 sm:text-[36px]">
            크루 코드 하나로, 입장은 간단하게.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-slate-500 sm:text-[16.5px]">
            크루를 여는 크루장도, 합류하는 크루원도 아이디 하나로 바로 시작하세요.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-3">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <article
                key={step.number}
                className="relative overflow-hidden rounded-3xl border border-sky-100 bg-white p-6 shadow-soft sm:p-7"
              >
                <span
                  className="pointer-events-none absolute top-3 right-5 text-[52px] leading-none font-extrabold tracking-tighter text-slate-100"
                  aria-hidden="true"
                >
                  {step.number}
                </span>
                <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
                  <Icon className="h-6 w-6" />
                </span>
                <h3 className="relative mt-5 text-[18.5px] font-extrabold tracking-tight text-slate-950">
                  {step.title}
                </h3>
                <p className="relative mt-2.5 text-[14.5px] leading-[1.75] text-slate-500">{step.body}</p>
              </article>
            );
          })}
        </div>

        <div className="mt-8 overflow-hidden rounded-3xl border border-brand-100 bg-brand-50/60 p-6 sm:p-8">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h3 className="text-[20px] font-extrabold tracking-tight text-slate-950">
                이미 크루 코드를 받으셨나요?
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-slate-600">
                코드를 입력해 크루를 확인한 뒤 회원가입하면, 해당 크루방으로 바로 이동합니다.
              </p>
              <Link
                href="/login?tab=signup"
                className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-bold text-brand-700 underline-offset-4 hover:underline"
              >
                아직 크루가 없다면 — 회원가입 (무료)
                <IconArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div>
              <CrewCodeForm inputId="how-crew-code" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. 요금제                                                                   */
/* -------------------------------------------------------------------------- */

function Pricing() {
  return (
    <section id="pricing" className="relative scroll-mt-20 overflow-hidden bg-gradient-to-b from-[#d9ebff] via-[#e7f3ff] to-[#dff0ff] py-20 text-slate-900 sm:py-28">
      <div className="pointer-events-none absolute inset-0 bg-grid-soft opacity-40" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -top-24 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-sky-300/45 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative mx-auto w-full max-w-6xl px-4 sm:px-5">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[12.5px] font-extrabold tracking-[0.16em] text-blue-600">요금제</p>
          <h2 className="mt-3 text-[28px] leading-tight font-extrabold tracking-[-0.03em] text-slate-950 sm:text-[36px]">
            지금은 누구나 베이직(무료)으로.
            <br className="hidden sm:block" /> 추가 플랜은 오픈 예정.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-slate-600 sm:text-[16.5px]">
            베이직은 인원 제한 없이 무료로 이용할 수 있어요. 스탠다드·프로 플랜은 준비 중입니다.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
          {CREW_PLANS.map((plan) => {
            const active = plan.available;
            return (
              <article
                key={plan.id}
                data-plan={plan.id}
                data-plan-available={active ? "true" : "false"}
                className={`relative flex flex-col rounded-3xl border p-7 sm:p-8 ${
                  active
                    ? "border-blue-300 bg-white text-slate-900 ring-2 shadow-card ring-brand-400"
                    : "pointer-events-none border-slate-200 bg-slate-100/80 text-slate-400 opacity-70 shadow-none select-none"
                }`}
              >
                {active && (
                  <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-brand-600 px-3.5 py-1.5 text-[11.5px] font-extrabold whitespace-nowrap text-white shadow-[0_10px_20px_-10px_rgba(37,99,235,0.55)]">
                    현재 제공 중
                  </span>
                )}
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`text-[20px] font-extrabold tracking-tight ${active ? "text-slate-950" : "text-slate-500"}`}>
                    {plan.name}
                  </h3>
                  <span
                    className={`rounded-full px-3 py-1 text-[11.5px] font-bold ${
                      active ? "bg-brand-50 text-brand-700" : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {plan.priceLabel}
                  </span>
                </div>
                <p className={`mt-5 text-[30px] leading-none font-extrabold tracking-tight ${active ? "text-slate-950" : "text-slate-400"}`}>
                  {plan.priceLabel}
                </p>
                <p className={`mt-3 text-[14px] leading-relaxed ${active ? "text-slate-500" : "text-slate-400"}`}>
                  {plan.tagline}
                </p>

                <ul className={`mt-6 flex-1 space-y-3 text-[14px] font-semibold ${active ? "text-slate-700" : "text-slate-400"}`}>
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                          active ? "bg-brand-50 text-brand-600" : "bg-slate-200 text-slate-400"
                        }`}
                      >
                        <IconCheck className="h-3 w-3" strokeWidth={2.8} />
                      </span>
                      {feature}
                    </li>
                  ))}
                </ul>

                {active ? (
                  <Link
                    href="/login?tab=signup&mode=create"
                    className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-5 py-3.5 text-[15px] font-extrabold text-white shadow-[0_14px_30px_-14px_rgba(37,99,235,0.55)] transition hover:bg-brand-700"
                  >
                    무료로 시작하기
                    <IconArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="mt-8 inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-2xl border-2 border-slate-200 bg-slate-100 px-5 py-3.5 text-[15px] font-extrabold text-slate-400"
                  >
                    오픈 예정
                  </button>
                )}
              </article>
            );
          })}
        </div>

        <p className="mx-auto mt-7 max-w-2xl text-center text-[13px] leading-relaxed text-slate-500">
          플랜 구성과 기능은 운영 상황에 따라 달라질 수 있습니다.
        </p>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. 마무리 CTA                                                              */
/* -------------------------------------------------------------------------- */

function FinalCta() {
  return (
    <section className="bg-white py-16 sm:py-20">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-5">
        <div className="relative overflow-hidden rounded-[32px] border border-sky-200 bg-gradient-to-br from-sky-100 via-white to-blue-50 px-6 py-10 text-center sm:px-10 sm:py-14">
          <div
            className="pointer-events-none absolute -top-20 left-1/2 h-56 w-[480px] -translate-x-1/2 rounded-full bg-sky-200/60 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative">
            <CrewOneLogo href={null} className="justify-center" sizeClassName="h-10" />
            <h2 className="mt-5 text-[26px] leading-tight font-extrabold tracking-[-0.03em] text-slate-950 sm:text-[34px]">
              우리 크루도 크루원에서 시작해 볼까요?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-slate-500 sm:text-[16px]">
              크루 코드를 받으셨다면 바로 입장하고, 크루를 처음 연다면 무료로 시작하세요.
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <CrewCodeJoinButton />
              <Link
                href="/login?tab=signup"
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-[14.5px] leading-snug font-extrabold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 sm:px-6 sm:text-[15.5px]"
              >
                회원가입 · 무료로 시작
              </Link>
            </div>
            <p className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12.5px] font-semibold text-slate-400">
              <span className="inline-flex items-center gap-1">
                <IconShield className="h-3.5 w-3.5 text-brand-500" /> 크루별 공간 분리
              </span>
              <span className="inline-flex items-center gap-1">
                <IconCalendar className="h-3.5 w-3.5 text-brand-500" /> 시즌제 크루대항전
              </span>
              <span className="inline-flex items-center gap-1">
                <IconUsers className="h-3.5 w-3.5 text-brand-500" /> 팀전·프로필 카드
              </span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Footer                                                                     */
/* -------------------------------------------------------------------------- */

function LandingFooter() {
  return (
    <footer className="border-t border-sky-100 bg-white" data-testid="site-footer">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div>
          <CrewOneLogo href="/" className="shrink-0" />
          <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-slate-400">
            전국 러닝 크루가 모이는 크루원 — 가민 자동 연동·크루방·광장·훈련표·대회 일정
          </p>
          <a href="mailto:contact@crewone.co.kr" className="mt-2 inline-flex text-[12px] font-bold text-slate-500 hover:text-blue-700">
            운영 문의 · contact@crewone.co.kr
          </a>
        </div>
        <nav
          className="flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] font-semibold text-slate-500"
          aria-label="바닥글 메뉴"
        >
          <a href="#features" className="transition hover:text-brand-700">
            핵심 기능
          </a>
          <a href="#live" className="transition hover:text-brand-700">
            실시간 대항전
          </a>
          <a href="#pricing" className="transition hover:text-brand-700">
            요금제
          </a>
          <Link href="/lounge" className="transition hover:text-brand-700">
            크루 광장
          </Link>
          <Link href="/hall" className="transition hover:text-brand-700">
            명예의 전당
          </Link>
          <Link href="/board" className="transition hover:text-brand-700">
            대항전 보드
          </Link>
          <Link href="/guides" data-testid="footer-guides" className="transition hover:text-brand-700">
            러닝 가이드
          </Link>
          <Link href="/terms" className="transition hover:text-brand-700">
            이용약관
          </Link>
          <Link href="/privacy" className="transition hover:text-brand-700">
            개인정보처리방침
          </Link>
          <Link href="/login?tab=login" className="transition hover:text-brand-700">
            로그인
          </Link>
          <Link href="/login?tab=signup" className="font-bold text-brand-700 transition hover:text-brand-800">
            회원가입
          </Link>
          <Link href="/en" data-testid="landing-en-link" className="font-bold text-blue-600 transition hover:text-blue-800">
            🌐 English
          </Link>
        </nav>
      </div>
      <div className="border-t border-sky-100">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-5 text-[12px] text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p>© 2026 CrewOne. All rights reserved.</p>
          <p>CrewOne — 전국 러닝 크루가 모이는 크루원</p>
        </div>
      </div>
    </footer>
  );
}
