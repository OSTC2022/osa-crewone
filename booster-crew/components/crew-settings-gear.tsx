"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { BadgeEmblem } from "@/components/badge-emblem";
import { ColorSlideBar } from "@/components/color-slide-bar";
import { CrewAvatar } from "@/components/crew-avatar";
import { PHOTO_DELETE_BTN_CLASS, PHOTO_UPLOAD_BTN_CLASS } from "@/components/photo-action-btn";
import { CrewEmblem } from "@/components/crew-emblem";
import { MileageThemeBox, MonthlyMileageGauge } from "@/components/crew-card";
import { CrewEmblemFramePicker } from "@/components/crew-emblem-frame-picker";
import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { KakaoShareCopyButton, resolvePublicCalendarShareUrl } from "@/components/kakao-share-copy-button";
import { formatMessage } from "@/lib/i18n/messages";
import { buildCalendarShareUrl, clientShareOrigin } from "@/lib/share-links";
import { compressCoverImage, compressSquareImage } from "@/components/image-uploader";
import { UnlockInfoBox } from "@/components/unlock-info";
import { normalizeCrewCodeInput, validateCustomCrewCode } from "@/lib/crew-code";
import { sortUnlockedFirst } from "@/lib/unlocked-first";
import {
  CREW_MILEAGE_THEMES,
  crewMileageThemeProgress,
  getCrewMileageTheme,
  isCrewMileageThemeUnlocked,
  type CrewMileageMissionStats,
} from "@/lib/crew-mileage-themes";
import {
  CREW_CARD_DISPLAY_ITEMS,
  CREW_CARD_GLOWS,
  CREW_CARD_MAX_PICKED_BADGES,
  CREW_CARD_TOP_COLORS,
  CREW_MEMBER_VISIBILITIES,
  DEFAULT_CREW_CARD_CUSTOMIZATION,
  crewCardGlowClass,
  crewCardTierLockLabel,
  crewCardTierProgress,
  crewCardTopBarBackground,
  isCrewCardTierUnlocked,
  parseCrewCardCustomization,
  resolveCrewCardCustomization,
  type CrewCardCustomization,
  type CrewCardUnlockStats,
} from "@/lib/crew-card-custom";
import { countEarnedCrewBadges, pickTopEarnedCrewBadges, type CrewBadgeResult } from "@/lib/crew-badges";
import type { CrewEmblemFrameId, CrewEmblemStats, CrewEmblemVisualId } from "@/lib/crew-emblem-frames";
import { resolveCrewEmblemDisplay } from "@/lib/crew-emblem-frames";

/** 1줄 가로 슬라이드 옵션 줄 (MY CARD 꾸미기와 동일한 리듬) */
const H_SLIDE_CLASS =
  "flex flex-nowrap items-stretch gap-2 overflow-x-auto pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function CopyIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  );
}

function PencilIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function KeyIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="7.5" cy="15.5" r="3.5" />
      <path d="M10 13 20 3" />
      <path d="M16 7l3 3" />
      <path d="M13 10l2.5 2.5" />
    </svg>
  );
}

function LinkIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 4.93" />
      <path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13 19.07" />
    </svg>
  );
}

function LockIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/**
 * 크루방 히어로 카드 · MY CREW 카드 우측 상단 `⚙` 톱니바퀴 버튼 (크루장·운영진·플랫폼 관리자 전용)
 *  · MY CARD `⚙ 내 카드 설정` 처럼 — 상단 실시간 MY CREW 카드 미리보기 + 가로 슬라이드 꾸미기 옵션
 *    (포인트 색상·상단 바 / 테두리·글로우 / 대표 크루 뱃지) · 크루 뱃지 해금형(lib/crew-card-custom.ts)
 *  · 크루 코드 · 초대링크는 아이콘 + 짧은 라벨 + 복사/변경 아이콘의 1줄 컴팩트 바로 정리
 *  · 커버 사진 · 크루 뱃지 전체 보기 링크 유지
 *  · 저장 성공 → 상단 고정 플로팅 토스트(2.2초, CLS 0) + router.refresh() 로 카드 즉시 반영
 */
