/**
 * 휴대폰 알림(웹 푸시) 권한 안내 — 접속 기종·브라우저(UA)에 맞는 설정 경로를 돌려주는 순수 로직
 *  · 일반 웹사이트는 보안상 OS 시스템 설정 앱을 직접 열 수 없다 → 깨진 intent:// · settings:// 링크를 쓰지 않고
 *    지금 보고 있는 브라우저에 딱 맞는 1~2줄 경로를 보여 준다.
 *  · 삼성 인터넷(SamsungBrowser) · 안드로이드 크롬 · iOS 사파리(미설치/홈 앱) · 인앱(카카오톡/인스타/네이버) · PC
 *  · 삼성 인터넷 31 / One UI 알려진 버그(SamsungInternet/support#123): Notification.requestPermission() Promise가
 *    영원히 resolve되지 않는다 → 삼성 인터넷에만 [크롬(Chrome)으로 바로 열기] intent 1탭 버튼을 함께 안내한다.
 */

export type PushGuideId =
  | "samsung"
  | "android_chrome"
  | "android_other"
  | "ios_safari"
  | "ios_homeapp"
  | "inapp_kakao"
  | "inapp_instagram"
  | "inapp_naver"
  | "inapp_other"
  | "desktop";

export type PushBrowserGuide = {
  id: PushGuideId;
  /** 화면에 보여 줄 브라우저·기종 이름 (예: "삼성 인터넷") */
  browser: string;
  /** 한 줄 요약 */
  summary: string;
  /** 따라 할 경로 (1~2줄) */
  steps: string[];
  /** 인앱 브라우저처럼 이 화면에서 알림을 켤 수 없는 경우 */
  inApp: boolean;
  /** 삼성 인터넷 전용 — 크롬 앱으로 바로 열어 알림을 1탭에 켜게 하는 안내 (다른 브라우저에는 없음) */
  chromeCta?: {
    /** 왜 크롬으로 옮겨야 하는지 한두 문장 */
    message: string;
    /** 1탭 버튼 문구 */
    actionLabel: string;
    /** 버튼 보조 1줄 (크롬이 없거나 계속 삼성 인터넷을 쓸 때 경로) */
    helper: string;
  };
};

/** 삼성 인터넷 → 크롬 앱으로 현재 페이지를 바로 여는 Android intent URL (삼성 인터넷 화면에서만 사용) */
export function buildChromeIntentUrl(loc: { host: string; pathname: string; search: string }): string {
  return `intent://${loc.host}${loc.pathname}${loc.search}#Intent;scheme=https;package=com.android.chrome;end`;
}

export function detectInAppBrowser(uaRaw?: string | null): "kakao" | "instagram" | "naver" | "other" | null {
  const ua = String(uaRaw ?? "");
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/Instagram/i.test(ua)) return "instagram";
  if (/NAVER\(inapp\)|NAVER\s*inapp|NAVER/i.test(ua) && /Mobile|Android|iPhone|iPad/i.test(ua)) return "naver";
  // 페이스북·밴드·라인·다음 등 기타 인앱
  if (/FBAN|FBAV|FB_IAB|Band\/|Line\/|DaumApps|EverytimeApp|nid\.naver/i.test(ua)) return "other";
  return null;
}

export function isIosUa(uaRaw?: string | null, platform?: string | null, maxTouchPoints = 0): boolean {
  const ua = String(uaRaw ?? "");
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return platform === "MacIntel" && maxTouchPoints > 1;
}

