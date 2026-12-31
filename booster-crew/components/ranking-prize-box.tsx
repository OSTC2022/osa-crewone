"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

import { RANKING_PRIZE_MAX_LEN, type RankingKind } from "@/lib/crew-ranking";

const PRIZE_LABEL: Record<RankingKind, { title: string; modalTitle: string; placeholder: string }> = {
  mileage: {
    title: "이달의 마일리지 상품",
    modalTitle: "🎁 이달의 마일리지 상품 설정",
    placeholder: "예) 1등 스타벅스 아메리카노 2잔 · 월 100km 달성 러닝 양말",
  },
  attendance: {
    title: "이달의 출석 상품",
    modalTitle: "🎁 이달의 출석 상품 설정",
    placeholder: "예) 출석 1등 러닝 양말 · 월 8회 이상 출석 에너지젤",
  },
};

/**
 * 랭킹 카드 안 「🎁 이달의 마일리지 상품 / 출석 상품」 박스
 *  · 등록된 상품이 없으면 일반 크루원에겐 통째로 숨긴다 (깔끔하게)
 *  · 크루장·운영진(및 플랫폼 총관리자)에게는 [상품 입력/수정] 버튼 → 인라인 모달
 *  · 저장: POST /api/crew/ranking-prize { crewId, kind, text } → 성공 시 router.refresh()
 *  · 비워 두고 저장하면 그 상품 삭제 (text = "")
 */
export function RankingPrizeBox({
  crewId,
  kind,
  text,
  canManage,
}: {
  crewId: string;
  kind: RankingKind;
  text: string | null;
  canManage: boolean;
}) {
  const router = useRouter();
  const label = PRIZE_LABEL[kind];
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
      setError(`상품 문구는 ${RANKING_PRIZE_MAX_LEN}자 이내로 입력해 주세요.`);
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
        throw new Error(data.error ?? "상품을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      }
      const savedText = data.prizes?.[kind];
      setJustSaved({
        from: text,
        to: typeof savedText === "string" && savedText.trim().length > 0 ? savedText : null,
      });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "상품을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  if (!shown && !canManage) return null;

  return (
    <>
      <div
        data-testid={`ranking-prize-${kind}`}
        data-has-prize={shown ? "true" : "false"}
        className={`mt-3 rounded-2xl border px-3 py-2.5 ${
          shown
            ? "border-sky-200 bg-gradient-to-r from-blue-50 via-white to-sky-50"
            : "border-dashed border-sky-200 bg-sky-50/40"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold tracking-tight text-blue-700">🎁 {label.title}</span>
          {canManage ? (
            <button
              type="button"
              data-testid={`ranking-prize-edit-${kind}`}
              onClick={openModal}
              className="shrink-0 rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[10.5px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50"
            >
              {shown ? "상품 수정" : "상품 입력"}
            </button>
          ) : null}
        </div>
        {shown ? (
          <p
            data-testid={`ranking-prize-text-${kind}`}
            className="mt-1 text-[13px] leading-snug font-bold break-keep text-slate-800"
          >
            {shown}
          </p>
        ) : (
          <p className="mt-1 text-[11.5px] font-semibold text-slate-400">
            아직 등록된 상품이 없어요 · 크루장·운영진이 상품을 입력할 수 있어요
          </p>
        )}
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
                      랭킹 카드에 그대로 보여요 · 비워 두고 저장하면 상품이 삭제됩니다
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="닫기"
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
                    상품 문구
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
                    취소
                  </button>
                  <button
                    type="button"
                    data-testid={`ranking-prize-save-${kind}`}
                    disabled={busy}
                    onClick={() => void save()}
                    className="btn-primary !px-4 !py-2 !text-[12.5px] disabled:opacity-50"
                  >
                    {busy ? "저장 중…" : "저장"}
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
