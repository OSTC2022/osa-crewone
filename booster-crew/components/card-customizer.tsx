"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { BadgeEmblem } from "@/components/badge-emblem";
import { ColorSlideBar } from "@/components/color-slide-bar";
import { MemberAvatar } from "@/components/member-avatar";
import { UnlockInfoBox } from "@/components/unlock-info";
import { sortUnlockedFirst } from "@/lib/unlocked-first";
import {
  AVATAR_FRAMES,
  DEFAULT_AVATAR_FRAME_ID,
  avatarFrameProgress,
  getAvatarFrame,
} from "@/lib/avatar-frames";
import type { MemberBadgeResult } from "@/lib/badges";
import {
  CARD_DISPLAY_ITEMS,
  isCardDisplayItemHidden,
  toggleCardDisplayItem,
} from "@/lib/card-display-items";
import {
  CARD_DDAY_TITLE_MAX,
  CARD_FRAMES,
  CARD_MAX_PICKED_BADGES,
  CARD_PB_TONES,
  CARD_TOP_COLORS,
  cardFrameClass,
  cardTierLockLabel,
  cardTierProgress,
  isCardTierUnlocked,
  resolveMemberCardDday,
  type CardDdaySetting,
  type CardUnlockStats,
  type MemberCardCustomization,
} from "@/lib/card-custom";
import { diffDateKeys, todayKstDateKey } from "@/lib/kst";
import { formatDdayText, type MarathonSearchItem } from "@/lib/marathon-search";

/** 옵션 그룹 공통 — 1줄 가로 슬라이드 (세로로 늘어지지 않게 snap-x 가로 스크롤) */
const H_SLIDE_CLASS =
  "flex flex-nowrap items-stretch gap-2 overflow-x-auto pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/**
 * MY CARD 꾸미기 (공용 — /home MY CARD ⚙ 내 카드 설정 모달 · /account)
 *  · MY CREW ⚙ 설정 모달(crew-settings-gear)과 같은 배치 순서:
 *    헤더(✨ 카드 꾸미기 + 실시간 미리보기 라벨 + 요약 배지) → 단일 실시간 MY CARD 미리보기(preview) →
 *    👁 카드에 표시할 항목(7종) → 🎨 포인트 색상 · 상단 바 → 🖼️ 원형 프로필 테두리(신규 68px 슬라이드 · 개인 업적 해금제 12종) →
 *    🖼️ 카드 테두리 · 글로우 → 🏅 대표 PB 배너 톤 → 대표 뱃지 → D-Day → 꾸미기 저장(모달 하단 고정)
 *  · 카드에 표시할 항목(7종: 한 줄 소개·대표 PB·마일리지·VDOT·내 뱃지·팔로워·소속 크루)을
 *    맨 위(포인트 색상 바로 위)로 올려 자주 쓰는 토글을 바로 누를 수 있다 (최근 러닝·대표 신발은 2026-12-28 제거)
 *  · 선택한 포인트 색상·테두리·PB 배너 톤·대표 뱃지·원형 프로필 테두리가 저장 전 즉시 미리보기에 반영
 *  · 4개 옵션(포인트 색상 / 카드 테두리 / 대표 PB 배너 톤 / 대표 뱃지)은 세로 그리드 대신 1줄 가로 슬라이드
 *  · 뱃지 획득 수 / 이번 달 거리 / Sub-3 에 따라 해금되는 옵션만 선택 가능 (잠긴 옵션은 🔒 + 조건 표시)
 *  · 각 옵션 줄은 해금된(사용 가능한) 항목이 먼저, 잠긴 항목이 뒤로 — 그룹 안에서는 기존 순서 유지
 *  · 잠긴 원형 프로필 테두리를 탭하면 미리보기로만 반영하고 UnlockInfoBox + 저장 버튼 비활성
 */
