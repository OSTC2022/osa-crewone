"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { BadgeNameTooltip, useBadgeTooltip } from "@/components/badge-tooltip";
import { BadgeEmblem, TIER_BAR_CLASS, TIER_CHIP_CLASS, TIER_DETAIL_CLASS } from "@/components/badge-emblem";
import { H_CHIP_ACTIVE, H_CHIP_CLASS, H_CHIP_IDLE } from "@/components/h-scroll-chips";
import {
  BADGE_CATEGORIES,
  BADGE_CATEGORY_LABEL,
  BADGE_TIERS,
  BADGE_TIER_ORDER,
  countEarnedBadges,
  pickMiniRowBadges,
  pickNextGoalBadge,
  pickTopEarnedBadges,
  type BadgeCategory,
  type MemberBadgeResult,
} from "@/lib/badges";

type CategoryFilter = BadgeCategory | "all";

/**
 * /me — 나의 뱃지 컬렉션 (50종 메탈릭 뱃지)
 *  · 기본 상태 = 접힘: 획득 N / 50 · 수집 진행률 바 · 대표 미니 엠블럼 4개 · "다음 목표" 1줄 티저
 *  · [50종 보기 ▾] 를 누르면 카테고리 칩(가로 1줄 슬라이드) + 등급별 메탈릭 엠블럼 그리드 + 상세 진행률 카드
 */
