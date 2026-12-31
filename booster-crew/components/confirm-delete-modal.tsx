"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useI18n } from "@/components/i18n/locale-provider";

/**
 * 안전 삭제 확인 모달 — 되돌릴 수 없는 삭제 전에 "삭제"를 정확히 입력해야만 빨간 [삭제] 버튼이 활성화된다.
 *  · window.confirm 금지(삼성인터넷·사파리 팝업 차단 대응) — CrewModal 스타일 + body 포털(z-[90], 운영자 사이드바 z-[80] 위)
 *  · 입력값 value.trim() === "삭제" 일 때만 onConfirm 호출 가능 — 그 전엔 버튼 disabled
 */
export function ConfirmDeleteModal({
  open,
  onClose,
  title,
  targetLabel,
  targetName,
  warning,
  busy = false,
  error = null,
  confirmLabel,
  confirmKeyword,
  busyLabel,
  testIdPrefix = "confirm-delete",
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  targetLabel?: string;
  targetName: string;
  warning?: ReactNode;
  busy?: boolean;
  error?: string | null;
  confirmLabel?: string;
  /** 계속하려면 정확히 입력해야 하는 단어 (기본 "삭제") */
  confirmKeyword?: string;
  busyLabel?: string;
  testIdPrefix?: string;
  onConfirm: () => void;
}) {
  const { m } = useI18n();
  const cd = m.confirmDelete;
  const resolvedTitle = title ?? cd.title;
  const resolvedTargetLabel = targetLabel ?? cd.targetLabel;
  const resolvedConfirmLabel = confirmLabel ?? cd.confirmLabel;
  const resolvedKeyword = confirmKeyword ?? cd.confirmKeyword;
  const resolvedBusyLabel = busyLabel ?? cd.busyLabel;
  const [value, setValue] = useState("");
  // 열릴 때마다 입력값 초기화 — 이전에 입력한 확인 단어가 남아 다시 열자마자 활성화되지 않게
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) setValue("");
  }

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open || typeof document === "undefined") return null;

  const unlocked = value.trim() === resolvedKeyword;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-900/45 p-3 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${testIdPrefix}-title`}
      data-testid={`${testIdPrefix}-modal`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="panel relative max-h-[88vh] w-full max-w-md overflow-y-auto p-5 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.55)]">
        <div className="flex items-start justify-between gap-3">
          <h3 id={`${testIdPrefix}-title`} className="text-[16px] leading-snug font-extrabold text-slate-900">
            {resolvedTitle}
          </h3>
          <button
            type="button"
            aria-label={m.common.close}
            data-testid={`${testIdPrefix}-close`}
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white text-[14px] font-bold text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3" data-testid={`${testIdPrefix}-target`}>
          <div className="text-[10.5px] font-extrabold text-rose-500">{resolvedTargetLabel}</div>
          <div className="mt-0.5 text-[14px] font-extrabold break-all text-slate-900">{targetName}</div>
        </div>

        {warning ? (
          <div className="mt-2.5 text-[12px] leading-relaxed text-slate-600" data-testid={`${testIdPrefix}-warning`}>
            {warning}
          </div>
        ) : null}

        <label htmlFor={`${testIdPrefix}-input`} className="mt-3 block text-[12px] font-bold text-slate-700">
          {cd.promptPrefix}
          <b className="text-rose-600">{resolvedKeyword}</b>
          {cd.promptSuffix}
        </label>
        <input
          id={`${testIdPrefix}-input`}
          data-testid={`${testIdPrefix}-input`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={resolvedKeyword}
          autoComplete="off"
          disabled={busy}
          className="field mt-1.5"
        />

        {error ? (
          <p
            role="alert"
            data-testid={`${testIdPrefix}-error`}
            className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-semibold text-red-600"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            data-testid={`${testIdPrefix}-cancel`}
            disabled={busy}
            onClick={onClose}
            className="btn-ghost !px-3.5 !py-2 !text-[12px] disabled:opacity-50"
          >
            {m.common.cancel}
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-confirm`}
            disabled={!unlocked || busy}
            onClick={() => {
              if (unlocked && !busy) onConfirm();
            }}
            className="inline-flex h-9 items-center justify-center rounded-xl bg-rose-600 px-4 text-[12px] font-extrabold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            {busy ? resolvedBusyLabel : `🗑️ ${resolvedConfirmLabel}`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
