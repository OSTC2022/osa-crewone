"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { MemberAvatar } from "@/components/member-avatar";
import { RANKING_PRIZE_MAX_LEN } from "@/lib/crew-ranking";
import {
  buildRouletteLayout,
  convertRoulettePeriodKey,
  normalizeDegrees,
  ROULETTE_KM_PER_SLOT_OPTIONS,
  ROULETTE_MAX_SLOTS_OPTIONS,
  ROULETTE_SLICE_COLORS,
  rotationToLandOn,
  type RouletteBoardData,
  type RouletteCandidate,
  type RouletteConfig,
  type RouletteHistoryEntry,
  type RouletteKind,
  type RoulettePeriodMode,
} from "@/lib/crew-roulette";
import { formatKstDateTime } from "@/lib/kst";

/**
 * 크루 룰렛 추첨판 (클라이언트)
 *  · 실제 원형 SVG 룰렛판 — 각 크루원 조각 각도 = 룰렛 칸 수 비례 (10km당 1칸 · 출석 1회당 1칸)
 *  · 「🎰 추첨 시작!」→ POST /api/crew/roulette/draw: 서버가 crypto.randomInt 로 먼저 당첨자를 확정 →
 *    클라이언트는 그 조각 정중앙에 포인터가 멈추도록 4.5~5.8초 감속 회전 → 폭죽 + 당첨 축하 카드
 *  · 운영진 체크박스 설정: ☑ 룰렛 추첨 사용(마일리지·출석 각각) — 끄면 「🏆 1등 자동 지급(순위 기반)」 모드
 *      ☑ 독식 방지 사용 — 1인 최대 칸수 상한 + 중복 당첨 제외 (룰렛 ON 종목에만 적용)
 *  · 월간 ↔ 분기별 주기 전환 · 과거 기간 선택 드롭다운(기록이 남아 있으면 지난 달·지난 분기도 언제든 추첨)
 *  · 운영진 「상품 입력 · 상품 수정」 — 룰렛 화면에서 바로 이달의 상품을 저장(POST /api/crew/ranking-prize · crew_ranking_prizes:<crewId>)
 *      저장 즉시 룰렛 상품 문구 · 앞으로의 당첨 축하 카드 · 크루방 랭킹 카드의 이달의 상품에 똑같이 반영
 *  · 일반 크루원: 룰렛판·확률·이전 당첨 내역 조회만 가능 (추첨·설정·상품 버튼 숨김 + 서버 API 403)
 */

type WheelSnapshot = { candidates: RouletteCandidate[]; totalSlots: number };
type WheelSlotPath = { key: string; d: string; fill: string; opacity: number };
type WheelLabel = { key: string; x: number; y: number; angle: number; text: string; fontSize: number };

type ApiBoardResponse = { ok?: boolean; error?: string; board?: RouletteBoardData; canManage?: boolean };
type ApiDrawResponse = {
  ok?: boolean;
  error?: string;
  entry?: RouletteHistoryEntry;
  board?: RouletteBoardData;
  canManage?: boolean;
};
type ApiConfigResponse = { ok?: boolean; error?: string; config?: RouletteConfig };
type ApiHistoryDeleteResponse = {
  ok?: boolean;
  error?: string;
  removed?: RouletteHistoryEntry;
  board?: RouletteBoardData;
  canManage?: boolean;
};

const KINDS: RouletteKind[] = ["mileage", "attendance"];
const CX = 160;
const CY = 160;
const WHEEL_R = 146;

function shortName(name: string): string {
  const trimmed = (name ?? "").trim();
  if (trimmed.length <= 5) return trimmed;
  return `${trimmed.slice(0, 4)}…`;
}

