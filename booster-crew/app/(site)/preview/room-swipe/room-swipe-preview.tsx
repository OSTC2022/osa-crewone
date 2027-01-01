"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { CrewRoomSwipeArea } from "@/components/crew-room-swipe-area";
import { H_CHIP_ACTIVE, H_CHIP_CLASS_COMPACT, H_CHIP_IDLE } from "@/components/h-scroll-chips";
import type { RoomTabKey } from "@/lib/room-tabs";

/**
 * /preview/room-swipe — QA 전용 결정론 미리보기의 클라이언트 껍데기 (프로덕션 404)
 *  · 실제 크루방 레이아웃과 같은 구조: 상단 메뉴 칩(주소 ?tab= 동기화) + CrewRoomSwipeArea(본문 좌우 스와이프)
 *  · 실제 레이아웃은 roomTabHref 로 /crews/[id]/... 로 이동하지만, 미리보기에는 그 크루가 없으므로
 *    같은 ?tab= 규칙으로 /preview/room-swipe?tab=<메뉴> 로만 이동한다(스와이프 판정·순환·가드 로직은 실제 컴포넌트 그대로).
 */
export function RoomSwipePreview({
  order,
  activeKey,
  labels,
  querySuffix,
  children,
}: {
  order: RoomTabKey[];
  activeKey: RoomTabKey;
  labels: Record<string, string>;
  /** ?order=alt&empty=1 같은 추가 쿼리(앞 & 없이) — 메뉴 이동에도 유지 */
  querySuffix?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  function go(key: RoomTabKey) {
    const suffix = querySuffix ? `&${querySuffix}` : "";
    router.push(`/preview/room-swipe?tab=${key}${suffix}`);
  }
  return (
    <div data-testid="room-swipe-preview" data-active-tab={activeKey}>
      {/* 상단 메뉴 칩 — 실제 CrewRoomTabs 와 같은 칩 규격, 같은 순서, 활성 표시는 주소에서 파생 */}
      <div
        role="tablist"
        aria-label="크루방 메뉴 미리보기"
        data-testid="preview-room-tabs"
        data-tab-order={order.join(",")}
        className="mb-3 flex flex-wrap items-center gap-1.5"
      >
        {order.map((key) => {
          const on = key === activeKey;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              data-testid={`crew-tab-${key}`}
              data-active={on ? "1" : undefined}
              onClick={() => go(key)}
              className={`${H_CHIP_CLASS_COMPACT} ${on ? H_CHIP_ACTIVE : H_CHIP_IDLE}`}
            >
              {labels[key] ?? key}
            </button>
          );
        })}
      </div>

      <CrewRoomSwipeArea
        crewId="preview-crew"
        tabOrder={order}
        active={activeKey}
        onNavigate={(_href, key) => go(key)}
      >
        <div key={activeKey} className="room-tab-content">
          {children}
        </div>
      </CrewRoomSwipeArea>
    </div>
  );
}
