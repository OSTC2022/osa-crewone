import { CREWONE_DOMAIN, CREWONE_PRIMARY_SITE_URL, resolveSiteUrl } from "@/lib/site-url";

/**
 * 크루원(CrewOne) 브랜드 상수 — 한곳에서 관리한다.
 *  · 브랜드명·도메인·SEO 메타·robots/sitemap·JSON-LD·공유 카드가 모두 이 파일을 참조한다.
 *  · 향후 리브랜딩이나 도메인 전환이 있을 때 이 파일의 값만 바꾸면 된다.
 */
export const SITE_NAME = "크루원";
export const SITE_NAME_EN = "CrewOne";
/** 대문자 로고·워터마크 표기 (확정 워드마크 그대로) */
export const SITE_NAME_EN_UPPER = "CREW ONE";
export const SITE_DOMAIN = CREWONE_DOMAIN; // "crewone.co.kr"

/**
 * 공식 사이트 주소 — NEXT_PUBLIC_SITE_URL 이 있으면 그 값을 쓰되(로컬·스테이징),
 * 비어 있거나 예전 도메인(crewhub.co.kr · vercel 기본 주소)이 남아 있으면 crewone.co.kr 로 교정한다.
 */
export const SITE_URL = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL) || CREWONE_PRIMARY_SITE_URL;

export const SITE_TITLE = `전국 러닝 크루가 모이는 ${SITE_NAME}`;
export const SITE_DESCRIPTION = `전국 러닝 크루가 모이는 ${SITE_NAME} — 가민 자동 연동, 크루방, 전체 광장, 주간 훈련표, 대회 일정까지 한 곳에서 크루를 운영하고 함께 달려요.`;
export const SITE_KEYWORDS = [
  "크루원",
  "CrewOne",
  "러닝 크루",
  "달리기 모임",
  "마라톤",
  "러닝 커뮤니티",
  "가민 연동",
  "크루 대항전",
  "러닝 기록",
  "전국 러닝 크루",
];
export const SITE_OG_IMAGE = "/brand/crewone-og.png";
export const SITE_OG_IMAGE_WIDTH = 1200;
export const SITE_OG_IMAGE_HEIGHT = 630;
export const SITE_OG_IMAGE_ALT = `${SITE_NAME_EN} — 전국 러닝 크루가 모이는 ${SITE_NAME}`;
export const SITE_LOCALE = "ko_KR";
export const SITE_LANG = "ko";

/** 🌏 English (SG · MY · PH) — /en 랜딩·글로벌 로케일 메타·OG (한국어 기본값은 위 상수 그대로 유지) */
export const SITE_TITLE_EN = "CrewOne — Run together, anywhere";
export const SITE_DESCRIPTION_EN =
  "CrewOne is a free platform for running crews — crew boards, shared calendars, weekly runs and RSVPs, races and rankings in one place. Pick your country and sign up in under a minute.";
export const SITE_KEYWORDS_EN = [
  "CrewOne",
  "running crew",
  "run club",
  "running community",
  "marathon",
  "running calendar",
  "weekly run",
  "running crew Singapore",
  "running crew Malaysia",
  "running crew Philippines",
];
export const SITE_OG_IMAGE_EN = "/brand/crewone-og-en.png";
export const SITE_OG_IMAGE_ALT_EN = `${SITE_NAME_EN} — Run together, anywhere`;
export const SITE_LOCALE_EN = "en_US";
export const SITE_LANG_EN = "en";

/** Organization JSON-LD 로고 (정사각 아이콘) */
export const SITE_LOGO_PATH = "/icon-512.png?v=9";
