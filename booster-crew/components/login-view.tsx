"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { CountryGlobeSwitcher, useCountryPreference } from "@/components/global/country-globe-switcher";
import { PhoneInput } from "@/components/phone-input";
import { CrewOneWordmark } from "@/components/crewone-logo";
import { CREW_DESCRIPTION_MAX, PASSWORD_MIN } from "@/lib/account";
import { normalizeCrewCodeInput } from "@/lib/crew-code";
import {
  formatBirthDateInput,
  formatLocalPhoneInput,
  genderOptionsForCountry,
  getCountry,
  getCountryLabels,
  toLegacyBirthDate6,
  type CountryCode,
  type IntlGender,
} from "@/lib/i18n/countries";
import { PROVINCES, citiesOfProvince } from "@/lib/regions";
import {
  validateSignupForm,
  type SignupFieldIssue,
  type SignupFieldKey,
} from "@/lib/signup-validation";

const COLOR_OPTIONS = ["#2563eb", "#0ea5e9", "#22c55e", "#a855f7", "#ec4899", "#f59e0b"];


type LookupCrew = {
  crew: { id: string; name: string; tagline: string | null; color: string; acceptingMembers?: boolean };
  teams: { id: string; name: string; color: string }[];
};

function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

function digitsOnly(value: string, maxLength: number): string {
  return value.replace(/[^0-9]/g, "").slice(0, maxLength);
}

