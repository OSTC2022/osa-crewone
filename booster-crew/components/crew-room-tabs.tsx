"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { HChipStrip, type HChipItem } from "@/components/h-scroll-chips";
import { useI18n } from "@/components/i18n/locale-provider";
import { CrewSwitcher, type SwitchCrewItem } from "@/components/crew-switcher";
import { formatMessage } from "@/lib/i18n/messages";
import {
  normalizeRoomTabOrder,
  ROOM_TABS_TWO_ROW_COOKIE,
  roomTabHref,
  roomTabLabel,
  roomTabShortLabel,
  type RoomTabKey,
} from "@/lib/room-tabs";

export type CrewRoomTab = RoomTabKey;

/** 상단 탭 1줄/2줄 슬라이드 선택 — 쿠키(서버 렌더용) + localStorage(구버전 호환·즉시 반영)에 함께 기억한다 */
const TAB_ROWS_STORAGE_KEY = "crewone.roomTabs.twoRow";
const TAB_ROWS_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1년
function writeTwoRowCookie(twoRow: boolean) {
  try {
    document.cookie = `${ROOM_TABS_TWO_ROW_COOKIE}=${twoRow ? "2" : "1"}; path=/; max-age=${TAB_ROWS_COOKIE_MAX_AGE}; samesite=lax`;
  } catch {
    /* 쿠키를 못 써도 이번 화면에서는 적용 */
  }
}

/**
 * 크루방 상단 탭 — crews.room_tab_order 순서대로 한 줄 가로 슬라이드, 크루 관리 · 순서 편집 아이콘은 우측 끝 고정
 *  · 크루장·운영진은 우측 끝 `⇄` 아이콘 버튼을 눌러 페이지 이동 없이 그 자리에서 탭 순서를 바꾸고 저장한다.
 *  · 모바일·터치·PC 모두: 각 칩의 ‹ / › 버튼, 또는 칩을 눌러 끌면 포인터(터치·마우스) 기반으로 지나가는 칩과 실시간 자리 교환
 *  · 저장은 기존 POST /api/crew/settings (roomTabOrder) 재사용, 낙관적 UI + 실패 시 롤백
 */
