"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type SVGProps,
} from "react";
import { createPortal } from "react-dom";

import { IconShield, IconX } from "@/components/crewone-icons";
import { CrewIntroModal } from "@/components/crew-directory";
import { GarminBadge, GarminIcon } from "@/components/garmin-badge";
import { MemberProfileModal } from "@/components/member-profile-modal";
import { SignupMethodBadges } from "@/components/signup-method-badge";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";
import {
  EMPTY_QUICK_SUMMARY,
  QUICK_COUNTRY_CODES,
  QUICK_DELETE_ADMIN_ERROR,
  QUICK_DELETE_SELF_ERROR,
  QUICK_MEMBER_SORT_LABEL,
  QUICK_PENDING_KIND_LABEL,
  buildQuickCrewCardOptions,
  buildQuickMemberSummaryText,
  buildQuickSummary,
  formatQuickBirth,
  formatQuickLastActive,
  formatQuickPendingIdentity,
  formatQuickPhone,
  formatQuickSignupMethods,
  isOAuthPlaceholderPhone,
  normalizeQuickCountryCounts,
  quickActivityLabel,
  quickCountryBadgeLabel,
  quickCountryChipLabel,
  quickCountryDetailLabel,
  quickCrewRoleLabel,
  quickGenderLabel,
  quickGarminChipLabel,
  quickJoinStatusLabel,
  quickSortDefaultDir,
  quickSortSummaryLabel,
  quickSourceLabel,
  type QuickCountryCounts,
  type QuickMemberCountryFilter,
  type QuickMemberDetail,
  type QuickMemberOption,
  type QuickMemberSort,
  type QuickCrewCardOption,
  type QuickPendingCrew,
  type QuickPendingPayload,
  type QuickPendingPerson,
  type QuickSortDir,
  type QuickSummary,
  type QuickTab,
} from "@/lib/admin-quick-access";
import { formatKm, formatPhoneInput } from "@/lib/format";
import { formatKstDateTime } from "@/lib/kst";

/**
 * 크루원 관리자 빠른 메뉴 — 좌상단 「가입 대기 N명」 · 「회원 조회·수정 >」 위젯 + 패널(모바일 하단 시트).
 *  · 플랫폼 관리자(isPlatformAdmin)에게만 렌더된다 — Provider 의 enabled=false 면 위젯·요약 요청 모두 0
 *  · 가입 승인/거절은 기존 /api/crew/join-requests, 개설 승인은 기존 /api/admin/crews 를 그대로 재사용
 *  · 회원 조회·상세·인라인 수정은 /api/admin/quick-access/* (모든 route 에서 isPlatformAdmin 검증)
 */

/* ── 아이콘 (작은 인라인 SVG — 검색 · 회원추가 · 연필 · 새로고침) ───────────── */

type IconProps = SVGProps<SVGSVGElement>;

function iconBase(props: IconProps): IconProps {
  return {
    xmlns: "http://www.w3.org/2000/svg",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    ...props,
  };
}

