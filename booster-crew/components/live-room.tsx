"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ConfirmDeleteModal } from "@/components/confirm-delete-modal";
import { LiveDistanceChip, LiveStatusPill } from "@/components/live-badges";
import { LiveFinishRecords } from "@/components/live-finish-records";
import { PublicGrowthCta } from "@/components/public-growth-cta";
import type { RaceFinishRecord } from "@/lib/race-certificate";
import { formatKoreanDate, todayKstDateKey } from "@/lib/kst";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import {
  LIVE_CHEER_REACTIONS,
  LIVE_DISTANCE_PRESETS,
  LIVE_RUNNER_COLORS,
  checkpointOptions,
  cleanCheerText,
  distancePresetId,
  formatKstClock,
  formatKstClockWithDate,
  formatPace,
  formatRelativeTime,
  formatSecPerKmInput,
  isoToKstInputValue,
  liveCheerReactionText,
  parseGpxToCourse,
  parsePaceInput,
  projectRunner,
  distanceShortLabel,
  type CoursePoint,
  type LiveCheer,
  type LiveRoom,
  type LiveRoomBundle,
  type LiveRoomStatus,
  type LiveRunner,
  type LiveSplit,
  type RunnerProjection,
} from "@/lib/live-tracking";

const LiveCourseMap = dynamic(() => import("@/components/live-course-map"), {
  ssr: false,
  loading: () => <div className="h-[240px] w-full animate-pulse bg-sky-50 sm:h-[340px]" data-testid="live-course-map-loading" />,
});

const LiveCourseRail = dynamic(() => import("@/components/live-course-rail"), {
  ssr: false,
  loading: () => <div className="h-[190px] w-full animate-pulse bg-sky-50" data-testid="live-course-rail-loading" />,
});

export type LiveRoomViewer = {
  memberId: string | null;
  memberName: string;
  canManage: boolean;
  /** 로그인 회원의 대표 크루 이름(선택) — 기록증 크루명 프리필용 */
  crewName?: string | null;
};

type ApiResult = { ok: boolean; data: Record<string, unknown> };

function splitSourceLabel(source: LiveSplit["source"], t: Messages["liveRoom"]): string {
  if (source === "official") return t.sourceOfficial;
  if (source === "gps") return "GPS";
  return t.sourceMeasured;
}

