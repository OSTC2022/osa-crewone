"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { BadgeEmblem, TIER_BAR_CLASS, TIER_CHIP_CLASS, TIER_DETAIL_CLASS } from "@/components/badge-emblem";
import { CrewModal } from "@/components/crew-modal";
import { H_CHIP_ACTIVE, H_CHIP_CLASS, H_CHIP_IDLE } from "@/components/h-scroll-chips";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { localizeCrewBadgeCategory } from "@/lib/i18n/labels";
import { BADGE_TIERS } from "@/lib/badges";
import {
  CREW_BADGE_CATEGORIES,
  CREW_BADGE_CATEGORY_LABEL,
  countEarnedCrewBadges,
  pickNextGoalCrewBadge,
  pickTopEarnedCrewBadges,
  type CrewBadgeCategory,
  type CrewBadgeResult,
} from "@/lib/crew-badges";

type CategoryFilter = CrewBadgeCategory | "all";

/**
 * 크루 뱃지 컬렉션 보드 (31종 메탈릭 엠블럼)
 *  · 획득 현황 N / 31 · 수집 진행률 바 · 다음 목표 티저
 *  · 카테고리 필터 칩(한 줄 가로 슬라이드) + 획득만 토글 + 뱃지 그리드
 *  · 뱃지 클릭 → 획득 조건 상세 모달(detailAsModal=true) 또는 인라인 상세(detailAsModal=false)
 *  · /crew 뱃지 탭에서는 panel 로, MY CREW·크루방 카드 "전체 보기" 모달 안에서는 embedded 로 사용한다.
 */
