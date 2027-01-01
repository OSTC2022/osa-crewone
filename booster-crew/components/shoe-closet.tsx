"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import {
  EMPTY_SHOE_BOARD,
  SHOE_CATALOG_URL,
  SHOE_CATEGORIES,
  SHOE_CATEGORY_LABELS,
  SHOE_PLATE_OPTIONS,
  SHOE_TARGET_KM_BY_CATEGORY,
  buildShoeSearchIndex,
  formatShoeKm,
  formatShoeTargetKm,
  isShoeCategory,
  recommendedShoeTargetKm,
  searchRunningShoes,
  shoeBarWidthPct,
  shoeWearLabel,
  type CatalogShoe,
  type MemberShoeView,
  type ShoeBoard,
  type ShoeCategory,
  type ShoeSearchIndexEntry,
  type ShoeWear,
} from "@/lib/member-shoes";

/**
 * 크루원 「👟 내 신발장」 — 러닝화 로테이션 · 오픈 데이터 자동완성 검색 · 수명 게이지
 *
 *  · 신발 카드(컴팩트 아이스 블루): 한 줄 ① [기본 배지·기본으로 버튼] 모델명 · 우측 수명 km(%)
 *      ② 스펙 인라인 한 줄(칩 테두리 없음) + 교체 알림 · 관리 ▾  ③ 슬림 h-1.5 수명 게이지
 *      0~79% 블루 / 80~99% 앰버(교체 준비) / 100%+ 레드(교체 권장)
 *      관리 ▾ 펼침: 수정 / 은퇴·복귀 / 삭제(인라인 확인)
 *  · + 신발 추가 모달: 실시간 자동완성 검색(한글·영문 브랜드/모델) → 후보 탭 시 스펙·권장 수명 자동 입력
 *      카탈로그에 없으면 직접 입력. 기존에 뛴 거리 · 기본 신발 토글.
 *  · 스펙 데이터: ShoeGeometry · Drop & Stack (CC BY 4.0) — 하단 한 줄 출처 표기
 *
 *  controlled(board + onBoardChange) 또는 uncontrolled(initialBoard) 모두 지원.
 */

const WEAR_BAR_CLASS: Record<ShoeWear, string> = {
  ok: "bg-gradient-to-r from-blue-600 to-sky-400",
  soon: "bg-amber-500",
  replace: "bg-rose-500",
};
const WEAR_BADGE_CLASS: Record<ShoeWear, string> = {
  ok: "bg-blue-50 text-blue-700 ring-blue-200",
  soon: "bg-amber-50 text-amber-700 ring-amber-200",
  replace: "bg-rose-50 text-rose-700 ring-rose-200",
};

type ShoeMsgKey = keyof Messages["shoeCloset"];
const SHOE_CAT_LABEL_KEY: Record<ShoeCategory, ShoeMsgKey> = {
  "road-race": "catRoadRace",
  "road-tempo": "catRoadTempo",
  "road-daily": "catRoadDaily",
  "road-max-cushion": "catRoadMaxCushion",
  trail: "catTrail",
  other: "catOther",
};
const SHOE_CAT_SELECT_KEY: Record<ShoeCategory, ShoeMsgKey> = {
  ...SHOE_CAT_LABEL_KEY,
  other: "catOtherSelect",
};
const SHOE_CAT_HINT_KEY: Record<ShoeCategory, ShoeMsgKey> = {
  "road-race": "hintRoadRace",
  "road-tempo": "hintRoadTempo",
  "road-daily": "hintRoadDaily",
  "road-max-cushion": "hintRoadMaxCushion",
  trail: "hintTrail",
  other: "hintOther",
};
const SHOE_PLATE_KEY: Record<string, ShoeMsgKey> = {
  "": "plateNone",
  carbon: "plateCarbon",
  carbon_composite: "plateCarbonComposite",
  pebax: "platePebax",
  nylon: "plateNylon",
  tpu: "plateTpu",
  rock_plate: "plateRock",
  glass_fiber: "plateGlassFiber",
  other: "plateOther",
};

let catalogIndexCache: ShoeSearchIndexEntry[] | null = null;
let catalogPromise: Promise<ShoeSearchIndexEntry[]> | null = null;

