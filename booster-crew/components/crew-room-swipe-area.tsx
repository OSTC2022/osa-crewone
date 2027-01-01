"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent as ReactTouchEvent } from "react";

import {
  dragFeedbackPx,
  isEditableTag,
  isHorizontalScrollContainer,
  resolveRoomSwipeAxis,
  resolveRoomSwipeStep,
  ROOM_SWIPE_IGNORE_ATTR,
} from "@/lib/room-swipe";
import {
  normalizeRoomTabOrder,
  resolveActiveRoomTab,
  resolveRoomTabSwipeTarget,
  roomTabHref,
  type RoomTabKey,
} from "@/lib/room-tabs";

/**
 * 크루방 본문 좌우 스와이프 내비게이션 — 상단 메뉴바 순서대로 다음/이전 메뉴 탭으로 넘긴다.
 *
 *  · 순서: 서버가 내려준 crews.room_tab_order 를 normalizeRoomTabOrder 로 정리한 그대로(상단 메뉴바와 같은 순서).
 *    크루장·운영진이 ⚙ 순서 편집을 저장하면 router.refresh 로 이 prop 이 새로 내려와 다음 스와이프부터 바로 따른다.
 *  · 양 끝 순환: 첫 탭에서 왼쪽 스와이프(이전) → 마지막 메뉴, 마지막 탭에서 오른쪽 스와이프(다음) → 첫 메뉴(크루방).
 *  · 손가락을 왼쪽으로 밀면 다음 메뉴(오른쪽 내용 → 다음), 오른쪽으로 밀면 이전 메뉴.
 *  · URL 동기화: 상단 메뉴 칩과 똑같은 roomTabHref 로 router.push → ?tab=·경로·뒤로가기·새로고침이 메뉴 클릭과 완전히 동일.
 *  · 가로 이동이 세로보다 명확히 우세할 때만(|dx| > |dy| × 1.35, |dx| ≥ 56px) 전환한다(세로 스크롤 방해 0).
 *  · 메뉴 안쪽의 가로 스크롤 요소(표 · 가로 카드 · 캘린더 · MY CREW CARD 하단 3장 슬라이드)나
 *    입력칸 위에서 시작한 터치는 DOM 을 거슬러 올라가며 확인해 절대 가로채지 않는다.
 */
