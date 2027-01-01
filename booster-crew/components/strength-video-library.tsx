"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { StrengthPoseGuideModal } from "@/components/strength-pose-guide-modal";
import { formatMessage } from "@/lib/i18n/messages";
import {
  addStrengthImports,
  parseStrengthImports,
  strengthImportsStorageKey,
  type StrengthImportsByDate,
} from "@/lib/strength-imports";
import {
  applyStrengthGuideOverride,
  applyStrengthGuideOverridesToLibraryEntries,
  type StrengthGuideOverride,
  type StrengthGuideOverrides,
} from "@/lib/strength-guide-overrides";
import { savedMotionExerciseIds, type StrengthMotionOverrides } from "@/lib/strength-motion-overrides";
import type { MotionClip } from "@/lib/strength-motion-types";
import {
  STRENGTH_LIBRARY_CHIPS,
  buildStrengthLibraryEntries,
  filterStrengthLibraryEntries,
  type StrengthLibraryChipKey,
  type StrengthLibraryEntry,
} from "@/lib/strength-video-library";
import { DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS, resolveLibraryExerciseForGuide } from "@/lib/training-strength-library";

/* ------------------------------------------------------------------ */
/*  자세 가이드 카드 슬라이드 목록 (현재 필터·검색 결과 순서 그대로)          */
/* ------------------------------------------------------------------ */

/** 오버라이드 없음 — useMemo 의존성을 안정적으로 유지하는 상수 */
const NO_OVERRIDES: StrengthGuideOverrides = {};

function useGuideSlides(entries: StrengthLibraryEntry[], guideOverrides: StrengthGuideOverrides) {
  return useMemo(
    () =>
      entries.flatMap((e) => {
        const exercise = resolveLibraryExerciseForGuide(e.id, "base");
        return exercise ? [{ id: e.id, exercise: applyStrengthGuideOverride(exercise, guideOverrides[e.id]) }] : [];
      }),
    [entries, guideOverrides],
  );
}

/* ------------------------------------------------------------------ */
/*  카드 그리드 (보관함 · 피커 공용)                                     */
/* ------------------------------------------------------------------ */

