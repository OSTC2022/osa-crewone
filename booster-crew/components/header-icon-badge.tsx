/**
 * 상단 헤더 아이콘(맞춤 훈련 📋 · 알림 🔔) 공용 강조 규칙.
 *
 *  · 강조(FILLED): 크루원 블루 #0057FF 로 꽉 채운 완전 컬러 + 흰 아이콘 + 우상단 알림 불(dot, 앰버 펄스)
 *  · 기본(IDLE): 차분한 회색 아웃라인
 *  두 아이콘의 색·크기·점 위치·테두리 톤을 이 파일 하나로 통일한다.
 */

/** 강조 상태 — 꽉 채운 크루원 블루(#0057FF) 완전 컬러 */
export const HEADER_ICON_FILLED_CLASS =
  "border-[#0057FF] bg-[#0057FF] text-white shadow-[0_0_0_3px_rgba(0,87,255,0.18),0_8px_16px_-6px_rgba(0,87,255,0.7)] hover:border-[#0047d6] hover:bg-[#0047d6] hover:text-white";

/** 기본 상태 — 차분한 회색 아웃라인 아이콘 */
export const HEADER_ICON_IDLE_CLASS =
  "border-sky-100 bg-white text-slate-500 hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700";

/** 두 아이콘 공통 크기·모양 (36×36 · rounded-lg · border) */
export const HEADER_ICON_BASE_CLASS =
  "relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors";

/** 우상단 작은 알림 불(dot) — 두 아이콘에서 같은 위치·크기·색·펄스 */
export function HeaderIconDot({ testId }: { testId: string }) {
  return (
    <span
      data-testid={testId}
      aria-hidden="true"
      className="pointer-events-none absolute -top-1 -right-1 inline-flex h-3 w-3"
    >
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60 motion-reduce:hidden" />
      <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-400 shadow-[0_0_8px_1px_rgba(245,158,11,0.65)] ring-2 ring-white" />
    </span>
  );
}
