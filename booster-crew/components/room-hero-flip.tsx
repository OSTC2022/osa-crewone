"use client";

import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/locale-provider";

/** 카드 본문 클릭으로 뒤집기는 버튼·링크·입력 등 인터랙티브 요소 클릭을 제외한다 */
const FLIP_CLICK_IGNORE_SELECTOR =
  'button, a, input, textarea, select, label, [role="button"], [data-no-flip], [data-testid$="-cover-upload-button"]';

/**
 * 3D 카드 플립 래퍼 (크루방 히어로 카드 · /home MY CREW · MY CARD · 프로필 모달 공용)
 *  · 앞면: 기존 카드 내용 (우측 상단 모서리 `↻` 아이콘 전용 미니 원형 버튼 — 글자 없음)
 *  · 뒷면: 사진(커버/카드 배경) 풀블리드 — 텍스트·지표 없이 사진만 (우측 상단 `↩` 아이콘 전용 버튼)
 *  · showFlipButton=false 이면 뒤집기 버튼을 아예 그리지 않는다 (배경 사진이 없는 타인 카드)
 *  · 부모 요소에 CSS perspective 를 준다: className 에 `[perspective:1600px]`
 *  · testIdPrefix 로 요소별 testid 를 구분한다 (기본 room-hero → room-hero-flip 등 기존 크루방과 동일)
 */
export function RoomHeroFlip({
  front,
  back,
  testIdPrefix = "room-hero",
  className = "",
  innerClassName = "",
  frontClassName = "",
  backClassName = "",
  showFlipButton = true,
  frontLeftAction,
  frontActions,
  flipAriaLabel,
  flipTitle,
  backAriaLabel,
  clickToFlip = false,
}: {
  front: ReactNode;
  back: ReactNode;
  /** testid 접두사 — `${prefix}-flip`, `${prefix}-flip-button`, `${prefix}-flip-back-button` 등 */
  testIdPrefix?: string;
  className?: string;
  innerClassName?: string;
  frontClassName?: string;
  backClassName?: string;
  /** false 면 앞면·뒷면 뒤집기 버튼을 모두 숨긴다 */
  showFlipButton?: boolean;
  /** 앞면 좌측 상단 모서리(32×32) — 우측 상단 `↻`·`⚙` 와 대칭으로 놓이는 별표(메인 크루) 버튼 */
  frontLeftAction?: ReactNode;
  /** 앞면 우측 상단 `↻` 왼쪽에 나란히 놓을 추가 아이콘 버튼(예: 인스타 · ⚙ 크루 설정) — flex gap-2 로 절대 겹치지 않는다 */
  frontActions?: ReactNode;
  flipAriaLabel?: string;
  flipTitle?: string;
  backAriaLabel?: string;
  /** 카드 본문(글자·여백)을 눌러도 앞면↔뒷면으로 뒤집기 — 버튼·링크·입력 등은 제외, 드래그(스와이프)는 무시 */
  clickToFlip?: boolean;
}) {
  const { m } = useI18n();
  const flipAria = flipAriaLabel ?? m.roomHeroFlip.flip;
  const flipTitleText = flipTitle ?? m.roomHeroFlip.flip;
  const backAria = backAriaLabel ?? m.roomHeroFlip.back;
  const [flipped, setFlipped] = useState(false);
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  function rememberPress(e: ReactPointerEvent<HTMLDivElement>) {
    pressRef.current = { x: e.clientX, y: e.clientY };
  }

  function handleBodyClick(e: ReactMouseEvent<HTMLDivElement>, targetFlipped: boolean) {
    if (!clickToFlip) return;
    if (flipped !== targetFlipped) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest(FLIP_CLICK_IGNORE_SELECTOR)) return;
    const start = pressRef.current;
    pressRef.current = null;
    if (start && (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8)) return;
    setFlipped(!targetFlipped);
  }

  return (
    <div
      data-testid={`${testIdPrefix}-flip`}
      data-flipped={flipped ? "true" : "false"}
      className={`relative ${className}`}
    >
      <div
        className={`relative transition-transform duration-500 ease-out [transform-style:preserve-3d] ${
          flipped ? "[transform:rotateY(180deg)]" : "[transform:rotateY(0deg)]"
        } ${innerClassName}`}
      >
        {/* 앞면 — 뒤집히면 pointer-events·포커스 차단(거울처럼 뒤집힌 좌상단 별표가 뒷면 '앞면으로' 버튼 클릭을 가로채지 않도록) */}
        <div
          data-testid={`${testIdPrefix}-front`}
          inert={flipped}
          aria-hidden={flipped}
          onPointerDown={rememberPress}
          onClick={(e) => handleBodyClick(e, false)}
          className={`relative [-webkit-backface-visibility:hidden] [backface-visibility:hidden] ${flipped ? "pointer-events-none" : ""} ${clickToFlip ? "cursor-pointer" : ""} ${frontClassName}`}
        >
          {front}
          {frontLeftAction ? (
            <div
              data-testid={`${testIdPrefix}-front-left-action`}
              className="absolute top-1.5 left-1.5 z-20 flex items-center gap-2"
            >
              {frontLeftAction}
            </div>
          ) : null}
          {showFlipButton || frontActions ? (
            <div
              data-testid={`${testIdPrefix}-front-actions`}
              className="absolute top-1.5 right-1.5 z-20 flex items-center gap-2"
            >
              {frontActions}
              {showFlipButton ? (
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-flip-button`}
                  aria-label={flipAria}
                  aria-pressed={flipped}
                  title={flipTitleText}
                  onClick={() => setFlipped(true)}
                  className="inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/80 bg-white/85 text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] backdrop-blur-sm transition hover:border-blue-300 hover:bg-white hover:text-blue-700 active:scale-95"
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
                    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                    <path d="M21 3v6h-6" />
                  </svg>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 뒷면 — 사진 풀블리드 */}
        <div
          data-testid={`${testIdPrefix}-back`}
          inert={!flipped}
          aria-hidden={!flipped}
          onPointerDown={rememberPress}
          onClick={(e) => handleBodyClick(e, true)}
          className={`absolute inset-0 overflow-hidden [-webkit-backface-visibility:hidden] [backface-visibility:hidden] [transform:rotateY(180deg)] ${flipped ? "" : "pointer-events-none"} ${clickToFlip ? "cursor-pointer" : ""} ${backClassName}`}
        >
          {back}
          {showFlipButton ? (
            <button
              type="button"
              data-testid={`${testIdPrefix}-flip-back-button`}
              aria-label={backAria}
              title={backAria}
              onClick={() => setFlipped(false)}
              className="absolute top-1.5 right-1.5 z-20 inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/30 bg-slate-900/45 text-white shadow-[0_6px_16px_-10px_rgba(15,23,42,0.75)] backdrop-blur-sm transition hover:bg-slate-900/65 active:scale-95"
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
                <path d="M3 12a9 9 0 1 0 2.64-6.36" />
                <path d="M3 21v-6h6" />
              </svg>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
