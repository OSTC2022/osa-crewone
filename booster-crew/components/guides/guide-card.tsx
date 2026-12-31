"use client";

import Link from "next/link";

import { useI18n } from "@/components/i18n/locale-provider";
import type { GuideCardData, GuideCategoryId } from "@/lib/guides";
import { localizeGuideCategoryLabel } from "@/lib/i18n/labels";
import { formatMessage } from "@/lib/i18n/messages";

/** 카테고리별 배지 색 — 크루원 블루 계열 안에서 구분 */
const CATEGORY_BADGE_CLASS: Record<GuideCategoryId, string> = {
  crew: "border-sky-200 bg-sky-50 text-sky-700",
  running: "border-blue-200 bg-blue-50 text-blue-700",
  strength: "border-indigo-200 bg-indigo-50 text-indigo-700",
  service: "border-cyan-200 bg-cyan-50 text-cyan-700",
};

export function GuideCategoryBadge({
  category,
  label,
  className = "",
}: {
  category: GuideCategoryId;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold tracking-tight ${CATEGORY_BADGE_CLASS[category]} ${className}`}
    >
      {label}
    </span>
  );
}

export function GuideCard({ guide }: { guide: GuideCardData }) {
  const { locale, m } = useI18n();
  const gt = m.guides;
  return (
    <Link
      href={`/guides/${guide.slug}`}
      data-testid={`guide-card-${guide.slug}`}
      className="panel group flex h-full flex-col p-4 transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-[0_18px_40px_-22px_rgba(37,99,235,0.35)] sm:p-5"
    >
      <div className="flex items-center gap-2">
        <GuideCategoryBadge
          category={guide.category}
          label={localizeGuideCategoryLabel(guide.category, locale, guide.categoryLabel)}
        />
        <span className="text-[11px] font-semibold text-slate-400">
          {formatMessage(gt.readingTime, { minutes: guide.readingMinutes })}
        </span>
      </div>
      <h3 className="mt-2.5 text-[15px] leading-snug font-extrabold tracking-tight text-slate-900 group-hover:text-blue-700 sm:text-[16px]">
        {guide.title}
      </h3>
      <p className="mt-2 line-clamp-3 text-[12.5px] leading-relaxed text-slate-500">{guide.description}</p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-[11.5px] font-bold text-slate-400">
        <span>{formatMessage(gt.updated, { date: guide.updatedAt.replace(/-/g, ".") })}</span>
        <span className="inline-flex items-center gap-0.5 text-blue-600">
          {gt.readMore}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </span>
      </div>
    </Link>
  );
}