function polar(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  // 0° = 12시(위) · 시계 방향
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function wedgePath(startAngle: number, endAngle: number): string {
  const a = polar(CX, CY, WHEEL_R, startAngle);
  const b = polar(CX, CY, WHEEL_R, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${CX} ${CY} L ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${WHEEL_R} ${WHEEL_R} 0 ${largeArc} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)} Z`;
}

function sliceColor(index: number): string {
  return ROULETTE_SLICE_COLORS[index % ROULETTE_SLICE_COLORS.length];
}

/** 4.5~5.8초 감속 회전 계획 — 6~8바퀴를 돈 뒤 당첨자 조각 정중앙에 멈추는 최종 회전각 */
function planWheelSpin(
  candidates: RouletteCandidate[],
  winnerMemberId: string,
  currentRotationDeg: number,
): { target: number | null; duration: number } {
  const fullSpins = 6 + Math.floor(Math.random() * 3);
  const duration = 4500 + Math.round(Math.random() * 1300);
  const target = rotationToLandOn(candidates, winnerMemberId, currentRotationDeg, fullSpins);
  return { target, duration };
}

/* -------------------------------------------------------------------------- */
/*  폭죽(콘페티) 캔버스                                                         */
/* -------------------------------------------------------------------------- */

type ConfettiParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
  shape: "rect" | "circle";
};

function RouletteConfetti({ burstKey }: { burstKey: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (burstKey <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#2563eb", "#f59e0b", "#0ea5e9", "#facc15", "#4f46e5", "#fb923c", "#38bdf8", "#fde047", "#ffffff"];
    const particles: ConfettiParticle[] = [];
    const spawn = (
      originX: number,
      originY: number,
      angleMin: number,
      angleMax: number,
      count: number,
      force: number,
    ) => {
      for (let i = 0; i < count; i += 1) {
        const angle = angleMin + Math.random() * (angleMax - angleMin);
        const speed = force * (0.45 + Math.random() * 0.75);
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 5 + Math.random() * 6,
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.35,
          color: colors[Math.floor(Math.random() * colors.length)],
          shape: Math.random() < 0.72 ? "rect" : "circle",
        });
      }
    };
    // 중앙 상단 폭발 + 좌우 아래에서 위로 터지는 대포
    spawn(width / 2, height * 0.32, -Math.PI * 0.95, -Math.PI * 0.05, 95, 10.5);
    spawn(0, height * 0.8, -Math.PI * 0.42, -Math.PI * 0.1, 45, 14);
    spawn(width, height * 0.8, -Math.PI * 0.9, -Math.PI * 0.58, 45, 14);

    const start = performance.now();
    const duration = 3600;
    let raf = 0;
    const draw = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, width, height);
      const fade = elapsed > duration - 700 ? Math.max(0, (duration - elapsed) / 700) : 1;
      for (const p of particles) {
        p.vy += 0.24;
        p.vx *= 0.992;
        p.vy *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        if (p.y > height + 30) continue;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === "rect") {
          ctx.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      if (elapsed < duration) {
        raf = requestAnimationFrame(draw);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, width, height);
    };
  }, [burstKey]);

  return <canvas ref={canvasRef} data-testid="roulette-confetti" aria-hidden="true" className="pointer-events-none fixed inset-0 z-[97]" />;
}

/* -------------------------------------------------------------------------- */
/*  메인 보드                                                                  */
/* -------------------------------------------------------------------------- */

export function CrewRouletteBoard({
  initialBoard,
  canManage,
  crewName,
  viewerName,
}: {
  initialBoard: RouletteBoardData;
  canManage: boolean;
  crewName: string;
  viewerName: string;
}) {
  const { m } = useI18n();
  const rb = m.rouletteBoard;
  const router = useRouter();
  const crewId = initialBoard.crewId;
  const kindTitle = (k: RouletteKind) => (k === "mileage" ? rb.kindTitleMileage : rb.kindTitleAttendance);
  const kindShort = (k: RouletteKind) => (k === "mileage" ? rb.kindShortMileage : rb.kindShortAttendance);
  /** 룰렛 상품 입력·수정 모달 문구 — 랭킹 카드의 상품 설정(POST /api/crew/ranking-prize)과 같은 저장소를 쓴다 */
  const prizeCopy = (k: RouletteKind) =>
    k === "mileage"
      ? { modalTitle: rb.prizeTitleMileage, placeholder: rb.prizePlaceholderMileage }
      : { modalTitle: rb.prizeTitleAttendance, placeholder: rb.prizePlaceholderAttendance };
  const valueText = (k: RouletteKind, value: number) =>
    k === "mileage" ? `${Number(value).toFixed(1)}km` : formatMessage(rb.valueCount, { n: Math.round(Number(value)) });
  const [board, setBoard] = useState<RouletteBoardData>(initialBoard);
  const [wheel, setWheel] = useState<WheelSnapshot>({
    candidates: initialBoard.candidates,
    totalSlots: initialBoard.totalSlots,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<RouletteHistoryEntry | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [winningId, setWinningId] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSaved, setConfigSaved] = useState(false);
  const [useMileageDraft, setUseMileageDraft] = useState(initialBoard.config.rouletteEnabled.mileage);
  const [useAttendanceDraft, setUseAttendanceDraft] = useState(initialBoard.config.rouletteEnabled.attendance);
  const [antiDraft, setAntiDraft] = useState(initialBoard.config.antiMonopoly);
  const [kmDraft, setKmDraft] = useState(initialBoard.config.kmPerSlot);
  const [maxDraft, setMaxDraft] = useState(initialBoard.config.maxSlotsPerMember);
  const [excludeDraft, setExcludeDraft] = useState(initialBoard.config.excludePreviousWinners);
  const [selectedTieId, setSelectedTieId] = useState("");
  const [rotation, setRotation] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<RouletteHistoryEntry | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const [prizeOpen, setPrizeOpen] = useState(false);
  const [prizeDraft, setPrizeDraft] = useState("");
  const [prizeBusy, setPrizeBusy] = useState(false);
  const [prizeError, setPrizeError] = useState<string | null>(null);
  const [prizeSaved, setPrizeSaved] = useState<"saved" | "removed" | null>(null);
  const prizeSavedTimer = useRef<number | null>(null);

  const rotationRef = useRef(0);
  const wheelRef = useRef<WheelSnapshot>({
    candidates: initialBoard.candidates,
    totalSlots: initialBoard.totalSlots,
  });
  const wheelElRef = useRef<SVGSVGElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const soundOnRef = useRef(false);

  // 서버에서 새 설정을 불러오면 설정 초안도 그 값으로 맞춘다 (fetchBoard 안에서 동기화)
  function syncConfigDrafts(cfg: RouletteConfig) {
    setUseMileageDraft(cfg.rouletteEnabled.mileage);
    setUseAttendanceDraft(cfg.rouletteEnabled.attendance);
    setAntiDraft(cfg.antiMonopoly);
    setKmDraft(cfg.kmPerSlot);
    setMaxDraft(cfg.maxSlotsPerMember);
    setExcludeDraft(cfg.excludePreviousWinners);
  }

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (prizeSavedTimer.current !== null) window.clearTimeout(prizeSavedTimer.current);
    };
  }, []);

  const kind = board.kind;
  const rouletteOn = board.awardMode === "roulette";
  const topGroup = useMemo(() => board.ranking.filter((r) => r.rank === 1), [board.ranking]);
  const others = useMemo(() => board.ranking.filter((r) => r.rank > 1).slice(0, 8), [board.ranking]);
  const periodOptions = useMemo(() => {
    if (board.periodOptions.some((o) => o.key === board.period.key)) return board.periodOptions;
    return [
      { key: board.period.key, label: board.period.label, isCurrent: board.period.isCurrent },
      ...board.periodOptions,
    ];
  }, [board.periodOptions, board.period.key, board.period.label, board.period.isCurrent]);

  // 룰렛판 조각·라벨 — 칸 수 비례 각도
  const wheelGeometry = useMemo(() => {
    const layout = buildRouletteLayout(wheel.candidates);
    const slots: WheelSlotPath[] = [];
    const labels: WheelLabel[] = [];
    if (layout.totalSlots > 1) {
      layout.slices.forEach((slice, ci) => {
        const color = sliceColor(ci);
        for (let j = 0; j < slice.slots; j += 1) {
          const k = slice.startSlot + j;
          const start = k * layout.slotAngle;
          const end = start + layout.slotAngle;
          slots.push({
            key: `${slice.memberId}-${j}`,
            d: wedgePath(start, end),
            fill: color,
            opacity: j % 2 === 0 ? 1 : 0.84,
          });
        }
        const blockAngle = slice.endAngle - slice.startAngle;
        if (blockAngle >= 20) {
          const rad = ((slice.centerAngle - 90) * Math.PI) / 180;
          labels.push({
            key: slice.memberId,
            x: CX + 97 * Math.cos(rad),
            y: CY + 97 * Math.sin(rad),
            angle: slice.centerAngle,
            text: shortName(slice.name),
            fontSize: blockAngle >= 46 ? 11.5 : blockAngle >= 30 ? 10 : 8.5,
          });
        }
      });
    }
    return { layout, slots, labels };
  }, [wheel.candidates]);

  /* ── 사운드 (Web Audio API · 기본 무음 · 토글 시에만 재생) ─────────────── */
  function getAudio(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!audioRef.current) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      audioRef.current = new Ctor();
    }
    if (audioRef.current.state === "suspended") void audioRef.current.resume();
    return audioRef.current;
  }

  function playTick() {
    const ctx = getAudio();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = 980;
      gain.gain.setValueAtTime(0.045, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.035);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.045);
    } catch {
      /* 오디오 사용 불가 환경은 조용히 무시 */
    }
  }

  function playFanfare() {
    const ctx = getAudio();
    if (!ctx) return;
    try {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((freq, i) => {
        const t = ctx.currentTime + i * 0.11;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === notes.length - 1 ? "triangle" : "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + (i === notes.length - 1 ? 0.5 : 0.18));
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.55);
      });
    } catch {
      /* 오디오 사용 불가 환경은 조용히 무시 */
    }
  }

  function toggleSound() {
    const next = !soundOn;
    soundOnRef.current = next;
    setSoundOn(next);
    if (next) {
      getAudio();
      playTick();
    }
  }

  /* ── 룰렛판 회전 ─────────────────────────────────────────────────────── */
  function syncWheel(next: RouletteBoardData) {
    const snap: WheelSnapshot = { candidates: next.candidates, totalSlots: next.totalSlots };
    wheelRef.current = snap;
    setWheel(snap);
    rotationRef.current = 0;
    if (wheelElRef.current) wheelElRef.current.style.transform = "rotate(0deg)";
    setRotation(0);
  }

  function runWheelAnimation(
    from: number,
    to: number,
    duration: number,
    candidates: RouletteCandidate[],
  ): Promise<void> {
    return new Promise((resolve) => {
      const layout = buildRouletteLayout(candidates);
      const startTime = performance.now();
      let lastSlot = -1;
      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration);
        // 빠르게 출발해 길게 감속하는 관성 느낌 (선형 25% + ease-out-cubic 75%)
        const eased = 0.25 * t + 0.75 * (1 - Math.pow(1 - t, 3));
        const rot = from + (to - from) * eased;
        rotationRef.current = rot;
        if (wheelElRef.current) wheelElRef.current.style.transform = `rotate(${rot}deg)`;
        if (layout.totalSlots > 1 && soundOnRef.current) {
          const local = normalizeDegrees(-rot);
          const slotIdx = Math.floor(local / layout.slotAngle) % layout.totalSlots;
          if (slotIdx !== lastSlot) {
            lastSlot = slotIdx;
            playTick();
          }
        }
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      rafRef.current = requestAnimationFrame(step);
    });
  }

  /* ── 서버에서 룰렛판 다시 불러오기 ──────────────────────────────────── */
  async function fetchBoard(
    mode: RoulettePeriodMode,
    periodKey: string,
    kindValue: RouletteKind,
    opts: { syncWheel?: boolean; updateUrl?: boolean } = {},
  ): Promise<RouletteBoardData | null> {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ crewId, mode, period: periodKey, kind: kindValue });
      const res = await fetch(`/api/crew/roulette?${qs.toString()}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as ApiBoardResponse;
      if (!res.ok || data.ok !== true || !data.board) {
        throw new Error(data.error ?? rb.errBoardLoad);
      }
      const nextBoard = data.board;
      setBoard(nextBoard);
      syncConfigDrafts(nextBoard.config);
      if (opts.syncWheel !== false) syncWheel(nextBoard);
      if (opts.updateUrl !== false && typeof window !== "undefined") {
        window.history.replaceState(
          null,
          "",
          `/crews/${crewId}/roulette?mode=${nextBoard.mode}&period=${nextBoard.period.key}&kind=${nextBoard.kind}`,
        );
      }
      setSelectedTieId("");
      return nextBoard;
    } catch (err) {
      setError(err instanceof Error ? err.message : rb.errBoardLoadShort);
      return null;
    } finally {
      setLoading(false);
    }
  }

  function handleKindChange(next: RouletteKind) {
    if (next === board.kind || spinning || loading) return;
    setResult(null);
    setWinningId(null);
    setConfigSaved(false);
    setPrizeSaved(null);
    void fetchBoard(board.mode, board.period.key, next);
  }

  function handleModeChange(nextMode: RoulettePeriodMode) {
    if (nextMode === board.mode || spinning || loading) return;
    setResult(null);
    setWinningId(null);
    setConfigSaved(false);
    const nextKey = convertRoulettePeriodKey(board.mode, board.period.key, nextMode) ?? board.period.key;
    void fetchBoard(nextMode, nextKey, board.kind);
  }

  function handlePeriodChange(nextKey: string) {
    if (nextKey === board.period.key || spinning || loading) return;
    setResult(null);
    setWinningId(null);
    setConfigSaved(false);
    void fetchBoard(board.mode, nextKey, board.kind);
  }

  /* ── 룰렛 추첨 ─────────────────────────────────────────────────────── */
  async function handleDraw() {
    if (!canManage || spinning || confirming || loading) return;
    const snapshot = wheelRef.current.candidates;
    if (snapshot.length === 0) return;
    setError(null);
    setResult(null);
    setWinningId(null);
    setSpinning(true);
    try {
      const res = await fetch("/api/crew/roulette/draw", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, mode: board.mode, period: board.period.key, kind: board.kind }),
      });
      const data = (await res.json().catch(() => ({}))) as ApiDrawResponse;
      if (!res.ok || data.ok !== true || !data.entry || !data.board) {
        throw new Error(data.error ?? rb.errDraw);
      }
      const entry = data.entry;
      const nextBoard = data.board;
      const startRot = rotationRef.current;
      const { target, duration } = planWheelSpin(snapshot, entry.winnerMemberId, startRot);
      if (target !== null) {
        await runWheelAnimation(startRot, target, duration, snapshot);
        rotationRef.current = target;
        setRotation(target);
      }
      setWinningId(entry.winnerMemberId);
      setBoard(nextBoard);
      setResult(entry);
      setConfettiKey((k) => k + 1);
      if (soundOnRef.current) playFanfare();
    } catch (err) {
      setError(err instanceof Error ? err.message : rb.errDrawShort);
    } finally {
      setSpinning(false);
    }
  }

  function closeResult() {
    setResult(null);
    setWinningId(null);
    syncWheel(board);
  }

  function handleDrawAgain() {
    if (!canManage || spinning || loading) return;
    setResult(null);
    setWinningId(null);
    syncWheel(board);
    // 룰렛판이 새 후보로 다시 그려진 다음 프레임에 추첨 시작
    window.setTimeout(() => {
      void handleDraw();
    }, 80);
  }

  /* ── 1등 자동 지급(순위 기반) 확정 ───────────────────────────────────── */
  async function handleConfirmFirst() {
    if (!canManage || confirming || spinning || loading) return;
    if (topGroup.length === 0) return;
    if (topGroup.length > 1 && !topGroup.some((r) => r.memberId === selectedTieId)) {
      setError(rb.errTie);
      return;
    }
    setError(null);
    setResult(null);
    setWinningId(null);
    setConfirming(true);
    try {
      const res = await fetch("/api/crew/roulette/confirm", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crewId,
          mode: board.mode,
          period: board.period.key,
          kind: board.kind,
          memberId: topGroup.length > 1 ? selectedTieId : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as ApiDrawResponse;
      if (!res.ok || data.ok !== true || !data.entry || !data.board) {
        throw new Error(data.error ?? rb.errConfirm);
      }
      setWinningId(data.entry.winnerMemberId);
      setBoard(data.board);
      setResult(data.entry);
      setConfettiKey((k) => k + 1);
      if (soundOnRef.current) playFanfare();
    } catch (err) {
      setError(err instanceof Error ? err.message : rb.errConfirmShort);
    } finally {
      setConfirming(false);
    }
  }

  /* ── 추첨 당첨 내역 1건 삭제 (크루장·운영진·플랫폼 총관리자) ─────────── */
  async function handleDeleteHistory() {
    if (!canManage || !deleteTarget || deletingId !== null || spinning || confirming || loading) return;
    const target = deleteTarget;
    setDeletingId(target.id);
    setDeleteError(null);
    setError(null);
    try {
      const res = await fetch("/api/crew/roulette/history", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crewId,
          entryId: target.id,
          mode: board.mode,
          period: board.period.key,
          kind: board.kind,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as ApiHistoryDeleteResponse;
      if (!res.ok || data.ok !== true || !data.board) {
        throw new Error(data.error ?? rb.errHistoryDelete);
      }
      const nextBoard = data.board;
      setBoard(nextBoard);
      syncConfigDrafts(nextBoard.config);
      // 후보·칸수·확률(중복 당첨 제외 복귀 포함)과 당첨 내역 목록을 서버 계산 결과로 즉시 갱신
      syncWheel(nextBoard);
      setSelectedTieId("");
      setResult((prev) => (prev && prev.id === target.id ? null : prev));
      setWinningId((prev) => (prev === target.winnerMemberId ? null : prev));
      setDeleteTarget(null);
      setHistoryNotice(rb.historyDeletedNotice);
      window.setTimeout(() => setHistoryNotice(null), 2800);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : rb.errHistoryDeleteShort);
    } finally {
      setDeletingId(null);
    }
  }

  /* ── 룰렛 설정 저장 (체크박스) ───────────────────────────────────────── */
  async function handleSaveConfig() {
    if (!canManage || savingConfig || loading) return;
    setSavingConfig(true);
    setError(null);
    setConfigSaved(false);
    try {
      const config: RouletteConfig = {
        rouletteEnabled: { mileage: useMileageDraft, attendance: useAttendanceDraft },
        antiMonopoly: antiDraft,
        kmPerSlot: kmDraft,
        maxSlotsPerMember: maxDraft,
        excludePreviousWinners: excludeDraft,
      };
      const res = await fetch("/api/crew/roulette/config", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, config }),
      });
      const data = (await res.json().catch(() => ({}))) as ApiConfigResponse;
      if (!res.ok || data.ok !== true || !data.config) {
        throw new Error(data.error ?? rb.errConfigSave);
      }
      setResult(null);
      setWinningId(null);
      await fetchBoard(board.mode, board.period.key, board.kind, { syncWheel: true, updateUrl: false });
      setConfigSaved(true);
      window.setTimeout(() => setConfigSaved(false), 2600);
    } catch (err) {
      setError(err instanceof Error ? err.message : rb.errConfigSaveShort);
    } finally {
      setSavingConfig(false);
    }
  }

  /* ── 🎁 룰렛 상품 직접 입력·수정 (크루장·운영진·플랫폼 총관리자) ────── */
  function openPrizeModal() {
    if (!canManage) return;
    setPrizeDraft(board.prize ?? "");
    setPrizeError(null);
    setPrizeSaved(null);
    setPrizeOpen(true);
  }

  function closePrizeModal() {
    if (prizeBusy) return;
    setPrizeOpen(false);
    setPrizeError(null);
  }

  async function handleSavePrize() {
    if (!canManage || prizeBusy) return;
    if (prizeDraft.trim().length > RANKING_PRIZE_MAX_LEN) {
      setPrizeError(formatMessage(rb.errPrizeTooLong, { max: RANKING_PRIZE_MAX_LEN }));
      return;
    }
    setPrizeError(null);
    setPrizeBusy(true);
    const targetKind = board.kind;
    try {
      // 랭킹 카드 「이달의 상품」과 같은 API · 같은 저장소(crew_ranking_prizes:<crewId>) — 빈 문구는 삭제
      const res = await fetch("/api/crew/ranking-prize", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, kind: targetKind, text: prizeDraft }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        prizes?: { mileage?: string | null; attendance?: string | null };
      };
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error ?? rb.errPrizeSave);
      }
      const raw = data.prizes?.[targetKind];
      const savedText = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
      // 룰렛 화면의 상품 문구를 즉시 반영 — 이후 추첨되는 당첨 축하 카드의 상품도 이 값을 따라간다
      setBoard((prev) => (prev.kind === targetKind ? { ...prev, prize: savedText } : prev));
      setPrizeOpen(false);
      setPrizeSaved(savedText ? "saved" : "removed");
      if (prizeSavedTimer.current !== null) window.clearTimeout(prizeSavedTimer.current);
      prizeSavedTimer.current = window.setTimeout(() => setPrizeSaved(null), 2800);
      router.refresh();
    } catch (err) {
      setPrizeError(err instanceof Error ? err.message : rb.errPrizeSave);
    } finally {
      setPrizeBusy(false);
    }
  }

  const kmSelectOptions = useMemo(() => {
    const base = ROULETTE_KM_PER_SLOT_OPTIONS as readonly number[];
    const set = new Set<number>(base);
    if (!set.has(kmDraft)) set.add(kmDraft);
    return [...set].sort((a, b) => a - b);
  }, [kmDraft]);

  const maxSelectOptions = useMemo(() => {
    const base = ROULETTE_MAX_SLOTS_OPTIONS as readonly number[];
    const set = new Set<number>(base);
    if (!set.has(maxDraft)) set.add(maxDraft);
    return [...set].sort((a, b) => a - b);
  }, [maxDraft]);

  const listCandidates = spinning || result ? wheel.candidates : board.candidates;
  const totalSlotsShown = spinning || result ? wheel.totalSlots : board.totalSlots;
  const wheelSingleName = wheelGeometry.layout.totalSlots === 1 ? (wheel.candidates[0]?.name ?? "") : "";
  const hasFirstConfirmed = board.winners.some((w) => w.awardMode === "first");

  return (
    <div className="space-y-4" data-testid="crew-roulette">
      {/* ── 히어로: 제목 · 종목 · 주기/기간 · 상품 · 설정 ─────────────── */}
      <section className="panel relative overflow-hidden p-4 sm:p-5" data-testid="roulette-hero">
        <div className="pointer-events-none absolute -top-24 -right-16 h-56 w-56 rounded-full bg-amber-200/50 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 -left-16 h-48 w-48 rounded-full bg-blue-200/60 blur-3xl" />
        <div className="relative flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[18px] leading-tight font-extrabold tracking-tight text-slate-900 sm:text-[20px]">
              {rb.heroTitle}
            </h1>
            <p className="mt-1 text-[11.5px] leading-snug font-semibold break-keep text-slate-500">
              <b className="text-slate-700">{crewName}</b>
              {formatMessage(rb.heroSub, { km: board.config.kmPerSlot })}
            </p>
          </div>
          <button
            type="button"
            data-testid="roulette-sound-toggle"
            aria-pressed={soundOn}
            onClick={toggleSound}
            className={`shrink-0 rounded-full border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors ${
              soundOn
                ? "border-blue-300 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-white text-slate-500 hover:border-sky-300"
            }`}
          >
            {soundOn ? rb.soundOn : rb.soundOff}
          </button>
        </div>

        {/* 종목 선택 */}
        <div className="relative mt-3 grid grid-cols-2 gap-2" role="tablist" aria-label={rb.kindTabAria}>
          {KINDS.map((k) => {
            const active = board.kind === k;
            const enabled = board.config.rouletteEnabled[k];
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`roulette-kind-${k}`}
                disabled={spinning || loading}
                onClick={() => handleKindChange(k)}
                className={`rounded-2xl border px-2 py-2.5 text-center transition-all disabled:opacity-60 ${
                  active
                    ? "border-blue-300 bg-gradient-to-b from-blue-50 via-white to-amber-50 shadow-[0_10px_22px_-14px_rgba(37,99,235,0.65)] ring-1 ring-sky-200"
                    : "border-sky-100 bg-white/80 hover:border-sky-300"
                }`}
              >
                <span
                  className={`flex items-center justify-center gap-1 text-[12.5px] font-extrabold ${
                    active ? "text-blue-800" : "text-slate-600"
                  }`}
                >
                  {k === "mileage" ? rb.kindTabMileage : rb.kindTabAttendance}
                </span>
                <span
                  className={`mt-0.5 block text-[10px] font-bold ${
                    enabled ? "text-amber-600" : "text-slate-400"
                  }`}
                >
                  {enabled
                    ? k === "mileage"
                      ? formatMessage(rb.kindSubKm, { km: board.config.kmPerSlot })
                      : rb.kindSubAttendance
                    : rb.kindSubFirst}
                </span>
              </button>
            );
          })}
        </div>

        {/* 주기(월간/분기별) + 기간(과거 기간 포함) */}
        <div className="relative mt-3 flex flex-wrap items-center gap-2">
          <div
            className="flex shrink-0 items-center gap-1 rounded-full bg-sky-50 p-1 ring-1 ring-sky-100"
            role="group"
            aria-label={rb.modeAria}
          >
            <button
              type="button"
              data-testid="roulette-mode-month"
              aria-pressed={board.mode === "month"}
              disabled={spinning || loading}
              onClick={() => handleModeChange("month")}
              className={`rounded-full px-3 py-1.5 text-[11.5px] font-extrabold transition-colors disabled:opacity-60 ${
                board.mode === "month" ? "bg-white text-blue-700 ring-1 ring-sky-200" : "text-slate-500"
              }`}
            >
              {rb.modeMonth}
            </button>
            <button
              type="button"
              data-testid="roulette-mode-quarter"
              aria-pressed={board.mode === "quarter"}
              disabled={spinning || loading}
              onClick={() => handleModeChange("quarter")}
              className={`rounded-full px-3 py-1.5 text-[11.5px] font-extrabold transition-colors disabled:opacity-60 ${
                board.mode === "quarter" ? "bg-white text-blue-700 ring-1 ring-sky-200" : "text-slate-500"
              }`}
            >
              {rb.modeQuarter}
            </button>
          </div>
          <select
            data-testid="roulette-period-select"
            aria-label={rb.periodAria}
            value={board.period.key}
            disabled={spinning || loading}
            onChange={(e) => handlePeriodChange(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-2.5 py-2 text-[12px] font-extrabold text-slate-800 outline-none focus:border-blue-400 disabled:opacity-60"
          >
            {periodOptions.map((opt) => {
              const hasWinner = board.history.some((h) => h.mode === board.mode && h.periodKey === opt.key);
              return (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                  {opt.isCurrent ? rb.periodCurrentSuffix : ""}
                  {hasWinner ? " · 🏆" : ""}
                </option>
              );
            })}
          </select>
        </div>

        {loading ? (
          <p data-testid="roulette-loading" className="relative mt-2 text-[11px] font-bold text-blue-600">
            {rb.loading}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            data-testid="roulette-error"
            className="relative mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-semibold text-red-600"
          >
            {error}
          </p>
        ) : null}

        {/* 🎁 이달의 상품 자동 연동 — 크루장·운영진·총관리자는 여기서 바로 입력·수정 */}
        <div
          className="relative mt-3 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 via-white to-sky-50 px-3 py-2.5"
          data-testid="roulette-prize"
          data-has-prize={board.prize ? "true" : "false"}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-amber-700">
              {formatMessage(rb.prizeLabel, { kind: kindShort(kind) })}
            </span>
            {canManage ? (
              <button
                type="button"
                data-testid="roulette-prize-edit"
                aria-label={board.prize ? formatMessage(rb.prizeEditAria, { kind: kindShort(kind) }) : formatMessage(rb.prizeAddAria, { kind: kindShort(kind) })}
                disabled={loading || prizeBusy}
                onClick={openPrizeModal}
                className="shrink-0 rounded-full border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-extrabold whitespace-nowrap text-amber-800 shadow-[0_4px_10px_-6px_rgba(245,158,11,0.7)] transition-colors hover:border-amber-400 hover:bg-amber-50 disabled:opacity-50"
              >
                {board.prize ? rb.prizeEdit : rb.prizeAdd}
              </button>
            ) : null}
          </div>
          {board.prize ? (
            <p data-testid="roulette-prize-text" className="mt-1 text-[13px] leading-snug font-bold break-keep text-slate-800">
              {board.prize}
            </p>
          ) : (
            <p
              data-testid="roulette-prize-empty"
              className="mt-1 text-[11.5px] leading-snug font-semibold text-slate-400"
            >
              {canManage ? rb.prizeEmptyManage : rb.prizeEmptyView}
            </p>
          )}
          {prizeSaved ? (
            <p data-testid="roulette-prize-saved" className="mt-1 text-[11px] font-extrabold text-emerald-600">
              {prizeSaved === "saved" ? rb.prizeSavedMsg : rb.prizeRemovedMsg}
            </p>
          ) : null}
        </div>

        {/* ⚙️ 운영진 체크박스 설정 */}
        {canManage ? (
          <div className="relative mt-3 rounded-2xl border border-sky-200 bg-white/85 p-3" data-testid="roulette-settings">
            <button
              type="button"
              data-testid="roulette-settings-toggle"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="text-[12.5px] font-extrabold text-slate-800">
                {rb.settingsTitle}{" "}
                <span className="ml-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                  {rb.settingsBadge}
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-bold text-slate-400">
                {settingsOpen ? rb.settingsClose : rb.settingsOpenText}
              </span>
            </button>
            {settingsOpen ? (
              <div className="mt-3 space-y-2" data-testid="roulette-settings-panel">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
                  <span className="text-[12px] font-bold text-slate-700">
                    <span className="text-blue-600">☑</span> {rb.useRouletteLabel}
                    <b>{rb.kindShortMileage}</b>
                  </span>
                  <input
                    type="checkbox"
                    data-testid="roulette-use-mileage"
                    checked={useMileageDraft}
                    onChange={(e) => setUseMileageDraft(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-blue-600"
                  />
                </label>
                <p className="-mt-1 text-[10.5px] leading-snug text-slate-400">
                  {rb.mileageOffBefore}
                  <b>{rb.firstAwardBold}</b>
                  {rb.mileageOffAfter}
                </p>
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
                  <span className="text-[12px] font-bold text-slate-700">
                    <span className="text-blue-600">☑</span> {rb.useRouletteLabel}
                    <b>{rb.kindShortAttendance}</b>
                  </span>
                  <input
                    type="checkbox"
                    data-testid="roulette-use-attendance"
                    checked={useAttendanceDraft}
                    onChange={(e) => setUseAttendanceDraft(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-blue-600"
                  />
                </label>
                <p className="-mt-1 text-[10.5px] leading-snug text-slate-400">
                  {rb.attendanceOffBefore}
                  <b>{rb.firstAwardBold}</b>
                  {rb.attendanceOffAfter}
                </p>
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2">
                  <span className="text-[12px] font-bold text-slate-700">
                    <span className="text-amber-600">☑</span> {rb.antiUseLabel}{" "}
                    <span className="text-[10.5px] font-semibold text-slate-400">{rb.antiUseScope}</span>
                  </span>
                  <input
                    type="checkbox"
                    data-testid="roulette-anti-monopoly"
                    checked={antiDraft}
                    onChange={(e) => setAntiDraft(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-amber-500"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold text-slate-600">{rb.maxSlotsLabel}</span>
                    <select
                      data-testid="roulette-max-slots"
                      value={maxDraft}
                      disabled={!antiDraft}
                      onChange={(e) => setMaxDraft(Number(e.target.value))}
                      className="field !py-1.5 !text-[12px] disabled:opacity-40"
                    >
                      {maxSelectOptions.map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? rb.unlimited : formatMessage(rb.maxSlotsOption, { n })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold text-slate-600">{rb.kmPerSlotLabel}</span>
                    <select
                      data-testid="roulette-km-per-slot"
                      value={kmDraft}
                      disabled={!useMileageDraft}
                      onChange={(e) => setKmDraft(Number(e.target.value))}
                      className="field !py-1.5 !text-[12px] disabled:opacity-40"
                    >
                      {kmSelectOptions.map((n) => (
                        <option key={n} value={n}>
                          {formatMessage(rb.kmPerSlotOption, { n })}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label
                  className={`flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-3 py-2 ${
                    antiDraft ? "cursor-pointer" : "opacity-50"
                  }`}
                >
                  <span className="text-[12px] font-bold text-slate-700">
                    {rb.excludeLabel}{" "}
                    <span className="text-[10.5px] font-semibold text-slate-400">{rb.excludeDesc}</span>
                  </span>
                  <input
                    type="checkbox"
                    data-testid="roulette-exclude-toggle"
                    checked={excludeDraft}
                    disabled={!antiDraft}
                    onChange={(e) => setExcludeDraft(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-blue-600"
                  />
                </label>
                <div className="flex items-center justify-end gap-2 pt-1">
                  {configSaved ? (
                    <span data-testid="roulette-settings-saved" className="text-[11.5px] font-extrabold text-emerald-600">
                      {rb.configSaved}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    data-testid="roulette-settings-save"
                    disabled={savingConfig || loading}
                    onClick={() => void handleSaveConfig()}
                    className="btn-primary !px-4 !py-2 !text-[12px] disabled:opacity-50"
                  >
                    {savingConfig ? m.common.saving : rb.saveConfig}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* ── 무대: 룰렛판(확률 추첨) 또는 1등 자동 지급 ─────────────────── */}
      <section className="panel relative overflow-hidden p-4 sm:p-5" data-testid="roulette-stage">
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-testid="roulette-period-label"
              className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700 ring-1 ring-sky-100"
            >
              {board.period.label}
              {board.period.isCurrent ? rb.periodCurrentSuffix : ""}
            </span>
            <span
              data-testid="roulette-award-badge"
              className={`rounded-full px-2.5 py-1 text-[10.5px] font-extrabold text-white ${
                rouletteOn
                  ? "bg-gradient-to-r from-blue-600 to-sky-500"
                  : "bg-gradient-to-r from-amber-500 to-yellow-500 text-amber-950"
              }`}
            >
              {rouletteOn ? rb.awardRouletteBadge : rb.kindSubFirst}
            </span>
          </div>
          {rouletteOn ? (
            board.config.antiMonopoly ? (
              <span
                data-testid="roulette-anti-badge"
                className="rounded-full bg-amber-50 px-2.5 py-1 text-[10.5px] font-extrabold text-amber-700 ring-1 ring-amber-200"
              >
                {rb.antiOn}
                {board.config.maxSlotsPerMember > 0
                  ? formatMessage(rb.antiMaxSuffix, { n: board.config.maxSlotsPerMember })
                  : rb.antiUnlimitedSuffix}
                {board.config.excludePreviousWinners ? rb.antiExcludeSuffix : ""}
              </span>
            ) : (
              <span
                data-testid="roulette-anti-badge"
                className="rounded-full bg-slate-100 px-2.5 py-1 text-[10.5px] font-extrabold text-slate-500 ring-1 ring-slate-200"
              >
                {rb.antiOff}
              </span>
            )
          ) : null}
        </div>

        {rouletteOn ? (
          <>
            <p className="relative mt-2 text-[11.5px] leading-snug font-semibold text-slate-500" data-testid="roulette-rule">
              {kind === "mileage" ? formatMessage(rb.ruleMileage, { km: board.config.kmPerSlot }) : rb.ruleAttendance}
              {board.config.antiMonopoly && board.config.maxSlotsPerMember > 0
                ? formatMessage(rb.ruleMaxSuffix, { n: board.config.maxSlotsPerMember })
                : ""}
            </p>

            {board.winners.length > 0 ? (
              <div className="relative mt-2 flex flex-wrap items-center gap-1.5" data-testid="roulette-period-winners">
                <span className="text-[11px] font-extrabold text-slate-600">{rb.periodWinners}</span>
                {board.winners.map((w) => (
                  <span
                    key={w.id}
                    className="rounded-full bg-gradient-to-r from-amber-100 to-yellow-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-800 ring-1 ring-amber-300"
                  >
                    {w.winnerName}
                    {w.awardMode === "first" ? rb.winnerFirstSuffix : ""}
                  </span>
                ))}
              </div>
            ) : null}

            {wheel.candidates.length === 0 ? (
              <div
                data-testid="roulette-empty"
                className="relative mt-4 flex flex-col items-center rounded-2xl border border-dashed border-sky-200 bg-sky-50/40 px-4 py-8 text-center"
              >
                <span className="text-[26px] leading-none" aria-hidden="true">
                  🎡
                </span>
                <p className="mt-2 text-[13px] font-extrabold text-slate-700">
                  {kind === "mileage"
                    ? formatMessage(rb.emptyKm, { km: board.config.kmPerSlot })
                    : rb.emptyAttendance}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-slate-400">
                  {board.excluded.length > 0
                    ? formatMessage(rb.emptyExcluded, { n: board.excluded.length })
                    : rb.emptyGuide}
                </p>
              </div>
            ) : (
              <>
                {/* 실제 원형 SVG 룰렛판 */}
                <div className="relative mx-auto mt-4 w-full max-w-[326px]" data-testid="roulette-wheel-wrap">
                  <div
                    className="pointer-events-none absolute inset-x-0 -bottom-2 -z-0 mx-auto h-48 w-48 rounded-full bg-amber-200/40 blur-2xl"
                    aria-hidden="true"
                  />
                  <div className="relative aspect-square w-full">
                    {/* 골드·블루 테두리 링 */}
                    <div
                      className="absolute inset-0 rounded-full bg-gradient-to-br from-amber-300 via-blue-500 to-indigo-600 p-[6px] shadow-[0_18px_40px_-16px_rgba(37,99,235,0.65)]"
                      aria-hidden="true"
                    >
                      <div className="h-full w-full rounded-full bg-white/90" />
                    </div>
                    <svg
                      ref={wheelElRef}
                      viewBox="0 0 320 320"
                      data-testid="roulette-wheel"
                      role="img"
                      aria-label={formatMessage(rb.wheelAria, { period: board.period.label, kind: kindTitle(kind) })}
                      className="absolute inset-0 h-full w-full"
                      style={{ transform: `rotate(${rotation}deg)` }}
                    >
                      {wheelGeometry.layout.totalSlots === 1 ? (
                        <circle cx={CX} cy={CY} r={WHEEL_R} fill={sliceColor(0)} />
                      ) : (
                        wheelGeometry.slots.map((s) => (
                          <path
                            key={s.key}
                            d={s.d}
                            fill={s.fill}
                            fillOpacity={s.opacity}
                            stroke="rgba(255,255,255,0.6)"
                            strokeWidth="0.8"
                          />
                        ))
                      )}
                      {wheelGeometry.layout.totalSlots === 1 ? (
                        <text
                          x={CX}
                          y={70}
                          textAnchor="middle"
                          fontSize="14"
                          fontWeight="800"
                          fill="#ffffff"
                          style={{ paintOrder: "stroke", stroke: "rgba(15,23,42,0.45)", strokeWidth: 2.2 }}
                        >
                          {shortName(wheelSingleName)}
                        </text>
                      ) : (
                        wheelGeometry.labels.map((l) => (
                          <text
                            key={l.key}
                            x={l.x}
                            y={l.y}
                            transform={`rotate(${l.angle} ${l.x} ${l.y})`}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fontSize={l.fontSize}
                            fontWeight="800"
                            fill="#ffffff"
                            style={{
                              paintOrder: "stroke",
                              stroke: "rgba(15,23,42,0.45)",
                              strokeWidth: 2.2,
                              strokeLinejoin: "round",
                            }}
                          >
                            {l.text}
                          </text>
                        ))
                      )}
                    </svg>
                    {/* 중앙 허브 (고정) */}
                    <div
                      className="pointer-events-none absolute top-1/2 left-1/2 flex h-[66px] w-[66px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border-[3px] border-amber-300 bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 text-white shadow-[0_10px_24px_-8px_rgba(30,64,175,0.85)]"
                      aria-hidden="true"
                    >
                      <span className="text-[19px] leading-none">🎡</span>
                      <span className="mt-0.5 text-[8px] font-extrabold tracking-wider">CREW ONE</span>
                    </div>
                    {/* 상단 고정 화살표 포인터 */}
                    <div
                      className="pointer-events-none absolute top-0 left-1/2 z-10 -translate-x-1/2"
                      aria-hidden="true"
                      data-testid="roulette-pointer"
                    >
                      <div className="h-0 w-0 border-x-[10px] border-t-[20px] border-x-transparent border-t-amber-400 drop-shadow-[0_3px_3px_rgba(15,23,42,0.35)]" />
                    </div>
                  </div>
                </div>

                {/* 칸수 · 확률 목록 */}
                <div className="relative mt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[12.5px] font-extrabold text-slate-800">{rb.slotsTitle}</h3>
                    <span className="text-[10.5px] font-bold text-slate-400" data-testid="roulette-total-slots">
                      {formatMessage(rb.totalSlots, { slots: totalSlotsShown, members: listCandidates.length })}
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1.5" data-testid="roulette-candidates">
                    {listCandidates.map((c, idx) => (
                      <li
                        key={c.memberId}
                        data-testid={`roulette-candidate-${c.memberId}`}
                        data-member-id={c.memberId}
                        data-name={c.name}
                        data-slots={c.slots}
                        data-probability={c.probability.toFixed(4)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${
                          winningId === c.memberId
                            ? "border-amber-300 bg-amber-50"
                            : "border-sky-100 bg-white"
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/70"
                          style={{ backgroundColor: sliceColor(idx) }}
                          aria-hidden="true"
                        />
                        <MemberAvatar
                          name={c.name}
                          avatarUrl={c.avatarUrl}
                          size={26}
                          ring={false}
                          frame={c.avatarFrame}
                        />
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-extrabold text-slate-800">
                          {c.name}
                        </span>
                        <span className="shrink-0 text-[10.5px] font-semibold text-slate-500">
                          {valueText(kind, c.value)}
                        </span>
                        <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700">
                          {formatMessage(rb.slotCount, { n: c.slots })}
                          {c.slots !== c.rawSlots ? (
                            <span className="text-slate-400">{formatMessage(rb.rawSlots, { n: c.rawSlots })}</span>
                          ) : null}
                        </span>
                        <span
                          data-testid={`roulette-prob-${c.memberId}`}
                          className="w-[44px] shrink-0 text-right font-mono text-[11.5px] font-extrabold text-amber-600"
                        >
                          {(c.probability * 100).toFixed(1)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                  {board.excluded.length > 0 ? (
                    <p
                      data-testid="roulette-excluded-note"
                      className="mt-2 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[10.5px] leading-snug font-bold text-amber-700"
                    >
                      {rb.excludedNote}{" "}
                      {board.excluded.map((e) => e.name).join(", ")}
                    </p>
                  ) : null}
                </div>
              </>
            )}

            {/* 추첨 버튼 */}
            <div className="relative mt-4 flex flex-col items-center gap-2">
              {canManage ? (
                <button
                  type="button"
                  data-testid="roulette-draw-button"
                  disabled={spinning || loading || board.candidates.length === 0}
                  onClick={() => void handleDraw()}
                  className="inline-flex w-full max-w-[300px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-amber-500 px-6 py-3.5 text-[15px] font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(37,99,235,0.85)] transition active:scale-[0.98] disabled:opacity-50"
                >
                  {spinning ? rb.spinning : rb.drawStart}
                </button>
              ) : (
                <p
                  data-testid="roulette-locked-note"
                  className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-center text-[11.5px] leading-snug font-bold text-slate-500"
                >
                  {rb.lockedNote}
                </p>
              )}
              <p className="text-center text-[10.5px] leading-snug text-slate-400">
                {rb.fairnessNote}
              </p>
            </div>
          </>
        ) : (
          /* ── 1등 자동 지급(순위 기반) 모드 ─────────────────────────── */
          <div data-testid="roulette-first-stage" className="relative mt-3">
            <div className="relative overflow-hidden rounded-2xl border-2 border-amber-300 bg-gradient-to-b from-amber-50 via-white to-sky-50 p-4 text-center shadow-[0_16px_36px_-20px_rgba(245,158,11,0.65)]">
              <div
                className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-amber-200/60 blur-2xl"
                aria-hidden="true"
              />
              <div className="relative">
                <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 px-3 py-1 text-[10.5px] font-extrabold text-amber-950">
                  {rb.firstModeBadge}
                </span>
                <h3 className="mt-2 text-[15px] leading-snug font-extrabold tracking-tight break-keep text-slate-900">
                  {kind === "mileage" ? rb.firstHeadlineMileage : rb.firstHeadlineAttendance}
                </h3>
                <p className="mt-1 text-[11.5px] leading-snug font-semibold break-keep text-slate-500">
                  {rb.firstDesc}
                </p>

                {topGroup.length === 0 ? (
                  <p
                    data-testid="roulette-first-empty"
                    className="mt-3 rounded-xl border border-dashed border-amber-200 bg-amber-50/60 px-3 py-5 text-[12px] font-bold text-slate-500"
                  >
                    {formatMessage(rb.firstEmpty, { kind: kindShort(kind) })}
                  </p>
                ) : (
                  <div className="mt-3 space-y-1.5" data-testid="roulette-first-winner">
                    {topGroup.map((top) => {
                      const selected = topGroup.length === 1 || selectedTieId === top.memberId;
                      return (
                        <div
                          key={top.memberId}
                          data-testid={`roulette-first-top-${top.memberId}`}
                          className={`flex w-full items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left ${
                            selected
                              ? "border-amber-300 bg-white shadow-[0_10px_24px_-16px_rgba(245,158,11,0.8)]"
                              : "border-sky-100 bg-white/80"
                          }`}
                        >
                          <span className="text-[20px] leading-none" aria-hidden="true">
                            🥇
                          </span>
                          <MemberAvatar
                            name={top.name}
                            avatarUrl={top.avatarUrl}
                            size={42}
                            frame={top.avatarFrame}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-extrabold text-slate-900">
                              {top.name}
                            </span>
                            <span className="block text-[11px] font-bold text-blue-600">
                              {valueText(kind, top.value)} · {topGroup.length > 1 ? rb.tiedFirst : rb.firstPlace}
                            </span>
                          </span>
                          {topGroup.length > 1 ? (
                            <input
                              type="radio"
                              name="roulette-tie"
                              data-testid={`roulette-tie-${top.memberId}`}
                              checked={selectedTieId === top.memberId}
                              onChange={() => setSelectedTieId(top.memberId)}
                              aria-label={formatMessage(rb.tiePickAria, { name: top.name })}
                              className="h-5 w-5 shrink-0 accent-blue-600"
                            />
                          ) : null}
                        </div>
                      );
                    })}
                    {topGroup.length > 1 ? (
                      <p className="text-[11px] font-bold text-amber-700">
                        {rb.tieNote}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            </div>

            {others.length > 0 ? (
              <ul className="mt-3 space-y-1.5" data-testid="roulette-first-ranking">
                {others.map((r) => (
                  <li
                    key={r.memberId}
                    data-testid={`roulette-rank-${r.memberId}`}
                    className="flex items-center gap-2 rounded-xl border border-sky-100 bg-white px-2.5 py-1.5"
                  >
                    <span className="w-5 shrink-0 text-center text-[12px] font-extrabold tabular-nums text-slate-500">
                      {r.rank}
                    </span>
                    <MemberAvatar name={r.name} avatarUrl={r.avatarUrl} size={26} ring={false} frame={r.avatarFrame} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-extrabold text-slate-800">
                      {r.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11.5px] font-extrabold text-blue-600">
                      {valueText(kind, r.value)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}

            {board.winners.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="roulette-period-winners">
                <span className="text-[11px] font-extrabold text-slate-600">{rb.periodWinners}</span>
                {board.winners.map((w) => (
                  <span
                    key={w.id}
                    className="rounded-full bg-gradient-to-r from-amber-100 to-yellow-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-800 ring-1 ring-amber-300"
                  >
                    {w.winnerName}
                    {w.awardMode === "first" ? rb.winnerFirstSuffix : ""}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="mt-4 flex flex-col items-center gap-2">
              {canManage ? (
                <button
                  type="button"
                  data-testid="roulette-confirm-button"
                  disabled={confirming || loading || board.ranking.length === 0}
                  onClick={() => void handleConfirmFirst()}
                  className="inline-flex w-full max-w-[300px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-400 px-6 py-3.5 text-[15px] font-extrabold text-amber-950 shadow-[0_14px_30px_-12px_rgba(245,158,11,0.9)] transition active:scale-[0.98] disabled:opacity-50"
                >
                  {confirming ? rb.confirming : rb.confirmFirst}
                </button>
              ) : (
                <p
                  data-testid="roulette-locked-note"
                  className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-center text-[11.5px] leading-snug font-bold text-slate-500"
                >
                  {rb.confirmLockedNote}
                </p>
              )}
              {hasFirstConfirmed ? (
                <p data-testid="roulette-first-already" className="text-center text-[10.5px] font-bold text-amber-700">
                  {rb.firstAlready}
                </p>
              ) : null}
              <p className="text-center text-[10.5px] leading-snug text-slate-400">
                {formatMessage(rb.confirmNote, { period: board.period.label, kind: kindShort(kind) })}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* ── 이전 당첨 내역 ─────────────────────────────────────────────── */}
      <section className="panel relative overflow-hidden p-4 sm:p-5" data-testid="roulette-history">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold tracking-tight text-slate-900">{rb.historyTitle}</h2>
          <span className="text-[10.5px] font-bold text-slate-400">
            {formatMessage(rb.historyLatest, { n: Math.min(board.history.length, 20) })}
          </span>
        </div>
        {historyNotice ? (
          <p
            role="status"
            data-testid="roulette-history-notice"
            className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] font-bold text-emerald-700"
          >
            {historyNotice}
          </p>
        ) : null}
        {board.history.length === 0 ? (
          <p
            data-testid="roulette-history-empty"
            className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-6 text-center text-[12px] font-semibold text-slate-400"
          >
            {rb.historyEmpty}
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="roulette-history-list">
            {board.history.slice(0, 20).map((h) => {
              const current =
                h.mode === board.mode && h.periodKey === board.period.key && h.kind === board.kind;
              return (
                <li
                  key={h.id}
                  data-testid={`roulette-history-item-${h.id}`}
                  data-award-mode={h.awardMode}
                  className={`rounded-2xl border px-3 py-2.5 ${
                    current
                      ? "border-amber-300 bg-gradient-to-r from-amber-50 via-white to-sky-50"
                      : "border-sky-100 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700">
                      {h.kind === "mileage" ? rb.kindBadgeMileage : rb.kindBadgeAttendance}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      {h.periodLabel}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        h.awardMode === "first" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {h.awardMode === "first" ? rb.awardFirstBadge : rb.awardRouletteBadge}
                    </span>
                    <span className="ml-auto inline-flex items-center gap-1.5">
                      {current ? <span className="text-[10px] font-extrabold text-amber-700">{rb.viewingPeriod}</span> : null}
                      {canManage ? (
                        <button
                          type="button"
                          data-testid={`roulette-history-delete-${h.id}`}
                          aria-label={formatMessage(rb.deleteHistoryAria, { name: h.winnerName, period: h.periodLabel })}
                          disabled={deletingId !== null || spinning || confirming || loading}
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(h);
                          }}
                          className="inline-flex items-center rounded-lg border border-rose-200 bg-white px-2 py-[3px] text-[10.5px] leading-none font-extrabold text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50 disabled:opacity-40"
                        >
                          {rb.deleteAction}
                        </button>
                      ) : null}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <MemberAvatar name={h.winnerName} avatarUrl={h.winnerAvatarUrl} size={28} ring={false} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-extrabold text-slate-900">
                        {h.winnerName}
                      </span>
                      <span className="block text-[10.5px] leading-snug font-semibold text-slate-500">
                        {valueText(h.kind, h.value)} ·{" "}
                        {h.awardMode === "first"
                          ? rb.historyFirstLine
                          : formatMessage(rb.historyRouletteLine, {
                              slots: h.slots,
                              total: h.totalSlots,
                              prob: (h.probability * 100).toFixed(1),
                            })}
                        {h.drawnByName ? ` · ${h.drawnByName}` : ""} · {formatKstDateTime(h.drawnAt)}
                      </span>
                    </span>
                  </div>
                  {h.prize ? (
                    <p className="mt-1.5 rounded-xl bg-amber-50/70 px-2.5 py-1.5 text-[11.5px] leading-snug font-bold break-keep text-amber-800">
                      🎁 {h.prize}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── 당첨 축하 카드 + 폭죽 ──────────────────────────────────────── */}
      {result && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
              role="dialog"
              aria-modal="true"
              aria-labelledby="roulette-result-title"
              data-testid="roulette-result-overlay"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closeResult();
              }}
            >
              <RouletteConfetti burstKey={confettiKey} />
              <div
                data-testid="roulette-result-card"
                className="relative w-full max-w-[330px] animate-pop overflow-hidden rounded-3xl border-2 border-amber-300 bg-gradient-to-b from-white via-amber-50 to-sky-50 p-5 text-center shadow-[0_30px_70px_-20px_rgba(245,158,11,0.65),0_10px_30px_-12px_rgba(37,99,235,0.5)]"
              >
                <div
                  className="pointer-events-none absolute -top-12 -left-12 h-36 w-36 rounded-full bg-amber-300/40 blur-2xl"
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute -right-12 -bottom-12 h-36 w-36 rounded-full bg-blue-300/40 blur-2xl"
                  aria-hidden="true"
                />
                <div className="relative">
                  <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400 px-3 py-1 text-[11px] font-extrabold text-amber-950 shadow-[0_6px_14px_-6px_rgba(245,158,11,0.9)]">
                    🎉 {result.awardMode === "first" ? rb.resultFirstTitle : rb.resultRouletteTitle}
                  </span>
                  <h2
                    id="roulette-result-title"
                    data-testid="roulette-result-name"
                    className="mt-3 text-[22px] leading-tight font-black tracking-tight text-slate-900"
                  >
                    {result.winnerName}
                  </h2>
                  <div className="mt-3 flex justify-center">
                    <span className="relative inline-flex rounded-full ring-4 ring-amber-300 ring-offset-2 ring-offset-white">
                      <MemberAvatar
                        name={result.winnerName}
                        avatarUrl={result.winnerAvatarUrl}
                        size={72}
                        ring={false}
                      />
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    <span
                      data-testid="roulette-result-period"
                      className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold text-blue-700 ring-1 ring-sky-200"
                    >
                      {result.periodLabel} · {result.kind === "mileage" ? rb.kindBadgeMileage : rb.kindBadgeAttendance}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-amber-700 ring-1 ring-amber-200">
                      {result.awardMode === "first" ? rb.awardFirstBadge : rb.awardRouletteBadge}
                    </span>
                  </div>
                  {result.prize ? (
                    <p
                      data-testid="roulette-result-prize"
                      className="mt-3 rounded-2xl border border-amber-200 bg-white/90 px-3 py-2.5 text-[13px] leading-snug font-extrabold break-keep text-amber-800"
                    >
                      🎁 {result.prize}
                    </p>
                  ) : null}
                  <div className="mt-3 grid grid-cols-3 gap-1.5 text-center" data-testid="roulette-result-stats">
                    <div className="rounded-xl bg-white/80 px-1 py-2 ring-1 ring-sky-100">
                      <span className="block text-[9.5px] font-bold text-slate-400">{rb.statRecord}</span>
                      <span className="block text-[12.5px] font-extrabold text-slate-800">
                        {valueText(result.kind, result.value)}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white/80 px-1 py-2 ring-1 ring-sky-100">
                      <span className="block text-[9.5px] font-bold text-slate-400">{rb.statSlots}</span>
                      <span className="block text-[12.5px] font-extrabold text-blue-600">
                        {result.awardMode === "first" ? rb.firstPlace : formatMessage(rb.resultSlots, { slots: result.slots, total: result.totalSlots })}
                      </span>
                    </div>
                    <div className="rounded-xl bg-white/80 px-1 py-2 ring-1 ring-sky-100">
                      <span className="block text-[9.5px] font-bold text-slate-400">{rb.statOdds}</span>
                      <span className="block text-[12.5px] font-extrabold text-amber-600">
                        {result.awardMode === "first" ? rb.statFirstAuto : `${(result.probability * 100).toFixed(1)}%`}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] font-semibold text-slate-400">
                    {result.awardMode === "first" ? rb.resultConfirmedWord : rb.resultDrawnWord} {formatKstDateTime(result.drawnAt)}
                    {result.drawnByName ? ` · ${result.drawnByName}` : ""}
                  </p>
                  <div className="mt-4 flex flex-col gap-2">
                    {canManage && result.awardMode === "roulette" && board.candidates.length > 0 ? (
                      <button
                        type="button"
                        data-testid="roulette-draw-again"
                        onClick={handleDrawAgain}
                        className="btn-primary w-full !py-2.5 !text-[13px]"
                      >
                        {rb.drawAgain}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      data-testid="roulette-result-close"
                      onClick={() => closeResult()}
                      className={
                        canManage && result.awardMode === "roulette" && board.candidates.length > 0
                          ? "btn-ghost w-full !py-2 !text-[12px]"
                          : "btn-primary w-full !py-2.5 !text-[13px]"
                      }
                    >
                      {rb.resultClose}
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* ── 🎁 룰렛 상품 직접 입력·수정 모달 (운영진·크루장·플랫폼 총관리자) ── */}
      <CrewModal
        open={prizeOpen}
        onOpenChange={(open) => {
          if (!open) closePrizeModal();
        }}
        maxWidthClass="max-w-sm"
        title={prizeCopy(kind).modalTitle}
        description={rb.prizeModalDesc}
      >
        <div className="space-y-3" data-testid="roulette-prize-modal">
          <div>
            <label htmlFor="roulette-prize-input" className="mb-1 block text-[12px] font-bold text-slate-700">
              {formatMessage(rb.prizeFieldLabel, { kind: kindShort(kind) })}
            </label>
            <input
              id="roulette-prize-input"
              data-testid="roulette-prize-input"
              className="field"
              value={prizeDraft}
              maxLength={RANKING_PRIZE_MAX_LEN}
              disabled={prizeBusy}
              placeholder={prizeCopy(kind).placeholder}
              onChange={(e) => {
                setPrizeDraft(e.target.value);
                setPrizeError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleSavePrize();
                }
              }}
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-400">
              <span className="min-w-0 truncate">{prizeCopy(kind).placeholder}</span>
              <span className="shrink-0 tabular-nums">
                {prizeDraft.trim().length}/{RANKING_PRIZE_MAX_LEN}
              </span>
            </div>
            {prizeError ? (
              <p
                role="alert"
                data-testid="roulette-prize-error"
                className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-[12px] font-semibold text-red-600"
              >
                {prizeError}
              </p>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-testid="roulette-prize-cancel"
              disabled={prizeBusy}
              onClick={closePrizeModal}
              className="btn-ghost !py-2 !text-[12.5px] disabled:opacity-50"
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="roulette-prize-save"
              disabled={prizeBusy}
              onClick={() => void handleSavePrize()}
              className="btn-primary !py-2 !text-[12.5px] disabled:opacity-50"
            >
              {prizeBusy ? m.common.saving : m.common.save}
            </button>
          </div>
        </div>
      </CrewModal>

      {/* ── 추첨 당첨 내역 삭제 확인 모달 (운영진·크루장·플랫폼 총관리자) ── */}
      <CrewModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && deletingId === null) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        maxWidthClass="max-w-sm"
        title={rb.deleteModalTitle}
        description={rb.deleteModalDesc}
      >
        <div className="space-y-3" data-testid="roulette-history-delete-modal">
          {deleteTarget ? (
            <div
              className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-3"
              data-testid="roulette-history-delete-target"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-extrabold text-blue-700">
                  {deleteTarget.kind === "mileage" ? rb.kindBadgeMileage : rb.kindBadgeAttendance}
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-rose-100">
                  {deleteTarget.periodLabel}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    deleteTarget.awardMode === "first" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"
                  }`}
                >
                  {deleteTarget.awardMode === "first" ? rb.awardFirstBadge : rb.awardRouletteBadge}
                </span>
              </div>
              <p className="mt-2 text-[13.5px] font-extrabold text-slate-900">
                {deleteTarget.winnerName}
                <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                  {valueText(deleteTarget.kind, deleteTarget.value)} · {formatKstDateTime(deleteTarget.drawnAt)}
                </span>
              </p>
            </div>
          ) : null}
          {deleteError ? (
            <p
              role="alert"
              data-testid="roulette-history-delete-error"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-600"
            >
              {deleteError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-testid="roulette-history-delete-cancel"
              disabled={deletingId !== null}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              className="btn-ghost !py-2 !text-[12.5px] disabled:opacity-50"
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="roulette-history-delete-confirm"
              disabled={deletingId !== null}
              onClick={() => void handleDeleteHistory()}
              className="rounded-xl bg-rose-500 px-4 py-2 text-[12.5px] font-extrabold text-white transition-colors hover:bg-rose-600 disabled:opacity-60"
            >
              {deletingId !== null ? rb.deleting : rb.deleteAction}
            </button>
          </div>
        </div>
      </CrewModal>

      <p className="px-1 text-center text-[10px] font-semibold text-slate-400" data-testid="roulette-viewer">
        {formatMessage(rb.viewerNote, { name: viewerName, mode: rouletteOn ? rb.viewerModeRoulette : rb.viewerModeFirst })}
      </p>
    </div>
  );
}