export function CrewRoomTabs({
  crewId,
  active,
  canManage = false,
  memberCount,
  tabOrder,
  switchCrews,
  activeCrewId,
  initialTwoRow = false,
}: {
  crewId: string;
  active: CrewRoomTab;
  canManage?: boolean;
  memberCount?: number;
  tabOrder?: unknown;
  /** 소속 크루가 2개일 때 크루방에서 바로 다른 크루방으로 전환하는 칩 */
  switchCrews?: SwitchCrewItem[];
  activeCrewId?: string | null;
  /** 서버에서 쿠키로 읽은 1줄/2줄 설정 — 서버 렌더와 하이드레이션 결과가 같아져 1줄→2줄 높이 튐(CLS)이 없다 */
  initialTwoRow?: boolean;
}) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const rt = m.crewRoom;
  const serverOrder = useMemo(() => normalizeRoomTabOrder(tabOrder), [tabOrder]);
  const serverSig = serverOrder.join(",");

  const [order, setOrder] = useState<RoomTabKey[]>(serverOrder);
  const [syncedSig, setSyncedSig] = useState(serverSig);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<RoomTabKey[]>(serverOrder);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  // 상단 탭 1줄(기본) ↔ 2줄 가로 슬라이드 — 우측 끝 아이콘으로 전환, 쿠키+localStorage 에 저장
  const [twoRow, setTwoRow] = useState<boolean>(initialTwoRow);
  // 누른 순간 바로 활성 표시를 옮기는 낙관적(optimistic) 탭 — 서버 응답을 기다리지 않고 하이라이트가 즉시 따라온다
  const [optimisticKey, setOptimisticKey] = useState<RoomTabKey | "manage" | null>(null);
  const optimisticTimerRef = useRef<number | null>(null);
  // 포인터(터치·마우스) 기반 드래그 앤 드롭 — 편집 모드 칩을 눌러 끌면 지나가는 칩과 실시간으로 자리를 바꾼다
  const [pointerDragKey, setPointerDragKey] = useState<RoomTabKey | null>(null);
  const pointerDragRef = useRef<{
    key: RoomTabKey;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const flashTimerRef = useRef<number | null>(null);

  // 서버에서 새 순서가 내려오면(저장 후 router.refresh 등) 편집 중이 아닐 때만 맞춘다
  if (serverSig !== syncedSig && !editing && !saving) {
    setSyncedSig(serverSig);
    setOrder(serverOrder);
  }

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      if (optimisticTimerRef.current !== null) window.clearTimeout(optimisticTimerRef.current);
      dragCleanupRef.current?.();
    };
  }, []);

  // 실제 활성 탭이 서버(주소)에서 바뀌면 낙관적 표시는 비운다 — 렌더 중 동기화(같은 값이라 깜빡임 없음)
  const [prevActive, setPrevActive] = useState<RoomTabKey>(active);
  if (prevActive !== active) {
    setPrevActive(active);
    if (optimisticKey !== null) setOptimisticKey(null);
  }
  // 활성 탭이 바뀌면 이전 낙관적 표시의 안전 타이머는 정리
  useEffect(() => {
    return () => {
      if (optimisticTimerRef.current !== null) {
        window.clearTimeout(optimisticTimerRef.current);
        optimisticTimerRef.current = null;
      }
    };
  }, [active]);

  // 예전 localStorage 설정만 있던 기기 1회 마이그레이션 — 쿠키에도 기록해 다음 새로고침부터 서버가 바로 같은 줄 모드로 그린다
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(TAB_ROWS_STORAGE_KEY);
      if (stored === null) {
        window.localStorage.setItem(TAB_ROWS_STORAGE_KEY, initialTwoRow ? "1" : "0");
        return;
      }
      const storedTwoRow = stored === "1";
      if (storedTwoRow !== Boolean(initialTwoRow)) {
        writeTwoRowCookie(storedTwoRow);
        // 효과 본문에서 바로 setState하지 않고 다음 프레임에 반영(기존 설정을 한 번만 따라잡는 마이그레이션)
        const id = window.requestAnimationFrame(() => setTwoRow(storedTwoRow));
        return () => window.cancelAnimationFrame(id);
      }
    } catch {
      /* localStorage 를 못 읽으면 쿠키 설정(initialTwoRow)을 그대로 쓴다 */
    }
  }, [initialTwoRow]);

  function toggleTwoRow() {
    const next = !twoRow;
    setTwoRow(next);
    try {
      window.localStorage.setItem(TAB_ROWS_STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* 저장 실패해도 이번 화면에서는 적용 */
    }
    writeTwoRowCookie(next);
  }

  /** 칩을 누른 순간 활성 표시를 먼저 옮긴다 — 페이지 이동(response)을 기다리지 않아 메뉴가 즉시 반응한다 */
  function handleItemSelect(key: string) {
    if (key === active) {
      setOptimisticKey(null);
      return;
    }
    setOptimisticKey(key as RoomTabKey | "manage");
    if (optimisticTimerRef.current !== null) window.clearTimeout(optimisticTimerRef.current);
    optimisticTimerRef.current = window.setTimeout(() => {
      optimisticTimerRef.current = null;
      setOptimisticKey(null);
    }, 5000);
  }

  const effectiveActive: RoomTabKey | "manage" = optimisticKey ?? active;

  const items: HChipItem[] = order.map((key) => ({
    key,
    href: roomTabHref(crewId, key),
    label: roomTabLabel(key, key === "members" ? memberCount : undefined, locale),
    active: key === effectiveActive,
    testId: `crew-tab-${key}`,
  }));
  // `⚙️ 크루 관리`는 오른쪽 끝 혼자 떠 있지 않고 탭 그리드 안 마지막 탭으로 들어간다 — 1줄·2줄 모드 모두 다른 탭과 줄이 맞는다
  if (canManage) {
    items.push({
      key: "manage",
      href: `/api/crew/switch?crewId=${encodeURIComponent(crewId)}&next=/crew`,
      label: rt.manageTab,
      active: effectiveActive === "manage",
      testId: "crew-tab-manage",
      prefetch: false,
      // 색·테두리·높이·간격 모두 다른 탭과 같은 규격(H_CHIP_CLASS_COMPACT + H_CHIP_IDLE)을 그대로 쓴다
    });
  }

  function showSavedFlash() {
    setSavedFlash(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setSavedFlash(false);
    }, 2600);
  }

  function startEdit() {
    setDraft([...order]);
    setError(null);
    setSavedFlash(false);
    pointerDragRef.current = null;
    setPointerDragKey(null);
    setEditing(true);
  }

  function cancelEdit() {
    if (saving) return;
    setDraft([...order]);
    setError(null);
    pointerDragRef.current = null;
    setPointerDragKey(null);
    setEditing(false);
  }

  /* ── 포인터 드래그: 포인터가 올라가 있는 '다른 칩'의 현재 인덱스 ── */
  function findPointerDropIndex(clientX: number, clientY: number, dragKey: RoomTabKey): number | null {
    const root = listRef.current;
    if (!root) return null;
    const chips = Array.from(root.querySelectorAll<HTMLElement>("[data-tab-key]"));
    for (const chip of chips) {
      const key = chip.getAttribute("data-tab-key");
      if (!key || key === dragKey) continue;
      const r = chip.getBoundingClientRect();
      if (clientX >= r.left - 4 && clientX <= r.right + 4 && clientY >= r.top - 4 && clientY <= r.bottom + 4) {
        const idx = Number(chip.getAttribute("data-index"));
        if (Number.isInteger(idx)) return idx;
      }
    }
    return null;
  }

  /**
   * 칩 포인터 드래그 시작 (터치·마우스 공통)
   *  · pointerdown 은 칩 어디서나 허용(‹ › 버튼 위에서도 끌면 드래그)
   *  · 버튼은 튜명 안 움직인 일반 클릭이면 그대로 동작(그냥 칩에 포인터 캡처를 걸지 않아 click 대상이 유지된다)
   *  · 이동은 window 리스너로 추적(마우스가 칩 밖으로 나가도 계속 따라감 — 터치는 브라우저 임시 캡처 + window 버블링)
   */
  function onChipPointerDown(e: ReactPointerEvent<HTMLDivElement>, key: RoomTabKey) {
    if (saving) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragCleanupRef.current?.();
    const drag = { key, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
    pointerDragRef.current = drag;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== drag.pointerId) return;
      if (!drag.moved) {
        if (Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) < 6) return;
        drag.moved = true;
        setPointerDragKey(drag.key);
      }
      if (ev.cancelable) ev.preventDefault();
      const overIndex = findPointerDropIndex(ev.clientX, ev.clientY, drag.key);
      if (overIndex === null) return;
      setDraft((cur) => {
        const fromIndex = cur.indexOf(drag.key);
        if (fromIndex < 0 || fromIndex === overIndex) return cur;
        const next = [...cur];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(Math.min(overIndex, next.length), 0, moved);
        return next;
      });
      setError(null);
    };

    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== drag.pointerId) return;
      cleanup();
      if (pointerDragRef.current === drag) pointerDragRef.current = null;
      setPointerDragKey((k) => (k === drag.key ? null : k));
      // 드래그 중이었다면 손을 땔 때 따라오는 click 은 무시(버튼 오작동 방지)
      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }

  function moveDraft(from: number, to: number) {
    if (to < 0 || to >= draft.length || from === to) return;
    setDraft((cur) => {
      if (to < 0 || to >= cur.length || from === to) return cur;
      const next = [...cur];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setError(null);
  }

  async function saveOrder() {
    if (saving) return;
    const prev = order;
    const next = [...draft];
    setSaving(true);
    setError(null);
    // 낙관적 UI — 바로 새 순서로 바꾸고 저장 실패 시 되돌린다
    setOrder(next);
    setEditing(false);
    try {
      const res = await fetch("/api/crew/settings", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomTabOrder: next }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || (data && data.ok === false)) {
        throw new Error(data?.error || rt.saveErr);
      }
      showSavedFlash();
      router.refresh();
    } catch (err) {
      setOrder(prev);
      setDraft(next);
      setEditing(true);
      setError(err instanceof Error ? err.message : rt.saveErr);
    } finally {
      setSaving(false);
    }
  }

  /* ───────────────────────── 편집 모드 — 그 자리에서 순서 편집 ───────────────────────── */
  if (editing) {
    return (
      <div
        data-testid="crew-tab-order-editor"
        onKeyDown={(e) => {
          if (e.key === "Escape") cancelEdit();
        }}
        className="min-w-0 rounded-2xl border border-blue-200 bg-blue-50/60 p-2 sm:p-2.5"
      >
        <div
          ref={listRef}
          role="list"
          aria-label={rt.editorAria}
          className="flex flex-wrap items-center gap-1.5"
          onClickCapture={(e) => {
            if (suppressClickRef.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          {draft.map((key, index) => {
            const short = roomTabShortLabel(key, locale);
            const isDragging = pointerDragKey === key;
            return (
              <div
                key={key}
                role="listitem"
                data-testid={`crew-tab-order-chip-${key}`}
                data-tab-key={key}
                data-index={index}
                data-dragging={isDragging ? "true" : "false"}
                onPointerDown={(e) => onChipPointerDown(e, key)}
                style={{ touchAction: "none" }}
                className={`inline-flex select-none items-center gap-1 rounded-xl border bg-white py-1 pl-2 pr-1 transition-all ${
                  isDragging
                    ? "z-10 scale-[1.04] border-blue-500 bg-blue-50 shadow-[0_10px_24px_-12px_rgba(37,99,235,0.75)] ring-2 ring-blue-400"
                    : index === 0
                      ? "border-blue-300"
                      : "border-sky-200"
                } ${saving ? "" : "cursor-grab active:cursor-grabbing"}`}
              >
                <span aria-hidden className="hidden text-[13px] leading-none text-slate-300 sm:inline">
                  ⠿
                </span>
                <span className="flex items-center gap-1 pl-0.5 text-[12px] font-extrabold leading-none text-slate-800">
                  {index === 0 ? (
                    <span
                      data-testid="crew-tab-order-first-badge"
                      className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-white"
                    >
                      {rt.firstBadge}
                    </span>
                  ) : null}
                  {short}
                </span>
                <button
                  type="button"
                  data-testid={`crew-tab-order-left-${key}`}
                  aria-label={formatMessage(rt.moveLeftAria, { tab: short })}
                  disabled={index === 0 || saving}
                  onClick={() => moveDraft(index, index - 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50/70 text-slate-600 transition hover:border-blue-300 hover:bg-sky-100 hover:text-blue-700 disabled:opacity-30"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M15 18l-6-6 6-6" />
                  </svg>
                </button>
                <button
                  type="button"
                  data-testid={`crew-tab-order-right-${key}`}
                  aria-label={formatMessage(rt.moveRightAria, { tab: short })}
                  disabled={index === draft.length - 1 || saving}
                  onClick={() => moveDraft(index, index + 1)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50/70 text-slate-600 transition hover:border-blue-300 hover:bg-sky-100 hover:text-blue-700 disabled:opacity-30"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            );
          })}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="crew-tab-order-cancel"
              disabled={saving}
              onClick={cancelEdit}
              className="inline-flex h-9 items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-40"
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="crew-tab-order-save"
              disabled={saving}
              onClick={() => void saveOrder()}
              className="btn-primary !h-9 !px-3.5 !py-0 !text-[12px]"
            >
              {saving ? m.common.saving : m.common.save}
            </button>
          </div>
        </div>
        <p className="mt-1.5 px-1 text-[11px] leading-relaxed text-slate-500" data-testid="crew-tab-order-hint">
          {error ? (
            <span role="alert" className="font-bold text-rose-600">
              {error}
            </span>
          ) : (
            <>
              <b className="text-slate-700">{rt.hintBold}</b>
              {rt.hintBody}
            </>
          )}
        </p>
      </div>
    );
  }

  /* ───────────────────────── 기본 모드 — 탭 링크 줄 ───────────────────────── */
  return (
    <div className="relative" data-testid="crew-room-tabs-wrap">
      <HChipStrip
        items={items}
        ariaLabel={rt.menuAria}
        testId="crew-room-tabs"
        compact
        twoRow={twoRow}
        centerActiveOnMount
        rememberScrollKey={`crew-room-tabs:${crewId}`}
        onItemSelect={handleItemSelect}
        leading={
          switchCrews && switchCrews.length > 1 ? (
            <CrewSwitcher crews={switchCrews} activeCrewId={activeCrewId ?? crewId} variant="chips" />
          ) : undefined
        }
        trailing={
        <>
          {canManage ? (
            <>
              <button
                type="button"
                onClick={startEdit}
                data-testid="crew-tab-order-edit"
                aria-label={rt.editOrderAria}
                title={rt.editOrderTitle}
                className="inline-flex h-9 w-9 shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-sky-50 p-0 text-blue-700 transition-colors hover:border-blue-300 hover:bg-sky-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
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
                  <path d="M4 8h13" />
                  <path d="M14 5l3 3-3 3" />
                  <path d="M20 16H7" />
                  <path d="M10 13l-3 3 3 3" />
                </svg>
              </button>
            </>
          ) : null}
          {/* 1줄 ↔ 2줄 가로 슬라이드 전환 — 글자 없는 아이콘 전용 버튼, 맨 우측 끝 */}
          <button
            type="button"
            onClick={toggleTwoRow}
            data-testid="crew-tab-rows-toggle"
            aria-pressed={twoRow}
            aria-label={twoRow ? rt.viewOneRowAria : rt.viewTwoRowAria}
            title={twoRow ? rt.viewOneRowTitle : rt.viewTwoRowTitle}
            className="inline-flex h-9 w-9 shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-sky-50 p-0 text-blue-700 transition-colors hover:border-blue-300 hover:bg-sky-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
          >
            {twoRow ? (
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3.5" y="9" width="17" height="6" rx="1.8" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3.5" y="4" width="17" height="6" rx="1.8" />
                <rect x="3.5" y="14" width="17" height="6" rx="1.8" />
              </svg>
            )}
          </button>
        </>
      }
    />
      {savedFlash ? (
        <span
          role="status"
          data-testid="crew-tab-order-saved"
          className="absolute right-0 top-full z-20 mt-1 inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[11.5px] leading-none font-extrabold text-emerald-700 shadow-sm"
        >
          {rt.savedFlash}
        </span>
      ) : null}
    </div>
  );
}