function LibraryGrid({
  entries,
  selectable = false,
  studioTools = false,
  savedMotionIds,
  selectedIds,
  existingIds,
  hiddenIds,
  manageVisibility = false,
  onToggleVisibility,
  onOpen,
  onToggleSelect,
}: {
  entries: StrengthLibraryEntry[];
  selectable?: boolean;
  /** 관리자 보관함(/strength)에서만 — 카드 하단 「🧊 모션 편집」 링크 노출 */
  studioTools?: boolean;
  /** 저장된 3D 모션이 있는 운동 id — 카드에 「🧊 3D」 배지 */
  savedMotionIds?: Set<string>;
  /** 지금 비공개(회원 비노출)인 운동 id — 카드에 「비공개」 배지 + 공개 관리 토글 상태 */
  hiddenIds?: Set<string>;
  /** 관리자 「공개 관리」 모드 — 카드마다 공개/비공개 토글 버튼 */
  manageVisibility?: boolean;
  selectedIds?: Set<string>;
  /** 그 날 루틴에 이미 들어 있는 운동 — 「담김」 표시 · 선택 불가 */
  existingIds?: Set<string>;
  onOpen: (entry: StrengthLibraryEntry) => void;
  onToggleSelect?: (id: string) => void;
  onToggleVisibility?: (id: string) => void;
}) {
  const { m } = useI18n();
  const st = m.strength;
  return (
    <ul className="grid grid-cols-2 gap-2" data-testid="strength-library-grid">
      {entries.map((e) => {
        const selected = Boolean(selectable && selectedIds?.has(e.id));
        const existing = Boolean(existingIds?.has(e.id));
        return (
          <li key={e.id} className="min-w-0">
            <div
              data-testid={`strength-library-card-${e.id}`}
              data-selected={selected ? "1" : "0"}
              data-existing={existing ? "1" : "0"}
              className={
                "relative overflow-hidden rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition " +
                (selected
                  ? "border-blue-500 ring-2 ring-blue-200"
                  : existing
                    ? "border-emerald-200 bg-emerald-50/40"
                    : "border-sky-100")
              }
            >
              <button
                type="button"
                data-testid={`strength-library-open-${e.id}`}
                aria-label={formatMessage(st.videoAria, { name: e.shortName })}
                onClick={() => onOpen(e)}
                className="block w-full text-left"
              >
                <span className="relative block aspect-video w-full overflow-hidden bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    data-testid={`strength-library-poster-${e.id}`}
                    src={e.poster}
                    alt={formatMessage(st.posterAlt, { name: e.shortName })}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full bg-white object-contain"
                  />
                  <span
                    data-testid={`strength-library-video-badge-${e.id}`}
                    className="absolute top-1.5 left-1.5 rounded-md bg-blue-600/90 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-white"
                  >
                    {st.videoBadge}
                  </span>
                </span>
                <span className="block px-2 pt-1.5 text-[12px] leading-snug font-extrabold break-keep text-slate-900">
                  {e.shortName}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1 px-2 pb-2 text-[9.5px] leading-none font-bold">
                  <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-sky-700">{e.bodyPart}</span>
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-slate-600 tabular-nums">
                    {formatMessage(st.setsReps, { sets: e.sets, reps: e.reps })}
                  </span>
                  {savedMotionIds?.has(e.id) ? (
                    <span
                      data-testid={`strength-library-3d-badge-${e.id}`}
                      className="rounded-full bg-blue-50 px-1.5 py-0.5 text-blue-700"
                    >
                      🧊 3D
                    </span>
                  ) : null}
                  {hiddenIds?.has(e.id) ? (
                    <span
                      data-testid={`strength-library-hidden-badge-${e.id}`}
                      className="rounded-full bg-amber-100 px-1.5 py-0.5 text-amber-800"
                    >
                      {st.hiddenBadge}
                    </span>
                  ) : null}
                </span>
              </button>

              {selectable ? (
                <button
                  type="button"
                  data-testid={`strength-library-add-${e.id}`}
                  aria-pressed={selected}
                  aria-label={
                    existing
                      ? formatMessage(st.selectExistingAria, { name: e.shortName })
                      : selected
                        ? formatMessage(st.selectRemoveAria, { name: e.shortName })
                        : formatMessage(st.selectAddAria, { name: e.shortName })
                  }
                  disabled={existing}
                  onClick={() => onToggleSelect?.(e.id)}
                  className={
                    "absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full border text-[13px] leading-none font-extrabold shadow-sm transition active:scale-95 " +
                    (existing
                      ? "cursor-default border-emerald-300 bg-emerald-500 text-white"
                      : selected
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-sky-200 bg-white/95 text-blue-600 hover:bg-sky-50")
                  }
                >
                  {existing || selected ? "✓" : "+"}
                </button>
              ) : existing ? (
                <span
                  data-testid={`strength-library-added-${e.id}`}
                  className="absolute top-1.5 right-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-emerald-700"
                >
                  {st.addedBadge}
                </span>
              ) : null}

              {manageVisibility ? (
                <button
                  type="button"
                  data-testid={`strength-library-visibility-toggle-${e.id}`}
                  aria-pressed={hiddenIds?.has(e.id) ? "true" : "false"}
                  aria-label={formatMessage(st.visibilityToggleAria, { name: e.shortName })}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onToggleVisibility?.(e.id);
                  }}
                  className={
                    "flex h-8 w-full items-center justify-center gap-1 border-t text-[10.5px] leading-none font-extrabold transition active:scale-[0.99] " +
                    (hiddenIds?.has(e.id)
                      ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100")
                  }
                >
                  {hiddenIds?.has(e.id) ? st.hiddenToggle : st.publicToggle}
                </button>
              ) : studioTools ? (
                <Link
                  href={`/strength/studio?exercise=${encodeURIComponent(e.id)}`}
                  data-testid={`strength-library-studio-${e.id}`}
                  aria-label={formatMessage(st.studioEditAria, { name: e.shortName })}
                  onClick={(ev) => ev.stopPropagation()}
                  className="flex h-7 items-center justify-center gap-1 border-t border-sky-100 bg-sky-50/50 text-[10px] leading-none font-extrabold text-blue-700 transition hover:bg-sky-100"
                >
                  {st.studioEdit}
                </Link>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/*  🔒 보강운동 준비 중 안내 — 일반 회원(비로그인 포함)이 /strength ·      */
/*  /strength/studio 에 들어온 경우: 영상·목록·3D 스튜디오 없이 이 화면만 */
/* ------------------------------------------------------------------ */

export function StrengthComingSoonNotice() {
  const { m } = useI18n();
  const st = m.strength;
  return (
    <div className="mx-auto max-w-lg" data-testid="strength-coming-soon">
      <div className="panel relative overflow-hidden p-6 text-center sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-slate-400 via-slate-300 to-slate-200" />
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-slate-600">
          {st.comingSoonBadge}
        </span>
        <h1
          data-testid="strength-coming-soon-title"
          className="mt-3 text-[18px] leading-snug font-extrabold tracking-tight text-slate-900"
        >
          {st.comingSoonTitle}
        </h1>
        <p
          data-testid="strength-coming-soon-body"
          className="mt-1.5 text-[12.5px] leading-relaxed font-semibold break-keep text-slate-500"
        >
          {st.comingSoonBody}
        </p>
        <div className="mt-5 flex justify-center">
          <Link
            href="/home"
            data-testid="strength-coming-soon-home"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-sky-200 bg-white px-4 text-[12.5px] leading-none font-extrabold text-sky-700 hover:bg-sky-50"
          >
            {st.comingSoonHome}
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  관리자 전용 안내 (기존 컴포넌트 — 현행 /strength 는 준비 중 안내를 쓴다) */
/* ------------------------------------------------------------------ */

export function StrengthLibraryAdminOnlyNotice() {
  const { m } = useI18n();
  const st = m.strength;
  return (
    <div className="mx-auto max-w-lg" data-testid="strength-library-admin-only">
      <div className="panel relative overflow-hidden p-6 text-center sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400" />
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700">
          <span aria-hidden="true">🔒</span> {st.badgePlain}
        </span>
        <h1 data-testid="strength-library-admin-only-title" className="mt-3 text-[17px] leading-snug font-extrabold tracking-tight text-slate-900">
          {st.adminOnlyTitle}
        </h1>
        <p className="mt-1.5 text-[11.5px] leading-relaxed font-semibold break-keep text-slate-500">
          {st.adminOnlyBody}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/my-plan"
            data-testid="strength-library-admin-only-my-plan"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-blue-600 px-4 text-[12.5px] leading-none font-extrabold text-white hover:bg-blue-700"
          >
            {st.backToMyPlan}
          </Link>
          <Link
            href="/home"
            data-testid="strength-library-admin-only-home"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-sky-200 bg-white px-4 text-[12.5px] leading-none font-extrabold text-sky-700 hover:bg-sky-50"
          >
            {st.backHome}
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  전용 영상 보관함 페이지 (/strength)                                  */
/* ------------------------------------------------------------------ */

export function StrengthVideoLibraryView({
  memberId,
  today,
  initialGuideOverrides,
  initialMotionOverrides,
  initialHiddenIds,
}: {
  /** 로그인 회원 id — null 이면 게스트(담기 버튼은 로그인으로 안내) */
  memberId: string | null;
  /** 오늘 KST 날짜 YYYY-MM-DD — 「+ 오늘 루틴에 담기」의 대상 날짜 */
  today: string;
  /** 서버에서 미리 읽어 온 관리자 글 수정값 (운동 id 별) — 없으면 빈 맵 */
  initialGuideOverrides?: StrengthGuideOverrides;
  /** 서버에서 미리 읽어 온 저장된 3D 모션 (운동 id 별) — 있으면 그 운동 모달은 3D 모션부터 보여 준다 */
  initialMotionOverrides?: StrengthMotionOverrides;
  /** 서버에서 미리 읽어 온 비공개(회원 비노출) 운동 id 목록 — 없으면 기본 15종 숨김 */
  initialHiddenIds?: string[];
}) {
  const router = useRouter();
  const { m } = useI18n();
  const st = m.strength;
  // 관리자가 저장한 자세 가이드 글 수정값 — 저장·되돌리기 직후 이 상태로 목록·모달에 즉시 반영한다
  const [guideOverrides, setGuideOverrides] = useState<StrengthGuideOverrides>(initialGuideOverrides ?? {});
  function handleGuideOverrideChange(exerciseId: string, override: StrengthGuideOverride | null) {
    setGuideOverrides((prev) => {
      const next = { ...prev };
      if (override) next[exerciseId] = override;
      else delete next[exerciseId];
      return next;
    });
  }
  // 저장된 3D 모션 — 관리자가 모달에서 해제하면 이 상태로 목록·모달에 즉시 반영한다
  const [motionOverrides, setMotionOverrides] = useState<StrengthMotionOverrides>(initialMotionOverrides ?? {});
  function handleMotionOverrideChange(exerciseId: string, clip: MotionClip | null) {
    setMotionOverrides((prev) => {
      const next = { ...prev };
      if (clip) next[exerciseId] = clip;
      else delete next[exerciseId];
      return next;
    });
  }
  const savedMotionIds = useMemo(() => savedMotionExerciseIds(motionOverrides), [motionOverrides]);
  const entries = useMemo(
    () => applyStrengthGuideOverridesToLibraryEntries(buildStrengthLibraryEntries(), guideOverrides),
    [guideOverrides],
  );
  const storageKey = useMemo(() => strengthImportsStorageKey(memberId), [memberId]);
  const [imports, setImports] = useState<StrengthImportsByDate>({});
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<StrengthLibraryChipKey>("all");
  const [guideId, setGuideId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // 공개/비공개 목록 — saved = 지금 적용 중(서버 저장값), draft = 「공개 관리」 편집 중인 목록
  const [savedHiddenIds, setSavedHiddenIds] = useState<Set<string>>(
    () => new Set(initialHiddenIds ?? DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS),
  );
  const [draftHiddenIds, setDraftHiddenIds] = useState<Set<string>>(
    () => new Set(initialHiddenIds ?? DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS),
  );
  const [manageOpen, setManageOpen] = useState(false);
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "public" | "hidden">("all");
  const [visibilitySaving, setVisibilitySaving] = useState(false);
  const [visibilityStatus, setVisibilityStatus] = useState<string | null>(null);
  const [visibilityError, setVisibilityError] = useState(false);

  function openVisibilityManage() {
    setDraftHiddenIds(new Set(savedHiddenIds));
    setVisibilityFilter("all");
    setVisibilityStatus(null);
    setVisibilityError(false);
    setManageOpen(true);
  }
  function closeVisibilityManage() {
    setDraftHiddenIds(new Set(savedHiddenIds));
    setManageOpen(false);
    setVisibilityFilter("all");
    setVisibilityStatus(null);
    setVisibilityError(false);
  }
  function toggleDraftVisibility(id: string) {
    setVisibilityStatus(null);
    setVisibilityError(false);
    setDraftHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function saveVisibility() {
    if (visibilitySaving) return;
    setVisibilitySaving(true);
    setVisibilityStatus(null);
    setVisibilityError(false);
    try {
      const res = await fetch("/api/strength/visibility", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hiddenIds: Array.from(draftHiddenIds) }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; hiddenIds?: unknown; error?: string };
      if (!res.ok || json.ok !== true) throw new Error(json.error || st.errSaveVisibility);
      const nextList = Array.isArray(json.hiddenIds)
        ? json.hiddenIds.filter((v): v is string => typeof v === "string")
        : Array.from(draftHiddenIds);
      const nextSet = new Set(nextList);
      setSavedHiddenIds(nextSet);
      setDraftHiddenIds(new Set(nextSet));
      setVisibilityStatus(
        formatMessage(st.savedVisibilityStatus, {
          public: entries.length - nextSet.size,
          hidden: nextSet.size,
        }),
      );
    } catch (err) {
      setVisibilityError(true);
      setVisibilityStatus(err instanceof Error ? err.message : st.errSaveVisibility);
    } finally {
      setVisibilitySaving(false);
    }
  }

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setImports(parseStrengthImports(raw));
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const baseFiltered = useMemo(() => filterStrengthLibraryEntries(entries, query, chip), [entries, query, chip]);
  // 「공개 관리」 중에는 초안(draft) 기준으로 공개/비공개 필터를 적용한다 (토글하면 즉시 반영)
  const filtered = useMemo(() => {
    if (!manageOpen || visibilityFilter === "all") return baseFiltered;
    const wantHidden = visibilityFilter === "hidden";
    return baseFiltered.filter((e) => draftHiddenIds.has(e.id) === wantHidden);
  }, [baseFiltered, manageOpen, visibilityFilter, draftHiddenIds]);
  const savedPublicCount = entries.length - savedHiddenIds.size;
  const draftPublicCount = entries.length - draftHiddenIds.size;
  const changedVisibilityCount = useMemo(() => {
    let n = 0;
    for (const e of entries) {
      if (savedHiddenIds.has(e.id) !== draftHiddenIds.has(e.id)) n += 1;
    }
    return n;
  }, [entries, savedHiddenIds, draftHiddenIds]);
  const addedToday = useMemo(() => new Set(memberId ? (imports[today] ?? []) : []), [imports, today, memberId]);
  // 자세 가이드 카드는 현재 필터·검색 결과 목록을 그대로 페이지로 넘긴다 (관리자 글 수정값 반영)
  const guideSlides = useGuideSlides(filtered, guideOverrides);
  const guideIndex = guideId ? guideSlides.findIndex((s) => s.id === guideId) : -1;

  function addToToday(id: string) {
    if (!memberId) {
      router.push("/login?next=/strength");
      return;
    }
    // 상태 업데이터에서 계산하던 added 플래그를 밖에서 먼저 계산한다 — 토스트 문구가 동기적으로 정확해진다
    const next = addStrengthImports(imports, today, [id]);
    const added = next !== imports;
    if (added) {
      setImports(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore quota / private mode
      }
    }
    const ex = entries.find((e) => e.id === id);
    setToast(
      added
        ? formatMessage(st.toastAdded, { name: ex?.shortName ?? st.exerciseFallback })
        : st.toastAlready,
    );
    setGuideId(null);
  }

  return (
    <div className="min-w-0 space-y-3" data-testid="strength-library-view">
      <header className="panel relative overflow-hidden p-4 sm:p-5" data-testid="strength-library-header">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400" />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700">
              {st.badge}
            </span>
            <h1
              data-testid="strength-library-title"
              className="mt-2 text-xl leading-snug font-extrabold tracking-tight text-slate-900 sm:text-2xl"
            >
              {st.titlePrefix} <span className="text-blue-600 tabular-nums">{entries.length}</span>{st.titleSuffix}
            </h1>
            <p className="mt-1 text-[11.5px] leading-relaxed font-semibold text-slate-500">
              {st.intro}
            </p>
            <p
              data-testid="strength-library-visibility-summary"
              className="mt-1 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] leading-none font-extrabold text-slate-600 tabular-nums"
            >
              {formatMessage(st.visibilitySummary, { public: savedPublicCount, hidden: savedHiddenIds.size })}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <Link
              href="/strength/studio?exercise=bird-dog"
              data-testid="strength-library-studio-link"
              className="rounded-xl bg-blue-600 px-2.5 py-1.5 text-[11px] leading-none font-extrabold text-white shadow-[0_8px_18px_-10px_rgba(37,99,235,0.9)] hover:bg-blue-700"
            >
              {st.studioLink}
            </Link>
            <button
              type="button"
              data-testid="strength-library-manage-btn"
              aria-pressed={manageOpen}
              onClick={() => (manageOpen ? closeVisibilityManage() : openVisibilityManage())}
              className={
                "rounded-xl px-2.5 py-1.5 text-[11px] leading-none font-extrabold transition " +
                (manageOpen
                  ? "border border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200"
                  : "border border-sky-200 bg-white text-sky-700 hover:bg-sky-50")
              }
            >
              {st.manageBtn}
            </button>
            <Link
              href="/my-plan"
              data-testid="strength-library-back"
              className="rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] leading-none font-bold text-sky-700 hover:bg-sky-50"
            >
              {st.backToMyPlan}
            </Link>
          </div>
        </div>

        {/* 검색 */}
        <div className="relative mt-3">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[12px] text-slate-400" aria-hidden="true">
            🔍
          </span>
          <input
            data-testid="strength-library-search"
            type="search"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={st.searchPh}
            aria-label={st.searchAria}
            className="h-10 w-full rounded-xl border border-sky-200 bg-white pr-8 pl-8 text-[12.5px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
          {query ? (
            <button
              type="button"
              data-testid="strength-library-search-clear"
              aria-label={st.clearAria}
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold text-slate-400 hover:bg-slate-100"
            >
              ✕
            </button>
          ) : null}
        </div>

        {/* 부위/카테고리 필터 칩 */}
        <div
          data-testid="strength-library-chips"
          data-no-swipe="1"
          role="group"
          aria-label={st.chipAria}
          className="mt-2.5 flex flex-wrap gap-1.5"
        >
          {STRENGTH_LIBRARY_CHIPS.map((c) => {
            const active = chip === c.key;
            return (
              <button
                key={c.key}
                type="button"
                data-testid={`strength-library-chip-${c.key}`}
                aria-pressed={active}
                onClick={() => setChip(c.key)}
                className={
                  "h-8 shrink-0 rounded-full border px-3 text-[11.5px] font-extrabold whitespace-nowrap transition " +
                  (active
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                }
              >
                {chipLabel(c.key, c.label, st)}
              </button>
            );
          })}
        </div>
        <p data-testid="strength-library-count" className="mt-1 text-[10.5px] leading-none font-bold text-slate-500 tabular-nums">
          {formatMessage(st.countText, { shown: filtered.length, total: entries.length })}
        </p>
      </header>

      {manageOpen ? (
        <section
          data-testid="strength-library-visibility-panel"
          className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[13px] leading-snug font-extrabold text-slate-900">{st.manageTitle}</h2>
              <p className="mt-0.5 text-[10.5px] leading-relaxed font-semibold text-slate-600">
                {st.manageBody}
              </p>
            </div>
            <span
              data-testid="strength-library-visibility-changes"
              className="shrink-0 rounded-full bg-white px-2 py-1 text-[10.5px] leading-none font-extrabold text-slate-700 tabular-nums"
            >
              {formatMessage(st.changes, { count: changedVisibilityCount })}
            </span>
          </div>
          <p
            data-testid="strength-library-visibility-draft-count"
            className="mt-2 text-[11px] leading-none font-extrabold text-slate-700 tabular-nums"
          >
            {formatMessage(st.visibilitySummary, { public: draftPublicCount, hidden: draftHiddenIds.size })}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={st.visibilityFilterAria}>
            {([
              { key: "all", label: formatMessage(st.filterAll, { count: entries.length }) },
              { key: "public", label: formatMessage(st.filterPublic, { count: draftPublicCount }) },
              { key: "hidden", label: formatMessage(st.filterHidden, { count: draftHiddenIds.size }) },
            ] as const).map((f) => {
              const active = visibilityFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  data-testid={`strength-library-visibility-filter-${f.key}`}
                  aria-pressed={active}
                  onClick={() => setVisibilityFilter(f.key)}
                  className={
                    "h-8 shrink-0 rounded-full border px-3 text-[11px] font-extrabold whitespace-nowrap transition tabular-nums " +
                    (active
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-amber-200 bg-white text-slate-600 hover:bg-amber-50")
                  }
                >
                  {f.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              data-testid="strength-library-visibility-save"
              disabled={changedVisibilityCount === 0 || visibilitySaving}
              onClick={() => void saveVisibility()}
              className="h-10 flex-1 rounded-xl bg-blue-600 px-4 text-[12.5px] font-extrabold text-white transition active:scale-[0.98] disabled:opacity-40"
            >
              {visibilitySaving
                ? st.saving
                : changedVisibilityCount > 0
                  ? formatMessage(st.saveWithChanges, { count: changedVisibilityCount })
                  : st.save}
            </button>
            <button
              type="button"
              data-testid="strength-library-visibility-cancel"
              disabled={visibilitySaving}
              onClick={closeVisibilityManage}
              className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-[12.5px] font-extrabold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              {m.common.cancel}
            </button>
          </div>
          {visibilityStatus ? (
            <p
              data-testid="strength-library-visibility-status"
              role="status"
              className={
                "mt-2 rounded-xl px-2.5 py-2 text-[11px] leading-snug font-bold " +
                (visibilityError ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700")
              }
            >
              {visibilityStatus}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="rounded-2xl border border-sky-100 bg-white/70 p-2.5 sm:p-3" data-testid="strength-library-list">
        {filtered.length > 0 ? (
          <LibraryGrid
            entries={filtered}
            studioTools
            manageVisibility={manageOpen}
            hiddenIds={manageOpen ? draftHiddenIds : savedHiddenIds}
            savedMotionIds={savedMotionIds}
            existingIds={manageOpen ? undefined : addedToday}
            onOpen={(e) => setGuideId(e.id)}
            onToggleVisibility={toggleDraftVisibility}
          />
        ) : (
          <div data-testid="strength-library-empty" className="py-10 text-center">
            <p className="text-[13px] font-extrabold text-slate-700">{st.emptyTitle}</p>
            <p className="mt-1 text-[11.5px] font-semibold text-slate-500">
              {st.emptyBody}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setChip("all");
              }}
              className="mt-3 h-9 rounded-xl border border-sky-200 bg-white px-3 text-[12px] font-extrabold text-sky-700 hover:bg-sky-50"
            >
              {st.viewAll}
            </button>
          </div>
        )}
      </section>

      <p className="px-1 text-[10.5px] leading-relaxed font-semibold text-slate-400">
        {st.footerNote}
      </p>

      {guideIndex >= 0 ? (
        <StrengthPoseGuideModal
          exercises={guideSlides.map((s) => s.exercise)}
          index={guideIndex}
          onIndexChange={(next) => setGuideId(guideSlides[next]?.id ?? null)}
          onClose={() => setGuideId(null)}
          onAddToRoutine={(ex) => addToToday(ex.exerciseId ?? "")}
          isAddedToRoutine={(ex) => Boolean(ex.exerciseId && addedToday.has(ex.exerciseId))}
          addToRoutineLabel={memberId ? st.addToday : st.addTodayGuest}
          adminStudioTools
          canEditGuide
          guideOverrides={guideOverrides}
          motionOverrides={motionOverrides}
          onGuideOverrideChange={handleGuideOverrideChange}
          onMotionOverrideChange={handleMotionOverrideChange}
        />
      ) : null}

      {toast ? (
        <div
          data-testid="strength-library-toast"
          role="status"
          className="fixed inset-x-4 bottom-5 z-[215] mx-auto flex max-w-sm items-center justify-between gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-[12px] font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(37,99,235,0.8)]"
        >
          <span className="min-w-0">{toast}</span>
          <Link href="/my-plan" className="shrink-0 rounded-lg bg-white/20 px-2 py-1 text-[11px] leading-none text-white">
            {st.toastMyPlan}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  보강운동 불러오기 피커 (날짜 상세 시트에서 열림)                      */
/* ------------------------------------------------------------------ */

export function StrengthImportPickerModal({
  dateLabel,
  existingIds,
  onAdd,
  onClose,
  guideOverrides,
  onGuideOverrideChange,
  motionOverrides,
  onMotionOverrideChange,
  hiddenIds,
  canEditGuide = false,
}: {
  /** 대상 날짜 라벨 (예: 12월 29일 (화)) */
  dateLabel: string;
  /** 그 날 루틴에 이미 들어 있는 운동 id (기본 추천 루틴 포함) */
  existingIds: string[];
  onAdd: (ids: string[]) => void;
  onClose: () => void;
  /** 관리자가 저장한 자세 가이드 글 수정값 — 피커 카드·가이드 모달에 반영 */
  guideOverrides?: StrengthGuideOverrides;
  onGuideOverrideChange?: (exerciseId: string, override: StrengthGuideOverride | null) => void;
  /** 저장된 3D 모션 — 피커 카드·가이드 모달에 반영 */
  motionOverrides?: StrengthMotionOverrides;
  onMotionOverrideChange?: (exerciseId: string, clip: MotionClip | null) => void;
  /** 비공개(회원 비노출) 운동 id — 피커 카드에 「비공개」 배지 (관리자 피커는 100종 전부 표시) */
  hiddenIds?: string[];
  /** 플랫폼 관리자만 — 가이드 모달 「✏️ 글 수정」 버튼 */
  canEditGuide?: boolean;
}) {
  const { m } = useI18n();
  const st = m.strength;
  const activeOverrides = guideOverrides ?? NO_OVERRIDES;
  const hiddenIdSet = useMemo(
    () => new Set(hiddenIds ?? DEFAULT_HIDDEN_STRENGTH_EXERCISE_IDS),
    [hiddenIds],
  );
  const savedMotionIds = useMemo(() => savedMotionExerciseIds(motionOverrides), [motionOverrides]);
  const entries = useMemo(
    () => applyStrengthGuideOverridesToLibraryEntries(buildStrengthLibraryEntries(), activeOverrides),
    [activeOverrides],
  );
  const existingSet = useMemo(() => new Set(existingIds), [existingIds]);
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<StrengthLibraryChipKey>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [guideId, setGuideId] = useState<string | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // 자세 가이드가 위에 떠 있으면 가이드만 닫힌다 (가이드가 ESC 를 직접 처리)
      if (document.querySelector('[data-testid="pose-guide-overlay"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const filtered = useMemo(() => filterStrengthLibraryEntries(entries, query, chip), [entries, query, chip]);
  // 자세 가이드 카드는 현재 필터·검색 결과 목록을 그대로 페이지로 넘긴다 (관리자 글 수정값 반영)
  const guideSlides = useGuideSlides(filtered, activeOverrides);
  const guideIndex = guideId ? guideSlides.findIndex((s) => s.id === guideId) : -1;

  function toggleSelect(id: string) {
    if (existingSet.has(id)) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirm() {
    if (selected.size === 0) return;
    onAdd(Array.from(selected));
  }

  return (
    <div
      data-testid="strength-picker-overlay"
      className="fixed inset-0 z-[180] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={st.pickerAria}
      onClick={onClose}
    >
      <div
        data-testid="strength-picker-modal"
        className="flex max-h-[90svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 border-b border-sky-100 px-4 pt-4 pb-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                {st.pickerBadge}
              </span>
              <h3 className="mt-1.5 text-[15px] leading-snug font-extrabold text-slate-900">
                {formatMessage(st.pickerTitle, { date: dateLabel })}
              </h3>
              <p className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500">
                {st.pickerSub}
              </p>
            </div>
            <button
              type="button"
              data-testid="strength-picker-close"
              aria-label={m.common.close}
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50"
            >
              ✕
            </button>
          </div>

          <div className="relative mt-2.5">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[12px] text-slate-400" aria-hidden="true">
              🔍
            </span>
            <input
              data-testid="strength-picker-search"
              type="search"
              inputMode="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={st.pickerSearchPh}
              aria-label={st.searchAria}
              className="h-9 w-full rounded-xl border border-sky-200 bg-white pr-3 pl-8 text-[12px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div
            data-testid="strength-picker-chips"
            data-no-swipe="1"
            role="group"
            aria-label={st.chipAria}
            className="mt-2 flex flex-wrap gap-1.5"
          >
            {STRENGTH_LIBRARY_CHIPS.map((c) => {
              const active = chip === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  data-testid={`strength-picker-chip-${c.key}`}
                  aria-pressed={active}
                  onClick={() => setChip(c.key)}
                  className={
                    "h-7 shrink-0 rounded-full border px-2.5 text-[11px] font-extrabold whitespace-nowrap transition " +
                    (active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {chipLabel(c.key, c.label, st)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5" data-no-swipe="1">
          {filtered.length > 0 ? (
            <LibraryGrid
              entries={filtered}
              selectable
              savedMotionIds={savedMotionIds}
              hiddenIds={hiddenIdSet}
              selectedIds={selected}
              existingIds={existingSet}
              onOpen={(e) => setGuideId(e.id)}
              onToggleSelect={toggleSelect}
            />
          ) : (
            <div data-testid="strength-picker-empty" className="py-10 text-center">
              <p className="text-[13px] font-extrabold text-slate-700">{st.emptyTitle}</p>
              <p className="mt-1 text-[11px] font-semibold text-slate-500">{st.pickerEmptyBody}</p>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-sky-100 bg-white px-4 pt-2.5 pb-4">
          <div className="flex items-center justify-between gap-2">
            <p data-testid="strength-picker-status" className="text-[11px] leading-none font-extrabold text-slate-500 tabular-nums">
              {selected.size > 0
                ? formatMessage(st.selectedCount, { count: selected.size })
                : st.selectPrompt}
            </p>
            <button
              type="button"
              data-testid="strength-picker-confirm"
              disabled={selected.size === 0}
              onClick={confirm}
              className={
                "h-11 flex-1 rounded-xl px-4 text-[13px] font-extrabold transition active:scale-[0.98] disabled:opacity-40 " +
                (selected.size > 0
                  ? "bg-blue-600 text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700"
                  : "bg-blue-600 text-white")
              }
            >
              {selected.size > 0
                ? formatMessage(st.addSelected, { count: selected.size })
                : st.addRoutine}
            </button>
          </div>
        </div>
      </div>

      {guideIndex >= 0 ? (
        <div onClick={(e) => e.stopPropagation()}>
          <StrengthPoseGuideModal
            exercises={guideSlides.map((s) => s.exercise)}
            index={guideIndex}
            onIndexChange={(next) => setGuideId(guideSlides[next]?.id ?? null)}
            onClose={() => setGuideId(null)}
            onAddToRoutine={(ex) => toggleSelect(ex.exerciseId ?? "")}
            isAddedToRoutine={(ex) =>
              Boolean(ex.exerciseId && (existingSet.has(ex.exerciseId) || selected.has(ex.exerciseId)))
            }
            addToRoutineLabel={st.addThisDay}
            canEditGuide={canEditGuide}
            guideOverrides={guideOverrides}
            motionOverrides={motionOverrides}
            onGuideOverrideChange={onGuideOverrideChange}
            onMotionOverrideChange={onMotionOverrideChange}
          />
        </div>
      ) : null}
    </div>
  );
}

/** 부위 필터 칩 라벨 — ko 는 라이브러리 원문 그대로, en 은 사전의 영문 라벨 */
type StrengthMessages = ReturnType<typeof import("@/lib/i18n/messages").getMessages>;
function chipLabel(key: StrengthLibraryChipKey, koLabel: string, st: StrengthMessages["strength"]): string {
  switch (key) {
    case "all":
      return st.chipAll;
    case "lower":
      return st.chipLower;
    case "ankle":
      return st.chipAnkle;
    case "core":
      return st.chipCore;
    case "warmup":
      return st.chipWarmup;
    case "stretch":
      return st.chipStretch;
    default:
      return koLabel;
  }
}
