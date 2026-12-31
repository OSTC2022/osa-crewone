"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@/components/i18n/locale-provider";

/** 크루원 공용 모달 — 블루톤 라이트 테마 (확인·입력·참여자 명단 등) */
export function CrewModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  maxWidthClass = "max-w-md",
  closeLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  maxWidthClass?: string;
  /** 닫기 버튼 aria-label — 없으면 현재 화면 언어의 기본값(닫기/Close) */
  closeLabel?: string;
}) {
  const { m } = useI18n();
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onOpenChange(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  // body 포털 — 탭 본문(.room-tab-content) 등 transform 이 남은 조상 안에서도 fixed 가 뷰포트 기준으로 잡히게
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-end justify-center bg-slate-900/40 p-3 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div
        className={`panel relative w-full ${maxWidthClass} max-h-[88vh] overflow-y-auto p-5 shadow-[0_24px_60px_-20px_rgba(37,99,235,0.45)]`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[16px] font-extrabold leading-snug text-slate-900">{title}</h3>
            {description ? (
              <div className="mt-1 text-[12px] leading-relaxed text-slate-500">{description}</div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={closeLabel ?? m.common.close}
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white text-[14px] font-bold text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700"
          >
            ✕
          </button>
        </div>
        <div className="mt-4">{children}</div>
        {footer ? <div className="mt-4 flex flex-wrap justify-end gap-2">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