export function CrewSettingsGear({
  crewId,
  inviteCode,
  inviteLink,
  coverUrl = "",
  testIdPrefix = "room-hero-gear",
  crewBadges = [],
  crewName = "",
  crewTagline = "",
  crewColor = "#2563eb",
  crewAvatarUrl = null,
  crewBorderClass = "",
  crewFontClass = "",
  cardCustomization,
  monthlyKm,
  monthlyTargetKm,
  mileageStats,
  emblemFrame = null,
  emblemStats,
  emblemHighlighted = false,
  emblemGlow = null,
  onCardStyleSaved,
  onEmblemFrameSaved,
  onCoverChange,
  onAvatarChange,
  onOpen,
  compact = false,
  stopPropagation = false,
}: {
  crewId: string;
  inviteCode: string;
  inviteLink: string;
  coverUrl?: string;
  testIdPrefix?: string;
  crewBadges?: CrewBadgeResult[];
  crewName?: string;
  crewTagline?: string;
  crewColor?: string;
  crewAvatarUrl?: string | null;
  crewBorderClass?: string;
  crewFontClass?: string;
  cardCustomization?: CrewCardCustomization;
  /** 상단 미리보기 마일리지 창 값 (MY CREW 카드 하단과 동일 — 없으면 0 / 300km) */
  monthlyKm?: number;
  monthlyTargetKm?: number;
  /** 마일리지 창 색상 해금 미션 진행률용 크루 통계 — 없으면 0으로 간주 */
  mileageStats?: {
    memberCount?: number;
    attendanceCount?: number;
    totalKm?: number;
  };
  /** 원형 크루 엠블럼 테두리 저장값 (null = 자동) */
  emblemFrame?: string | null;
  /** 원형 엠블럼 테두리 해금 통계 (순위·정기런·크루 뱃지 수) — 없으면 mileageStats·crewBadges 로 보완 */
  emblemStats?: CrewEmblemStats;
  /** 활성 점수 TOP 3 — 저장값이 없을 때 자동 골드 강조 */
  emblemHighlighted?: boolean;
  /** 크루 목표 달성 글로우 (저장값이 없을 때 자동 표시) */
  emblemGlow?: "blue" | "gold" | null;
  /** 광장 상세 모달 등 — 카드 꾸미기 저장 직후 부모 모달 카드에 즉시 반영용 콜백 */
  onCardStyleSaved?: (next: CrewCardCustomization) => void;
  /** 원형 엠블럼 테두리 저장 직후 부모(그리드·모달)에 즉시 반영용 콜백 */
  onEmblemFrameSaved?: (next: CrewEmblemFrameId, stats: CrewEmblemStats) => void;
  /** 커버 사진 업로드·삭제 직후 부모 모달 앞·뒷면 즉시 반영용 콜백 */
  onCoverChange?: (url: string) => void;
  /** 크루 심볼 업로드·삭제 직후 부모(광장 원형 그리드 등) 즉시 반영용 콜백 */
  onAvatarChange?: (url: string | null) => void;
  /** ⚙ 모달을 여는 순간 부모가 뱃지 등 데이터를 미리 불러올 수 있게 알린다 */
  onOpen?: () => void;
  /** 광장 원형 그리드 타일용 — 26×26 정원 ⚙ 배지(흰 배경·얇은 테두리·부드러운 그림자) */
  compact?: boolean;
  /** 타일·카드 클릭과 충돌하지 않도록 ⚙ 클릭 이벤트 전파를 중단한다 */
  stopPropagation?: boolean;
}) {
  const { locale, m } = useI18n();
  const sg = m.settingsGear;
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const symbolInputRef = useRef<HTMLInputElement>(null);
  const lockedInfoRef = useRef<HTMLDivElement>(null);
  const themeRowRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const [open, setOpen] = useState(false);
  // 서버 props 를 기본값으로 쓰고, 저장 직후에는 로컬 오버라이드로 히어로·모달에 즉시 반영한다
  const [codeOverride, setCodeOverride] = useState<string | null>(null);
  const [coverOverride, setCoverOverride] = useState<string | null>(null);
  // 원형 크루 심볼(로고) — undefined = 서버 props 사용, null = 삭제됨, string = data URL 즉시 반영
  const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(undefined);
  const [codeInput, setCodeInput] = useState("");
  const [editingCode, setEditingCode] = useState(false);
  const [busy, setBusy] = useState<"code" | "cover" | "delete" | "style" | "symbol" | "symbolDelete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [styleError, setStyleError] = useState<string | null>(null);
  // 잠긴 마일리지 색상 칩을 누르면 아래 인라인 안내 카드로 해금 미션·진행률을 보여 준다
  const [lockedThemeId, setLockedThemeId] = useState<string | null>(null);
  // 잠긴 포인트 색상·글로우를 탭하면 그 줄 아래에 해금 조건·현재 진행률 안내 박스를 보여 준다 (모바일 탭 대응)
  const [lockedStyle, setLockedStyle] = useState<{ group: "topColor" | "glow"; id: string } | null>(null);
  // 단일 MY CREW 미리보기 카드 안 원형 엠블럼 테두리 — CrewEmblemFramePicker 의 선택/잠김 미리보기와 실시간 연결
  const [emblemPreview, setEmblemPreview] = useState<{ visualId: CrewEmblemVisualId; locked: boolean }>({
    visualId: "default",
    locked: false,
  });
  const [toast, setToast] = useState<{ text: string; seq: number } | null>(null);
  const [style, setStyle] = useState<CrewCardCustomization>(() =>
    cardCustomization ? { ...cardCustomization } : { ...DEFAULT_CREW_CARD_CUSTOMIZATION },
  );
  const code = codeOverride ?? inviteCode;
  const cover = coverOverride ?? coverUrl;
  const avatar = avatarOverride !== undefined ? avatarOverride : crewAvatarUrl;

  const earnedCount = countEarnedCrewBadges(crewBadges);
  const unlockStats: CrewCardUnlockStats = {
    earnedBadges: earnedCount,
    unlockAll: Boolean(style.adminUnlockAll),
    memberCount: mileageStats?.memberCount ?? 0,
    attendanceCount: mileageStats?.attendanceCount ?? 0,
    totalKm: mileageStats?.totalKm ?? 0,
  };
  const resolved = resolveCrewCardCustomization(style, unlockStats);
  const missionStats: CrewMileageMissionStats = {
    memberCount: unlockStats.memberCount,
    attendanceCount: unlockStats.attendanceCount,
    totalKm: unlockStats.totalKm,
    earnedBadges: unlockStats.earnedBadges,
    ...(unlockStats.unlockAll ? { unlockAll: true } : {}),
  };
  const unlockedThemeCount = CREW_MILEAGE_THEMES.filter((t) => isCrewMileageThemeUnlocked(t, missionStats)).length;
  // 해금된(사용 가능한) 꾸미기 옵션을 앞으로, 잠긴 옵션을 뒤로 — 각 그룹 안에서는 기존 정의 순서 유지
  const topColorOptions = sortUnlockedFirst(CREW_CARD_TOP_COLORS, (o) =>
    isCrewCardTierUnlocked(o.tier, unlockStats),
  );
  const glowOptions = sortUnlockedFirst(CREW_CARD_GLOWS, (o) => isCrewCardTierUnlocked(o.tier, unlockStats));
  const mileageThemeOptions = sortUnlockedFirst(CREW_MILEAGE_THEMES, (t) =>
    crewMileageThemeProgress(t, missionStats).unlocked,
  );
  const lockedTheme = lockedThemeId ? getCrewMileageTheme(lockedThemeId) : null;
  const lockedThemeProgress = lockedTheme ? crewMileageThemeProgress(lockedTheme, missionStats) : null;
  // 원형 크루 엠블럼 테두리 해금 통계 — 순위·정기런·크루 뱃지 수는 emblemStats, 나머지는 실측 통계로 보완
  const emblemStatsEff: CrewEmblemStats = {
    memberCount: mileageStats?.memberCount || emblemStats?.memberCount || 0,
    totalKm: mileageStats?.totalKm || emblemStats?.totalKm || 0,
    regularRunCount: emblemStats?.regularRunCount ?? 0,
    attendanceCount: mileageStats?.attendanceCount || emblemStats?.attendanceCount || 0,
    earnedBadges: Math.max(earnedCount, emblemStats?.earnedBadges ?? 0),
    scoreRank: emblemStats?.scoreRank ?? null,
    totalCrews: emblemStats?.totalCrews ?? null,
    ...(emblemStats?.unlockAll || style.adminUnlockAll ? { unlockAll: true } : {}),
  };
  const previewGlowClass = crewCardGlowClass(resolved.glow) ?? "";
  // 저장된 상태에서 자동/선택으로 그려질 엠블럼 테두리 — 모달을 열 때 미리보기 기본값
  const savedEmblemVisualId = resolveCrewEmblemDisplay({
    stored: emblemFrame,
    stats: emblemStatsEff,
    highlighted: emblemHighlighted,
    glow: emblemGlow,
  }).visualId;
  function handleEmblemPreview(visualId: CrewEmblemVisualId, info: { locked: boolean; dirty: boolean }) {
    setEmblemPreview((prev) =>
      prev.visualId === visualId && prev.locked === info.locked ? prev : { visualId, locked: info.locked },
    );
  }
  const earnedBadges = crewBadges.filter((b) => b.earned);
  const pickedIds = resolved.badgeIds.filter((id) => earnedBadges.some((b) => b.id === id));
  const pickedSet = new Set(pickedIds);
  const previewBadges = [
    ...earnedBadges.filter((b) => pickedSet.has(b.id)),
    ...pickTopEarnedCrewBadges(crewBadges, CREW_CARD_MAX_PICKED_BADGES).filter((b) => !pickedSet.has(b.id)),
  ].slice(0, CREW_CARD_MAX_PICKED_BADGES);
  const previewRest = earnedCount - previewBadges.length;
  const pickFull = pickedIds.length >= CREW_CARD_MAX_PICKED_BADGES;

  useEffect(
    () => () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // 잠긴 테마 안내 카드가 모달 뷰포트 밖에 있으면 부드럽게 보이도록 스크롤
  useEffect(() => {
    if (!lockedThemeId) return;
    const raf = window.requestAnimationFrame(() => {
      lockedInfoRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [lockedThemeId]);

  // ⚙ 모달을 열 때 현재 선택된 마일리지 색상 칩이 가로 슬라이드 가운데쯤 보이도록 맞춰 둔다
  useEffect(() => {
    if (!open) return;
    const row = themeRowRef.current;
    const active = row?.querySelector<HTMLElement>('[data-selected="true"]');
    if (!row || !active) return;
    const rowRect = row.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    row.scrollLeft += activeRect.left - rowRect.left - (rowRect.width - activeRect.width) / 2;
  }, [open]);

  function showToast(text: string) {
    toastSeqRef.current += 1;
    setToast({ text, seq: toastSeqRef.current });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }

  const link = inviteLink
    ? inviteLink.replace(/([?&]code=)[^&#]*/i, `$1${code}`)
    : `https://crewone.co.kr/login?code=${code}`;

  async function copyWithToast(value: string, okText: string) {
    const ok = await copyText(value);
    showToast(ok ? okText : sg.copyBlocked);
  }

  function togglePickedBadge(id: string) {
    setStyle((cur) => {
      const picked = resolved.badgeIds;
      if (picked.includes(id)) return { ...cur, badgeIds: picked.filter((x) => x !== id) };
      if (picked.length >= CREW_CARD_MAX_PICKED_BADGES) return cur;
      return { ...cur, badgeIds: [...picked, id] };
    });
  }

  function toggleHiddenItem(id: string) {
    setStyle((cur) => {
      const hidden = cur.hidden ?? [];
      return { ...cur, hidden: hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id] };
    });
  }

  /** 원형 크루 심볼 — 정사각 320px JPEG data URL 로 압축 후 /api/crew/settings(avatarUrl) 저장 */
  async function uploadSymbol(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError(sg.errImageOnly);
      return;
    }
    setBusy("symbol");
    try {
      const { dataUrl } = await compressSquareImage(file, 320);
      const res = await fetch("/api/crew/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, avatarUrl: dataUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : sg.errSymbolSave);
      }
      setAvatarOverride(dataUrl);
      onAvatarChange?.(dataUrl);
      showToast(sg.toastSymbolSaved);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : sg.errSymbolSave);
    } finally {
      setBusy(null);
    }
  }

  async function removeSymbol() {
    setError(null);
    setBusy("symbolDelete");
    try {
      const res = await fetch("/api/crew/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, avatarUrl: "" }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : sg.errSymbolDelete);
      }
      setAvatarOverride(null);
      onAvatarChange?.(null);
      showToast(sg.toastSymbolDeleted);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : sg.errSymbolDelete);
    } finally {
      setBusy(null);
    }
  }

  async function saveCardStyle() {
    setStyleError(null);
    setError(null);
    // 잠긴 테두리를 미리보기 중에는 꾸미기 저장을 막는다 (테두리 안내를 닫으면 저장 가능)
    if (emblemPreview.locked) {
      setStyleError(sg.errLockedPreviewSave);
      return;
    }
    setBusy("style");
    try {
      const res = await fetch("/api/crew/card-style", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crewId,
          topColor: style.topColor,
          glow: style.glow,
          mileageTheme: resolved.mileageTheme,
          badgeIds: style.badgeIds,
          hidden: style.hidden ?? [],
          memberVisibility: style.memberVisibility,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : sg.errStyleSave);
      }
      if (data.cardCustomization) {
        const saved = parseCrewCardCustomization(data.cardCustomization);
        setStyle(saved);
        onCardStyleSaved?.(saved);
      }
      showToast(sg.toastStyleSaved);
      router.refresh();
    } catch (err) {
      setStyleError(err instanceof Error ? err.message : sg.errStyleSave);
    } finally {
      setBusy(null);
    }
  }

  async function saveCode() {
    setError(null);
    const result = validateCustomCrewCode(codeInput);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (!result.code) {
      setError(sg.errCodeFormat);
      return;
    }
    if (result.code === code) {
      showToast(sg.toastCodeSame);
      return;
    }
    setBusy("code");
    try {
      const res = await fetch("/api/crew/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, inviteCode: result.code }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : sg.errCodeSave);
      }
      const nextCode = typeof data.inviteCode === "string" && data.inviteCode ? data.inviteCode : result.code;
      setCodeOverride(nextCode);
      setCodeInput("");
      setEditingCode(false);
      showToast(formatMessage(sg.toastCodeChanged, { code: nextCode }));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : sg.errCodeSave);
    } finally {
      setBusy(null);
    }
  }

  async function uploadCover(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError(sg.errImageOnly);
      return;
    }
    setBusy("cover");
    try {
      const { blob } = await compressCoverImage(file);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      const form = new FormData();
      form.append("file", new File([blob], `cover.${ext}`, { type: blob.type }));
      const res = await fetch(`/api/crew/cover?crewId=${encodeURIComponent(crewId)}`, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : sg.errCoverSave);
      }
      if (typeof data.url === "string") {
        setCoverOverride(data.url);
        onCoverChange?.(data.url);
      }
      setOpen(false);
      showToast(sg.toastCoverSaved);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : sg.errCoverSave);
    } finally {
      setBusy(null);
    }
  }

  async function removeCover() {
    setError(null);
    setBusy("delete");
    try {
      const res = await fetch(`/api/crew/cover?crewId=${encodeURIComponent(crewId)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : sg.errCoverDelete);
      }
      setCoverOverride("");
      onCoverChange?.("");
      setOpen(false);
      showToast(sg.toastCoverDeleted);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : sg.errCoverDelete);
    } finally {
      setBusy(null);
    }
  }

  const iconBtnClass =
    "inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-lg border border-sky-200 bg-white p-0 text-slate-600 transition-colors hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-50";

  // ⚙ 트리거 버튼 — 기본(크루방·홈·광장 상세 모달)은 32×32, 광장 원형 그리드 타일은 26×26 정원 배지
  //  (compact 는 탭 편의를 위해 보이지 않는 40×40 히트 영역을 after 로 덧댄다)
  const triggerBtnClass = compact
    ? "relative inline-flex h-[26px] w-[26px] shrink-0 aspect-square items-center justify-center rounded-full border border-sky-200 bg-white p-0 text-slate-600 shadow-[0_4px_10px_-4px_rgba(15,23,42,0.45)] transition hover:border-blue-300 hover:bg-sky-50 hover:text-blue-700 active:scale-95 after:absolute after:-inset-[7px] after:content-['']"
    : "inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/80 bg-white/85 text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] backdrop-blur-sm transition hover:border-blue-300 hover:bg-white hover:text-blue-700 active:scale-95";

  // 히어로 카드는 3D 플립(perspective·transform-style)과 overflow-hidden 안이라 fixed 모달이 갇힌다
  // → 모달·토스트는 body 로 포털 렌더링해 뷰포트 기준으로 띄운다
  const overlay = (
    <>
      <CrewModal
        open={open}
        onOpenChange={(next) => {
          if (!next && busy) return;
          setOpen(next);
        }}
        title={sg.modalTitle}
        description={sg.modalDesc}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3" data-testid={`${testIdPrefix}-modal`}>
          {/* 1) 단일 MY CREW 실시간 미리보기 카드 — 모달 헤더 바로 아래. 안의 원형 크루 엠블럼(CrewEmblem)이 엠블럼 테두리 미리보기와 실시간 연결 */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3" data-testid={`${testIdPrefix}-preview-section`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] font-extrabold text-slate-700">
                {sg.previewHeading}
                <span className="ml-1.5 text-[10px] font-bold text-blue-500">{sg.livePreview}</span>
              </span>
              <span className="ml-auto rounded-full bg-sky-50 px-2.5 py-1 text-[10.5px] font-bold text-slate-600 ring-1 ring-sky-100">
                {formatMessage(sg.badgesEarned, { n: earnedCount })}
              </span>
            </div>

            {/* 실시간 미리보기 카드 */}
            <div
              className="mt-2 rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/80 via-white to-blue-50/40 p-2"
              data-testid={`${testIdPrefix}-style-preview`}
            >
              <div className="mx-auto w-full max-w-[400px] select-none [zoom:0.86]">
                <article
                  data-testid={`${testIdPrefix}-style-preview-card`}
                  data-top-color={resolved.topColor}
                  data-glow={resolved.glow}
                  data-emblem-frame={emblemPreview.visualId}
                  data-emblem-locked={emblemPreview.locked ? "true" : "false"}
                  className={`crew-card ${crewBorderClass} ${previewGlowClass} relative overflow-hidden !p-0`}
                >
                  <span
                    className="absolute inset-x-0 top-0 z-10 h-1.5"
                    style={{ background: crewCardTopBarBackground(resolved.topColor, crewColor) }}
                    aria-hidden="true"
                    data-testid={`${testIdPrefix}-style-preview-topbar`}
                  />
                  <div className="p-4 pt-4">
                    <div className="flex items-center gap-2.5">
                      <CrewEmblem
                        name={crewName || sg.crewFallback}
                        color={crewColor}
                        avatarUrl={avatar}
                        visualId={emblemPreview.visualId}
                        size={44}
                        outerTestId={`${testIdPrefix}-style-preview-emblem`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-[19px] font-extrabold tracking-tight text-slate-900 ${crewFontClass}`}>
                          {crewName || sg.crewNameFallback}
                        </div>
                        <div className={`mt-0.5 truncate text-[11.5px] text-slate-500 ${crewFontClass}`}>
                          {crewTagline || sg.taglineFallback}
                        </div>
                      </div>
                    </div>
                    {!resolved.hidden.includes("members") && resolved.memberVisibility !== "hidden" ? (
                      <div className="mt-1.5 text-[10.5px] font-bold text-slate-400" data-testid={`${testIdPrefix}-style-preview-members`} data-visibility={resolved.memberVisibility}>
                        {resolved.memberVisibility === "full"
                          ? sg.visibilityFull
                          : resolved.memberVisibility === "avatars"
                            ? sg.visibilityAvatars
                            : sg.visibilityCount}
                        {!resolved.hidden.includes("sub3") ? sg.sub3Suffix : ""}
                      </div>
                    ) : null}
                    {!resolved.hidden.includes("region") || !resolved.hidden.includes("place") || !resolved.hidden.includes("about") ? (
                      <div className="mt-1 text-[9.5px] font-semibold text-slate-400" data-testid={`${testIdPrefix}-style-preview-extra`}>
                        {[
                          !resolved.hidden.includes("region") ? sg.extraRegion : null,
                          !resolved.hidden.includes("place") ? sg.extraPlace : null,
                          !resolved.hidden.includes("about") ? sg.extraAbout : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    ) : null}
                    {!resolved.hidden.includes("badges") ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5" data-testid={`${testIdPrefix}-style-preview-badges`}>
                        {previewBadges.length > 0 ? (
                          previewBadges.map((b) => (
                            <span
                              key={b.id}
                              title={b.name}
                              data-testid={`${testIdPrefix}-style-preview-badge-${b.id}`}
                              className="inline-flex h-7 w-7 aspect-square items-center justify-center rounded-full"
                            >
                              <BadgeEmblem badge={b} earned size={24} />
                            </span>
                          ))
                        ) : (
                          <span className="text-[10.5px] font-bold text-slate-400">{sg.noBadgesYet}</span>
                        )}
                        {previewRest > 0 ? (
                          <span className="inline-flex h-7 w-7 aspect-square items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-[10px] font-extrabold text-slate-500">
                            +{previewRest}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {(() => {
                      const statLabels = CREW_CARD_DISPLAY_ITEMS.filter(
                        (it) => (it.id === "regionRank" || it.id === "attendance" || it.id === "badgeCount") && !resolved.hidden.includes(it.id),
                      ).map((it) => it.label);
                      if (statLabels.length === 0 && resolved.hidden.includes("gauge")) return null;
                      return (
                        <div className="mt-2" data-testid={`${testIdPrefix}-style-preview-bottom`}>
                          {statLabels.length > 0 ? (
                            <div className="flex gap-1">
                              {statLabels.map((label) => (
                                <span key={label} className="flex-1 rounded-lg border border-sky-100 bg-white/80 px-1 py-1 text-center text-[9.5px] font-bold whitespace-nowrap text-slate-500">
                                  {label}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {!resolved.hidden.includes("gauge") ? (
                            <MileageThemeBox
                              theme={resolved.mileageTheme}
                              className="!mt-1.5 !rounded-xl !px-2.5 !py-2"
                              data-testid={`${testIdPrefix}-style-preview-mileage`}
                            >
                              <MonthlyMileageGauge
                                km={monthlyKm ?? 0}
                                targetKm={monthlyTargetKm ?? 300}
                                variant="simple"
                                theme={resolved.mileageTheme}
                              />
                            </MileageThemeBox>
                          ) : null}
                        </div>
                      );
                    })()}
                  </div>
                </article>
              </div>
            </div>
          </section>

          {/* 2) 컴팩트 가로 슬라이드 바 순서 — 포인트 색상 → 원형 크루 엠블럼 테두리 → 테두리·글로우 → 마일리지 창 색상 → 대표 뱃지 … */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3" data-testid={`${testIdPrefix}-style-section`}>
            {/* 2-0) 👁 카드에 표시할 항목 — 포인트 색상 · 상단 바 바로 위 (개인 카드 설정과 동일한 순서 · 켜고 끄기, 끄면 미리보기·실제 카드에서 숨김) */}
            <div className="mb-2.5 border-b border-sky-50 pb-2.5" data-testid={`${testIdPrefix}-display-section`}>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <span className="text-[11.5px] font-extrabold text-slate-700">{sg.displayHeading}</span>
                <span className="text-[10.5px] font-semibold text-slate-400">
                  {formatMessage(sg.displayCount, {
                    shown: CREW_CARD_DISPLAY_ITEMS.length - resolved.hidden.length,
                    total: CREW_CARD_DISPLAY_ITEMS.length,
                  })}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={sg.displayAria} data-testid={`${testIdPrefix}-display-row`}>
                {CREW_CARD_DISPLAY_ITEMS.map((it) => {
                  const on = !resolved.hidden.includes(it.id);
                  return (
                    <button
                      key={it.id}
                      type="button"
                      data-testid={`${testIdPrefix}-display-${it.id}`}
                      data-on={on ? "true" : "false"}
                      aria-pressed={on}
                      onClick={() => toggleHiddenItem(it.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition-colors ${
                        on
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-slate-200 bg-slate-50 text-slate-400 line-through"
                      }`}
                    >
                      <span aria-hidden="true">{on ? "✓" : "✕"}</span>
                      {it.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2-1) 포인트 색상 · 상단 바 — 컴팩트 가로 슬라이드 바 (해금 먼저 · 잠김 뒤) */}
            <div data-testid={`${testIdPrefix}-topcolor-section`}>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11.5px] font-extrabold text-slate-700">{sg.topColorHeading}</span>
                <span className="text-[10.5px] font-semibold text-slate-400">
                  {CREW_CARD_TOP_COLORS.find((o) => o.id === resolved.topColor)?.label ?? sg.topColorFallback}
                </span>
              </div>
              <ColorSlideBar
                items={topColorOptions.map((o) => ({
                  id: o.id,
                  label: o.label,
                  background: crewCardTopBarBackground(o.id, crewColor),
                  unlocked: isCrewCardTierUnlocked(o.tier, unlockStats),
                  active: resolved.topColor === o.id,
                  lockHint: crewCardTierLockLabel(o.tier),
                }))}
                testId={(id) => `${testIdPrefix}-topcolor-${id}`}
                rowTestId={`${testIdPrefix}-topcolor-row`}
                ariaLabel={sg.topColorAria}
                onSelect={(id, unlocked) => {
                  if (unlocked) {
                    setStyle((cur) => ({ ...cur, topColor: id }));
                    setLockedStyle(null);
                  } else {
                    setLockedStyle({ group: "topColor", id });
                  }
                }}
              />
              {lockedStyle?.group === "topColor"
                ? (() => {
                    const o = CREW_CARD_TOP_COLORS.find((x) => x.id === lockedStyle.id);
                    if (!o) return null;
                    const p = crewCardTierProgress(o.tier, unlockStats);
                    const bg = crewCardTopBarBackground(o.id, crewColor);
                    return (
                      <UnlockInfoBox
                        testId={`${testIdPrefix}-unlock-info`}
                        closeTestId={`${testIdPrefix}-unlock-info-close`}
                        progressTestId={`${testIdPrefix}-unlock-info-progress`}
                        progressTextTestId={`${testIdPrefix}-unlock-info-progress-text`}
                        title={formatMessage(sg.topColorInfoTitle, { label: o.label })}
                        condition={p.condition}
                        pct={p.pct}
                        progressText={p.progressText}
                        barBackground={bg}
                        preview={
                          <span
                            aria-hidden="true"
                            className="block h-4 w-9 rounded-md"
                            style={{ background: bg }}
                          />
                        }
                        onClose={() => setLockedStyle(null)}
                      />
                    );
                  })()
                : null}
            </div>

            {/* 2-2) 원형 크루 엠블럼 테두리 — 컴팩트 가로 슬라이드 바 (해금 먼저 · 잠김 뒤) · 위 단일 미리보기 카드와 실시간 연결 · 슬림 미리보기 바 없음 */}
            <div
              className="mt-3 border-t border-sky-50 pt-2.5"
              data-testid={`${testIdPrefix}-emblem-frame-wrap`}
            >
              <CrewEmblemFramePicker
                crewId={crewId}
                crewName={crewName || sg.crewFallback}
                crewColor={crewColor}
                crewAvatarUrl={avatar}
                initialFrame={emblemFrame}
                stats={emblemStatsEff}
                highlighted={emblemHighlighted}
                glow={emblemGlow}
                onSaved={(next, stats) => onEmblemFrameSaved?.(next, stats)}
                hidePreview
                onPreviewChange={handleEmblemPreview}
                testIdPrefix={`${testIdPrefix}-emblem-frame`}
              />
            </div>

            {/* 2-3) 테두리 · 글로우 — 해금 먼저 · 잠김 뒤 */}
            <div className="mt-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11.5px] font-extrabold text-slate-700">{sg.glowHeading}</span>
                <span className="text-[10.5px] font-semibold text-slate-400">
                  {CREW_CARD_GLOWS.find((o) => o.id === resolved.glow)?.label ?? sg.glowDefault}
                </span>
              </div>
              <div className={H_SLIDE_CLASS} role="group" aria-label={sg.glowAria} data-testid={`${testIdPrefix}-glow-row`} data-sorted="unlocked-first">
                {glowOptions.map((o) => {
                  const unlocked = isCrewCardTierUnlocked(o.tier, unlockStats);
                  const active = resolved.glow === o.id;
                  const swatchGlow = crewCardGlowClass(o.id);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      data-testid={`${testIdPrefix}-glow-${o.id}`}
                      data-locked={unlocked ? "false" : "true"}
                      data-selected={active ? "true" : "false"}
                      aria-pressed={active}
                      aria-label={
                        unlocked
                          ? `${o.label} — ${o.desc}`
                          : formatMessage(sg.glowLockedAria, { label: o.label, lock: crewCardTierLockLabel(o.tier) })
                      }
                      title={unlocked ? o.desc : crewCardTierLockLabel(o.tier)}
                      onClick={() => {
                        if (unlocked) {
                          setStyle((cur) => ({ ...cur, glow: o.id }));
                          setLockedStyle(null);
                        } else {
                          setLockedStyle({ group: "glow", id: o.id });
                        }
                      }}
                      className={`flex w-[122px] shrink-0 snap-start items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-colors ${
                        active
                          ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                          : unlocked
                            ? "border-sky-100 bg-white hover:border-blue-300"
                            : "border-slate-200 bg-slate-50/80 hover:border-amber-300"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`block h-8 w-9 shrink-0 rounded-lg border bg-white ${
                          swatchGlow ?? "border-sky-200"
                        } ${unlocked ? "" : "opacity-40 grayscale"}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`flex items-center gap-1 text-[10.5px] leading-tight font-extrabold ${
                            active ? "text-blue-700" : unlocked ? "text-slate-800" : "text-slate-400"
                          }`}
                        >
                          <span className="truncate">
                            {unlocked ? "" : "🔒 "}
                            {o.label}
                          </span>
                          {active ? <span aria-hidden="true">✓</span> : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[9px] leading-tight font-semibold text-slate-400">
                          {unlocked ? o.desc : crewCardTierLockLabel(o.tier)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {lockedStyle?.group === "glow"
                ? (() => {
                    const o = CREW_CARD_GLOWS.find((x) => x.id === lockedStyle.id);
                    if (!o) return null;
                    const p = crewCardTierProgress(o.tier, unlockStats);
                    const swatchGlow = crewCardGlowClass(o.id);
                    return (
                      <UnlockInfoBox
                        testId={`${testIdPrefix}-unlock-info`}
                        closeTestId={`${testIdPrefix}-unlock-info-close`}
                        progressTestId={`${testIdPrefix}-unlock-info-progress`}
                        progressTextTestId={`${testIdPrefix}-unlock-info-progress-text`}
                        title={formatMessage(sg.glowInfoTitle, { label: o.label })}
                        condition={p.condition}
                        pct={p.pct}
                        progressText={p.progressText}
                        preview={
                          <span
                            aria-hidden="true"
                            className={`block h-7 w-9 rounded-lg border bg-white ${swatchGlow ?? "border-sky-200"}`}
                          />
                        }
                        onClose={() => setLockedStyle(null)}
                      />
                    );
                  })()
                : null}
            </div>

            {/* 마일리지 창 색상 — 1줄 가로 슬라이드 (10종: 기본 열림 3 + 크루 대형 미션 해금 7) */}
            <div className="mt-2" data-testid={`${testIdPrefix}-mileage-theme-section`}>
              <div className="mb-1.5 flex items-center justify-between gap-1">
                <span className="text-[11.5px] font-extrabold text-slate-700">{sg.mileageThemeHeading}</span>
                <span
                  className="text-[10.5px] font-semibold text-slate-400"
                  data-testid={`${testIdPrefix}-mileage-theme-count`}
                >
                  {formatMessage(sg.mileageThemeCount, {
                    label: getCrewMileageTheme(resolved.mileageTheme).label,
                    unlocked: unlockedThemeCount,
                    total: CREW_MILEAGE_THEMES.length,
                  })}
                </span>
              </div>
              <div
                ref={themeRowRef}
                className={H_SLIDE_CLASS}
                role="group"
                aria-label={sg.mileageThemeAria}
                data-testid={`${testIdPrefix}-mileage-theme-row`}
                data-sorted="unlocked-first"
              >
                {mileageThemeOptions.map((theme) => {
                  const themeProgress = crewMileageThemeProgress(theme, missionStats);
                  const unlocked = themeProgress.unlocked;
                  const active = resolved.mileageTheme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      data-testid={`${testIdPrefix}-mileage-theme-${theme.id}`}
                      data-theme={theme.id}
                      data-locked={unlocked ? "false" : "true"}
                      data-selected={active ? "true" : "false"}
                      aria-pressed={active}
                      aria-label={
                        unlocked
                          ? `${theme.label} — ${theme.desc}`
                          : formatMessage(sg.themeLockedAria, { label: theme.label, mission: theme.mission?.label ?? "" })
                      }
                      title={
                        unlocked
                          ? `${theme.label} — ${theme.desc}`
                          : formatMessage(sg.themeLockedTitle, { label: theme.label, mission: theme.mission?.label ?? "" })
                      }
                      onClick={() => {
                        if (unlocked) {
                          setStyle((cur) => ({ ...cur, mileageTheme: theme.id }));
                          setLockedThemeId(null);
                        } else {
                          setLockedThemeId(theme.id);
                        }
                      }}
                      className={`w-[100px] shrink-0 snap-start rounded-xl border px-1.5 py-1.5 text-left transition-colors ${
                        active
                          ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                          : unlocked
                            ? "border-sky-100 bg-white hover:border-blue-300"
                            : "border-slate-200 bg-slate-50/80 hover:border-amber-300"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="block rounded-lg border px-1.5 py-1"
                        style={{
                          background: theme.boxBackground,
                          borderColor: theme.boxBorder,
                          boxShadow: theme.boxShadow,
                        }}
                      >
                        <span className="block text-[7px] leading-none font-bold" style={{ color: theme.labelColor }}>
                          {sg.mileageWord}
                        </span>
                        <span
                          className="mt-1 block h-1.5 w-full overflow-hidden rounded-full"
                          style={{ background: theme.trackColor }}
                        >
                          <span
                            className="block h-full w-[68%] rounded-full"
                            style={{ background: theme.barBackground }}
                          />
                        </span>
                      </span>
                      <span
                        className={`mt-1 flex items-center justify-between gap-1 text-[10.5px] leading-tight font-extrabold ${
                          active ? "text-blue-700" : unlocked ? "text-slate-700" : "text-slate-400"
                        }`}
                      >
                        <span className="truncate">{theme.label}</span>
                        {active ? (
                          <span aria-hidden="true">✓</span>
                        ) : !unlocked ? (
                          <span
                            aria-hidden="true"
                            data-testid={`${testIdPrefix}-mileage-theme-lock-${theme.id}`}
                            className="shrink-0 text-slate-400"
                          >
                            <LockIcon className="h-2.5 w-2.5" />
                          </span>
                        ) : null}
                      </span>
                      {!unlocked ? (
                        <span className="mt-0.5 block truncate text-[9px] leading-tight font-semibold text-slate-400">
                          {theme.mission?.short}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {lockedTheme && lockedThemeProgress && !lockedThemeProgress.unlocked ? (
                <div ref={lockedInfoRef} data-theme={lockedTheme.id}>
                  <UnlockInfoBox
                    testId={`${testIdPrefix}-mileage-theme-locked`}
                    closeTestId={`${testIdPrefix}-mileage-theme-locked-close`}
                    progressTestId={`${testIdPrefix}-mileage-theme-locked-progress`}
                    progressTextTestId={`${testIdPrefix}-mileage-theme-locked-progress-text`}
                    title={lockedTheme.label}
                    condition={lockedThemeProgress.label}
                    pct={lockedThemeProgress.pct}
                    progressText={`${lockedThemeProgress.currentText} / ${lockedThemeProgress.targetText}${lockedThemeProgress.unit}`}
                    barBackground={lockedTheme.barBackground}
                    barGlow={lockedTheme.barGlow !== "none" ? lockedTheme.barGlow : undefined}
                    note={formatMessage(sg.themeUnlockNote, { label: lockedTheme.label })}
                    preview={
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-8 w-12 shrink-0 flex-col justify-center rounded-lg border px-1.5"
                        style={{
                          background: lockedTheme.boxBackground,
                          borderColor: lockedTheme.boxBorder,
                          boxShadow: lockedTheme.boxShadow,
                        }}
                      >
                        <span
                          className="block h-1.5 w-full overflow-hidden rounded-full"
                          style={{ background: lockedTheme.trackColor }}
                        >
                          <span
                            className="block h-full w-1/3 rounded-full"
                            style={{ background: lockedTheme.barBackground }}
                          />
                        </span>
                      </span>
                    }
                    onClose={() => setLockedThemeId(null)}
                  />
                </div>
              ) : null}
            </div>

            {/* 대표 크루 뱃지 선택 */}
            <div className="mt-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                <span className="text-[11.5px] font-extrabold text-slate-700">{sg.pickedHeading}</span>
                <span className="text-[10.5px] font-semibold text-slate-400">
                  {formatMessage(sg.pickedCount, { n: pickedIds.length, max: CREW_CARD_MAX_PICKED_BADGES })}
                </span>
              </div>
              {earnedBadges.length === 0 ? (
                <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-2.5 text-center text-[11px] font-semibold text-slate-500">
                  {sg.pickedEmpty}
                </p>
              ) : (
                <div className={H_SLIDE_CLASS} role="group" aria-label={sg.pickedAria} data-testid={`${testIdPrefix}-badge-row`}>
                  {earnedBadges.map((b) => {
                    const active = pickedSet.has(b.id);
                    const disabled = !active && pickFull;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-testid={`${testIdPrefix}-badge-pick-${b.id}`}
                        data-selected={active ? "true" : "false"}
                        aria-pressed={active}
                        disabled={disabled}
                        onClick={() => togglePickedBadge(b.id)}
                        title={`${b.name} · ${b.requirement}`}
                        className={`inline-flex shrink-0 snap-start items-center gap-1 rounded-full border py-0.5 pr-2 pl-1 text-[10.5px] font-extrabold transition-colors ${
                          active
                            ? "border-blue-500 bg-blue-50 text-blue-700"
                            : disabled
                              ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300"
                              : "border-sky-100 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                        }`}
                      >
                        <BadgeEmblem badge={b} earned size={18} />
                        {b.name}
                        {active ? <span aria-hidden="true">✓</span> : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 크루원 정보 공개 범위 — 카드 · 광장 상세 모달 · 공개 API 응답에 반영 */}
            <div className="mt-2" data-testid={`${testIdPrefix}-visibility-section`}>
              <div className="mb-1.5 flex items-center justify-between gap-1">
                <span className="text-[11.5px] font-extrabold text-slate-700">{sg.visibilityHeading}</span>
                <span className="text-[10.5px] font-semibold text-slate-400">
                  {CREW_MEMBER_VISIBILITIES.find((v) => v.id === resolved.memberVisibility)?.label ?? sg.visibilityFallback}
                </span>
              </div>
              <div
                className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
                role="radiogroup"
                aria-label={sg.visibilityAria}
                data-testid={`${testIdPrefix}-visibility-row`}
              >
                {CREW_MEMBER_VISIBILITIES.map((v) => {
                  const active = resolved.memberVisibility === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`${testIdPrefix}-visibility-${v.id}`}
                      data-selected={active ? "true" : "false"}
                      onClick={() => setStyle((cur) => ({ ...cur, memberVisibility: v.id }))}
                      className={`rounded-xl border px-2 py-1.5 text-left transition-colors ${
                        active
                          ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                          : "border-sky-100 bg-white hover:border-blue-300"
                      }`}
                    >
                      <span
                        className={`flex items-center gap-1 text-[10.5px] leading-tight font-extrabold ${
                          active ? "text-blue-700" : "text-slate-700"
                        }`}
                      >
                        {active ? <span aria-hidden="true">✓</span> : null}
                        {v.label}
                      </span>
                      <span className="mt-0.5 block text-[9px] leading-tight font-semibold text-slate-400">{v.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {styleError ? (
              <p role="alert" data-testid={`${testIdPrefix}-style-error`} className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-semibold text-red-600">
                {styleError}
              </p>
            ) : null}

            <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
              <span
                className={`text-[10px] ${emblemPreview.locked ? "font-bold text-amber-600" : "text-slate-400"}`}
                data-testid={`${testIdPrefix}-save-hint`}
              >
                {emblemPreview.locked ? sg.saveHintLocked : sg.saveHint}
              </span>
              <button
                type="button"
                data-testid={`${testIdPrefix}-style-save`}
                disabled={busy === "style" || emblemPreview.locked}
                onClick={() => void saveCardStyle()}
                className="btn-primary shrink-0 !h-8 !px-3.5 !py-0 !text-[12px] disabled:opacity-45"
              >
                {busy === "style" ? m.common.saving : sg.saveStyle}
              </button>
            </div>
          </section>

          {/* 크루 코드 · 초대링크 — 아이콘 + 짧은 라벨의 1줄 컴팩트 바 */}
          <section className="space-y-1.5 rounded-2xl border border-sky-100 bg-sky-50/50 p-2.5">
            <div className="flex items-center gap-1.5 rounded-xl border border-sky-100 bg-white px-2 py-1" data-testid={`${testIdPrefix}-code-section`}>
              <KeyIcon className="h-4 w-4 shrink-0 text-blue-600" />
              <span className="shrink-0 text-[11px] font-extrabold text-slate-700">{sg.codeLabel}</span>
              <span
                data-testid={`${testIdPrefix}-code-value`}
                className="min-w-0 flex-1 truncate px-1 text-center font-mono text-[15px] font-extrabold tracking-[0.16em] text-slate-900"
              >
                {code}
              </span>
              <button
                type="button"
                data-testid={`${testIdPrefix}-code-copy`}
                aria-label={sg.codeCopyAria}
                title={sg.codeCopyAria}
                onClick={() => void copyWithToast(code, sg.codeCopyToast)}
                className={iconBtnClass}
              >
                <CopyIcon />
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-code-edit`}
                aria-label={sg.codeEditAria}
                title={sg.codeEditAria}
                aria-expanded={editingCode}
                onClick={() => {
                  setEditingCode((v) => !v);
                  setError(null);
                }}
                className={iconBtnClass}
              >
                <PencilIcon />
              </button>
            </div>
            {editingCode ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-2 py-1.5">
                <input
                  data-testid={`${testIdPrefix}-code-input`}
                  aria-label={sg.newCodeAria}
                  value={codeInput}
                  maxLength={8}
                  placeholder={sg.newCodePh}
                  onChange={(e) => setCodeInput(normalizeCrewCodeInput(e.target.value))}
                  className="field min-w-0 flex-1 !py-1.5 !text-[13px]"
                />
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-code-save`}
                  disabled={busy != null}
                  onClick={() => void saveCode()}
                  className="btn-primary shrink-0 !h-8 !px-3 !py-0 !text-[12px] disabled:opacity-50"
                >
                  {busy === "code" ? sg.changing : sg.changeBtn}
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-1.5 rounded-xl border border-sky-100 bg-white px-2 py-1" data-testid={`${testIdPrefix}-link-section`}>
              <LinkIcon className="h-4 w-4 shrink-0 text-blue-600" />
              <span className="shrink-0 text-[11px] font-extrabold text-slate-700">{sg.inviteLabel}</span>
              <span
                data-testid={`${testIdPrefix}-invite-link`}
                className="min-w-0 flex-1 truncate px-1 text-[10.5px] font-semibold text-slate-600"
                title={link}
              >
                {link}
              </span>
              <button
                type="button"
                data-testid={`${testIdPrefix}-invite-copy`}
                aria-label={sg.inviteCopyAria}
                title={sg.inviteCopyAria}
                onClick={() => void copyWithToast(link, sg.inviteCopyToast)}
                className={iconBtnClass}
              >
                <CopyIcon />
              </button>
              {/* 카톡 1탭 공유 — 다음 정기런·참석 현황·공개 캘린더 링크가 담긴 문구를 한 번에 복사 */}
              <KakaoShareCopyButton
                testId={`${testIdPrefix}-invite-kakao`}
                crewName={crewName}
                run={null}
                url={buildCalendarShareUrl(clientShareOrigin(), { crewId })}
                beforeUrl={() => resolvePublicCalendarShareUrl(crewId)}
                locale={locale}
                className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
                toastTestId={`${testIdPrefix}-invite-kakao-toast`}
              />
            </div>
            {error ? (
              <p
                role="alert"
                data-testid={`${testIdPrefix}-error`}
                className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11.5px] font-semibold text-red-600"
              >
                {error}
              </p>
            ) : null}
          </section>

          {/* 3) 원형 크루 심볼(로고) */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3" data-testid={`${testIdPrefix}-symbol-section`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2.5">
                <CrewAvatar name={crewName || sg.crewFallback} color={crewColor} avatarUrl={avatar} size={36} />
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-extrabold text-slate-700">{sg.symbolHeading}</span>
                  <span className="block truncate text-[10px] font-semibold text-slate-400">
                    {sg.symbolDesc}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-symbol-upload`}
                  disabled={busy != null}
                  onClick={() => symbolInputRef.current?.click()}
                  className={PHOTO_UPLOAD_BTN_CLASS}
                >
                  {busy === "symbol" ? m.common.saving : avatar ? sg.replaceBtn : sg.uploadBtn}
                </button>
                {avatar ? (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-symbol-delete`}
                    disabled={busy != null}
                    onClick={() => void removeSymbol()}
                    className={PHOTO_DELETE_BTN_CLASS}
                  >
                    {busy === "symbolDelete" ? sg.deleting : sg.deleteBtn}
                  </button>
                ) : null}
              </span>
            </div>
            <input
              ref={symbolInputRef}
              type="file"
              accept="image/*"
              data-testid={`${testIdPrefix}-symbol-file`}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadSymbol(file);
              }}
            />
          </section>

          {/* 4) 커버 사진 (카드 배경 단체사진) */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3" data-testid={`${testIdPrefix}-cover-section`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-extrabold text-slate-700">{sg.coverHeading} <span className="font-semibold text-slate-400">{sg.coverHint}</span></span>
              <span className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-cover-upload`}
                  disabled={busy != null}
                  onClick={() => inputRef.current?.click()}
                  className={PHOTO_UPLOAD_BTN_CLASS}
                >
                  {busy === "cover" ? m.common.saving : cover ? sg.replaceBtn : sg.uploadBtn}
                </button>
                {cover ? (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-cover-delete`}
                    disabled={busy != null}
                    onClick={() => void removeCover()}
                    className={PHOTO_DELETE_BTN_CLASS}
                  >
                    {busy === "delete" ? sg.deleting : sg.deleteBtn}
                  </button>
                ) : null}
              </span>
            </div>
            {cover ? (
              <div className="mt-2 overflow-hidden rounded-xl border border-sky-100 bg-sky-50/60">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cover}
                  alt={sg.coverAlt}
                  data-testid={`${testIdPrefix}-cover-preview`}
                  className="h-24 w-full object-cover"
                />
              </div>
            ) : (
              <div
                data-testid={`${testIdPrefix}-cover-empty`}
                className="mt-2 flex h-14 items-center justify-center rounded-xl border border-dashed border-sky-100 bg-sky-50/40 text-[11.5px] font-bold text-slate-400"
              >
                {sg.coverEmpty}
              </div>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              data-testid={`${testIdPrefix}-cover-file`}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadCover(file);
              }}
            />
          </section>

          {/* 4) 크루 뱃지 — 전체 보기·관리로 바로 이동 */}
          <Link
            href={`/crew?crewId=${encodeURIComponent(crewId)}&tab=badges#badges`}
            prefetch={false}
            data-testid={`${testIdPrefix}-badges-section`}
            onClick={() => setOpen(false)}
            className="flex items-center justify-between gap-2 rounded-2xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-[12px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-100"
          >
            <span className="inline-flex items-center gap-1.5">
              {sg.badgesLink}
              <span className="font-bold text-blue-500">
                {earnedCount}/{crewBadges.length || 31}
              </span>
            </span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </CrewModal>

      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-[96] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            key={toast.seq}
            data-testid={`${testIdPrefix}-toast`}
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold break-keep text-balance text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <button
        type="button"
        data-testid={`${testIdPrefix}-button`}
        aria-label={sg.gearAria}
        aria-haspopup="dialog"
        title={sg.gearAria}
        onClick={(e) => {
          if (stopPropagation) e.stopPropagation();
          setError(null);
          setStyleError(null);
          setLockedThemeId(null);
          setLockedStyle(null);
          setEditingCode(false);
          setStyle(cardCustomization ? { ...cardCustomization } : { ...DEFAULT_CREW_CARD_CUSTOMIZATION });
          setAvatarOverride(undefined);
          setEmblemPreview({ visualId: savedEmblemVisualId, locked: false });
          setOpen(true);
          onOpen?.();
        }}
        className={triggerBtnClass}
      >
        <svg
          viewBox="0 0 24 24"
          className={compact ? "h-3.5 w-3.5" : "h-4 w-4"}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.1}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
      {typeof document !== "undefined" ? createPortal(overlay, document.body) : null}
    </>
  );
}