export function detectBrowserGuide(uaRaw?: string | null, opts?: { standalone?: boolean; platform?: string | null; maxTouchPoints?: number; locale?: string }): PushBrowserGuide {
  const ua = String(uaRaw ?? "");
  const ios = isIosUa(ua, opts?.platform, opts?.maxTouchPoints ?? 0);
  if (opts?.locale === "en") return detectBrowserGuideEn(ua, ios, Boolean(opts?.standalone));

  // 1) 인앱 브라우저 — 푸시 미지원, 다른 브라우저로 열기 안내
  const inApp = detectInAppBrowser(ua);
  if (inApp) {
    const browser =
      inApp === "kakao" ? "카카오톡 인앱 브라우저" : inApp === "instagram" ? "인스타그램 인앱 브라우저" : inApp === "naver" ? "네이버 인앱 브라우저" : "인앱 브라우저";
    return {
      id: inApp === "kakao" ? "inapp_kakao" : inApp === "instagram" ? "inapp_instagram" : inApp === "naver" ? "inapp_naver" : "inapp_other",
      browser,
      summary: "인앱 브라우저에서는 휴대폰 알림을 켤 수 없어요",
      steps: [
        "오른쪽 위 ⋮ (또는 아래 ⋯) → 다른 브라우저로 열기",
        "크롬 · 삼성 인터넷에서 crewone.co.kr을 열고 알림을 켜 주세요",
      ],
      inApp: true,
    };
  }

  // 2) 아이폰·아이패드
  if (ios) {
    if (opts?.standalone) {
      return {
        id: "ios_homeapp",
        browser: "아이폰 홈 앱",
        summary: "아이폰 설정 앱에서 알림을 허용해 주세요",
        steps: ["설정 앱 → 알림 → 크루원 → 알림 허용"],
        inApp: false,
      };
    }
    return {
      id: "ios_safari",
      browser: "아이폰 사파리",
      summary: "홈 화면에 추가한 뒤 홈 아이콘으로 열어야 알림을 켤 수 있어요",
      steps: ["하단 공유 버튼 → 홈 화면에 추가", "홈 화면의 크루원 아이콘으로 열기"],
      inApp: false,
    };
  }

  // 3) 삼성 인터넷 (갤럭시 기본 브라우저) — 권한 Promise 무한 대기 버그 → 크롬 1탭 이동 우선 안내
  if (/SamsungBrowser/i.test(ua)) {
    return {
      id: "samsung",
      browser: "삼성 인터넷",
      summary: "삼성 인터넷 사이트 설정에서 알림을 허용해 주세요",
      steps: [
        "하단 ⋮ → 설정 → 사이트 및 다운로드 → 알림 → 허용 또는 차단된 사이트",
        "웹사이트 알림 자동 차단 끄기 · 차단 목록에 crewone.co.kr 있으면 허용",
      ],
      inApp: false,
      chromeCta: {
        message:
          "삼성 인터넷 최신 버전 오류로 알림 창이 안 뜰 수 있어요. 아래 [크롬으로 열기]에서 한 번만 켜 두시면 바로 알림이 와요.",
        actionLabel: "크롬(Chrome)으로 바로 열기",
        helper: "이미 크롬이 없거나 계속 삼성 인터넷을 쓰신다면: ⋮ → 설정 → 사이트 및 다운로드 → 알림",
      },
    };
  }

  // 4) 안드로이드 크롬
  if (/Android/i.test(ua) && /Chrome\//i.test(ua) && !/EdgA|OPR|Firefox|FxiOS|Whale/i.test(ua)) {
    return {
      id: "android_chrome",
      browser: "안드로이드 크롬",
      summary: "크롬 사이트 권한에서 알림을 허용해 주세요",
      steps: ["주소창 왼쪽 설정 아이콘(🔒 · ⓘ) → 권한 → 알림 → 허용"],
      inApp: false,
    };
  }

  // 5) 기타 안드로이드 브라우저 (웨일·엣지·파이어폭스 등)
  if (/Android/i.test(ua)) {
    const name = /Whale/i.test(ua) ? "웨일" : /EdgA/i.test(ua) ? "엣지" : /Firefox/i.test(ua) ? "파이어폭스" : "안드로이드 브라우저";
    return {
      id: "android_other",
      browser: name,
      summary: `${name} 사이트 설정에서 알림을 허용해 주세요`,
      steps: ["주소창 옆 🔒 · 설정 → 사이트 설정 → 알림 → 허용"],
      inApp: false,
    };
  }

  // 6) PC·기타
  return {
    id: "desktop",
    browser: "PC 브라우저",
    summary: "브라우저 사이트 설정에서 알림을 허용해 주세요",
    steps: ["주소창 왼쪽 자물쇠 · 설정 아이콘 → 사이트 설정 → 알림 → 허용"],
    inApp: false,
  };
}

