"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AvatarCropModal } from "@/components/avatar-crop-modal";
import { BackButton } from "@/components/back-button";
import { CopyButton } from "@/components/copy-button";
import { CrewEmblem } from "@/components/crew-emblem";
import { CrewEmblemFramePicker } from "@/components/crew-emblem-frame-picker";
import { CrewDdayPill } from "@/components/crew-dday-pill";
import { CrewBadgeBoard } from "@/components/crew-badge-board";
import { CrewLiveHeroCard, type CrewLiveHeroStat } from "@/components/crew-live-hero-card";
import { H_CHIP_ACTIVE, H_CHIP_CLASS_COMPACT, H_CHIP_IDLE } from "@/components/h-scroll-chips";
import { JoinRequestsPanel } from "@/components/join-requests-panel";
import { MemberAvatar } from "@/components/member-avatar";
import { compressCoverImage } from "@/components/image-uploader";
import { CreateCrewForm } from "@/components/create-crew-form";
import { CrewCodeReveal } from "@/components/crew-code-reveal";
import { CrewModal } from "@/components/crew-modal";
import {
  CARD_BORDER_STYLES,
  CARD_FONT_STYLES,
  cardBorderClass,
  cardFontClass,
  canUseCardStyles,
  normalizeBorderStyle,
  normalizeFontStyle,
} from "@/lib/card-styles";
import { CREW_DESCRIPTION_MAX, normalizeInstagramHandle } from "@/lib/account";
import type { CrewDday, CrewDdayCandidate, CrewDdaySetting } from "@/lib/crew-events";
import {
  parseCrewCardCustomization,
  resolveCrewCardCustomization,
  type CrewCardCustomization,
} from "@/lib/crew-card-custom";
import { normalizeCrewCodeInput, validateCustomCrewCode } from "@/lib/crew-code";
import { formatKm, formatPhone } from "@/lib/format";
import { formatKoreanDate, isoToKstDateKey } from "@/lib/kst";
import { CREW_APPROVAL_THRESHOLD, CREW_PLANS, getPlan } from "@/lib/plans";
import { MAX_EXTRA_REGIONS, PROVINCES, citiesOfProvince, normalizeProvince, regionLabel, type CrewRegionEntry } from "@/lib/regions";
import { ACTIVITY_CATEGORIES, CATEGORY_LABELS } from "@/lib/rules";
import type { PendingJoinItem } from "@/lib/join-requests";
import { countEarnedCrewBadges, type CrewBadgeResult, type CrewBadgeStats } from "@/lib/crew-badges";
import {
  resolveCrewEmblemDisplay,
  type CrewEmblemFrameId,
  type CrewEmblemStats,
} from "@/lib/crew-emblem-frames";
import type { CrewApprovalStatus, CrewPlan, CrewSubscriptionStatus } from "@/lib/types";



type Props = {
  crew: {
    id: string;
    name: string;
    tagline: string;
    color: string;
    avatarUrl: string;
    /** 크루방 히어로 카드 커버(단체사진) 이미지 URL — 없으면 빈 문자열 */
    coverImageUrl?: string;
    inviteCode: string;
    region: string;
    regionCity: string;
    mainSpot: string;
    extraRegions?: CrewRegionEntry[];
    approvalStatus: CrewApprovalStatus;
    description: string;
    regularRunInfo: string;
    instagramHandle?: string;
    cardBorderStyle: string;
    cardFontStyle: string;
    /** MY CREW 카드 꾸미기 (상단 바·글로우·대표 뱃지) — 서버에서 해석한 저장값 */
    cardCustomization?: CrewCardCustomization;
    plan: CrewPlan;
    status: CrewSubscriptionStatus;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    trialDaysLeft: number | null;
    /** 신규 크루원 모집 여부 — false 면 '모집 마감' 배지 + '크루원 다시 받기' 버튼 */
    acceptingMembers: boolean;
  };
  siteUrl: string;
  teams: { id: string; name: string; color: string; memberCount: number; totalKm: number }[];
  members: {
    id: string;
    name: string;
    avatarUrl?: string | null;
    phone: string;
    teamId: string | null;
    crewRole: string;
    joinedAt: string;
    garminConnected: boolean;
    totalKm: number;
    runCount: number;
  }[];
  season: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    phase: "scheduled" | "active" | "ended";
    startsAt: string | null;
    endsAt: string | null;
    defaults: {
      allowedTypes: string[];
      minDistanceKm: number | null;
      dailyMaxKm: number | null;
      weekendBonusMultiplier: number | null;
    };
  } | null;
  entry: {
    teamTargetKm: number;
    allowedTypes: string[] | null;
    minDistanceKm: number | null;
    dailyMaxKm: number | null;
    weekendBonusMultiplier: number | null;
  } | null;
  justCreated?: boolean;
  /** 로그인한 본인(크루원 id·역할) — 역할 관리 버튼 표시용 */
  viewerId: string;
  viewerRole: string;
  /** 플랫폼 총괄 관리자 — 크루장이 아니어도 멤버 탭에서 직급 변경·크루장 지정 가능 */
  viewerIsAdmin?: boolean;
  /** 플랫폼 총관리자 보기 중 표시할 크루 이름 — 상단에 "← 크루 관리 (총관리자 보기: ○○)" 배너 표시 */
  adminViewingCrew?: string | null;
  /** 새 크루를 더 만들 수 있는 회원(최대 2개, 0~1개 가입) — 헤더에 파란 글씨 `+ 크루 생성` 표시 */
  canCreateCrew?: boolean;
  /** /crew?create=1 — 새 크루 개설 폼을 열어 둔 채 시작 */
  openCreateForm?: boolean;
  /** /crew?tab=approvals · tab=badges — 특정 탭을 연 상태로 시작 */
  initialTab?: ConsoleTab;
  /** 멤버·승인 탭의 가입 신청 관리 */
  pendingJoinRequests: PendingJoinItem[];
  /** 크루 전용 단체 뱃지(31종) 판정 결과 */
  crewBadges: CrewBadgeResult[];
  crewBadgeStats: CrewBadgeStats;
  /** 광장 원형 크루 엠블럼 테두리 저장값 (null = 자동) · 해금 판정용 업적 통계 (순위 포함) */
  emblemFrame?: string | null;
  emblemStats?: CrewEmblemStats;
  /** 활성 점수 TOP 3 — 저장값이 없을 때 자동 골드 강조 */
  emblemHighlighted?: boolean;
  /** /crew 최상단 MY CREW 라이브 미리보기 카드용 서버 지표 */
  liveHero: {
    viewerName: string;
    teamName: string | null;
    teamColor: string | null;
    roleLabel: string | null;
    memberCount: number;
    memberAvatars: { id: string; name: string; avatarUrl: string | null; avatarFrame?: string | null }[];
    todayRunnerCount: number;
    sub3Count: number;
    monthlyKm: number;
    monthlyTargetKm: number;
    seasonKm: number;
    seasonRank: number | null;
    stats: CrewLiveHeroStat[];
    glow: "blue" | "gold" | null;
    /** 이 크루가 로그인 회원의 메인(대항전 대표) 크루인지 — undefined 면 미리보기 별표 숨김 */
    isCompetitionCrew?: boolean;
  };
  /** 크루 카드 D-Day 설정(저장값) · 현재 계산된 D-Day · 고를 수 있는 다가오는 일정/대회 후보 */
  ddaySetting?: CrewDdaySetting;
  dday?: CrewDday | null;
  ddayCandidates?: CrewDdayCandidate[];
};

export type ConsoleTab = "info" | "members" | "teams" | "approvals" | "badges" | "settings";
/** 크루 관리 2번 칸(메인 탭) 기본 순서 — ⇄ 편집으로 바꾼 순서는 localStorage 에 저장된다 */
const CONSOLE_TABS: readonly { key: ConsoleTab; label: string }[] = [
  { key: "info", label: "기본정보" },
  { key: "members", label: "멤버·역할" },
  { key: "teams", label: "팀·챌린지" },
  { key: "approvals", label: "가입 승인" },
  { key: "badges", label: "뱃지" },
  { key: "settings", label: "멤버십" },
];
const CONSOLE_TAB_KEYS: readonly ConsoleTab[] = CONSOLE_TABS.map((t) => t.key);
const CONSOLE_TAB_LABELS = Object.fromEntries(CONSOLE_TABS.map((t) => [t.key, t.label])) as Record<ConsoleTab, string>;

/** 기본정보 탭 안쪽 3번 칸(서브탭) 기본 순서 — 사진·커버·꾸미기 안에 '크루 소개 카드 꾸미기' 포함 */
type InfoSubTab = "basic" | "photo" | "code";
const INFO_SUBTABS: readonly { key: InfoSubTab; label: string }[] = [
  { key: "basic", label: "기본 정보" },
  { key: "photo", label: "사진·커버·꾸미기" },
  { key: "code", label: "코드·링크" },
];
const INFO_SUBTAB_KEYS: readonly InfoSubTab[] = INFO_SUBTABS.map((s) => s.key);
const INFO_SUBTAB_LABELS = Object.fromEntries(INFO_SUBTABS.map((s) => [s.key, s.label])) as Record<InfoSubTab, string>;

/** ⇄ 순서 편집 저장 키 — 기기(브라우저)별로 기억한다 */
const CONSOLE_TAB_ORDER_KEY = "crewone.crewConsole.tabOrder.v1";
const CONSOLE_SUBTAB_ORDER_KEY = "crewone.crewConsole.subTabOrder.v1";

/** 저장된 순서를 기본 목록 기준으로 정규화 — 알 수 없는 값·중복은 버리고 빠진 항목은 뒤에 붙인다 */
function normalizeTabOrder<T extends string>(raw: unknown, all: readonly T[]): T[] {
  const list = Array.isArray(raw)
    ? raw.filter((x): x is T => typeof x === "string" && (all as readonly string[]).includes(x))
    : [];
  const uniq = Array.from(new Set(list));
  return [...uniq, ...all.filter((k) => !uniq.includes(k))];
}

const TEAM_COLORS = ["#2563eb", "#3b82f6", "#22c55e", "#a855f7", "#ec4899", "#06b6d4"];