export function CrewRoomSwipeArea({
  crewId,
  tabOrder,
  active: activeOverride,
  onNavigate,
  children,
}: {
  crewId: string;
  tabOrder?: unknown;
  /** 기본은 현재 주소(pathname · ?tab=)에서 읽는다 — QA 미리보기에서만 덮어쓴다 */
  active?: RoomTabKey;
  /** 기본은 router.push — QA 미리보기에서만 가로챈다 */
  onNavigate?: (href: string, key: RoomTabKey) => void;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const order = useMemo(() => normalizeRoomTabOrder(tabOrder), [tabOrder]);
  const orderSig = order.join(",");
  const resolvedActive = activeOverride ?? resolveActiveRoomTab(pathname, tabParam, order);

  const navLockUntilRef = useRef(0);
  const suppressClickUntilRef = useRef(0);
  const gestureRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    axis: "x" | "y" | null;
  } | null>(null);
  const [dragPx, setDragPx] = useState(0);

  // 탭이 실제로 바뀌면(서버 반영 완료) 곧바로 다시 스와이프할 수 있게 잠금 해제
  useEffect(() => {
    navLockUntilRef.current = 0;
  }, [resolvedActive]);

  const navigateByDir = useCallback(
    (dir: 1 | -1) => {
      if (Date.now() < navLockUntilRef.current) return;
      const target = resolveRoomTabSwipeTarget(order, resolvedActive, dir);
      if (target.key === resolvedActive) return;
      const href = roomTabHref(crewId, target.key);
      navLockUntilRef.current = Date.now() + 1400;
      if (onNavigate) {
        onNavigate(href, target.key);
        return;
      }
      router.push(href);
    },
    [crewId, onNavigate, order, resolvedActive, router],
  );

  // 이웃 메뉴 두 개를 미리 받아 두어 스와이프가 곧바로 넘어가게 한다(메뉴 순서가 바뀌면 다시 계산)
  useEffect(() => {
    if (onNavigate) return;
    const prev = resolveRoomTabSwipeTarget(order, resolvedActive, -1);
    const next = resolveRoomTabSwipeTarget(order, resolvedActive, 1);
    try {
      router.prefetch(roomTabHref(crewId, prev.key));
      router.prefetch(roomTabHref(crewId, next.key));
    } catch {
      /* 프리페치 미지원 환경 무시 */
    }
  }, [crewId, order, resolvedActive, onNavigate, router]);

  /** 스와이프를 가로채면 안 되는 요소 위에서 시작했는지 — target 에서 경계(root)까지 거슬러 올라가며 검사 */
  function shouldIgnoreGesture(target: EventTarget | null, boundary: HTMLElement): boolean {
    let el: HTMLElement | null = target instanceof Element ? (target as HTMLElement) : null;
    while (el && el !== boundary.parentElement) {
      if (el.hasAttribute(ROOM_SWIPE_IGNORE_ATTR)) return true;
      if (isEditableTag(el.tagName) || el.isContentEditable) return true;
      try {
        const cs = window.getComputedStyle(el);
        if (
          isHorizontalScrollContainer({
            overflowX: cs.overflowX,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          })
        ) {
          return true;
        }
      } catch {
        /* getComputedStyle 실패한 노드는 건너뛴다 */
      }
      if (el === boundary) break;
      el = el.parentElement;
    }
    return false;
  }

  function onTouchStart(e: ReactTouchEvent<HTMLDivElement>) {
    gestureRef.current = null;
    if (e.touches.length !== 1) return;
    if (shouldIgnoreGesture(e.target, e.currentTarget)) return;
    const t = e.touches[0];
    gestureRef.current = {
      id: t.identifier,
      startX: t.clientX,
      startY: t.clientY,
      dx: 0,
      dy: 0,
      axis: null,
    };
  }

  function onTouchMove(e: ReactTouchEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g) return;
    const touch = Array.from(e.touches).find((t) => t.identifier === g.id);
    if (!touch) return;
    const dx = touch.clientX - g.startX;
    const dy = touch.clientY - g.startY;
    if (!g.axis) {
      const axis = resolveRoomSwipeAxis(dx, dy);
      if (!axis) return;
      g.axis = axis;
    }
    if (g.axis !== "x") return;
    g.dx = dx;
    g.dy = dy;
    setDragPx(dragFeedbackPx(dx));
  }

  function finishGesture(cancelled: boolean) {
    const g = gestureRef.current;
    gestureRef.current = null;
    setDragPx(0);
    if (!g || g.axis !== "x" || cancelled) return;
    const step = resolveRoomSwipeStep(g.dx, g.dy);
    if (step === 0) return;
    // 스와이프 직후 따라오는 click(탭 안 링크·버튼 오작동) 억제
    suppressClickUntilRef.current = Date.now() + 450;
    navigateByDir(step);
  }

  return (
    <div
      data-testid="crew-room-swipe-area"
      data-active-tab={resolvedActive}
      data-tab-order={orderSig}
      data-tab-count={order.length}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={() => finishGesture(false)}
      onTouchCancel={() => finishGesture(true)}
      onClickCapture={(e) => {
        if (Date.now() < suppressClickUntilRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        data-testid="crew-room-swipe-content"
        style={{
          transform: dragPx !== 0 ? `translateX(${dragPx}px)` : undefined,
          transition: dragPx === 0 ? "transform 160ms ease-out" : "none",
        }}
      >
        {children}
      </div>
    </div>
  );
}
