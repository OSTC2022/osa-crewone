import Link from "next/link";

export const BRAND_NAME = "크루원";
export const BRAND_EN = "CrewOne";
export const BRAND_TAGLINE = "전국 러닝 크루가 모이는 크루 러닝 플랫폼";

/** CrewOne 심볼 마크 — 투명 배경 정사각형 PNG(/crewone-symbol.png) */
export function CrewOneMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/crewone-symbol.png?v=9"
        alt=""
        data-testid="crewone-mark"
        className="h-full w-full object-contain"
      />
    </span>
  );
}

type LogoProps = {
  href?: string | null;
  /** 링크 aria-label (미지정 시 "크루원 홈으로") — 로케일별 문구 전달용 */
  ariaLabel?: string;
  /** 워드마크 alt (미지정 시 "크루원 (CrewOne)") */
  altText?: string;
  /** compact: 헤더용 조금 작은 로고 */
  compact?: boolean;
  /** symbolOnly: ∞ 심볼만 표시(로그인 후 상단 헤더) — CREW ONE 워드마크 숨김 */
  symbolOnly?: boolean;
  /** symbolOnly 심볼 크기 — sm 은 카드 안 작은 로고용(약 24px 높이) */
  symbolSize?: "md" | "sm";
  /** 로고 이미지 높이 클래스 — 기본은 compact ? "h-7 sm:h-8" : "h-8 sm:h-9" */
  sizeClassName?: string;
  className?: string;
};

/** CrewOne 가로 로크업 로고(심볼 + CREW ONE) — /crewone-logo.png
 * symbolOnly 면 크루원 워드마크 없이 ∞ 심볼(/crewone-symbol.png)만 표시한다. */
export function CrewOneLogo({
  href = "/",
  ariaLabel,
  altText,
  compact = false,
  symbolOnly = false,
  symbolSize = "md",
  sizeClassName,
  className = "",
}: LogoProps) {
  const sizeClass = sizeClassName ?? (compact ? "h-7 sm:h-8" : "h-8 sm:h-9");
  // crewone-symbol.png(512×512)는 위아래 투명 여백을 품고 있어(실제 심볼 475×248),
  // 가로 로크업의 심볼과 같은 시각 높이(h-7=28px / h-8=32px)가 되도록 키운 뒤 상자에서 잘라 낸다.
  const markBox = compact ? "h-7 w-14 sm:h-8 sm:w-16" : "h-8 w-16 sm:h-9 sm:w-[4.5rem]";
  const markImg = compact ? "h-[57px] w-[57px] sm:h-[65px] sm:w-[65px]" : "h-[65px] w-[65px] sm:h-[73px] sm:w-[73px]";
  // sm — 실제 심볼(475×248)이 약 44×23px 로 보이도록 잘라 낸다(카드 안 작은 로고) — 줄여도 작으므로 고정
  const symbolBox = symbolSize === "sm" ? "h-6 w-12" : markBox;
  const symbolImg = symbolSize === "sm" ? "h-[49px] w-[49px]" : markImg;
  const content = symbolOnly ? (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${symbolBox}`}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/crewone-symbol.png?v=9"
        alt=""
        data-testid="crewone-mark"
        className={`max-w-none shrink-0 object-contain ${symbolImg}`}
      />
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/crewone-logo.png?v=9"
      alt={altText ?? `${BRAND_NAME} (${BRAND_EN})`}
      data-testid="crewone-wordmark"
      className={`${sizeClass} w-auto shrink-0 object-contain`}
    />
  );

  if (href === null) {
    return <span className={`inline-flex items-center ${className}`}>{content}</span>;
  }

  return (
    <Link
      href={href}
      className={`inline-flex items-center ${className}`}
      aria-label={ariaLabel ?? `${BRAND_NAME} 홈으로`}
    >
      {content}
    </Link>
  );
}

/** 세로형 워드마크(심볼 + CREW ONE) — 로그인·비밀번호 찾기 화면용 */
export function CrewOneWordmark({ className = "h-16" }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/crewone-wordmark.png?v=9"
      alt={`${BRAND_NAME} (${BRAND_EN})`}
      data-testid="crewone-wordmark"
      className={`${className} w-auto object-contain`}
    />
  );
}