export function CrewBadgeBoard({
  badges,
  embedded = false,
  detailAsModal = true,
}: {
  badges: CrewBadgeResult[];
  embedded?: boolean;
  detailAsModal?: boolean;
}) {
  const { locale, m } = useI18n();
  const cb = m.crewBadges;
  const tierLabel = (tier: CrewBadgeResult["tier"]) => (locale === "en" ? BADGE_TIERS[tier].en : BADGE_TIERS[tier].label);
  const [cat, setCat] = useState<CategoryFilter>("all");
  const [onlyEarned, setOnlyEarned] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalId, setModalId] = useState<string | null>(null);
  const inlineDetailRef = useRef<HTMLDivElement>(null);

  // 모달 안 보드(detailAsModal=false)에서 잠긴 뱃지를 탭하면 아래 인라인 상세(조건·진행률)가 보이도록 스크롤
  useEffect(() => {
    if (detailAsModal || !selectedId) return;
    const raf = window.requestAnimationFrame(() => {
      inlineDetailRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedId, detailAsModal]);

  const total = badges.length;
  const earnedCount = countEarnedCrewBadges(badges);
  const collectPct = total > 0 ? Math.round((earnedCount / total) * 100) : 0;
  const topEarned = useMemo(() => pickTopEarnedCrewBadges(badges, 4), [badges]);
  const nextGoal = useMemo(() => pickNextGoalCrewBadge(badges), [badges]);

  const counts = useMemo(() => {
    const map: Record<CategoryFilter, number> = {
      all: badges.length,
      size: 0,
      monthly: 0,
      total: 0,
      race: 0,
      activity: 0,
      battle: 0,
    };
    for (const b of badges) map[b.category] += 1;
    return map;
  }, [badges]);

  const filtered = useMemo(
    () => badges.filter((b) => (cat === "all" || b.category === cat) && (!onlyEarned || b.earned)),
    [badges, cat, onlyEarned],
  );

  const selected = selectedId ? (badges.find((b) => b.id === selectedId) ?? null) : null;
  const modalBadge = modalId ? (badges.find((b) => b.id === modalId) ?? null) : null;

  function pickBadge(id: string) {
    if (detailAsModal) setModalId(id);
    else setSelectedId((cur) => (cur === id ? null : id));
  }

  const detailBody = (b: CrewBadgeResult) => (
    <div className="flex items-start gap-3">
      <BadgeEmblem badge={b} earned={b.earned} size={68} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[15px] font-extrabold text-slate-900">{b.name}</span>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${TIER_CHIP_CLASS[b.tier]}`}>
            {tierLabel(b.tier)}
          </span>
          {b.earned ? (
            <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
              {cb.earnedBadge}
            </span>
          ) : (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              {cb.unearnedBadge}
            </span>
          )}
          <span className="text-[10.5px] font-bold text-slate-500">
            · {localizeCrewBadgeCategory(b.category, locale, CREW_BADGE_CATEGORY_LABEL[b.category])}
          </span>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">
          {b.hint}
          <span className="mt-1 block text-slate-500">
            {cb.requirementLabel} · <b className="text-slate-800">{b.requirement}</b>
          </span>
        </p>
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/80 ring-1 ring-black/5">
          <div
            className={`h-full rounded-full ${TIER_BAR_CLASS[b.tier]}`}
            style={{ width: `${b.earned ? 100 : Math.max(4, Math.min(99, b.progressPct))}%` }}
          />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-bold text-slate-600">
          <span>{b.progressLabel}</span>
          <span className="shrink-0 tabular-nums text-slate-500">{b.earned ? 100 : b.progressPct}%</span>
        </div>
        {b.earned && b.achievedLabel ? (
          <p className="mt-1 text-[11px] font-bold text-emerald-700">✓ {b.achievedLabel}</p>
        ) : null}
      </div>
    </div>
  );

  const content = (
    <div
      data-testid="crew-badge-board"
      data-embedded={embedded ? "true" : "false"}
      data-category={cat}
      data-only-earned={onlyEarned ? "true" : "false"}
    >
      {/* 헤더 — 제목 · 획득 카운트 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="whitespace-nowrap text-[15px] font-extrabold text-slate-900">{cb.title}</h2>
          <span
            data-testid="crew-badge-earned-count"
            className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-sky-100"
          >
            {cb.earnedPrefix}
            <b className="text-blue-700">{earnedCount}</b>
            {formatMessage(cb.totalSuffix, { total })}
          </span>
        </div>
        <span className="rounded-full border border-sky-100 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-500">
          {formatMessage(cb.scaleNote, { total })}
        </span>
      </div>

      {/* 수집 진행률 바 */}
      <div className="mt-2.5 flex items-center gap-2" data-testid="crew-badge-collect-progress">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-sky-100">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 transition-[width] duration-500"
            style={{ width: `${Math.max(collectPct, earnedCount > 0 ? 3 : 0)}%` }}
          />
        </div>
        <span className="shrink-0 text-[10px] font-extrabold tabular-nums text-slate-500">{collectPct}%</span>
      </div>

      {/* 대표 미니 엠블럼 + 다음 목표 티저 */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2" data-testid="crew-badge-summary-row">
        <div className="flex shrink-0 items-center gap-1">
          {topEarned.length > 0 ? (
            topEarned.map((b) => (
              <span key={b.id} data-testid={`crew-badge-preview-${b.id}`} title={`${b.name} · ${tierLabel(b.tier)}`}>
                <BadgeEmblem badge={b} earned size={28} />
              </span>
            ))
          ) : (
            <span className="text-[11px] font-bold text-slate-400">{cb.noEarnedYet}</span>
          )}
        </div>
        <div
          data-testid="crew-badge-next-goal"
          className="min-w-0 flex-1 text-right text-[10.5px] leading-tight font-bold text-slate-500 sm:text-[11px]"
        >
          {nextGoal ? (
            <>
              {cb.nextGoal}
              <span className="font-extrabold text-blue-700">{nextGoal.name}</span>
              <span className="text-slate-400"> · </span>
              <span className="whitespace-nowrap tabular-nums text-slate-600">{nextGoal.progressShort}</span>
            </>
          ) : (
            cb.allDone
          )}
        </div>
      </div>

      {/* 카테고리 필터 칩 — 한 줄 가로 슬라이드 */}
      <div
        className="no-scrollbar -mx-0.5 mt-3.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto scroll-smooth px-0.5 py-0.5 pb-1 snap-x snap-proximity"
        data-testid="crew-badge-category-chips"
        role="tablist"
        aria-label={cb.catAria}
      >
        <button
          type="button"
          role="tab"
          aria-selected={cat === "all"}
          data-testid="crew-badge-chip-all"
          onClick={() => setCat("all")}
          className={`${H_CHIP_CLASS} ${cat === "all" ? H_CHIP_ACTIVE : H_CHIP_IDLE}`}
        >
          {formatMessage(cb.chipAll, { count: counts.all })}
        </button>
        {CREW_BADGE_CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            role="tab"
            aria-selected={cat === c.key}
            data-testid={`crew-badge-chip-${c.key}`}
            onClick={() => setCat(c.key)}
            className={`${H_CHIP_CLASS} ${cat === c.key ? H_CHIP_ACTIVE : H_CHIP_IDLE}`}
          >
            {localizeCrewBadgeCategory(c.key, locale, c.label)} ({counts[c.key]})
          </button>
        ))}
      </div>

      {/* 등급 안내 + 획득만 토글 */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold text-slate-500">
          {(["bronze", "silver", "gold", "platinum", "legend"] as const).map((t) => (
            <span key={t} className="inline-flex items-center gap-1 whitespace-nowrap">
              <i
                aria-hidden="true"
                className="inline-block h-2 w-2 rounded-full"
                style={{ background: `linear-gradient(135deg, ${BADGE_TIERS[t].stops.join(",")})` }}
              />
              {tierLabel(t)}
            </span>
          ))}
        </div>
        <button
          type="button"
          data-testid="crew-badge-only-earned"
          aria-pressed={onlyEarned}
          onClick={() => setOnlyEarned((v) => !v)}
          className={`shrink-0 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition-colors ${
            onlyEarned
              ? "border-blue-500 bg-blue-50 text-blue-700"
              : "border-sky-100 bg-white text-slate-500 hover:border-blue-300"
          }`}
        >
          {onlyEarned ? "✓ " : ""}{cb.onlyEarned}
        </button>
      </div>

      {/* 뱃지 그리드 */}
      {filtered.length > 0 ? (
        <div
          className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10"
          data-testid="crew-badge-grid"
        >
          {filtered.map((b) => {
            const isSelected = !detailAsModal && selected?.id === b.id;
            return (
              <button
                key={b.id}
                type="button"
                data-testid={`crew-badge-${b.id}`}
                data-earned={b.earned ? "true" : "false"}
                data-tier={b.tier}
                data-category={b.category}
                aria-pressed={isSelected}
                onClick={() => pickBadge(b.id)}
                className={`group flex flex-col items-center gap-1.5 rounded-xl p-1.5 pt-2 text-center transition-colors ${
                  isSelected ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-sky-50/70"
                }`}
                title={`${b.name} · ${tierLabel(b.tier)} — ${b.requirement}`}
              >
                <BadgeEmblem
                  badge={b}
                  earned={b.earned}
                  size={58}
                  className="transition-transform duration-200 group-hover:scale-105"
                />
                <span
                  className={`line-clamp-2 min-h-[24px] w-full text-[10px] leading-[1.2] font-extrabold sm:text-[10.5px] ${
                    b.earned ? "text-slate-800" : "text-slate-400"
                  }`}
                >
                  {b.name}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p
          data-testid="crew-badge-empty-filter"
          className="mt-4 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-5 text-center text-[12px] font-bold text-slate-500"
        >
          {cb.emptyFilter}
          {onlyEarned ? cb.emptyFilterHint : ""}
        </p>
      )}

      {/* 인라인 상세 (모달 안 보드에서 사용) */}
      {!detailAsModal && selected ? (
        <div
          ref={inlineDetailRef}
          data-testid="crew-badge-detail-inline"
          data-badge-id={selected.id}
          data-earned={selected.earned ? "true" : "false"}
          data-tier={selected.tier}
          className={`mt-4 rounded-2xl border p-3.5 ${TIER_DETAIL_CLASS[selected.tier]}`}
        >
          {detailBody(selected)}
        </div>
      ) : null}

      {/* 뱃지 상세 모달 (/crew 뱃지 탭) */}
      {detailAsModal ? (
        <CrewModal
          open={modalBadge != null}
          onOpenChange={(open) => {
            if (!open) setModalId(null);
          }}
          title={
            <span data-testid="crew-badge-detail-modal-title">
              {modalBadge ? `${modalBadge.emoji} ${modalBadge.name}` : cb.modalTitleFallback}
            </span>
          }
          description={cb.modalDesc}
          maxWidthClass="max-w-md"
          footer={
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              onClick={() => setModalId(null)}
            >
              {cb.close}
            </button>
          }
        >
          {modalBadge ? (
            <div
              data-testid="crew-badge-detail-modal"
              data-badge-id={modalBadge.id}
              data-earned={modalBadge.earned ? "true" : "false"}
              data-tier={modalBadge.tier}
              className={`rounded-2xl border p-3.5 ${TIER_DETAIL_CLASS[modalBadge.tier]}`}
            >
              {detailBody(modalBadge)}
            </div>
          ) : null}
        </CrewModal>
      ) : null}
    </div>
  );

  if (embedded) return content;
  return (
    <section className="panel overflow-hidden p-4 sm:p-5" id="crew-badges" data-testid="crew-badge-board-section">
      {content}
    </section>
  );
}
