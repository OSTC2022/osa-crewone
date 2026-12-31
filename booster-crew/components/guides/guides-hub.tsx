"use client";

import { useMemo, useState } from "react";

import { GuideCard } from "@/components/guides/guide-card";
import { GuidesCta } from "@/components/guides/guides-cta";
import type { GuideCardData, GuideCategory, GuideCategoryId } from "@/lib/guides";

type FilterId = "all" | GuideCategoryId;

/**
 * /guides 허브 — 카테고리 필터(전체 · 크루 운영 · 러닝·마라톤 · 보강운동 · 서비스 안내)와
 * 가이드 카드 목록. 390px 모바일에서 칩은 줄바꿈, 카드는 1열로 깔끔하게 보인다.
 */
export function GuidesHub({
  guides,
  categories,
}: {
  guides: GuideCardData[];
  categories: GuideCategory[];
}) {
  const [active, setActive] = useState<FilterId>("all");

  const counts = useMemo(() => {
    const map = new Map<FilterId, number>();
    map.set("all", guides.length);
    for (const category of categories) {
      map.set(
        category.id,
        guides.filter((guide) => guide.category === category.id).length,
      );
    }
    return map;
  }, [guides, categories]);

  const filtered = useMemo(
    () => (active === "all" ? guides : guides.filter((guide) => guide.category === active)),
    [guides, active],
  );

  const activeCategory = categories.find((category) => category.id === active) ?? null;

  return (
    <div data-testid="guides-hub">
      {/* HERO */}
      <section className="panel relative overflow-hidden p-5 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 to-sky-400" />
        <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CREW ONE RUNNING GUIDE</div>
        <h1 className="mt-1 text-[26px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[32px]">
          크루원 러닝 가이드
        </h1>
        <p className="mt-1.5 text-[13px] font-bold text-slate-500 sm:text-[14px]">
          크루 운영 · 러닝·마라톤 · 보강운동 · 서비스 안내
        </p>
        <p className="mt-3 max-w-2xl text-[12.5px] leading-relaxed text-slate-500 sm:text-[13.5px]">
          러닝 크루를 운영하는 데 필요한 일정·출석·투표 팁부터, VDOT 훈련 페이스와 하프마라톤 훈련 계획, 러너 보강운동 루틴,
          크루원(CrewOne) 무료 기능 안내까지 한곳에 모았어요. 무료로 읽어 보세요.
        </p>
      </section>

      {/* 필터 + 목록 */}
      <section className="mt-5 sm:mt-6" aria-label="가이드 목록">
        <div className="flex items-end justify-between gap-3">
          <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-slate-400">ALL GUIDES</p>
          <p className="text-[12px] font-bold text-slate-400" aria-live="polite" data-testid="guides-count">
            {activeCategory ? activeCategory.label : "전체"} · {filtered.length}편
          </p>
        </div>

        <div role="group" aria-label="카테고리 필터" className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="guide-filter-all"
            aria-pressed={active === "all"}
            onClick={() => setActive("all")}
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[12px] font-extrabold transition ${
              active === "all"
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
            }`}
          >
            전체
            <span className="text-[11px] font-bold opacity-70">{counts.get("all") ?? 0}</span>
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              data-testid={`guide-filter-${category.id}`}
              aria-pressed={active === category.id}
              onClick={() => setActive(category.id)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[12px] font-extrabold transition ${
                active === category.id
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
              }`}
            >
              {category.label}
              <span className="text-[11px] font-bold opacity-70">{counts.get(category.id) ?? 0}</span>
            </button>
          ))}
        </div>

        {activeCategory ? (
          <p className="mt-3 text-[12.5px] leading-relaxed text-slate-500">{activeCategory.description}</p>
        ) : null}

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="guides-grid">
          {filtered.map((guide) => (
            <GuideCard key={guide.slug} guide={guide} />
          ))}
        </div>
      </section>

      <GuidesCta />
    </div>
  );
}
