"use client";

import { useSyncExternalStore } from "react";

import { useI18n } from "@/components/i18n/locale-provider";

export type BoardViewMode = "list" | "card";

export const BOARD_VIEW_STORAGE_KEY = "crewhub_board_view_mode";

const listeners = new Set<() => void>();
let cachedMode: BoardViewMode | null = null;

function readMode(): BoardViewMode {
  if (cachedMode) return cachedMode;
  try {
    const raw = window.localStorage.getItem(BOARD_VIEW_STORAGE_KEY);
    cachedMode = raw === "card" ? "card" : "list";
  } catch {
    cachedMode = "list";
  }
  return cachedMode;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === BOARD_VIEW_STORAGE_KEY) {
      cachedMode = null;
      listeners.forEach((l) => l());
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function setBoardViewMode(mode: BoardViewMode) {
  cachedMode = mode;
  try {
    window.localStorage.setItem(BOARD_VIEW_STORAGE_KEY, mode);
  } catch {
    // ignore storage failures
  }
  listeners.forEach((l) => l());
}

/** 개인 선택 보기 모드(목록형/카드형) — localStorage 에 저장·복원, 기본값 목록형 */
export function useBoardViewMode(): BoardViewMode {
  return useSyncExternalStore(subscribe, readMode, () => "list" as BoardViewMode);
}

export function BoardViewSwitch({ testIdPrefix = "board" }: { testIdPrefix?: string }) {
  const mode = useBoardViewMode();
  const { m } = useI18n();
  const bv = m.boardView;
  const base =
    "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold transition-colors";
  return (
    <div
      role="group"
      aria-label={bv.aria}
      data-testid={`${testIdPrefix}-view-switch`}
      className="inline-flex shrink-0 items-center rounded-xl border border-sky-100 bg-sky-50 p-0.5"
    >
      <button
        type="button"
        data-testid={`${testIdPrefix}-view-list`}
        aria-pressed={mode === "list"}
        onClick={() => setBoardViewMode("list")}
        className={`${base} ${
          mode === "list" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-blue-700"
        }`}
      >
        {bv.list}
      </button>
      <button
        type="button"
        data-testid={`${testIdPrefix}-view-card`}
        aria-pressed={mode === "card"}
        onClick={() => setBoardViewMode("card")}
        className={`${base} ${
          mode === "card" ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-blue-700"
        }`}
      >
        {bv.card}
      </button>
    </div>
  );
}
