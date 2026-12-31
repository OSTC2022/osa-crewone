"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { readNavStack } from "@/components/app-nav-tracker";
import { useI18n } from "@/components/i18n/locale-provider";

/**
 * 원형 아이콘 전용 `←` 뒤로가기 버튼 (36×36 · aspect-square shrink-0)
 *  · 기존 ↻ · ⚙ · ⇄ 아이콘 버튼과 같은 흰 배경 · 연한 하늘색 테두리 · 부드러운 그림자 톤
 *  · 동작: href(명시적 복귀 경로 from/returnTo)가 있으면 그곳으로, 없으면 같은 오리진 히스토리에서
 *    safe router.back(), 첫 진입(히스토리 없음)이면 fallbackHref 로 이동한다.
 */
export function BackButton({
  href,
  fallbackHref = "/home",
  testId,
  className = "",
}: {
  /** 명시적 복귀 경로 — 있으면 그곳으로 이동 (Link) */
  href?: string | null;
  /** 히스토리가 없을 때 대신 이동할 기본 경로 */
  fallbackHref?: string;
  testId?: string;
  className?: string;
}) {
  const router = useRouter();
  const { m } = useI18n();
  const cls = `inline-flex h-9 w-9 shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-white p-0 text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 active:scale-95 ${className}`;
  const icon = (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 12H5" />
      <path d="M11 18l-6-6 6-6" />
    </svg>
  );

  if (href) {
    return (
      <Link href={href} data-testid={testId} aria-label={m.common.backAria} title={m.common.backAria} className={cls}>
        {icon}
      </Link>
    );
  }

  return (
    <button
      type="button"
      data-testid={testId}
      aria-label="뒤로가기"
      title="뒤로가기"
      onClick={() => {
        // 같은 탭에서 앱 안을 거쳐 들어온 히스토리가 있으면 바로 뒤로, 직접 진입(첫 화면)이면 기본 경로로
        const stack = readNavStack();
        if (stack.length > 1) {
          router.back();
        } else {
          router.push(fallbackHref);
        }
      }}
      className={cls}
    >
      {icon}
    </button>
  );
}
