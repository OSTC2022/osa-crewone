"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import {
  AGE_GROUP_TABS,
  GENDER_TABS,
  OFFICIAL_DISTANCES,
  REGION_FILTER_OPTIONS,
  type AgeTabId,
  type GenderTabId,
  type OfficialDistanceId,
} from "@/lib/official-records";

export type RankingCounts = {
  event: Record<string, number>;
  scope: { all: number; crew: number };
  age: Record<string, number>;
  gender: Record<string, number>;
  region: Record<string, number>;
};

type Props = {
  distance: OfficialDistanceId;
  scope: "all" | "crew";
  age: AgeTabId;
  gender: GenderTabId;
  region: string;
  hasCrew: boolean;
  myCrewName: string | null;
  counts: RankingCounts;
};

function pillClass(active: boolean) {
  return `inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-[12px] font-extrabold whitespace-nowrap transition-colors ${
    active
      ? "bg-blue-600 text-white shadow-sm"
      : "border border-sky-100 bg-white text-slate-600 hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700"
  }`;
}

/** 필터 행 — 한 줄 가로 슬라이드 (모바일에서 두 줄로 꺾이지 않음) */
const FILTER_ROW = "flex items-center gap-2";
const FILTER_LABEL = "w-12 shrink-0 text-[11px] font-extrabold text-slate-500";
const FILTER_SCROLL =
  "flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

function countClass(active: boolean) {
  return `text-[10.5px] font-bold ${active ? "text-blue-100" : "text-slate-400"}`;
}

/**
 * 개인전 공식기록 랭킹 다중 필터 — 범위 · 종목 · 나이대 · 성별 · 지역(활동 지역 시/도)을
 * 옵션 선택 방식으로 조합해 URL 쿼리로 반영한다. (필터를 바꾸면 1페이지로 이동)
 */
