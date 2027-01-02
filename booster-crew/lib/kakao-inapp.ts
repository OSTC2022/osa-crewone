/**
 * 크루원(CrewOne) — 카카오톡 인앱 브라우저 감지 · 외부 브라우저(크롬/사파리) 탈출 helper
 *  · 카톡방 링크로 들어오면 카톡 인앱 웹뷰에서 열려, 폰 브라우저·앱에 이미 로그인된 세션 쿠키를 쓸 수 없다
 *    → [외부 브라우저로 열기] 한 탭으로 기본 브라우저에서 이어 열면 다시 로그인할 필요가 없다
 *  · 순수 함수만 둔다 (DOM·React 없음) — 클라이언트 컴포넌트와 단위 테스트가 함께 쓴다
 *
 *  · Android · iOS 공통: kakaotalk://web/openExternal?url=<encoded>  (카톡 공식 외부 브라우저 열기 scheme)
 *  · Android 폴백     : intent://<host><path>#Intent;scheme=https;package=com.android.chrome;end
 *      — openExternal 이 먹지 않아 이 화면이 그대로 보일 때만 한 번 더 시도한다
 *  · 강제 자동 리다이렉트는 하지 않는다(무한 루프·차단 위험) — 사용자가 누른 탭에서만 이동
 */

export type KakaoInAppPlatform = "android" | "ios" | "other";

/** 카톡 인앱 브라우저 User-Agent 에는 항상 KAKAOTALK 이 들어간다 (예: ... KAKAOTALK 10.5.5 ...) */
const KAKAO_TALK_UA_RE = /KAKAOTALK/i;

export function isKakaoTalkUserAgent(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && KAKAO_TALK_UA_RE.test(userAgent);
}

/** 카톡 인앱 브라우저 플랫폼 — 카톡 UA 가 아니면 "other" */
export function kakaoInAppPlatform(userAgent: string | null | undefined): KakaoInAppPlatform {
  if (!isKakaoTalkUserAgent(userAgent)) return "other";
  const ua = userAgent as string;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  return "other";
}

/** http(s) 절대 URL 만 허용 — javascript: · data: · 상대 경로는 null */
function parseWebUrl(absoluteUrl: string): URL | null {
  if (typeof absoluteUrl !== "string" || !absoluteUrl.trim()) return null;
  try {
    const parsed = new URL(absoluteUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed;
  } catch {
    return null;
  }
}

export const KAKAO_OPEN_EXTERNAL_PREFIX = "kakaotalk://web/openExternal?url=";

/** 카톡 인앱 브라우저 → 기본(외부) 브라우저로 여는 scheme. http(s) 가 아니면 null */
export function buildKakaoOpenExternalUrl(absoluteUrl: string): string | null {
  const parsed = parseWebUrl(absoluteUrl);
  if (!parsed) return null;
  return `${KAKAO_OPEN_EXTERNAL_PREFIX}${encodeURIComponent(parsed.toString())}`;
}

/** Android Chrome 인텐트 폴백 — kakaotalk scheme 이 먹지 않을 때 Chrome 으로 한 번 더 */
export function buildAndroidChromeIntentUrl(absoluteUrl: string): string | null {
  const parsed = parseWebUrl(absoluteUrl);
  if (!parsed) return null;
  const scheme = parsed.protocol.replace(/:$/, "");
  // fragment(#...) 는 #Intent; 구분자와 겹치므로 버린다 — 공개 캘린더 주소에는 쓰지 않는다
  const rest = `${parsed.host}${parsed.pathname}${parsed.search}`;
  return `intent://${rest}#Intent;scheme=${scheme};package=com.android.chrome;end`;
}

export type KakaoEscapeTargets = {
  /** 1순위: 카톡 공식 외부 브라우저 열기 scheme */
  primary: string;
  /** Android 전용 2순위: Chrome 인텐트 (iOS 는 null → 주소 복사 폴백 안내) */
  fallback: string | null;
};

/** [외부 브라우저로 열기] 탭이 쓸 이동 대상 — 지금 보고 있는 주소를 그대로 넘긴다 */
export function buildKakaoEscapeTargets(
  absoluteUrl: string,
  platform: KakaoInAppPlatform,
): KakaoEscapeTargets | null {
  const primary = buildKakaoOpenExternalUrl(absoluteUrl);
  if (!primary) return null;
  return {
    primary,
    fallback: platform === "android" ? buildAndroidChromeIntentUrl(absoluteUrl) : null,
  };
}