export function BadgeCollection({ badges }: { badges: MemberBadgeResult[] }) {
  const [expanded, setExpanded] = useState(false);
  const [cat, setCat] = useState<CategoryFilter>("all");
  const [onlyEarned, setOnlyEarned] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  // 잠긴(미획득) 뱃지를 탭하면 아래 상세 카드(조건·진행률)가 화면 밖일 수 있어 부드럽게 보이도록 스크롤
  useEffect(() => {
    if (!selectedId) return;
    const raf = window.requestAnimationFrame(() => {
      detailRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedId]);

  const total = badges.length;
  const earnedCount = countEarnedBadges(badges);
  const collectPct = total > 0 ? Math.round((earnedCount / total) * 100) : 0;
  const topEarned = useMemo(() => pickTopEarnedBadges(badges, 4), [badges]);
  const nextGoal = useMemo(() => pickNextGoalBadge(badges), [badges]);

  const counts = useMemo(() => {
    const map: Record<CategoryFilter, number> = {
      all: badges.length,
      pb: 0,
      mileage: 0,
      streak: 0,
      community: 0,
      special: 0,
    };
    for (const b of badges) map[b.category] += 1;
    return map;
  }, [badges]);

  const filtered = useMemo(
    () => badges.filter((b) => (cat === "all" || b.category === cat) && (!onlyEarned || b.earned)),
    [badges, cat, onlyEarned],
  );
  const selected = selectedId ? (badges.find((b) => b.id === selectedId) ?? null) : null;

  function chooseCategory(next: CategoryFilter) {
    setCat(next);
    setSelectedId(null);
  }

  return (
    <section
      className="panel overflow-hidden p-4 sm:p-5"
      id="badges"
      data-testid="badge-collection"
      data-expanded={expanded ? "true" : "false"}
    >
      {/* 헤더 — 제목 · 획득 카운트 · 토글 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="whitespace-nowrap text-[15px] font-extrabold text-slate-900">🏅 나의 뱃지 컬렉션</h2>
          <span
            data-testid="badge-earned-count"
            className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-sky-100"
          >
            획득 <b className="text-blue-700">{earnedCount}</b> / {total}
          </span>
        </div>
        <button
          type="button"
          data-testid="badge-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-[11.5px] font-extrabold transition-colors ${
            expanded
              ? "border-sky-200 bg-white text-slate-600 hover:bg-sky-50"
              : "border-blue-500 bg-blue-50 text-blue-700 hover:bg-blue-100"
          }`}
        >
          {expanded ? "접기 ▴" : "50종 보기 ▾"}
        </button>
      </div>

      {/* 얇은 수집 진행률 바 */}
      <div className="mt-2.5 flex items-center gap-2" data-testid="badge-collect-progress">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-sky-100">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 transition-[width] duration-500"
            style={{ width: `${Math.max(collectPct, earnedCount > 0 ? 3 : 0)}%` }}
          />
        </div>
        <span className="shrink-0 text-[10px] font-extrabold text-slate-500 tabular-nums">{collectPct}%</span>
      </div>

      {/* 접힘 요약 — 대표 미니 엠블럼 4개 + "다음 목표" 1줄 티저 */}
      {!expanded && (
        <div className="mt-3 flex items-center justify-between gap-2" data-testid="badge-collapsed-summary">
          <div className="flex shrink-0 items-center gap-1">
            {topEarned.length > 0 ? (
              topEarned.map((b) => (
                <span key={b.id} data-testid={`badge-preview-${b.id}`} title={`${b.name} · ${BADGE_TIERS[b.tier].label}`}>
                  <BadgeEmblem badge={b} earned size={26} />
                </span>
              ))
            ) : (
              <span className="text-[11px] font-bold text-slate-400">첫 뱃지에 도전해 보세요</span>
            )}
          </div>
          <div
            data-testid="badge-next-goal"
            className="min-w-0 flex-1 text-right text-[10.5px] leading-tight font-bold text-slate-500 sm:text-[11px]"
          >
            {nextGoal ? (
              <>
                다음 목표: <span className="font-extrabold text-blue-700">{nextGoal.name}</span>
                <span className="text-slate-400"> · </span>
                <span className="whitespace-nowrap tabular-nums text-slate-600">{nextGoal.progressShort}</span>
              </>
            ) : (
              "50종 뱃지 컬렉션 완성! 🎉"
            )}
          </div>
        </div>
      )}

      {/* 펼침 영역 */}
      {expanded && (
        <div className="mt-3 animate-pop" data-testid="badge-expanded">
          {/* 카테고리 필터 칩 — 가로 1줄 슬라이드 */}
          <div
            className="no-scrollbar -mx-0.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto scroll-smooth px-0.5 py-0.5 pb-1 snap-x snap-proximity"
            data-testid="badge-category-chips"
            role="tablist"
            aria-label="뱃지 카테고리"
          >
            <button
              type="button"
              role="tab"
              aria-selected={cat === "all"}
              data-testid="badge-chip-all"
              onClick={() => chooseCategory("all")}
              className={`${H_CHIP_CLASS} ${cat === "all" ? H_CHIP_ACTIVE : H_CHIP_IDLE}`}
            >
              전체 ({counts.all})
            </button>
            {BADGE_CATEGORIES.map((c) => (
              <button
                key={c.key}
                type="button"
                role="tab"
                aria-selected={cat === c.key}
                data-testid={`badge-chip-${c.key}`}
                onClick={() => chooseCategory(c.key)}
                className={`${H_CHIP_CLASS} ${cat === c.key ? H_CHIP_ACTIVE : H_CHIP_IDLE}`}
              >
                {c.label} ({counts[c.key]})
              </button>
            ))}
          </div>

          {/* 등급 안내 + 획득만 토글 */}
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold text-slate-500">
              {BADGE_TIER_ORDER.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 whitespace-nowrap">
                  <i
                    aria-hidden="true"
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ background: `linear-gradient(135deg, ${BADGE_TIERS[t].stops.join(",")})` }}
                  />
                  {BADGE_TIERS[t].label}
                </span>
              ))}
            </div>
            <button
              type="button"
              data-testid="badge-only-earned"
              aria-pressed={onlyEarned}
              onClick={() => {
                setOnlyEarned((v) => !v);
                setSelectedId(null);
              }}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition-colors ${
                onlyEarned
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-sky-100 bg-white text-slate-500 hover:border-blue-300"
              }`}
            >
              {onlyEarned ? "✓ " : ""}획득만
            </button>
          </div>

          {/* 뱃지 그리드 */}
          {filtered.length > 0 ? (
            <div
              className="mt-3 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10"
              data-testid="badge-grid"
            >
              {filtered.map((b) => {
                const isSelected = selected?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    data-testid={`badge-${b.id}`}
                    data-earned={b.earned ? "true" : "false"}
                    data-tier={b.tier}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedId(b.id)}
                    className={`group flex flex-col items-center gap-1.5 rounded-xl p-1.5 pt-2 text-center transition-colors ${
                      isSelected ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-sky-50/70"
                    }`}
                    title={`${b.name} · ${BADGE_TIERS[b.tier].label} — ${b.requirement}`}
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
              data-testid="badge-empty-filter"
              className="mt-4 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-5 text-center text-[12px] font-bold text-slate-500"
            >
              이 조건에 해당하는 뱃지가 아직 없어요. {onlyEarned ? "획득만 보기를 꺼 보세요." : ""}
            </p>
          )}

          {/* 뱃지 상세 — 조건 · 등급 · 진행률 */}
          {selected && (
            <div
              ref={detailRef}
              data-testid="badge-detail"
              data-badge-id={selected.id}
              data-earned={selected.earned ? "true" : "false"}
              data-tier={selected.tier}
              className={`mt-4 rounded-2xl border p-3.5 ${TIER_DETAIL_CLASS[selected.tier]}`}
            >
              <div className="flex items-start gap-3">
                <BadgeEmblem badge={selected} earned={selected.earned} size={64} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[14px] font-extrabold text-slate-900">{selected.name}</span>
                    <span
                      data-testid="badge-detail-tier"
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                        TIER_CHIP_CLASS[selected.tier]
                      }`}
                    >
                      {BADGE_TIERS[selected.tier].label}
                    </span>
                    {selected.earned ? (
                      <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                        획득 완료
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        미획득
                      </span>
                    )}
                    <span className="text-[10.5px] font-bold text-slate-500">
                      · {BADGE_CATEGORY_LABEL[selected.category]}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600">
                    {selected.hint}
                    <span className="mt-0.5 block text-slate-500">
                      조건 · <b className="text-slate-800">{selected.requirement}</b>
                    </span>
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/80 ring-1 ring-black/5">
                    <div
                      className={`h-full rounded-full ${TIER_BAR_CLASS[selected.tier]}`}
                      style={{
                        width: `${selected.earned ? 100 : Math.max(4, Math.min(99, selected.progressPct))}%`,
                      }}
                    />
                  </div>
                  <div
                    data-testid="badge-progress-label"
                    className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] font-bold text-slate-600"
                  >
                    <span>{selected.progressLabel}</span>
                    <span className="shrink-0 text-slate-500 tabular-nums">
                      {selected.earned ? 100 : selected.progressPct}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** MY CARD · 프로필 모달용 — 상위 등급 순 대표 획득 뱃지 최대 N개 미니 칩 (pickedIds: MY CARD 꾸미기에서 직접 고른 대표 뱃지) */