async function apiSend(path: string, method: string, payload?: unknown): Promise<ApiResult> {
  try {
    const res = await fetch(path, {
      method,
      headers: payload !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok && data.ok !== false, data };
  } catch {
    return { ok: false, data: { error: "네트워크 오류가 났어요. 잠시 후 다시 시도해 주세요." } };
  }
}

export default function LiveRoomClient({
  initialBundle,
  viewer,
  shareUrl,
  serverNowMs,
  officialFinishRecords = [],
}: {
  initialBundle: LiveRoomBundle;
  viewer: LiveRoomViewer;
  shareUrl: string;
  serverNowMs: number;
  /** 이 대회와 매칭된 공식기록(서버에서 계산) — 완주 기록 · 기록증 섹션에서 합쳐 보여 준다 */
  officialFinishRecords?: RaceFinishRecord[];
}) {
  const router = useRouter();
  const [bundle, setBundle] = useState<LiveRoomBundle>(initialBundle);
  const { room, runners, splits, cheers } = bundle;

  const [nowMs, setNowMs] = useState<number>(serverNowMs);

  // 현재 시각 갱신(예상 위치·ETA) — 첫 렌더 뒤 동기화하고 20초마다 갱신
  useEffect(() => {
    const sync = window.setTimeout(() => setNowMs(Date.now()), 0);
    const timer = setInterval(() => setNowMs(Date.now()), 20000);
    return () => {
      window.clearTimeout(sync);
      clearInterval(timer);
    };
  }, []);

  // 방 설정·러너·통과 기록·응원을 방금 바꿨으면 20초 동안은 폴링도 CDN 캐시를 건너뛰고(?fresh=1)
  // 서버에서 바로 최신 상태를 읽는다 — 등록 직후 엣지 캐시의 옛 상태로 화면이 되돌아가지 않게.
  const lastMutationAtRef = useRef(0);
  const markMutated = useCallback(() => {
    lastMutationAtRef.current = Date.now();
  }, []);

  // 15초 자동 폴링 — 응원·통과 기록·상태를 모두에게 맞춘다
  const refresh = useCallback(async (options?: { fresh?: boolean }) => {
    try {
      const fresh = options?.fresh === true || Date.now() - lastMutationAtRef.current < 20_000;
      const res = await fetch(`/api/live/${room.id}${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok && data.ok && data.bundle) {
        setBundle(data.bundle as LiveRoomBundle);
      }
    } catch {
      // 다음 폴링에서 재시도
    }
  }, [room.id]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const projections = useMemo(() => {
    const map: Record<string, RunnerProjection> = {};
    for (const r of runners) map[r.id] = projectRunner(room, r, splits, nowMs);
    return map;
  }, [room, runners, splits, nowMs]);

  const splitsByRunner = useMemo(() => {
    const map: Record<string, LiveSplit[]> = {};
    for (const s of splits) {
      (map[s.runner_id] ??= []).push(s);
    }
    return map;
  }, [splits]);

  const runnerById = useMemo(() => {
    const map: Record<string, LiveRunner> = {};
    for (const r of runners) map[r.id] = r;
    return map;
  }, [runners]);

  const todayKey = todayKstDateKey();
  const { m, locale } = useI18n();
  const lr = m.liveRoom;
  const lv = m.live;

  // UI 상태
  const [expandedRunnerId, setExpandedRunnerId] = useState<string | null>(null);
  const [selectedRunnerId, setSelectedRunnerId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const [copied, setCopied] = useState(false);
  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      showToast(lr.toastCopied);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(lr.toastCopyManual);
    }
  }

  // 통과 기록 빠른 입력 상태(한 명씩 펼침)
  const [manualKm, setManualKm] = useState<string>("");
  const [manualAt, setManualAt] = useState<string>("");
  const [splitBusy, setSplitBusy] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);

  function toggleRunner(runnerId: string) {
    setExpandedRunnerId((prev) => (prev === runnerId ? null : runnerId));
    setSelectedRunnerId(runnerId);
    setSplitError(null);
    setManualAt(isoToKstInputValue(new Date().toISOString()));
    const runner = runnerById[runnerId];
    if (runner) {
      const proj = projections[runner.id];
      const options = checkpointOptions(room.distance_km);
      const next = options.find((o) => o.km > (proj?.lastActual?.checkpointKm ?? 0) + 0.001) ?? options[options.length - 1];
      setManualKm(String(next.km));
    }
  }

  function selectRunnerFromCourse(runnerId: string) {
    setSelectedRunnerId(runnerId);
    setExpandedRunnerId(runnerId);
    setSplitError(null);
    setManualAt(isoToKstInputValue(new Date().toISOString()));
    const runner = runnerById[runnerId];
    if (runner) {
      const proj = projections[runner.id];
      const options = checkpointOptions(room.distance_km);
      const next = options.find((o) => o.km > (proj?.lastActual?.checkpointKm ?? 0) + 0.001) ?? options[options.length - 1];
      setManualKm(String(next.km));
    }
    window.requestAnimationFrame(() => {
      const el = document.querySelector(`[data-testid="live-runner-${runnerById[runnerId]?.bib_number ?? ""}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  async function quickSplit(runner: LiveRunner, checkpointKm: number, label: string) {
    if (splitBusy) return;
    setSplitBusy(true);
    setSplitError(null);
    const passedAt = new Date().toISOString();
    const res = await apiSend(`/api/live/${room.id}/splits`, "POST", { runnerId: runner.id, checkpointKm, passedAt });
    setSplitBusy(false);
    if (!res.ok) {
      setSplitError(String(res.data.error ?? lr.errSaveSplit));
      return;
    }
    showToast(formatMessage(lr.toastSplitRecordedAt, { name: runner.display_name, label, time: formatKstClock(Date.parse(passedAt)) }));
    markMutated();
    await refresh();
  }

  async function manualSplit(runner: LiveRunner) {
    if (splitBusy) return;
    const km = Number(manualKm);
    if (!Number.isFinite(km) || km <= 0) {
      setSplitError(lr.errPickCheckpoint);
      return;
    }
    if (!manualAt) {
      setSplitError(lr.errPassTime);
      return;
    }
    setSplitBusy(true);
    setSplitError(null);
    const res = await apiSend(`/api/live/${room.id}/splits`, "POST", { runnerId: runner.id, checkpointKm: km, passedAt: manualAt });
    setSplitBusy(false);
    if (!res.ok) {
      setSplitError(String(res.data.error ?? lr.errSaveSplit));
      return;
    }
    const label = checkpointOptions(room.distance_km).find((o) => Math.abs(o.km - km) <= 0.08)?.label ?? `${km}K`;
    showToast(formatMessage(lr.toastSplitRecorded, { name: runner.display_name, label }));
    markMutated();
    await refresh();
  }

  async function removeSplit(runner: LiveRunner, splitId: string) {
    if (splitBusy) return;
    setSplitBusy(true);
    const res = await apiSend(`/api/live/${room.id}/splits/${splitId}`, "DELETE");
    setSplitBusy(false);
    if (!res.ok) {
      setSplitError(String(res.data.error ?? lr.errDeleteRecord));
      return;
    }
    showToast(lr.toastSplitDeleted);
    markMutated();
    await refresh();
  }

  // 응원 피드
  const [cheerName, setCheerName] = useState(viewer.memberName || "");
  const [cheerMessage, setCheerMessage] = useState("");
  const [cheerTargetId, setCheerTargetId] = useState<string | null>(null);
  const [cheerSending, setCheerSending] = useState(false);
  const [cheerError, setCheerError] = useState<string | null>(null);
  const cheerPanelRef = useRef<HTMLElement | null>(null);
  const cheerNameRef = useRef<HTMLInputElement | null>(null);
  const cheerMsgRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (viewer.memberName) return;
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem("crewone_live_cheer_name");
        if (saved) setCheerName(saved);
      } catch {
        // localStorage 사용 불가 환경 무시
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [viewer.memberName]);

  const cheerTarget = cheerTargetId ? runnerById[cheerTargetId] ?? null : null;

  async function sendCheer(opts: { emoji?: string; message?: string }) {
    if (cheerSending) return;
    setCheerError(null);
    const name = cleanCheerText(cheerName, 20);
    if (!name) {
      setCheerError(lr.errCheerName);
      cheerNameRef.current?.focus();
      return;
    }
    setCheerSending(true);
    const res = await apiSend(`/api/live/${room.id}/cheers`, "POST", {
      authorName: name,
      emoji: opts.emoji ?? null,
      message: opts.message ?? null,
      runnerId: cheerTargetId,
    });
    setCheerSending(false);
    if (!res.ok) {
      setCheerError(String(res.data.error ?? lr.errCheerSave));
      return;
    }
    const cheer = res.data.cheer as LiveCheer | undefined;
    if (cheer) {
      setBundle((prev) => ({ ...prev, cheers: [cheer, ...prev.cheers].slice(0, 100) }));
      markMutated();
    }
    try {
      window.localStorage.setItem("crewone_live_cheer_name", name);
    } catch {
      // 무시
    }
    setCheerMessage("");
  }

  function targetCheer(runner: LiveRunner) {
    setCheerTargetId(runner.id);
    window.requestAnimationFrame(() => {
      if (window.innerWidth < 1024) {
        cheerPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        cheerMsgRef.current?.focus();
      }
    });
  }

  // 방 설정·러너 모달
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [runnerModal, setRunnerModal] = useState<{ mode: "add" } | { mode: "edit"; runner: LiveRunner } | null>(null);
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [deletingRunner, setDeletingRunner] = useState<LiveRunner | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function patchRoom(patch: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    const res = await apiSend(`/api/live/${room.id}`, "PATCH", patch);
    if (!res.ok) return { ok: false, error: String(res.data.error ?? lr.errSaveSettings) };
    const updated = res.data.room as LiveRoom | undefined;
    if (updated) setBundle((prev) => ({ ...prev, room: { ...prev.room, ...updated } }));
    markMutated();
    return { ok: true };
  }

  async function submitRunner(payload: Record<string, unknown>, mode: "add" | "edit", runnerId?: string): Promise<{ ok: boolean; error?: string }> {
    const res =
      mode === "add"
        ? await apiSend(`/api/live/${room.id}/runners`, "POST", payload)
        : await apiSend(`/api/live/${room.id}/runners/${runnerId}`, "PATCH", payload);
    if (!res.ok) return { ok: false, error: String(res.data.error ?? lr.errSaveRunner) };
    showToast(mode === "add" ? lr.toastRunnerAdded : lr.toastRunnerUpdated);
    markMutated();
    await refresh();
    return { ok: true };
  }

  async function deleteRunner() {
    if (!deletingRunner || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const res = await apiSend(`/api/live/${room.id}/runners/${deletingRunner.id}`, "DELETE");
    setDeleteBusy(false);
    if (!res.ok) {
      setDeleteError(String(res.data.error ?? lr.errDeleteRunner));
      return;
    }
    if (expandedRunnerId === deletingRunner.id) setExpandedRunnerId(null);
    setDeletingRunner(null);
    showToast(lr.toastRunnerDeleted);
    markMutated();
    await refresh();
  }

  async function deleteRoom() {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const res = await apiSend(`/api/live/${room.id}`, "DELETE");
    setDeleteBusy(false);
    if (!res.ok) {
      setDeleteError(String(res.data.error ?? lr.errDeleteRoom));
      return;
    }
    setDeletingRoom(false);
    setSettingsOpen(false);
    router.push("/live");
    router.refresh();
  }

  const hasCourse = Boolean(room.course_gpx_json && room.course_gpx_json.length >= 2);
  const sortedCheers = cheers;

  return (
    <div className="space-y-3 sm:space-y-4" data-testid="live-room">
      {/* 상단 헤더 */}
      <header className="space-y-1.5">
        <div className="flex items-center gap-2 text-[11.5px] font-bold text-slate-500">
          <Link href="/live" className="rounded-md transition hover:text-blue-700" data-testid="live-back-link">
            {lr.backLive}
          </Link>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-live-pulse rounded-full bg-emerald-500" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
            </span>
            {lr.autoRefresh}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <LiveStatusPill room={room} todayKey={todayKey} size="md" />
          <LiveDistanceChip distanceKm={room.distance_km} className="!text-[11.5px]" />
          <span className="text-[11.5px] font-semibold text-slate-500">
            {formatMessage(lr.startLine, { date: formatKoreanDate(room.race_date, locale), time: room.start_time })}
          </span>
        </div>

        <div className="flex items-start justify-between gap-2">
          <h1
            className="min-w-0 text-[20px] leading-snug font-extrabold tracking-tight break-keep text-slate-900 sm:text-[26px]"
            data-testid="live-room-title"
          >
            {room.title}
          </h1>
          <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={copyShareLink}
              data-testid="live-share-copy"
              className="btn-ghost !px-2.5 !py-1.5 !text-[11.5px] whitespace-nowrap"
              aria-label={lr.copyLinkAria}
            >
              {copied ? lr.copied : lr.share}
            </button>
            {viewer.canManage ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                data-testid="live-settings-open"
                className="btn-ghost !px-2.5 !py-1.5 !text-[11.5px] whitespace-nowrap"
                aria-label={lr.settingsAria}
              >
                {lr.settings}
              </button>
            ) : null}
          </div>
        </div>

        {room.official_results_url ? (
          <a
            href={room.official_results_url}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="live-official-results-link"
            className="inline-flex items-center gap-1 text-[11.5px] font-bold text-blue-600 hover:underline"
          >
            {lr.officialLookup}
          </a>
        ) : null}
      </header>

      <div className="grid min-w-0 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="min-w-0 space-y-3 sm:space-y-4">
          {/* 상단 코스 뷰 — GPX 있으면 OSM 지도, 없으면 구간 눈금 진행 레일 */}
          <section
            className="panel overflow-hidden !rounded-b-none border-b-0 max-lg:border-b-0 lg:rounded-2xl"
            data-testid="live-course"
          >
            {hasCourse ? (
              <>
                <div className="relative">
                  <LiveCourseMap
                    room={room}
                    runners={runners}
                    projections={projections}
                    selectedRunnerId={selectedRunnerId}
                    onSelectRunner={selectRunnerFromCourse}
                  />
                  <div className="pointer-events-none absolute top-2.5 left-2.5 z-[500] flex items-center gap-1.5 rounded-full border border-sky-100 bg-white/90 px-2.5 py-1 text-[10.5px] font-extrabold text-slate-600 shadow-sm backdrop-blur">
                    <span className="inline-block h-2 w-2 rounded-full bg-blue-600" />
                    {lr.courseMapTitle}
                    <span className="font-bold text-slate-400">{lr.pinLegend}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-sky-50 px-3.5 py-2 text-[10.5px] font-semibold text-slate-500 sm:px-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-full border-2 border-blue-600 bg-white" />
                    {lr.circleLegend}
                  </span>
                  <span className="hidden text-slate-400 sm:inline">© OpenStreetMap</span>
                </div>
              </>
            ) : (
              <LiveCourseRail
                distanceKm={room.distance_km}
                runners={runners}
                projections={projections}
                selectedRunnerId={selectedRunnerId}
                onSelectRunner={selectRunnerFromCourse}
              />
            )}
          </section>

          {/* 하단 러너 리스트 시트 — 모바일에서는 코스 카드 아래에 살짝 겹쳐 붙는 시트 스타일 */}
          <section
            className="panel relative z-10 -mt-3 overflow-hidden !rounded-t-2xl lg:mt-0"
            data-testid="live-runners-sheet"
          >
            <div className="flex justify-center pt-2 lg:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-slate-200" />
            </div>
            <div className="flex items-center justify-between gap-2 px-3.5 pt-2 pb-2 sm:px-5 sm:pt-3.5">
              <h2 className="text-[14.5px] font-extrabold text-slate-900">
                {lr.runnersTitle} <span className="text-blue-600">{runners.length}</span>
              </h2>
              <div className="flex items-center gap-1.5">
                <span className="hidden text-[10.5px] font-bold text-slate-400 sm:inline">
                  {lr.legend}
                </span>
                {viewer.canManage ? (
                  <button
                    type="button"
                    onClick={() => setRunnerModal({ mode: "add" })}
                    data-testid="live-add-runner-open"
                    className="btn-primary !px-2.5 !py-1.5 !text-[11.5px] whitespace-nowrap"
                  >
                    {lr.addRunner}
                  </button>
                ) : null}
              </div>
            </div>

            {runners.length === 0 ? (
              <div className="px-4 pb-6 pt-2 text-center sm:px-5" data-testid="live-runners-empty">
                <div className="text-[24px]" aria-hidden="true">
                  🏃
                </div>
                <p className="mt-1 text-[13px] font-extrabold text-slate-700">{lr.emptyRunnersTitle}</p>
                <p className="mt-0.5 text-[11.5px] text-slate-400">
                  {viewer.canManage
                    ? lr.emptyRunnersBodyOwner
                    : lr.emptyRunnersBodyGuest}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-sky-50" data-testid="live-runner-list">
                {runners.map((runner) => {
                  const proj = projections[runner.id];
                  if (!proj) return null;
                  const expanded = expandedRunnerId === runner.id;
                  const canRecord = viewer.canManage || Boolean(viewer.memberId && runner.member_id === viewer.memberId);
                  const finishSplit = proj.splits.find((s) => s.isFinish) ?? null;

                  const isWaiting = !proj.finished && !proj.lastActual && !proj.started;
                  let positionValue: string;
                  let badgeText: string;
                  let badgeKind: "actual" | "estimate" | "wait";
                  if (proj.finished) {
                    positionValue = lr.posFinished;
                    badgeText = lr.badgeMeasured;
                    badgeKind = "actual";
                  } else if (proj.progressIsActual) {
                    positionValue = `${proj.progressKm.toFixed(1)} km`;
                    badgeText = lr.badgeMeasured;
                    badgeKind = "actual";
                  } else if (isWaiting) {
                    positionValue = "0.0 km";
                    badgeText = lr.badgeBeforeStart;
                    badgeKind = "wait";
                  } else {
                    positionValue = `${proj.progressKm.toFixed(1)} km`;
                    badgeText = lr.badgeEstimated;
                    badgeKind = "estimate";
                  }
                  const etaText = proj.finishEtaMs != null ? formatKstClockWithDate(proj.finishEtaMs, proj.startMs) : "-";
                  const runnerSplits = splitsByRunner[runner.id] ?? [];

                  return (
                    <li
                      key={runner.id}
                      className={expanded ? "bg-sky-50/50" : "transition-colors"}
                      data-testid={`live-runner-${runner.bib_number}`}
                      data-runner-id={runner.id}
                    >
                      <div className="flex items-center gap-2 px-3.5 py-2.5 sm:px-5">
                        <button
                          type="button"
                          onClick={() => toggleRunner(runner.id)}
                          aria-expanded={expanded}
                          data-testid={`live-runner-row-${runner.bib_number}`}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <span
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold text-white shadow-sm"
                            style={{ backgroundColor: runner.color }}
                            aria-hidden="true"
                          >
                            {runner.display_name.slice(0, 1)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-[14px] font-extrabold text-slate-900">{runner.display_name}</span>
                              <span
                                data-testid={`live-runner-bib-${runner.bib_number}`}
                                className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] leading-none font-bold text-slate-600"
                              >
                                {runner.bib_number}
                              </span>
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span
                                className="text-[13.5px] leading-none font-extrabold text-blue-700"
                                data-testid={`live-runner-pos-${runner.bib_number}`}
                              >
                                {positionValue}
                              </span>
                              <span
                                data-testid={`live-position-badge-${runner.bib_number}`}
                                data-kind={badgeKind}
                                className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold ${
                                  badgeKind === "actual"
                                    ? "bg-blue-600 text-white"
                                    : badgeKind === "estimate"
                                      ? "border border-sky-200 bg-sky-50 text-sky-700"
                                      : "border border-slate-200 bg-slate-50 text-slate-500"
                                }`}
                              >
                                {badgeText}
                              </span>
                              {proj.finished && finishSplit ? (
                                <span className="text-[10.5px] font-bold text-slate-400">
                                  {formatMessage(lr.passedAt, { time: formatKstClockWithDate(finishSplit.passedAtMs, proj.startMs) })}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </button>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <div className="text-right leading-tight">
                            <div className="text-[9.5px] font-bold text-slate-400">
                              {proj.finishEtaIsActual ? lr.finishActual : lr.finishEstimate}
                            </div>
                            <div
                              className="text-[12.5px] font-extrabold text-slate-800"
                              data-testid={`live-runner-eta-${runner.bib_number}`}
                            >
                              {etaText}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => targetCheer(runner)}
                            data-testid={`live-cheer-runner-${runner.bib_number}`}
                            className="rounded-full border border-rose-100 bg-rose-50 px-2.5 py-1 text-[11px] leading-none font-extrabold text-rose-600 transition hover:border-rose-200 hover:bg-rose-100"
                          >
                            {lr.cheerBtn}
                          </button>
                        </div>
                      </div>

                      {expanded ? (
                        <div
                          className="border-t border-sky-100/80 px-3.5 pt-3 pb-3.5 sm:px-5"
                          data-testid={`live-runner-detail-${runner.bib_number}`}
                        >
                          <div className="grid gap-3.5 sm:grid-cols-2">
                            <div>
                              <div className="text-[11px] font-extrabold text-slate-600">{lr.splitsTitle}</div>
                              {runnerSplits.length === 0 ? (
                                <p className="mt-1.5 text-[11.5px] text-slate-400">{lr.noSplits}</p>
                              ) : (
                                <ul className="mt-1.5 space-y-1" data-testid={`live-splits-${runner.bib_number}`}>
                                  {proj.splits.map((s) => (
                                    <li
                                      key={s.id}
                                      className="flex items-center gap-1.5 rounded-lg border border-sky-50 bg-white px-2 py-1.5 text-[11.5px]"
                                      data-testid={`live-split-item-${runner.bib_number}-${s.checkpointLabel}`}
                                    >
                                      <span className="w-9 shrink-0 font-extrabold text-slate-800">{s.checkpointLabel}</span>
                                      <span className="font-bold text-slate-700">
                                        {formatKstClockWithDate(s.passedAtMs, proj.startMs)}
                                      </span>
                                      <span className="text-[10.5px] font-bold text-slate-400">
                                        {s.segmentPaceSecPerKm ? `${formatPace(s.segmentPaceSecPerKm)}/km` : "-"}
                                      </span>
                                      <span className="ml-auto rounded-full bg-blue-50 px-1.5 py-0.5 text-[9.5px] font-extrabold text-blue-700">
                                        {splitSourceLabel(s.source, lr)}
                                      </span>
                                      {canRecord ? (
                                        <button
                                          type="button"
                                          onClick={() => removeSplit(runner, s.id)}
                                          disabled={splitBusy}
                                          aria-label={formatMessage(lr.deleteSplitAria, { label: s.checkpointLabel })}
                                          data-testid={`live-split-delete-${runner.bib_number}-${s.checkpointLabel}`}
                                          className="px-1 text-[11px] font-bold text-slate-300 transition hover:text-rose-500 disabled:opacity-40"
                                        >
                                          ✕
                                        </button>
                                      ) : null}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] font-semibold text-slate-500">
                                <span>
                                  {lr.paceLabel}
                                  <b className="text-slate-800">{formatPace(proj.paceSecPerKm)}/km</b>{" "}
                                  <span className="text-[10px] text-slate-400">
                                    ({proj.paceSource === "measured" ? lr.paceMeasured : proj.paceSource === "target" ? lr.paceTarget : lr.paceNone})
                                  </span>
                                </span>
                                {proj.nextCheckpoint ? (
                                  <span data-testid={`live-next-cp-${runner.bib_number}`}>
                                    {lr.nextCpBefore}
                                    <b className="text-slate-800">{proj.nextCheckpoint.label}</b>{" "}
                                    <b className="text-blue-700">
                                      {Number.isFinite(proj.nextCheckpoint.etaMs)
                                        ? formatKstClockWithDate(proj.nextCheckpoint.etaMs, proj.startMs)
                                        : "-"}
                                    </b>
                                    {proj.nextCheckpoint.overdue ? lr.overdue : ""}
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div>
                              {canRecord ? (
                                <>
                                  <div className="text-[11px] font-extrabold text-slate-600">
                                    {lr.quickSplit}{" "}
                                    <span className="font-semibold text-slate-400">{lr.quickSplitHint}</span>
                                  </div>
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {checkpointOptions(room.distance_km).map((opt) => {
                                      const existing = runnerSplits.find((s) => Math.abs(s.checkpoint_km - opt.km) <= 0.05);
                                      return (
                                        <button
                                          key={opt.km}
                                          type="button"
                                          disabled={splitBusy}
                                          onClick={() => quickSplit(runner, opt.km, opt.label)}
                                          data-testid={`live-split-quick-${runner.bib_number}-${opt.label}`}
                                          className={`rounded-lg border px-2 py-1.5 text-[11px] leading-none font-extrabold transition disabled:opacity-50 ${
                                            existing
                                              ? "border-blue-500 bg-blue-50 text-blue-700"
                                              : "border-sky-200 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700"
                                          }`}
                                        >
                                          {existing ? "✓ " : ""}
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    <select
                                      value={manualKm}
                                      onChange={(e) => setManualKm(e.target.value)}
                                      aria-label={lr.checkpointSelectAria}
                                      data-testid={`live-split-manual-km-${runner.bib_number}`}
                                      className="field !w-auto !px-2 !py-1.5 !text-[11.5px]"
                                    >
                                      {checkpointOptions(room.distance_km).map((opt) => (
                                        <option key={opt.km} value={String(opt.km)}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="datetime-local"
                                      value={manualAt}
                                      onChange={(e) => setManualAt(e.target.value)}
                                      aria-label={lr.passTimeAria}
                                      data-testid={`live-split-manual-at-${runner.bib_number}`}
                                      className="field !w-auto !px-2 !py-1.5 !text-[11.5px]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => manualSplit(runner)}
                                      disabled={splitBusy}
                                      data-testid={`live-split-manual-submit-${runner.bib_number}`}
                                      className="btn-primary !px-2.5 !py-1.5 !text-[11.5px] whitespace-nowrap"
                                    >
                                      {lr.manualInput}
                                    </button>
                                  </div>
                                  {splitError ? (
                                    <p className="mt-1 text-[11px] font-bold text-rose-600" data-testid="live-split-error">
                                      {splitError}
                                    </p>
                                  ) : null}
                                </>
                              ) : (
                                <p className="text-[11px] leading-relaxed text-slate-400">
                                  {lr.entryPermission}
                                </p>
                              )}

                              {viewer.canManage ? (
                                <div className="mt-3 flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setRunnerModal({ mode: "edit", runner })}
                                    data-testid={`live-runner-edit-${runner.bib_number}`}
                                    className="btn-ghost !px-2.5 !py-1.5 !text-[11.5px]"
                                  >
                                    {lr.editRunner}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteError(null);
                                      setDeletingRunner(runner);
                                    }}
                                    data-testid={`live-runner-delete-${runner.bib_number}`}
                                    className="btn-danger !px-2.5 !py-1.5 !text-[11.5px]"
                                  >
                                    {lr.deleteRunner}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 🏅 완주 기록 · 기록증 — 공식 기록 조회 · 완주 기록 리스트 · 자랑용 기록증 카드 */}
          <LiveFinishRecords
            room={room}
            runners={runners}
            splits={splits}
            officialRecords={officialFinishRecords}
            viewer={{ memberId: viewer.memberId, memberName: viewer.memberName, crewName: viewer.crewName ?? null }}
          />
        </div>

        {/* 응원 피드 (데스크톱에서는 오른쪽 고정 패널) */}
        <aside
          ref={cheerPanelRef}
          className="panel flex flex-col overflow-hidden lg:sticky lg:top-[72px]"
          data-testid="live-cheer-panel"
        >
          <div className="flex items-center justify-between gap-2 border-b border-sky-50 px-4 py-3">
            <h2 className="text-[14px] font-extrabold text-slate-900">
              {lr.cheerFeed} <span className="text-rose-500">{cheers.length}</span>
            </h2>
            <span className="text-[10.5px] font-bold text-slate-400">{lr.autoRefreshShort}</span>
          </div>

          <form
            className="space-y-2 border-b border-sky-50 bg-sky-50/40 p-3.5"
            data-testid="live-cheer-form"
            onSubmit={(e) => {
              e.preventDefault();
              const msg = cleanCheerText(cheerMessage, 120);
              if (!msg) return;
              void sendCheer({ message: msg });
            }}
          >
            {cheerTarget ? (
              <div
                className="flex items-center justify-between gap-2 rounded-lg border border-rose-100 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-rose-600"
                data-testid="live-cheer-target"
              >
                <span className="truncate">
                  {formatMessage(lr.cheerFor, { name: cheerTarget.display_name, bib: cheerTarget.bib_number })}
                </span>
                <button
                  type="button"
                  onClick={() => setCheerTargetId(null)}
                  aria-label={lr.cheerTargetClear}
                  className="shrink-0 text-slate-400 hover:text-slate-600"
                >
                  ✕
                </button>
              </div>
            ) : null}

            <input
              ref={cheerNameRef}
              value={cheerName}
              onChange={(e) => setCheerName(e.target.value)}
              maxLength={20}
              placeholder={lr.cheerNamePh}
              aria-label={lr.cheerNameAria}
              data-testid="live-cheer-name"
              className="field !py-2 !text-[12.5px]"
            />

            <div className="grid grid-cols-3 gap-1.5">
              {LIVE_CHEER_REACTIONS.map((reaction) => {
                const text = liveCheerReactionText(reaction, locale);
                return (
                  <button
                    key={reaction.id}
                    type="button"
                    disabled={cheerSending}
                    onClick={() => void sendCheer({ emoji: reaction.emoji, message: text.message })}
                    data-testid={`live-cheer-react-${reaction.id}`}
                    className="flex flex-col items-center gap-0.5 rounded-xl border border-sky-200 bg-white px-2 py-2 text-[11px] font-extrabold text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                  >
                    <span className="text-[17px] leading-none" aria-hidden="true">
                      {reaction.emoji}
                    </span>
                    {text.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                ref={cheerMsgRef}
                value={cheerMessage}
                onChange={(e) => setCheerMessage(e.target.value)}
                maxLength={120}
                placeholder={lr.cheerMsgPh}
                aria-label={lr.cheerMsgAria}
                data-testid="live-cheer-message"
                className="field min-w-0 flex-1 !py-2 !text-[12.5px]"
              />
              <button
                type="submit"
                disabled={cheerSending || !cheerMessage.trim()}
                data-testid="live-cheer-send"
                className="btn-primary shrink-0 !px-3 !py-2 !text-[12px] whitespace-nowrap"
              >
                {lr.send}
              </button>
            </div>

            {cheerError ? (
              <p className="text-[11px] font-bold text-rose-600" data-testid="live-cheer-error">
                {cheerError}
              </p>
            ) : null}
            <p className="text-[10px] leading-relaxed text-slate-400">
              {lr.cheerNote}
            </p>
          </form>

          <ul
            className="max-h-[320px] divide-y divide-sky-50 overflow-y-auto lg:max-h-[520px]"
            data-testid="live-cheer-list"
          >
            {sortedCheers.length === 0 ? (
              <li className="px-4 py-8 text-center text-[12px] font-semibold text-slate-400" data-testid="live-cheer-empty">
                {lr.cheerEmpty}
              </li>
            ) : (
              sortedCheers.map((c) => {
                const targetRunner = c.runner_id ? runnerById[c.runner_id] ?? null : null;
                return (
                  <li key={c.id} className="flex items-start gap-2.5 px-4 py-2.5" data-testid="live-cheer-item">
                    <span className="text-[18px] leading-none" aria-hidden="true">
                      {c.emoji ?? "💬"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                        <span className="font-extrabold text-slate-800">{c.author_name}</span>
                        {targetRunner ? (
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold"
                            style={{ backgroundColor: `${targetRunner.color}1a`, color: targetRunner.color }}
                          >
                            {formatMessage(lr.cheerTo, { name: targetRunner.display_name, bib: targetRunner.bib_number })}
                          </span>
                        ) : null}
                        <span className="ml-auto shrink-0 text-[10px] font-semibold text-slate-400">
                          {formatRelativeTime(c.created_at, nowMs || serverNowMs, locale)}
                        </span>
                      </div>
                      {c.message ? (
                        <p className="mt-0.5 text-[12.5px] font-semibold break-words text-slate-700">{c.message}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </aside>
      </div>

      {/* 비로그인 방문자(공유 링크로 온 가족·친구) — 크루원 무료 시작 유입 CTA (과하지 않게 한 줄) */}
      {!viewer.memberId ? <PublicGrowthCta variant="live" /> : null}

      {/* 방 설정 모달 */}
      {settingsOpen ? (
        <RoomSettingsModal
          room={room}
          onClose={() => setSettingsOpen(false)}
          onPatch={patchRoom}
          onSavedToast={showToast}
          onRequestDelete={() => {
            setSettingsOpen(false);
            setDeleteError(null);
            setDeletingRoom(true);
          }}
        />
      ) : null}

      {/* 러너 추가·수정 모달 */}
      {runnerModal ? (
        <RunnerFormModal
          key={runnerModal.mode === "edit" ? runnerModal.runner.id : "add"}
          mode={runnerModal.mode}
          runner={runnerModal.mode === "edit" ? runnerModal.runner : undefined}
          suggestedColor={
            LIVE_RUNNER_COLORS.find((c) => !runners.some((r) => r.color.toLowerCase() === c.toLowerCase())) ??
            LIVE_RUNNER_COLORS[runners.length % LIVE_RUNNER_COLORS.length]
          }
          viewerName={viewer.memberName}
          onClose={() => setRunnerModal(null)}
          onSubmit={async (payload) => {
            const result = await submitRunner(
              payload,
              runnerModal.mode,
              runnerModal.mode === "edit" ? runnerModal.runner.id : undefined,
            );
            if (result.ok) setRunnerModal(null);
            return result;
          }}
        />
      ) : null}

      {/* 응원방 삭제 확인 */}
      <ConfirmDeleteModal
        open={deletingRoom}
        onClose={() => setDeletingRoom(false)}
        title={lr.deleteRoomTitle}
        targetLabel={lr.deleteRoomTarget}
        targetName={room.title}
        warning={lr.deleteRoomWarning}
        busy={deleteBusy}
        error={deleteError}
        confirmLabel={lr.deleteConfirm}
        testIdPrefix="live-room-delete"
        onConfirm={() => void deleteRoom()}
      />

      {/* 러너 삭제 확인 */}
      <ConfirmDeleteModal
        open={Boolean(deletingRunner)}
        onClose={() => setDeletingRunner(null)}
        title={lr.deleteRunner}
        targetLabel={lr.deleteRunnerTarget}
        targetName={deletingRunner ? `${deletingRunner.display_name} (#${deletingRunner.bib_number})` : ""}
        warning={lr.deleteRunnerWarning}
        busy={deleteBusy}
        error={deleteError}
        confirmLabel={lr.deleteConfirm}
        testIdPrefix="live-runner-delete"
        onConfirm={() => void deleteRunner()}
      />

      {/* 토스트 */}
      {toast ? (
        <div
          data-testid="live-toast"
          role="status"
          className="toast-pop fixed top-16 left-1/2 z-[95] -translate-x-1/2 rounded-full border border-sky-100 bg-white px-4 py-2 text-[12.5px] font-extrabold text-blue-700 shadow-[0_12px_32px_-12px_rgba(37,99,235,0.45)]"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 방 설정 모달                                                        */
/* ------------------------------------------------------------------ */

function ModalShell({
  title,
  onClose,
  disabled,
  children,
  testId,
}: {
  title: string;
  onClose: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  testId: string;
}) {
  const { m } = useI18n();
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !disabled) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, disabled]);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      data-testid={testId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !disabled) onClose();
      }}
    >
      <div className="panel max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-b-none p-4 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.55)] sm:rounded-3xl sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[16px] font-extrabold text-slate-900">{title}</h2>
          <button
            type="button"
            aria-label={m.liveRoom.closeAria}
            disabled={disabled}
            onClick={onClose}
            data-testid={`${testId}-close`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 bg-white text-[14px] font-bold text-slate-500 hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function RoomSettingsModal({
  room,
  onClose,
  onPatch,
  onSavedToast,
  onRequestDelete,
}: {
  room: LiveRoom;
  onClose: () => void;
  onPatch: (patch: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  onSavedToast: (msg: string) => void;
  onRequestDelete: () => void;
}) {
  const { m, locale } = useI18n();
  const lr = m.liveRoom;
  const [title, setTitle] = useState(room.title);
  const [raceDate, setRaceDate] = useState(room.race_date);
  const [startTime, setStartTime] = useState(room.start_time);
  const presetInit = distancePresetId(room.distance_km);
  const [distanceMode, setDistanceMode] = useState<string>(presetInit === "custom" ? "custom" : presetInit);
  const [customKm, setCustomKm] = useState(presetInit === "custom" ? String(room.distance_km) : "");
  const [gpxPoints, setGpxPoints] = useState<CoursePoint[] | null>(room.course_gpx_json);
  const [gpxName, setGpxName] = useState("");
  const [gpxError, setGpxError] = useState<string | null>(null);
  const [officialUrl, setOfficialUrl] = useState(room.official_results_url ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);

  const STATUS_OPTIONS: { value: LiveRoomStatus; label: string; className: string }[] = [
    { value: "upcoming", label: lr.statusUpcoming, className: "border-slate-200 bg-slate-50 text-slate-600" },
    { value: "live", label: "● LIVE", className: "border-emerald-300 bg-emerald-50 text-emerald-700" },
    { value: "ended", label: lr.statusEnded, className: "border-slate-300 bg-slate-100 text-slate-600" },
  ];

  async function changeStatus(status: LiveRoomStatus) {
    if (statusSaving || saving || room.status === status) return;
    setStatusSaving(true);
    setError(null);
    const res = await onPatch({ status });
    setStatusSaving(false);
    if (!res.ok) {
      setError(res.error ?? lr.errStatusChange);
      return;
    }
    onSavedToast(status === "live" ? lr.toastStatusLive : status === "ended" ? lr.toastStatusEnded : lr.toastStatusUpcoming);
  }

  async function onGpxFile(file: File | null) {
    setGpxError(null);
    if (!file) return;
    if (file.size > 2_500_000) {
      setGpxError(lr.errGpxSize);
      return;
    }
    try {
      const parsed = parseGpxToCourse(await file.text());
      if (!parsed.ok) {
        setGpxError(parsed.error);
        return;
      }
      setGpxPoints(parsed.points);
      setGpxName(formatMessage(lr.gpxName, { file: file.name, km: parsed.totalKm }));
    } catch {
      setGpxError(lr.errGpxRead);
    }
  }

  async function save() {
    if (saving) return;
    setError(null);
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      setError(lr.errEventName);
      return;
    }
    const preset = LIVE_DISTANCE_PRESETS.find((p) => p.id === distanceMode);
    const distanceKm = preset ? preset.km : Number(customKm);
    if (!Number.isFinite(distanceKm) || distanceKm < 0.5 || distanceKm > 500) {
      setError(lr.errDistance);
      return;
    }
    setSaving(true);
    const res = await onPatch({
      title: trimmed,
      raceDate,
      startTime,
      distanceKm,
      courseGpxJson: gpxPoints,
      officialResultsUrl: officialUrl.trim() || null,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? lr.errSaveSettings);
      return;
    }
    onSavedToast(lr.toastSettingsSaved);
    onClose();
  }

  const gpxTotal = gpxPoints ? gpxPoints[gpxPoints.length - 1][2] : null;

  return (
    <ModalShell title={lr.settingsTitle} onClose={onClose} disabled={saving} testId="live-settings-modal">
      <div className="mt-4 space-y-4">
        <div>
          <span className="mb-1.5 block text-[11.5px] font-bold text-slate-600">{lr.statusLabel}</span>
          <div className="grid grid-cols-3 gap-1.5">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={statusSaving || saving}
                onClick={() => void changeStatus(opt.value)}
                aria-pressed={room.status === opt.value}
                data-testid={`live-status-btn-${opt.value}`}
                className={`rounded-xl border px-2 py-2 text-[12px] font-extrabold transition disabled:opacity-60 ${
                  room.status === opt.value
                    ? opt.value === "live"
                      ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                      : "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10.5px] text-slate-400">{lr.statusHint}</p>
        </div>

        <label className="block">
          <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.eventNameLabel}</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            data-testid="live-settings-title"
            className="field !py-2 !text-[13px]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.eventDateLabel}</span>
            <input
              type="date"
              value={raceDate}
              onChange={(e) => setRaceDate(e.target.value)}
              data-testid="live-settings-date"
              className="field !py-2 !text-[13px]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.startTimeLabel}</span>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              data-testid="live-settings-time"
              className="field !py-2 !text-[13px]"
            />
          </label>
        </div>

        <div>
          <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.distanceLabel}</span>
          <div className="flex flex-wrap gap-1.5">
            {LIVE_DISTANCE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDistanceMode(preset.id)}
                aria-pressed={distanceMode === preset.id}
                data-testid={`live-settings-distance-${preset.id}`}
                className={`rounded-xl border px-3 py-1.5 text-[12px] font-extrabold ${
                  distanceMode === preset.id
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
                }`}
              >
                {distanceShortLabel(preset.km, locale)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDistanceMode("custom")}
              aria-pressed={distanceMode === "custom"}
              data-testid="live-settings-distance-custom"
              className={`rounded-xl border px-3 py-1.5 text-[12px] font-extrabold ${
                distanceMode === "custom"
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-sky-100 bg-white text-slate-600 hover:border-sky-300"
              }`}
            >
              {lr.distanceManual}
            </button>
          </div>
          {distanceMode === "custom" ? (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0.5"
                max="500"
                value={customKm}
                onChange={(e) => setCustomKm(e.target.value)}
                placeholder={lr.distancePh}
                data-testid="live-settings-custom-km"
                className="field !w-32 !py-2 !text-[13px]"
              />
              <span className="text-[12px] font-bold text-slate-500">km</span>
            </div>
          ) : null}
        </div>

        <div>
          <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.gpxLabel}</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="btn-ghost cursor-pointer !px-3 !py-1.5 !text-[12px]">
              {lr.gpxUpload}
              <input
                type="file"
                accept=".gpx,application/gpx+xml,application/xml,text/xml"
                data-testid="live-settings-gpx"
                className="sr-only"
                onChange={(e) => void onGpxFile(e.target.files?.[0] ?? null)}
              />
            </label>
            {gpxPoints ? (
              <>
                <span className="text-[11.5px] font-bold text-emerald-700" data-testid="live-settings-gpx-status">
                  {gpxName || lr.gpxRegistered} · {formatMessage(lr.gpxPoints, { count: gpxPoints.length })} · {gpxTotal != null ? formatMessage(lr.gpxTotal, { km: gpxTotal }) : ""}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setGpxPoints(null);
                    setGpxName("");
                  }}
                  data-testid="live-settings-gpx-clear"
                  className="text-[11.5px] font-bold text-slate-400 hover:text-rose-500"
                >
                  {lr.gpxRemove}
                </button>
              </>
            ) : (
              <span className="text-[11px] text-slate-400">{lr.gpxHint}</span>
            )}
          </div>
          {gpxError ? (
            <p className="mt-1 text-[11.5px] font-bold text-rose-600" data-testid="live-settings-gpx-error">
              {gpxError}
            </p>
          ) : null}
        </div>

        <label className="block">
          <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.recordUrlLabel}</span>
          <input
            type="url"
            value={officialUrl}
            onChange={(e) => setOfficialUrl(e.target.value)}
            placeholder="https://..."
            data-testid="live-settings-official-url"
            className="field !py-2 !text-[13px]"
          />
        </label>

        {error ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-600" data-testid="live-settings-error">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onRequestDelete}
            disabled={saving}
            data-testid="live-settings-delete"
            className="btn-danger !px-3 !py-2 !text-[12px]"
          >
            {lr.deleteRoom}
          </button>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={onClose} disabled={saving} className="btn-ghost !px-3.5 !py-2 !text-[12.5px]">
              {lr.cancel}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              data-testid="live-settings-save"
              className="btn-primary !px-4 !py-2 !text-[12.5px]"
            >
              {saving ? lr.saving : lr.saveSettings}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* 러너 추가·수정 모달                                                  */
/* ------------------------------------------------------------------ */

function RunnerFormModal({
  mode,
  runner,
  suggestedColor,
  viewerName,
  onClose,
  onSubmit,
}: {
  mode: "add" | "edit";
  runner?: LiveRunner;
  suggestedColor: string;
  viewerName: string;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { m } = useI18n();
  const lr = m.liveRoom;
  const [displayName, setDisplayName] = useState(runner?.display_name ?? "");
  const [bibNumber, setBibNumber] = useState(runner?.bib_number ?? "");
  const [paceText, setPaceText] = useState(formatSecPerKmInput(runner?.target_pace_sec_per_km));
  const [offsetText, setOffsetText] = useState(String(runner?.start_offset_sec ?? 0));
  const [color, setColor] = useState(runner?.color ?? suggestedColor);
  const [linkSelf, setLinkSelf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    const name = displayName.trim();
    if (name.length < 1) {
      setError(lr.errRunnerName);
      return;
    }
    const bib = bibNumber.trim().replace(/\s+/g, "");
    if (bib.length < 1) {
      setError(lr.errBib);
      return;
    }
    let targetPaceSecPerKm: number | null = null;
    if (paceText.trim()) {
      const parsed = parsePaceInput(paceText);
      if (parsed == null) {
        setError(lr.errTargetPace);
        return;
      }
      targetPaceSecPerKm = parsed;
    }
    const offset = offsetText.trim() === "" ? 0 : Number(offsetText);
    if (!Number.isFinite(offset) || offset < 0 || offset > 86400) {
      setError(lr.errStartOffset);
      return;
    }
    setSaving(true);
    const payload: Record<string, unknown> = {
      displayName: name,
      bibNumber: bib,
      targetPaceSecPerKm,
      startOffsetSec: Math.round(offset),
      color,
    };
    if (mode === "add") payload.linkSelf = linkSelf;
    const res = await onSubmit(payload);
    setSaving(false);
    if (!res.ok) setError(res.error ?? lr.errSaveRunner);
  }

  return (
    <ModalShell
      title={mode === "add" ? lr.runnerAddTitle : lr.runnerEditTitle}
      onClose={onClose}
      disabled={saving}
      testId="live-runner-modal"
    >
      <form onSubmit={submit} className="mt-4 space-y-3.5" data-testid="live-runner-form">
        <div className="grid grid-cols-[1fr_120px] gap-2">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.runnerNameLabel}</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={30}
              placeholder={lr.runnerNamePh}
              data-testid="live-runner-name-input"
              className="field !py-2 !text-[13px]"
              required
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.bibLabel}</span>
            <input
              value={bibNumber}
              onChange={(e) => setBibNumber(e.target.value)}
              maxLength={12}
              placeholder={lr.bibPh}
              data-testid="live-runner-bib-input"
              className="field !py-2 !text-[13px]"
              required
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.targetPaceLabel}</span>
            <input
              value={paceText}
              onChange={(e) => setPaceText(e.target.value)}
              placeholder={lr.targetPacePh}
              inputMode="decimal"
              data-testid="live-runner-pace-input"
              className="field !py-2 !text-[13px]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-bold text-slate-600">{lr.startOffsetLabel}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={86400}
              value={offsetText}
              onChange={(e) => setOffsetText(e.target.value)}
              data-testid="live-runner-offset-input"
              className="field !py-2 !text-[13px]"
            />
          </label>
        </div>
        <p className="-mt-2 text-[10.5px] leading-relaxed text-slate-400">
          {lr.paceNoteBefore}
          <b>{lr.paceNoteStrong}</b>
          {lr.paceNoteAfter}
        </p>

        <div>
          <span className="mb-1.5 block text-[11.5px] font-bold text-slate-600">{lr.runnerColor}</span>
          <div className="flex flex-wrap gap-1.5">
            {LIVE_RUNNER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={formatMessage(lr.colorAria, { color: c })}
                aria-pressed={color.toLowerCase() === c.toLowerCase()}
                data-testid={`live-runner-color-${c.slice(1)}`}
                className={`h-7 w-7 rounded-full border-2 transition ${
                  color.toLowerCase() === c.toLowerCase() ? "scale-110 border-slate-800" : "border-white shadow-sm"
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        {mode === "add" ? (
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5">
            <input
              type="checkbox"
              checked={linkSelf}
              onChange={(e) => setLinkSelf(e.target.checked)}
              data-testid="live-runner-link-self"
              className="mt-0.5 h-4 w-4 accent-blue-600"
            />
            <span className="text-[11.5px] leading-relaxed font-semibold text-slate-600">
              {lr.linkSelfBefore}
              {viewerName}
              {lr.linkSelfAfter}
            </span>
          </label>
        ) : null}

        {error ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-bold text-rose-600" data-testid="live-runner-error">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-1.5 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className="btn-ghost !px-3.5 !py-2 !text-[12.5px]">
            {lr.cancel}
          </button>
          <button type="submit" disabled={saving} data-testid="live-runner-submit" className="btn-primary !px-4 !py-2 !text-[12.5px]">
            {saving ? lr.saving : mode === "add" ? lr.runnerRegister : lr.runnerSave}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