/** 영문(글로벌) 안내 — 같은 판별 결과를 English 문구로 돌려준다 (ko 기본 문구는 위 함수 그대로 유지) */
function detectBrowserGuideEn(ua: string, ios: boolean, standalone: boolean): PushBrowserGuide {
  const inApp = detectInAppBrowser(ua);
  if (inApp) {
    const browser =
      inApp === "kakao"
        ? "KakaoTalk in-app browser"
        : inApp === "instagram"
          ? "Instagram in-app browser"
          : inApp === "naver"
            ? "Naver in-app browser"
            : "In-app browser";
    return {
      id: inApp === "kakao" ? "inapp_kakao" : inApp === "instagram" ? "inapp_instagram" : inApp === "naver" ? "inapp_naver" : "inapp_other",
      browser,
      summary: "Phone notifications can't be turned on in an in-app browser",
      steps: [
        "Top right ⋮ (or bottom ⋯) → Open in external browser",
        "Open crewone.co.kr in Chrome or Samsung Internet and turn on notifications",
      ],
      inApp: true,
    };
  }

  if (ios) {
    if (standalone) {
      return {
        id: "ios_homeapp",
        browser: "iPhone home app",
        summary: "Please allow notifications in the iPhone Settings app",
        steps: ["Settings app → Notifications → CrewOne → Allow Notifications"],
        inApp: false,
      };
    }
    return {
      id: "ios_safari",
      browser: "iPhone Safari",
      summary: "Add CrewOne to your Home Screen and open it from the home icon to turn on notifications",
      steps: ["Share button at the bottom → Add to Home Screen", "Open the CrewOne icon on your Home Screen"],
      inApp: false,
    };
  }

  if (/SamsungBrowser/i.test(ua)) {
    return {
      id: "samsung",
      browser: "Samsung Internet",
      summary: "Please allow notifications in Samsung Internet site settings",
      steps: [
        "Bottom ⋮ → Settings → Sites and downloads → Notifications → Allowed or blocked sites",
        "Turn off auto-block for website notifications · if crewone.co.kr is blocked, allow it",
      ],
      inApp: false,
      chromeCta: {
        message:
          "A bug in the latest Samsung Internet may stop the permission prompt from appearing. Turn notifications on once in Chrome below and they will arrive right away.",
        actionLabel: "Open in Chrome",
        helper: "If you don't have Chrome or keep using Samsung Internet: ⋮ → Settings → Sites and downloads → Notifications",
      },
    };
  }

  if (/Android/i.test(ua) && /Chrome\//i.test(ua) && !/EdgA|OPR|Firefox|FxiOS|Whale/i.test(ua)) {
    return {
      id: "android_chrome",
      browser: "Android Chrome",
      summary: "Please allow notifications in Chrome site permissions",
      steps: ["Site settings icon left of the address bar (🔒 · ⓘ) → Permissions → Notifications → Allow"],
      inApp: false,
    };
  }

  if (/Android/i.test(ua)) {
    const name = /Whale/i.test(ua) ? "Whale" : /EdgA/i.test(ua) ? "Edge" : /Firefox/i.test(ua) ? "Firefox" : "Android browser";
    return {
      id: "android_other",
      browser: name,
      summary: `Please allow notifications in ${name} site settings`,
      steps: ["🔒 next to the address bar · Settings → Site settings → Notifications → Allow"],
      inApp: false,
    };
  }

  return {
    id: "desktop",
    browser: "Desktop browser",
    summary: "Please allow notifications in your browser's site settings",
    steps: ["Lock · settings icon left of the address bar → Site settings → Notifications → Allow"],
    inApp: false,
  };
}