export function MemberBadgeMiniRow({
  badges,
  max = 3,
  testId = "member-badges-mini",
  pickedIds,
  showZero = false,
  iconSize = 26,
  boxSize = 32,
  hideZeroMore = false,
  gapClassName = "gap-1",
}: {
  badges: MemberBadgeResult[];
  max?: number;
  testId?: string;
  /** MY CARD 꾸미기에서 고른 대표 뱃지 id 목록 — 획득한 뱃지만 순서대로 최대 max개 표시 */
  pickedIds?: string[];
  /** 획득 뱃지가 0개일 때 빈 박스 대신 `+0` 원형 카운터만 표시 */
  showZero?: boolean;
  /** 뱃지 아이콘 지름(px) — 기본 26 · MY CARD 38 */
  iconSize?: number;
  /** 뱃지 칸(원형 버튼) 지름(px) — 기본 32 · MY CARD 38 (크루 엠블럼과 같은 칸 크기) */
  boxSize?: number;
  /** 남은 뱃지가 0개일 때 `+N` 원형 카운터 숨김 (획득 0개 + showZero 면 `+0` 유지) */
  hideZeroMore?: boolean;
  /** 칸 사이 간격 클래스 (기본 gap-1 · MY CARD gap-1.5) */
  gapClassName?: string;
}) {
  const { tip, showTip, hideHover, closeTip } = useBadgeTooltip();
  const total = countEarnedBadges(badges);
  if (total === 0 && !showZero) return null;
  // 고른 대표 뱃지(선택 순서) → 모자란 자리는 상위 등급 획득 뱃지로 채운다 (MY CARD 는 max=1 이라 1순위 1개만)
  const top = pickMiniRowBadges(badges, max, pickedIds);
  // 표시한 뱃지 외 남는 획득 뱃지 수 — 0이어도 `+0` 원형 카운터를 항상 보여준다(MY CARD hideZeroMore 면 숨김)
  const rest = total - top.length;
  const showMore = !hideZeroMore || rest > 0 || total === 0;
  // `+N` 원형 배지 — 뱃지 칸과 균형을 맞춘 크기·글자 (기본 28px · MY CARD 38px)
  const moreSize = boxSize >= 36 ? boxSize : 28;
  const moreFontClass = boxSize >= 36 ? "text-[12px]" : "text-[10.5px]";
  return (
    <div data-testid={testId} className={`flex flex-wrap items-center ${gapClassName}`}>
      {top.map((b) => (
        <span
          key={b.id}
          role="button"
          tabIndex={0}
          data-testid={`mini-badge-${b.id}`}
          data-tier={b.tier}
          aria-label={b.name}
          style={{ width: boxSize, height: boxSize }}
          onPointerEnter={(e) => {
            if (e.pointerType !== "mouse") return;
            if (tip?.pinned) return;
            showTip(b.id, b.name, e.currentTarget, false);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType !== "mouse") return;
            hideHover(b.id);
          }}
          onClick={(e) => {
            // 카드 전체 Link 이동을 가로지 않는다 — 아이콘은 툴봇만
            e.preventDefault();
            e.stopPropagation();
            const el = e.currentTarget;
            if (tip && tip.id === b.id) {
              if (tip.pinned) {
                closeTip();
                return;
              }
              showTip(b.id, b.name, el, true);
              return;
            }
            showTip(b.id, b.name, el, true);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            if (tip && tip.id === b.id) closeTip();
            else showTip(b.id, b.name, e.currentTarget, true);
          }}
          className="inline-flex shrink-0 aspect-square cursor-pointer items-center justify-center rounded-full p-0 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 active:scale-95"
        >
          <BadgeEmblem badge={b} earned size={iconSize} />
        </span>
      ))}
      {showMore ? (
        <span
          data-testid={`${testId}-more`}
          data-remaining={rest}
          aria-label={rest > 0 ? `뱃지 ${rest}개 더` : "전체 뱃지 보기"}
          style={{ width: moreSize, height: moreSize }}
          className={`flex shrink-0 aspect-square items-center justify-center rounded-full border border-slate-200 bg-white/80 p-0 leading-none font-extrabold tabular-nums ${moreFontClass} ${
            rest > 0 ? "text-slate-500" : "text-slate-400"
          }`}
        >
          +{rest}
        </span>
      ) : null}
      <BadgeNameTooltip tip={tip} testId={`${testId}-badge-tip`} />
    </div>
  );
}
