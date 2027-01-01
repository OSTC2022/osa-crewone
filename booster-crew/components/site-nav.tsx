"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AdminQuickAccessWidget } from "@/components/admin-quick-access";
import { AdminSidebar } from "@/components/admin-sidebar";
import { CrewOneLogo } from "@/components/crewone-logo";
import { CrewSwitcher, type SwitchCrewItem } from "@/components/crew-switcher";
import { CountryGlobeSwitcher, useCountryPreference } from "@/components/global/country-globe-switcher";
import { LogoutButton } from "@/components/logout-button";
import { NotificationBell } from "@/components/notification-bell";
import { PlanNavButton } from "@/components/plan-nav-button";
import type { PlanNavState } from "@/lib/assigned-training-plans";
import { DEFAULT_GLOBAL_COUNTRY, getLocaleFromCountry, type CountryCode } from "@/lib/i18n/countries";
import { getMessages } from "@/lib/i18n/messages";

type NavItem = { href: string; label: string; testId?: string; mobileTestId?: string };

export type SiteNavProps = {
  isLoggedIn: boolean;
  pendingCrew?: boolean;
  crewId: string | null;
  isCrewAdmin: boolean;
  isPlatformAdmin: boolean;
  memberName: string;
  crewName: string;
  unreadCount?: number;
  /** 내 소속 크루(최대 2개) — 헤더 드롭다운에서 전환 */
  crews?: SwitchCrewItem[];
  activeCrewId?: string | null;
  /** 새 크루를 더 만들 수 있는 회원(0개 또는 1개 가입 · 최대 2개) — 관리 메뉴·모바일 메뉴에 `+ 크루 생성` 표시 */
  canCreateCrew?: boolean;
  /** 스토어 판매자(활성) — 프로필 드롭다운·모바일 메뉴에 🏪 판매자 센터 링크 */
  isSeller?: boolean;
  /** 오늘의 훈련 아이콘 불 상태 — null 이면 아이콘 자체를 노출하지 않는다(활성 배정 훈련 없음) */
  planNavState?: PlanNavState | null;
  /** 🌐 지구본 국가 스위처 초기값 — 서버 쿠키(crewone_country) 기준 */
  country?: CountryCode;
};

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/home") return pathname === "/home" || pathname === "/";
  if (href === "/me") return pathname === "/me";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** 상단 헤더 내비게이션 — 로그인 시 홈·광장·우리 크루방·대항전(+관리)만 깔끔하게, 모바일은 접힘 메뉴
 * (내 기록은 우측 상단 프로필 드롭다운 메뉴 안에만 둔다) */