async function loadCatalogIndex(): Promise<ShoeSearchIndexEntry[]> {
  if (catalogIndexCache) return catalogIndexCache;
  if (!catalogPromise) {
    catalogPromise = fetch(SHOE_CATALOG_URL)
      .then((res) => {
        if (!res.ok) throw new Error("catalog fetch failed");
        return res.json();
      })
      .then((data: { shoes?: CatalogShoe[] }) => buildShoeSearchIndex(Array.isArray(data?.shoes) ? data.shoes : []))
      .then((index) => {
        catalogIndexCache = index;
        return index;
      })
      .catch((err) => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

type ShoeFormState = {
  brand: string;
  model: string;
  nickname: string;
  category: ShoeCategory;
  weightG: string;
  dropMm: string;
  stackHeelMm: string;
  stackForefootMm: string;
  plate: string;
  foam: string;
  initialKm: string;
  targetKm: string;
  isDefault: boolean;
};

function emptyForm(): ShoeFormState {
  return {
    brand: "",
    model: "",
    nickname: "",
    category: "other",
    weightG: "",
    dropMm: "",
    stackHeelMm: "",
    stackForefootMm: "",
    plate: "",
    foam: "",
    initialKm: "0",
    targetKm: String(SHOE_TARGET_KM_BY_CATEGORY.other),
    isDefault: false,
  };
}

function formFromShoe(shoe: MemberShoeView): ShoeFormState {
  return {
    brand: shoe.brand ?? "",
    model: shoe.model ?? "",
    nickname: shoe.nickname ?? "",
    category: isShoeCategory(shoe.category) ? shoe.category : "other",
    weightG: shoe.weightG != null ? String(shoe.weightG) : "",
    dropMm: shoe.dropMm != null ? String(shoe.dropMm) : "",
    stackHeelMm: shoe.stackHeelMm != null ? String(shoe.stackHeelMm) : "",
    stackForefootMm: shoe.stackForefootMm != null ? String(shoe.stackForefootMm) : "",
    plate: shoe.plate ?? "",
    foam: shoe.foam ?? "",
    initialKm: String(shoe.initialKm ?? 0),
    targetKm: String(shoe.targetKm),
    isDefault: shoe.isDefault,
  };
}

type ModalState = { mode: "add"; defaultOn: boolean } | { mode: "edit"; shoe: MemberShoeView };

export function ShoeCloset({
  initialBoard,
  board: controlledBoard,
  onBoardChange,
  expanded: controlledExpanded,
  onExpandedChange,
  hideTrigger = false,
}: {
  initialBoard?: ShoeBoard;
  board?: ShoeBoard;
  onBoardChange?: (board: ShoeBoard) => void;
  /** 펼침 상태를 부모가 소유(예: /me 상단 컴팩트 액션 바의 [👟 신발장] 버튼) — 없으면 내부 상태 */
  expanded?: boolean;
  onExpandedChange?: (next: boolean) => void;
  /** true 면 접힘 상태에서 아무것도 그리지 않는다 — 부모의 컴팩트 버튼이 열고 닫는다 */
  hideTrigger?: boolean;
}) {
  const { m } = useI18n();
  const sh = m.shoeCloset;
  const [innerBoard, setInnerBoard] = useState<ShoeBoard>(initialBoard ?? EMPTY_SHOE_BOARD);
  const board = controlledBoard ?? innerBoard;
  /** 신발 1켤레 이상 등록 시 기본은 1줄 접힘 — 탭하면 전체 목록(추가·수정·삭제)이 펼쳐진다 */
  const [innerExpanded, setInnerExpanded] = useState(false);
  const expanded = controlledExpanded ?? innerExpanded;
  const setExpanded = (next: boolean) => {
    if (controlledExpanded === undefined) setInnerExpanded(next);
    onExpandedChange?.(next);
  };
  const [modal, setModal] = useState<ModalState | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; kind: "retire" | "delete" } | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function applyBoard(next: ShoeBoard) {
    const safe: ShoeBoard = { tableReady: next.tableReady !== false, shoes: Array.isArray(next.shoes) ? next.shoes : [] };
    // 신발이 0켤레가 되면(마지막 신발 삭제 등) 펼침 상태 초기화 — 다음에 추가한 첫 신발은 다시 1줄 접힘으로
    //  · 펼침을 부모가 소유할 때(controlledExpanded)는 빈 신발장 안내(+ 첫 신발 추가)를 계속 보여 준다
    if (safe.shoes.length === 0 && controlledExpanded === undefined) setInnerExpanded(false);
    if (!controlledBoard) setInnerBoard(safe);
    onBoardChange?.(safe);
  }

  function flash(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }

  async function runAction(kind: "default" | "retire" | "restore" | "delete", shoe: MemberShoeView) {
    if (busyAction) return;
    setBusyAction(`${kind}-${shoe.id}`);
    setConfirm(null);
    try {
      let res: Response;
      if (kind === "delete") {
        res = await fetch(`/api/me/shoes?id=${encodeURIComponent(shoe.id)}`, { method: "DELETE" });
      } else {
        res = await fetch("/api/me/shoes", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: shoe.id, action: kind }),
        });
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        tableReady?: boolean;
        shoes?: MemberShoeView[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || sh.errRequest);
      applyBoard({ tableReady: data.tableReady !== false, shoes: data.shoes ?? [] });
      flash(
        kind === "default"
          ? formatMessage(sh.defaultToast, { name: shoe.displayName })
          : kind === "retire"
            ? sh.retiredToast
            : kind === "restore"
              ? sh.restoredToast
              : sh.deletedToast,
      );
    } catch (err) {
      flash(err instanceof Error ? err.message : sh.errRequest);
    } finally {
      setBusyAction(null);
    }
  }

  if (!board.tableReady) return null;

  const shoes = board.shoes;
  const activeShoes = shoes.filter((s) => s.status === "active");
  const retiredShoes = shoes.filter((s) => s.status !== "active");
  const collapsed = shoes.length > 0 && !expanded;
  const defaultShoe = activeShoes.find((s) => s.isDefault) ?? activeShoes[0] ?? shoes[0] ?? null;
  const countLabel = activeShoes.length > 0 ? activeShoes.length : shoes.length;
  // 접힘 상태에서 자체 트리거 바를 숨기는 모드 — 부모(컴팩트 액션 바)의 [👟 신발장] 버튼이 열고 닫는다
  if (collapsed && hideTrigger) return null;

  return (
    <section
      className={`relative overflow-hidden rounded-[1.25rem] border border-sky-200/70 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03),0_14px_36px_-26px_rgba(37,99,235,0.32)] ${
        collapsed ? "px-3 py-0 sm:px-4" : "p-3 sm:p-4"
      }`}
      style={{ background: "linear-gradient(180deg, #f4f9ff 0%, #ffffff 62%)" }}
      data-testid="shoe-closet"
      data-collapsed={collapsed ? "true" : "false"}
      aria-label={sh.sectionAria}
    >
      <div className="pointer-events-none absolute -right-14 -top-16 h-36 w-36 rounded-full bg-sky-200/40 blur-3xl" />
      {collapsed && defaultShoe ? (
        /* 신발 1켤레 이상 — 기본 1줄 접힘 바 (높이 약 50px). 탭하면 전체 신발장 펼침 */
        <button
          type="button"
          data-testid="shoe-collapsed-bar"
          aria-expanded={false}
          aria-controls="shoe-closet-body"
          onClick={() => setExpanded(true)}
          className="relative flex min-h-[50px] w-full items-center gap-1.5 py-1.5 text-left"
        >
          <span className="shrink-0 whitespace-nowrap text-[12.5px] font-extrabold leading-tight tracking-tight text-slate-900">
            {sh.title}
          </span>
          <span
            data-testid="shoe-collapsed-count"
            className="shrink-0 whitespace-nowrap rounded-full bg-blue-50 px-1.5 py-0.5 text-[9.5px] font-extrabold leading-none text-blue-700 ring-1 ring-blue-100"
          >
            {formatMessage(sh.pairCount, { n: countLabel })}
          </span>
          <span className="flex min-w-0 flex-1 items-baseline gap-1 overflow-hidden">
            <span
              data-testid="shoe-collapsed-default-name"
              className="min-w-0 truncate text-[11px] font-semibold leading-tight text-slate-600"
            >
              {defaultShoe.displayName}
            </span>
            <span
              data-testid="shoe-collapsed-default-km"
              className="shrink-0 whitespace-nowrap text-[10.5px] font-extrabold leading-tight tabular-nums text-blue-700"
            >
              {formatShoeKm(defaultShoe.totalKm)}km
            </span>
          </span>
          <span
            data-testid="shoe-collapsed-toggle"
            className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full border border-sky-200 bg-white px-2 py-1 text-[10px] font-extrabold leading-none text-blue-700 shadow-[0_2px_6px_-4px_rgba(37,99,235,0.5)]"
          >
            {sh.expand} <span aria-hidden="true" className="text-[8px]">▾</span>
          </span>
        </button>
      ) : (
        <div className="relative flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[14px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-[15px]">{sh.title}</h2>
            <p className="mt-0.5 truncate text-[10.5px] leading-tight text-slate-500" data-testid="shoe-closet-count">
              {formatMessage(sh.pairCount, { n: activeShoes.length })}
              {activeShoes.some((s) => s.isDefault)
                ? formatMessage(sh.defaultSuffix, { name: activeShoes.find((s) => s.isDefault)?.displayName ?? "" })
                : sh.noDefault}
              <span className="hidden sm:inline">{sh.autoAccumulate}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* 펼침 상태 버튼 순서 [+ 신발 추가] → [접기 ▴] — 접힘 상태의 맨 오른쪽 `펼치기 ▾` 와 같은 우측 끝 좌표에 고정 */}
            <button
              type="button"
              data-testid="shoe-add-button"
              onClick={() => setModal({ mode: "add", defaultOn: activeShoes.length === 0 })}
              className="btn-primary h-8 shrink-0 whitespace-nowrap !px-2.5 !py-0 !text-[11.5px]"
            >
              {sh.addButton}
            </button>
            {shoes.length > 0 ? (
              <button
                type="button"
                data-testid="shoe-collapse-button"
                aria-expanded={true}
                aria-controls="shoe-closet-body"
                onClick={() => setExpanded(false)}
                className="btn-ghost h-8 shrink-0 whitespace-nowrap !px-2 !py-0 !text-[11.5px]"
              >
                {sh.collapse} <span aria-hidden="true" className="text-[8px]">▴</span>
              </button>
            ) : null}
          </div>
        </div>
      )}

      {toast ? (
        <p
          role="status"
          data-testid="shoe-toast"
          className={`relative rounded-lg border border-blue-100 bg-blue-50/90 px-2.5 py-1 text-[11px] font-bold text-blue-800 ${
            collapsed ? "mb-2" : "mt-2"
          }`}
        >
          {toast}
        </p>
      ) : null}

      {collapsed ? null : (
      <div id="shoe-closet-body">
      {shoes.length === 0 ? (
        <div
          data-testid="shoe-empty"
          className="relative mt-2.5 rounded-xl border border-dashed border-sky-200 bg-white/70 px-3 py-5 text-center"
        >
          <div className="text-[20px]" aria-hidden="true">
            👟
          </div>
          <p className="mt-1 text-[12.5px] font-extrabold text-slate-700">{sh.emptyTitle}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            {sh.emptyLine1}
            <br className="hidden sm:block" /> {sh.emptyLine2}
          </p>
          <button
            type="button"
            data-testid="shoe-empty-add"
            onClick={() => setModal({ mode: "add", defaultOn: true })}
            className="btn-primary mt-3 h-8 !px-3.5 !py-0 !text-[11.5px]"
          >
            {sh.addFirst}
          </button>
        </div>
      ) : (
        <div className="relative mt-2.5 space-y-2">
          <ul className="space-y-1.5" data-testid="shoe-list-active">
            {activeShoes.map((shoe) => (
              <ShoeCard
                key={shoe.id}
                shoe={shoe}
                busyAction={busyAction}
                confirm={confirm}
                menuOpen={menuOpenId === shoe.id}
                onToggleMenu={() => setMenuOpenId((cur) => (cur === shoe.id ? null : shoe.id))}
                onCloseMenu={() => setMenuOpenId(null)}
                onConfirm={setConfirm}
                onEdit={() => setModal({ mode: "edit", shoe })}
                onAction={(kind) => void runAction(kind, shoe)}
              />
            ))}
          </ul>
          {activeShoes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-200 bg-white/70 px-3 py-3.5 text-center text-[11.5px] text-slate-500">
              {sh.noActive}
            </p>
          ) : null}

          {retiredShoes.length > 0 ? (
            <div className="border-t border-sky-100/80 pt-2" data-testid="shoe-retired-group">
              <p className="mb-1 text-[10px] font-extrabold text-slate-400">
                {formatMessage(sh.retiredGroup, { n: retiredShoes.length })}
              </p>
              <ul className="space-y-1.5">
                {retiredShoes.map((shoe) => (
                  <ShoeCard
                    key={shoe.id}
                    shoe={shoe}
                    busyAction={busyAction}
                    confirm={confirm}
                    menuOpen={menuOpenId === shoe.id}
                    onToggleMenu={() => setMenuOpenId((cur) => (cur === shoe.id ? null : shoe.id))}
                    onCloseMenu={() => setMenuOpenId(null)}
                    onConfirm={setConfirm}
                    onEdit={() => setModal({ mode: "edit", shoe })}
                    onAction={(kind) => void runAction(kind, shoe)}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      <p
        data-testid="shoe-catalog-attribution"
        className="relative mt-2 text-center text-[9px] leading-relaxed text-slate-400"
      >
        {sh.attribution}{" "}
        <a
          href="https://shoegeometry.com/data"
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-slate-300 underline-offset-2 hover:text-blue-600"
        >
          ShoeGeometry
        </a>{" "}
        ·{" "}
        <a
          href="https://dropandstack.com/data/running-shoe-specs/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-slate-300 underline-offset-2 hover:text-blue-600"
        >
          Drop & Stack
        </a>{" "}
        (CC BY 4.0)
      </p>
      </div>
      )}

      {modal ? (
        <ShoeFormModal
          key={modal.mode === "edit" ? `edit-${modal.shoe.id}` : `add-${modal.defaultOn ? "default" : "plain"}`}
          mode={modal.mode}
          shoe={modal.mode === "edit" ? modal.shoe : null}
          defaultOn={modal.mode === "add" ? modal.defaultOn : false}
          onClose={() => setModal(null)}
          onSaved={(next, message) => {
            applyBoard(next);
            setModal(null);
            flash(message);
          }}
        />
      ) : null}
    </section>
  );
}

function ShoeCard({
  shoe,
  busyAction,
  confirm,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onConfirm,
  onEdit,
  onAction,
}: {
  shoe: MemberShoeView;
  busyAction: string | null;
  confirm: { id: string; kind: "retire" | "delete" } | null;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onConfirm: (next: { id: string; kind: "retire" | "delete" } | null) => void;
  onEdit: () => void;
  onAction: (kind: "default" | "retire" | "restore" | "delete") => void;
}) {
  const { locale, m } = useI18n();
  const sh = m.shoeCloset;
  const retired = shoe.status !== "active";
  const barWidth = shoeBarWidthPct(shoe.totalKm, shoe.targetKm);
  const wear: ShoeWear = retired ? "ok" : shoe.wear;
  const confirming = confirm && confirm.id === shoe.id ? confirm.kind : null;
  const busy = Boolean(busyAction && busyAction.endsWith(shoe.id));
  const categoryLabel = isShoeCategory(shoe.category)
    ? locale === "en"
      ? sh[SHOE_CAT_LABEL_KEY[shoe.category]]
      : SHOE_CATEGORY_LABELS[shoe.category]
    : null;
  const menuOpenNow = menuOpen && !confirming && !busy;

  const inlineSpecs: string[] = [];
  if (shoe.nickname && shoe.fullName) inlineSpecs.push(shoe.fullName);
  if (categoryLabel) inlineSpecs.push(categoryLabel);

  return (
    <li
      data-testid={`shoe-card-${shoe.id}`}
      data-wear={shoe.wear}
      data-wear-class={wear}
      data-default={shoe.isDefault ? "true" : "false"}
      data-status={shoe.status}
      className={`relative rounded-xl border px-2 py-2 transition-colors sm:px-3 ${
        retired
          ? "border-slate-200/80 bg-slate-50/70 opacity-90"
          : shoe.isDefault
            ? "border-blue-200/90 bg-blue-50/70 shadow-[inset_3px_0_0_0_rgba(96,165,250,0.65)]"
            : "border-sky-100 bg-white/85 hover:border-sky-200"
      }`}
    >
      {/* ① [기본] 배지(또는 기본으로 버튼) · 모델명 · 우측 수명 */}
      <div className="flex items-center gap-1">
        {shoe.isDefault && !retired ? (
          <span
            data-testid={`shoe-default-badge-${shoe.id}`}
            className="inline-flex h-[18px] shrink-0 items-center rounded-full bg-blue-600 px-1.5 text-[9.5px] font-extrabold leading-none text-white"
          >
            {sh.badgeDefault}
          </span>
        ) : !retired ? (
          <button
            type="button"
            data-testid={`shoe-set-default-${shoe.id}`}
            disabled={busy}
            onClick={() => onAction("default")}
            title={sh.setDefaultTitle}
            className="inline-flex h-[18px] shrink-0 items-center rounded-full border border-sky-300 bg-white px-1.5 text-[9.5px] font-extrabold leading-none text-blue-700 transition-colors hover:border-blue-400 hover:bg-blue-50 disabled:opacity-60"
          >
            {sh.setDefault}
          </button>
        ) : (
          <span className="inline-flex h-[18px] shrink-0 items-center rounded-full bg-slate-200 px-1.5 text-[9.5px] font-extrabold leading-none text-slate-600">
            {sh.badgeRetired}
          </span>
        )}
        <span
          data-testid={`shoe-name-${shoe.id}`}
          className={`min-w-0 flex-1 truncate text-[12.5px] font-extrabold leading-tight ${retired ? "text-slate-600" : "text-slate-900"}`}
        >
          {shoe.displayName}
        </span>
        <span
          data-testid={`shoe-gauge-text-${shoe.id}`}
          title={shoe.loggedKm > 0 ? formatMessage(sh.loggedTitle, { km: shoe.loggedKm.toFixed(1) }) : undefined}
          className="shrink-0 whitespace-nowrap text-[11px] font-extrabold leading-none tabular-nums text-slate-700"
        >
          {formatShoeKm(shoe.totalKm)} / {formatShoeTargetKm(shoe.targetKm)} km{" "}
          <span className="text-[9px] font-semibold text-slate-400">({shoe.percent}%)</span>
        </span>
      </div>

      {/* ② 스펙 인라인 한 줄(칩 테두리 없음) + 교체 알림 · 관리 ▾ */}
      <div className="mt-0.5 flex items-center gap-1.5">
        <div
          data-testid={`shoe-spec-chips-${shoe.id}`}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden whitespace-nowrap text-[10.5px] font-semibold leading-tight text-slate-500"
        >
          {inlineSpecs.map((text, i) => (
            <span key={`${text}-${i}`} className="contents">
              {i > 0 ? (
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
              ) : null}
              <span className="shrink-0">{text}</span>
            </span>
          ))}
          {inlineSpecs.length > 0 && shoe.specChips.length > 0 ? (
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
          ) : null}
          {shoe.specChips.map((chip, i) => (
            <span key={`${chip}-${i}`} className="contents">
              {i > 0 ? (
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
              ) : null}
              <span data-testid="shoe-spec-chip" className="shrink-0">
                {chip}
              </span>
            </span>
          ))}
        </div>
        {!retired && shoe.wear !== "ok" ? (
          <span
            data-testid={`shoe-wear-badge-${shoe.id}`}
            data-wear={shoe.wear}
            className={`shrink-0 whitespace-nowrap rounded-full px-1.5 text-[9.5px] font-extrabold leading-[16px] ring-1 ${WEAR_BADGE_CLASS[shoe.wear]}`}
          >
            {locale === "en"
              ? shoe.wear === "replace"
                ? sh.wearReplace
                : shoe.wear === "soon"
                  ? sh.wearSoon
                  : sh.wearOk
              : shoeWearLabel(shoe.wear)}
          </span>
        ) : null}
        <button
          type="button"
          data-testid={`shoe-menu-toggle-${shoe.id}`}
          aria-haspopup="menu"
          aria-expanded={menuOpenNow}
          aria-controls={`shoe-menu-${shoe.id}`}
          disabled={busy}
          onClick={onToggleMenu}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1 py-0.5 text-[10px] font-bold leading-none text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:opacity-60"
        >
          {sh.manage}
          <span
            aria-hidden="true"
            className={`inline-block text-[8px] transition-transform ${menuOpenNow ? "rotate-180" : ""}`}
          >
            ▾
          </span>
        </button>
      </div>

      {/* ③ 슬림 수명 게이지 — 0~79% 블루 / 80~99% 앰버 / 100%+ 레드 */}
      <div
        role="progressbar"
        aria-label={formatMessage(sh.gaugeAria, { name: shoe.displayName })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={barWidth}
        data-testid={`shoe-gauge-${shoe.id}`}
        data-wear={shoe.wear}
        data-wear-class={wear}
        data-percent={shoe.percent}
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-sky-100/70"
      >
        <div
          data-testid={`shoe-gauge-fill-${shoe.id}`}
          data-wear={shoe.wear}
          className={`h-full rounded-full transition-[width] duration-500 ${WEAR_BAR_CLASS[wear]}`}
          style={{ width: `${barWidth}%` }}
        />
      </div>

      {/* 관리 메뉴 펼침 / 은퇴·삭제 인라인 확인 */}
      {confirming === "retire" ? (
        <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 rounded-lg border border-sky-100 bg-white/80 px-2 py-1">
          <span className="mr-auto text-[10.5px] font-bold text-slate-600">{sh.retireConfirm}</span>
          <button
            type="button"
            data-testid={`shoe-confirm-retire-${shoe.id}`}
            disabled={busy}
            onClick={() => onAction("retire")}
            className="rounded-md bg-slate-700 px-2 py-0.5 text-[10.5px] font-extrabold text-white disabled:opacity-60"
          >
            {sh.retire}
          </button>
          <button
            type="button"
            data-testid={`shoe-confirm-cancel-${shoe.id}`}
            onClick={() => onConfirm(null)}
            className="rounded-md border border-sky-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-500"
          >
            {m.common.cancel}
          </button>
        </div>
      ) : confirming === "delete" ? (
        <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 rounded-lg border border-rose-100 bg-white/80 px-2 py-1">
          <span className="mr-auto text-[10.5px] font-bold text-rose-600">{sh.deleteConfirm}</span>
          <button
            type="button"
            data-testid={`shoe-confirm-delete-${shoe.id}`}
            disabled={busy}
            onClick={() => onAction("delete")}
            className="rounded-md bg-rose-500 px-2 py-0.5 text-[10.5px] font-extrabold text-white disabled:opacity-60"
          >
            {sh.deleteAction}
          </button>
          <button
            type="button"
            data-testid={`shoe-confirm-cancel-${shoe.id}`}
            onClick={() => onConfirm(null)}
            className="rounded-md border border-sky-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-500"
          >
            {m.common.cancel}
          </button>
        </div>
      ) : menuOpenNow ? (
        <div
          id={`shoe-menu-${shoe.id}`}
          role="menu"
          data-testid={`shoe-menu-${shoe.id}`}
          className="mt-1.5 flex items-center gap-1 rounded-lg border border-sky-100 bg-white/90 px-1.5 py-1"
        >
          <button
            type="button"
            role="menuitem"
            data-testid={`shoe-edit-${shoe.id}`}
            onClick={() => {
              onCloseMenu();
              onEdit();
            }}
            disabled={busy}
            className="rounded-md px-2 py-0.5 text-[10.5px] font-extrabold text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-700 disabled:opacity-60"
          >
            {sh.editAction}
          </button>
          {retired ? (
            <button
              type="button"
              role="menuitem"
              data-testid={`shoe-restore-${shoe.id}`}
              disabled={busy}
              onClick={() => {
                onCloseMenu();
                onAction("restore");
              }}
              className="rounded-md px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-60"
            >
              {sh.restore}
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              data-testid={`shoe-retire-${shoe.id}`}
              disabled={busy}
              onClick={() => {
                onCloseMenu();
                onConfirm({ id: shoe.id, kind: "retire" });
              }}
              className="rounded-md px-2 py-0.5 text-[10.5px] font-extrabold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-60"
            >
              {sh.retire}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            data-testid={`shoe-delete-${shoe.id}`}
            disabled={busy}
            onClick={() => {
              onCloseMenu();
              onConfirm({ id: shoe.id, kind: "delete" });
            }}
            className="ml-auto rounded-md px-2 py-0.5 text-[10.5px] font-bold text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60"
          >
            {sh.deleteAction}
          </button>
        </div>
      ) : null}
    </li>
  );
}

function ShoeFormModal({
  mode,
  shoe,
  defaultOn,
  onClose,
  onSaved,
}: {
  mode: "add" | "edit";
  shoe: MemberShoeView | null;
  defaultOn: boolean;
  onClose: () => void;
  onSaved: (board: ShoeBoard, message: string) => void;
}) {
  const { locale, m } = useI18n();
  const sh = m.shoeCloset;
  function candidateMeta(s: CatalogShoe): string {
    const bits: string[] = [];
    if (s.weightG != null) bits.push(`${s.weightG}g`);
    if (s.dropMm != null) bits.push(`${s.dropMm}mm`);
    if (s.stackHeelMm != null && s.stackForefootMm != null) bits.push(`${s.stackHeelMm}/${s.stackForefootMm}mm`);
    bits.push(formatMessage(sh.recommended, { km: s.targetKm }));
    return bits.join(" · ");
  }
  const [form, setForm] = useState<ShoeFormState>(() => {
    if (mode === "edit" && shoe) return formFromShoe(shoe);
    return { ...emptyForm(), isDefault: defaultOn };
  });
  const [targetTouched, setTargetTouched] = useState(mode === "edit");
  const [catalogId, setCatalogId] = useState<string | null>(mode === "edit" && shoe ? shoe.catalogId : null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<ShoeSearchIndexEntry[] | null>(catalogIndexCache);
  const [catalogLoading, setCatalogLoading] = useState(catalogIndexCache === null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selected, setSelected] = useState<CatalogShoe | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (catalogIndexCache !== null) return;
    let alive = true;
    loadCatalogIndex()
      .then((idx) => {
        if (!alive) return;
        setIndex(idx);
        setCatalogError(null);
      })
      .catch(() => {
        if (alive) setCatalogError(sh.searchError);
      })
      .finally(() => {
        if (alive) setCatalogLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const results = useMemo(() => {
    if (!index || query.trim().length === 0) return [];
    return searchRunningShoes(index, query, 8);
  }, [index, query]);

  function pickCatalog(s: CatalogShoe) {
    setSelected(s);
    setCatalogId(s.id);
    setTargetTouched(false);
    setQuery("");
    setForm((f) => ({
      ...f,
      brand: s.brand ?? "",
      model: s.version ? `${s.model} ${s.version}` : (s.model ?? ""),
      category: isShoeCategory(s.category) ? s.category : "other",
      weightG: s.weightG != null ? String(s.weightG) : "",
      dropMm: s.dropMm != null ? String(s.dropMm) : "",
      stackHeelMm: s.stackHeelMm != null ? String(s.stackHeelMm) : "",
      stackForefootMm: s.stackForefootMm != null ? String(s.stackForefootMm) : "",
      plate: s.plate ?? "",
      foam: s.foam ?? "",
      targetKm: String(s.targetKm ?? recommendedShoeTargetKm(s.category, s.plate)),
    }));
  }

  function clearSelection() {
    setSelected(null);
    setCatalogId(null);
    setQuery("");
  }

  function setField<K extends keyof ShoeFormState>(key: K, value: ShoeFormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function changeCategory(next: ShoeCategory) {
    setForm((f) => ({
      ...f,
      category: next,
      targetKm: targetTouched ? f.targetKm : String(recommendedShoeTargetKm(next, f.plate)),
    }));
  }

  function changePlate(next: string) {
    setForm((f) => ({
      ...f,
      plate: next,
      targetKm: targetTouched ? f.targetKm : String(recommendedShoeTargetKm(f.category, next)),
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!form.model.trim()) {
      setFormError(sh.errModel);
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const payload = {
        catalogId,
        brand: form.brand,
        model: form.model,
        nickname: form.nickname,
        category: form.category,
        weightG: form.weightG,
        dropMm: form.dropMm,
        stackHeelMm: form.stackHeelMm,
        stackForefootMm: form.stackForefootMm,
        plate: form.plate,
        foam: form.foam,
        initialKm: form.initialKm,
        targetKm: form.targetKm,
        isDefault: form.isDefault,
      };
      const res =
        mode === "add"
          ? await fetch("/api/me/shoes", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch("/api/me/shoes", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: shoe?.id, action: "update", ...payload }),
            });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        tableReady?: boolean;
        shoes?: MemberShoeView[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || sh.errSave);
      onSaved(
        { tableReady: data.tableReady !== false, shoes: data.shoes ?? [] },
        mode === "add"
          ? form.isDefault
            ? sh.addedDefault
            : sh.added
          : sh.saved,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : sh.errSave);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <CrewModal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={mode === "add" ? sh.modalAddTitle : sh.modalEditTitle}
      description={
        mode === "add" ? sh.modalAddDesc : sh.modalEditDesc
      }
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={submit} data-testid="shoe-form" className="space-y-3" noValidate>
        {mode === "edit" && shoe ? (
          <div
            data-testid="shoe-edit-stats"
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-1.5 text-[11px] font-semibold text-slate-600"
          >
            <span>
              {sh.editLogged}{" "}
              <b className="font-extrabold tabular-nums text-slate-800">{shoe.loggedKm.toFixed(1)}km</b>
            </span>
            <span>
              {sh.editTotal}{" "}
              <b className="font-extrabold tabular-nums text-blue-700">
                {formatShoeKm(shoe.totalKm)} / {formatShoeTargetKm(shoe.targetKm)}km
              </b>{" "}
              ({shoe.percent}%)
            </span>
          </div>
        ) : null}
        {mode === "add" ? (
          <div data-testid="shoe-search-block">
            <label htmlFor="shoe-search-input" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.searchLabel} <span className="font-semibold text-slate-400">{sh.searchHint}</span>
            </label>
            <input
              id="shoe-search-input"
              data-testid="shoe-search-input"
              type="search"
              className="field"
              placeholder={sh.searchPlaceholder}
              value={query}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                if (selected) setSelected(null);
                if (catalogId) setCatalogId(null);
              }}
            />
            {catalogLoading ? (
              <p className="mt-1.5 text-[11px] font-semibold text-slate-400" data-testid="shoe-search-loading">
                {sh.searchLoading}
              </p>
            ) : null}
            {catalogError ? (
              <p className="mt-1.5 text-[11px] font-semibold text-rose-600" data-testid="shoe-search-error">
                {catalogError}
              </p>
            ) : null}
            {results.length > 0 ? (
              <ul
                data-testid="shoe-search-results"
                className="mt-1.5 max-h-[232px] divide-y divide-sky-50 overflow-y-auto rounded-xl border border-sky-100 bg-white shadow-[0_14px_30px_-20px_rgba(37,99,235,0.5)]"
              >
                {results.map((s, i) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-testid={`shoe-search-result-${i}`}
                      data-catalog-id={s.id}
                      onClick={() => pickCatalog(s)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-sky-50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-extrabold text-slate-900">{s.name}</span>
                        <span className="mt-0.5 block truncate text-[10.5px] font-semibold text-slate-500">
                          {candidateMeta(s)}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700">
                        {sh.pick}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {query.trim().length > 0 && !catalogLoading && index && results.length === 0 ? (
              <p className="mt-1.5 text-[11px] font-semibold text-slate-500" data-testid="shoe-search-no-result">
                {sh.noResult}
              </p>
            ) : null}
            {selected ? (
              <div
                data-testid="shoe-selected-summary"
                className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2"
              >
                <span className="min-w-0 truncate text-[11.5px] font-extrabold text-blue-800">
                  {formatMessage(sh.specsLoaded, { name: selected.name })}
                </span>
                <button
                  type="button"
                  data-testid="shoe-search-clear"
                  onClick={clearSelection}
                  className="shrink-0 text-[10.5px] font-bold text-blue-600 underline underline-offset-2"
                >
                  {sh.searchAgain}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="shoe-input-brand" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelBrand}
            </label>
            <input
              id="shoe-input-brand"
              data-testid="shoe-input-brand"
              className="field"
              placeholder={sh.phBrand}
              value={form.brand}
              onChange={(e) => setField("brand", e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="shoe-input-model" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelModel} <span className="text-rose-500">*</span>
            </label>
            <input
              id="shoe-input-model"
              data-testid="shoe-input-model"
              className="field"
              placeholder={sh.phModel}
              value={form.model}
              onChange={(e) => setField("model", e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="shoe-input-nickname" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelNickname} <span className="font-semibold text-slate-400">{sh.optional}</span>
            </label>
            <input
              id="shoe-input-nickname"
              data-testid="shoe-input-nickname"
              className="field"
              placeholder={sh.phNickname}
              value={form.nickname}
              onChange={(e) => setField("nickname", e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="shoe-input-category" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelCategory}
            </label>
            <select
              id="shoe-input-category"
              data-testid="shoe-input-category"
              className="field"
              value={form.category}
              onChange={(e) => changeCategory(e.target.value as ShoeCategory)}
            >
              {SHOE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {locale === "en" ? sh[SHOE_CAT_SELECT_KEY[c.id]] : c.label} ·{" "}
                  {locale === "en" ? sh[SHOE_CAT_HINT_KEY[c.id]] : c.hint}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="shoe-input-weight" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelWeight}
            </label>
            <input
              id="shoe-input-weight"
              data-testid="shoe-input-weight"
              className="field"
              inputMode="decimal"
              type="number"
              step="any"
              min="0"
              placeholder={sh.phWeight}
              value={form.weightG}
              onChange={(e) => setField("weightG", e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="shoe-input-drop" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelDrop}
            </label>
            <input
              id="shoe-input-drop"
              data-testid="shoe-input-drop"
              className="field"
              inputMode="decimal"
              type="number"
              step="any"
              min="0"
              placeholder={sh.phDrop}
              value={form.dropMm}
              onChange={(e) => setField("dropMm", e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="shoe-input-stack-heel" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelStackHeel}
            </label>
            <input
              id="shoe-input-stack-heel"
              data-testid="shoe-input-stack-heel"
              className="field"
              inputMode="decimal"
              type="number"
              step="any"
              min="0"
              placeholder={sh.phStackHeel}
              value={form.stackHeelMm}
              onChange={(e) => setField("stackHeelMm", e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="shoe-input-stack-fore" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelStackFore}
            </label>
            <input
              id="shoe-input-stack-fore"
              data-testid="shoe-input-stack-fore"
              className="field"
              inputMode="decimal"
              type="number"
              step="any"
              min="0"
              placeholder={sh.phStackFore}
              value={form.stackForefootMm}
              onChange={(e) => setField("stackForefootMm", e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="shoe-input-plate" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelPlate}
            </label>
            <select
              id="shoe-input-plate"
              data-testid="shoe-input-plate"
              className="field"
              value={form.plate}
              onChange={(e) => changePlate(e.target.value)}
            >
              {SHOE_PLATE_OPTIONS.map((p) => (
                <option key={p.id} value={p.id}>
                  {locale === "en" ? sh[SHOE_PLATE_KEY[p.id]] : p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="shoe-input-foam" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelFoam} <span className="font-semibold text-slate-400">{sh.optional}</span>
            </label>
            <input
              id="shoe-input-foam"
              data-testid="shoe-input-foam"
              className="field"
              placeholder={sh.phFoam}
              value={form.foam}
              onChange={(e) => setField("foam", e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="shoe-input-target" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelTarget}
            </label>
            <input
              id="shoe-input-target"
              data-testid="shoe-input-target"
              className="field"
              inputMode="decimal"
              type="number"
              step="any"
              min="1"
              placeholder={sh.phTarget}
              value={form.targetKm}
              onChange={(e) => {
                setTargetTouched(true);
                setField("targetKm", e.target.value);
              }}
            />
          </div>
          <div>
            <label htmlFor="shoe-input-initial" className="mb-1 block text-[12px] font-bold text-slate-700">
              {sh.labelInitial}
            </label>
            <input
              id="shoe-input-initial"
              data-testid="shoe-input-initial"
              className="field"
              inputMode="decimal"
              type="number"
              step="any"
              min="0"
              placeholder={sh.phInitial}
              value={form.initialKm}
              onChange={(e) => setField("initialKm", e.target.value)}
            />
          </div>
        </div>

        {!(mode === "edit" && shoe?.status === "retired") ? (
          <label
            htmlFor="shoe-input-default"
            className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5"
          >
            <span className="min-w-0">
              <span className="block text-[12px] font-extrabold text-slate-800">{sh.defaultTitle}</span>
              <span className="mt-0.5 block text-[10.5px] text-slate-500">
                {sh.defaultDesc}
              </span>
            </span>
            <input
              id="shoe-input-default"
              data-testid="shoe-input-default"
              type="checkbox"
              className="h-4 w-4 shrink-0 accent-blue-600"
              checked={form.isDefault}
              onChange={(e) => setField("isDefault", e.target.checked)}
            />
          </label>
        ) : null}

        {formError ? (
          <p
            role="alert"
            data-testid="shoe-form-error"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-600"
          >
            {formError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid="shoe-cancel"
            onClick={onClose}
            disabled={submitting}
            className="btn-ghost h-10 !px-4 !py-0 !text-[12.5px]"
          >
            {m.common.cancel}
          </button>
          <button
            type="submit"
            data-testid="shoe-submit"
            disabled={submitting}
            className="btn-primary h-10 !px-5 !py-0 !text-[12.5px]"
          >
            {submitting ? m.common.saving : mode === "add" ? sh.submitAdd : m.common.save}
          </button>
        </div>
      </form>
    </CrewModal>
  );
}