export function RankingFilterBar({
  distance,
  scope,
  age,
  gender,
  region,
  hasCrew,
  myCrewName,
  counts,
}: Props) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const rk = m.ranking;
  const ageLabel = (id: string): string => {
    if (locale !== "en") return AGE_GROUP_TABS.find((t) => t.id === id)?.label ?? id;
    switch (id) {
      case "all": return rk.ageAll;
      case "10s": return rk.age10s;
      case "20s": return rk.age20s;
      case "30s": return rk.age30s;
      case "40s": return rk.age40s;
      case "50plus": return rk.age50plus;
      default: return id;
    }
  };
  const genderLabel = (id: string): string =>
    locale === "en" ? (id === "male" ? rk.male : id === "female" ? rk.female : rk.ageAll) : (GENDER_TABS.find((g) => g.id === id)?.label ?? id);
  const provinceLabel = (id: string, fallback: string): string => (locale === "en" ? (rk.provinces[id] ?? fallback) : fallback);

  function buildHref(overrides: Partial<{ distance: OfficialDistanceId; scope: "all" | "crew"; age: AgeTabId; gender: GenderTabId; region: string }> = {}) {
    const p = new URLSearchParams();
    p.set("event", overrides.distance ?? distance);
    const s = overrides.scope ?? scope;
    if (s !== "all") p.set("scope", s);
    const a = overrides.age ?? age;
    if (a !== "all") p.set("age", a);
    const g = overrides.gender ?? gender;
    if (g !== "all") p.set("gender", g);
    const rg = overrides.region ?? region;
    if (rg !== "all") p.set("region", rg);
    return `/ranking?${p.toString()}`;
  }

  const active =
    scope !== "all" || age !== "all" || gender !== "all" || region !== "all" || distance !== "full";

  return (
    <section className="panel p-4 sm:p-5" data-testid="ranking-filters">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-extrabold text-slate-900">{rk.filterTitle}</h2>
        {active ? (
          <Link
            href="/ranking?event=full"
            data-testid="ranking-filter-reset"
            className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-extrabold text-slate-500 transition-colors hover:border-blue-300 hover:text-blue-700"
          >
            {rk.filterReset}
          </Link>
        ) : (
          <span className="text-[11px] font-semibold text-slate-400">{rk.filterHint}</span>
        )}
      </div>

      <div className="mt-3 space-y-3">
        {/* 범위 — 한 줄 가로 슬라이드 */}
        <div className={FILTER_ROW} role="group" aria-label={rk.filterScopeAria}>
          <span className={FILTER_LABEL}>{rk.filterScope}</span>
          <div className={FILTER_SCROLL} data-testid="ranking-scope-row">
            <Link
              href={buildHref({ scope: "all" })}
              data-testid="ranking-scope-all"
              aria-current={scope === "all" ? "true" : undefined}
              className={pillClass(scope === "all")}
            >
              {rk.allMembers} <span className={countClass(scope === "all")}>{counts.scope.all}</span>
            </Link>
            {hasCrew ? (
              <Link
                href={buildHref({ scope: "crew" })}
                data-testid="ranking-scope-crew"
                aria-current={scope === "crew" ? "true" : undefined}
                title={myCrewName ? formatMessage(rk.myCrewTitle, { crew: myCrewName }) : undefined}
                className={pillClass(scope === "crew")}
              >
                {rk.myCrew}{myCrewName ? ` (${myCrewName})` : ""}{" "}
                <span className={countClass(scope === "crew")}>{counts.scope.crew}</span>
              </Link>
            ) : (
              <span
                data-testid="ranking-scope-crew-disabled"
                className="inline-flex shrink-0 cursor-not-allowed items-center rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-1.5 text-[12px] font-bold whitespace-nowrap text-slate-400"
              >
                {rk.myCrewNone}
              </span>
            )}
          </div>
        </div>

        {/* 종목 — 한 줄 가로 슬라이드 */}
        <div className={FILTER_ROW} role="group" aria-label={rk.filterEventAria}>
          <span className={FILTER_LABEL}>{rk.filterEvent}</span>
          <div className={FILTER_SCROLL} data-testid="ranking-event-row">
            {OFFICIAL_DISTANCES.map((d) => {
              const isActive = d.id === distance;
              return (
                <Link
                  key={d.id}
                  href={buildHref({ distance: d.id })}
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`ranking-event-${d.id}`}
                  className={pillClass(isActive)}
                >
                  {d.label}
                  <span className={countClass(isActive)}>{counts.event[d.id] ?? 0}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 나이대 — 한 줄 가로 슬라이드 */}
        <div className={FILTER_ROW} role="group" aria-label={rk.filterAgeAria}>
          <span className={FILTER_LABEL}>{rk.filterAge}</span>
          <div className={FILTER_SCROLL} data-testid="ranking-age-row">
            {AGE_GROUP_TABS.map((t) => {
              const isActive = t.id === age;
              return (
                <Link
                  key={t.id}
                  href={buildHref({ age: t.id })}
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`ranking-age-${t.id}`}
                  className={pillClass(isActive)}
                >
                  {ageLabel(t.id)}
                  <span className={countClass(isActive)}>{counts.age[t.id] ?? 0}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 성별 + 지역 */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex w-full min-w-0 max-w-full items-center gap-2 sm:w-auto" role="group" aria-label={rk.filterGenderAria}>
            <span className={FILTER_LABEL}>{rk.filterGender}</span>
            <div className={FILTER_SCROLL} data-testid="ranking-gender-row">
              {GENDER_TABS.map((g) => {
                const isActive = g.id === gender;
                return (
                  <Link
                    key={g.id}
                    href={buildHref({ gender: g.id })}
                    role="tab"
                    aria-selected={isActive}
                    data-testid={`ranking-gender-${g.id}`}
                    className={pillClass(isActive)}
                  >
                    {genderLabel(g.id)}
                    <span className={countClass(isActive)}>{counts.gender[g.id] ?? 0}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex min-w-[200px] flex-1 items-center gap-2">
            <label htmlFor="ranking-region" className="shrink-0 text-[11px] font-extrabold text-slate-500">
              {rk.filterRegion}
            </label>
            <select
              id="ranking-region"
              data-testid="ranking-region-select"
              value={region}
              onChange={(e) => {
                router.push(buildHref({ region: e.target.value }), { scroll: false });
              }}
              className="field !w-auto min-w-0 flex-1 !py-1.5 text-[12px] font-bold"
            >
              <option value="all">{rk.allRegions}</option>
              {REGION_FILTER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {provinceLabel(opt.id, opt.label)} ({counts.region[opt.id] ?? 0})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </section>
  );
}