export function SiteNav({
  isLoggedIn,
  pendingCrew = false,
  crewId,
  isCrewAdmin,
  isPlatformAdmin,
  memberName,
  crewName,
  unreadCount = 0,
  crews = [],
  activeCrewId = null,
  canCreateCrew = false,
  isSeller = false,
  planNavState = null,
  country,
}: SiteNavProps) {
  const pathname = usePathname() ?? "";
  // 🌐 공개 헤더(비로그인) 국가 스위처 — 선택하면 한국어/English 로그인·가입 버튼과 가입 폼이 바로 바뀐다
  const { country: liveCountry, setCountry: setLiveCountry } = useCountryPreference(country);
  // 🌍 화면 문구 — KR 은 한국어, SG·MY·PH 는 English (국가를 바꾸면 즉시 리렌더)
  //  · /en 랜딩은 쿠키가 없어도 항상 English (EN 헤더 로그인 버튼 등 남은 한글 제거)
  const forceEn = pathname === "/en" || pathname.startsWith("/en/");
  // 🌐 비로그인 로그인·가입 링크 — 선택한 글로벌 국가를 함께 넘겨 KR 로그인·가입으로 떨어지지 않게 한다.
  //  · /en 랜딩(forceEn)은 쿠키가 없어 liveCountry 가 KR 이어도 기본 글로벌 국가(SG)로 보낸다.
  //  · KR 은 기존 그대로 /login?tab=... (국가 파라미터 없음)
  const loginCountry: CountryCode | null =
    liveCountry !== "KR" ? liveCountry : forceEn ? DEFAULT_GLOBAL_COUNTRY : null;
  const loginHref = loginCountry ? `/login?tab=login&country=${loginCountry}` : "/login?tab=login";
  const signupHref = loginCountry ? `/login?tab=signup&country=${loginCountry}` : "/login?tab=signup";
  const m = getMessages(forceEn ? "en" : getLocaleFromCountry(liveCountry));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const adminRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // 링크 이동(라우터 전환)이 시작된 뒤에 모바일 메뉴를 닫는다
  function closeMobileSoon() {
    window.setTimeout(() => setMobileOpen(false), 0);
  }

  useEffect(() => {
    if (!profileOpen) return;
    function onDocClick(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setProfileOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [profileOpen]);

  // 모바일 메뉴 — Esc 로 닫기
  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  useEffect(() => {
    if (!adminOpen) return;
    function onDocClick(e: MouseEvent) {
      if (adminRef.current && !adminRef.current.contains(e.target as Node)) setAdminOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setAdminOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [adminOpen]);

  // CrewOne 트레이닝 랩(/pace) — 로그인한 모든 회원(일반·관리자)에게만 노출하고 비로그인 메뉴에는 두지 않는다.
  //  모바일 2열: 홈|우리 크루방 · 광장|공식랭킹 · 트레이닝 랩|대항전 · 상점|플랫폼 관리(관리자)
  const trainingLabItem: NavItem = {
    href: "/pace",
    label: m.nav.trainingLab,
    testId: "nav-training-lab",
    mobileTestId: "mobile-training-lab",
  };
  const links: NavItem[] = isLoggedIn
    ? pendingCrew
      ? [
          { href: "/home", label: m.nav.home },
          { href: "/account", label: m.nav.accountSettings },
          { href: "/ranking", label: m.nav.ranking },
          trainingLabItem,
          { href: "/shop", label: m.nav.shop },
        ]
      : [
          { href: "/home", label: m.nav.home },
          ...(crewId ? [{ href: `/crews/${crewId}/room`, label: m.nav.ourRoom }] : []),
          { href: "/lounge", label: m.nav.lounge },
          { href: "/ranking", label: m.nav.ranking },
          trainingLabItem,
          { href: "/board", label: m.nav.board },
          { href: "/shop", label: m.nav.shop },
        ]
    : [
        { href: "/lounge", label: m.nav.lounge },
        { href: "/ranking", label: m.nav.ranking },
        { href: "/shop", label: m.nav.shop },
      ];

  // 관리 드롭다운 — 크루장·운영진·플랫폼 관리자뿐 아니라 새 크루를 만들 수 있는 회원(0~1개 크루)에게도 연다 (+ 크루 생성)
  const hasAdminMenu = isLoggedIn && !pendingCrew && (isCrewAdmin || isPlatformAdmin || canCreateCrew);
  const showCreateCrewLink = isLoggedIn && !pendingCrew && canCreateCrew;
  // 플랫폼 관리자 빠른 메뉴 — /admin 페이지는 본문 좌상단 카드가 있어 헤더 위젯은 다른 페이지에서만
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const linkClass = (href: string) =>
    `whitespace-nowrap rounded-lg px-2.5 py-1.5 transition-colors ${
      isActivePath(pathname, href) ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-sky-50 hover:text-blue-700"
    }`;

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-sky-100/80 bg-white/85 backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          {isLoggedIn && isPlatformAdmin && <AdminSidebar />}
          <CrewOneLogo href={isLoggedIn ? "/home" : "/"} compact symbolOnly={isLoggedIn} className="shrink-0" ariaLabel={m.nav.logoAria} altText={forceEn ? "CrewOne" : undefined} />
          {isLoggedIn && isPlatformAdmin && !isAdminPage && (
            <div className="ml-1 hidden lg:block">
              <AdminQuickAccessWidget variant="header" />
            </div>
          )}
        </div>

        {/* 데스크톱 메뉴 */}
        <nav
          className="ml-auto hidden items-center gap-0.5 text-[13px] font-semibold lg:flex"
          aria-label={m.nav.mainMenuAria}
        >
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              prefetch
              data-testid={l.testId}
              className={linkClass(l.href)}
              onClick={() => {
                setMobileOpen(false);
                setAdminOpen(false);
              }}
            >
              {l.label}
            </Link>
          ))}
          {hasAdminMenu && (
            <div ref={adminRef} className="relative ml-0.5">
              <button
                type="button"
                onClick={() => setAdminOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={adminOpen}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 transition-colors ${
                  adminOpen ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-sky-50 hover:text-blue-700"
                }`}
              >
                {m.nav.admin}
                <span className="text-[9px] text-slate-400">▼</span>
              </button>
              {adminOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-40 overflow-hidden rounded-xl border border-sky-100 bg-white p-1 shadow-[0_18px_40px_-20px_rgba(37,99,235,0.45)]"
                >
                  {isCrewAdmin && (
                    <Link
                      role="menuitem"
                      href="/crew"
                      onClick={() => setAdminOpen(false)}
                      className="block rounded-lg px-3 py-2 text-[12.5px] font-bold text-slate-700 hover:bg-sky-50 hover:text-blue-700"
                    >
                      {m.nav.crewManage}
                    </Link>
                  )}
                  {isPlatformAdmin && (
                    <Link
                      role="menuitem"
                      href="/admin"
                      onClick={() => setAdminOpen(false)}
                      className="block rounded-lg px-3 py-2 text-[12.5px] font-bold text-slate-700 hover:bg-sky-50 hover:text-blue-700"
                    >
                      {m.nav.platformAdmin}
                    </Link>
                  )}
                  {showCreateCrewLink && (
                    <Link
                      role="menuitem"
                      href="/crew?create=1"
                      data-testid="nav-create-crew"
                      onClick={() => setAdminOpen(false)}
                      className="block rounded-lg px-3 py-2 text-[12.5px] font-semibold text-blue-600 hover:bg-blue-50 hover:text-blue-700"
                    >
                      {m.nav.createCrew}
                    </Link>
                  )}
                </div>
              )}
            </div>
          )}

          {isLoggedIn ? (
            <>
              <span className="mx-0.5" aria-hidden="true" />
              <PlanNavButton initialState={planNavState} testId="plan-nav-button" className="mr-1" />
              <NotificationBell initialUnread={unreadCount} />
              <span className="mx-1.5 h-5 w-px bg-sky-200" />
              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  title={m.nav.profileEditTitle}
                  aria-label={m.nav.profileEditAria}
                  data-testid="header-profile-button"
                  className={`inline-flex max-w-[9.5rem] items-center gap-1 truncate rounded-full bg-blue-50 px-2.5 py-1 text-[12px] font-bold transition-colors xl:max-w-[12rem] ${
                    profileOpen ? "bg-blue-100 text-blue-700" : "text-blue-600 hover:bg-blue-100 hover:text-blue-700"
                  }`}
                >
                  <span className="truncate">
                    {memberName}
                    {crewName ? ` · ${crewName}` : ""}
                  </span>
                  <span className="shrink-0 text-[9px] leading-none text-blue-400" aria-hidden="true">
                    ▼
                  </span>
                </button>
                {profileOpen && (
                  <div
                    role="menu"
                    data-testid="header-profile-menu"
                    className="absolute right-0 mt-1.5 w-56 overflow-hidden rounded-2xl border border-sky-100 bg-white p-1.5 shadow-[0_18px_44px_-18px_rgba(37,99,235,0.45)]"
                  >
                    <div className="rounded-xl bg-blue-50 px-3 py-2">
                      <div className="truncate text-[12.5px] font-extrabold text-slate-900">{memberName}</div>
                      {crewName ? <div className="truncate text-[10.5px] font-bold text-blue-600">{crewName}</div> : null}
                    </div>
                    {crews.length > 0 ? (
                      <CrewSwitcher
                        crews={crews}
                        activeCrewId={activeCrewId}
                        variant="menu"
                        onSwitched={() => window.setTimeout(() => setProfileOpen(false), 0)}
                      />
                    ) : null}
                    <Link
                      role="menuitem"
                      href="/account"
                      data-testid="header-menu-account"
                      onClick={() => window.setTimeout(() => setProfileOpen(false), 0)}
                      className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-bold text-slate-700 hover:bg-sky-50 hover:text-blue-700"
                    >
                      {m.nav.profileEdit}
                    </Link>
                    {!pendingCrew ? (
                      <Link
                        role="menuitem"
                        href="/me"
                        data-testid="header-menu-me"
                        onClick={() => window.setTimeout(() => setProfileOpen(false), 0)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-bold text-slate-700 hover:bg-sky-50 hover:text-blue-700"
                      >
                        {m.nav.myRecords}
                      </Link>
                    ) : null}
                    {isSeller ? (
                      <Link
                        role="menuitem"
                        href="/seller"
                        data-testid="header-menu-seller"
                        onClick={() => window.setTimeout(() => setProfileOpen(false), 0)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-extrabold text-emerald-700 hover:bg-emerald-50"
                      >
                        {m.nav.sellerCenter}
                      </Link>
                    ) : null}
                    <div className="mt-1 border-t border-sky-100 pt-1">
                      <LogoutButton
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] font-bold text-slate-600 hover:bg-red-50 hover:text-red-600"
                        label={m.common.logout}
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <CountryGlobeSwitcher
                country={liveCountry}
                onChange={setLiveCountry}
                compact
                className="ml-2"
              />
              <Link href={loginHref} className={`${linkClass("/login")} ml-1.5`}>
                {m.nav.login}
              </Link>
              <Link
                href={signupHref}
                className="ml-1 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-[12.5px] font-bold text-white transition hover:bg-blue-700"
              >
                {m.nav.signup}
              </Link>
            </>
          )}
        </nav>

        {/* 모바일·태블릿 메뉴 버튼 (+ 알림 종) */}
        {isLoggedIn ? (
          <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
          <PlanNavButton initialState={planNavState} testId="plan-nav-button-mobile" />
          <NotificationBell initialUnread={unreadCount} testId="notification-bell-mobile" />
          <button
            type="button"
            aria-label={mobileOpen ? m.nav.menuCloseAria : m.nav.menuOpenAria}
            aria-expanded={mobileOpen}
            aria-controls="site-mobile-menu"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white text-slate-700"
          >
            <span className="relative block h-3.5 w-4.5">
              <span
                className={`absolute left-0 block h-0.5 w-full rounded bg-current transition-transform ${
                  mobileOpen ? "top-1.5 rotate-45" : "top-0"
                }`}
              />
              <span
                className={`absolute top-1.5 left-0 block h-0.5 w-full rounded bg-current transition-opacity ${
                  mobileOpen ? "opacity-0" : "opacity-100"
                }`}
              />
              <span
                className={`absolute left-0 block h-0.5 w-full rounded bg-current transition-transform ${
                  mobileOpen ? "top-1.5 -rotate-45" : "top-3"
                }`}
              />
            </span>
          </button>
          </div>
        ) : (
          <div className="ml-auto flex items-center gap-1 lg:hidden">
            <CountryGlobeSwitcher country={liveCountry} onChange={setLiveCountry} compact iconOnly />
            <Link
              href={loginHref}
              className="whitespace-nowrap rounded-lg px-2 py-1.5 text-[12px] font-bold text-slate-700 hover:bg-sky-50"
            >
              {m.nav.login}
            </Link>
            <Link
              href={signupHref}
              className="whitespace-nowrap rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11.5px] font-bold text-white"
            >
              {m.nav.signup}
            </Link>
          </div>
        )}
      </div>

      {/* 모바일 펼침 메뉴 — 아래 본문(MY CARD 등 흰 카드)과 경계가 보이도록 하단 보더·그림자·라운드 + 뒤쪽 딤/블러 오버레이 */}
      {isLoggedIn && mobileOpen && (
        <div
          id="site-mobile-menu"
          data-testid="site-mobile-menu"
          className="relative z-10 rounded-b-2xl border-t border-sky-100 border-b border-blue-200/90 bg-white px-4 py-3 shadow-[0_14px_32px_-8px_rgba(15,23,42,0.22)] lg:hidden"
        >
          <div className="mx-auto max-w-6xl">
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-blue-50 px-3.5 py-2.5">
              <Link
                href="/account"
                onClick={closeMobileSoon}
                title={m.nav.profileEditShort}
                aria-label={m.nav.profileEditShort}
                data-testid="mobile-profile-link"
                className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-bold text-blue-700"
              >
                <span className="min-w-0 truncate">
                  {memberName}
                  {crewName ? ` · ${crewName}` : ""}
                </span>
                <span className="shrink-0 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-blue-600">
                  {m.nav.profileEditBadge}
                </span>
              </Link>
              <LogoutButton />
            </div>
            {isPlatformAdmin && (
              <div className="mb-2">
                <AdminQuickAccessWidget onBeforeOpen={() => setMobileOpen(false)} />
              </div>
            )}
            {crews.length > 1 ? (
              <div className="mb-2 rounded-xl border border-sky-100 bg-white px-1.5 py-1" data-testid="mobile-crew-switcher">
                <CrewSwitcher
                  crews={crews}
                  activeCrewId={activeCrewId}
                  variant="menu"
                  onSwitched={() => closeMobileSoon()}
                />
              </div>
            ) : null}
            <nav className="grid grid-cols-2 gap-1.5" aria-label={m.nav.mobileMenuAria}>
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  prefetch
                  data-testid={l.mobileTestId}
                  onClick={closeMobileSoon}
                  className={`rounded-xl px-3.5 py-2.5 text-[13px] font-bold ${
                    isActivePath(pathname, l.href)
                      ? "bg-blue-50 text-blue-700"
                      : "text-slate-700 hover:bg-sky-50"
                  }`}
                >
                  {l.label}
                </Link>
              ))}
              {isCrewAdmin && !pendingCrew && (
                <Link
                  href="/crew"
                  onClick={closeMobileSoon}
                  className={`rounded-xl px-3.5 py-2.5 text-[13px] font-bold ${
                    isActivePath(pathname, "/crew") ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-sky-50"
                  }`}
                >
                  {m.nav.crewManage}
                </Link>
              )}
              {isPlatformAdmin && (
                <Link
                  href="/admin"
                  onClick={closeMobileSoon}
                  className={`rounded-xl px-3.5 py-2.5 text-[13px] font-bold ${
                    isActivePath(pathname, "/admin") ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-sky-50"
                  }`}
                >
                  {m.nav.platformAdmin}
                </Link>
              )}
              {isSeller && (
                <Link
                  href="/seller"
                  data-testid="mobile-seller-center"
                  onClick={closeMobileSoon}
                  className={`rounded-xl px-3.5 py-2.5 text-[13px] font-bold ${
                    isActivePath(pathname, "/seller") ? "bg-emerald-50 text-emerald-700" : "text-emerald-700 hover:bg-emerald-50"
                  }`}
                >
                  {m.nav.sellerCenter}
                </Link>
              )}
              {showCreateCrewLink && (
                <Link
                  href="/crew?create=1"
                  data-testid="mobile-create-crew"
                  onClick={closeMobileSoon}
                  className="rounded-xl px-3.5 py-2.5 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
                >
                  {m.nav.createCrew}
                </Link>
              )}
            </nav>
          </div>
        </div>
      )}
    </header>
    {/* 메뉴 아래 본문 영역 딤·블러 오버레이 — 탭하면 메뉴가 닫힌다 (header 의 backdrop-blur 안에 두면 fixed 기준이 header 가 되므로 header 밖에 둔다) */}
    {isLoggedIn && mobileOpen && (
      <button
        type="button"
        aria-label={m.nav.menuCloseAria}
        data-testid="site-mobile-menu-overlay"
        onClick={() => setMobileOpen(false)}
        className="fixed inset-x-0 top-14 bottom-0 z-30 cursor-default bg-slate-900/25 backdrop-blur-[2px] lg:hidden"
      />
    )}
    </>
  );
}