export function LoginView({
  initialCode,
  nextPath,
  initialTab = "login",
  initialMode = "solo",
  notice = "",
  kakaoHint = false,
  oauthProviders = { kakao: false, google: false },
  oauthError = "",
  oauthErrorProvider = null,
  initialCountry = "KR",
}: {
  initialCode: string;
  nextPath: string;
  initialTab?: "login" | "signup";
  initialMode?: "solo" | "join" | "create";
  notice?: string;
  /** 카카오톡 인앱 브라우저로 /login?next=/pace 를 열었을 때 보여 주는 보조 안내 1줄 */
  kakaoHint?: boolean;
  /** 소셜 로그인 키 등록 여부(서버에서 전달) — false 면 버튼 클릭 시 "키 연결 준비 중" 안내만 띄운다 */
  oauthProviders?: { kakao: boolean; google: boolean };
  /** /login?oauth_error=… 콜백 오류를 서버에서 문구로 바꿔 전달 */
  oauthError?: string;
  oauthErrorProvider?: "kakao" | "google" | null;
  /** 지구본 국가 스위처 초기값 — 서버가 crewone_country 쿠키(또는 ?country=)로 넘긴다 */
  initialCountry?: CountryCode;
}) {
  const router = useRouter();
  const { country, setCountry } = useCountryPreference(initialCountry);
  const cfg = getCountry(country);
  const isKr = country === "KR";
  const L = getCountryLabels(country);
  const genderOptions = genderOptionsForCountry(country, L);
  const [tab, setTab] = useState<"login" | "signup">(initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 소셜 로그인 안내(키 미등록 등) — 배너로 표시
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [oauthErr, setOauthErr] = useState<string>(oauthError);

  const providerLabel = (provider: "kakao" | "google") =>
    provider === "kakao" ? L.providerKakao : L.providerGoogle;
  function startOAuth(provider: "kakao" | "google") {
    setError(null);
    setOauthErr("");
    if (!oauthProviders[provider]) {
      setOauthNotice(L.oauthPreparing(providerLabel(provider)));
      return;
    }
    setOauthNotice(null);
    const params = new URLSearchParams({ mode: "login" });
    if (nextPath) params.set("next", nextPath);
    window.location.assign(`/api/auth/oauth/${provider}/start?${params.toString()}`);
  }

  // ── 로그인 탭 ──────────────────────────────────────────────
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [remember, setRemember] = useState(true);

  // ── 회원가입 탭 ────────────────────────────────────────────
  const [mode, setMode] = useState<"solo" | "join" | "create">(initialMode);
  const [signupUsername, setSignupUsername] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupPassword2, setSignupPassword2] = useState("");
  const [name, setName] = useState("");
  const [birth6, setBirth6] = useState("");
  const [genderDigit, setGenderDigit] = useState("");
  // 해외(SG·MY·PH) 가입 — YYYY-MM-DD 생년월일 · 선택적 성별 버튼 · 지역 선택
  const [intlBirthDate, setIntlBirthDate] = useState("");
  const [intlGender, setIntlGender] = useState<IntlGender>("unspecified");
  const [intlRegion, setIntlRegion] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [sentEmail, setSentEmail] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState<"send" | "verify" | null>(null);
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [emailDevCode, setEmailDevCode] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [pb5k, setPb5k] = useState("");
  const [pb10k, setPb10k] = useState("");
  const [pbHalf, setPbHalf] = useState("");
  const [pbFull, setPbFull] = useState("");
  const genderRef = useRef<HTMLInputElement>(null);
  const [rememberSignup] = useState(true);
  const [agreeTerms, setAgreeTerms] = useState(false);
  // 회원가입 폼 항목별 누락·오류 안내 — 제출 시 위에서부터 첫 번째 항목으로 스크롤·포커스·강조
  const [fieldIssues, setFieldIssues] = useState<Partial<Record<SignupFieldKey, SignupFieldIssue>>>({});
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const issueCount = Object.keys(fieldIssues).length;
  const fieldClass = (key: SignupFieldKey, base = "field") => `${base}${fieldIssues[key] ? " field-error" : ""}`;
  const clearIssue = (...keys: SignupFieldKey[]) => {
    setFieldIssues((prev) => {
      if (!keys.some((k) => k in prev)) return prev;
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
  };
  const clearAllIssues = () => setFieldIssues((prev) => (Object.keys(prev).length ? {} : prev));

  const [inviteCode, setInviteCode] = useState(initialCode);
  const [lookup, setLookup] = useState<LookupCrew | null>(null);

  /** 지구본에서 국가를 바꾸면 — 국가별 입력칸(전화·생년월일·성별·지역)만 비우고 즉시 폼을 전환한다 */
  function changeCountry(next: CountryCode) {
    if (next === country) return;
    setCountry(next);
    setError(null);
    setOauthNotice(null);
    setOauthErr("");
    setPhone("");
    setBirth6("");
    setGenderDigit("");
    setIntlBirthDate("");
    setIntlGender("unspecified");
    setIntlRegion("");
    setRegionCity("");
    clearAllIssues();
  }
  const [lookupBusy, setLookupBusy] = useState(false);
  const [teamId, setTeamId] = useState("");

  const [crewName, setCrewName] = useState("");
  const [crewCode, setCrewCode] = useState("");
  const [region, setRegion] = useState("경기도");
  const [regionCity, setRegionCity] = useState("");
  const [mainSpot, setMainSpot] = useState("");
  const [crewDescription, setCrewDescription] = useState("");
  const [color, setColor] = useState(COLOR_OPTIONS[0]);

  const cityOptions = citiesOfProvince(region);

  async function postJson(url: string, body: Record<string, unknown>) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.ok !== true) {
      throw new Error(typeof data.error === "string" ? data.error : "요청을 처리하지 못했습니다.");
    }
    return data;
  }

  async function lookupCode(raw: string) {
    const code = normalizeCode(raw);
    if (!code) {
      setError("크루 코드를 입력해 주세요.");
      return null;
    }
    setError(null);
    setLookup(null);
    setLookupBusy(true);
    try {
      const res = await fetch(`/api/crews/lookup?code=${encodeURIComponent(code)}`);
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "크루 코드를 확인해 주세요.");
      }
      const result = {
        crew: data.crew as LookupCrew["crew"],
        teams: data.teams as LookupCrew["teams"],
      };
      setLookup(result);
      setInviteCode(code);
      return result;
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다.");
      return null;
    } finally {
      setLookupBusy(false);
    }
  }

  // 크루 코드 링크(/login?code=XXXX)로 들어오면 크루 정보를 미리 확인해 둔다
  useEffect(() => {
    if (!initialCode) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/crews/lookup?code=${encodeURIComponent(initialCode)}`);
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (cancelled || !res.ok || data.ok !== true) return;
        setLookup({
          crew: data.crew as LookupCrew["crew"],
          teams: data.teams as LookupCrew["teams"],
        });
        setInviteCode(initialCode);
      } catch {
        // 코드 확인 실패는 가입 자체를 막지 않는다
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialCode]);

  // 다른 스위처(헤더 지구본 등)로 국가가 바뀌었을 때도 국가별 입력칸을 비워 새 국가 폼으로 맞춘다
  const prevCountryRef = useRef<CountryCode>(initialCountry);
  useEffect(() => {
    if (prevCountryRef.current === country) return;
    prevCountryRef.current = country;
    setPhone("");
    setBirth6("");
    setGenderDigit("");
    setIntlBirthDate("");
    setIntlGender("unspecified");
    setIntlRegion("");
    setRegionCity("");
  }, [country]);

  function goAfterAuth(data: Record<string, unknown>) {
    const fallback = typeof data.redirect === "string" ? data.redirect : "/home";
    const target = nextPath && nextPath.startsWith("/") ? nextPath : fallback;
    router.push(target);
    router.refresh();
  }

  async function onLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!loginUsername.trim() || !loginPassword) {
      setError(L.loginEmptyError);
      return;
    }
    setBusy(true);
    try {
      const data = await postJson("/api/auth/login", {
        username: loginUsername,
        password: loginPassword,
        remember,
      });
      goAfterAuth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "로그인하지 못했습니다.");
      setBusy(false);
    }
  }

  useEffect(() => {
    if (emailCooldown <= 0) return;
    const timer = window.setTimeout(() => setEmailCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [emailCooldown]);

  async function sendEmailCode() {
    const target = email.trim().toLowerCase();
    if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setEmailError(L.emailErrorInvalid);
      return;
    }
    setEmailBusy("send");
    setEmailError(null);
    setEmailNotice(null);
    setEmailDevCode(null);
    try {
      const res = await fetch("/api/auth/send-email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: target }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "인증번호를 발송하지 못했습니다.");
      }
      setEmailSent(true);
      setSentEmail(target);
      setEmailCode("");
      setEmailVerified(false);
      setVerifiedEmail("");
      setEmailCooldown(Number(data.cooldownSeconds ?? 60) || 60);
      setEmailNotice(typeof data.message === "string" && isKr ? data.message : L.emailNoticeSent);
      setEmailDevCode(typeof data.devCode === "string" ? data.devCode : null);
      clearIssue("email", "emailVerify");
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : "인증번호를 발송하지 못했습니다.");
    } finally {
      setEmailBusy(null);
    }
  }

  async function verifyEmailCode() {
    const target = email.trim().toLowerCase();
    const code = digitsOnly(emailCode, 6);
    if (!target) {
      setEmailError(L.emailErrorNoEmail);
      return;
    }
    if (code.length !== 6) {
      setEmailError(L.emailErrorCodeLen);
      return;
    }
    setEmailBusy("verify");
    setEmailError(null);
    try {
      const res = await fetch("/api/auth/verify-email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: target, code }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "인증번호를 확인하지 못했습니다.");
      }
      setEmailVerified(true);
      setVerifiedEmail(target);
      setEmailDevCode(null);
      setEmailNotice(L.emailNoticeVerified);
      clearIssue("email", "emailVerify");
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : "인증번호를 확인하지 못했습니다.");
    } finally {
      setEmailBusy(null);
    }
  }

  async function onSignup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const check = validateSignupForm({
      mode,
      country,
      username: signupUsername,
      password: signupPassword,
      password2: signupPassword2,
      name,
      birth6,
      birthDate: intlBirthDate,
      genderDigit,
      gender: intlGender,
      phone,
      email,
      emailSent,
      sentEmail,
      emailCode,
      emailVerified,
      verifiedEmail,
      agreeTerms,
      inviteCode,
      lookupClosed: lookup?.crew.acceptingMembers === false,
      crewName,
      region: isKr ? region : intlRegion,
      regionCity: isKr ? regionCity : intlRegion,
      crewDescription,
      crewCode,
    });
    if (!check.ok) {
      // 절대 무반응이 되지 않게 — 누락·미완료 항목을 모두 인라인 표시 + 버튼 위 요약 + 첫 항목으로 스크롤·포커스
      const map: Partial<Record<SignupFieldKey, SignupFieldIssue>> = {};
      for (const issue of check.issues) map[issue.key] = issue;
      setFieldIssues(map);
      const firstTargetId = check.first.targetId;
      window.requestAnimationFrame(() => {
        const el = document.getElementById(firstTargetId);
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        if (el instanceof HTMLElement) {
          try {
            el.focus({ preventScroll: true });
          } catch {
            el.focus();
          }
        }
      });
      return;
    }
    setFieldIssues({});
    const uname = signupUsername.trim().toLowerCase();
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        username: uname,
        password: signupPassword,
        name,
        phone,
        email,
        birthDate6: isKr ? birth6 : toLegacyBirthDate6(country, intlBirthDate),
        genderDigit,
        address,
        pb5k,
        pb10k,
        pbHalf,
        pbFull,
        remember: rememberSignup,
        mode,
        // 선택된 국가·시간대를 가입 payload 에 함께 전달 (KR 은 기존 payload 그대로 + country/timeZone)
        country,
        timeZone: cfg.timeZone,
      };
      if (!isKr) {
        payload.birthDate = intlBirthDate;
        payload.gender = intlGender;
      }
      if (mode === "join") {
        payload.inviteCode = normalizeCode(inviteCode);
        payload.teamId = teamId || null;
      } else if (mode === "create") {
        payload.crewName = crewName;
        payload.crewCode = normalizeCrewCodeInput(crewCode);
        payload.region = isKr ? region : intlRegion;
        payload.regionCity = isKr ? regionCity : "";
        payload.mainSpot = mainSpot;
        payload.description = crewDescription;
        payload.color = color;
      }
      const data = await postJson("/api/auth/signup", payload);
      goAfterAuth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : isKr ? "회원가입하지 못했습니다." : "Could not sign up.");
      setBusy(false);
      // 서버 오류(중복 아이디·이메일 등)도 화면 맨 위 배너로 스크롤해 반드시 보이게 한다
      window.requestAnimationFrame(() => {
        const banner = errorBannerRef.current;
        if (!banner) return;
        banner.scrollIntoView({ behavior: "smooth", block: "center" });
        banner.focus({ preventScroll: true });
      });
    }
  }

  const tabClass = (active: boolean) =>
    `flex-1 rounded-lg py-2.5 text-[13.5px] font-extrabold transition-colors ${
      active ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-sky-50"
    }`;

  return (
    <>
      {/* 🌐 지구본 국가/언어 스위처 — 한국(KR) · 싱가포르(SG) · 말레이시아(MY) · 필리핀(PH) */}
      <div className="mb-3 flex items-center justify-between gap-2" data-testid="login-country-row">
        <span className="min-w-0 truncate pl-1 text-[11.5px] font-semibold text-slate-500">
          {isKr ? "🌏 Running together, anywhere — country & language" : "🌏 Choose your country for a faster sign-up"}
        </span>
        <CountryGlobeSwitcher country={country} onChange={changeCountry} className="shrink-0" />
      </div>
      <div className="panel relative overflow-hidden p-5 sm:p-7">
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-sky-100 blur-3xl" />
      <div className="relative flex flex-col items-center text-center">
        <CrewOneWordmark className="h-20" />
        <h1 className="mt-1.5 text-xl font-extrabold text-slate-900 sm:text-2xl">
          {tab === "login" ? L.loginTitle : L.signupTitle}
        </h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {tab === "login" ? L.loginSubtitle : L.signupSubtitle}
        </p>
        {kakaoHint ? (
          <p
            data-testid="login-kakao-hint"
            className="mt-2 rounded-lg bg-sky-50 px-3 py-1.5 text-[11.5px] leading-snug font-semibold text-slate-600"
          >
            {L.kakaoHint}
          </p>
        ) : null}
      </div>

      <div className="relative mt-5 grid grid-cols-2 gap-1 rounded-xl bg-sky-100/70 p-1" role="tablist">
        <button
          type="button"
          id="tab-login"
          role="tab"
          aria-selected={tab === "login"}
          onClick={() => {
            setTab("login");
            setError(null);
            setOauthErr("");
            clearAllIssues();
          }}
          className={tabClass(tab === "login")}
        >
          {L.tabLogin}
        </button>
        <button
          type="button"
          id="tab-signup"
          role="tab"
          aria-selected={tab === "signup"}
          onClick={() => {
            setTab("signup");
            setError(null);
            setOauthErr("");
            clearAllIssues();
          }}
          className={tabClass(tab === "signup")}
        >
          {L.tabSignup}
        </button>
      </div>

      {notice && !error && (
        <div className="relative mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] font-semibold text-emerald-700">
          {notice}
        </div>
      )}
      {error && (
        <div
          ref={errorBannerRef}
          data-testid="signup-error-banner"
          role="alert"
          tabIndex={-1}
          className="relative mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-600 focus:outline-none"
        >
          {error}
        </div>
      )}
      {oauthErr && !error && (
        <div
          data-testid="oauth-error"
          data-provider={oauthErrorProvider ?? undefined}
          role="alert"
          className="relative mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-600"
        >
          {oauthErr}
        </div>
      )}

      {/* 소셜 로그인 — 국가별 1:1 분기
          · KR: 카카오(#FEE500) · 구글(화이트+보더) 원형 아이콘 버튼 — 기존 마크업 100% 유지
          · SG·MY·PH: 카카오 숨김 · 구글 1순위 메인 버튼 + 주 메신저 공유 뱃지 + 이메일 간편 가입 */}
      <div className="relative mt-5" data-testid="oauth-buttons" data-country={country}>
        {isKr ? (
        <div className="flex items-start justify-center gap-5 sm:gap-6" data-testid="oauth-circle-row">
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              id="oauth-kakao"
              data-testid="oauth-kakao"
              data-oauth-configured={oauthProviders.kakao ? "true" : "false"}
              aria-label={L.oauthStartKakao}
              title={L.oauthStartKakao}
              onClick={() => startOAuth("kakao")}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FEE500] text-[#191919] shadow-sm ring-1 ring-black/5 transition-all duration-150 hover:scale-105 hover:bg-[#F9DB00] hover:shadow-md active:scale-95 active:bg-[#F2D400] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <KakaoIcon />
            </button>
            <span className="text-[11px] font-medium text-slate-500" aria-hidden="true">
              {oauthProviders.kakao ? L.providerKakao : `${L.providerKakao} · ${isKr ? "준비 중" : "soon"}`}
            </span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              id="oauth-google"
              data-testid="oauth-google"
              data-oauth-configured={oauthProviders.google ? "true" : "false"}
              aria-label={L.oauthStartGoogle}
              title={L.oauthStartGoogle}
              onClick={() => startOAuth("google")}
              className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-200/90 bg-white shadow-sm transition-all duration-150 hover:scale-105 hover:border-slate-300 hover:shadow-md active:scale-95 active:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <GoogleIcon />
            </button>
            <span className="text-[11px] font-medium text-slate-500" aria-hidden="true">
              {oauthProviders.google ? L.providerGoogle : `${L.providerGoogle} · ${isKr ? "준비 중" : "soon"}`}
            </span>
          </div>
        </div>
        ) : (
        <div className="space-y-2.5" data-testid="oauth-global-primary">
          <button
            type="button"
            id="oauth-google-primary"
            data-testid="oauth-primary-google"
            data-oauth-configured={oauthProviders.google ? "true" : "false"}
            aria-label={L.oauthStartGoogle}
            title={L.oauthStartGoogle}
            onClick={() => startOAuth("google")}
            className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4 text-[14px] font-extrabold text-slate-800 shadow-sm transition-all duration-150 hover:border-slate-300 hover:shadow-md active:scale-[0.99] active:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <GoogleIcon />
            <span>{L.oauthStartGoogle}</span>
            {oauthProviders.google ? null : (
              <span className="text-[11px] font-semibold text-slate-400">· soon</span>
            )}
          </button>
          <p
            data-testid="login-messenger-badge"
            className="flex items-center justify-center gap-1.5 text-[11.5px] font-semibold text-slate-500"
          >
            <span aria-hidden="true">{country === "PH" ? "💬" : "🟢"}</span>
            <span>{cfg.messenger.badge}</span>
          </p>
        </div>
        )}
        {oauthNotice ? (
          <div
            data-testid="oauth-notice"
            role="status"
            aria-live="polite"
            className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-[12.5px] leading-snug font-semibold text-slate-700"
          >
            <span>{oauthNotice}</span>
            <button
              type="button"
              aria-label="안내 닫기"
              onClick={() => setOauthNotice(null)}
              className="shrink-0 text-slate-400 hover:text-slate-600"
            >
              ✕
            </button>
          </div>
        ) : null}
        <div className="mt-4 flex items-center gap-3 text-[11px] font-bold text-slate-400">
          <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
          <span>{L.orText}</span>
          <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
        </div>
      </div>

      {tab === "login" ? (
        <div className="relative mt-5 space-y-4">
          {initialCode && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12px] text-slate-700">
              {lookup ? (
                <>
                  {isKr ? (
                    <>
                      <b className="text-slate-900">{lookup.crew.name}</b> 초대 링크로 들어왔어요.
                      {lookup.crew.acceptingMembers === false ? (
                        <span
                          data-testid="login-invite-closed"
                          className="ml-1 inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-700"
                        >
                          {L.inviteBannerClosedTag}
                        </span>
                      ) : null}
                      {" "}계정이 없으면 [회원가입] 탭에서 코드가 미리 채워진 채로 가입할 수 있습니다.
                    </>
                  ) : (
                    <>
                      <b className="text-slate-900">{lookup.crew.name}</b> invited you via a crew link.
                      {lookup.crew.acceptingMembers === false ? (
                        <span
                          data-testid="login-invite-closed"
                          className="ml-1 inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-700"
                        >
                          {L.inviteBannerClosedTag}
                        </span>
                      ) : null}
                      {" "}No account yet? Sign up and the crew code will be pre-filled.
                    </>
                  )}
                </>
              ) : (
                L.inviteBanner(null)
              )}
            </div>
          )}
          <form id="login-form" onSubmit={onLogin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="login-username">
                {L.loginUsernameLabel}
              </label>
              <input
                id="login-username"
                className="field"
                placeholder={L.loginUsernamePlaceholder}
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="block text-[12px] font-bold text-slate-700" htmlFor="login-password">
                  {L.loginPasswordLabel}
                </label>
                <Link
                  href="/forgot-password"
                  id="login-forgot-link"
                  className="text-[11.5px] font-bold text-blue-600 hover:underline"
                >
                  {L.loginForgot}
                </Link>
              </div>
              <input
                id="login-password"
                type="password"
                className="field"
                placeholder={L.loginPasswordPlaceholder}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-slate-600">
              <input
                id="login-remember"
                type="checkbox"
                className="h-4 w-4 accent-blue-600"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              {L.loginRemember} <span className="font-normal text-slate-400">{L.loginRememberDays}</span>
            </label>
            <button id="login-submit" type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? L.loginBusy : L.loginSubmit}
            </button>
          </form>

          <p className="text-center text-[12px] text-slate-500">
            {L.noAccount}{" "}
            <button
              type="button"
              className="font-bold text-blue-600 hover:underline"
              onClick={() => {
                setTab("signup");
                setError(null);
              }}
            >
              {L.signupArrow}
            </button>
          </p>
        </div>
      ) : (
        <div className="relative mt-5">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-sky-100/70 p-1">
            <button
              type="button"
              id="signup-mode-solo"
              onClick={() => {
                setMode("solo");
                setError(null);
                clearAllIssues();
              }}
              className={`${tabClass(mode === "solo")} !text-[11.5px] sm:!text-[12px]`}
            >
              {L.modeSolo}
            </button>
            <button
              type="button"
              id="signup-mode-join"
              onClick={() => {
                setMode("join");
                setError(null);
                clearAllIssues();
              }}
              className={`${tabClass(mode === "join")} !text-[11.5px] sm:!text-[12px]`}
            >
              {L.modeJoin}
            </button>
            <button
              type="button"
              id="signup-mode-create"
              onClick={() => {
                setMode("create");
                setError(null);
                clearAllIssues();
              }}
              className={`${tabClass(mode === "create")} !text-[11.5px] sm:!text-[12px]`}
            >
              {L.modeCreate}
            </button>
          </div>

          <form id="signup-form" onSubmit={onSignup} noValidate className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-username">
                  {L.usernameLabel} <span className="font-normal text-slate-400">{L.usernameHint}</span>
                </label>
                <input
                  id="signup-username"
                  className={fieldClass("username")}
                  placeholder={L.usernamePlaceholder}
                  value={signupUsername}
                  onChange={(e) => {
                    setSignupUsername(e.target.value);
                    clearIssue("username");
                  }}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={fieldIssues.username ? true : undefined}
                  aria-describedby={fieldIssues.username ? "signup-error-username" : undefined}
                  required
                />
                <FieldError id="signup-error-username" message={fieldIssues.username?.message} />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-name">
                  {L.nameLabel}
                </label>
                <input
                  id="signup-name"
                  className={fieldClass("name")}
                  placeholder={L.namePlaceholder}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    clearIssue("name");
                  }}
                  autoComplete="name"
                  aria-invalid={fieldIssues.name ? true : undefined}
                  aria-describedby={fieldIssues.name ? "signup-error-name" : undefined}
                  required
                />
                <FieldError id="signup-error-name" message={fieldIssues.name?.message} />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-password">
                  {L.passwordLabel}
                </label>
                <input
                  id="signup-password"
                  type="password"
                  className={fieldClass("password")}
                  placeholder={isKr ? `${PASSWORD_MIN}자 이상` : L.passwordPlaceholder}
                  value={signupPassword}
                  onChange={(e) => {
                    setSignupPassword(e.target.value);
                    clearIssue("password", "password2");
                  }}
                  autoComplete="new-password"
                  aria-invalid={fieldIssues.password ? true : undefined}
                  aria-describedby={fieldIssues.password ? "signup-error-password" : undefined}
                  required
                />
                <FieldError id="signup-error-password" message={fieldIssues.password?.message} />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-password2">
                  {L.password2Label}
                </label>
                <input
                  id="signup-password2"
                  type="password"
                  className={fieldClass("password2")}
                  placeholder={L.password2Placeholder}
                  value={signupPassword2}
                  onChange={(e) => {
                    setSignupPassword2(e.target.value);
                    clearIssue("password2");
                  }}
                  autoComplete="new-password"
                  aria-invalid={fieldIssues.password2 ? true : undefined}
                  aria-describedby={fieldIssues.password2 ? "signup-error-password2" : undefined}
                  required
                />
                <FieldError id="signup-error-password2" message={fieldIssues.password2?.message} />
              </div>
              {isKr ? (
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-birth6">
                  {L.birthLabel} <span className="font-normal text-slate-400">{L.birthHintKr}</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="signup-birth6"
                    className={`${fieldClass("birth6")} max-w-[150px] font-mono tracking-[0.18em]`}
                    placeholder="900101"
                    inputMode="numeric"
                    maxLength={6}
                    value={birth6}
                    onChange={(e) => {
                      const next = digitsOnly(e.target.value, 6);
                      setBirth6(next);
                      clearIssue("birth6");
                      if (next.length === 6) genderRef.current?.focus();
                    }}
                    autoComplete="bday-year"
                    aria-invalid={fieldIssues.birth6 ? true : undefined}
                    aria-describedby={fieldIssues.birth6 ? "signup-error-birth6" : undefined}
                    required
                  />
                  <span className="text-[18px] font-extrabold text-slate-400">-</span>
                  <input
                    ref={genderRef}
                    id="signup-gender"
                    className={`${fieldClass("gender")} w-[54px] max-w-[54px] text-center font-mono`}
                    style={{ width: 54, maxWidth: 54 }}
                    placeholder="1"
                    inputMode="numeric"
                    maxLength={1}
                    value={genderDigit}
                    onChange={(e) => {
                      setGenderDigit(digitsOnly(e.target.value, 1));
                      clearIssue("gender");
                    }}
                    aria-label={L.genderDigitAria}
                    aria-invalid={fieldIssues.gender ? true : undefined}
                    aria-describedby={fieldIssues.gender ? "signup-error-gender" : undefined}
                    required
                  />
                  <span className="text-[11.5px] text-slate-400">{L.genderDigitHint}</span>
                </div>
                <FieldError id="signup-error-birth6" message={fieldIssues.birth6?.message} />
                <FieldError id="signup-error-gender" message={fieldIssues.gender?.message} />
                <p className="mt-1 text-[11px] text-slate-400">{L.birthNoteKr}</p>
              </div>
              ) : (
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-birth6">
                  {L.birthLabel} <span className="font-normal text-slate-400">{L.birthHintIntl}</span>
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    id="signup-birth6"
                    data-testid="signup-birth-date"
                    className={`${fieldClass("birth6")} w-[168px] max-w-[168px] font-mono tracking-[0.06em]`}
                    placeholder={L.birthPlaceholder}
                    inputMode="numeric"
                    maxLength={10}
                    value={intlBirthDate}
                    onChange={(e) => {
                      setIntlBirthDate(formatBirthDateInput(e.target.value));
                      clearIssue("birth6");
                    }}
                    autoComplete="bday"
                    aria-invalid={fieldIssues.birth6 ? true : undefined}
                    aria-describedby={fieldIssues.birth6 ? "signup-error-birth6" : undefined}
                    required
                  />
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={L.genderTitle}>
                    {genderOptions.map((g) => {
                      const active = intlGender === g.value;
                      return (
                        <button
                          key={g.value}
                          type="button"
                          id={g.value === "unspecified" ? "signup-gender" : `signup-gender-${g.value}`}
                          data-testid={`signup-gender-${g.value}`}
                          aria-pressed={active}
                          onClick={() => {
                            setIntlGender(g.value);
                            clearIssue("gender");
                          }}
                          className={`rounded-lg border px-2.5 py-1.5 text-[11.5px] font-bold transition-colors ${
                            active
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-sky-100 bg-white text-slate-600 hover:bg-sky-50"
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <FieldError id="signup-error-birth6" message={fieldIssues.birth6?.message} />
                <p className="mt-1 text-[11px] text-slate-400">
                  {L.birthNoteIntl} {L.genderTitle}
                </p>
              </div>
              )}
              <div>
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-phone">
                  {L.phoneLabel}
                </label>
                {isKr ? (
                <PhoneInput
                  id="signup-phone"
                  className={fieldClass("phone")}
                  placeholder="010-1234-5678"
                  value={phone}
                  onValueChange={(v) => {
                    setPhone(v);
                    clearIssue("phone");
                  }}
                  aria-invalid={fieldIssues.phone ? true : undefined}
                  aria-describedby={fieldIssues.phone ? "signup-error-phone" : undefined}
                  required
                />
                ) : (
                <div className="flex items-stretch">
                  <span className="inline-flex shrink-0 items-center rounded-l-[14px] border border-r-0 border-slate-200 bg-slate-50 px-2.5 text-[12.5px] font-extrabold text-slate-600">
                    {cfg.dialCode}
                  </span>
                  <input
                    id="signup-phone"
                    data-testid="signup-phone-intl"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    className={`${fieldClass("phone")} rounded-l-none`}
                    placeholder={cfg.phonePlaceholder}
                    value={phone}
                    onChange={(e) => {
                      setPhone(formatLocalPhoneInput(country, e.target.value));
                      clearIssue("phone");
                    }}
                    aria-invalid={fieldIssues.phone ? true : undefined}
                    aria-describedby={fieldIssues.phone ? "signup-error-phone" : undefined}
                    required
                  />
                </div>
                )}
                <FieldError id="signup-error-phone" message={fieldIssues.phone?.message} />
                <p className="mt-1 text-[11px] text-slate-400">{isKr ? L.phoneNoteKr : L.phoneNote(cfg.dialCode, cfg.name)}</p>
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-email">
                  {L.emailLabel} <span className="font-normal text-rose-500">{L.emailHint}</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="signup-email"
                    type="email"
                    className={fieldClass("email")}
                    placeholder={L.emailPlaceholder}
                    value={email}
                    onChange={(e) => {
                      const value = e.target.value;
                      setEmail(value);
                      setEmailError(null);
                      clearIssue("email", "emailVerify");
                      const norm = value.trim().toLowerCase();
                      if (sentEmail && norm !== sentEmail) {
                        setEmailSent(false);
                        setEmailCode("");
                        setEmailDevCode(null);
                        setEmailNotice(null);
                      }
                      if (verifiedEmail && norm !== verifiedEmail) {
                        setEmailVerified(false);
                        setVerifiedEmail("");
                      }
                    }}
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    aria-invalid={fieldIssues.email ? true : undefined}
                    aria-describedby={fieldIssues.email ? "signup-error-email" : undefined}
                    data-testid="signup-email"
                  />
                  <button
                    type="button"
                    id="signup-email-send-btn"
                    data-testid="signup-email-send-btn"
                    className={`btn-ghost shrink-0 !px-3 !text-[12px]${
                      fieldIssues.emailVerify?.targetId === "signup-email-send-btn" ? " field-error-outline" : ""
                    }`}
                    disabled={emailBusy !== null || emailCooldown > 0 || emailVerified}
                    onClick={() => void sendEmailCode()}
                  >
                    {emailBusy === "send"
                      ? L.emailSending
                      : emailCooldown > 0
                        ? L.emailCooldown(emailCooldown)
                        : emailSent
                          ? L.emailResend
                          : L.emailSend}
                  </button>
                </div>
                <FieldError id="signup-error-email" message={fieldIssues.email?.message} />
                {fieldIssues.emailVerify?.targetId === "signup-email-send-btn" ? (
                  <FieldError id="signup-error-emailVerify" message={fieldIssues.emailVerify.message} />
                ) : null}
                <p className="mt-1 text-[11px] text-slate-400">{isKr ? L.emailNoteKr : L.emailNoteIntl}</p>
                {emailNotice ? (
                  <p
                    data-testid="signup-email-code-notice"
                    className="mt-2 rounded-lg border border-sky-100 bg-sky-50 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-600"
                  >
                    {emailNotice}
                    {emailDevCode ? (
                      <span className="ml-1 font-mono font-extrabold text-blue-700">
                        {L.emailTestCode} <span data-testid="signup-email-dev-code">{emailDevCode}</span>
                      </span>
                    ) : null}
                  </p>
                ) : null}
                {emailSent && !emailVerified ? (
                  <div className="mt-2 flex gap-2">
                    <input
                      id="signup-email-code"
                      data-testid="signup-email-code"
                      className={`field font-mono tracking-[0.24em]${
                        fieldIssues.emailVerify?.targetId === "signup-email-code" ? " field-error" : ""
                      }`}
                      inputMode="numeric"
                      maxLength={6}
                      placeholder={L.emailCodePlaceholder}
                      value={emailCode}
                      onChange={(e) => {
                        setEmailCode(digitsOnly(e.target.value, 6));
                        clearIssue("emailVerify");
                      }}
                      aria-label={L.emailCodeAria}
                      aria-invalid={fieldIssues.emailVerify?.targetId === "signup-email-code" ? true : undefined}
                      aria-describedby={fieldIssues.emailVerify?.targetId === "signup-email-code" ? "signup-error-emailVerify" : undefined}
                    />
                    <button
                      type="button"
                      id="signup-email-verify-btn"
                      data-testid="signup-email-verify-btn"
                      className={`btn-primary shrink-0 !px-3.5 !text-[12px]${
                        fieldIssues.emailVerify?.targetId === "signup-email-code" ? " field-error-outline" : ""
                      }`}
                      disabled={emailBusy !== null || emailCode.length !== 6}
                      onClick={() => void verifyEmailCode()}
                    >
                      {emailBusy === "verify" ? L.emailVerifying : L.emailVerify}
                    </button>
                  </div>
                ) : null}
                {fieldIssues.emailVerify?.targetId === "signup-email-code" ? (
                  <FieldError id="signup-error-emailVerify" message={fieldIssues.emailVerify.message} />
                ) : null}
                {emailVerified ? (
                  <p data-testid="signup-email-verified" className="mt-2 text-[11.5px] font-bold text-emerald-600">
                    {L.emailVerified}
                  </p>
                ) : null}
                {emailError ? (
                  <p data-testid="signup-email-error" className="mt-1.5 text-[11.5px] font-semibold text-rose-600">
                    {emailError}
                  </p>
                ) : null}
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-address">
                  {L.addressLabel} <span className="font-normal text-slate-400">{L.optional}</span>
                </label>
                <input
                  id="signup-address"
                  className="field"
                  placeholder={L.addressPlaceholder}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  autoComplete="street-address"
                  maxLength={200}
                />
                <p className="mt-1 text-[11px] text-slate-400">{isKr ? L.addressNoteKr : L.addressNoteIntl}</p>
              </div>
            </div>

            <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-3.5">
              <div className="mb-2 text-[12px] font-bold text-slate-700">
                {L.pbTitle} <span className="font-normal text-slate-400">{L.pbNote}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="signup-pb5k" className="mb-1 block text-[11px] font-bold text-slate-600">{L.pb5k}</label>
                  <input id="signup-pb5k" className="field" maxLength={20} placeholder={L.pbPlaceholder} value={pb5k} onChange={(e) => setPb5k(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="signup-pb10k" className="mb-1 block text-[11px] font-bold text-slate-600">{L.pb10k}</label>
                  <input id="signup-pb10k" className="field" maxLength={20} placeholder={L.pbPlaceholder} value={pb10k} onChange={(e) => setPb10k(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="signup-pbhalf" className="mb-1 block text-[11px] font-bold text-slate-600">{L.pbHalf}</label>
                  <input id="signup-pbhalf" className="field" maxLength={20} placeholder={L.pbPlaceholder} value={pbHalf} onChange={(e) => setPbHalf(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="signup-pbfull" className="mb-1 block text-[11px] font-bold text-slate-600">{L.pbFull}</label>
                  <input id="signup-pbfull" className="field" maxLength={20} placeholder={L.pbPlaceholder} value={pbFull} onChange={(e) => setPbFull(e.target.value)} />
                </div>
              </div>
            </div>

            {mode === "join" ? (
              <div className="space-y-3 rounded-2xl border border-sky-100 bg-sky-50/60 p-3.5">
                <div>
                  <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-invite-code">
                    {L.joinCodeLabel}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="signup-invite-code"
                      className={`${fieldClass("inviteCode")} font-mono uppercase tracking-[0.14em]`}
                      placeholder={L.joinCodePlaceholder}
                      value={inviteCode}
                      onChange={(e) => {
                        setInviteCode(normalizeCode(e.target.value));
                        setLookup(null);
                        clearIssue("inviteCode");
                      }}
                      autoCapitalize="characters"
                      autoComplete="off"
                      aria-invalid={fieldIssues.inviteCode ? true : undefined}
                      aria-describedby={fieldIssues.inviteCode ? "signup-error-inviteCode" : undefined}
                    />
                    <button
                      type="button"
                      id="signup-lookup-btn"
                      className="btn-ghost shrink-0"
                      onClick={() => lookupCode(inviteCode)}
                      disabled={lookupBusy || !inviteCode.trim()}
                    >
                      {lookupBusy ? L.lookupBusy : L.lookup}
                    </button>
                  </div>
                  <FieldError id="signup-error-inviteCode" message={fieldIssues.inviteCode?.message} />
                  <p className="mt-1 text-[11px] text-slate-400">
                    {L.lookupNote}
                  </p>
                </div>

                {lookup && (
                  <div className="rounded-xl border border-sky-100 bg-white p-3">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: lookup.crew.color }} />
                      <span className="text-[13.5px] font-extrabold text-slate-900">{lookup.crew.name}</span>
                      {lookup.crew.acceptingMembers === false ? (
                        <span
                          data-testid="signup-lookup-closed"
                          className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-600 ring-1 ring-slate-200"
                        >
                          {L.lookupClosed}
                        </span>
                      ) : null}
                      {lookup.crew.tagline && (
                        <span className="min-w-0 truncate text-[11.5px] text-slate-500">· {lookup.crew.tagline}</span>
                      )}
                    </div>
                    {lookup.crew.acceptingMembers === false ? (
                      <p data-testid="signup-lookup-closed-notice" className="mt-2 text-[11.5px] font-semibold text-rose-600">
                        {L.lookupClosedNotice}
                      </p>
                    ) : null}
                    {lookup.teams.length > 0 && (
                      <div className="mt-2.5">
                        <label className="mb-1 block text-[11.5px] font-bold text-slate-600" htmlFor="signup-team">
                          {L.teamLabel}
                        </label>
                        <select
                          id="signup-team"
                          className="field"
                          value={teamId}
                          onChange={(e) => setTeamId(e.target.value)}
                        >
                          <option value="">{L.teamUnassigned}</option>
                          {lookup.teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : mode === "create" ? (
              <div className="space-y-3 rounded-2xl border border-sky-100 bg-sky-50/60 p-3.5">
                <div>
                  <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-crew-name">
                    {L.crewNameLabel}
                  </label>
                  <input
                    id="signup-crew-name"
                    className={fieldClass("crewName")}
                    placeholder={L.crewNamePlaceholder}
                    value={crewName}
                    onChange={(e) => {
                      setCrewName(e.target.value);
                      clearIssue("crewName");
                    }}
                    aria-invalid={fieldIssues.crewName ? true : undefined}
                    aria-describedby={fieldIssues.crewName ? "signup-error-crewName" : undefined}
                  />
                  <FieldError id="signup-error-crewName" message={fieldIssues.crewName?.message} />
                </div>

                <div>
                  <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-crew-code">
                    {L.crewCodeLabel} <span className="font-normal text-slate-400">{L.crewCodeOptional}</span>
                  </label>
                  <input
                    id="signup-crew-code"
                    data-testid="signup-crew-code"
                    className={`${fieldClass("crewCode")} font-mono tracking-[0.16em] uppercase`}
                    placeholder="예) RUNNING"
                    value={crewCode}
                    onChange={(e) => {
                      setCrewCode(normalizeCrewCodeInput(e.target.value));
                      clearIssue("crewCode");
                    }}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={fieldIssues.crewCode ? true : undefined}
                    aria-describedby={fieldIssues.crewCode ? "signup-error-crewCode" : undefined}
                  />
                  <FieldError id="signup-error-crewCode" message={fieldIssues.crewCode?.message} />
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                    {L.crewCodeNote}
                  </p>
                </div>

                {isKr ? (
                <div>
                  <span className="mb-1.5 block text-[12px] font-bold text-slate-700">
                    {L.crewRegionLabel} <span className="font-normal text-slate-400">{L.crewRegionHintKr}</span>
                  </span>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div>
                      <label htmlFor="signup-crew-region" className="mb-1 block text-[11px] font-bold text-slate-500">
                        {L.crewRegionStep1Kr}
                      </label>
                      <select
                        id="signup-crew-region"
                        className="field"
                        value={region}
                        onChange={(e) => {
                          setRegion(e.target.value);
                          setRegionCity("");
                          clearIssue("regionCity");
                        }}
                      >
                        {PROVINCES.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="signup-crew-region-city" className="mb-1 block text-[11px] font-bold text-slate-500">
                        {L.crewRegionStep2Kr}
                      </label>
                      <select
                        id="signup-crew-region-city"
                        className={fieldClass("regionCity")}
                        value={regionCity}
                        onChange={(e) => {
                          setRegionCity(e.target.value);
                          clearIssue("regionCity");
                        }}
                        aria-invalid={fieldIssues.regionCity ? true : undefined}
                        aria-describedby={fieldIssues.regionCity ? "signup-error-regionCity" : undefined}
                        required
                      >
                        <option value="">{L.crewRegionSelectPlaceholder}</option>
                        {cityOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <FieldError id="signup-error-regionCity" message={fieldIssues.regionCity?.message} />
                    </div>
                    <div>
                      <label htmlFor="signup-crew-main-spot" className="mb-1 block text-[11px] font-bold text-slate-500">
                        {L.crewRegionStep3} <span className="font-normal text-slate-400">{L.optional}</span>
                      </label>
                      <input
                        id="signup-crew-main-spot"
                        className="field"
                        placeholder={L.crewMainSpotPlaceholder}
                        value={mainSpot}
                        onChange={(e) => setMainSpot(e.target.value)}
                        maxLength={60}
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{L.crewRegionNoteKr}</p>
                </div>
                ) : (
                <div>
                  <span className="mb-1.5 block text-[12px] font-bold text-slate-700">
                    {L.crewRegionLabel} <span className="font-normal text-slate-400">{L.crewRegionHintIntl(cfg.name)}</span>
                  </span>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label htmlFor="signup-crew-region-city" className="mb-1 block text-[11px] font-bold text-slate-500">
                        {L.crewRegionRegion}
                      </label>
                      <select
                        id="signup-crew-region-city"
                        data-testid="signup-crew-region-intl"
                        className={fieldClass("regionCity")}
                        value={intlRegion}
                        onChange={(e) => {
                          setIntlRegion(e.target.value);
                          clearIssue("regionCity");
                        }}
                        aria-invalid={fieldIssues.regionCity ? true : undefined}
                        aria-describedby={fieldIssues.regionCity ? "signup-error-regionCity" : undefined}
                        required
                      >
                        <option value="">{L.crewRegionSelectPlaceholder}</option>
                        {cfg.regions.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <FieldError id="signup-error-regionCity" message={fieldIssues.regionCity?.message} />
                    </div>
                    <div>
                      <label htmlFor="signup-crew-main-spot" className="mb-1 block text-[11px] font-bold text-slate-500">
                        {L.crewRegionStep3} <span className="font-normal text-slate-400">{L.optional}</span>
                      </label>
                      <input
                        id="signup-crew-main-spot"
                        className="field"
                        placeholder={L.crewMainSpotPlaceholder}
                        value={mainSpot}
                        onChange={(e) => setMainSpot(e.target.value)}
                        maxLength={60}
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{L.crewRegionNoteIntl}</p>
                </div>
                )}

                <div>
                  <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="signup-crew-description">
                    {L.crewDescriptionLabel} <span className="font-normal text-slate-400">{L.crewDescriptionOptional}</span>
                  </label>
                  <textarea
                    id="signup-crew-description"
                    rows={2}
                    className={`${fieldClass("crewDescription")} resize-none`}
                    placeholder={L.crewDescriptionPlaceholder}
                    value={crewDescription}
                    onChange={(e) => {
                      setCrewDescription(e.target.value.slice(0, CREW_DESCRIPTION_MAX));
                      clearIssue("crewDescription");
                    }}
                    maxLength={CREW_DESCRIPTION_MAX}
                    aria-invalid={fieldIssues.crewDescription ? true : undefined}
                    aria-describedby={fieldIssues.crewDescription ? "signup-error-crewDescription" : undefined}
                  />
                  <FieldError id="signup-error-crewDescription" message={fieldIssues.crewDescription?.message} />
                  <div className="mt-1 text-right text-[10.5px] font-semibold text-slate-500">
                    {crewDescription.length}/{CREW_DESCRIPTION_MAX}{isKr ? "자" : " chars"}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12px] font-bold text-slate-700">{L.crewColor}</span>
                  <div className="flex items-center gap-1.5">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`${L.crewColor} ${c}`}
                        onClick={() => setColor(c)}
                        className={`h-7 w-7 rounded-full ring-2 ring-offset-2 ring-offset-white ${
                          color === c ? "ring-blue-500" : "ring-transparent"
                        }`}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-[12px] leading-relaxed text-slate-700">
                  {isKr ? (
                    <>
                      <b className="text-blue-700">크루 개설 안내</b> — 베타 테스트 기간에는 새 크루가{" "}
                      <b className="text-slate-900">개설 즉시 정식 승인</b>됩니다. 크루 코드로 가입 신청한 크루원만 크루장·운영진의
                      승인 후 입장해요. 크루 코드는 <b className="text-slate-900">영문·숫자 6~8자로 직접 정하거나</b>, 비워 두면{" "}
                      <b className="text-slate-900">자동으로 무작위 발급</b>됩니다. 크루 코드는 크루 안에서만 확인할 수 있어요.
                    </>
                  ) : (
                    <>
                      <b className="text-blue-700">Creating a crew</b> — {L.crewCreateNoticeIntl}
                    </>
                  )}
                </div>
              </div>
            ) : null}

            {mode === "solo" ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-[12px] leading-relaxed text-slate-700">
                {isKr ? (
                  <>
                    <b className="text-blue-700">크루 없이 먼저 시작하기</b> — 크루 코드가 없어도 바로 가입할 수 있어요. 가입 후{" "}
                    <b className="text-slate-900">홈·광장</b>에서 전국 크루를 검색하고 가입 신청하거나, 필요한 때 새 크루를 개설하면 됩니다.
                  </>
                ) : (
                  <>
                    <b className="text-blue-700">Start without a crew</b> — {L.soloNoticeIntl}
                  </>
                )}
              </div>
            ) : null}

            <label
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-3 text-[12px] leading-relaxed text-slate-700 ${
                fieldIssues.terms ? "field-error-outline border-rose-200 bg-rose-50/60" : "border-sky-100 bg-sky-50/60"
              }`}
            >
              <input
                id="signup-agree-terms"
                type="checkbox"
                data-testid="signup-agree-terms"
                checked={agreeTerms}
                onChange={(e) => {
                  setAgreeTerms(e.target.checked);
                  if (e.target.checked) clearIssue("terms");
                }}
                aria-invalid={fieldIssues.terms ? true : undefined}
                aria-describedby={fieldIssues.terms ? "signup-error-terms" : undefined}
                className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
              />
              <span>
                <b className="text-slate-900">{L.termsRequiredTag}</b>{" "}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-blue-700 underline underline-offset-2"
                >
                  {L.termsLinkTerms}
                </a>
                {isKr ? " 및 " : " & "}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-blue-700 underline underline-offset-2"
                >
                  {L.termsLinkPrivacy}
                </a>{" "}
                {isKr ? "에 동의합니다" : "."}
              </span>
            </label>
            <FieldError id="signup-error-terms" message={fieldIssues.terms?.message} />

            {issueCount > 0 ? (
              <div
                id="signup-error-summary"
                data-testid="signup-error-summary"
                role="alert"
                aria-live="assertive"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12.5px] leading-snug font-bold text-rose-700"
              >
                <span aria-hidden="true">⚠</span>
                <span>{L.errorSummary(issueCount)}</span>
              </div>
            ) : null}

            <button
              id="signup-submit"
              type="submit"
              className="btn-primary w-full"
              disabled={busy || (mode === "join" && lookup?.crew.acceptingMembers === false)}
            >
              {busy
                ? L.submitBusy
                : mode === "solo"
                  ? L.submitSolo
                  : mode === "join"
                    ? lookup
                      ? lookup.crew.acceptingMembers === false
                        ? L.submitClosed
                        : L.submitJoinLookup(lookup.crew.name)
                      : L.submitJoin
                    : L.submitCreate}
            </button>
            {isKr ? (
              <p className="text-center text-[11px] leading-relaxed text-slate-500">
                가입하면 바로 <b className="text-slate-700">크루원 메인 홈</b>으로 이동합니다. 비밀번호는 암호화해
                안전하게 저장됩니다.
              </p>
            ) : (
              <p className="text-center text-[11px] leading-relaxed text-slate-500">{L.footerNoteIntl}</p>
            )}
          </form>

          <p className="mt-4 text-center text-[12px] text-slate-500">
            {L.haveAccount}{" "}
            <button
              type="button"
              className="font-bold text-blue-600 hover:underline"
              onClick={() => {
                setTab("login");
                setError(null);
                clearAllIssues();
              }}
            >
              {L.loginArrow}
            </button>
          </p>
        </div>
      )}
      </div>
    </>
  );
}

/** 회원가입 항목별 인라인 오류 안내 — id 를 그대로 data-testid 로 쓴다 */
function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      data-testid={id}
      className="mt-1.5 flex items-start gap-1 text-[11.5px] leading-snug font-semibold text-rose-600"
    >
      <span aria-hidden="true">⚠</span>
      <span>{message}</span>
    </p>
  );
}

/** 카카오 로고 말풍선 아이콘 (노란 버튼 #FEE500 위 다크 톤) */
function KakaoIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] shrink-0" fill="currentColor" aria-hidden="true">
      <path d="M12 3.2C6.86 3.2 2.7 6.42 2.7 10.4c0 2.55 1.68 4.78 4.22 6.06-.18.66-.67 2.42-.77 2.8-.12.47.17.46.35.34.14-.1 2.26-1.53 3.18-2.16.75.11 1.52.17 2.32.17 5.14 0 9.3-3.22 9.3-7.21S17.14 3.2 12 3.2z" />
    </svg>
  );
}

/** 구글 'G' 4색 아이콘 (화이트 버튼) */
function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.76-2.11-6.7-4.94H1.3v3.09A12 12 0 0 0 12 24z"
      />
      <path fill="#FBBC05" d="M5.3 14.31a7.2 7.2 0 0 1 0-4.62V6.6H1.3a12 12 0 0 0 0 10.8l4-3.09z" />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.59 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.3 6.6l4 3.09C6.24 6.86 8.88 4.75 12 4.75z"
      />
    </svg>
  );
}
