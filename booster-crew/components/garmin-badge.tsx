import type { SVGProps } from "react";

/**
 * 가민(Garmin) 아이콘·배지 — 운영자 콘솔 「총회원」 목록·회원 상세·가입 대기 카드 공용.
 *  · 공식 상표 로고를 베끼지 않은 자체 디자인: 파란 원(시계 베젤) 안에 흰색 러닝 화살표(삼각형)
 *  · 색은 가민 브랜드 톤의 산뜻한 스카이 블루(#007CC3) — 기존 콘솔의 화이트/블루/앰버/그레이와 어울리는 연한 배경
 */

/** 가민 강조색 — 아이콘 원판·배지 글자 */
export const GARMIN_BLUE = "#007CC3";
/** 가민 배지 배경 — 아주 연한 스카이 블루 */
export const GARMIN_BLUE_SOFT = "#E6F4FB";

type GarminIconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  /** 아이콘 한 변 크기(px) — 배지 11 · 필터 칩 12 */
  size?: number;
  /** brand: 파란 원 + 흰 삼각형 / inverse: 흰 원 + 파란 삼각형(파란 배경 위) */
  tone?: "brand" | "inverse";
};

/** 가민 인라인 SVG 아이콘 (16×16 viewBox · 12~14px 표시용) */
export function GarminIcon({ size = 12, tone = "brand", className, ...rest }: GarminIconProps) {
  const disc = tone === "inverse" ? "#FFFFFF" : GARMIN_BLUE;
  const mark = tone === "inverse" ? GARMIN_BLUE : "#FFFFFF";
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {/* 시계 베젤 — 파란 원 */}
      <circle cx="8" cy="8" r="7.25" fill={disc} />
      {/* 러닝 화살표 — 둥근 모서리의 오른쪽 삼각형 */}
      <path
        d="M5.9 4.55 11.45 8 5.9 11.45V4.55Z"
        fill={mark}
        stroke={mark}
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type GarminBadgeProps = {
  /** 가민 연동 여부 — false·undefined 면 배지를 그리지 않는다 */
  connected?: boolean | null;
  /** data-testid — 목록 행·가입 대기 카드·상세 헤더마다 다른 값을 넘긴다 */
  testId?: string;
  /** 크기 — sm(목록·대기 카드 10px) · md(회원 상세 헤더 11px) */
  size?: "sm" | "md";
  className?: string;
};

/** 「가민」 연동 배지 — 가민 연동 회원인 경우에만 렌더한다 */
export function GarminBadge({ connected, testId, size = "sm", className = "" }: GarminBadgeProps) {
  if (!connected) return null;
  const dims =
    size === "md" ? "gap-1 px-2 py-0.5 text-[11px] leading-4" : "gap-1 px-1.5 py-0.5 text-[10px] leading-4";
  return (
    <span
      data-testid={testId}
      data-garmin="connected"
      title="가민 연동됨"
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-bold ${dims} ${className}`}
      style={{ background: GARMIN_BLUE_SOFT, color: GARMIN_BLUE }}
    >
      <GarminIcon size={size === "md" ? 12 : 11} />
      가민
    </span>
  );
}
