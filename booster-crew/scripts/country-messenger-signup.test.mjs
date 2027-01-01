/**
 * 국가별 1:1 메신저 공유 · 간편 가입 단위 테스트 (외부 의존성 0 — Node 내장 test runner)
 *   실행: npm run test:unit
 *
 *  · SG/MY(WhatsApp) · PH(Messenger) 영문 공유 문구에 KakaoTalk 언급이 없다
 *  · 메신저 공유 UI 문구(와츠앱·메신저)가 KO/EN 사전에 짝으로 있다
 *  · /login 은 KR 에서만 카카오 버튼을 보여 주고, SG/MY/PH 는 구글 1순위 + 국가 메신저 뱃지로 바뀐다
 *  · 공유 버튼은 현재 국가의 주 메신저(countries.ts messenger.primary)로 자동 전환된다
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { buildKakaoEntryMessage } = await import("../lib/kakao-entry.ts");
const { COUNTRIES, getPrimaryMessenger, buildMessengerShareUrl } = await import("../lib/i18n/countries.ts");
const { KO, EN } = await import("../lib/i18n/messages.ts");

const EN_RUN = {
  crewName: "East Coast Runners",
  title: "10km LSD",
  dateKey: "2027-01-02",
  startTime: "07:00",
  location: "East Coast Park",
  distance: "10km",
  pace: "5'30\"/km",
  attendeeCount: 12,
  url: "https://crewone.co.kr/cal/abc123",
  locale: "en",
};

test("SG·MY·PH 영문 공유 문구에는 KakaoTalk·카톡 언급이 없고 링크가 그대로 들어간다", () => {
  for (const code of ["SG", "MY", "PH"]) {
    const country = COUNTRIES[code];
    assert.equal(country.locale, "en");
    const message = buildKakaoEntryMessage({ ...EN_RUN, crewName: `${country.name} Runners` });
    assert.match(message, /East Coast Park/);
    assert.match(message, /12 going now/);
    assert.ok(message.includes(EN_RUN.url));
    assert.equal(/kakao|카카오|카톡/i.test(message), false, `${code} 문구에 카카오 언급`);
    assert.equal(/[\uAC00-\uD7A3]/.test(message), false, `${code} 문구에 한글 잔존`);
    // 주 메신저 공유 URL 에 문구가 그대로 인코딩된다
    const shareUrl = buildMessengerShareUrl(getPrimaryMessenger(code), { url: EN_RUN.url, text: message });
    assert.ok(shareUrl);
    if (code === "PH") {
      assert.ok(shareUrl.startsWith("https://www.facebook.com/sharer/sharer.php?u="));
    } else {
      assert.equal(shareUrl, `https://wa.me/?text=${encodeURIComponent(message)}`);
    }
  }
});

test("메신저 공유 UI 문구 — KO/EN 키가 짝을 이루고 국가별 버튼 라벨이 1:1 이다", () => {
  for (const key of ["shareOnWhatsapp", "shareOnMessenger", "whatsappShareTitle", "whatsappShareCopied", "whatsappShareCopiedPopup", "messengerShareTitle", "messengerShareCopied", "messengerShareShared"]) {
    assert.ok(KO.kakaoEntry[key] && EN.kakaoEntry[key], `kakaoEntry.${key}`);
  }
  assert.equal(EN.kakaoEntry.shareOnWhatsapp, "💬 Share on WhatsApp");
  assert.equal(EN.kakaoEntry.shareOnMessenger, "💬 Share on Messenger");
  assert.equal(KO.kakaoEntry.kakaoShareLabel, "💬 카톡 공유");
  assert.equal(KO.kakaoEntry.kakaoShareCopied, "카톡 공유 문구를 복사했어요! 카톡방에 그대로 붙여 넣으세요");
});

test("/login — KR 은 카카오·구글 원형 버튼 그대로, SG/MY/PH 는 카카오 숨김 + 구글 1순위 + 메신저 뱃지", () => {
  const src = read("components/login-view.tsx");
  const krRow = src.indexOf('data-testid="oauth-circle-row"');
  const globalBlockStart = src.indexOf('data-testid="oauth-global-primary"');
  const badge = src.indexOf('data-testid="login-messenger-badge"');
  assert.ok(krRow > 0 && globalBlockStart > krRow && badge > globalBlockStart, "KR/글로벌 분기 순서");

  const krBlock = src.slice(krRow, globalBlockStart);
  assert.ok(krBlock.includes('data-testid="oauth-kakao"'), "KR 카카오 버튼 유지");
  assert.ok(krBlock.includes('data-testid="oauth-google"'), "KR 구글 버튼 유지");

  const globalBlock = src.slice(globalBlockStart, badge);
  assert.equal(globalBlock.includes("oauth-kakao"), false, "글로벌에서 카카오 버튼 숨김");
  assert.ok(globalBlock.includes('data-testid="oauth-primary-google"'), "글로벌 구글 1순위 버튼");
  assert.ok(src.slice(badge, src.indexOf("{oauthNotice ?")).includes("cfg.messenger.badge"), "국가별 메신저 뱃지");
  assert.ok(src.includes("{isKr ? ("), "국가 분기 렌더");
});

test("공유 버튼 — 현재 국가의 주 메신저로 자동 전환(KR 카카오 · SG/MY WhatsApp · PH Messenger)", () => {
  const src = read("components/kakao-share-copy-button.tsx");
  assert.ok(src.includes("getPrimaryMessenger(country ?? contextCountry)"), "국가별 주 메신저 조회");
  assert.ok(src.includes('activeMessenger === "kakao"'), "KR 기존 카톡 경로");
  assert.ok(src.includes('activeMessenger === "messenger"'), "PH Messenger 경로");
  assert.ok(src.includes("buildMessengerShareUrl(activeMessenger"), "WhatsApp wa.me 새 탭");
  assert.ok(src.includes("window.open(shareUrl"), "새 탭 열기");
  assert.ok(src.includes("navigator.share"), "Web Share API 폴백");
  assert.ok(src.includes("whatsappShareCopiedPopup"), "팝업 차단 시 복사 완료 토스트");
  assert.ok(src.includes("messengerShareCopied"), "Messenger 복사+붙여넣기 안내 토스트");
});

test("소셜 가입 완료 온보딩 — SG/MY/PH(영문 로케일)는 English 문구, KR 은 기존 한국어 그대로", () => {
  const src = read("components/oauth-complete-view.tsx");
  assert.ok(src.includes("useI18n()"), "로케일 컨텍스트 사용");
  assert.ok(src.includes('TEXT[en ? "en" : "ko"]'), "영문/한국어 분기");
  assert.ok(src.includes("Almost there!"), "EN 온보딩 제목");
  assert.ok(src.includes("거의 다 왔어요!"), "KR 기존 문구 유지");
  assert.ok(src.includes("Finish sign-up & get started"), "EN 버튼 문구");
});