export function CrewConsole({
  crew,
  siteUrl,
  teams,
  members,
  season,
  entry,
  justCreated = false,
  viewerId,
  viewerRole,
  viewerIsAdmin = false,
  adminViewingCrew = null,
  canCreateCrew = false,
  openCreateForm = false,
  initialTab,
  pendingJoinRequests,
  crewBadges,
  crewBadgeStats,
  emblemFrame = null,
  emblemStats,
  emblemHighlighted = false,
  liveHero,
  ddaySetting,
  dday = null,
  ddayCandidates = [],
}: Props) {
  const router = useRouter();
  const isOwner = viewerRole === "owner";
  /** 직급 변경(운영진 선임/해임·크루장 양도) 가능 여부 — 크루장 또는 플랫폼 총괄 관리자 */
  const canAssignRole = isOwner || viewerIsAdmin;
  const plan = getPlan(crew.plan);
  // 크루 코드 — 입력 즉시 라이브 미리보기(입장 링크) 및 코드 공개 버튼에 반영, 저장 시 DB 반영
  const [inviteCodeInput, setInviteCodeInput] = useState(crew.inviteCode);
  useEffect(() => {
    setInviteCodeInput(crew.inviteCode);
  }, [crew.inviteCode]);
  const liveInviteCode = normalizeCrewCodeInput(inviteCodeInput) || crew.inviteCode;
  const inviteLink = `${siteUrl}/login?code=${liveInviteCode}`;
  const pending = crew.approvalStatus !== "approved";
  const approvalCount = members.length;
  const approvalPct = Math.min(100, Math.round((approvalCount / CREW_APPROVAL_THRESHOLD) * 100));
  const earnedCrewBadgeCount = crewBadges.filter((b) => b.earned).length;

  // 원형 크루 엠블럼 테두리 — 상단 대표 사진 미리보기에 반영, 테두리 적용 직후 로컬 오버라이드로 즉시 갱신
  const [emblemFrameState, setEmblemFrameState] = useState<CrewEmblemFrameId | null | undefined>(undefined);
  const emblemFrameProp = emblemFrame ?? null;
  const [syncedEmblemProp, setSyncedEmblemProp] = useState<string | null | undefined>(emblemFrameProp);
  if (emblemFrameProp !== syncedEmblemProp) {
    setSyncedEmblemProp(emblemFrameProp);
    setEmblemFrameState(undefined);
  }
  const emblemStatsEff: CrewEmblemStats = {
    memberCount: crewBadgeStats.memberCount,
    totalKm: crewBadgeStats.totalKm,
    regularRunCount: crewBadgeStats.regularRunCount,
    attendanceCount: crewBadgeStats.attendanceCount,
    earnedBadges: Math.max(earnedCrewBadgeCount, emblemStats?.earnedBadges ?? 0),
    scoreRank: emblemStats?.scoreRank ?? null,
    totalCrews: emblemStats?.totalCrews ?? null,
    ...(emblemStats?.unlockAll ? { unlockAll: true } : {}),
  };
  const emblemHighlightedEff = emblemHighlighted;
  const emblemDisplay = resolveCrewEmblemDisplay({
    stored: emblemFrameState !== undefined ? emblemFrameState : emblemFrameProp,
    stats: emblemStatsEff,
    highlighted: emblemHighlightedEff,
    glow: liveHero.glow,
  });

  // 한 줄 가로 슬라이드 설정 탭 — 클릭한 탭 섹션만 표시
  //  · ?tab=approvals(가입 승인 직행) · 대기 중인 가입 신청이 있으면 가입 승인 탭을 자동으로 연다
  const [tab, setTab] = useState<ConsoleTab>(
    initialTab ?? (pendingJoinRequests.length > 0 ? "approvals" : "info"),
  );
  // 2번 칸(메인 탭) · 3번 칸(기본정보 서브탭) 순서 — 기본 순서로 시작, 저장된 순서는 마운트 후 localStorage 에서 복원
  const [tabOrder, setTabOrder] = useState<ConsoleTab[]>([...CONSOLE_TAB_KEYS]);
  const [subOrder, setSubOrder] = useState<InfoSubTab[]>([...INFO_SUBTAB_KEYS]);
  // ⇄ 순서 편집 모드(그 자리에서 ‹ › 로 좌/우 이동 후 저장)
  const [orderEdit, setOrderEdit] = useState<"tabs" | "sub" | null>(null);
  const [orderDraft, setOrderDraft] = useState<string[]>([]);
  // 🔔 알림 링크(?tab=approvals#approvals)로 직접 들어온 경우에만 승인 패널로 바로 스크롤한다
  const approvalsJumpRef = useRef(initialTab === "approvals");
  // 신규 크루원 모집 여부 — 서버 props(crew.acceptingMembers)와 동기화, 토글 즉시 반영
  const [accepting, setAccepting] = useState(crew.acceptingMembers);
  useEffect(() => {
    setAccepting(crew.acceptingMembers);
  }, [crew.acceptingMembers]);
  // 새 크루 개설 폼 펼침 상태 — 다른 크루에 남은 자리(최대 2개)가 있을 때 `+ 크루 생성`으로 연다
  const [showCreateCrew, setShowCreateCrew] = useState(canCreateCrew && openCreateForm);
  // 기본정보 탭 안쪽 — 가로 슬라이드 서브탭(기본 정보 / 사진·커버·꾸미기 / 코드·링크)
  const [infoSub, setInfoSub] = useState<InfoSubTab>("basic");
  // MY CREW 카드 라이브 미리보기는 기본 펼침 — 상단 `카드 미리보기` 토글로 접을 수 있다
  const [showLivePreview, setShowLivePreview] = useState(true);
  const tabScrollerRef = useRef<HTMLDivElement>(null);

  // 저장된 탭·서브탭 순서 복원 (기기별 localStorage)
  useEffect(() => {
    try {
      const savedTabs = window.localStorage.getItem(CONSOLE_TAB_ORDER_KEY);
      if (savedTabs) setTabOrder(normalizeTabOrder<ConsoleTab>(JSON.parse(savedTabs), CONSOLE_TAB_KEYS));
    } catch {
      /* 손상된 값이면 기본 순서 유지 */
    }
    try {
      const savedSubs = window.localStorage.getItem(CONSOLE_SUBTAB_ORDER_KEY);
      if (savedSubs) setSubOrder(normalizeTabOrder<InfoSubTab>(JSON.parse(savedSubs), INFO_SUBTAB_KEYS));
    } catch {
      /* 손상된 값이면 기본 순서 유지 */
    }
  }, []);

  // 해시(#approvals · #join-requests · #badges · #plans 등)로 들어오면 해당 탭을 바로 연다
  useEffect(() => {
    function applyHash() {
      const h = window.location.hash.replace(/^#/, "");
      if (!h) return;
      if (h === "badges" || h.startsWith("crew-badge")) setTab("badges");
      else if (h === "card-style") {
        setTab("info");
        setInfoSub("photo");
      } else if (h === "plans" || h === "settings") setTab("settings");
      else if (h === "approvals" || h === "join-requests" || h === "join-request") {
        approvalsJumpRef.current = true;
        setTab("approvals");
      } else if (h === "approval-status" || h.startsWith("member")) setTab("members");
      else if (h === "teams" || h === "season" || h === "challenge") setTab("teams");
      else if (h === "info" || h === "crew-info") setTab("info");
    }
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);

  // 가입 승인 탭으로 '직접 진입'한 경우에만(?tab=approvals 또는 #approvals — 🔔 알림 링크) 승인 패널로 바로 스크롤
  //  · 탭을 직접 눌러 가입 승인을 고를 때는 다른 탭처럼 그 자리에 그대로 띄운다 — scrollIntoView·해시 점프 금지
  //  · 스크롤 기준을 탭 줄에 맞춰 스티키 헤더 아래에 탭·모집 상태·신청자 카드가 한 화면에 깔끔하게 들어온다
  useEffect(() => {
    if (tab !== "approvals" || !approvalsJumpRef.current) return;
    approvalsJumpRef.current = false;
    const raf = window.requestAnimationFrame(() => {
      const el = document.getElementById("crew-console-tabs-wrap");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [tab]);

  // 활성 탭이 모바일 가로 스크롤 밖이면 가운데로 부드럽게 이동
  useEffect(() => {
    const el = tabScrollerRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[data-console-tab-active="true"]');
    if (!active) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    const target = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    el.scrollTo({ left: Math.max(0, Math.min(max, Math.round(target))), behavior: "smooth" });
  }, [tab, tabOrder]);

  // ⇄ 순서 편집 — 현재 순서를 초안으로 복사해 ‹ › 로 이동, 저장 시 localStorage 에 기록
  function startOrderEdit(kind: "tabs" | "sub") {
    setOrderDraft(kind === "tabs" ? [...tabOrder] : [...subOrder]);
    setOrderEdit(kind);
  }
  function cancelOrderEdit() {
    setOrderEdit(null);
    setOrderDraft([]);
  }
  function moveOrderDraft(from: number, to: number) {
    setOrderDraft((cur) => {
      if (from < 0 || from >= cur.length || to < 0 || to >= cur.length || from === to) return cur;
      const next = [...cur];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
  function saveOrderEdit() {
    if (orderEdit === "tabs") {
      const next = normalizeTabOrder<ConsoleTab>(orderDraft, CONSOLE_TAB_KEYS);
      setTabOrder(next);
      try {
        window.localStorage.setItem(CONSOLE_TAB_ORDER_KEY, JSON.stringify(next));
      } catch {
        /* 저장 실패해도 이번 화면에서는 적용 */
      }
      setMessage({ type: "ok", text: "탭 순서를 저장했습니다." });
    } else if (orderEdit === "sub") {
      const next = normalizeTabOrder<InfoSubTab>(orderDraft, INFO_SUBTAB_KEYS);
      setSubOrder(next);
      try {
        window.localStorage.setItem(CONSOLE_SUBTAB_ORDER_KEY, JSON.stringify(next));
      } catch {
        /* 저장 실패해도 이번 화면에서는 적용 */
      }
      setMessage({ type: "ok", text: "서브탭 순서를 저장했습니다." });
    }
    setOrderEdit(null);
    setOrderDraft([]);
  }
  function renderOrderEditor(kind: "tabs" | "sub") {
    const prefix = kind === "tabs" ? "crew-console-tab-order" : "crew-info-subtab-order";
    const labelOf = (key: string) =>
      kind === "tabs"
        ? (CONSOLE_TAB_LABELS[key as ConsoleTab] ?? key)
        : (INFO_SUBTAB_LABELS[key as InfoSubTab] ?? key);
    return (
      <div
        data-testid={`${prefix}-editor`}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancelOrderEdit();
        }}
        className="rounded-2xl border border-blue-200 bg-blue-50/60 p-2"
      >
        <div
          role="list"
          aria-label={kind === "tabs" ? "크루 관리 탭 순서 편집" : "기본정보 서브탭 순서 편집"}
          className="flex flex-wrap items-center gap-1.5"
        >
          {orderDraft.map((key, index) => (
            <div
              key={key}
              role="listitem"
              data-testid={`${prefix}-chip-${key}`}
              data-index={index}
              className={`inline-flex select-none items-center gap-0.5 rounded-xl border bg-white py-1 pl-2 pr-1 ${
                index === 0 ? "border-blue-300" : "border-sky-200"
              }`}
            >
              <span className="pl-0.5 text-[12px] font-extrabold leading-none text-slate-800">{labelOf(key)}</span>
              <button
                type="button"
                data-testid={`${prefix}-left-${key}`}
                aria-label={`${labelOf(key)} 왼쪽으로 이동`}
                disabled={index === 0}
                onClick={() => moveOrderDraft(index, index - 1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-200 bg-sky-50/70 text-slate-600 transition hover:border-blue-300 hover:bg-sky-100 hover:text-blue-700 disabled:opacity-30"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                data-testid={`${prefix}-right-${key}`}
                aria-label={`${labelOf(key)} 오른쪽으로 이동`}
                disabled={index === orderDraft.length - 1}
                onClick={() => moveOrderDraft(index, index + 1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-sky-200 bg-sky-50/70 text-slate-600 transition hover:border-blue-300 hover:bg-sky-100 hover:text-blue-700 disabled:opacity-30"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="px-1 text-[10.5px] leading-relaxed text-slate-500">
            <b className="text-slate-700">‹ ›</b> 로 순서를 바꾸고 저장하세요.
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid={`${prefix}-cancel`}
              onClick={cancelOrderEdit}
              className="inline-flex h-8 items-center justify-center rounded-xl border border-sky-200 bg-white px-3 text-[11.5px] font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
            >
              취소
            </button>
            <button
              type="button"
              data-testid={`${prefix}-save`}
              onClick={saveOrderEdit}
              className="btn-primary !h-8 !px-3.5 !py-0 !text-[11.5px]"
            >
              저장
            </button>
          </div>
        </div>
      </div>
    );
  }

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  // 성공 알림은 상단 고정 플로팅 토스트로 잠깐(2.2초)만 보여 준다 — 레이아웃 밀림(CLS) 0
  const [toastSeq, setToastSeq] = useState(0);
  useEffect(() => {
    if (!message || message.type !== "ok") return;
    setToastSeq((n) => n + 1);
    const timer = window.setTimeout(() => {
      setMessage((prev) => (prev === message ? null : prev));
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [message]);
  /** 대표 사진 원형 크롭·줌 편집 모달에 올린 원본 파일 */
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  // 크루장 위임 확인 모달
  const [transferTarget, setTransferTarget] = useState<{ id: string; name: string } | null>(null);
  const [transferDemote, setTransferDemote] = useState<"manager" | "member">("manager");
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const canRemoveMembers = isOwner || viewerRole === "manager" || viewerIsAdmin;

  // 크루 정보
  const [name, setName] = useState(crew.name);
  const [tagline, setTagline] = useState(crew.tagline);
  const [color, setColor] = useState(crew.color);
  const [avatarUrl, setAvatarUrl] = useState(crew.avatarUrl ?? "");
  const [coverUrl, setCoverUrl] = useState(crew.coverImageUrl ?? "");
  const [region, setRegion] = useState(normalizeProvince(crew.region));
  const [regionCity, setRegionCity] = useState(crew.regionCity);
  const [mainSpot, setMainSpot] = useState(crew.mainSpot);
  const [extraRegions, setExtraRegions] = useState<CrewRegionEntry[]>(crew.extraRegions ?? []);
  const [description, setDescription] = useState(crew.description ?? "");
  const [regularRunInfo, setRegularRunInfo] = useState(crew.regularRunInfo ?? "");
  const [instagramHandle, setInstagramHandle] = useState(crew.instagramHandle ?? "");
  const cityOptions = citiesOfProvince(region);
  const [cardBorder, setCardBorder] = useState(normalizeBorderStyle(crew.cardBorderStyle));
  const [cardFont, setCardFont] = useState(normalizeFontStyle(crew.cardFontStyle));
  // MY CREW 카드 꾸미기 — ⚙ 저장 후 router.refresh() 로 내려오는 서버값을 해금 조건에 맞게 해석
  const cardCustom = resolveCrewCardCustomization(
    crew.cardCustomization ?? parseCrewCardCustomization(null),
    {
      earnedBadges: countEarnedCrewBadges(crewBadges),
      memberCount: crewBadgeStats.memberCount,
      attendanceCount: crewBadgeStats.attendanceCount,
      totalKm: crewBadgeStats.totalKm,
    },
  );
  const subscribedForStyle = canUseCardStyles(crew.status);

  // 크루 카드 D-Day 배지 설정 — 저장 성공 후 router.refresh() 로 내려오는 서버값과 맞춘다
  const [ddayEnabled, setDdayEnabled] = useState(ddaySetting?.enabled !== false);
  const [ddaySource, setDdaySource] = useState<"auto" | "event" | "race">(ddaySetting?.sourceType ?? "auto");
  const [ddayPickKey, setDdayPickKey] = useState<string>(() => {
    if (ddaySetting?.sourceType === "event" && ddaySetting.eventId) return `event:${ddaySetting.eventId}`;
    if (ddaySetting?.sourceType === "race" && ddaySetting.raceId) return `race:${ddaySetting.raceId}`;
    return "";
  });
  const ddaySettingSig = JSON.stringify(ddaySetting ?? null);
  const [ddaySyncedSig, setDdaySyncedSig] = useState(ddaySettingSig);
  if (ddaySettingSig !== ddaySyncedSig) {
    // 서버 저장 후 router.refresh() 로 새 설정이 내려오면 편집 상태를 그 값으로 맞춘다 (렌더 중 동기화)
    setDdaySyncedSig(ddaySettingSig);
    setDdayEnabled(ddaySetting?.enabled !== false);
    setDdaySource(ddaySetting?.sourceType ?? "auto");
    if (ddaySetting?.sourceType === "event" && ddaySetting.eventId) setDdayPickKey(`event:${ddaySetting.eventId}`);
    else if (ddaySetting?.sourceType === "race" && ddaySetting.raceId) setDdayPickKey(`race:${ddaySetting.raceId}`);
    else setDdayPickKey("");
  }

  function saveDdaySettings() {
    if (busyKey === "dday") return;
    const body: Record<string, unknown> = { enabled: ddayEnabled, sourceType: ddaySource };
    if (ddaySource === "event") {
      if (!ddayPickKey.startsWith("event:")) {
        setMessage({ type: "err", text: "D-Day로 고정할 크루 일정을 선택해 주세요." });
        return;
      }
      body.eventId = ddayPickKey.slice("event:".length);
    } else if (ddaySource === "race") {
      if (!ddayPickKey.startsWith("race:")) {
        setMessage({ type: "err", text: "D-Day로 고정할 대회를 선택해 주세요." });
        return;
      }
      body.raceId = ddayPickKey.slice("race:".length);
    }
    void run("dday", "/api/crew/dday", body, "크루 카드 D-Day 배지 설정을 저장했습니다.");
  }
  const ddayEventCandidates = ddayCandidates.filter((c) => c.sourceType === "event");
  const ddayRaceCandidates = ddayCandidates.filter((c) => c.sourceType === "race");

  // 시즌 룰
  const [useDefaults, setUseDefaults] = useState(
    entry ? entry.minDistanceKm === null && entry.dailyMaxKm === null : true,
  );
  const [targetKm, setTargetKm] = useState(String(entry?.teamTargetKm ?? 200));
  const [allowedTypes, setAllowedTypes] = useState<string[]>(
    entry?.allowedTypes ?? season?.defaults.allowedTypes ?? [...ACTIVITY_CATEGORIES],
  );
  // 룰 입력은 비워 두면 "미설정(제한 없음 · 1배)" — 시즌/대항전 점수에만 적용된다
  const blankIfNull = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  const [minDistance, setMinDistance] = useState(
    entry?.minDistanceKm !== null && entry?.minDistanceKm !== undefined
      ? String(entry.minDistanceKm)
      : blankIfNull(season?.defaults.minDistanceKm),
  );
  const [dailyMax, setDailyMax] = useState(
    entry?.dailyMaxKm !== null && entry?.dailyMaxKm !== undefined
      ? String(entry.dailyMaxKm)
      : blankIfNull(season?.defaults.dailyMaxKm),
  );
  const [weekendBonus, setWeekendBonus] = useState(
    entry?.weekendBonusMultiplier !== null && entry?.weekendBonusMultiplier !== undefined
      ? String(entry.weekendBonusMultiplier)
      : blankIfNull(season?.defaults.weekendBonusMultiplier),
  );

  // 팀 추가
  const [newTeamName, setNewTeamName] = useState("");
  const [newTeamColor, setNewTeamColor] = useState(TEAM_COLORS[1]);

  async function post(url: string, body: Record<string, unknown>, key: string) {
    setBusyKey(key);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // crewId 를 항상싣는다 — 플랫폼 총관리자가 운영자 콘솔에서 다른 크루를 열어 수정할 때도 그 크루에 저장
        body: JSON.stringify({ ...body, crewId: crew.id }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "요청을 처리하지 못했습니다.");
      }
      return data;
    } finally {
      setBusyKey(null);
    }
  }

  async function run(key: string, url: string, body: Record<string, unknown>, okText: string) {
    try {
      await post(url, body, key);
      setMessage({ type: "ok", text: okText });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  /** 크루원 모집 마감 / 다시 받기 — 즉시 API 반영 + 2.2초 플로팅 토스트 */
  async function toggleRecruiting() {
    if (busyKey === "recruiting") return;
    const next = !accepting;
    try {
      await post("/api/crew/settings", { acceptingMembers: next }, "recruiting");
      setAccepting(next);
      setMessage({
        type: "ok",
        text: next ? "신규 가입 신청을 다시 받습니다." : "신규 가입 신청을 중단했습니다.",
      });
      router.refresh();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "모집 상태를 바꾸지 못했습니다.",
      });
    }
  }

  /** 대표 사진 선택 — 바로 저장하지 않고 원형 미리보기 편집 모달을 띄운다 */
  function handleAvatarFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setMessage({ type: "err", text: "이미지 파일(png·jpg·webp)만 올릴 수 있어요." });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setMessage({ type: "err", text: "8MB 이하 이미지를 올려 주세요." });
      return;
    }
    setAvatarFile(file);
  }

  /** 원형 틀에 맞춘 256×256 JPEG(data URL)를 서버에 저장 */
  async function applyCroppedAvatar(dataUrl: string) {
    try {
      await post("/api/crew/settings", { avatarUrl: dataUrl }, "avatar");
      setAvatarUrl(dataUrl);
      setAvatarFile(null);
      setMessage({ type: "ok", text: "크루 대표 사진을 저장했습니다." });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "사진을 저장하지 못했습니다." });
    }
  }

  /** 크루방 히어로 커버(단체사진) — 브라우저 압축 후 업로드/교체 */
  async function handleCoverFile(file: File) {
    setMessage(null);
    if (!file.type.startsWith("image/")) {
      setMessage({ type: "err", text: "이미지 파일(jpg·png·webp)만 올릴 수 있습니다." });
      return;
    }
    setBusyKey("cover");
    try {
      const { blob } = await compressCoverImage(file);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      const form = new FormData();
      form.append("file", new File([blob], `cover.${ext}`, { type: blob.type }));
      const res = await fetch(`/api/crew/cover?crewId=${encodeURIComponent(crew.id)}`, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true || typeof data.url !== "string") {
        throw new Error(typeof data.error === "string" ? data.error : "커버 사진을 저장하지 못했습니다.");
      }
      setCoverUrl(data.url);
      setMessage({ type: "ok", text: "크루방 커버 사진을 저장했습니다." });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "커버 사진을 저장하지 못했습니다." });
    } finally {
      setBusyKey(null);
    }
  }

  async function removeCover() {
    setMessage(null);
    setBusyKey("cover");
    try {
      const res = await fetch(`/api/crew/cover?crewId=${encodeURIComponent(crew.id)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "커버 사진을 삭제하지 못했습니다.");
      }
      setCoverUrl("");
      setMessage({ type: "ok", text: "크루방 커버 사진을 삭제했습니다." });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "커버 사진을 삭제하지 못했습니다." });
    } finally {
      setBusyKey(null);
    }
  }

  async function saveInviteCode() {
    const result = validateCustomCrewCode(inviteCodeInput);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    if (!result.code) {
      setMessage({ type: "err", text: "크루 코드는 영문·숫자 6~8자로 입력해 주세요." });
      return;
    }
    if (result.code === crew.inviteCode) {
      setMessage({ type: "ok", text: "현재 크루 코드와 같습니다. 바꾸려면 새 코드를 입력해 주세요." });
      return;
    }
    try {
      await post("/api/crew/settings", { inviteCode: result.code }, "invite-code");
      setInviteCodeInput(result.code);
      setMessage({
        type: "ok",
        text: `크루 코드를 ${result.code}(으)로 변경했습니다. 새 입장 링크 ${siteUrl}/login?code=${result.code} 가 바로 적용됩니다.`,
      });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "크루 코드를 저장하지 못했습니다." });
    }
  }

  async function setMemberRole(m: { id: string; name: string }, role: "manager" | "member") {
    try {
      await post("/api/crew/roles", { action: "set-role", memberId: m.id, role }, `role-${m.id}`);
      setMessage({
        type: "ok",
        text:
          role === "manager"
            ? `${m.name} 님을 운영진으로 임명했습니다.`
            : `${m.name} 님의 운영진을 해제했습니다.`,
      });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function confirmTransferOwner() {
    const target = transferTarget;
    if (!target) return;
    try {
      await post(
        "/api/crew/roles",
        { action: "transfer", memberId: target.id, demoteTo: transferDemote },
        "transfer-owner",
      );
      setTransferTarget(null);
      setMessage({
        type: "ok",
        text: `${target.name} 님에게 크루장을 넘겼습니다. 이제 ${target.name} 님이 크루장입니다.`,
      });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function confirmRemoveMember() {
    const target = removeTarget;
    if (!target) return;
    try {
      await post("/api/crew/members/remove", { memberId: target.id }, "remove-member");
      setRemoveTarget(null);
      setMessage({ type: "ok", text: `${target.name} 님을 크루에서 내보냈습니다.` });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  function roleBadge(role: string) {
    if (role === "owner") {
      return (
        <span className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-white">
          👑 크루장
        </span>
      );
    }
    if (role === "manager") {
      return (
        <span className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-blue-700">
          운영진
        </span>
      );
    }
    return <span className="text-[11.5px] font-semibold whitespace-nowrap text-slate-500">크루원</span>;
  }

  return (
    <div className="space-y-3">
      {/* 상단 — 컴팩트 헤더: ← 크루 관리 + 크루명·플랜 배지 + 한 줄 바로가기 슬라이드 칩 */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          {adminViewingCrew ? (
            <BackButton href="/admin" fallbackHref="/admin" testId="crew-admin-back-link" />
          ) : (
            <BackButton fallbackHref="/home" testId="crew-console-back" />
          )}
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">크루 관리</h1>
          <div className="ml-auto flex min-w-0 items-center gap-1.5">
            <span
              className="max-w-[120px] truncate rounded-full px-2.5 py-1 text-[11px] font-extrabold"
              style={{ background: `${crew.color}22`, color: crew.color }}
            >
              {crew.name}
            </span>
            <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-slate-700">
              {plan.name}
            </span>
            {pending && (
              <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
                승인 대기
              </span>
            )}
          </div>
        </div>
        {/* 운영자 콘솔에서 넘어온 경우 현재 어느 크루를 수정 중인지 한 줄로 표시 */}
        {adminViewingCrew ? (
          <div
            data-testid="crew-admin-view-banner"
            className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11.5px] font-bold text-blue-800"
          >
            <span data-testid="crew-admin-back-label">총관리자 보기: {adminViewingCrew}</span>
          </div>
        ) : null}
      </div>

      {canCreateCrew && showCreateCrew ? (
        <section className="panel p-4 sm:p-5" data-testid="create-crew-box">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-[14.5px] font-extrabold text-slate-900">✨ 새 크루 개설</h2>
              <p className="mt-1 text-[12px] text-slate-500">
                크루는 최대 2개까지 가입할 수 있어요. 새 크루를 만들면 내가 그 크루의 크루장이 되고, 원하는 영문·숫자
                6~8자 크루 코드를 직접 정할 수도 있어요(비우면 자동 발급).
              </p>
            </div>
            <button
              type="button"
              aria-label="새 크루 개설 폼 닫기"
              data-testid="console-create-crew-close"
              onClick={() => setShowCreateCrew(false)}
              className="shrink-0 rounded-full px-2 py-1 text-[12px] font-bold text-slate-400 transition hover:bg-sky-50 hover:text-slate-600"
            >
              ✕
            </button>
          </div>
          <div className="mt-3">
            <CreateCrewForm onCancel={() => setShowCreateCrew(false)} />
          </div>
        </section>
      ) : null}

      {justCreated && (
        <section className="panel relative overflow-hidden border-blue-200 p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-sky-100 blur-3xl" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">개설 신청 완료</span>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-slate-700">
                {plan.name} 플랜 · 무료 · 자동 발급
              </span>
            </div>
            <h2 className="mt-3 text-xl font-extrabold text-slate-900 sm:text-2xl">
              🎉 크루가 개설되었습니다! 고유 크루 코드가 자동으로 발급됐어요
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700">
              아래 크루 코드를 크루원에게 공유하세요. 크루원이 회원가입하면서 크루 코드를 입력하면{" "}
              <b className="text-slate-900">{crew.name}</b> 크루방으로 바로 들어옵니다. 첫 신청자 포함{" "}
              {CREW_APPROVAL_THRESHOLD}명이 모이면 자동으로 정식 승인됩니다.
            </p>
            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
              <div className="text-[10px] font-bold text-blue-600">내 크루 초대 (크루 코드·링크는 버튼을 눌러 복사)</div>
              <div className="mt-1.5">
                <CrewCodeReveal
                  code={liveInviteCode}
                  inviteLink={inviteLink}
                  testIdPrefix="console-created-code"
                  buttonClassName="btn-primary !px-3.5 !py-2 !text-[12.5px]"
                />
              </div>
            </div>
            <div className="mt-3">
              <Link href={`/crews/${crew.id}/room`} className="btn-ghost !px-3 !py-1.5 !text-[12px]">
                우리 크루방 입장 →
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* 1번 칸 — MY CREW 히어로 카드 라이브 미리보기 (기본 펼침 · 상단 컴팩트 토글로 접기/펼치기) */}
      <section data-testid="crew-live-preview-block" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="crew-live-preview-toggle"
            aria-expanded={showLivePreview}
            aria-label={showLivePreview ? "카드 미리보기 접기" : "카드 미리보기 펼치기"}
            onClick={() => setShowLivePreview((v) => !v)}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-sky-200 bg-white px-3 text-[11.5px] font-bold text-slate-700 transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700"
          >
            <span>카드 미리보기</span>
            <svg
              viewBox="0 0 24 24"
              className={`h-3.5 w-3.5 text-blue-600 transition-transform ${showLivePreview ? "" : "rotate-180"}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M6 15l6-6 6 6" />
            </svg>
          </button>
          {canCreateCrew ? (
            <button
              type="button"
              data-testid="console-create-crew-link"
              aria-expanded={showCreateCrew}
              onClick={() => setShowCreateCrew((v) => !v)}
              className="inline-flex h-8 shrink-0 items-center rounded-full border border-blue-200 bg-white px-3 text-[11.5px] font-extrabold text-blue-600 transition hover:bg-blue-50 hover:text-blue-700"
            >
              + 크루 생성
            </button>
          ) : null}
        </div>
        {showLivePreview ? (
          <div data-testid="crew-live-preview-section">
            <CrewLiveHeroCard
              crewId={crew.id}
              name={name}
              tagline={tagline}
              color={color}
              avatarUrl={avatarUrl}
              coverUrl={coverUrl}
              inviteCode={liveInviteCode}
              inviteLink={inviteLink}
              instagramHandle={instagramHandle}
              cardBorderStyle={cardBorder}
              cardFontStyle={cardFont}
              glow={liveHero.glow}
              teamName={liveHero.teamName}
              teamColor={liveHero.teamColor}
              roleLabel={liveHero.roleLabel}
              memberCount={liveHero.memberCount}
              memberAvatars={liveHero.memberAvatars}
              todayRunnerCount={liveHero.todayRunnerCount}
              sub3Count={liveHero.sub3Count}
              monthlyKm={liveHero.monthlyKm}
              monthlyTargetKm={liveHero.monthlyTargetKm}
              stats={liveHero.stats}
              crewBadges={crewBadges}
              cardCustomization={cardCustom}
              mileageStats={{
                memberCount: crewBadgeStats.memberCount,
                attendanceCount: crewBadgeStats.attendanceCount,
                totalKm: crewBadgeStats.totalKm,
              }}
              pending={pending}
              isCompetitionCrew={liveHero.isCompetitionCrew}
              dday={dday}
            />
          </div>
        ) : null}
      </section>

      {message?.type === "ok" && (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            key={toastSeq}
            data-testid="crew-console-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {message.text}
          </div>
        </div>
      )}
      {message?.type === "err" && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-600">
          {message.text}
        </div>
      )}

      {/* 2번 칸 — 메인 탭 줄: 기본정보 · 멤버·역할 · 팀·챌린지 · 가입 승인 · 뱃지 · 멤버십 (우측 끝 ⇄ 로 순서 편집) */}
      <div id="crew-console-tabs-wrap" className="scroll-mt-16 space-y-1.5">
        {orderEdit === "tabs" ? (
          renderOrderEditor("tabs")
        ) : (
          <div className="flex items-center gap-1.5">
            <div
              ref={tabScrollerRef}
              data-testid="crew-console-tabs"
              role="tablist"
              aria-label="크루 관리 메뉴"
              className="no-scrollbar -ml-0.5 flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto scroll-smooth px-0.5 py-0.5 pb-1 snap-x snap-proximity"
            >
              {tabOrder.map((key) => {
                const t = CONSOLE_TABS.find((x) => x.key === key);
                if (!t) return null;
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`crew-console-tab-${t.key}`}
                    data-console-tab-active={active ? "true" : "false"}
                    onClick={() => setTab(t.key)}
                    className={`${H_CHIP_CLASS_COMPACT} ${active ? H_CHIP_ACTIVE : H_CHIP_IDLE}`}
                  >
                    {t.label}
                    {t.key === "approvals" && pendingJoinRequests.length > 0 ? (
                      <span
                        data-testid="crew-console-tab-approvals-badge"
                        className="ml-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-800"
                      >
                        대기 {pendingJoinRequests.length}
                      </span>
                    ) : null}
                    {t.key === "badges" ? (
                      <span className="ml-0.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-blue-700">
                        {earnedCrewBadgeCount}/{crewBadges.length}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {/* 우측 끝 고정 — 글자 없는 ⇄ 순서 이동 아이콘 버튼 */}
            <button
              type="button"
              data-testid="crew-console-tab-order-edit"
              aria-label="탭 순서 편집"
              title="순서 편집"
              onClick={() => startOrderEdit("tabs")}
              className="inline-flex h-9 w-9 shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-sky-50 p-0 text-blue-700 transition-colors hover:border-blue-300 hover:bg-sky-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 8h13" />
                <path d="M14 5l3 3-3 3" />
                <path d="M20 16H7" />
                <path d="M10 13l-3 3 3 3" />
              </svg>
            </button>
          </div>
        )}
        {pending && tab !== "members" ? (
          <button
            type="button"
            data-testid="crew-console-pending-banner"
            onClick={() => setTab("members")}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-left text-[12px] font-bold text-amber-800 transition hover:bg-amber-100"
          >
            <span>
              ⏳ 크루 개설 승인 대기 중 (현재 {approvalCount} / {CREW_APPROVAL_THRESHOLD}명) — 멤버·역할 탭에서 확인
            </span>
            <span className="shrink-0 text-blue-700">확인 →</span>
          </button>
        ) : null}
      </div>

      {tab === "approvals" ? (
        <div className="space-y-4" data-testid="crew-console-panel-approvals">
          <section id="approvals" className="scroll-mt-24 space-y-3">
            {/* 크루원 모집 상태 — 모집 중 / 모집 마감 토글 */}
            <section
              className={`panel flex flex-wrap items-center justify-between gap-2.5 p-4 ${
                accepting ? "" : "border-slate-200 bg-slate-50/60"
              }`}
              data-testid="crew-recruiting-bar"
              data-accepting={accepting ? "true" : "false"}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-[15px] font-extrabold text-slate-900">📣 크루원 모집</h2>
                  <span
                    data-testid="crew-recruiting-status-badge"
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                      accepting
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "bg-slate-200 text-slate-700 ring-1 ring-slate-300"
                    }`}
                  >
                    {accepting ? "모집 중" : "모집 마감"}
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                  {accepting
                    ? "새 크루원의 가입 신청을 받고 있어요. 모집을 마감하면 크루 코드·광장·초대 링크의 가입 신청이 막힙니다."
                    : "지금은 신규 크루원을 받지 않아요. 기존 크루원 활동·기록에는 영향이 없습니다."}
                </p>
              </div>
              <button
                type="button"
                data-testid="crew-recruiting-toggle"
                disabled={busyKey === "recruiting"}
                onClick={() => void toggleRecruiting()}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-[12px] font-extrabold transition active:scale-95 disabled:opacity-50 ${
                  accepting
                    ? "border border-sky-200 bg-white text-slate-700 hover:border-rose-200 hover:text-rose-600"
                    : "btn-primary !px-3.5 !py-2 !text-[12px]"
                }`}
              >
                {busyKey === "recruiting" ? "변경 중…" : accepting ? "크루원 더 이상 받지 않기" : "크루원 다시 받기"}
              </button>
            </section>
            <JoinRequestsPanel requests={pendingJoinRequests} crewId={crew.id} />
          </section>
        </div>
      ) : null}

      {tab === "info" ? (
        <div className="space-y-3" data-testid="crew-console-panel-info">
          {/* 3번 칸 — 기본정보 서브탭: 기본 정보 · 사진·커버·꾸미기 · 코드·링크 (우측 끝 ⇄ 로 순서 편집) */}
          {orderEdit === "sub" ? (
            renderOrderEditor("sub")
          ) : (
            <div className="flex items-center gap-1.5">
              <div
                data-testid="crew-info-subtabs"
                role="tablist"
                aria-label="기본정보 메뉴"
                className="no-scrollbar -ml-0.5 flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 snap-x snap-proximity overflow-x-auto px-0.5 py-0.5"
              >
                {subOrder.map((key) => {
                  const s = INFO_SUBTABS.find((x) => x.key === key);
                  if (!s) return null;
                  const active = infoSub === s.key;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`crew-info-subtab-${s.key}`}
                      data-info-subtab-active={active ? "true" : "false"}
                      onClick={() => setInfoSub(s.key)}
                      className={`inline-flex h-9 shrink-0 snap-start items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-2.5 text-[12px] leading-none transition-none ${
                        active
                          ? "border-blue-500 bg-blue-50 font-extrabold text-blue-700 ring-1 ring-inset ring-blue-500"
                          : "border-sky-100 bg-white font-bold text-slate-700 [@media(hover:hover)]:hover:border-sky-300 [@media(hover:hover)]:hover:bg-sky-50"
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
              {/* 우측 끝 고정 — 글자 없는 ⇄ 순서 이동 아이콘 버튼 */}
              <button
                type="button"
                data-testid="crew-info-subtab-order-edit"
                aria-label="서브탭 순서 편집"
                title="순서 편집"
                onClick={() => startOrderEdit("sub")}
                className="inline-flex h-9 w-9 shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-sky-50 p-0 text-blue-700 transition-colors hover:border-blue-300 hover:bg-sky-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 8h13" />
                  <path d="M14 5l3 3-3 3" />
                  <path d="M20 16H7" />
                  <path d="M10 13l-3 3 3 3" />
                </svg>
              </button>
            </div>
          )}

          {infoSub === "code" ? (
            <section className="panel space-y-2.5 p-4" data-testid="crew-info-code-panel">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[14px] font-extrabold text-slate-900">크루 코드</h2>
                <CrewCodeReveal
                  code={liveInviteCode}
                  testIdPrefix="console-crew-code"
                  label="코드 보기 · 복사"
                  buttonClassName="btn-ghost !px-3 !py-1.5 !text-[11.5px]"
                />
              </div>
              <div
                data-testid="crew-invite-code-editor"
                className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="crew-edit-invite-code" className="text-[11.5px] font-extrabold text-slate-800">
                    크루 코드 변경
                  </label>
                  <span className="text-[10.5px] text-slate-500">영문·숫자 6~8자 · 대문자 자동 변환</span>
                </div>
                <div className="mt-1.5 flex flex-nowrap items-center gap-1.5">
                  <input
                    id="crew-edit-invite-code"
                    data-testid="crew-invite-code-input"
                    className="field min-w-0 flex-1 !py-1.5 font-mono tracking-[0.16em] uppercase"
                    value={inviteCodeInput}
                    onChange={(e) => setInviteCodeInput(normalizeCrewCodeInput(e.target.value))}
                    placeholder="예) RUNNING"
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="크루 코드 (영문·숫자 6~8자)"
                  />
                  <button
                    type="button"
                    data-testid="crew-invite-code-save"
                    className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                    disabled={busyKey === "invite-code"}
                    onClick={() => void saveInviteCode()}
                  >
                    {busyKey === "invite-code" ? "저장 중…" : "코드 저장"}
                  </button>
                </div>
                <p className="mt-1 text-[10.5px] text-slate-500">
                  바꾸면 입장 링크가 바로{" "}
                  <b className="font-mono text-slate-700">/login?code={liveInviteCode}</b> 로 적용됩니다.
                </p>
              </div>
              <div
                data-testid="crew-invite-link-bar"
                className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2.5"
              >
                <div className="text-[10.5px] font-bold text-slate-500">크루 입장 링크</div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-slate-800">
                    {inviteLink}
                  </span>
                  <CopyButton
                    value={inviteLink}
                    label="링크 복사"
                    className="btn-ghost shrink-0 !px-2.5 !py-1.5 !text-[11.5px]"
                  />
                </div>
              </div>
            </section>
          ) : null}

          {infoSub === "photo" ? (
            <div className="space-y-3" data-testid="crew-info-photo-panel">
            <section className="panel space-y-2.5 p-4">
              {/* 크루 대표 사진 — 크루장·운영진 모두 등록·변경 가능 */}
              <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5">
                <div className="flex items-center gap-3">
                  <div data-testid="console-crew-avatar-preview" className="flex shrink-0">
                    <CrewEmblem
                      name={name || crew.name}
                      color={color}
                      avatarUrl={avatarUrl || null}
                      visualId={emblemDisplay.visualId}
                      size={52}
                      outerTestId="console-crew-avatar-ring"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-extrabold text-slate-800">크루 대표 사진</div>
                    <div className="mt-0.5 text-[10.5px] text-slate-500">카드 상단 원형 프로필</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <label className="btn-ghost cursor-pointer !py-1.5 !text-[11.5px]">
                        📷 사진 업로드
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          data-testid="crew-avatar-file"
                          onChange={(e) => {
                            void handleAvatarFile(e);
                          }}
                        />
                      </label>
                      {avatarUrl ? (
                        <button
                          type="button"
                          data-testid="crew-avatar-clear"
                          disabled={busyKey === "avatar"}
                          onClick={() => {
                            setAvatarUrl("");
                            void run("avatar", "/api/crew/settings", { avatarUrl: "" }, "크루 대표 사진을 삭제했습니다.");
                          }}
                          className="btn-ghost !px-2.5 !py-1.5 !text-[11.5px]"
                        >
                          삭제
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    data-testid="crew-avatar-url"
                    className="field min-w-0 flex-1 !py-1.5 !text-[11.5px]"
                    placeholder={
                      avatarUrl.startsWith("data:")
                        ? "사진 업로드됨 · 바꿀 이미지 주소(https://…)"
                        : "또는 이미지 주소(https://…)"
                    }
                    value={avatarUrl.startsWith("data:") ? "" : avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    data-testid="crew-avatar-save"
                    disabled={busyKey === "avatar"}
                    onClick={() =>
                      run("avatar", "/api/crew/settings", { avatarUrl }, "크루 대표 사진을 저장했습니다.")
                    }
                    className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                  >
                    {busyKey === "avatar" ? "저장 중…" : "적용"}
                  </button>
                </div>
              </div>

              {/* 크루방 히어로 카드 커버(단체사진) — 크루장·운영진이 업로드/교체/삭제 */}
              <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5" data-testid="console-crew-cover">
                <div className="flex items-center gap-3">
                  <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-sky-100 bg-gradient-to-br from-sky-100 to-blue-50">
                    {coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverUrl}
                        alt="크루방 커버 사진 미리보기"
                        className="h-full w-full object-cover object-center"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-[10px] font-bold text-slate-400">
                        커버 없음
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-extrabold text-slate-800">
                      크루방 커버 사진 <span className="font-bold text-slate-400">(단체사진)</span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-slate-500">
                      크루방 상단 히어로 카드 배경에 은은하게 깔려요
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <label className="btn-ghost cursor-pointer !py-1.5 !text-[11.5px]">
                        📷 {coverUrl ? "커버 교체" : "커버 업로드"}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          data-testid="crew-cover-file"
                          disabled={busyKey === "cover"}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) void handleCoverFile(file);
                          }}
                        />
                      </label>
                      {coverUrl ? (
                        <button
                          type="button"
                          data-testid="crew-cover-clear"
                          disabled={busyKey === "cover"}
                          onClick={() => void removeCover()}
                          className="btn-ghost !px-2.5 !py-1.5 !text-[11.5px]"
                        >
                          {busyKey === "cover" ? "저장 중…" : "삭제"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </section>
            {/* 크루 소개 카드 꾸미기 — 멤버십(구 설정) 탭에서 사진·커버·꾸미기 서브탭으로 이동 */}
            <section className="panel p-4" data-testid="crew-card-style-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-extrabold text-slate-900">🎨 크루 소개 카드 꾸미기</h2>
            <span
              className={`rounded-full px-2.5 py-1 text-[10.5px] font-bold ${
                subscribedForStyle
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-sky-50 text-slate-500"
              }`}
            >
              {subscribedForStyle ? "이용 중인 크루 사용 가능" : "🔒 현재 이용 불가"}
            </span>
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
            광장의 크루 탐색 카드와 크루 소개 카드에 적용됩니다.{" "}
            {subscribedForStyle
              ? "테두리와 글씨체를 골라 우리 크루만의 분위기를 만들어 보세요."
              : "이용 중인 크루만 적용할 수 있어요."}
          </p>
  
          <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <div>
              <div className="mb-1.5 text-[10.5px] font-bold tracking-wide text-slate-500">미리보기</div>
              <div className={`crew-card ${cardBorderClass(cardBorder)} p-4`}>
                <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-500">
                  <span>
                    📍 {regionLabel(region, regionCity)}
                    {extraRegions.length > 0 ? ` 외 ${extraRegions.length}곳` : ""}
                  </span>
                  <span className="text-blue-700">⚡ 활성 점수</span>
                </div>
                <div className={`mt-2 truncate text-[18px] font-extrabold text-slate-900 ${cardFontClass(cardFont)}`}>
                  {name || crew.name}
                </div>
                <div className="mt-0.5 truncate text-[12px] text-slate-500">{tagline || "한 줄 소개"}</div>
                <div className="mt-3 border-t border-sky-100 pt-2.5 text-[11px] text-slate-500">
                  크루원 {members.length}명 · 정기런 {regularRunInfo || "미등록"}
                </div>
              </div>
            </div>
  
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[11.5px] font-bold text-slate-700">테두리 테마</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CARD_BORDER_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      disabled={!subscribedForStyle}
                      onClick={() => setCardBorder(st.id)}
                      className={`rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                        cardBorder === st.id
                          ? "border-blue-500 bg-blue-50"
                          : "border-sky-100 bg-sky-50 hover:border-sky-300"
                      }`}
                    >
                      <span className="block text-[12px] font-extrabold text-slate-900">{st.label}</span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-slate-500">{st.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1.5 text-[11.5px] font-bold text-slate-700">글씨체 스타일</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CARD_FONT_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      disabled={!subscribedForStyle}
                      onClick={() => setCardFont(st.id)}
                      className={`rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                        cardFont === st.id
                          ? "border-blue-500 bg-blue-50"
                          : "border-sky-100 bg-sky-50 hover:border-sky-300"
                      }`}
                    >
                      <span className={`block truncate text-[13px] font-extrabold text-slate-900 ${cardFontClass(st.id)}`}>
                        {st.sample}
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-slate-500">
                        {st.label} · {st.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                {!subscribedForStyle && (
                  <span className="text-[11px] font-semibold text-amber-600">🔒 적용 불가</span>
                )}
                <button
                  type="button"
                  className="btn-primary !py-2 !text-[12.5px]"
                  disabled={!subscribedForStyle || busyKey === "card-style"}
                  onClick={() =>
                    run(
                      "card-style",
                      "/api/crew/settings",
                      { cardBorderStyle: cardBorder, cardFontStyle: cardFont },
                      "크루 소개 카드 스타일을 저장했습니다.",
                    )
                  }
                >
                  {busyKey === "card-style" ? "저장 중…" : "꾸미기 저장"}
                </button>
              </div>
            </div>
          </div>
            </section>
            {/* 원형 크루 엠블럼 테두리 — 광장 원형 그리드·상세 모달·홈·크루방 미리보기에 같이 적용 */}
            <section className="panel p-4" data-testid="crew-emblem-frame-section">
              <p className="text-[12px] leading-relaxed text-slate-500">
                광장 크루 탐색의 원형 심볼·상세 모달·홈 MY CREW 카드·크루방 히어로에 둘러지는 테두리예요. 기본 2종은 언제나 무료,
                나머지 10종은 크루 업적(인원·누적 거리·정기런·크루 뱃지·활성 점수 TOP 3)을 달성하면 자동으로 열립니다.
              </p>
              <div className="mt-3">
                <CrewEmblemFramePicker
                  crewId={crew.id}
                  crewName={name || crew.name}
                  crewColor={color}
                  crewAvatarUrl={avatarUrl || null}
                  initialFrame={emblemFrameState !== undefined ? emblemFrameState : emblemFrameProp}
                  stats={emblemStatsEff}
                  highlighted={emblemHighlightedEff}
                  glow={liveHero.glow}
                  onSaved={(next) => setEmblemFrameState(next)}
                  testIdPrefix="console-emblem-frame"
                />
              </div>
            </section>
            {/* 크루 카드 D-Day 배지 설정 — 자동/일정/대회 고르기 · ON/OFF */}
            <section className="panel p-4" data-testid="crew-dday-settings">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-extrabold text-slate-900">📌 크루 카드 D-Day 배지</h2>
                {dday ? (
                  <CrewDdayPill dday={dday} testId="crew-dday-preview" />
                ) : (
                  <span data-testid="crew-dday-preview-empty" className="text-[11px] font-bold text-slate-400">
                    지금은 표시할 다가오는 일정이 없어요
                  </span>
                )}
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                크루방·홈·광장의 크루 카드에 <b className="text-slate-700">D-12 · 창단 정모</b> 처럼 다가오는 일정·대회를
                보여 줍니다. 과거 날짜는 자동으로 숨겨지고, 크루방 캘린더에서 일정을 추가하면 여기에 바로 반영됩니다.
              </p>

              <label
                htmlFor="crew-dday-enabled"
                className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
              >
                <span>
                  <span className="block text-[12px] font-extrabold text-slate-800">크루 카드에 D-Day 배지 표시</span>
                  <span className="mt-0.5 block text-[10.5px] text-slate-500">끄면 모든 크루 카드에서 D-Day 배지가 숨겨집니다.</span>
                </span>
                <span className="relative inline-flex shrink-0">
                  <input
                    id="crew-dday-enabled"
                    type="checkbox"
                    data-testid="crew-dday-enabled-toggle"
                    className="peer sr-only"
                    checked={ddayEnabled}
                    onChange={(e) => setDdayEnabled(e.target.checked)}
                  />
                  <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300" />
                  <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
                </span>
              </label>

              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="D-Day 기준">
                {(
                  [
                    { id: "auto", label: "자동 · 가장 가까운 일정" },
                    { id: "event", label: "크루 일정 고르기" },
                    { id: "race", label: "대회 고르기" },
                  ] as const
                ).map((opt) => {
                  const active = ddaySource === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`crew-dday-mode-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => setDdaySource(opt.id)}
                      className={`inline-flex h-8 items-center rounded-full border px-3 text-[11.5px] font-extrabold transition ${
                        active
                          ? "border-blue-500 bg-blue-600 text-white"
                          : "border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {ddaySource === "auto" ? (
                <p className="mt-2 rounded-xl border border-sky-100 bg-white px-3 py-2 text-[11.5px] leading-relaxed text-slate-500">
                  고정한 일정이 있으면 그 일정을, 없으면 가장 가까운 <b className="text-slate-700">크루 일정 · 크루원 참가 대회 · 정기런</b>
                  을 자동으로 보여 줍니다.
                </p>
              ) : null}

              {ddaySource === "event" ? (
                ddayEventCandidates.length > 0 ? (
                  <div className="mt-2 space-y-1.5" data-testid="crew-dday-event-candidates">
                    {ddayEventCandidates.map((c) => {
                      const active = ddayPickKey === `event:${c.id}`;
                      return (
                        <button
                          key={c.key}
                          type="button"
                          data-testid={`crew-dday-candidate-event-${c.id}`}
                          aria-pressed={active}
                          onClick={() => setDdayPickKey(`event:${c.id}`)}
                          className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                            active ? "border-blue-500 bg-blue-50 ring-1 ring-blue-300" : "border-sky-100 bg-white hover:border-blue-300"
                          }`}
                        >
                          <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${active ? "border-blue-600 bg-blue-600" : "border-slate-300"}`}>
                            {active ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-extrabold text-slate-900">{c.label}</span>
                            <span className="mt-0.5 block text-[10.5px] text-slate-500">
                              {c.dateKey} · D-{c.daysUntil} · {c.sub}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-3 text-center text-[11.5px] text-slate-500" data-testid="crew-dday-event-empty">
                    다가오는 크루 일정이 없어요. 크루방 📅 캘린더에서 일정을 먼저 추가해 주세요.
                  </p>
                )
              ) : null}

              {ddaySource === "race" ? (
                ddayRaceCandidates.length > 0 ? (
                  <div className="mt-2 space-y-1.5" data-testid="crew-dday-race-candidates">
                    {ddayRaceCandidates.map((c) => {
                      const active = ddayPickKey === `race:${c.id}`;
                      return (
                        <button
                          key={c.key}
                          type="button"
                          data-testid={`crew-dday-candidate-race-${c.id}`}
                          aria-pressed={active}
                          onClick={() => setDdayPickKey(`race:${c.id}`)}
                          className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                            active ? "border-blue-500 bg-blue-50 ring-1 ring-blue-300" : "border-sky-100 bg-white hover:border-blue-300"
                          }`}
                        >
                          <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${active ? "border-blue-600 bg-blue-600" : "border-slate-300"}`}>
                            {active ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-extrabold text-slate-900">{c.label}</span>
                            <span className="mt-0.5 block text-[10.5px] text-slate-500">
                              {c.dateKey} · D-{c.daysUntil} · {c.sub}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-3 text-center text-[11.5px] text-slate-500" data-testid="crew-dday-race-empty">
                    다가오는 대회가 없어요. 크루원이 🏆 대회 일정에서 참가 신청하면 여기에 나타납니다.
                  </p>
                )
              ) : null}

              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  data-testid="crew-dday-save"
                  disabled={busyKey === "dday"}
                  onClick={() => saveDdaySettings()}
                  className="btn-primary !px-4 !py-2 !text-[12.5px]"
                >
                  {busyKey === "dday" ? "저장 중…" : "D-Day 설정 저장"}
                </button>
              </div>
            </section>
            </div>
          ) : null}

          {infoSub === "basic" ? (
            <section className="panel space-y-2 p-4" data-testid="crew-info-basic-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-extrabold text-slate-900">기본 정보</h2>
                <button
                  type="button"
                  data-testid="crew-settings-save"
                  className="btn-primary shrink-0 !px-3.5 !py-1.5 !text-[12px]"
                  disabled={busyKey === "settings"}
                  onClick={() => {
                    void run(
                      "settings",
                      "/api/crew/settings",
                      {
                        name,
                        tagline,
                        color,
                        region,
                        regionCity,
                        mainSpot,
                        extraRegions: extraRegions.map((r) => ({
                          region: r.region,
                          regionCity: r.regionCity ?? "",
                          mainSpot: r.mainSpot ?? "",
                        })),
                        description,
                        regularRunInfo,
                        instagramHandle,
                      },
                      "크루 정보를 저장했습니다.",
                    ).then(() => setInstagramHandle(normalizeInstagramHandle(instagramHandle)));
                  }}
                >
                  {busyKey === "settings" ? "저장 중…" : "정보 저장"}
                </button>
              </div>

              <div className="grid gap-1.5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <div>
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-name">
                    크루 이름
                  </label>
                  <input
                    id="crew-edit-name"
                    className="field !py-1.5"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-tagline">
                    한 줄 소개
                  </label>
                  <input
                    id="crew-edit-tagline"
                    className="field !py-1.5"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                  />
                </div>
                <div className="flex items-center gap-2 sm:flex-col sm:items-start sm:gap-1">
                  <label className="text-[11.5px] font-bold text-slate-700 sm:mb-1" htmlFor="crew-edit-color">
                    대표 색상
                  </label>
                  <input
                    id="crew-edit-color"
                    type="color"
                    className="h-9 w-14 cursor-pointer rounded-lg border border-sky-200 bg-transparent"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                <div>
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-region">
                    활동 지역 · 시/도
                  </label>
                  <select
                    id="crew-edit-region"
                    className="field !py-1.5"
                    value={region}
                    onChange={(e) => {
                      setRegion(e.target.value);
                      setRegionCity("");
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
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-region-city">
                    시/군/구
                  </label>
                  <select
                    id="crew-edit-region-city"
                    className="field !py-1.5"
                    value={regionCity}
                    onChange={(e) => setRegionCity(e.target.value)}
                  >
                    <option value="">선택해 주세요</option>
                    {cityOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-main-spot">
                    메인 활동 장소 <span className="font-normal text-slate-400">(선택)</span>
                  </label>
                  <input
                    id="crew-edit-main-spot"
                    className="field !py-1.5"
                    placeholder="예) 종합운동장"
                    value={mainSpot}
                    onChange={(e) => setMainSpot(e.target.value)}
                    maxLength={60}
                  />
                </div>
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2"
                data-testid="crew-extra-regions"
              >
                <span className="text-[11.5px] font-extrabold text-slate-800">
                  추가 활동 지역 <span className="font-semibold text-slate-400">(선택 · 최대 {MAX_EXTRA_REGIONS}곳)</span>
                </span>
                <button
                  type="button"
                  data-testid="crew-extra-region-add"
                  className="btn-ghost !px-2.5 !py-1 !text-[11px]"
                  disabled={extraRegions.length >= MAX_EXTRA_REGIONS}
                  onClick={() =>
                    setExtraRegions((cur) =>
                      cur.length >= MAX_EXTRA_REGIONS
                        ? cur
                        : [...cur, { region: PROVINCES[0].name, regionCity: "", mainSpot: "" }],
                    )
                  }
                >
                  ＋ 지역 추가 ({extraRegions.length}/{MAX_EXTRA_REGIONS})
                </button>
                {extraRegions.length > 0 ? (
                  <div className="w-full space-y-1.5">
                    {extraRegions.map((r, i) => {
                      const cities = citiesOfProvince(r.region);
                      return (
                        <div
                          key={i}
                          data-testid={`crew-extra-region-row-${i}`}
                          className="grid gap-1.5 sm:grid-cols-[1fr_1fr_1.2fr_auto]"
                        >
                          <select
                            data-testid={`crew-extra-region-province-${i}`}
                            aria-label={`추가 활동 지역 ${i + 1} 시/도`}
                            className="field !py-1.5 !text-[12px]"
                            value={r.region}
                            onChange={(e) => {
                              const nextRegion = e.target.value;
                              setExtraRegions((cur) =>
                                cur.map((x, xi) =>
                                  xi === i ? { ...x, region: nextRegion, regionCity: "" } : x,
                                ),
                              );
                            }}
                          >
                            {PROVINCES.map((p) => (
                              <option key={p.name} value={p.name}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <select
                            data-testid={`crew-extra-region-city-${i}`}
                            aria-label={`추가 활동 지역 ${i + 1} 시/군/구`}
                            className="field !py-1.5 !text-[12px]"
                            value={r.regionCity ?? ""}
                            onChange={(e) =>
                              setExtraRegions((cur) =>
                                cur.map((x, xi) => (xi === i ? { ...x, regionCity: e.target.value } : x)),
                              )
                            }
                          >
                            <option value="">시/군/구 선택</option>
                            {cities.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <input
                            data-testid={`crew-extra-region-spot-${i}`}
                            aria-label={`추가 활동 지역 ${i + 1} 메인 활동 장소`}
                            className="field !py-1.5 !text-[12px]"
                            placeholder="메인 활동 장소 (선택 · 예: 동탄 호수공원)"
                            value={r.mainSpot ?? ""}
                            maxLength={60}
                            onChange={(e) =>
                              setExtraRegions((cur) =>
                                cur.map((x, xi) => (xi === i ? { ...x, mainSpot: e.target.value } : x)),
                              )
                            }
                          />
                          <button
                            type="button"
                            data-testid={`crew-extra-region-remove-${i}`}
                            className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                            onClick={() => setExtraRegions((cur) => cur.filter((_, xi) => xi !== i))}
                          >
                            삭제
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="grid gap-1.5 sm:grid-cols-2">
                <div>
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-run">
                    정기런 안내
                  </label>
                  <input
                    id="crew-edit-run"
                    className="field !py-1.5"
                    placeholder="예) 매주 토요일 07:00 · 한강공원"
                    value={regularRunInfo}
                    onChange={(e) => setRegularRunInfo(e.target.value)}
                    maxLength={120}
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-instagram">
                    인스타그램 <span className="font-normal text-slate-400">(선택/공개)</span>
                  </label>
                  <div className="flex items-center overflow-hidden rounded-xl border border-[#cfe2fb] bg-white transition-colors focus-within:border-blue-500 focus-within:ring-[3px] focus-within:ring-blue-500/15">
                    <span className="flex shrink-0 items-center justify-center self-stretch border-r border-sky-100 bg-sky-50 px-3 text-[13px] font-extrabold text-blue-600">
                      @
                    </span>
                    <input
                      id="crew-edit-instagram"
                      className="w-full bg-transparent px-2.5 py-2 text-[0.875rem] text-slate-900 outline-none placeholder:text-slate-400"
                      maxLength={80}
                      placeholder="아이디만 입력 (예: runningcrew)"
                      value={instagramHandle}
                      onChange={(e) => setInstagramHandle(e.target.value)}
                      data-testid="crew-instagram"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-0.5 block text-[11.5px] font-bold text-slate-700" htmlFor="crew-edit-desc">
                  크루 소개 <span className="font-normal text-slate-400">(선택 · {CREW_DESCRIPTION_MAX}자 이내)</span>
                </label>
                <textarea
                  id="crew-edit-desc"
                  rows={2}
                  className="field resize-none !py-1.5"
                  placeholder="어떤 크루인지, 어떤 러닝을 함께하는지 소개해 주세요."
                  value={description}
                  onChange={(e) => setDescription(e.target.value.slice(0, CREW_DESCRIPTION_MAX))}
                  maxLength={CREW_DESCRIPTION_MAX}
                />
                <div className="mt-0.5 text-right text-[10.5px] font-semibold text-slate-500">
                  {description.length}/{CREW_DESCRIPTION_MAX}자
                </div>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "members" ? (
        <div className="space-y-5" data-testid="crew-console-panel-members">
      {pending && (
        <section className="panel relative overflow-hidden border-amber-200 p-5 sm:p-6" id="approval-status">
          <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-amber-100 blur-3xl" />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">⏳ 개설 승인 대기</span>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-slate-700">
                현재 {approvalCount} / {CREW_APPROVAL_THRESHOLD}명
              </span>
            </div>
            <h2 className="mt-3 text-lg font-extrabold text-slate-900 sm:text-xl">
              크루 개설 승인 대기 중 (현재 {approvalCount} / {CREW_APPROVAL_THRESHOLD}명) — 크루 코드로{" "}
              {CREW_APPROVAL_THRESHOLD}명이 모이면 자동으로 정식 승인됩니다!
            </h2>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-amber-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all"
                style={{ width: `${approvalPct}%` }}
              />
            </div>
            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
              <div className="text-[10px] font-bold text-blue-600">크루 초대 (크루 코드·링크는 버튼을 눌러 복사)</div>
              <div className="mt-1.5">
                <CrewCodeReveal
                  code={liveInviteCode}
                  inviteLink={inviteLink}
                  testIdPrefix="console-pending-code"
                  buttonClassName="btn-primary !px-3.5 !py-2 !text-[12.5px]"
                />
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-sky-100 bg-white p-3.5">
              <div className="text-[11px] font-bold text-slate-500">
                현재 합류 대기자 명단 ({approvalCount}명)
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {members.map((m) => (
                  <li
                    key={m.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-sky-50 px-2.5 py-1 text-[12px] font-bold text-slate-800"
                  >
                    <MemberAvatar name={m.name} avatarUrl={m.avatarUrl ?? null} size={20} ring={false} />
                    {m.name}
                    {m.crewRole === "owner" && (
                      <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                        크루장
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-slate-500">
              승인 전까지는 메인 홈의 다른 크루 둘러보기 · 광장 크루 탐색 · 대항전 랭킹 · 대항전 참전에 노출되지 않습니다.
              {CREW_APPROVAL_THRESHOLD}명이 모이면 자동으로 정식 승인되어 바로 노출이 시작됩니다.
            </p>
          </div>
        </section>
      )}
      <section className="panel p-4" data-testid="crew-members-management">
        <h2 className="text-[15px] font-extrabold text-slate-900">👥 크루원 · 역할 관리</h2>
        <p className="mt-1 text-[11.5px] text-slate-500">크루원 팀 배정 · 운영진 선임/해임 · 크루장 양도 · 내보내기를 관리합니다.</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-2.5 text-[12px]">
          <span className="font-bold text-slate-700">👑 역할 관리</span>
          <span className="text-[11.5px] text-slate-500">
            {canAssignRole
              ? "크루원을 운영진으로 선임·해임하고, 다른 크루원에게 크루장을 양도할 수 있어요."
              : "운영진은 일반 크루원 내보내기가 가능하며, 선임·해임·크루장 양도는 크루장만 할 수 있어요."}
          </span>
        </div>

        <div className="mt-3 overflow-x-auto" data-testid="crew-members-table-wrap">
          <table className="w-full min-w-[1040px] text-left text-[12px] whitespace-nowrap" data-testid="crew-members-table">
            <thead className="text-[11px] text-slate-500">
              <tr className="border-b border-sky-100">
                <th className="py-2 pr-3 font-bold whitespace-nowrap">크루원</th>
                <th className="py-2 pr-3 font-bold whitespace-nowrap">역할</th>
                <th className="py-2 pr-3 font-bold whitespace-nowrap">연락처</th>
                <th className="py-2 pr-3 font-bold whitespace-nowrap">팀</th>
                <th className="py-2 pr-3 font-bold whitespace-nowrap">가민</th>
                <th className="py-2 pr-3 text-right font-bold whitespace-nowrap">이번 시즌</th>
                <th className="py-2 pr-3 font-bold whitespace-nowrap">가입</th>
                {canRemoveMembers ? <th className="py-2 font-bold whitespace-nowrap">역할 · 관리</th> : null}
              </tr>
            </thead>
            <tbody>
              {members.length === 0 ? (
                <tr>
                  <td colSpan={canRemoveMembers ? 8 : 7} className="py-6 text-center text-slate-500">
                    아직 크루원이 없습니다. 크루 코드를 공유해 보세요.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.id} className="border-b border-sky-100" data-member-row={m.id}>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 font-bold whitespace-nowrap text-slate-900">
                          <MemberAvatar name={m.name} avatarUrl={m.avatarUrl ?? null} size={28} ring={false} />
                          {m.name}
                        </span>
                        {m.id === viewerId && (
                          <span className="shrink-0 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-slate-500">
                            나
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">{roleBadge(m.crewRole)}</td>
                    <td className="py-2.5 pr-3 font-mono whitespace-nowrap text-slate-700" data-testid={`member-phone-${m.id}`}>
                      {formatPhone(m.phone) || "-"}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <select
                        aria-label={`${m.name} 팀 배정`}
                        className="field !w-28 !px-2 !py-1.5 !text-[12px]"
                        value={m.teamId ?? ""}
                        onChange={async (e) => {
                          try {
                            await post(
                              "/api/crew/members",
                              { memberId: m.id, teamId: e.target.value || null },
                              `member-${m.id}`,
                            );
                            setMessage({ type: "ok", text: `${m.name} 팀을 바꿨습니다.` });
                            router.refresh();
                          } catch (err) {
                            setMessage({
                              type: "err",
                              text: err instanceof Error ? err.message : "오류가 발생했습니다.",
                            });
                          }
                        }}
                      >
                        <option value="">미배정</option>
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {m.garminConnected ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-emerald-700">
                          ⌚ 연동됨
                        </span>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold whitespace-nowrap text-blue-600" data-testid={`member-season-${m.id}`}>
                      <span className="whitespace-nowrap">
                        {formatKm(m.totalKm)}km
                        <span className="ml-1 text-[10px] font-normal text-slate-500">{m.runCount}회</span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-slate-500" data-testid={`member-joined-${m.id}`}>
                      {formatKoreanDate(isoToKstDateKey(m.joinedAt))}
                    </td>
                    {canRemoveMembers ? (
                      <td className="py-2.5 whitespace-nowrap">
                        {m.crewRole === "owner" ? (
                          <span className="text-[11px] font-semibold whitespace-nowrap text-slate-400">현재 크루장</span>
                        ) : (
                          <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap">
                            {canAssignRole && m.crewRole === "manager" ? (
                              <button
                                type="button"
                                data-testid={`demote-manager-${m.id}`}
                                className="btn-ghost !px-2.5 !py-1 !text-[11.5px] whitespace-nowrap"
                                disabled={busyKey === `role-${m.id}`}
                                onClick={() => setMemberRole(m, "member")}
                              >
                                {busyKey === `role-${m.id}` ? "처리 중…" : "운영진 해임"}
                              </button>
                            ) : null}
                            {canAssignRole && m.crewRole !== "manager" ? (
                              <button
                                type="button"
                                data-testid={`promote-manager-${m.id}`}
                                className="btn-ghost !px-2.5 !py-1 !text-[11.5px] whitespace-nowrap"
                                disabled={busyKey === `role-${m.id}`}
                                onClick={() => setMemberRole(m, "manager")}
                              >
                                {busyKey === `role-${m.id}` ? "처리 중…" : "운영진 선임"}
                              </button>
                            ) : null}
                            {canAssignRole ? (
                              <button
                                type="button"
                                data-testid={`transfer-owner-${m.id}`}
                                className="btn-ghost !px-2.5 !py-1 !text-[11.5px] whitespace-nowrap"
                                disabled={busyKey === `role-${m.id}`}
                                onClick={() => {
                                  setTransferDemote("manager");
                                  setTransferTarget({ id: m.id, name: m.name });
                                }}
                              >
                                👑 크루장 양도
                              </button>
                            ) : null}
                            {m.id !== viewerId && (m.crewRole !== "manager" || canAssignRole) ? (
                              <button
                                type="button"
                                data-testid={`console-remove-member-${m.id}`}
                                className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11.5px] font-bold whitespace-nowrap text-rose-600 transition hover:bg-rose-50"
                                disabled={busyKey === `remove-${m.id}`}
                                onClick={() => setRemoveTarget({ id: m.id, name: m.name })}
                              >
                                내보내기
                              </button>
                            ) : null}
                          </div>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 크루장 위임(넘기기) 확인 모달 */}
        <CrewModal
          open={transferTarget != null}
          onOpenChange={(open) => {
            if (!open) setTransferTarget(null);
          }}
          title="👑 크루장 넘기기"
          description={
            transferTarget ? (
              <>
                <b className="text-slate-800">{transferTarget.name}</b> 님에게 {crew.name} 크루장을 넘깁니다.
              </>
            ) : undefined
          }
          footer={
            <>
              <button
                type="button"
                className="btn-ghost !px-3.5 !py-2 !text-[12px]"
                disabled={busyKey === "transfer-owner"}
                onClick={() => setTransferTarget(null)}
              >
                취소
              </button>
              <button
                type="button"
                data-testid="transfer-confirm-btn"
                className="btn-primary !px-3.5 !py-2 !text-[12px]"
                disabled={busyKey === "transfer-owner"}
                onClick={confirmTransferOwner}
              >
                {busyKey === "transfer-owner" ? "넘기는 중…" : "크루장 넘기기 확인"}
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-800">
              크루장을 넘기면 크루 정보·시즌·크루원·운영진 관리 권한이 {transferTarget?.name ?? "대상 크루원"} 님에게
              이동합니다. 되돌리려면 새 크루장이 다시 넘겨주어야 해요.
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-bold text-slate-700">{isOwner ? "위임 후 내 역할" : "현재 크루장 전환 역할"}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="transfer-demote-manager"
                  aria-pressed={transferDemote === "manager"}
                  className={`rounded-xl border px-3 py-2.5 text-left text-[12px] font-bold transition-colors ${
                    transferDemote === "manager"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-sky-50/60 text-slate-600 hover:border-sky-300"
                  }`}
                  onClick={() => setTransferDemote("manager")}
                >
                  {isOwner ? "운영진으로 전환" : "현재 크루장 → 운영진"}
                  <span className="mt-0.5 block text-[10.5px] font-normal text-slate-500">
                    크루 운영을 계속 도울 수 있어요
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="transfer-demote-member"
                  aria-pressed={transferDemote === "member"}
                  className={`rounded-xl border px-3 py-2.5 text-left text-[12px] font-bold transition-colors ${
                    transferDemote === "member"
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-sky-50/60 text-slate-600 hover:border-sky-300"
                  }`}
                  onClick={() => setTransferDemote("member")}
                >
                  {isOwner ? "일반 크루원으로 전환" : "현재 크루장 → 일반 크루원"}
                  <span className="mt-0.5 block text-[10.5px] font-normal text-slate-500">
                    일반 크루원으로 남아요
                  </span>
                </button>
              </div>
            </div>
          </div>
        </CrewModal>

        {/* 크루원 내보내기 확인 모달 */}
        <CrewModal
          open={removeTarget != null}
          onOpenChange={(open) => {
            if (!open && busyKey !== "remove-member") setRemoveTarget(null);
          }}
          title="👥 크루원 내보내기"
          description={
            removeTarget
              ? `${removeTarget.name} 님을 이 크루에서 내보낼까요? 계정은 유지되고 무소속 회원이 됩니다.`
              : undefined
          }
          footer={
            <>
              <button
                type="button"
                className="btn-ghost !px-3.5 !py-2 !text-[12px]"
                disabled={busyKey === "remove-member"}
                onClick={() => setRemoveTarget(null)}
              >
                취소
              </button>
              <button
                type="button"
                data-testid="console-remove-confirm"
                className="rounded-xl bg-rose-500 px-3.5 py-2 text-[12px] font-extrabold text-white transition hover:bg-rose-600 disabled:opacity-50"
                disabled={busyKey === "remove-member"}
                onClick={() => void confirmRemoveMember()}
              >
                {busyKey === "remove-member" ? "내보내는 중…" : "내보내기"}
              </button>
            </>
          }
        >
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-rose-700">
            내보낸 크루원은 무소속 회원이 되며, 다시 크루 코드로 가입 신청할 수 있습니다.
          </p>
        </CrewModal>
      </section>
        </div>
      ) : null}

      {tab === "teams" ? (
        <div className="space-y-5" data-testid="crew-console-panel-teams">
      {/* 팀 & 크루원 */}
      <section className="panel p-4">
        <h2 className="text-[15px] font-extrabold text-slate-900">⚔️ 팀 &amp; 크루원</h2>

        <div className="no-scrollbar mt-3 flex snap-x snap-proximity gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
          {teams.map((t) => (
            <div key={t.id} className="panel-soft min-w-[160px] shrink-0 snap-start p-3.5 sm:min-w-0">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[14px] font-extrabold text-slate-900">
                  <span className="h-3 w-3 rounded-full" style={{ background: t.color }} />
                  {t.name}
                </span>
                <span className="text-[11px] text-slate-500">{t.memberCount}명</span>
              </div>
              <div className="mt-1 text-xl font-extrabold" style={{ color: t.color }}>
                {formatKm(t.totalKm)}
                <span className="ml-1 text-[11px] font-bold text-slate-500">km</span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="new-team-name">
              새 팀 이름 (예: A팀)
            </label>
            <input
              id="new-team-name"
              className="field"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              placeholder="팀 이름"
            />
          </div>
          <div>
            <span className="mb-1 block text-[12px] font-bold text-slate-700">색상</span>
            <div className="flex gap-1.5">
              {TEAM_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`팀 색상 ${c}`}
                  onClick={() => setNewTeamColor(c)}
                  className={`h-8 w-8 rounded-full ring-2 ring-offset-2 ring-offset-white ${
                    newTeamColor === c ? "ring-white" : "ring-transparent"
                  }`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={busyKey === "team-add" || !newTeamName.trim()}
            onClick={async () => {
              try {
                await post(
                  "/api/crew/teams",
                  { name: newTeamName.trim(), color: newTeamColor },
                  "team-add",
                );
                setNewTeamName("");
                setMessage({ type: "ok", text: "팀을 만들었습니다." });
                router.refresh();
              } catch (err) {
                setMessage({
                  type: "err",
                  text: err instanceof Error ? err.message : "오류가 발생했습니다.",
                });
              }
            }}
          >
            {busyKey === "team-add" ? "추가 중…" : "팀 추가"}
          </button>
        </div>
      </section>
      {/* 시즌 참전 + 크루 룰 */}
      <section className="panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">🏁 시즌 참전 &amp; 크루 룰</h2>
          {season && (
            <span className="text-[11px] text-slate-500">
              {season.name} · {formatKoreanDate(season.startDate)} ~ {formatKoreanDate(season.endDate)} ·{" "}
              <span
                className={
                  season.phase === "active"
                    ? "font-bold text-emerald-700"
                    : season.phase === "scheduled"
                      ? "font-bold text-amber-600"
                      : "font-bold text-slate-700"
                }
              >
                {season.phase === "active" ? "진행 중" : season.phase === "scheduled" ? "시작 전" : "종료"}
              </span>
            </span>
          )}
        </div>

        {!season ? (
          <p className="mt-3 text-[13px] text-slate-500">진행 중인 시즌이 없습니다.</p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <span
                className={`rounded-full px-3 py-1 text-[12px] font-extrabold ${
                  entry ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-slate-700"
                }`}
              >
                {season.phase === "ended"
                  ? entry
                    ? "지난 시즌 참전 (종료)"
                    : "지난 시즌 미참전 (종료)"
                  : season.phase === "scheduled"
                    ? entry
                      ? "참전 접수 완료 · 시작 전"
                      : "참전 신청 가능 · 시작 전"
                    : entry
                      ? "이번 시즌 참전 중"
                      : "이번 시즌 미참전"}
              </span>
              {season.phase === "ended" ? (
                <Link href="/hall" className="btn-ghost !px-3 !py-1.5 !text-[12px]">
                  🏆 명예의 전당에서 결과 보기 →
                </Link>
              ) : entry ? (
                <button
                  type="button"
                  className="btn-danger !px-3 !py-1.5 !text-[12px]"
                  disabled={busyKey === "season-leave"}
                  onClick={() =>
                    run(
                      "season-leave",
                      "/api/crew/season",
                      { joined: false },
                      "시즌 참전을 취소했습니다.",
                    )
                  }
                >
                  참전 취소
                </button>
              ) : pending ? (
                <span className="rounded-full bg-amber-50 px-3 py-1 text-[12px] font-bold text-amber-700">
                  🔒 크루 개설 승인 완료 후 참전할 수 있어요
                </span>
              ) : (
                <button
                  type="button"
                  className="btn-primary !px-3 !py-1.5 !text-[12px]"
                  disabled={busyKey === "season-join"}
                  onClick={() =>
                    run(
                      "season-join",
                      "/api/crew/season",
                      { joined: true, teamTargetKm: Number(targetKm) || 200 },
                      "이번 시즌에 참전했습니다!",
                    )
                  }
                >
                  시즌 참전하기
                </button>
              )}
            </div>

            <div className="mt-4 space-y-3 rounded-xl border border-sky-100 bg-sky-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-extrabold text-slate-900">크루 전용 룰 (시즌 기본 룰 덮어쓰기)</span>
                <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-blue-600"
                    checked={useDefaults}
                    onChange={(e) => setUseDefaults(e.target.checked)}
                  />
                  시즌 기본 룰 사용 (끄면 크루 전용 룰)
                </label>
              </div>

              <p className="text-[11px] leading-relaxed text-slate-500">
                이 룰은 시즌·대항전 점수에만 적용됩니다. 개인 마일리지(오늘·이번 달·내 훈련 러닝 기록)에는 실제 거리가 그대로 반영되고, 비워 둔 항목은 제한 없음으로 동작합니다.
              </p>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="target-km">
                    팀 목표 거리 (km)
                  </label>
                  <input
                    id="target-km"
                    type="number"
                    min="0"
                    step="10"
                    className="field"
                    value={targetKm}
                    onChange={(e) => setTargetKm(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="min-dist">
                    최소 거리 (km)
                  </label>
                  <input
                    id="min-dist"
                    type="number"
                    step="0.1"
                    min="0"
                    className="field"
                    disabled={useDefaults}
                    placeholder={
                      season.defaults.minDistanceKm === null
                        ? "미설정(제한 없음)"
                        : `기본 ${season.defaults.minDistanceKm}`
                    }
                    value={useDefaults ? "" : minDistance}
                    onChange={(e) => setMinDistance(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="daily-max">
                    일일 최대 인정 (km)
                  </label>
                  <input
                    id="daily-max"
                    type="number"
                    step="0.5"
                    min="1"
                    className="field"
                    disabled={useDefaults}
                    placeholder={
                      season.defaults.dailyMaxKm === null ? "미설정(무제한)" : `기본 ${season.defaults.dailyMaxKm}`
                    }
                    value={useDefaults ? "" : dailyMax}
                    onChange={(e) => setDailyMax(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="weekend-bonus">
                    주말 보너스 배율
                  </label>
                  <input
                    id="weekend-bonus"
                    type="number"
                    step="0.05"
                    min="1"
                    max="3"
                    className="field"
                    disabled={useDefaults}
                    placeholder={
                      season.defaults.weekendBonusMultiplier === null
                        ? "미설정(1배)"
                        : `기본 ${season.defaults.weekendBonusMultiplier}`
                    }
                    value={useDefaults ? "" : weekendBonus}
                    onChange={(e) => setWeekendBonus(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-bold text-slate-500">인정 종목</span>
                <div className="flex flex-wrap gap-2">
                  {ACTIVITY_CATEGORIES.map((c) => {
                    const checked = useDefaults
                      ? season.defaults.allowedTypes.includes(c)
                      : allowedTypes.includes(c);
                    return (
                      <label
                        key={c}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] font-semibold ${
                          checked
                            ? "border-blue-400 bg-blue-50 text-blue-700"
                            : "border-sky-200 bg-sky-50 text-slate-500"
                        } ${useDefaults ? "opacity-70" : ""}`}
                      >
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-blue-600"
                          disabled={useDefaults}
                          checked={checked}
                          onChange={(e) => {
                            setAllowedTypes((prev) =>
                              e.target.checked ? [...new Set([...prev, c])] : prev.filter((x) => x !== c),
                            );
                          }}
                        />
                        {CATEGORY_LABELS[c]}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  className="btn-primary !py-2 !text-[12px]"
                  disabled={busyKey === "season-save" || season.phase === "ended" || pending}
                  onClick={() =>
                    run(
                      "season-save",
                      "/api/crew/season",
                      {
                        joined: true,
                        teamTargetKm: Number(targetKm) || 200,
                        allowedTypes: useDefaults ? null : allowedTypes,
                        minDistanceKm: useDefaults || minDistance.trim() === "" ? null : Number(minDistance),
                        dailyMaxKm: useDefaults || dailyMax.trim() === "" ? null : Number(dailyMax),
                        weekendBonusMultiplier:
                          useDefaults || weekendBonus.trim() === "" ? null : Number(weekendBonus),
                      },
                      "시즌 참전·크루 룰을 저장했습니다.",
                    )
                  }
                >
                  {busyKey === "season-save" ? "저장 중…" : "참전 & 룰 저장"}
                </button>
              </div>
            </div>
          </>
        )}
      </section>
        </div>
      ) : null}

      {tab === "badges" ? (
        <div className="space-y-5" data-testid="crew-console-panel-badges">
          <CrewBadgeBoard badges={crewBadges} />
          <section className="panel p-4 sm:p-5" data-testid="crew-badge-stats-summary">
            <h2 className="text-[14px] font-extrabold text-slate-900">📊 크루 뱃지 판정 데이터</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
              서버 실데이터로 자동 계산됩니다 — DB에 기록이 없는 항목은 0으로 정직하게 표시됩니다.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { label: "승인 크루원", value: `${crewBadgeStats.memberCount}명`, testId: "crew-badge-stat-members" },
                { label: "이번 달 마일리지", value: `${formatKm(crewBadgeStats.monthlyKm)}km`, testId: "crew-badge-stat-monthly" },
                { label: "누적 마일리지", value: `${formatKm(crewBadgeStats.totalKm)}km`, testId: "crew-badge-stat-total" },
                {
                  label: "같은 대회 최다 참가",
                  value: `${crewBadgeStats.maxRaceTogether}명`,
                  sub: crewBadgeStats.maxRaceTogetherLabel ?? undefined,
                  testId: "crew-badge-stat-race",
                },
                { label: "Sub-3 주자", value: `${crewBadgeStats.sub3Count}명`, testId: "crew-badge-stat-sub3" },
                { label: "정기런 개최", value: `${crewBadgeStats.regularRunCount}회`, testId: "crew-badge-stat-regular" },
                { label: "누적 출석", value: `${crewBadgeStats.attendanceCount}회`, testId: "crew-badge-stat-attendance" },
                { label: "게시판 글", value: `${crewBadgeStats.postCount}건`, testId: "crew-badge-stat-posts" },
                {
                  label: "크루대항전 참전",
                  value: `${crewBadgeStats.seasonCount}회`,
                  sub: crewBadgeStats.bestSeasonRank ? `최고 ${crewBadgeStats.bestSeasonRank}위` : "순위 없음",
                  testId: "crew-badge-stat-seasons",
                },
              ].map((s) => (
                <div
                  key={s.testId}
                  data-testid={s.testId}
                  className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
                >
                  <div className="text-[10.5px] font-bold text-slate-500">{s.label}</div>
                  <div className="mt-0.5 text-[15px] font-extrabold tabular-nums text-slate-900">{s.value}</div>
                  {s.sub ? <div className="mt-0.5 truncate text-[10px] font-semibold text-slate-400">{s.sub}</div> : null}
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {tab === "settings" ? (
        <div className="space-y-5" data-testid="crew-console-panel-settings">
      {/* 요금제 */}
      <section className="panel p-4" id="plans">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">💳 멤버십 · 요금제</h2>
          <span className="chip text-slate-700">
            {plan.name} 플랜 · {plan.free ? "무료" : "오픈 예정"}
          </span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
          지금은 모든 크루가 <b className="text-slate-800">베이직(무료)</b> 플랜을 인원 제한 없이 자유롭게 이용할 수
          있어요. 추가 플랜은 오픈 예정입니다.
        </p>
        <div className="no-scrollbar mt-3 flex snap-x snap-proximity gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible">
          {CREW_PLANS.map((p) => {
            const current = p.id === crew.plan;
            const locked = !p.available;
            return (
              <div
                key={p.id}
                id={`plan-card-${p.id}`}
                className={`min-w-[230px] shrink-0 snap-start rounded-xl border p-3.5 md:min-w-0 ${
                  current
                    ? "border-blue-400 bg-blue-50"
                    : locked
                      ? "border-slate-200 bg-slate-100/70 opacity-60"
                      : "border-sky-100 bg-sky-50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-[14px] font-extrabold ${locked ? "text-slate-500" : "text-slate-900"}`}>
                    {p.name}
                  </span>
                  {current ? (
                    <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                      현재 플랜
                    </span>
                  ) : locked ? (
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-extrabold text-slate-500">
                      오픈 예정
                    </span>
                  ) : null}
                </div>
                <div className={`mt-1 text-xl font-extrabold ${locked ? "text-slate-400" : "text-blue-600"}`}>
                  {p.priceLabel}
                </div>
                <div className={`mt-0.5 text-[11px] ${locked ? "text-slate-400" : "text-slate-600"}`}>{p.tagline}</div>
                <ul className={`mt-2 space-y-1 text-[11px] ${locked ? "text-slate-400" : "text-slate-700"}`}>
                  {p.features.map((f) => (
                    <li key={f}>· {f}</li>
                  ))}
                </ul>
                {current ? (
                  <span className="mt-3 block w-full rounded-xl bg-blue-600 px-3 py-2 text-center text-[12px] font-bold text-white">
                    사용 중
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="mt-3 w-full cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-[12px] font-bold text-slate-400"
                  >
                    오픈 예정
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          ※ 베이직(무료)은 인원 제한 없이 이용할 수 있습니다. 추가 플랜과 결제 연동은 추후 오픈됩니다.
        </p>
      </section>
        </div>
      ) : null}

      {/* 크루 대표 사진 — 인스타그램형 원형 크롭·줌 편집 모달 */}
      <AvatarCropModal
        file={avatarFile}
        open={avatarFile != null}
        pending={busyKey === "avatar"}
        onClose={() => setAvatarFile(null)}
        onApply={(dataUrl) => void applyCroppedAvatar(dataUrl)}
      />
    </div>
  );
}
