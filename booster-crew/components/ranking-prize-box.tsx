"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { RANKING_PRIZE_MAX_LEN, type RankingKind } from "@/lib/crew-ranking";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
/**
 * 크루방 랭킹 상단 3줄 — 「🎁 이번 달 상품」 한 줄 컴팩트 바 + 🎡 룰렛 진입 칩
 *  · 등록된 상품이 있으면 한 줄로 표시(넘치면 말줄임), 없으면 "미등록"만 간결하게
 *  · 크루장·운영진(및 플랫폼 총관리자)에게 우측 [상품 입력/수정] 버튼 → 인라인 모달에서 입력·수정·삭제
 *  · 저장: POST /api/crew/ranking-prize { crewId, kind, text } → 성공 시 router.refresh()
 *  · 우측 🎡 룰렛 칩 — 룰렛 추첨 사용 ON 이면 "🎡 룰렛", OFF(1등 자동 지급 모드)면 "🏆 1등 지급"
 */
export function RankingPrizeRow({
  crewId,
  kind,
  text,
  canManage,
  rouletteHref,
  rouletteEnabled,
}: {
  crewId: string;
  kind: RankingKind;
  text: string | null;
  canManage: boolean;
  /** 🎡 룰렛 추첨판 링크 (/crews/[id]/roulette?mode=month&period=YYYY-MM&kind=…) */
  rouletteHref: string;
  /** 이 종목의 룰렛 추첨 사용 여부 — false 면 1등 자동 지급 모드 */
  rouletteEnabled: boolean;
}) {
  const router = useRouter();
  const { m } = useI18n();
  const rp = m.rankingPrize;
  const label =
    kind === "mileage"
      ? { title: rp.prizeTitle, modalTitle: rp.mileageModalTitle, placeholder: rp.mileagePlaceholder }
      : { title: rp.prizeTitle, modalTitle: rp.attendanceModalTitle, placeholder: rp.attendancePlaceholder };
  // 저장 직후에는 방금 저장한 값을 먼저 보여 주고(서버 refresh 지연 대비), refresh 로 새 prop 이 오면 그 값을 따른다
  const [justSaved, setJustSaved] = useState<{ from: string | null; to: string | null } | null>(null);
  const shown = justSaved && justSaved.from === text ? justSaved.to : text;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy]);

  function openModal() {
    if (!canManage) return;
    setDraft(shown ?? "");
    setError(null);
    setOpen(true);
  }

  function closeModal() {
    if (busy) return;
    setOpen(false);
    setError(null);
  }

  async function save() {
    if (busy || !canManage) return;
    if (draft.trim().length > RANKING_PRIZE_MAX_LEN) {
      setError(formatMessage(rp.errTooLong, { max: RANKING_PRIZE_MAX_LEN }));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/crew/ranking-prize", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, kind, text: draft }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        prizes?: { mileage?: string | null; attendance?: string | null };
      };
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error ?? rp.errSave);
      }
      const savedText = data.prizes?.[kind];
      setJustSaved({
        from: text,
        to: typeof savedText === "string" && savedText.trim().length > 0 ? savedText : null,
      });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : rp.errSave);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div
        data-testid={`ranking-prize-${kind}`}
        data-has-prize={shown ? "true" : "false"}
        className={`flex min-w-0 items-center gap-1.5 rounded-xl border px-2 py-1.5 ${
          shown
            ? "border-sky-200 bg-gradient-to-r from-sky-50/80 via-white to-amber-50/70"
            : "border-dashed border-sky-200 bg-sky-50/40"
        }`}
      >
        <span className="shrink-0 text-[10.5px] font-extrabold whitespace-nowrap text-blue-700">
          🎁 {label.title}
        </span>
        {shown ? (
          <span
            data-testid={`ranking-prize-text-${kind}`}
            title={shown}
            className="min-w-0 flex-1 truncate text-[11.5px] font-bold text-slate-800"
          >
            {shown}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-400">{rp.notSet}</span>
        )}
        <Link
          href={rouletteHref}
          data-testid={`ranking-roulette-link-${kind}`}
          aria-label={rouletteEnabled ? rp.rouletteAria : rp.autoAria}
          className="shrink-0 rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap text-blue-700 transition-colors hover:border-blue-400 hover:bg-blue-50"
        >
          {rouletteEnabled ? rp.rouletteChip : rp.autoChip}
        </Link>
        {canManage ? (
          <button
            type="button"
            data-testid={`ranking-prize-edit-${kind}`}
            onClick={openModal}
            className="shrink-0 rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50"
          >
            {shown ? rp.edit : rp.add}
          </button>
        ) : null}
      </div>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-900/45 p-3 backdrop-blur-sm sm:items-center sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby={`ranking-prize-modal-title-${kind}`}
              data-testid={`ranking-prize-modal-${kind}`}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closeModal();
              }}
            >
              <div className="panel relative max-h-[88vh] w-full max-w-md overflow-y-auto p-5 shadow-[0_24px_60px_-20px_rgba(37,99,235,0.45)]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3
                      id={`ranking-prize-modal-title-${kind}`}
                      className="text-[16px] leading-snug font-extrabold text-slate-900"
                    >
                      {label.modalTitle}
                    </h3>
                    <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                      {rp.modalDesc}
                    </p>                  </div>
                  <button
                    type="button"
                    aria-label={m.common.close}
                    data-testid={`ranking-prize-close-${kind}`}
                    disabled={busy}
                    onClick={closeModal}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white text-[14px] font-bold text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-40"
                  >
                    ✕
                  </button>
                </div>

                <div className="mt-4">
                  <label
                    htmlFor={`ranking-prize-input-${kind}`}
                    className="mb-1 block text-[12px] font-bold text-slate-700"
                  >
                    {rp.fieldLabel}
                  </label>
                  <input
                    id={`ranking-prize-input-${kind}`}
                    data-testid={`ranking-prize-input-${kind}`}
                    className="field"
                    value={draft}
                    maxLength={RANKING_PRIZE_MAX_LEN}
                    disabled={busy}
                    placeholder={label.placeholder}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void save();
                      }
                    }}
                  />
                  <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-400">
                    <span className="min-w-0 truncate">{label.placeholder}</span>
                    <span className="shrink-0 tabular-nums">
                      {draft.trim().length}/{RANKING_PRIZE_MAX_LEN}
                    </span>
                  </div>
                  {error ? (
                    <p
                      role="alert"
                      data-testid={`ranking-prize-error-${kind}`}
                      className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-[12px] font-semibold text-red-600"
                    >
                      {error}
                    </p>
                  ) : null}
                </div>

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    data-testid={`ranking-prize-cancel-${kind}`}
                    disabled={busy}
                    onClick={closeModal}
                    className="btn-ghost !px-4 !py-2 !text-[12.5px]"
                  >
                    {m.common.cancel}
                  </button>
                  <button
                    type="button"
                    data-testid={`ranking-prize-save-${kind}`}
                    disabled={busy}
                    onClick={() => void save()}
                    className="btn-primary !px-4 !py-2 !text-[12.5px] disabled:opacity-50"
                  >
                    {busy ? m.common.saving : m.common.save}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
