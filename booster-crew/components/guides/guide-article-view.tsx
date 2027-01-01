import Link from "next/link";

import { IconArrowRight, IconCheck } from "@/components/crewone-icons";
import { GuideCard, GuideCategoryBadge } from "@/components/guides/guide-card";
import { GuidesCta } from "@/components/guides/guides-cta";
import {
  STRENGTH_BLIND_HREF,
  getGuideCategory,
  isAllowedGuideHref,
  type Guide,
  type GuideCardData,
  type GuideSection,
} from "@/lib/guides";
import { localizeGuideCategoryLabel } from "@/lib/i18n/labels";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import { getRequestLocale } from "@/lib/i18n/server";

function formatDate(value: string) {
  return value.replace(/-/g, ".");
}

function GuideSectionBlock({ section }: { section: GuideSection }) {
  return (
    <section id={section.id} className="scroll-mt-20">
      <h2 className="text-[18px] leading-snug font-extrabold tracking-tight text-slate-900 sm:text-[20px]">
        {section.heading}
      </h2>

      {section.paragraphs?.map((paragraph) => (
        <p key={paragraph.slice(0, 40)} className="mt-3 text-[13.5px] leading-[1.85] break-keep text-slate-700">
          {paragraph}
        </p>
      ))}

      {section.bullets ? (
        <ul className="mt-3.5 space-y-2">
          {section.bullets.map((item) => (
            <li key={item.slice(0, 40)} className="flex gap-2.5">
              <span
                aria-hidden="true"
                className="mt-[0.62rem] h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500"
              />
              <span className="min-w-0 flex-1 text-[13.5px] leading-[1.8] break-keep text-slate-700">{item}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {section.numbered ? (
        <ol className="mt-4 space-y-3.5">
          {section.numbered.map((item, index) => (
            <li key={item.title} className="flex gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-[11.5px] font-extrabold text-blue-700 ring-1 ring-blue-100"
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] leading-snug font-extrabold break-keep text-slate-900">{item.title}</p>
                <p className="mt-1 text-[13.5px] leading-[1.8] break-keep text-slate-600">{item.body}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {section.table ? (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-sky-100">
          <table className="w-full min-w-[520px] border-collapse text-left text-[12.5px]">
            {section.table.caption ? <caption className="sr-only">{section.table.caption}</caption> : null}
            <thead>
              <tr className="border-b border-sky-100 bg-sky-50/70 text-[11.5px] text-slate-500">
                {section.table.headers.map((header) => (
                  <th key={header} scope="col" className="px-3.5 py-2.5 font-extrabold whitespace-nowrap">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {section.table.rows.map((row) => (
                <tr key={row.join("|")} className="border-b border-sky-50 last:border-0">
                  {row.map((cell, cellIndex) => (
                    <td
                      key={`${cellIndex}-${cell.slice(0, 16)}`}
                      className={`px-3.5 py-2.5 align-top leading-relaxed text-slate-700 ${
                        cellIndex === 0 ? "font-extrabold whitespace-nowrap text-slate-900" : ""
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {section.tip ? (
        <p className="mt-4 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-[12.5px] leading-relaxed break-keep text-slate-600">
          <span className="mr-1.5 font-extrabold text-blue-600">TIP</span>
          {section.tip}
        </p>
      ) : null}
    </section>
  );
}

export async function GuideArticleView({
  guide,
  related,
  hideStrength = false,
}: {
  guide: Guide;
  related: GuideCardData[];
  /** 🔒 일반 회원(비관리자) — 보강운동(/strength) 내부 링크를 숨긴다 */
  hideStrength?: boolean;
}) {
  const locale = await getRequestLocale();
  const gt = getMessages(locale).guides;
  const category = getGuideCategory(guide.category);
  const categoryLabel = localizeGuideCategoryLabel(category.id, locale, category.label);
  const toc = [
    ...guide.sections.map((section) => ({ id: section.id, label: section.heading })),
    { id: "checklist", label: guide.checklist.title },
    { id: "faq", label: gt.faqTitle },
  ];
  const resources = guide.resources.filter(
    (resource) => isAllowedGuideHref(resource.href) && !(hideStrength && resource.href === STRENGTH_BLIND_HREF),
  );

  return (
    <article className="mx-auto max-w-3xl" data-testid="guide-article">
      <nav aria-label="breadcrumb">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] font-semibold text-slate-400">
          <li>
            <Link href="/" className="transition-colors hover:text-blue-700">
              {gt.breadcrumbHome}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>
            <Link href="/guides" className="transition-colors hover:text-blue-700">
              {gt.breadcrumbGuides}
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="text-slate-600">
            {categoryLabel}
          </li>
        </ol>
      </nav>

      <header className="panel relative mt-4 overflow-hidden p-5 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 to-sky-400" />
        <div className="flex flex-wrap items-center gap-2">
          <GuideCategoryBadge category={guide.category} label={categoryLabel} />
          <span className="text-[11.5px] font-semibold text-slate-400">
            {formatMessage(gt.readingTime, { minutes: guide.readingMinutes })}
          </span>
          <span className="text-[11.5px] text-slate-300" aria-hidden="true">
            ·
          </span>
          <time dateTime={guide.updatedAt} className="text-[11.5px] font-semibold text-slate-400">
            {formatMessage(gt.updated, { date: formatDate(guide.updatedAt) })}
          </time>
        </div>
        <h1 className="mt-2.5 text-[24px] leading-tight font-extrabold tracking-tight break-keep text-slate-900 sm:text-[30px]">
          {guide.title}
        </h1>
        <p className="mt-3 text-[13.5px] leading-[1.85] break-keep text-slate-600 sm:text-[14.5px]">{guide.lead}</p>
      </header>

      {/* 핵심 요약 */}
      <section aria-labelledby="guide-key-points" className="panel mt-5 p-5 sm:p-6">
        <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">KEY POINTS</p>
        <h2 id="guide-key-points" className="mt-1 text-[16px] font-extrabold tracking-tight text-slate-900">
          {gt.keyPoints}
        </h2>
        <ul className="mt-3 space-y-2">
          {guide.keyPoints.map((point) => (
            <li key={point.slice(0, 40)} className="flex items-start gap-2.5">
              <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <span className="min-w-0 flex-1 text-[13px] leading-[1.75] break-keep text-slate-700">{point}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* 목차 */}
      <nav aria-label={gt.tocAria} className="panel-soft mt-4 p-4 sm:p-5">
        <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-slate-400">CONTENTS</p>
        <ol className="mt-2 grid gap-1.5 text-[12.5px] font-bold text-slate-600">
          {toc.map((item) => (
            <li key={item.id}>
              <a href={`#${item.id}`} className="transition-colors hover:text-blue-700">
                {item.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {/* 본문 */}
      <div className="panel mt-5 space-y-9 p-5 sm:p-8">
        {guide.sections.map((section) => (
          <GuideSectionBlock key={section.id} section={section} />
        ))}
      </div>

      {/* 체크리스트 */}
      <section
        id="checklist"
        aria-labelledby="guide-checklist-title"
        className="panel mt-5 scroll-mt-20 p-5 sm:p-6"
      >
        <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CHECKLIST</p>
        <h2 id="guide-checklist-title" className="mt-1 text-[18px] font-extrabold tracking-tight text-slate-900">
          {guide.checklist.title}
        </h2>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {guide.checklist.items.map((item) => (
            <li
              key={item.slice(0, 40)}
              className="flex items-start gap-2.5 rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2.5"
            >
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border border-blue-300 bg-white"
              >
                <IconCheck className="h-3 w-3 text-blue-600" />
              </span>
              <span className="min-w-0 flex-1 text-[12.5px] leading-[1.7] break-keep text-slate-700">{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ */}
      <section id="faq" aria-labelledby="guide-faq-title" className="panel mt-5 scroll-mt-20 p-5 sm:p-6">
        <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">FAQ</p>
        <h2 id="guide-faq-title" className="mt-1 text-[18px] font-extrabold tracking-tight text-slate-900">
          {gt.faqTitle}
        </h2>
        <div className="mt-3 divide-y divide-sky-100">
          {guide.faqs.map((faq) => (
            <details key={faq.question} className="group py-3">
              <summary className="cursor-pointer list-none text-[13.5px] leading-snug font-extrabold break-keep text-slate-800 marker:content-none">
                <span className="mr-1.5 text-blue-600">Q.</span>
                {faq.question}
              </summary>
              <p className="mt-2 pl-5 text-[13px] leading-[1.8] break-keep text-slate-600">
                <span className="mr-1.5 font-extrabold text-slate-400">A.</span>
                {faq.answer}
              </p>
            </details>
          ))}
        </div>
      </section>

      {/* 내부 링크 */}
      {resources.length > 0 ? (
        <section id="resources" aria-labelledby="guide-resources-title" className="mt-5 scroll-mt-20">
          <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-slate-400">NEXT STEP</p>
          <h2 id="guide-resources-title" className="mt-1 text-[18px] font-extrabold tracking-tight text-slate-900">
            {gt.resourcesTitle}
          </h2>
          <div className="mt-3 grid gap-2.5">
            {resources.map((resource) => (
              <Link
                key={`${resource.href}-${resource.label}`}
                href={resource.href}
                className="panel flex items-center justify-between gap-3 px-4 py-3.5 transition hover:border-blue-300"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-extrabold break-keep text-slate-900">
                    {resource.label}
                    {resource.loginRequired ? (
                      <span className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-700">
                        {gt.loginRequired}
                      </span>
                    ) : null}
                    {resource.adminOnly ? (
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700">
                        {gt.adminOnly}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed break-keep text-slate-500">
                    {resource.description}
                  </span>
                </span>
                <IconArrowRight className="h-4 w-4 shrink-0 text-blue-600" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* 관련 가이드 */}
      {related.length > 0 ? (
        <section id="related" aria-labelledby="guide-related-title" className="mt-8 scroll-mt-20">
          <p className="text-[10.5px] font-extrabold tracking-[0.2em] text-slate-400">RELATED</p>
          <h2 id="guide-related-title" className="mt-1 text-[18px] font-extrabold tracking-tight text-slate-900">
            {gt.relatedTitle}
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {related.map((item) => (
              <GuideCard key={item.slug} guide={item} />
            ))}
          </div>
          <Link
            href="/guides"
            className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-extrabold text-blue-600 transition hover:text-blue-800"
          >
            {gt.allGuidesLink}
            <IconArrowRight className="h-4 w-4" />
          </Link>
        </section>
      ) : null}

      <GuidesCta />
    </article>
  );
}
