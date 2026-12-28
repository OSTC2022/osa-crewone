"use client";

import { useEffect, useId, useRef, useState } from "react";

import { formatKm } from "@/lib/format";
import type { MyCardDefaultShoe } from "@/lib/my-card-items";

/**
 * MY CARD 마일리지 박스 안 — 기본 신발 운동화 아이콘(👟) + 툴팁.
 *  · 기본 신발(is_default)이 있는 회원만 표시한다 (없으면 호출부에서 그리지 않는다).
 *  · 아이콘만 작게 보이고 텍스트는 없다 — 마우스 호버(데스크톱) 또는 클릭/탭(모바일) 시
 *    어떤 신발인지(별칭·브랜드 모델명, 누적 km 있으면 함께) 팝오버로 보여 준다.
 *  · 박스 「오늘」 라벨 옆(우측 정렬)에 놓이므로, 팝오버는 아이콘 왼쪽(right-full)으로
 *    숫자 줄 바로 위(-bottom-0.5)에 띄운다 — 숫자(0.0 km)를 가리지 않고 마일리지 박스 안에 머문다.
 *  · 마일리지 박스 전체는 /me 러닝 기록 링크라, 아이콘 클릭이 링크로 새지 않게
 *    preventDefault/stopPropagation 으로 막고 바깥 터치·Esc 로 닫는다.
 */
export function MileageShoeBadge({
  shoe,
  testId,
  disabled = false,
}: {
  shoe: MyCardDefaultShoe;
  testId: string;
  /** ⚙ 카드 꾸미기 미리보기 — 겉모습만 보여 주고 호버/클릭 반응은 끈다 */
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  // 바깥 터치(모바일)·Esc 로 툴팁 닫기
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const wrap = wrapRef.current;
      if (wrap && e.target instanceof Node && wrap.contains(e.target)) return;
      setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const fullName = [shoe.brand ?? "", shoe.model ?? ""].filter(Boolean).join(" ").trim();
  // 별칭이 표시 이름이고, 별칭과 다른 모델명이 있으면 보조 줄로 함께 보여 준다
  const subName = fullName && fullName !== shoe.name ? fullName : null;
  const kmLabel = shoe.totalKm !== null && Number.isFinite(shoe.totalKm) ? `${formatKm(shoe.totalKm)} km` : null;

  return (
    <span
      ref={wrapRef}
      data-testid={`${testId}-wrap`}
      data-default-shoe={shoe.name}
      className={`relative inline-flex shrink-0 items-center ${disabled ? "pointer-events-none" : "pointer-events-auto"}`}
      onPointerEnter={(e) => {
        if (disabled) return;
        if (e.pointerType === "mouse") setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (disabled) return;
        if (e.pointerType === "mouse") setOpen(false);
      }}
    >
      <button
        type="button"
        data-testid={testId}
        data-default-shoe={shoe.name}
        aria-label={`기본 신발 · ${shoe.name}`}
        aria-expanded={open}
        aria-controls={tipId}
        aria-haspopup="true"
        title={`기본 신발 · ${shoe.name}`}
        tabIndex={disabled ? -1 : 0}
        onClick={(e) => {
          // 마일리지 박스 전체 링크(/me?tab=logs) 이동과 충돌하지 않게 막는다
          e.preventDefault();
          e.stopPropagation();
          if (disabled) return;
          // 마우스: 호버로 이미 열려 있으므로 클릭은 열림 유지(벗어나면 닫힘) · 터치/펜: 탭 토글
          const pointerType = (e.nativeEvent as PointerEvent).pointerType || "mouse";
          if (pointerType === "mouse") {
            setOpen(true);
            return;
          }
          setOpen((v) => !v);
        }}
        className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border border-sky-200 bg-white/90 p-0 text-[12px] leading-none shadow-[0_2px_6px_-3px_rgba(37,99,235,0.45)] transition-colors hover:border-blue-300 hover:bg-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 active:scale-95"
      >
        <span aria-hidden="true">👟</span>
      </button>
      {open ? (
        <span
          id={tipId}
          role="tooltip"
          data-testid={`${testId}-popover`}
          className="pointer-events-auto absolute right-full -bottom-0.5 z-30 mr-1.5 block w-max max-w-[210px] rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-left text-[10.5px] leading-snug font-bold text-slate-700 shadow-[0_10px_24px_-12px_rgba(15,23,42,0.35)]"
        >
          <span className="block text-[9.5px] leading-none font-extrabold tracking-wide text-slate-400">기본 신발</span>
          <span
            data-testid={`${testId}-popover-name`}
            className="mt-0.5 block text-[11.5px] leading-tight font-extrabold break-words text-slate-800"
          >
            {shoe.name}
          </span>
          {subName ? (
            <span data-testid={`${testId}-popover-model`} className="mt-0.5 block text-[10px] leading-tight font-bold break-words text-slate-500">
              {subName}
            </span>
          ) : null}
          {kmLabel ? (
            <span data-testid={`${testId}-popover-km`} className="mt-0.5 block text-[10px] leading-tight font-extrabold tabular-nums text-blue-600">
              누적 {kmLabel}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