function IconSearch(props: IconProps) {
  return (
    <svg {...iconBase(props)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

function IconUserPlus(props: IconProps) {
  return (
    <svg {...iconBase(props)}>
      <path d="M15 20v-1.6a3.9 3.9 0 0 0-3.9-3.9H6.9A3.9 3.9 0 0 0 3 18.4V20" />
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M19 8v6M16 11h6" />
    </svg>
  );
}

function IconPencil(props: IconProps) {
  return (
    <svg {...iconBase(props)}>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z" />
      <path d="m14 7 3 3" />
    </svg>
  );
}

function IconRefresh(props: IconProps) {
  return (
    <svg {...iconBase(props)}>
      <path d="M20 11a8 8 0 0 0-14.6-4.1L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.6 4.1L20 16" />
      <path d="M20 20v-4h-4" />
    </svg>
  );
}

function Spinner({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <span
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      aria-hidden="true"
    />
  );
}

/* ── API 헬퍼 ─────────────────────────────────────────────────────────────── */

type ApiResult = Record<string, unknown> & { ok?: boolean; error?: string };

async function apiJson(url: string, init?: RequestInit): Promise<ApiResult> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const data = (await res.json().catch(() => ({}))) as ApiResult;
  if (!res.ok || data.ok !== true) {
    throw new Error(typeof data.error === "string" && data.error ? data.error : "요청을 처리하지 못했습니다.");
  }
  return data;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/* ── Provider (대시보드 레이아웃 레벨) ────────────────────────────────────── */

type AdminQuickAccessContextValue = {
  enabled: boolean;
  summary: QuickSummary;
  loaded: boolean;
  openPanel: (tab: QuickTab) => void;
  refreshSummary: () => void;
};

const AdminQuickAccessContext = createContext<AdminQuickAccessContextValue | null>(null);

/**
 * 관리자 빠른 메뉴 상태를 (site) 레이아웃 레벨에서 관리한다.
 *  · 헤더 위젯(데스크톱) / 모바일 메뉴 위젯 / /admin 좌상단 카드가 같은 요약·패널을 공유
 *  · enabled=false(비로그인·일반 회원)면 요약 요청도 하지 않고 패널도 열리지 않는다
 */
export function AdminQuickAccessProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const [summary, setSummary] = useState<QuickSummary>(EMPTY_QUICK_SUMMARY);
  const [loaded, setLoaded] = useState(false);
  const [dialog, setDialog] = useState<{ tab: QuickTab } | null>(null);

  const refreshSummary = useCallback(async () => {
    if (!enabled) return;
    try {
      const data = await apiJson("/api/admin/quick-access/summary");
      const next = data.summary as QuickSummary | undefined;
      if (next) setSummary(next);
    } catch {
      // 요약 실패는 조용히 — 위젯은 0명으로 표시
    } finally {
      setLoaded(true);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refreshSummary();
  }, [enabled, refreshSummary, pathname]);

  const openPanel = useCallback(
    (tab: QuickTab) => {
      if (!enabled) return;
      setDialog({ tab });
    },
    [enabled],
  );

  // Dialog 에 넘기는 콜백은 안정된 참조로 — 매 렌더마다 바뀌면 가입 대기 useEffect 가 반복 실행된다
  const handleSummary = useCallback((next: QuickSummary) => setSummary(next), []);
  const handleClose = useCallback(() => {
    setDialog(null);
    void refreshSummary();
  }, [refreshSummary]);
  const handleChanged = useCallback(() => {
    void refreshSummary();
  }, [refreshSummary]);

  const value = useMemo<AdminQuickAccessContextValue>(
    () => ({ enabled, summary, loaded, openPanel, refreshSummary: () => void refreshSummary() }),
    [enabled, summary, loaded, openPanel, refreshSummary],
  );

  return (
    <AdminQuickAccessContext.Provider value={value}>
      {children}
      {enabled && dialog ? (
        <AdminQuickDialog
          initialTab={dialog.tab}
          onClose={handleClose}
          onChanged={handleChanged}
          onSummary={handleSummary}
        />
      ) : null}
    </AdminQuickAccessContext.Provider>
  );
}

/* ── 좌상단 위젯 (2줄 카드: 가입 대기 [N명] / 회원 조회·수정 >) ───────────── */

export function AdminQuickAccessWidget({
  variant = "card",
  onBeforeOpen,
}: {
  variant?: "card" | "header";
  onBeforeOpen?: () => void;
}) {
  const ctx = useContext(AdminQuickAccessContext);
  if (!ctx || !ctx.enabled) return null;

  const { summary, loaded } = ctx;
  const count = summary.pendingCount;
  const crewCount = summary.pendingCrewCount;

  function open(tab: QuickTab) {
    onBeforeOpen?.();
    ctx?.openPanel(tab);
  }

  if (variant === "header") {
    return (
      <div
        data-testid="admin-quick-widget-header"
        className="ml-1 flex flex-col rounded-xl border border-sky-200/90 bg-white/95 px-1 py-0.5 shadow-[0_8px_20px_-16px_rgba(37,99,235,0.55)]"
      >
        <button
          type="button"
          onClick={() => open("pending")}
          data-testid="admin-quick-pending-btn-header"
          aria-label={`가입 대기 ${loaded ? `${count}명` : "불러오는 중"}${crewCount > 0 ? `, 개설 대기 크루 ${crewCount}개` : ""} — 가입 승인 열기`}
          className="flex items-center justify-between gap-2 rounded-lg px-2 py-0.5 text-left transition-colors hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        >
          <span className="flex items-center gap-1 text-[10.5px] leading-4 font-extrabold text-slate-800">
            <IconUserPlus className="h-3 w-3 text-blue-600" />
            가입 대기
          </span>
          {!loaded ? (
            <span className="h-3.5 w-7 animate-pulse rounded-full bg-sky-100" />
          ) : count > 0 ? (
            <span className="inline-flex items-center rounded-full bg-blue-600 px-1.5 text-[10px] leading-4 font-extrabold text-white tabular-nums">
              {count}명
            </span>
          ) : (
            <span className="text-[10px] leading-4 font-semibold text-slate-400 tabular-nums">0명</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => open("members")}
          data-testid="admin-quick-members-btn-header"
          aria-label="회원 조회·수정 열기"
          className="group flex items-center justify-between gap-2 rounded-lg px-2 py-0.5 text-left transition-colors hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        >
          <span className="flex items-center gap-1 text-[10.5px] leading-4 font-bold text-slate-600">
            <IconSearch className="h-3 w-3 text-blue-500" />
            회원 조회·수정
          </span>
          <span className="text-[10px] leading-4 font-bold text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600">
            ›
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="admin-quick-widget"
      className="w-full rounded-2xl border border-sky-200/90 bg-white p-1 shadow-[0_12px_30px_-20px_rgba(37,99,235,0.5)]"
    >
      <button
        type="button"
        onClick={() => open("pending")}
        data-testid="admin-quick-pending-btn"
        aria-label={`가입 대기 ${loaded ? `${count}명` : "불러오는 중"}${crewCount > 0 ? `, 개설 대기 크루 ${crewCount}개` : ""} — 가입 승인 열기`}
        className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <span className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-slate-800">
          <IconUserPlus className="h-4 w-4 shrink-0 text-blue-600" />
          가입 대기
        </span>
        <span className="flex items-center gap-1">
          {crewCount > 0 ? (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] leading-3 font-bold text-amber-700 tabular-nums">
              크루 {crewCount}
            </span>
          ) : null}
          {!loaded ? (
            <span className="h-4 w-8 animate-pulse rounded-full bg-sky-100" />
          ) : count > 0 ? (
            <span
              data-testid="admin-quick-pending-count"
              className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[11px] leading-4 font-extrabold text-white tabular-nums"
            >
              {count}명
            </span>
          ) : (
            <span
              data-testid="admin-quick-pending-count"
              className="text-[11px] leading-4 font-semibold text-slate-400 tabular-nums"
            >
              0명
            </span>
          )}
        </span>
      </button>
      <button
        type="button"
        onClick={() => open("members")}
        data-testid="admin-quick-members-btn"
        aria-label="회원 조회·수정 열기"
        className="group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <span className="flex items-center gap-1.5 text-[12.5px] font-bold text-slate-600">
          <IconSearch className="h-4 w-4 shrink-0 text-blue-500" />
          회원 조회·수정
        </span>
        <span className="text-[13px] font-bold text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600">
          ›
        </span>
      </button>
    </div>
  );
}

/* ── 패널 (모달 / 모바일 하단 시트) ───────────────────────────────────────── */

type MemberFormState = {
  name: string;
  phone: string;
  email: string;
  address: string;
  bio: string;
  pb5k: string;
  pb10k: string;
  pbHalf: string;
  pbFull: string;
  crewRole: string;
  joinStatus: string;
};

function buildMemberForm(detail: QuickMemberDetail): MemberFormState {
  const m = detail.member;
  return {
    name: m.name ?? "",
    // 소셜 가입 회원의 oauth:... 자리값은 실제 번호가 아니므로 수정창을 비워 둔다
    phone: m.phone && !isOAuthPlaceholderPhone(m.phone) ? formatPhoneInput(m.phone) : "",
    email: m.email ?? "",
    address: m.address ?? "",
    bio: m.bio ?? "",
    pb5k: m.pb5k ?? "",
    pb10k: m.pb10k ?? "",
    pbHalf: m.pbHalf ?? "",
    pbFull: m.pbFull ?? "",
    crewRole: m.crewRole,
    joinStatus: m.joinStatus,
  };
}

type ToastState = { seq: number; tone: "ok" | "err" | "info"; text: string };

/** 운영자 콘솔 회원 상세 [크루 카드] — 크루 카드(광장 CrewIntroModal) 1장 + 전환 칩 상태 */
type CrewCardView = {
  memberName: string;
  options: QuickCrewCardOption[];
  activeCrewId: string;
  loading: boolean;
  error: string | null;
  entry: CrewDirectoryEntry | null;
  seasonName: string | null;
  seasonCrewCount: number;
  windowDays: number;
};

function AdminQuickDialog({
  initialTab,
  onClose,
  onChanged,
  onSummary,
}: {
  initialTab: QuickTab;
  onClose: () => void;
  onChanged: () => void;
  onSummary: (summary: QuickSummary) => void;
}) {
  return (
    <AdminQuickAccessPanel
      mode="dialog"
      initialTab={initialTab}
      onClose={onClose}
      onChanged={onChanged}
      onSummary={onSummary}
    />
  );
}

type AdminQuickAccessPanelProps = {
  /** "dialog" — 자체 모달 껍데기·헤더·2탭까지 렌더(관리자 빠른 메뉴) · "embedded" — 운영자 콘솔 드로어 안에 본문만 렌더 */
  mode?: "dialog" | "embedded";
  initialTab?: QuickTab;
  /** embedded 모드에서 상위(운영자 콘솔 드로어)가 제어하는 현재 탭 */
  tab?: QuickTab;
  /** embedded 모드에서 상세의 [정보 보기/수정] 등으로 탭이 바뀔 때 상위 탭을 맞춘다 */
  onTabChange?: (tab: QuickTab) => void;
  /** 닫기 — dialog: 모달 닫기 · embedded: [관리 페이지] 링크 클릭 시 드로어 닫기 */
  onClose?: () => void;
  onChanged?: () => void;
  onSummary?: (summary: QuickSummary) => void;
  /** 총회원 수(선택) — 회원 탭 안내 문구에 전체 인원 표시 */
  totalMembers?: number | null;
};

/**
 * 가입 승인·회원 조회/수정 본문 — 관리자 빠른 메뉴 모달(mode="dialog")과
 * 운영자 콘솔 드로어의 「가입 승인」·「총회원」 탭(mode="embedded")이 같은 상태·API·UI 를 공유한다.
 */
export function AdminQuickAccessPanel({
  mode = "dialog",
  initialTab = "pending",
  tab: tabProp,
  onTabChange,
  onClose,
  onChanged,
  onSummary,
  totalMembers,
}: AdminQuickAccessPanelProps) {
  const router = useRouter();
  const embedded = mode === "embedded";
  const [innerTab, setInnerTab] = useState<QuickTab>(initialTab);
  const tab: QuickTab = embedded ? (tabProp ?? initialTab) : innerTab;
  const setTab = (next: QuickTab) => {
    if (embedded) onTabChange?.(next);
    else setInnerTab(next);
  };
  // 상위 콜백이 매 렌더 새 함수여도 가입 대기 재조회가 반복되지 않도록 ref 로 읽는다
  const onSummaryRef = useRef(onSummary);
  onSummaryRef.current = onSummary;
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  // 가입 대기
  const [pending, setPending] = useState<QuickPendingPayload | null>(null);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [pendingRefreshing, setPendingRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmRejectKey, setConfirmRejectKey] = useState<string | null>(null);

  // 회원 검색
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<QuickMemberOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [resultQuery, setResultQuery] = useState("");
  /** 목록 머리말·「더 보기」용 — 매칭 전체 수 · 전체 회원 수 · 다음 페이지 여부 */
  const [resultMeta, setResultMeta] = useState<{
    matchedTotal: number;
    totalMembers: number;
    hasMore: boolean;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // 정렬 — 가입순(joined) · 접속일순(active) · ㄱㄴㄷ순(name) / 오름↑·내림↓ (활성 기준을 다시 누르면 방향 전환)
  const [sort, setSort] = useState<QuickMemberSort>("joined");
  const [dir, setDir] = useState<QuickSortDir>("desc");
  // 국가 필터 — 전체(all) · KR · SG · MY · PH (검색어·정렬과 함께 걸린다)
  const [country, setCountry] = useState<QuickMemberCountryFilter>("all");
  /** 국가별 전체 회원 수 — 칩 라벨 숫자 (서버 countryCounts) */
  const [countryCounts, setCountryCounts] = useState<QuickCountryCounts | null>(null);
  // 가민 연동자만 보기 — 켜면 검색어·국가 필터·정렬과 함께 조합된다(서버 필터)
  const [garminOnly, setGarminOnly] = useState(false);
  /** 가민 연동 회원 수 — 필터 칩 라벨 숫자 (서버 garminCount · 전체 기준) */
  const [garminCount, setGarminCount] = useState<number | null>(null);
  const changeSort = useCallback(
    (next: QuickMemberSort) => {
      if (next === sort) {
        setDir((prev) => (prev === "asc" ? "desc" : "asc"));
      } else {
        setSort(next);
        setDir(quickSortDefaultDir(next));
      }
    },
    [sort],
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // 회원 상세
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [detail, setDetail] = useState<QuickMemberDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pendingSource, setPendingSource] = useState<QuickPendingPerson | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<MemberFormState | null>(null);
  // 개인 카드(MY CARD) 모달 — 회원 상세의 [개인 카드] 버튼으로 연다
  const [cardMember, setCardMember] = useState<{ id: string; name: string; avatarUrl: string | null } | null>(null);
  // 크루 카드(CrewIntroModal) 모달 — 회원 상세의 [크루 카드] 버튼으로 연다 · 소속 크루가 2개 이상이면 칩으로 전환
  const [crewCard, setCrewCard] = useState<CrewCardView | null>(null);
  const crewCardReqRef = useRef(0);
  // 판매자(셀러) 지정/해제 — 회원 상세 안의 판매자 섹션에서 호출
  const [sellerBusy, setSellerBusy] = useState(false);
  // 계정 삭제(2단계 확인) — 회원 상세 맨 아래 위험 구역
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [deleteConfirming, setDeleteConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 토스트
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((text: string, tone: ToastState["tone"] = "ok") => {
    toastSeqRef.current += 1;
    setToast({ seq: toastSeqRef.current, tone, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);
  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // 모달(dialog) 열림 동안 배경 스크롤 잠금 + ESC 닫기 — embedded(드로어 안)에서는 드로어가 스크롤·ESC 를 관리
  useEffect(() => {
    if (embedded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      // 크루 카드 모달이 위에 떠 있으면 ESC 는 크루 카드만 닫는다
      if (e.key === "Escape" && !crewCard) onClose?.();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [embedded, onClose, crewCard]);

  const loadPending = useCallback(
    async (silent = false) => {
      setPendingError(null);
      if (silent) setPendingRefreshing(true);
      try {
        const data = await apiJson("/api/admin/quick-access/pending");
        const people = (data.people as QuickPendingPerson[] | undefined) ?? [];
        const crews = (data.crews as QuickPendingCrew[] | undefined) ?? [];
        const summary = (data.summary as QuickSummary | undefined) ?? EMPTY_QUICK_SUMMARY;
        setPending({ people, crews, summary });
        onSummaryRef.current?.(summary);
      } catch (error) {
        setPendingError(error instanceof Error ? error.message : "가입 대기 목록을 불러오지 못했습니다.");
      } finally {
        setPendingRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  // 회원 검색 (250ms 디바운스) — 상세를 보고 있지 않을 때만. 빈 검색어면 전체(기본 200명), 정렬은 서버에서 한다
  useEffect(() => {
    if (tab !== "members" || selectedMemberId) return;
    let cancelled = false;
    const q = query.trim();
    setSearching(true);
    setLoadingMore(false);
    const timer = window.setTimeout(
      async () => {
        try {
          const data = await apiJson(
            `/api/admin/quick-access/members?q=${encodeURIComponent(q)}&offset=0&sort=${sort}&dir=${dir}&country=${country}&garmin=${garminOnly ? "1" : "0"}`,
          );
          if (cancelled) return;
          const list = (data.members as QuickMemberOption[] | undefined) ?? [];
          setResults(list);
          setResultQuery(typeof data.query === "string" ? data.query : q);
          setCountryCounts(data.countryCounts ? normalizeQuickCountryCounts(data.countryCounts) : null);
          if (typeof data.garminCount === "number") setGarminCount(Math.max(0, Math.trunc(data.garminCount)));
          setResultMeta({
            matchedTotal: typeof data.matchedTotal === "number" ? data.matchedTotal : list.length,
            totalMembers: typeof data.totalMembers === "number" ? data.totalMembers : list.length,
            hasMore: Boolean(data.hasMore),
          });
        } catch (error) {
          if (cancelled) return;
          setResults([]);
          setResultMeta(null);
          showToast(error instanceof Error ? error.message : "회원 검색에 실패했습니다.", "err");
        } finally {
          if (!cancelled) setSearching(false);
        }
      },
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, query, selectedMemberId, sort, dir, country, garminOnly, showToast]);

  // 「더 보기」 — 200명을 넘길 때만 다음 페이지를 이어 붙인다
  const loadMoreMembers = useCallback(async () => {
    if (loadingMore || searching || !results) return;
    const q = query.trim();
    setLoadingMore(true);
    try {
      const data = await apiJson(
        `/api/admin/quick-access/members?q=${encodeURIComponent(q)}&offset=${results.length}&sort=${sort}&dir=${dir}&country=${country}&garmin=${garminOnly ? "1" : "0"}`,
      );
      const more = (data.members as QuickMemberOption[] | undefined) ?? [];
      if (data.countryCounts) setCountryCounts(normalizeQuickCountryCounts(data.countryCounts));
      if (typeof data.garminCount === "number") setGarminCount(Math.max(0, Math.trunc(data.garminCount)));
      setResults((prev) => {
        const base = prev ?? [];
        const seen = new Set(base.map((m) => m.id));
        return [...base, ...more.filter((m) => !seen.has(m.id))];
      });
      setResultMeta((prev) => ({
        matchedTotal: typeof data.matchedTotal === "number" ? data.matchedTotal : (prev?.matchedTotal ?? 0),
        totalMembers: typeof data.totalMembers === "number" ? data.totalMembers : (prev?.totalMembers ?? 0),
        hasMore: Boolean(data.hasMore),
      }));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "회원을 더 불러오지 못했습니다.", "err");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, searching, results, query, sort, dir, country, garminOnly, showToast]);

  const people = pending?.people ?? [];
  const crews = pending?.crews ?? [];
  const pendingCount = pending?.summary.pendingCount ?? 0;
  // 전체 회원 수 — API 응답(resultMeta) 우선, 없으면 상위(드로어 배지)가 넘긴 값
  const totalCount = resultMeta?.totalMembers ?? (typeof totalMembers === "number" ? totalMembers : (results?.length ?? 0));
  const sortSummary = quickSortSummaryLabel({ sort, dir });
  const searchSummary = buildQuickMemberSummaryText({
    query,
    resultQuery,
    matchedTotal: resultMeta?.matchedTotal ?? results?.length ?? 0,
    totalMembers: totalCount,
    country,
    sortSummary,
    garminOnly,
  });

  async function processPending(person: QuickPendingPerson, action: "approve" | "reject") {
    const key = `${person.kind}:${person.id}`;
    setBusyKey(key);
    try {
      await apiJson("/api/crew/join-requests", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ action, kind: person.kind, id: person.id, crewId: person.crewId }),
      });
      showToast(
        action === "approve"
          ? `${person.name} 님의 ${person.crewName} 가입을 승인했습니다.`
          : `${person.name} 님의 ${person.crewName} 가입 신청을 거절했습니다.`,
        action === "approve" ? "ok" : "info",
      );
      setConfirmRejectKey(null);
      setPending((prev) =>
        prev
          ? {
              ...prev,
              people: prev.people.filter((p) => !(p.kind === person.kind && p.id === person.id)),
              summary: buildQuickSummary(
                prev.summary.pendingMemberCount - (person.kind === "member" ? 1 : 0),
                prev.summary.pendingApplicationCount - (person.kind === "application" ? 1 : 0),
                prev.summary.pendingCrewCount,
              ),
            }
          : prev,
      );
      // 상세에서 올라온 가입 대기라면 — 승인/거절 후 배너를 내리고 상세·수정 폼을 다시 읽는다
      if (pendingSource && pendingSource.kind === person.kind && pendingSource.id === person.id) {
        setPendingSource(null);
        try {
          await reloadDetail(person.memberId, true);
        } catch {
          // 상세 재조회 실패는 승인·거절 결과에 영향 없음 — 다음 열람 때 다시 읽힌다
        }
      }
      void loadPending(true);
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "처리 중 오류가 발생했습니다.", "err");
    } finally {
      setBusyKey(null);
    }
  }

  async function approveCrew(crew: QuickPendingCrew) {
    setBusyKey(`crew:${crew.id}`);
    try {
      await apiJson("/api/admin/crews", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ crewId: crew.id, approvalStatus: "approved" }),
      });
      showToast(`'${crew.name}' 크루 개설을 승인했습니다.`, "ok");
      setPending((prev) =>
        prev
          ? {
              ...prev,
              crews: prev.crews.filter((c) => c.id !== crew.id),
              summary: buildQuickSummary(
                prev.summary.pendingMemberCount,
                prev.summary.pendingApplicationCount,
                Math.max(0, prev.summary.pendingCrewCount - 1),
              ),
            }
          : prev,
      );
      void loadPending(true);
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "개설 승인 중 오류가 발생했습니다.", "err");
    } finally {
      setBusyKey(null);
    }
  }

  async function reloadDetail(memberId: string, resetForm: boolean) {
    const data = await apiJson(`/api/admin/quick-access/members/${memberId}`);
    const next = data.detail as QuickMemberDetail | undefined;
    if (typeof data.viewerId === "string") setViewerId(data.viewerId);
    if (next) {
      setDetail(next);
      if (resetForm) setForm(buildMemberForm(next));
    }
    return next ?? null;
  }

  const openMemberDetail = useCallback(
    async (memberId: string, source: QuickPendingPerson | null) => {
      setTab("members");
      setSelectedMemberId(memberId);
      setPendingSource(source);
      setDetail(null);
      setEditing(false);
      setForm(null);
      setConfirmRejectKey(null);
      setDeleteConfirming(false);
      setDetailLoading(true);
      setCardMember(null);
      setCrewCard(null);
      crewCardReqRef.current += 1;
      try {
        const data = await apiJson(`/api/admin/quick-access/members/${memberId}`);
        const next = data.detail as QuickMemberDetail | undefined;
        if (typeof data.viewerId === "string") setViewerId(data.viewerId);
        if (!next) {
          showToast("회원 정보를 찾을 수 없습니다.", "err");
          setSelectedMemberId(null);
          setPendingSource(null);
          return;
        }
        setDetail(next);
        setForm(buildMemberForm(next));
      } catch (error) {
        showToast(error instanceof Error ? error.message : "회원 정보를 불러오지 못했습니다.", "err");
        setSelectedMemberId(null);
        setPendingSource(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [showToast, embedded, onTabChange],
  );

  async function handleSave(event?: FormEvent) {
    event?.preventDefault();
    if (!detail || !form || saving) return;
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      showToast("이름을 입력해 주세요.", "err");
      return;
    }
    setSaving(true);
    try {
      const data = await apiJson(`/api/admin/quick-access/members/${detail.member.id}`, {
        method: "PATCH",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          name: trimmedName,
          phone: form.phone,
          email: form.email,
          address: form.address,
          bio: form.bio,
          pb5k: form.pb5k,
          pb10k: form.pb10k,
          pbHalf: form.pbHalf,
          pbFull: form.pbFull,
          crewRole: form.crewRole,
          joinStatus: form.joinStatus,
        }),
      });
      const next = data.detail as QuickMemberDetail | undefined;
      if (next) {
        setDetail(next);
        setForm(buildMemberForm(next));
      }
      setEditing(false);
      showToast("회원 정보가 저장되었습니다.", "ok");
      setResults((prev) =>
        prev
          ? prev.map((row) =>
              row.id === detail.member.id
                ? {
                    ...row,
                    name: trimmedName,
                    email: form.email.trim().toLowerCase() || null,
                    crewRole: form.crewRole,
                    joinStatus: form.joinStatus,
                  }
                : row,
            )
          : prev,
      );
      void loadPending(true);
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "저장 중 오류가 발생했습니다.", "err");
    } finally {
      setSaving(false);
    }
  }

  /* ── 계정 삭제(2단계 확인) — DELETE /api/admin/quick-access/members/:id ── */
  async function handleDeleteMember() {
    if (!detail || deleting) return;
    const target = detail.member;
    setDeleting(true);
    try {
      await apiJson(`/api/admin/quick-access/members/${target.id}`, { method: "DELETE" });
      // 목록에서 즉시 제거 + 총회원 카운트 1 감소 + 상세 닫기
      setResults((prev) => (prev ? prev.filter((row) => row.id !== target.id) : prev));
      setResultMeta((prev) =>
        prev
          ? {
              matchedTotal: Math.max(0, prev.matchedTotal - 1),
              totalMembers: Math.max(0, prev.totalMembers - 1),
              hasMore: prev.hasMore,
            }
          : prev,
      );
      setCountryCounts((prev) =>
        prev
          ? { ...prev, [target.country]: Math.max(0, prev[target.country] - 1) }
          : prev,
      );
      if (detail.garmin.connected) setGarminCount((prev) => (prev == null ? prev : Math.max(0, prev - 1)));
      setSelectedMemberId(null);
      setDetail(null);
      setPendingSource(null);
      setEditing(false);
      setForm(null);
      setConfirmRejectKey(null);
      setDeleteConfirming(false);
      setCardMember(null);
      setCrewCard(null);
      crewCardReqRef.current += 1;
      showToast(`‘${target.name}’ 회원 계정을 삭제했습니다.`, "ok");
      void loadPending(true);
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      setDeleteConfirming(false);
      showToast(error instanceof Error ? error.message : "계정을 삭제하지 못했습니다.", "err");
    } finally {
      setDeleting(false);
    }
  }

  function closeDetail() {
    const backToPending = Boolean(pendingSource);
    setSelectedMemberId(null);
    setDetail(null);
    setPendingSource(null);
    setEditing(false);
    setForm(null);
    setConfirmRejectKey(null);
    setDeleteConfirming(false);
    setCardMember(null);
    setCrewCard(null);
    crewCardReqRef.current += 1;
    if (backToPending) {
      setTab("pending");
      void loadPending(true);
    }
  }

  /* ── 판매자(셀러) 지정/해제 — /api/admin/sellers (플랫폼 관리자 전용) ── */
  async function assignSellerForDetail(memberId: string, storeName: string) {
    setSellerBusy(true);
    try {
      await apiJson("/api/admin/sellers", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ action: "assign", memberId, storeName }),
      });
      await reloadDetail(memberId, false);
      showToast(`‘${storeName}’ — 판매자로 지정했어요.`, "ok");
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "판매자 지정에 실패했습니다.", "err");
    } finally {
      setSellerBusy(false);
    }
  }

  async function updateSellerForDetail(sellerId: string, patch: Record<string, unknown>, okText: string) {
    if (!selectedMemberId) return;
    setSellerBusy(true);
    try {
      await apiJson("/api/admin/sellers", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ action: "update", sellerId, ...patch }),
      });
      await reloadDetail(selectedMemberId, false);
      showToast(okText, "ok");
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "판매자 정보를 저장하지 못했습니다.", "err");
    } finally {
      setSellerBusy(false);
    }
  }

  async function removeSellerForDetail(sellerId: string, storeName: string) {
    if (!selectedMemberId) return;
    setSellerBusy(true);
    try {
      await apiJson("/api/admin/sellers", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ action: "remove", sellerId }),
      });
      await reloadDetail(selectedMemberId, false);
      showToast(`‘${storeName}’ 판매자 지정을 해제했어요.`, "ok");
      onChangedRef.current?.();
      router.refresh();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "판매자 해제에 실패했습니다.", "err");
    } finally {
      setSellerBusy(false);
    }
  }

  function goTab(next: QuickTab) {
    if (next === tab) return;
    setSelectedMemberId(null);
    setDetail(null);
    setPendingSource(null);
    setEditing(false);
    setForm(null);
    setConfirmRejectKey(null);
    setDeleteConfirming(false);
    setCardMember(null);
    setCrewCard(null);
    crewCardReqRef.current += 1;
    setTab(next);
    if (next === "pending") void loadPending(true);
  }

  /* ── 크루 카드(광장 CrewIntroModal) — /api/admin/quick-access/crews/:id/card ── */
  const fetchCrewCard = useCallback(async (crewId: string) => {
    const seq = crewCardReqRef.current + 1;
    crewCardReqRef.current = seq;
    setCrewCard((prev) => (prev ? { ...prev, activeCrewId: crewId, loading: true, error: null } : prev));
    try {
      const data = await apiJson(`/api/admin/quick-access/crews/${encodeURIComponent(crewId)}/card`);
      if (crewCardReqRef.current !== seq) return;
      const entry = (data.entry as CrewDirectoryEntry | undefined) ?? null;
      if (!entry) throw new Error("크루 카드를 불러오지 못했습니다.");
      setCrewCard((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: null,
              entry,
              seasonName: typeof data.seasonName === "string" ? data.seasonName : null,
              seasonCrewCount: typeof data.seasonCrewCount === "number" ? data.seasonCrewCount : 0,
              windowDays: typeof data.windowDays === "number" ? data.windowDays : 28,
            }
          : prev,
      );
    } catch (error) {
      if (crewCardReqRef.current !== seq) return;
      setCrewCard((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              entry: null,
              error: error instanceof Error ? error.message : "크루 카드를 불러오지 못했습니다.",
            }
          : prev,
      );
    }
  }, []);

  const openCrewCard = useCallback(
    (memberName: string, memberships: QuickMemberDetail["memberships"]) => {
      const options = buildQuickCrewCardOptions(memberships);
      if (options.length === 0) return;
      setCrewCard({
        memberName,
        options,
        activeCrewId: options[0].crewId,
        loading: true,
        error: null,
        entry: null,
        seasonName: null,
        seasonCrewCount: 0,
        windowDays: 28,
      });
      void fetchCrewCard(options[0].crewId);
    },
    [fetchCrewCard],
  );

  const sourceKey = pendingSource ? `${pendingSource.kind}:${pendingSource.id}` : null;

  // 본문(가입 대기 / 회원 상세 / 회원 검색) — 모달과 드로어(embedded)가 똑같이 쓴다
  const bodyContent = tab === "pending" ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11.5px] font-semibold text-slate-500">
                  승인 대기 <strong className="text-slate-900">{pendingCount}명</strong>
                  {pending && crews.length > 0 ? (
                    <>
                      {" "}
                      · 개설 대기 크루 <strong className="text-amber-700">{crews.length}개</strong>
                    </>
                  ) : null}
                  {pending && people.length > 0 ? <> · 승인하면 바로 크루에 합류합니다.</> : null}
                </p>
                <button
                  type="button"
                  onClick={() => void loadPending(true)}
                  disabled={pendingRefreshing}
                  data-testid="admin-quick-refresh"
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-slate-600 transition hover:bg-sky-50 hover:text-blue-700 disabled:opacity-50"
                >
                  {pendingRefreshing ? <Spinner className="h-3 w-3" /> : <IconRefresh className="h-3.5 w-3.5" />}
                  새로고침
                </button>
              </div>

              {pendingError ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-6 text-center text-[12.5px] font-semibold text-red-600">
                  {pendingError}
                </div>
              ) : pending === null ? (
                <div className="flex items-center justify-center gap-2 py-12 text-[12px] font-semibold text-slate-400">
                  <Spinner className="h-4 w-4" /> 가입 대기 목록을 불러오는 중…
                </div>
              ) : people.length === 0 && crews.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-sky-200 bg-white/70 py-12 text-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-[15px]">✓</span>
                  <p className="text-[13px] font-extrabold text-slate-800">가입 대기 중인 신청이 없습니다.</p>
                  <p className="text-[11.5px] text-slate-500">새 가입 신청이 들어오면 좌상단 배지에 표시됩니다.</p>
                </div>
              ) : (
                <>
                  {people.length > 0 ? (
                    <div className="space-y-2.5" data-testid="admin-quick-pending-list">
                      {people.map((p) => {
                        const key = `${p.kind}:${p.id}`;
                        const busy = busyKey === key;
                        const confirming = confirmRejectKey === key;
                        return (
                          <div
                            key={key}
                            data-testid={`admin-quick-pending-row-${p.kind}-${p.id}`}
                            className="rounded-2xl border border-sky-100 bg-white p-3 shadow-[0_10px_26px_-24px_rgba(37,99,235,0.6)] sm:p-4"
                          >
                            <div
                              className={
                                embedded
                                  ? "flex flex-col gap-2.5"
                                  : "flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between"
                              }
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[15px] font-extrabold text-slate-900">{p.name}</span>
                                  <SignupMethodBadges methods={p.signupMethods} />
                                  <span
                                    data-testid={`admin-quick-pending-country-${p.kind}-${p.id}`}
                                    data-country={p.country}
                                    title={quickCountryDetailLabel(p.country)}
                                    className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] leading-4 font-bold ${
                                      p.country === "KR" ? "bg-slate-100 text-slate-600" : "bg-teal-50 text-teal-700"
                                    }`}
                                  >
                                    {quickCountryBadgeLabel(p.country)}
                                  </span>
                                  <GarminBadge
                                    connected={p.garminConnected}
                                    testId={`admin-quick-pending-garmin-${p.kind}-${p.id}`}
                                  />
                                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700">
                                    {QUICK_PENDING_KIND_LABEL[p.kind]}
                                  </span>
                                  <span
                                    className="rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                                    style={{ background: `${p.crewColor}1f`, color: p.crewColor }}
                                  >
                                    {p.crewName}
                                  </span>
                                  {p.fromCrewName ? (
                                    <span className="text-[10.5px] font-semibold text-slate-400">
                                      현재 {p.fromCrewName} 소속
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-[11.5px] break-all text-slate-500">
                                  {formatQuickPendingIdentity(p)}
                                </p>
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-slate-600">
                                  <span>📞 {formatQuickPhone(p.phone) || "연락처 없음"}</span>
                                  <span className="tabular-nums">신청 {formatKstDateTime(p.createdAt)}</span>
                                  <span className="font-bold text-amber-700">승인 대기</span>
                                </div>
                                {p.message ? (
                                  <p className="rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11.5px] text-slate-600">
                                    “{p.message}”
                                  </p>
                                ) : null}
                              </div>
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void processPending(p, "approve")}
                                  data-testid={`admin-quick-approve-${p.kind}-${p.id}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                                >
                                  {busy ? <Spinner className="h-3 w-3" /> : <span aria-hidden="true">✓</span>}
                                  가입 승인
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void openMemberDetail(p.memberId, p)}
                                  data-testid={`admin-quick-open-${p.kind}-${p.id}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition hover:bg-sky-50 hover:text-blue-700 disabled:opacity-50"
                                >
                                  <IconPencil className="h-3.5 w-3.5" />
                                  정보 보기/수정
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmRejectKey(key)}
                                  data-testid={`admin-quick-reject-${p.kind}-${p.id}`}
                                  className="inline-flex items-center rounded-lg px-2.5 py-1.5 text-[12px] font-bold text-red-500 transition hover:bg-red-50 disabled:opacity-50"
                                >
                                  거절
                                </button>
                              </div>
                            </div>

                            {confirming ? (
                              <div
                                data-testid={`admin-quick-reject-strip-${p.kind}-${p.id}`}
                                className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700"
                              >
                                <p>
                                  정말 거절할까요? <b className="font-extrabold">{p.name}</b> 님의{" "}
                                  <b className="font-extrabold">{p.crewName}</b> 가입 신청을 거절 처리합니다.
                                </p>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void processPending(p, "reject")}
                                    data-testid={`admin-quick-reject-confirm-${p.kind}-${p.id}`}
                                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-extrabold text-white transition hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {busy ? <Spinner className="h-3 w-3" /> : null}
                                    거절 확정
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmRejectKey(null)}
                                    data-testid={`admin-quick-reject-cancel-${p.kind}-${p.id}`}
                                    className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition hover:bg-red-50"
                                  >
                                    취소
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {crews.length > 0 ? (
                    <div className="space-y-2" data-testid="admin-quick-pending-crews">
                      <p className="pt-1 text-[11.5px] font-extrabold text-amber-700">
                        개설 승인 대기 크루 {crews.length}개
                      </p>
                      {crews.map((c) => {
                        const busy = busyKey === `crew:${c.id}`;
                        return (
                          <div
                            key={c.id}
                            data-testid={`admin-quick-pending-crew-${c.id}`}
                            className="rounded-2xl border border-amber-200/80 bg-white p-3 sm:p-4"
                          >
                            <div
                              className={
                                embedded
                                  ? "flex flex-col gap-2"
                                  : "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                              }
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[14px] font-extrabold text-slate-900">{c.name}</span>
                                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-700">
                                    개설 승인 대기
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11.5px] text-slate-500">
                                  {c.region}
                                  {c.regionCity ? ` ${c.regionCity}` : ""}
                                  {c.mainSpot ? ` · ${c.mainSpot}` : ""} · 크루장 {c.ownerName ?? "-"} · 승인 크루원{" "}
                                  {c.memberCount}명 · 신청 {formatKstDateTime(c.createdAt)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void approveCrew(c)}
                                  data-testid={`admin-quick-crew-approve-${c.id}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] font-extrabold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
                                >
                                  {busy ? <Spinner className="h-3 w-3" /> : <span aria-hidden="true">✓</span>}
                                  개설 승인
                                </button>
                                <Link
                                  href="/admin"
                                  onClick={() => onClose?.()}
                                  className="inline-flex items-center rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-slate-500 hover:bg-sky-50"
                                >
                                  관리 페이지
                                </Link>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : selectedMemberId ? (
            <MemberDetailPanel
              embedded={embedded}
              loading={detailLoading}
              detail={detail}
              pendingSource={pendingSource}
              pendingBusy={busyKey === sourceKey}
              confirmingReject={confirmRejectKey === sourceKey}
              editing={editing}
              saving={saving}
              form={form}
              sellerBusy={sellerBusy}
              selfMemberId={viewerId}
              deleteBusy={deleting}
              deleteConfirming={deleteConfirming}
              onBack={closeDetail}
              onCloseDialog={() => onClose?.()}
              onOpenCard={(m) => setCardMember({ id: m.id, name: m.name, avatarUrl: m.avatarUrl })}
              onOpenCrewCard={() => {
                if (detail) openCrewCard(detail.member.name, detail.memberships);
              }}
              onAssignSeller={(memberId, storeName) => void assignSellerForDetail(memberId, storeName)}
              onUpdateSeller={(sellerId, patch, okText) => void updateSellerForDetail(sellerId, patch, okText)}
              onRemoveSeller={(sellerId, storeName) => void removeSellerForDetail(sellerId, storeName)}
              onRequestDelete={() => setDeleteConfirming(true)}
              onCancelDelete={() => setDeleteConfirming(false)}
              onConfirmDelete={() => void handleDeleteMember()}
              onStartEdit={() => setEditing(true)}
              onCancelEdit={() => {
                setEditing(false);
                if (detail) setForm(buildMemberForm(detail));
              }}
              onChangeForm={(patch) => setForm((prev) => (prev ? { ...prev, ...patch } : prev))}
              onSave={handleSave}
              onApprovePending={() => {
                if (pendingSource) void processPending(pendingSource, "approve");
              }}
              onRequestReject={() => {
                if (sourceKey) setConfirmRejectKey(sourceKey);
              }}
              onConfirmReject={() => {
                if (pendingSource) void processPending(pendingSource, "reject");
              }}
              onCancelReject={() => setConfirmRejectKey(null)}
            />
          ) : (
            <div className="space-y-3">
              <div className="relative">
                <IconSearch className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="이름 · 아이디 · 이메일 · 전화번호 · 크루명으로 검색"
                  aria-label="회원 검색"
                  data-testid="admin-quick-search-input"
                  className="field !py-2.5 pr-9 !pl-9 !text-[13px]"
                />
                {searching ? (
                  <span className="absolute top-1/2 right-3 -translate-y-1/2 text-blue-500">
                    <Spinner className="h-4 w-4" />
                  </span>
                ) : null}
              </div>
              {/* 국가별 전환 칩 — 전체 · 🇰🇷 KR · 🇸🇬 SG · 🇲🇾 MY · 🇵🇭 PH (390px 가로 스크롤, 선택 시 파란 강조) */}
              <div
                role="group"
                aria-label="국가별 회원 필터"
                data-testid="admin-quick-country-bar"
                className="no-scrollbar -mx-0.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 pb-0.5"
              >
                <button
                  type="button"
                  onClick={() => setCountry("all")}
                  aria-pressed={country === "all"}
                  data-testid="admin-quick-country-all"
                  className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 text-[11px] font-extrabold whitespace-nowrap transition-colors ${
                    country === "all"
                      ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
                  }`}
                >
                  전체
                  <span className="tabular-nums" data-testid="admin-quick-country-count-all">
                    {resultMeta ? totalCount : "…"}
                  </span>
                </button>
                {QUICK_COUNTRY_CODES.map((code) => {
                  const active = country === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCountry(code)}
                      aria-pressed={active}
                      data-testid={`admin-quick-country-${code}`}
                      className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 text-[11px] font-extrabold whitespace-nowrap transition-colors ${
                        active
                          ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                          : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
                      }`}
                    >
                      {quickCountryChipLabel(code)}
                      <span className="tabular-nums" data-testid={`admin-quick-country-count-${code}`}>
                        {countryCounts ? countryCounts[code] : "…"}
                      </span>
                    </button>
                  );
                })}
              </div>
              {/* 가민 연동 필터 — 누르면 가민 연동자만 모아 본다 (검색어·국가 필터·정렬과 조합) */}
              <div
                role="group"
                aria-label="가민 연동 필터"
                data-testid="admin-quick-garmin-bar"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => setGarminOnly((prev) => !prev)}
                  aria-pressed={garminOnly}
                  data-testid="admin-quick-garmin-filter"
                  title="가민 연동 회원만 보기 (다시 누르면 전체)"
                  className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 text-[11px] font-extrabold whitespace-nowrap transition-colors ${
                    garminOnly
                      ? "border-[#007CC3] bg-[#007CC3] text-white shadow-sm"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-[#e6f4fb] hover:text-[#007CC3]"
                  }`}
                >
                  <GarminIcon size={12} tone={garminOnly ? "inverse" : "brand"} />
                  <span className="tabular-nums" data-testid="admin-quick-garmin-count">
                    {quickGarminChipLabel(garminCount)}
                  </span>
                </button>
                <span className="text-[11px] font-semibold text-slate-400" data-testid="admin-quick-garmin-hint">
                  {garminOnly ? "가민 연동자만 보는 중" : "연동자만 보기"}
                </span>
              </div>
              {/* 정렬 토글 — 가입순 · 접속일순 · ㄱㄴㄷ순, 활성 기준을 다시 누르면 오름↑/내림↓ 전환 */}
              <div
                role="group"
                aria-label="회원 정렬"
                data-testid="admin-quick-sort-bar"
                className="flex items-center gap-1.5"
              >
                {(Object.keys(QUICK_MEMBER_SORT_LABEL) as QuickMemberSort[]).map((key) => {
                  const active = sort === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => changeSort(key)}
                      aria-pressed={active}
                      data-testid={`admin-quick-sort-${key}`}
                      data-dir={active ? dir : ""}
                      className={`inline-flex h-7 flex-1 items-center justify-center gap-0.5 rounded-full border px-2 text-[11px] font-extrabold whitespace-nowrap transition-colors sm:flex-none ${
                        active
                          ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                          : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
                      }`}
                    >
                      {QUICK_MEMBER_SORT_LABEL[key]}
                      {active ? (
                        <span aria-label={dir === "asc" ? "오름차순" : "내림차순"} className="text-[11px] leading-none">
                          {dir === "asc" ? "↑" : "↓"}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] font-semibold text-slate-500" data-testid="admin-quick-search-summary">
                {searchSummary}
              </p>
              {results === null ? (
                <div className="flex items-center justify-center gap-2 py-12 text-[12px] font-semibold text-slate-400">
                  <Spinner className="h-4 w-4" /> 회원을 불러오는 중…
                </div>
              ) : results.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-sky-200 bg-white/70 py-10 text-center text-[12.5px] font-semibold text-slate-500">
                  검색 결과가 없습니다.
                </div>
              ) : (
                <>
                <ul
                  data-testid="admin-quick-member-list"
                  className="divide-y divide-sky-100 overflow-hidden rounded-2xl border border-sky-100 bg-white"
                >
                  {results.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => void openMemberDetail(m.id, null)}
                        data-testid={`admin-quick-member-row-${m.id}`}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-sky-50"
                      >
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13.5px] font-extrabold text-slate-900">{m.name}</span>
                            <SignupMethodBadges methods={m.signupMethods} />
                            <span
                              data-testid={`admin-quick-member-country-${m.id}`}
                              data-country={m.country}
                              title={quickCountryDetailLabel(m.country)}
                              className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] leading-4 font-bold ${
                                m.country === "KR" ? "bg-slate-100 text-slate-600" : "bg-teal-50 text-teal-700"
                              }`}
                            >
                              {quickCountryBadgeLabel(m.country)}
                            </span>
                            <GarminBadge
                              connected={m.garminConnected}
                              testId={`admin-quick-member-garmin-${m.id}`}
                            />
                            <span
                              className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                              style={{ background: `${m.crewColor}1f`, color: m.crewColor }}
                            >
                              {m.crewName}
                            </span>
                            {m.crewRole !== "member" ? (
                              <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                                {quickCrewRoleLabel(m.crewRole)}
                              </span>
                            ) : null}
                            {m.joinStatus !== "approved" ? (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                  m.joinStatus === "pending"
                                    ? "bg-amber-50 text-amber-700"
                                    : "bg-red-50 text-red-600"
                                }`}
                              >
                                {quickJoinStatusLabel(m.joinStatus)}
                              </span>
                            ) : null}
                            {m.platformRole === "admin" ? (
                              <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                총관리자
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                            {m.username ? `@${m.username}` : "아이디 없음"} ·{" "}
                            {formatQuickPhone(m.phone) || "연락처 없음"} · 가입{" "}
                            {formatKstDateTime(m.createdAt).slice(0, 10)}
                          </span>
                          <span
                            className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-slate-500"
                            data-testid={`admin-quick-member-last-active-${m.id}`}
                          >
                            <span aria-hidden="true">🕒</span>
                            <span className="shrink-0">최근 접속</span>{" "}
                            <span className={m.lastActiveAt ? "truncate text-blue-700" : "truncate text-slate-400"}>
                              {formatQuickLastActive(m.lastActiveAt)}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 text-[15px] font-bold text-slate-300" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {resultMeta?.hasMore ? (
                  <button
                    type="button"
                    onClick={() => void loadMoreMembers()}
                    disabled={loadingMore || searching}
                    data-testid="admin-quick-load-more"
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-[12px] font-extrabold text-blue-700 transition hover:bg-sky-50 disabled:opacity-60"
                  >
                    {loadingMore ? <Spinner className="h-3.5 w-3.5" /> : null}
                    더 보기 ({results.length} / {resultMeta.matchedTotal}명)
                  </button>
                ) : null}
                </>
              )}
            </div>
  );

  const toastEl = toast ? (
    <div
      key={toast.seq}
      role="status"
      data-testid="admin-quick-toast"
      className={`animate-pop pointer-events-none left-1/2 -translate-x-1/2 rounded-2xl px-4 py-2.5 text-center text-[12.5px] font-extrabold text-white shadow-[0_18px_40px_-16px_rgba(15,23,42,0.6)] ${
        embedded
          ? "fixed bottom-5 z-[95] w-[min(92vw,420px)]"
          : "absolute bottom-4 z-10 w-[calc(100%-2rem)] max-w-md"
      } ${toast.tone === "ok" ? "bg-emerald-600" : toast.tone === "err" ? "bg-red-600" : "bg-blue-600"}`}
    >
      {toast.text}
    </div>
  ) : null;

  // embedded — 운영자 콘솔 드로어 안: 모달 껍데기·헤더·탭 없이 본문만
  if (embedded) {
    return (
      <div data-testid="admin-quick-embedded" data-tab={tab} className="space-y-3">
        {bodyContent}
        {toastEl}
        {cardMember ? (
          <MemberProfileModal
            memberId={cardMember.id}
            name={cardMember.name}
            avatarUrl={cardMember.avatarUrl}
            overlayClassName="z-[110]"
            onClose={() => setCardMember(null)}
          />
        ) : null}
        {crewCard ? (
          <AdminCrewCardModal
            view={crewCard}
            onSwitch={(crewId) => void fetchCrewCard(crewId)}
            onClose={() => {
              crewCardReqRef.current += 1;
              setCrewCard(null);
            }}
            onPageNavigate={() => {
              crewCardReqRef.current += 1;
              setCrewCard(null);
              onClose?.();
            }}
          />
        ) : null}
      </div>
    );
  }

  const dialog = (
    <div
      className="fixed inset-0 z-[92] flex items-end justify-center bg-slate-900/45 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="관리자 빠른 메뉴 — 가입 대기 및 회원 조회·수정"
        data-testid="admin-quick-dialog"
        className="animate-pop relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_26px_70px_-22px_rgba(15,23,42,0.6)] sm:max-h-[min(88dvh,860px)] sm:max-w-3xl sm:rounded-3xl"
      >
        {/* 헤더 */}
        <div className="shrink-0 border-b border-sky-100 bg-gradient-to-r from-[#eaf3ff] via-white to-white px-4 pt-4 pb-3 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-[0_8px_18px_-10px_rgba(37,99,235,0.9)]">
                <IconShield className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[14px] leading-tight font-extrabold text-slate-900">관리자 빠른 메뉴</p>
                <p className="text-[10.5px] font-semibold text-slate-500">가입 승인 · 회원 조회/수정</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onClose?.()}
              aria-label="닫기"
              data-testid="admin-quick-close"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 bg-white text-slate-500 transition hover:bg-sky-50 hover:text-blue-700"
            >
              <IconX className="h-4 w-4" />
            </button>
          </div>

          <div role="tablist" aria-label="관리자 빠른 메뉴 탭" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-sky-100/70 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "pending"}
              data-testid="admin-quick-tab-pending"
              onClick={() => goTab("pending")}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-extrabold transition-colors ${
                tab === "pending" ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-white"
              }`}
            >
              <IconUserPlus className="h-3.5 w-3.5" />
              가입 대기
              <span
                className={`rounded-full px-1.5 py-px text-[10.5px] font-extrabold tabular-nums ${
                  tab === "pending"
                    ? "bg-white/25 text-white"
                    : pendingCount > 0
                      ? "bg-blue-600 text-white"
                      : "bg-white text-slate-500"
                }`}
              >
                {pending === null ? "…" : pendingCount}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "members"}
              data-testid="admin-quick-tab-members"
              onClick={() => goTab("members")}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-extrabold transition-colors ${
                tab === "members" ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-white"
              }`}
            >
              <IconSearch className="h-3.5 w-3.5" />
              회원 조회·수정
            </button>
          </div>
        </div>

        {/* 본문 */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f2f7ff] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:p-5">
          {bodyContent}
        </div>

        {/* 토스트 */}
        {toastEl}
      </div>
    </div>
  );

  if (typeof document === "undefined") return dialog;
  return createPortal(
    <>
      {dialog}
      {cardMember ? (
        <MemberProfileModal
          memberId={cardMember.id}
          name={cardMember.name}
          avatarUrl={cardMember.avatarUrl}
          overlayClassName="z-[110]"
          onClose={() => setCardMember(null)}
        />
      ) : null}
      {crewCard ? (
        <AdminCrewCardModal
          view={crewCard}
          onSwitch={(crewId) => void fetchCrewCard(crewId)}
          onClose={() => {
            crewCardReqRef.current += 1;
            setCrewCard(null);
          }}
          onPageNavigate={() => {
            crewCardReqRef.current += 1;
            setCrewCard(null);
            onClose?.();
          }}
        />
      ) : null}
    </>,
    document.body,
  );
}

/* ── 크루 카드 모달 (운영자 콘솔 회원 상세 → [크루 카드]) ─────────────────── */

function AdminCrewCardModal({
  view,
  onSwitch,
  onClose,
  onPageNavigate,
}: {
  view: CrewCardView;
  onSwitch: (crewId: string) => void;
  onClose: () => void;
  /** 「크루 페이지 보기」 — 크루 카드 모달과 운영자 콘솔 드로어를 함께 닫고 이동 */
  onPageNavigate: () => void;
}) {
  const switcher =
    view.options.length > 1
      ? {
          options: view.options.map((o) => ({ id: o.crewId, name: o.crewName, color: o.crewColor })),
          activeId: view.activeCrewId,
          onSelect: (id: string) => onSwitch(id),
        }
      : null;

  if (view.entry && !view.loading) {
    return (
      <CrewIntroModal
        key={view.entry.id}
        entry={view.entry}
        seasonName={view.seasonName}
        seasonCrewCount={view.seasonCrewCount}
        windowDays={view.windowDays}
        hideApply
        overlayClassName="z-[120]"
        switcher={switcher}
        onPageLinkClick={onPageNavigate}
        onClose={onClose}
      />
    );
  }

  if (typeof document === "undefined") return null;
  const active = view.options.find((o) => o.crewId === view.activeCrewId) ?? null;
  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-900/40 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${view.memberName} 님의 크루 카드`}
      data-testid="admin-crew-card-loading"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-pop w-full max-w-md overflow-hidden rounded-3xl border border-blue-200 bg-white shadow-[0_30px_80px_-30px_rgba(37,99,235,0.5)]">
        {switcher ? (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-sky-100 bg-sky-50/95 px-4 py-2.5">
            <span className="text-[10.5px] font-extrabold tracking-wide text-slate-500">🪪 크루 카드</span>
            {switcher.options.map((opt) => {
              const on = opt.id === switcher.activeId;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={on}
                  data-testid={`admin-crew-card-switcher-${opt.id}`}
                  onClick={() => {
                    if (!on) onSwitch(opt.id);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11.5px] font-extrabold transition ${
                    on
                      ? "text-white shadow-sm"
                      : "border border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                  }`}
                  style={on ? { background: opt.color || "#2563eb" } : undefined}
                >
                  {opt.name}
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="flex flex-col items-center justify-center gap-2.5 px-5 py-12 text-center">
          {view.loading ? (
            <>
              <Spinner className="h-5 w-5 text-blue-500" />
              <p className="text-[12.5px] font-bold text-slate-500">
                {active ? `‘${active.crewName}’ 크루 카드를 불러오는 중…` : "크루 카드를 불러오는 중…"}
              </p>
            </>
          ) : (
            <>
              <p className="text-[12.5px] font-bold text-red-600">
                {view.error ?? "크루 카드를 불러오지 못했습니다."}
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  data-testid="admin-crew-card-retry"
                  onClick={() => onSwitch(view.activeCrewId)}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-[12px] font-extrabold text-blue-700 transition hover:bg-blue-50"
                >
                  다시 시도
                </button>
                <button
                  type="button"
                  data-testid="admin-crew-card-close"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition hover:bg-slate-50"
                >
                  닫기
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ── 회원 상세 (+ 인라인 수정 · 가입 대기 배너) ───────────────────────────── */

function MemberDetailPanel({
  embedded,
  loading,
  detail,
  pendingSource,
  pendingBusy,
  confirmingReject,
  editing,
  saving,
  form,
  sellerBusy,
  selfMemberId,
  deleteBusy,
  deleteConfirming,
  onBack,
  onCloseDialog,
  onOpenCard,
  onOpenCrewCard,
  onAssignSeller,
  onUpdateSeller,
  onRemoveSeller,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onStartEdit,
  onCancelEdit,
  onChangeForm,
  onSave,
  onApprovePending,
  onRequestReject,
  onConfirmReject,
  onCancelReject,
}: {
  embedded: boolean;
  loading: boolean;
  detail: QuickMemberDetail | null;
  pendingSource: QuickPendingPerson | null;
  pendingBusy: boolean;
  confirmingReject: boolean;
  editing: boolean;
  saving: boolean;
  form: MemberFormState | null;
  sellerBusy: boolean;
  /** 현재 로그인한 플랫폼 관리자 본인 id — 본인 계정은 삭제할 수 없다 */
  selfMemberId: string | null;
  deleteBusy: boolean;
  deleteConfirming: boolean;
  onBack: () => void;
  onCloseDialog: () => void;
  onOpenCard: (member: QuickMemberDetail["member"]) => void;
  onOpenCrewCard: () => void;
  onAssignSeller: (memberId: string, storeName: string) => void;
  onUpdateSeller: (sellerId: string, patch: Record<string, unknown>, okText: string) => void;
  onRemoveSeller: (sellerId: string, storeName: string) => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onChangeForm: (patch: Partial<MemberFormState>) => void;
  onSave: (event?: FormEvent) => void | Promise<void>;
  onApprovePending: () => void;
  onRequestReject: () => void;
  onConfirmReject: () => void;
  onCancelReject: () => void;
}) {
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-14 text-[12px] font-semibold text-slate-400">
        <Spinner className="h-5 w-5 text-blue-500" />
        회원 정보를 불러오는 중…
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] font-bold text-slate-500 hover:bg-white hover:text-blue-700"
        >
          ← 돌아가기
        </button>
        <div className="rounded-2xl border border-dashed border-sky-200 bg-white/70 py-10 text-center text-[12.5px] font-semibold text-slate-500">
          회원 정보를 불러오지 못했습니다.
        </div>
      </div>
    );
  }

  const m = detail.member;
  const backLabel = pendingSource ? "가입 대기로 돌아가기" : "검색으로 돌아가기";
  const lockRole = m.crewRole === "owner" || m.platformRole === "admin";
  const lockStatus = m.crewRole === "owner" || m.platformRole === "admin";
  // 계정 삭제 가드 — 본인 계정 · 총관리자(platform_admin) 계정은 UI 에서도 막는다(서버에서도 동일 검증)
  const isSelf = Boolean(selfMemberId && selfMemberId === m.id);
  const isProtectedAdmin = m.platformRole === "admin";
  const deleteBlocked = isSelf || isProtectedAdmin;
  const deleteBlockedReason = isSelf ? QUICK_DELETE_SELF_ERROR : QUICK_DELETE_ADMIN_ERROR;
  const isOAuthPhone = isOAuthPlaceholderPhone(m.phone);
  const birthLabel = formatQuickBirth(m.birthDate6, m.genderDigit);
  const pbLabel =
    [
      m.pb5k ? `5K ${m.pb5k}` : null,
      m.pb10k ? `10K ${m.pb10k}` : null,
      m.pbHalf ? `하프 ${m.pbHalf}` : null,
      m.pbFull ? `풀 ${m.pbFull}` : null,
    ]
      .filter(Boolean)
      .join(" · ") || "-";

  return (
    <div className="space-y-3" data-testid="admin-quick-detail">
      {/* 회원 헤더 */}
      <div
        className={
          embedded
            ? "flex flex-col gap-2"
            : "flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
        }
      >
        <div className="flex min-w-0 items-start gap-1.5">
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
            data-testid="admin-quick-back"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white text-[15px] font-bold text-slate-500 transition hover:bg-sky-50 hover:text-blue-700"
          >
            ←
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-[16px] font-extrabold text-slate-900">{m.name}</h3>
              {pendingSource ? (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                  가입 대기
                </span>
              ) : null}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  m.joinStatus === "approved"
                    ? "bg-emerald-50 text-emerald-700"
                    : m.joinStatus === "pending"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-red-50 text-red-600"
                }`}
              >
                {quickJoinStatusLabel(m.joinStatus)}
              </span>
              <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                {quickCrewRoleLabel(m.crewRole)}
              </span>
              {m.platformRole === "admin" ? (
                <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                  총관리자
                </span>
              ) : null}
              <GarminBadge
                connected={detail.garmin.connected}
                size="md"
                testId="admin-quick-detail-garmin-badge"
              />
            </div>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              {[
                m.username ? `@${m.username}` : "아이디 없음",
                detail.age != null ? `만 ${detail.age}세` : null,
                detail.memberships[0]?.crewName ?? "무소속",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <div className="grid shrink-0 grid-cols-2 gap-1.5 pl-9 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:pl-0">
          <button
            type="button"
            onClick={() => onOpenCard(m)}
            data-testid="admin-quick-card-btn"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-[12px] font-extrabold text-emerald-700 transition hover:bg-emerald-50"
          >
            <span aria-hidden="true">🪪</span>
            개인 카드
          </button>
          <button
            type="button"
            onClick={onOpenCrewCard}
            disabled={detail.memberships.length === 0}
            aria-disabled={detail.memberships.length === 0}
            title={
              detail.memberships.length === 0
                ? "소속 크루가 없어 크루 카드를 열 수 없습니다."
                : detail.memberships.length > 1
                  ? `크루 카드 보기 — 소속 크루 ${detail.memberships.length}개 전환 가능`
                  : "크루 카드 보기"
            }
            data-testid="admin-quick-crew-card-btn"
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-[12px] font-extrabold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-white"
          >
            <span aria-hidden="true">🛡️</span>
            크루 카드
            {detail.memberships.length > 1 ? (
              <span
                data-testid="admin-quick-crew-card-count"
                className="rounded-full bg-indigo-600 px-1.5 py-px text-[10px] leading-4 font-extrabold text-white tabular-nums"
              >
                {detail.memberships.length}
              </span>
            ) : null}
          </button>
          {!editing ? (
            <button
              type="button"
              onClick={onStartEdit}
              data-testid="admin-quick-edit-btn"
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-[12px] font-extrabold text-blue-700 transition hover:bg-blue-50"
            >
              <IconPencil className="h-3.5 w-3.5" />
              정보 수정
            </button>
          ) : null}
          <Link
            href="/admin#all-members"
            onClick={onCloseDialog}
            prefetch={false}
            className="inline-flex items-center justify-center rounded-lg px-2 py-1.5 text-[11.5px] font-bold text-slate-500 underline-offset-2 hover:text-blue-700 hover:underline"
          >
            관리 페이지
          </Link>
        </div>
      </div>

      {/* 가입 대기 출처 배너 */}
      {pendingSource ? (
        <div
          data-testid="admin-quick-pending-banner"
          className="rounded-2xl bg-gradient-to-r from-blue-600 to-sky-500 p-3 text-white shadow-[0_16px_36px_-22px_rgba(37,99,235,0.9)] sm:p-3.5"
        >
          <div
            className={
              embedded
                ? "flex flex-col gap-2"
                : "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
            }
          >
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[13px] font-extrabold">
                <IconUserPlus className="h-4 w-4" />
                가입 대기 신청 — {pendingSource.name}
              </p>
              <p className="mt-0.5 text-[11px] text-white/80">
                신청 크루 {pendingSource.crewName} · {QUICK_PENDING_KIND_LABEL[pendingSource.kind]} · 신청{" "}
                {formatKstDateTime(pendingSource.createdAt)}
              </p>
              <p className="mt-0.5 text-[11px] text-white/70">아래 회원 정보를 확인·수정한 뒤 승인하세요.</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={pendingBusy}
                onClick={onApprovePending}
                data-testid="admin-quick-detail-approve"
                className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-[12px] font-extrabold text-blue-700 shadow-sm transition hover:bg-sky-50 disabled:opacity-60"
              >
                {pendingBusy ? <Spinner className="h-3 w-3" /> : <span aria-hidden="true">✓</span>}
                가입 승인
              </button>
              <button
                type="button"
                disabled={pendingBusy}
                onClick={onRequestReject}
                data-testid="admin-quick-detail-reject"
                className="rounded-lg border border-white/40 px-2.5 py-1.5 text-[12px] font-bold text-white transition hover:bg-white/10 disabled:opacity-60"
              >
                거절
              </button>
            </div>
          </div>
          {confirmingReject ? (
            <div
              data-testid="admin-quick-detail-reject-strip"
              className="mt-2 rounded-xl border border-white/30 bg-white/15 px-3 py-2 text-[12px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  정말 거절할까요? <b className="font-extrabold">{pendingSource.name}</b> 님의{" "}
                  <b className="font-extrabold">{pendingSource.crewName}</b> 가입 신청을 거절 처리합니다.
                </p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={pendingBusy}
                    onClick={onConfirmReject}
                    data-testid="admin-quick-detail-reject-confirm"
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-extrabold text-white transition hover:bg-red-700 disabled:opacity-50"
                  >
                    {pendingBusy ? <Spinner className="h-3 w-3" /> : null}
                    거절 확정
                  </button>
                  <button
                    type="button"
                    disabled={pendingBusy}
                    onClick={onCancelReject}
                    data-testid="admin-quick-detail-reject-cancel"
                    className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition hover:bg-sky-50"
                  >
                    취소
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 기본 정보 — 보기 / 인라인 수정 */}
      {editing && form ? (
        <form
          onSubmit={(event) => void onSave(event)}
          data-testid="admin-quick-edit-form"
          className="space-y-3 rounded-2xl border border-blue-200 bg-white p-3.5 shadow-[0_12px_30px_-24px_rgba(37,99,235,0.55)] sm:p-4"
        >
          <div className={embedded ? "grid gap-2.5" : "grid gap-2.5 sm:grid-cols-2"}>
            <FormField label="이름 *" htmlFor="aq-name">
              <input
                id="aq-name"
                value={form.name}
                onChange={(e) => onChangeForm({ name: e.target.value })}
                required
                maxLength={30}
                className="field !py-2 !text-[13px]"
              />
            </FormField>
            <FormField label="전화번호" htmlFor="aq-phone">
              <input
                id="aq-phone"
                value={form.phone}
                onChange={(e) => onChangeForm({ phone: formatPhoneInput(e.target.value) })}
                placeholder={isOAuthPhone ? "소셜 가입 — 연락처 미등록 (입력하면 교체)" : "010-0000-0000"}
                inputMode="tel"
                className="field tabular-nums !py-2 !text-[13px]"
              />
            </FormField>
            <FormField label="이메일" htmlFor="aq-email">
              <input
                id="aq-email"
                type="email"
                value={form.email}
                onChange={(e) => onChangeForm({ email: e.target.value })}
                placeholder="name@example.com"
                className="field !py-2 !text-[13px]"
              />
            </FormField>
            <FormField label="주소" htmlFor="aq-address">
              <input
                id="aq-address"
                value={form.address}
                onChange={(e) => onChangeForm({ address: e.target.value })}
                className="field !py-2 !text-[13px]"
              />
            </FormField>
          </div>

          <div className={embedded ? "grid grid-cols-2 gap-2" : "grid grid-cols-2 gap-2 sm:grid-cols-4"}>
            <FormField label="PB 5K" htmlFor="aq-pb5k">
              <input
                id="aq-pb5k"
                value={form.pb5k}
                onChange={(e) => onChangeForm({ pb5k: e.target.value })}
                className="field !py-2 !text-[13px]"
              />
            </FormField>
            <FormField label="PB 10K" htmlFor="aq-pb10k">
              <input
                id="aq-pb10k"
                value={form.pb10k}
                onChange={(e) => onChangeForm({ pb10k: e.target.value })}
                className="field !py-2 !text-[13px]"
              />
            </FormField>
            <FormField label="PB 하프" htmlFor="aq-pbhalf">
              <input
                id="aq-pbhalf"
                value={form.pbHalf}
                onChange={(e) => onChangeForm({ pbHalf: e.target.value })}
                className="field !py-2 !text-[13px]"
              />
            </FormField>
            <FormField label="PB 풀" htmlFor="aq-pbfull">
              <input
                id="aq-pbfull"
                value={form.pbFull}
                onChange={(e) => onChangeForm({ pbFull: e.target.value })}
                className="field !py-2 !text-[13px]"
              />
            </FormField>
          </div>

          <div className={embedded ? "grid gap-2.5" : "grid gap-2.5 sm:grid-cols-2"}>
            <FormField label="크루 역할" htmlFor="aq-crew-role">
              <select
                id="aq-crew-role"
                value={form.crewRole}
                disabled={lockRole}
                onChange={(e) => onChangeForm({ crewRole: e.target.value })}
                className="field !py-2 !text-[13px] disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="member">크루원</option>
                <option value="manager">운영진</option>
                {m.crewRole === "owner" ? <option value="owner">크루장</option> : null}
              </select>
            </FormField>
            <FormField label="가입 상태" htmlFor="aq-join-status">
              <select
                id="aq-join-status"
                value={form.joinStatus}
                disabled={lockStatus}
                onChange={(e) => onChangeForm({ joinStatus: e.target.value })}
                className="field !py-2 !text-[13px] disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="approved">승인됨</option>
                <option value="pending">승인 대기</option>
                <option value="rejected">거절됨</option>
              </select>
            </FormField>
          </div>
          {lockRole || lockStatus ? (
            <p className="text-[11px] font-semibold text-amber-700">
              {m.platformRole === "admin"
                ? "총관리자 계정은 크루 역할·가입 상태를 바꿀 수 없습니다."
                : "크루장 역할·가입 상태는 기존 회원 관리(크루장 지정)에서만 바꿀 수 있습니다."}
            </p>
          ) : null}

          <FormField label="한 줄 소개 · 운영 메모" htmlFor="aq-bio">
            <textarea
              id="aq-bio"
              rows={3}
              maxLength={300}
              value={form.bio}
              onChange={(e) => onChangeForm({ bio: e.target.value })}
              placeholder="소개 · 운영 메모 (최대 300자)"
              className="field !py-2 !text-[13px]"
            />
          </FormField>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              data-testid="admin-quick-save-btn"
              className="btn-primary !flex-1 !py-2.5 !text-[13px]"
            >
              {saving ? (
                <>
                  <Spinner className="h-3.5 w-3.5" /> 저장 중…
                </>
              ) : (
                "저장"
              )}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onCancelEdit}
              data-testid="admin-quick-edit-cancel"
              className="btn-ghost !flex-1 !py-2.5 !text-[13px]"
            >
              취소
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-2xl border border-sky-100 bg-white p-3.5 sm:p-4" data-testid="admin-quick-detail-info">
          <dl className={embedded ? "grid grid-cols-2 gap-x-3 gap-y-2.5" : "grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3"}>
            <InfoItem label="아이디" value={m.username ? `@${m.username}` : "-"} />
            <InfoItem label="이메일" value={m.email || "-"} />
            <InfoItem label="전화번호" value={formatQuickPhone(m.phone) || "-"} tabular />
            <InfoItem
              label="생년월일 · 나이"
              value={birthLabel ? `${birthLabel}${detail.age != null ? ` · 만 ${detail.age}세` : ""}` : "-"}
              tabular
            />
            <InfoItem label="성별" value={detail.genderLabel || "-"} />
            <InfoItem label="주소" value={m.address || "-"} />
            <InfoItem label="인스타그램" value={m.instagramHandle ? `@${m.instagramHandle}` : "-"} />
            <InfoItem
              label="가입 국가"
              value={quickCountryDetailLabel(m.country)}
              testId="admin-quick-detail-country"
            />
            <InfoItem
              label="가입 수단"
              value={formatQuickSignupMethods(detail.signupMethods)}
              testId="admin-quick-detail-signup-method"
            />
            <InfoItem label="가입일" value={formatKstDateTime(m.createdAt)} tabular />
            <InfoItem
              label="마지막 접속"
              value={m.lastActiveAt ? formatKstDateTime(m.lastActiveAt) : "접속 기록 없음"}
              tabular
            />
            <InfoItem label="최근 수정" value={formatKstDateTime(m.updatedAt)} tabular />
            <InfoItem label="플랫폼 역할" value={m.platformRole === "admin" ? "총관리자" : "일반 회원"} />
            <InfoItem label="크루 역할" value={quickCrewRoleLabel(m.crewRole)} />
            <InfoItem label="가입 상태" value={quickJoinStatusLabel(m.joinStatus)} />
            <InfoItem
              label="가민 연동"
              value={
                detail.garmin.connected
                  ? `연결됨${detail.garmin.connectedAt ? ` · ${formatKstDateTime(detail.garmin.connectedAt)}` : ""}`
                  : "미연동"
              }
              testId="admin-quick-detail-garmin"
            />
            <InfoItem
              label="누적 · 이번 달 마일리지"
              value={`${formatKm(detail.totalKm)} km · ${formatKm(detail.monthKm)} km`}
              tabular
            />
            <InfoItem label="기록 공개" value={m.recordsPublic ? "공개" : "비공개"} />
            <InfoItem label="PB" value={pbLabel} tabular />
            <InfoItem label="한 줄 소개" value={m.bio?.trim() || "-"} />
          </dl>
        </div>
      )}

      {/* 소속 크루 */}
      <div className="rounded-2xl border border-sky-100 bg-white p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-extrabold text-slate-900">🏃 소속 크루</p>
          <span className="text-[11px] font-semibold text-slate-400">{detail.memberships.length}개</span>
        </div>
        {detail.memberships.length === 0 ? (
          <p className="mt-2 text-[12px] text-slate-500">소속 크루가 없습니다.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {detail.memberships.map((ms) => (
              <li key={ms.crewId}>
                <Link
                  href={`/crews/${ms.crewId}/room`}
                  onClick={onCloseDialog}
                  prefetch={false}
                  title={`${ms.crewName} 크루방으로 이동`}
                  data-testid={`admin-quick-crew-link-${ms.crewId}`}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-xl bg-sky-50/70 px-2.5 py-2 text-[12px] transition hover:bg-sky-100"
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                      style={{ background: `${ms.crewColor}1f`, color: ms.crewColor }}
                    >
                      {ms.crewName}
                    </span>
                    <span className="font-bold text-slate-700">{quickCrewRoleLabel(ms.role)}</span>
                    {ms.isPrimary ? (
                      <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
                        주 크루
                      </span>
                    ) : null}
                    {ms.isCompetitionCrew ? (
                      <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700">
                        대항전 대표
                      </span>
                    ) : null}
                    {ms.joinStatus !== "approved" ? (
                      <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700">
                        {quickJoinStatusLabel(ms.joinStatus)}
                      </span>
                    ) : null}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums">
                    가입 {formatKstDateTime(ms.joinedAt).slice(0, 10)}
                    <span aria-hidden="true" className="text-[16px] leading-none font-bold text-blue-500">
                      ›
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 스토어 판매자 지정/해제 (060) */}
      <MemberSellerSection
        key={m.id}
        memberId={m.id}
        memberName={m.name}
        seller={detail.seller ?? null}
        busy={sellerBusy}
        onAssign={onAssignSeller}
        onUpdate={onUpdateSeller}
        onRemove={onRemoveSeller}
      />

      {/* 최근 러닝 기록 */}
      <div className="rounded-2xl border border-sky-100 bg-white p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-extrabold text-slate-900">📊 최근 러닝 기록</p>
          <span className="text-[11px] font-bold text-slate-500">
            누적 <b className="font-mono text-blue-600">{formatKm(detail.totalKm)}</b> km · 이번 달{" "}
            <b className="font-mono text-blue-600">{formatKm(detail.monthKm)}</b> km
          </span>
        </div>
        {detail.recentLogs.length === 0 ? (
          <p className="mt-2 text-[12px] text-slate-500">등록된 러닝 기록이 없습니다.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {detail.recentLogs.map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-xl bg-sky-50/70 px-2.5 py-1.5 text-[12px]"
              >
                <span className="min-w-0 text-slate-700">
                  <b className="font-mono font-bold text-slate-900 tabular-nums">{log.activityDate}</b>
                  <span className="ml-1.5 text-slate-500">
                    {quickActivityLabel(log.activityType)}
                    {log.memo ? ` · ${log.memo}` : ""}
                  </span>
                </span>
                <span className="shrink-0 font-mono font-bold text-blue-600 tabular-nums">
                  {formatKm(log.distanceKm)} km
                  {log.source ? (
                    <span className="ml-1 font-sans text-[10.5px] font-semibold text-slate-400">
                      {quickSourceLabel(log.source)}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 계정 삭제 — 회원 상세 맨 아래 위험 구역 (2단계 확인 · 본인/총관리자 가드) */}
      <div
        data-testid="admin-quick-delete-section"
        data-delete-blocked={deleteBlocked ? "true" : "false"}
        className="rounded-2xl border border-rose-200/80 bg-rose-50/60 p-3.5 sm:p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-extrabold text-rose-700">🗑️ 계정 삭제</p>
          {deleteBlocked ? (
            <span className="rounded-full bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-rose-500">
              {isSelf ? "본인 계정" : "총관리자 보호"}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-[11.5px] leading-relaxed text-rose-600/90">
          이 회원의 계정·세션·소셜 연동·소속이 영구 삭제되며 되돌릴 수 없어요.
        </p>

        {deleteBlocked ? (
          <>
            <p
              data-testid="admin-quick-delete-blocked-reason"
              className="mt-2 rounded-xl border border-rose-200/80 bg-white/80 px-2.5 py-2 text-[11.5px] font-bold text-rose-700"
            >
              {deleteBlockedReason}
            </p>
            <button
              type="button"
              disabled
              data-testid="admin-quick-delete-start-btn"
              className="mt-2 w-full cursor-not-allowed rounded-xl border border-rose-200 bg-white/70 px-3 py-2 text-[12px] font-extrabold text-rose-300"
            >
              계정 삭제
            </button>
          </>
        ) : deleteConfirming ? (
          <div
            data-testid="admin-quick-delete-confirm-box"
            className="mt-2.5 rounded-xl border border-rose-300 bg-white p-3"
          >
            <p className="text-[12px] font-semibold leading-relaxed text-rose-700">
              <b className="font-extrabold">{m.name}</b> 회원의 계정을 정말 영구 삭제할까요?
              <br />이 작업은 되돌릴 수 없어요.
            </p>
            <div className="mt-2.5 flex gap-1.5">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={onConfirmDelete}
                data-testid="admin-quick-delete-confirm-btn"
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-[12px] font-extrabold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                {deleteBusy ? <Spinner className="h-3 w-3" /> : null}
                {deleteBusy ? "삭제 중…" : "영구 삭제"}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={onCancelDelete}
                data-testid="admin-quick-delete-cancel-btn"
                className="flex-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-[12px] font-bold text-slate-600 transition hover:bg-rose-50 disabled:opacity-50"
              >
                취소
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onRequestDelete}
            data-testid="admin-quick-delete-start-btn"
            className="mt-2 w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-[12px] font-extrabold text-rose-600 transition hover:bg-rose-100 active:scale-[0.99]"
          >
            계정 삭제
          </button>
        )}
      </div>
    </div>
  );
}

/** 스토어 판매자(셀러) 지정/해제 — 총관리자 1탭 영역 */
function MemberSellerSection({
  memberId,
  memberName,
  seller,
  busy,
  onAssign,
  onUpdate,
  onRemove,
}: {
  memberId: string;
  memberName: string;
  seller: { id: string; storeName: string; status: "active" | "suspended"; csContact: string | null; bio: string | null; createdAt: string } | null;
  busy: boolean;
  onAssign: (memberId: string, storeName: string) => void;
  onUpdate: (sellerId: string, patch: Record<string, unknown>, okText: string) => void;
  onRemove: (sellerId: string, storeName: string) => void;
}) {
  const [storeName, setStoreName] = useState(seller?.storeName ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!seller) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 sm:p-4" data-testid="admin-quick-seller-section">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-extrabold text-slate-900">🏪 스토어 판매자</p>
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-500">미지정</span>
        </div>
        <p className="mt-1 text-[11.5px] text-slate-500">
          판매자로 지정하면 이 회원에게 판매자 센터(/seller)가 열리고, 스토어에 상품을 올릴 수 있어요.
        </p>
        <div className="mt-2 flex gap-1.5">
          <input
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
            placeholder={`${memberName} 스토어`}
            data-testid="admin-quick-seller-store-input"
            className="field !py-2 !text-[12.5px]"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => onAssign(memberId, storeName.trim() || `${memberName} 스토어`)}
            data-testid="admin-quick-seller-assign-btn"
            className="shrink-0 rounded-lg bg-emerald-600 px-3 py-2 text-[12px] font-extrabold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? "지정 중…" : "판매자 지정"}
          </button>
        </div>
      </div>
    );
  }

  const active = seller.status === "active";
  return (
    <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 sm:p-4" data-testid="admin-quick-seller-section" data-seller-status={seller.status}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-extrabold text-slate-900">🏪 스토어 판매자</p>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold ${active ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
          data-testid="admin-quick-seller-status-badge"
        >
          {active ? "판매 중" : "판매 정지"}
        </span>
      </div>
      <div className="mt-2 flex gap-1.5">
        <input
          value={storeName}
          onChange={(e) => setStoreName(e.target.value)}
          placeholder="상점명"
          data-testid="admin-quick-seller-store-input"
          className="field !py-2 !text-[12.5px]"
        />
        <button
          type="button"
          disabled={busy || storeName.trim().length < 1}
          onClick={() => onUpdate(seller.id, { storeName: storeName.trim() }, "상점명을 저장했어요.")}
          data-testid="admin-quick-seller-rename-btn"
          className="shrink-0 rounded-lg border border-blue-200 bg-white px-3 py-2 text-[12px] font-extrabold text-blue-700 transition hover:bg-blue-50 disabled:opacity-50"
        >
          상점명 저장
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            onUpdate(
              seller.id,
              { status: active ? "suspended" : "active" },
              active ? "판매를 정지했어요. 상품이 스토어에서 숨겨집니다." : "판매를 다시 시작했어요.",
            )
          }
          data-testid="admin-quick-seller-toggle-btn"
          className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11.5px] font-extrabold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
        >
          {active ? "판매 정지" : "판매 재개"}
        </button>
        {confirmRemove ? (
          <span className="inline-flex items-center gap-1" data-testid="admin-quick-seller-remove-confirm">
            <span className="text-[11px] font-bold text-red-600">지정을 해제할까요?</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemove(seller.id, seller.storeName)}
              data-testid="admin-quick-seller-remove-confirm-btn"
              className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11.5px] font-extrabold text-white disabled:opacity-50"
            >
              해제
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemove(false)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-slate-600"
            >
              취소
            </button>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmRemove(true)}
            data-testid="admin-quick-seller-remove-btn"
            className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
          >
            판매자 해제
          </button>
        )}
        <span className="text-[10.5px] text-slate-400">지정 {formatKstDateTime(seller.createdAt).slice(0, 10)}</span>
      </div>
    </div>
  );
}

function InfoItem({
  label,
  value,
  tabular = false,
  testId,
}: {
  label: string;
  value: string;
  tabular?: boolean;
  testId?: string;
}) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-[10.5px] font-bold text-slate-500">{label}</dt>
      <dd
        data-testid={testId}
        className={`text-[12.5px] font-semibold break-all text-slate-800 ${tabular ? "tabular-nums" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}

function FormField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-[11px] font-bold text-slate-500">
        {label}
      </label>
      {children}
    </div>
  );
}