export function CardCustomizer({
  value,
  onChange,
  onSave,
  saving,
  savedMsg,
  errorMsg,
  stats,
  badges,
  embedded = false,
  preview,
  avatarSample,
  onAvatarFramePreviewChange,
  ddayRaces = [],
}: {
  value: MemberCardCustomization;
  onChange: (next: MemberCardCustomization) => void;
  onSave: () => void;
  saving: boolean;
  savedMsg: string | null;
  errorMsg: string | null;
  stats: CardUnlockStats;
  badges: MemberBadgeResult[];
  /** true 면 MY CARD ⚙ 설정 모달 안에 카드 패널 테두리·제목 없이 삽입 */
  embedded?: boolean;
  /** 상단에 놓을 실시간 MY CARD 미리보기 (부모가 현재 선택값으로 렌더링해 전달) */
  preview?: ReactNode;
  /** 원형 프로필 테두리 칩 미리보기에 쓸 본인 이름·프로필 사진 */
  avatarSample?: { name: string; avatarUrl: string | null };
  /** 잠긴 테두리 미리보기까지 포함해 미리보기 테두리가 바뀔 때마다 부모 미리보기 카드에 알린다 */
  onAvatarFramePreviewChange?: (frameId: string, locked: boolean) => void;
  /** D-Day 빠른 선택 — 내가 참여 신청한 다가오는 대회 (제목·날짜 YYYY-MM-DD) */
  ddayRaces?: { title: string; dateKey: string }[];
}) {
  const earnedBadges = badges.filter((b) => b.earned);
  // MY CARD 에는 대표 뱃지 최대 3개까지 표시 — 고른 순서대로 저장·표시한다
  const pickedIds = value.badgeIds.filter((id) => earnedBadges.some((b) => b.id === id)).slice(0, CARD_MAX_PICKED_BADGES);
  const pickFull = pickedIds.length >= CARD_MAX_PICKED_BADGES;
  // 잠긴 옵션을 탭하면 그 옵션의 해금 조건 + 현재 진행률 안내 박스를 그 줄 아래에 보여 준다 (모바일 탭 대응)
  const [lockInfo, setLockInfo] = useState<{ group: "topColor" | "frame" | "pbTone"; id: string } | null>(null);
  // 잠긴 원형 프로필 테두리 — 저장하지 않고 미리보기로만 반영 + UnlockInfoBox + 저장 비활성
  const [lockedFrameId, setLockedFrameId] = useState<string | null>(null);
  const avatarFrameRowRef = useRef<HTMLDivElement>(null);
  // ⏳ D-Day 대회 연관검색 — 제목 입력칸에 입력하면 다가오는 대회 목록(최대 8)을 입력칸 아래 드롭다운으로 보여 준다
  const [raceOpen, setRaceOpen] = useState(false);
  const [raceSearching, setRaceSearching] = useState(false);
  const [raceResults, setRaceResults] = useState<MarathonSearchItem[] | null>(null);
  const todayKey = todayKstDateKey();

  function toggleBadge(id: string) {
    // 최대 3개 — 고른 뱃지를 다시 누르면 해제, 3개가 다 차면 다른 뱃지는 먼저 해제해야 고를 수 있다
    if (pickedIds.includes(id)) {
      onChange({ ...value, badgeIds: pickedIds.filter((x) => x !== id) });
      return;
    }
    if (pickFull) return;
    onChange({ ...value, badgeIds: [...pickedIds, id] });
  }

  // ⏳ D-Day 알약 배지 — value.dday (없으면 기본 OFF)
  const dday: CardDdaySetting = value.dday ?? { enabled: false, title: "", targetDate: "" };
  // 현재 선택된 D-Day 의 남은 일수 표시 (D-XX · 대회명)
  const resolvedDday = resolveMemberCardDday(dday, todayKey);
  const ddayQuery = dday.title.trim();
  function updateDday(patch: Partial<CardDdaySetting>) {
    onChange({ ...value, dday: { ...dday, ...patch } });
  }
  // 내가 신청한 대회 칩 · 연관검색 후보 선택 — 제목 + 날짜 자동 기입 + 표시 ON + D-Day 즉시 반영
  //  · 선택 뒤에도 제목·날짜 입력칸은 잠그지 않아 언제든 자유롭게 수정할 수 있다
  function applyRace(race: { title: string; dateKey: string }) {
    updateDday({ enabled: true, title: race.title.slice(0, CARD_DDAY_TITLE_MAX), targetDate: race.dateKey });
    setRaceOpen(false);
    setRaceResults(null);
  }
  // 연관검색 — 입력 후 220ms 디바운스 · 열고 제목이 비었을 때는 다가오는 대회부터 보여 준다
  useEffect(() => {
    if (!raceOpen) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      setRaceSearching(true);
      try {
        const res = await fetch(`/api/marathons/search?q=${encodeURIComponent(ddayQuery)}`, { cache: "no-store" });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; events?: MarathonSearchItem[] } | null;
        if (cancelled) return;
        if (res.ok && data && data.ok === true && Array.isArray(data.events)) {
          setRaceResults(data.events);
        } else {
          setRaceResults([]);
        }
      } catch {
        if (!cancelled) setRaceResults([]);
      } finally {
        if (!cancelled) setRaceSearching(false);
      }
    }, ddayQuery ? 220 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [raceOpen, ddayQuery]);

  function toggleHidden(id: (typeof CARD_DISPLAY_ITEMS)[number]["id"]) {
    // 구버전 저장값의 새 항목 기본값까지 포함해 현재 7종 상태를 그대로 펼친 뒤 그 항목만 뒤집는다
    const next = toggleCardDisplayItem(value, id);
    onChange({ ...value, hidden: next.hidden, displayVersion: next.displayVersion });
  }

  // 운영자 꾸미기 전체 해금(adminUnlockAll) — 모든 티어 잠금 해제
  const unlockStats: CardUnlockStats = value.adminUnlockAll ? { ...stats, unlockAll: true } : stats;
  const statsLabel = `🏅 획득 뱃지 ${stats.earnedBadges}개 · 이번 달 ${Math.round(stats.monthKm * 10) / 10}km${stats.hasSub3 ? " · Sub-3" : ""}${value.adminUnlockAll ? " · 🔓 전체 해금" : ""}`;
  // 해금된(사용 가능한) 옵션을 앞으로, 잠긴 옵션을 뒤로 — 각 그룹 안에서는 기존 정의 순서 유지(ref=解禁 우선)
  const unlockedFirst = <T extends { tier: number }>(list: readonly T[]) =>
    sortUnlockedFirst(list, (o) => isCardTierUnlocked(o.tier as 0 | 1 | 2 | 3, unlockStats));
  const topColors = unlockedFirst(CARD_TOP_COLORS);
  const frames = unlockedFirst(CARD_FRAMES);
  const pbTones = unlockedFirst(CARD_PB_TONES);
  // 원형 프로필 테두리 — 개인 업적 해금 12종 (해금 먼저 · 잠김 뒤)
  const avatarFrames = sortUnlockedFirst(AVATAR_FRAMES, (f) => avatarFrameProgress(f, unlockStats).unlocked);
  const selectedFrameId = value.avatarFrame || DEFAULT_AVATAR_FRAME_ID;
  const previewFrameId = lockedFrameId ?? selectedFrameId;
  const lockedFrame = lockedFrameId ? getAvatarFrame(lockedFrameId) : null;
  const lockedFrameProgress = lockedFrame ? avatarFrameProgress(lockedFrame, unlockStats) : null;
  const onAvatarFramePreviewChangeRef = useRef(onAvatarFramePreviewChange);
  useEffect(() => {
    onAvatarFramePreviewChangeRef.current = onAvatarFramePreviewChange;
  });
  useEffect(() => {
    onAvatarFramePreviewChangeRef.current?.(previewFrameId, lockedFrameId != null);
  }, [previewFrameId, lockedFrameId]);
  const Wrapper = embedded ? "div" : "section";

  return (
    <Wrapper className={embedded ? "" : "panel p-4 sm:p-5"} data-testid="card-customizer">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2" data-testid="card-style-stats">
          <span className="text-[11.5px] font-extrabold text-slate-700">
            ✨ 카드 꾸미기
            <span className="ml-1.5 text-[10px] font-bold text-blue-500">실시간 미리보기</span>
          </span>
          <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10.5px] font-bold text-slate-600 ring-1 ring-sky-100">
            {statsLabel}
          </span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-extrabold text-slate-900">
              ✨ 카드 꾸미기
              <span className="ml-1.5 text-[10px] font-bold text-blue-500">실시간 미리보기</span>
            </h2>
            <span
              data-testid="card-style-stats"
              className="rounded-full bg-sky-50 px-2.5 py-1 text-[10.5px] font-bold text-slate-600 ring-1 ring-sky-100"
            >
              {statsLabel}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
            뱃지를 모을수록 색상·테두리·배너 옵션이 열려요. 고르는 즉시 아래 미리보기와 <b className="text-slate-700">MY CARD</b>
            에 반영되고, [꾸미기 저장]을 누르면 홈·프로필 카드에 저장됩니다.
          </p>
        </>
      )}

      {/* 1) 실시간 MY CARD 미리보기 — 헤더 바로 아래 맨 위 (MY CREW ⚙ 모달과 동일한 순서). 선택 즉시 반영 */}
      {preview ? (
        <div
          className="mt-2 rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/80 via-white to-blue-50/40 p-2"
          data-testid="card-style-preview"
        >
          <div
            className="pointer-events-none mx-auto w-full max-w-[400px] select-none [zoom:0.86]"
            data-testid="card-style-preview-inner"
          >
            {preview}
          </div>
        </div>
      ) : null}

      {/* 1-2) 👁 카드에 표시할 항목 — 포인트 색상 상단바 바로 위 (7종 · 켜고 끄기, 끄면 미리보기·실제 카드에서 숨김) */}
      <div className="mt-2.5" data-testid="card-display-section">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
          <span className="text-[11.5px] font-extrabold text-slate-700">👁️ 카드에 표시할 항목</span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            {CARD_DISPLAY_ITEMS.filter((it) => !isCardDisplayItemHidden(value, it.id)).length}/{CARD_DISPLAY_ITEMS.length} 표시 · 끄면 카드에서 숨김
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="카드 표시 항목" data-testid="card-display-row">
          {CARD_DISPLAY_ITEMS.map((it) => {
            const on = !isCardDisplayItemHidden(value, it.id);
            return (
              <button
                key={it.id}
                type="button"
                data-testid={`card-display-${it.id}`}
                data-on={on ? "true" : "false"}
                aria-pressed={on}
                onClick={() => toggleHidden(it.id)}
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

      {/* 2) 포인트 색상 · 상단 바: 컴팩트 가로 슬라이드 바 (9종 · 해금 먼저 · 잠김 뒤) */}
      <div className="mt-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11.5px] font-extrabold text-slate-700">🎨 포인트 색상 · 상단 바</span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            {CARD_TOP_COLORS.find((o) => o.id === value.topColor)?.label ?? "기본 블루"}
          </span>
        </div>
        <ColorSlideBar
          items={topColors.map((o) => ({
            id: o.id,
            label: o.label,
            background: o.gradient,
            unlocked: isCardTierUnlocked(o.tier, unlockStats),
            active: value.topColor === o.id,
            lockHint: cardTierLockLabel(o.tier),
          }))}
          testId={(id) => `card-topcolor-${id}`}
          rowTestId="card-topcolor-row"
          ariaLabel="포인트 색상"
          onSelect={(id, unlocked) => {
            if (unlocked) {
              onChange({ ...value, topColor: id });
              setLockInfo(null);
            } else {
              setLockedFrameId(null);
              setLockInfo({ group: "topColor", id });
            }
          }}
        />
        {lockInfo?.group === "topColor"
          ? (() => {
              const o = CARD_TOP_COLORS.find((x) => x.id === lockInfo.id);
              if (!o) return null;
              const p = cardTierProgress(o.tier, unlockStats);
              return (
                <UnlockInfoBox
                  testId="card-unlock-info"
                  closeTestId="card-unlock-info-close"
                  progressTestId="card-unlock-info-progress"
                  progressTextTestId="card-unlock-info-progress-text"
                  title={`${o.label} · 포인트 색상`}
                  condition={p.condition}
                  pct={p.pct}
                  progressText={p.progressText}
                  barBackground={o.gradient}
                  preview={
                    <span
                      className="block h-4 w-9 rounded-md"
                      style={{ background: o.gradient }}
                      aria-hidden="true"
                    />
                  }
                  onClose={() => setLockInfo(null)}
                />
              );
            })()
          : null}
      </div>

      {/* 2-2) 원형 프로필 테두리 — 신규 68px 컴팩트 가로 슬라이드 (개인 업적 해금 12종 · 해금 먼저 · 잠김 뒤) */}
      <div
        className="mt-2.5"
        data-testid="card-avatar-frame-section"
        data-preview-frame={previewFrameId}
        data-preview-locked={lockedFrameId ? "true" : "false"}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-extrabold whitespace-nowrap text-slate-700">🖼️ 원형 프로필 테두리</span>
          <span
            className={`truncate text-[10.5px] font-semibold ${lockedFrameId ? "text-amber-600" : "text-slate-400"}`}
            data-testid="card-avatar-frame-current"
          >
            {lockedFrameId ? `🔒 ${getAvatarFrame(lockedFrameId).label} · 미리보기` : getAvatarFrame(selectedFrameId).label}
          </span>
        </div>
        <div
          ref={avatarFrameRowRef}
          className={H_SLIDE_CLASS}
          role="group"
          aria-label="원형 프로필 테두리"
          data-testid="card-avatar-frame-row"
          data-sorted="unlocked-first"
        >
          {avatarFrames.map((f) => {
            const progress = avatarFrameProgress(f, unlockStats);
            const unlocked = progress.unlocked;
            const isSelected = selectedFrameId === f.id;
            const isPreview = previewFrameId === f.id;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`card-avatar-frame-${f.id}`}
                data-frame-id={f.id}
                data-locked={unlocked ? "false" : "true"}
                data-selected={isSelected ? "true" : "false"}
                data-active={isPreview ? "true" : "false"}
                aria-pressed={isPreview}
                aria-label={
                  unlocked
                    ? `${f.label} 테두리${isSelected ? " (적용 중)" : ""}`
                    : `${f.label} 테두리 — 잠김. ${progress.condition} 달성 시 해금 (${progress.progressText})`
                }
                title={
                  unlocked
                    ? `${f.label} · ${f.desc}`
                    : `${f.label} — 잠김 · ${progress.condition} 달성 시 해금 (${progress.progressText})`
                }
                onClick={() => {
                  setLockInfo(null);
                  if (unlocked) {
                    onChange({ ...value, avatarFrame: f.id });
                    setLockedFrameId(null);
                  } else {
                    // 잠긴 테두리 — 저장하지 않고 미리보기로만 반영 + UnlockInfoBox + 저장 비활성
                    setLockedFrameId(f.id);
                  }
                }}
                className={`flex w-[68px] shrink-0 snap-start flex-col items-center gap-0.5 rounded-xl border px-1 pt-1.5 pb-1 text-center transition-colors ${
                  isPreview
                    ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                    : unlocked
                      ? "border-sky-100 bg-white hover:border-blue-300"
                      : "border-slate-200 bg-slate-50/80 hover:border-amber-300"
                }`}
              >
                <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-sky-50 to-blue-50/70">
                  <MemberAvatar
                    name={avatarSample?.name ?? "R"}
                    avatarUrl={avatarSample?.avatarUrl ?? null}
                    size={38}
                    frame={f.id}
                    className={unlocked ? "" : "opacity-75"}
                    testId={`card-avatar-frame-preview-${f.id}`}
                  />
                </span>
                <span
                  className={`mt-0.5 w-full truncate text-[10px] leading-tight font-extrabold ${
                    isPreview ? "text-blue-700" : unlocked ? "text-slate-800" : "text-slate-400"
                  }`}
                >
                  {unlocked ? "" : "🔒 "}
                  {f.label}
                </span>
                <span
                  data-testid={`card-avatar-frame-status-${f.id}`}
                  className={`w-full truncate text-[9px] leading-tight font-bold ${
                    isSelected ? "text-emerald-600" : unlocked ? "text-slate-400" : "text-amber-600"
                  }`}
                >
                  {!unlocked ? "잠김" : isSelected ? "적용" : isPreview ? "선택" : "해금"}
                </span>
              </button>
            );
          })}
        </div>
        {lockedFrame && lockedFrameProgress ? (
          <UnlockInfoBox
            testId="card-avatar-frame-unlock-info"
            closeTestId="card-avatar-frame-unlock-info-close"
            progressTestId="card-avatar-frame-unlock-info-progress"
            progressTextTestId="card-avatar-frame-unlock-info-progress-text"
            title={`${lockedFrame.label} · 원형 프로필 테두리`}
            condition={lockedFrameProgress.condition}
            pct={lockedFrameProgress.pct}
            progressText={lockedFrameProgress.progressText}
            barBackground={lockedFrame.ringBackground === "#ffffff" ? undefined : lockedFrame.ringBackground}
            note={`조건을 달성하면 자동으로 열려요. 지금은 미리보기만 됩니다. (${lockedFrameProgress.remainText})`}
            preview={
              <MemberAvatar
                name={avatarSample?.name ?? "R"}
                avatarUrl={avatarSample?.avatarUrl ?? null}
                size={26}
                frame={lockedFrame.id}
              />
            }
            onClose={() => setLockedFrameId(null)}
          />
        ) : null}
      </div>

      {/* 3) 카드 테두리 / 글로우 — 1줄 가로 슬라이드 (4종 · 해금 먼저) */}
      <div className="mt-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11.5px] font-extrabold text-slate-700">🖼️ 카드 테두리 · 글로우</span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            {CARD_FRAMES.find((o) => o.id === value.frame)?.label ?? "심플"}
          </span>
        </div>
        <div className={H_SLIDE_CLASS} role="group" aria-label="카드 테두리" data-testid="card-frame-row" data-sorted="unlocked-first">
          {frames.map((o) => {
            const unlocked = isCardTierUnlocked(o.tier, unlockStats);
            const active = value.frame === o.id;
            return (
              <button
                key={o.id}
                type="button"
                data-testid={`card-frame-${o.id}`}
                data-locked={unlocked ? "false" : "true"}
                data-selected={active ? "true" : "false"}
                aria-pressed={active}
                aria-label={unlocked ? `${o.label} — ${o.desc}` : `${o.label} — 잠김. ${cardTierLockLabel(o.tier)}. 누르면 해금 조건과 진행률을 볼 수 있어요`}
                title={unlocked ? o.desc : cardTierLockLabel(o.tier)}
                onClick={() => {
                  if (unlocked) {
                    onChange({ ...value, frame: o.id });
                    setLockInfo(null);
                  } else {
                    setLockedFrameId(null);
                    setLockInfo({ group: "frame", id: o.id });
                  }
                }}
                className={`flex w-[152px] shrink-0 snap-start items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-colors ${
                  active
                    ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                    : unlocked
                      ? "border-sky-100 bg-white hover:border-blue-300"
                      : "border-slate-200 bg-slate-50/80 hover:border-amber-300"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`block h-8 w-10 shrink-0 rounded-lg border bg-white ${cardFrameClass(o.id)} ${
                    unlocked ? "" : "opacity-40 grayscale"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={`flex items-center gap-1 text-[11px] leading-tight font-extrabold ${
                      active ? "text-blue-700" : unlocked ? "text-slate-800" : "text-slate-400"
                    }`}
                  >
                    <span className="truncate">
                      {unlocked ? "" : "🔒 "}
                      {o.label}
                    </span>
                    {active ? <span aria-hidden="true">✓</span> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[9.5px] leading-tight font-semibold text-slate-400">
                    {unlocked ? o.desc : cardTierLockLabel(o.tier)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {lockInfo?.group === "frame"
          ? (() => {
              const o = CARD_FRAMES.find((x) => x.id === lockInfo.id);
              if (!o) return null;
              const p = cardTierProgress(o.tier, unlockStats);
              return (
                <UnlockInfoBox
                  testId="card-unlock-info"
                  closeTestId="card-unlock-info-close"
                  progressTestId="card-unlock-info-progress"
                  progressTextTestId="card-unlock-info-progress-text"
                  title={`${o.label} · 카드 테두리`}
                  condition={p.condition}
                  pct={p.pct}
                  progressText={p.progressText}
                  preview={
                    <span
                      aria-hidden="true"
                      className={`block h-6 w-9 rounded-md border bg-white ${cardFrameClass(o.id)}`}
                    />
                  }
                  onClose={() => setLockInfo(null)}
                />
              );
            })()
          : null}
      </div>

      {/* 4) 대표 PB 배너 톤 — 1줄 가로 슬라이드 (4종) */}
      <div className="mt-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11.5px] font-extrabold text-slate-700">🏅 대표 PB 배너 톤</span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            {CARD_PB_TONES.find((o) => o.id === value.pbTone)?.label ?? "클래식 블루"}
          </span>
        </div>
        <div className={H_SLIDE_CLASS} role="group" aria-label="대표 PB 배너 톤" data-testid="card-pb-tone-row" data-sorted="unlocked-first">
          {pbTones.map((o) => {
            const unlocked = isCardTierUnlocked(o.tier, unlockStats);
            const active = value.pbTone === o.id;
            return (
              <button
                key={o.id}
                type="button"
                data-testid={`card-pb-tone-${o.id}`}
                data-locked={unlocked ? "false" : "true"}
                data-selected={active ? "true" : "false"}
                aria-pressed={active}
                aria-label={unlocked ? `${o.label} — ${o.desc}` : `${o.label} — 잠김. ${cardTierLockLabel(o.tier)}. 누르면 해금 조건과 진행률을 볼 수 있어요`}
                title={unlocked ? o.desc : cardTierLockLabel(o.tier)}
                onClick={() => {
                  if (unlocked) {
                    onChange({ ...value, pbTone: o.id });
                    setLockInfo(null);
                  } else {
                    setLockedFrameId(null);
                    setLockInfo({ group: "pbTone", id: o.id });
                  }
                }}
                className={`w-[124px] shrink-0 snap-start rounded-xl border px-2 py-1.5 text-left transition-colors ${
                  active
                    ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
                    : unlocked
                      ? "border-sky-100 bg-white hover:border-blue-300"
                      : "border-slate-200 bg-slate-50/80 hover:border-amber-300"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-full items-center justify-center rounded-md text-[9px] font-extrabold tracking-wide text-white ${
                    unlocked ? "" : "opacity-40 grayscale"
                  }`}
                  style={{ background: o.previewGradient }}
                >
                  PB
                </span>
                <span
                  className={`mt-1 flex items-center justify-between gap-1 text-[11px] leading-tight font-extrabold ${
                    active ? "text-blue-700" : unlocked ? "text-slate-800" : "text-slate-400"
                  }`}
                >
                  <span className="truncate">
                    {unlocked ? "" : "🔒 "}
                    {o.label}
                  </span>
                  {active ? <span aria-hidden="true">✓</span> : null}
                </span>
              </button>
            );
          })}
        </div>
        {lockInfo?.group === "pbTone"
          ? (() => {
              const o = CARD_PB_TONES.find((x) => x.id === lockInfo.id);
              if (!o) return null;
              const p = cardTierProgress(o.tier, unlockStats);
              return (
                <UnlockInfoBox
                  testId="card-unlock-info"
                  closeTestId="card-unlock-info-close"
                  progressTestId="card-unlock-info-progress"
                  progressTextTestId="card-unlock-info-progress-text"
                  title={`${o.label} · 대표 PB 배너`}
                  condition={p.condition}
                  pct={p.pct}
                  progressText={p.progressText}
                  barBackground={o.previewGradient}
                  preview={
                    <span
                      aria-hidden="true"
                      className="flex h-5 w-9 items-center justify-center rounded-md text-[8px] font-extrabold tracking-wide text-white"
                      style={{ background: o.previewGradient }}
                    >
                      PB
                    </span>
                  }
                  onClose={() => setLockInfo(null)}
                />
              );
            })()
          : null}
      </div>

      {/* 5) MY CARD 대표 뱃지 선택 — 1줄 가로 슬라이드 (최대 3개 · 카드 뱃지 줄에 고른 순서대로 최대 3개 표시) */}
      <div className="mt-2.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
          <span className="text-[11.5px] font-extrabold text-slate-700">🏅 MY CARD 대표 뱃지 선택</span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            {pickedIds.length}/{CARD_MAX_PICKED_BADGES} 선택 · 안 하면 상위 3개 자동
          </span>
        </div>
        {earnedBadges.length === 0 ? (
          <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-3 text-center text-[11.5px] font-semibold text-slate-500">
            아직 획득한 뱃지가 없어요. 첫 뱃지를 얻으면 대표 뱃지를 고를 수 있어요.
          </p>
        ) : (
          <div className={H_SLIDE_CLASS} role="group" aria-label="대표 뱃지 선택" data-testid="card-badge-row">
            {earnedBadges.map((b) => {
              const active = pickedIds.includes(b.id);
              const disabled = !active && pickFull;
              return (
                <button
                  key={b.id}
                  type="button"
                  data-testid={`card-badge-pick-${b.id}`}
                  data-selected={active ? "true" : "false"}
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => toggleBadge(b.id)}
                  className={`inline-flex shrink-0 snap-start items-center gap-1 rounded-full border py-0.5 pr-2 pl-1 text-[10.5px] font-extrabold transition-colors ${
                    active
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : disabled
                        ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300"
                        : "border-sky-100 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                  }`}
                  title={`${b.name} · ${b.requirement}`}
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

      {/* 5-2) ⏳ D-Day 알약 배지 — 내가 신청한 대회 칩(우선) → 제목 입력칸(연관검색 드롭다운 내장) → 날짜 입력칸 · D-XX 즉시 카운트 */}
      <div className="mt-2.5" data-testid="card-dday-section">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
          <span className="text-[11.5px] font-extrabold text-slate-700">⏳ D-Day 알약 배지</span>
          <span
            data-testid="card-dday-state"
            className={`text-[10.5px] font-semibold ${dday.enabled ? "text-blue-600" : "text-slate-400"}`}
          >
            {dday.enabled
              ? resolvedDday
                ? `표시 ON · ${resolvedDday.ddayText} · ${resolvedDday.label}`
                : "표시 ON · 제목·날짜를 입력해 주세요"
              : "표시 OFF · 카드에서 숨김"}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-2.5 py-2">
          <div className="min-w-0">
            <div className="text-[11.5px] font-extrabold text-slate-800">카드에 D-Day 표시</div>
            <div className="mt-0.5 text-[10px] leading-snug font-semibold text-slate-400">
              이름 아래에 <b className="text-slate-600">D-87 · 서울마라톤</b> 처럼 표시 · 지난 날짜는 D+N
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={dday.enabled}
            aria-label="카드에 D-Day 표시"
            data-testid="card-dday-toggle"
            data-on={dday.enabled ? "true" : "false"}
            onClick={() => {
              const nextEnabled = !dday.enabled;
              if (nextEnabled && !dday.title && !dday.targetDate && ddayRaces[0]) {
                applyRace({ title: ddayRaces[0].title, dateKey: ddayRaces[0].dateKey });
              } else {
                updateDday({ enabled: nextEnabled });
              }
            }}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
              dday.enabled ? "border-blue-600 bg-blue-600" : "border-slate-300 bg-slate-200"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                dday.enabled ? "translate-x-[18px]" : "translate-x-[2px]"
              }`}
            />
          </button>
        </div>

        {/* 내가 신청한 다가오는 대회 — 있으면 맨 위 칩으로 먼저 (D-XX 카운트 포함) */}
        {ddayRaces.length > 0 ? (
          <div className="mt-1.5" data-testid="card-dday-my-races">
            <div className="mb-1 text-[10px] font-bold text-slate-400">내가 신청한 다가오는 대회 — 먼저 1탭 선택</div>
            <div
              className={H_SLIDE_CLASS}
              role="group"
              aria-label="내가 신청한 대회 D-Day 빠른 선택"
              data-testid="card-dday-race-row"
            >
              {ddayRaces.map((r, i) => {
                const title = r.title.slice(0, CARD_DDAY_TITLE_MAX);
                const active = dday.enabled && dday.title === title && dday.targetDate === r.dateKey;
                const left = diffDateKeys(todayKey, r.dateKey);
                return (
                  <button
                    key={`${r.dateKey}-${r.title}-${i}`}
                    type="button"
                    data-testid={`card-dday-race-${i}`}
                    data-selected={active ? "true" : "false"}
                    aria-pressed={active}
                    title={`${r.title} · ${r.dateKey} (${formatDdayText(left)})`}
                    onClick={() => applyRace(r)}
                    className={`inline-flex shrink-0 snap-start items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold whitespace-nowrap transition-colors ${
                      active
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-sky-100 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                    }`}
                  >
                    <span className="tabular-nums font-extrabold text-blue-600">{formatDdayText(left)}</span>
                    <span className="tabular-nums text-[9.5px] text-slate-400">{r.dateKey.replace(/-/g, ".")}</span>
                    <span className="max-w-[132px] truncate">{r.title}</span>
                    {active ? <span aria-hidden="true">✓</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p
            data-testid="card-dday-race-empty"
            className="mt-1.5 rounded-lg border border-dashed border-sky-200 bg-sky-50/40 px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-500"
          >
            참여 신청한 다가오는 대회가 없어요 — 아래 대회명 입력칸에서 연관검색으로 찾아보세요.
          </p>
        )}

        {/* 대회명/제목 입력칸(연관검색 드롭다운 내장) → 날짜 입력칸 — 선택 뒤에도 언제든 자유롭게 수정 */}
        <div
          className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_170px]"
          data-testid="card-dday-search"
        >
          <div className="relative min-w-0">
            <input
              data-testid="card-dday-title"
              aria-label="D-Day 대회명 (연관검색)"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={raceOpen}
              aria-controls="card-dday-suggest-list"
              value={dday.title}
              maxLength={CARD_DDAY_TITLE_MAX}
              placeholder="🏁 대회명 입력 — 예: 서울, 마라톤 (연관검색)"
              autoComplete="off"
              onChange={(e) => {
                const next = e.target.value.slice(0, CARD_DDAY_TITLE_MAX);
                updateDday({ title: next, enabled: true });
                setRaceOpen(true);
              }}
              onFocus={() => {
                // 비어 있거나 날짜가 아직 없으면 포커스 시 다가오는 대회 후보부터 보여 준다
                if (!ddayQuery || !dday.targetDate) setRaceOpen(true);
              }}
              onBlur={() => setRaceOpen(false)}
              onKeyDown={(e) => {
                // 드롭다운이 열려 있을 때만 Esc 로 연관검색만 닫는다 (모달까지 닫히지 않게 전파 차단)
                if (e.key === "Escape" && raceOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  setRaceOpen(false);
                }
              }}
              className="field w-full min-w-0 !py-2 !text-[12.5px]"
            />
            {raceOpen ? (
              <div
                id="card-dday-suggest-list"
                data-testid="card-dday-search-results"
                role="listbox"
                aria-label="다가오는 대회 연관검색"
                className="absolute inset-x-0 top-full z-40 mt-1 max-h-[208px] overflow-y-auto rounded-xl border border-sky-200 bg-white shadow-[0_14px_30px_-14px_rgba(15,23,42,0.35)]"
              >
                {raceSearching && raceResults === null ? (
                  <p className="px-3 py-2 text-[11px] font-semibold text-slate-400">검색 중…</p>
                ) : raceResults && raceResults.length > 0 ? (
                  <ul className="divide-y divide-sky-50">
                    {raceResults.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected="false"
                          data-testid={`card-dday-search-item-${r.id}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyRace({ title: r.title, dateKey: r.eventDate })}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-sky-50"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[12px] font-extrabold text-slate-800">{r.title}</span>
                            <span className="mt-0.5 block truncate text-[10px] font-bold text-slate-400">
                              {[r.region, r.locationLabel].filter(Boolean).join(" · ") || "지역 정보 없음"}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block text-[11px] font-extrabold tabular-nums text-blue-600">{r.dday}</span>
                            <span className="block text-[10px] font-bold tabular-nums text-slate-400">{r.dateLabel}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p data-testid="card-dday-search-empty" className="px-3 py-2 text-[11px] font-semibold text-slate-400">
                    {ddayQuery
                      ? "연관검색 결과가 없어요 — 제목·날짜를 직접 적어도 됩니다."
                      : "다가오는 대회가 없어요 — 제목·날짜를 직접 적어 주세요."}
                  </p>
                )}
              </div>
            ) : null}
          </div>
          <input
            data-testid="card-dday-date"
            aria-label="D-Day 날짜"
            type="date"
            value={dday.targetDate}
            onChange={(e) => updateDday({ targetDate: e.target.value, enabled: true })}
            className="field min-w-0 w-full !py-2 !text-[12.5px]"
          />
        </div>
        <p className="mt-1 text-[10px] leading-snug font-semibold text-slate-400">
          대회명을 입력하면 다가오는 대회 연관검색이 뜨고, 고르면 날짜가 자동으로 채워집니다. 제목·날짜는 언제든 직접 수정해도 됩니다.
        </p>
      </div>

      {/* 6) 카드에 표시할 항목은 포인트 색상 상단바 바로 위(1-2)로 이동 */}

      {errorMsg ? (
        <p
          data-testid="card-style-err"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-semibold text-red-600"
        >
          {errorMsg}
        </p>
      ) : null}
      {savedMsg ? (
        <p
          data-testid="card-style-msg"
          className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] font-semibold text-emerald-700"
        >
          {savedMsg}
        </p>
      ) : null}

      <div
        data-testid="card-style-save-bar"
        className={`sticky bottom-0 z-20 mt-3 flex items-center justify-end gap-2 rounded-b-2xl border-t border-sky-100 bg-white/95 backdrop-blur ${
          embedded ? "-mx-3.5 px-3.5 pt-2 pb-1" : "-mx-4 -mb-4 rounded-b-[1.25rem] px-4 pt-2 pb-2 sm:-mx-5 sm:-mb-5 sm:px-5"
        }`}
      >
        <span className="hidden text-[10.5px] text-slate-400 sm:inline" data-testid="card-style-save-hint">
          {lockedFrameId
            ? "잠긴 테두리는 미리보기만 됩니다. 해금된 테두리를 고르면 저장할 수 있어요"
            : "잠긴 옵션을 누르면 해금 조건과 진행률을 볼 수 있어요"}
        </span>
        <button
          type="button"
          data-testid="card-style-save"
          disabled={saving || lockedFrameId != null}
          onClick={onSave}
          className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12px]"
        >
          {saving ? "저장 중…" : "꾸미기 저장"}
        </button>
      </div>
    </Wrapper>
  );
}
