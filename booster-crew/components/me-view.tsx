"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ActivityFileUpload } from "@/components/activity-file-upload";
import { BadgeCollection } from "@/components/badge-collection";
import { BackButton } from "@/components/back-button";
import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { MeCardSlider } from "@/components/me-card-slider";
import { MonthlyShareModal } from "@/components/monthly-share-modal";
import { RunDetailCard } from "@/components/run-detail-card";
import { RunStickerModal } from "@/components/run-sticker-modal";
import { ShareCardStudio } from "@/components/share-card-studio";
import { ShoeCloset } from "@/components/shoe-closet";
import type { MemberBadgeResult } from "@/lib/badges";
import { EMPTY_SHOE_BOARD, formatShoeKm, type ShoeBoard } from "@/lib/member-shoes";
import { formatMessage } from "@/lib/i18n/messages";
import { planMeSections } from "@/lib/me-sections";
import { formatDuration, formatKm, formatKm2 } from "@/lib/format";
import { formatKstDateTime, formatKoreanDate, isoToKstDateKey } from "@/lib/kst";
import { monthLabelKo } from "@/lib/me-monthly";
import { buildMonthlyShare } from "@/lib/monthly-share";
import { FEATURED_PB_OPTIONS, featuredPbLabel, featuredPbValue, normalizeFeaturedPb } from "@/lib/pb";
import {
  ACTIVITY_CATEGORIES,
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  categoryLabel,
} from "@/lib/rules";
import { buildShareRecord, type ShareLap, type ShareRecord } from "@/lib/share-card";
import { buildStickerRecord, type StickerRoutePoint } from "@/lib/run-sticker";
import {
  GARMIN_BACKFILL_TONE_CLASS,
  garminBackfillStatusInfo,
} from "@/lib/garmin-backfill-status";
import type { VdotTrainingSummary } from "@/lib/training-vdot";
import type { CrewMileageLogRow } from "@/lib/types";

export type MyRecord = CrewMileageLogRow & {
  /** 가민 raw_payload 에서 추출한 평균 심박(없으면 null) */
  avg_hr?: number | null;
  /** 가민 raw_payload 에서 추출한 최대 심박(없으면 null) — 스티커 심박 템플릿용 */
  max_hr?: number | null;
  /** 가민 raw_payload 에서 추출한 평균 케이던스(spm) — 스티커 케이던스·지도 포스터용 */
  cadence_spm?: number | null;
  /** 가민 raw_payload 에서 추출한 활동 칼로리(kcal) */
  calories_kcal?: number | null;
  /** 가민 raw_payload 에서 추출한 오르막 상승 누적(m) */
  elevation_gain_m?: number | null;
  /** 가민 raw_payload 에서 추출한 내리막 하강 누적(m) */
  elevation_loss_m?: number | null;
  /** 가민 raw_payload 에서 추출한 랩타임(없으면 빈 배열) */
  laps?: ShareLap[] | null;
  /** 가민 raw_payload.routePoints — GPS 코스 [lat, lng][] (없으면 빈 배열) */
  route_points?: StickerRoutePoint[] | null;
  /** 활동 시작 시각 ISO(UTC) — "12월 26일 @ 오후 7:14" 표시용 (없으면 날짜만) */
  start_time?: string | null;
  /** 가민 기기명 (예: Garmin Forerunner 965) */
  device_name?: string | null;
  /** 걸음 수 — 평균 보폭 계산(거리 ÷ 걸음)에만 사용 */
  steps?: number | null;
  /** 가민 VO₂ Max 측정값 (있을 때만 표시) */
  vo2max?: number | null;
  /** 유산소 훈련 효과 (있을 때만 표시) */
  training_effect?: number | null;
  training_effect_label?: string | null;
};

export type MyMarathonItem = {
  id: string;
  title: string;
  eventDate: string;
  dateLabel: string;
  region: string | null;
  location: string | null;
  distances: string[];
  status: string;
  ddayLabel: string | null;
  detailUrl: string | null;
};

type Props = {
  today: string;
  member: {
    name: string;
    crewRole: string;
    platformRole: string;
  };
  crew: { id: string; name: string; color: string };
  team: { name: string; color: string } | null;
  garmin: {
    connected: boolean;
    connectedAt: string | null;
    garminUserId: string | null;
    /** 최근 과거 가민 기록 불러오기(백필) 요청 상태 */
    backfill?: { status: string; message: string | null; requestedAt: string | null } | null;
    /** 원스텝에만 가민 연동된 회원이 동일인으로 확인돼 크루원에 자동 반영 중인 상태 */
    oneStepAutoLinked?: boolean;
  };
  /** 순토(Suunto Cloud API) 연동 상태 — configured=false 면 '준비 중 · 파트너 승인 후 활성화' 배지만 표시 */
  suunto?: {
    configured: boolean;
    connected: boolean;
    username: string | null;
    connectedAt: string | null;
  };
  /** 순토 OAuth 결과 배너 (/me?suunto=connected|disconnected|pending|error) */
  suuntoBanner?: { status: string; reason: string } | null;
  /** 코로스(COROS Open API) 연동 상태 — configured=false 면 '준비 중 · 파트너 승인 후 활성화' 배지만 표시 */
  coros?: {
    configured: boolean;
    connected: boolean;
    connectedAt: string | null;
  };
  /** 코로스 OAuth 결과 배너 (/me?coros=connected|disconnected|pending|error) */
  corosBanner?: { status: string; reason: string } | null;
  season: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    joined: boolean;
    phase: "scheduled" | "active" | "ended";
    startsAt: string | null;
    endsAt: string | null;
    rules: {
      allowedTypes: string[];
      minDistanceKm: number;
      dailyMaxKm: number | null;
      weekendBonusMultiplier: number;
    };
  } | null;
  summary: { totalKm: number; runCount: number; rank: number | null; memberCount: number };
  /**
   * 진행 중인 시즌(crew_seasons)이 없을 때 상단 3칸에 쓸 '이번 달' 지표 — crew_mileage_logs · monthKm 기준.
   *  · null/없음이면 기존처럼 시즌 기준 summary 를 보여 준다.
   */
  monthlySummary?: { monthKey: string; km: number; runCount: number; rank: number | null; memberCount: number } | null;
  records: MyRecord[];
  /** 내 러닝 기록 공개 여부 — true 공개(기본) / false 비공개(다른 크루원 프로필 카드에서 최근 러닝 기록 숨김) */
  recordsPublic?: boolean;
  /** 크루원 전용 뱃지 컬렉션(서버 실데이터 자동 판정) */
  badges?: MemberBadgeResult[];
  /** 이번 달 마일리지(집계 규칙 그대로) — 공유 카드 해금 진행률용 */
  monthKm?: number;
  /** 운영자(플랫폼 admin · 크루장) — 잠긴 해금 템플릿 미리보기 토글 */
  isAdmin?: boolean;
  banner: { status: string; reason: string; bf?: string; oneStepImported?: number | null } | null;
  /** VDOT 자동 산출 & 훈련 페이스 (최근 90일 가민 실제 러닝 기록 기반) */
  vdot: VdotTrainingSummary | null;
  /** 내가 참여 신청한 공용 마라톤 대회 */
  marathons: MyMarathonItem[];
  /** 대회 기록 (PB) 요약 */
  pb: {
    featuredPb: string;
    pb5k: string;
    pb10k: string;
    pbHalf: string;
    pbFull: string;
  };
  /** 무소속·승인 대기 — 기록/가민/수동입력 숨김 */
  crewless?: boolean;
  /**
   * 가민 과거 기록 불러오기(백필) UI 노출 스위치.
   *  · 기본 false — 연동 완료 화면은 컴팩트 카드 한 장만 보여 준다.
   *  · 가민 Enterprise Access 전환 후 환경변수 CREWHUB_GARMIN_BACKFILL_UI=1 로 다시 켤 수 있다.
   */
  garminBackfillEnabled?: boolean;
  /** 첫 화면에 열 탭 — "records" 는 /me?tab=logs 로 들어올 때 러닝 기록 카드를 바로 보여 준다(기본 "vdot") */
  initialTab?: "vdot" | "records" | "badges";
  /** MY CARD 3칸 링크(VDOT · 마일리지 · 내 뱃지)로 바로 들어온 포커스 모드 — 상단 요약·시계 카드 숨김 */
  focusMode?: boolean;
  /** from/returnTo 로 확정한 복귀 경로 — 있으면 ← 아이콘 버튼이 그곳으로 이동(없으면 safe router.back · fallback /me) */
  returnTo?: string | null;
  /** 👟 내 신발장 초기 데이터(SSR) — 신발 목록 · 누적 거리 · 수명 게이지 */
  initialShoeBoard?: ShoeBoard;
};

/** 내 훈련 러닝 기록 — 한 번에 펼쳐 보여 주는 개수 (이후 10개씩 '더 보기') */
const RECORDS_PAGE_SIZE = 10;

/** 가민 연동 안내 — 연동 전 기록은 Garmin 정책상 불러올 수 없다는 한 줄 (연동 설정 · 연동 완료 화면 공통) */
const GARMIN_SYNC_NOTE =
  "연동 이후 새로 뛴 러닝부터 자동 반영됩니다. (연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요)";

/**
 * /me — 순수 '내 기록' 화면
 * · 가민 연동 · VDOT 자동 산출 & 훈련 페이스 기준표 · 내 훈련 러닝 기록
 * · 내 참여 대회 · 대회 기록(PB)
 * (프로필·기본정보·계정·대표 PB·크루 나가기 등 계정 설정은 /account)
 */
export function MeView({
  today,
  member,
  crew,
  team,
  garmin,
  suunto = { configured: false, connected: false, username: null, connectedAt: null },
  suuntoBanner = null,
  coros = { configured: false, connected: false, connectedAt: null },
  corosBanner = null,
  season,
  summary,
  monthlySummary = null,
  records: allRecords,
  recordsPublic: initialRecordsPublic = true,
  badges = [],
  monthKm = 0,
  isAdmin = false,
  banner,
  vdot,
  marathons,
  pb,
  crewless = false,
  garminBackfillEnabled = false,
  initialTab = "vdot",
  focusMode = false,
  returnTo = null,
  initialShoeBoard = EMPTY_SHOE_BOARD,
}: Props) {
  const router = useRouter();
  const { m: i18n } = useI18n();
  const qa = i18n.meQuickActions;
  const meEmpty = i18n.meEmptyState;
  /** 상단 컴팩트 액션 바 [👟 신발장] 버튼이 소유하는 신발장 펼침 상태 */
  const [shoePanelOpen, setShoePanelOpen] = useState(false);
  // 2장 전환 카드(페이스표·VDOT 0 ↔ 러닝 기록 1) — /me?tab=logs#my-run-logs 로 들어오면 러닝 기록으로 바로 연다
  const [activeTab, setActiveTab] = useState<0 | 1>(initialTab === "records" ? 1 : 0);
  // MY CARD 3칸 링크(VDOT · 마일리지 · 내 뱃지)로 들어온 포커스 모드 — 목적 페이지만 상단에 깔끔하게
  //  · 본문 섹션 렌더 계획(plan)은 아래 records 필터 뒤에서 계산한다 — 무소속 · 0건 · 모든 tab/focus 조합에서 본문이 비지 않는다.
  const [watchOpen, setWatchOpen] = useState(false);
  // 진행 중인 시즌이 없으면 — 시즌(0) 대신 이번 달 실제 기록(crew_mileage_logs)을 상단 3칸에 보여 준다
  const monthScope = !season && monthlySummary ? monthlySummary : null;
  function onTabChange(next: 0 | 1) {
    setActiveTab(next);
    // 탭 전환을 URL 에도 반영(?tab=logs)해 새로고침해도 같은 탭이 열리게 한다
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (next === 1) url.searchParams.set("tab", "logs");
    else url.searchParams.delete("tab");
    url.hash = "";
    window.history.replaceState(null, "", url.toString());
  }
  // MY CARD 마일리지 클릭 → /me?tab=logs#my-run-logs : 러닝 기록 탭을 연 뒤 기록 섹션으로 부드럽게 스크롤
  useEffect(() => {
    function applyHash() {
      const h = window.location.hash.replace(/^#/, "");
      const wantsLogs = h === "my-run-logs" || new URLSearchParams(window.location.search).get("tab") === "logs";
      if (h === "my-run-logs") setActiveTab(1);
      if (!wantsLogs) return;
      window.setTimeout(() => {
        document.getElementById("my-run-logs")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    }
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);
  const [visibleCount, setVisibleCount] = useState(RECORDS_PAGE_SIZE);
  // 내 러닝 기록 공개 / 비공개 — 낙관적 즉시 반영(실패 시 롤백)
  const [recordsPublic, setRecordsPublic] = useState(initialRecordsPublic);
  /** 상단 1줄 안내 옆 ⓘ — 자세한 반영·공개 룰 펼침 (기본 닫힘) */
  const [rulesOpen, setRulesOpen] = useState(false);
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  async function onSetRecordsPublic(next: boolean) {
    if (visibilityBusy || next === recordsPublic) return;
    const prev = recordsPublic;
    setRecordsPublic(next);
    setVisibilityError(null);
    setVisibilityBusy(true);
    try {
      const res = await fetch("/api/me/records-visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordsPublic: next }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true || typeof data.recordsPublic !== "boolean") {
        throw new Error(typeof data.error === "string" ? data.error : "공개 설정을 저장하지 못했습니다.");
      }
      setRecordsPublic(data.recordsPublic);
    } catch (err) {
      setRecordsPublic(prev);
      setVisibilityError(err instanceof Error ? err.message : "공개 설정을 저장하지 못했습니다.");
    } finally {
      setVisibilityBusy(false);
    }
  }
  // 직접 입력 기록 삭제 — 서버 새로고침을 기다리지 않고 목록에서 즉시 제거(실패 시 롤백)
  const [deletedIds, setDeletedIds] = useState<Record<string, boolean>>({});
  const records = allRecords.filter((r) => !deletedIds[r.id]);

  // ── 본문 섹션 렌더 계획 — 무소속 · 시계 미연동 · 기록 0건 · 모든 tab/focus 조합에서 본문이 절대 비지 않는다 ──
  //  · 회귀 원인: 무소속 회원이 MY CARD 「마일리지」(/me?tab=logs&focus=1)로 들어오면 focusSection="records" 인데
  //    모든 본문 카드가 !crewless 안에 있어 헤더(← 러닝 기록)와 푸터 사이가 빈 화면이었다.
  //  · lib/me-sections.ts 가 섹션을 한곳에서 결정하고, scripts/me-empty-state.test.mjs 가 모든 조합을 전수 검증한다.
  const plan = planMeSections({
    crewless,
    focusMode,
    initialTab,
    recordsCount: records.length,
    badgesCount: badges.length,
  });
  const focusSection = plan.focusSection;

  // 👟 내 신발장 — 신발 목록·게이지 (SSR 초기값 → API 응답으로 실시간 갱신)
  //  · SSR 이 새 초기값(initialShoeBoard)을 내려주면(router.refresh 등) 로컬 변경은 자동으로 폐기되고 최신값을 쓴다.
  const [shoeBoardPatch, setShoeBoardPatch] = useState<{ forBase: ShoeBoard; board: ShoeBoard } | null>(null);
  const shoeBoard: ShoeBoard =
    shoeBoardPatch && shoeBoardPatch.forBase === initialShoeBoard ? shoeBoardPatch.board : initialShoeBoard;
  const setShoeBoard = useCallback(
    (next: ShoeBoard) => setShoeBoardPatch({ forBase: initialShoeBoard, board: next }),
    [initialShoeBoard],
  );
  // 기록 1건의 착용 신발 — 칩 탭 → 신발 탭 2번으로 즉시 변경 (양쪽 신발 게이지 실시간 재계산)
  const [recordShoeOverrides, setRecordShoeOverrides] = useState<Record<string, string | null>>({});
  const [openShoeMenuId, setOpenShoeMenuId] = useState<string | null>(null);
  const [shoeSavingId, setShoeSavingId] = useState<string | null>(null);
  const [recordShoeError, setRecordShoeError] = useState<string | null>(null);
  async function assignRecordShoe(logId: string, shoeId: string | null) {
    if (shoeSavingId) return;
    const hadOverride = Object.prototype.hasOwnProperty.call(recordShoeOverrides, logId);
    const prevValue = recordShoeOverrides[logId];
    setRecordShoeOverrides((o) => ({ ...o, [logId]: shoeId }));
    setOpenShoeMenuId(null);
    setShoeSavingId(logId);
    setRecordShoeError(null);
    try {
      const res = await fetch("/api/me/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: logId, shoeId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        tableReady?: boolean;
        shoes?: ShoeBoard["shoes"];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "신발을 바꾸지 못했어요.");
      if (Array.isArray(data.shoes)) {
        setShoeBoard({ tableReady: data.tableReady !== false, shoes: data.shoes });
      }
    } catch (err) {
      setRecordShoeOverrides((o) => {
        const next = { ...o };
        if (hadOverride) next[logId] = prevValue as string | null;
        else delete next[logId];
        return next;
      });
      setRecordShoeError(err instanceof Error ? err.message : "신발을 바꾸지 못했어요.");
    } finally {
      setShoeSavingId(null);
    }
  }
  const [date, setDate] = useState(today);
  const [distance, setDistance] = useState("");
  const [minutes, setMinutes] = useState("");
  const [category, setCategory] = useState<string>(ACTIVITY_CATEGORIES[0]);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [garminBusy, setGarminBusy] = useState(false);
  const [suuntoBusy, setSuuntoBusy] = useState(false);
  const [corosBusy, setCorosBusy] = useState(false);
  const [backfillBusy, setBackfillBusy] = useState(false);
  const [backfillResult, setBackfillResult] = useState<{ status: string; message?: string } | null>(null);
  // 공유 카드 스튜디오 — 열림 여부 + 선택한 기록 id (null 이면 가장 최근 기록)
  const [shareOpen, setShareOpen] = useState(false);
  const [shareRecordId, setShareRecordId] = useState<string | null>(null);
  const openShare = useCallback((id: string | null) => {
    setShareRecordId(id);
    setShareOpen(true);
  }, []);
  const closeShare = useCallback(() => setShareOpen(false), []);
  // 월 마일리지 공유 스튜디오 — 선택한 달(기본: 현재 KST 월) 기록을 원거리 100% 그대로 합산
  const [monthlyShareOpen, setMonthlyShareOpen] = useState(false);
  const openMonthlyShare = useCallback(() => setMonthlyShareOpen(true), []);
  const closeMonthlyShare = useCallback(() => setMonthlyShareOpen(false), []);
  const currentMonthKey = today.slice(0, 7);
  const monthlySharePreview = useMemo(
    () => buildMonthlyShare(records, currentMonthKey),
    [records, currentMonthKey],
  );
  const shareRecords: ShareRecord[] = useMemo(
    () => records.map((r) => buildShareRecord(r)),
    [records],
  );

  // 👟 상단 컴팩트 액션 바용 — 신발 켤레 수 · 기본 신발(이름·누적 km) 요약(버튼 aria-label · title)
  const activeShoeList = shoeBoard.shoes.filter((s) => s.status === "active");
  const shoeCount = activeShoeList.length > 0 ? activeShoeList.length : shoeBoard.shoes.length;
  const defaultShoe = activeShoeList.find((s) => s.isDefault) ?? activeShoeList[0] ?? shoeBoard.shoes[0] ?? null;
  const shoeAriaLabel = shoePanelOpen
    ? qa.shoeAriaOpen
    : shoeCount > 0
      ? formatMessage(qa.shoeAria, {
          n: shoeCount,
          defaultPart: defaultShoe
            ? formatMessage(qa.shoeDefaultPart, { name: defaultShoe.displayName, km: formatShoeKm(defaultShoe.totalKm) })
            : "",
        })
      : qa.shoeAriaEmpty;
  const monthlyShareAria = formatMessage(qa.monthlyAria, {
    km: monthlySharePreview.totalKmText,
    runs: monthlySharePreview.runCount,
    extra: monthlySharePreview.hasDuration
      ? formatMessage(qa.monthlyExtra, { duration: monthlySharePreview.durationText })
      : "",
  });

  // 투명 PNG 오버레이 스티커 공유 모달 — 기록 목록의 📸 버튼마다 그 기록으로 연다
  //  · 최근 러닝 카드의 [사진] = 사진에 붙이기(overlay) 모드로 1탭 진입 · [공유] = 투명 스티커(기본)
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerRecordId, setStickerRecordId] = useState<string | null>(null);
  const [stickerInitialMode, setStickerInitialMode] = useState<"sticker" | "overlay">("sticker");
  const openSticker = useCallback((id: string | null, mode: "sticker" | "overlay" = "sticker") => {
    setStickerRecordId(id);
    setStickerInitialMode(mode);
    setStickerOpen(true);
  }, []);
  const closeSticker = useCallback(() => setStickerOpen(false), []);
  const stickerRecord = useMemo(() => {
    const r = records.find((x) => x.id === stickerRecordId) ?? records[0];
    if (!r) return null;
    return buildStickerRecord({
      id: r.id,
      dateKey: String(r.activity_date ?? "").slice(0, 10),
      distanceKm: r.distance_km,
      durationSec: r.duration_seconds,
      avgHr: r.avg_hr ?? null,
      maxHr: r.max_hr ?? null,
      cadenceSpm: r.cadence_spm ?? null,
      caloriesKcal: r.calories_kcal ?? null,
      elevationGainM: r.elevation_gain_m ?? null,
      elevationLossM: r.elevation_loss_m ?? null,
      activityRaw: r.activity_type ?? "",
      source: r.source ?? null,
      laps: r.laps ?? [],
      routePoints: r.route_points ?? [],
    });
  }, [records, stickerRecordId]);

  // 개인 기록은 종목 구분 없이 모두 실제 거리 그대로 마일리지에 반영된다 (시즌 룰은 시즌 점수에만 적용)
  const allowedCategories = [...ACTIVITY_CATEGORIES];

  async function onSubmitRecord(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    setFormSuccess(null);
    try {
      const res = await fetch("/api/me/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          distanceKm: distance,
          durationMinutes: minutes,
          category,
          memo,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "등록하지 못했습니다.");
      }
      const log = data.log as CrewMileageLogRow;
      setFormSuccess(`기록 등록 완료 — +${formatKm2(log.distance_km)}km`);
      setDistance("");
      setMinutes("");
      setMemo("");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteRecord(id: string) {
    if (!window.confirm("이 직접 입력 기록을 삭제할까요?")) return;
    setDeletedIds((o) => ({ ...o, [id]: true }));
    try {
      const res = await fetch(`/api/me/records?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
    } catch {
      setDeletedIds((o) => {
        const next = { ...o };
        delete next[id];
        return next;
      });
    }
  }

  async function onLoadPastGarmin() {
    setBackfillBusy(true);
    setBackfillResult(null);
    try {
      const res = await fetch("/api/me/garmin/backfill", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      setBackfillResult({
        status: typeof data.status === "string" ? data.status : "error",
        message: typeof data.message === "string" ? data.message : undefined,
      });
      router.refresh();
    } catch {
      setBackfillResult({ status: "error" });
    } finally {
      setBackfillBusy(false);
    }
  }

  async function onDisconnectGarmin() {
    if (!window.confirm("크루원 가민 자동 연동을 해제할까요?\n(다른 서비스에 연결된 가민 연동은 그대로 유지됩니다.)")) {
      return;
    }
    setGarminBusy(true);
    try {
      await fetch("/api/me/garmin/disconnect", { method: "POST" });
      router.refresh();
    } finally {
      setGarminBusy(false);
    }
  }

  async function onDisconnectSuunto() {
    if (!window.confirm("크루원 순토 자동 연동을 해제할까요?\n(저장된 순토 연결이 삭제되고 이후 순토 기록은 자동 반영되지 않습니다.)")) {
      return;
    }
    setSuuntoBusy(true);
    try {
      await fetch("/api/me/suunto/disconnect", { method: "POST" });
      router.refresh();
    } finally {
      setSuuntoBusy(false);
    }
  }

  async function onDisconnectCoros() {
    if (!window.confirm("크루원 코로스 자동 연동을 해제할까요?\n(저장된 코로스 연결이 삭제되고 이후 코로스 기록은 자동 반영되지 않습니다.)")) {
      return;
    }
    setCorosBusy(true);
    try {
      await fetch("/api/me/coros/disconnect", { method: "POST" });
      router.refresh();
    } finally {
      setCorosBusy(false);
    }
  }

  const featuredKey = normalizeFeaturedPb(pb.featuredPb);
  const featuredVal = featuredPbValue(featuredKey, {
    pb5k: pb.pb5k,
    pb10k: pb.pb10k,
    pbHalf: pb.pbHalf,
    pbFull: pb.pbFull,
  });
  const otherPbs = FEATURED_PB_OPTIONS.filter((o) => o.id !== featuredKey).map((o) => ({
    key: o.id,
    label: o.label,
    value:
      o.id === "5k"
        ? pb.pb5k
        : o.id === "10k"
          ? pb.pb10k
          : o.id === "half"
            ? pb.pbHalf
            : pb.pbFull,
  }));
  const visibleRecords = records.slice(0, visibleCount);
  const remainingRecords = Math.max(0, records.length - visibleCount);
  const showRecordsPaging = records.length > RECORDS_PAGE_SIZE;

  // ── /me 상단 컴팩트 액션 바 — 세로 3줄(신발장 접힘 바 · 월 공유 배너 · 파일 올리기 바)을 가로 한 줄 3버튼으로 ──
  //  · [👟 신발장 {n}]  → 아래 신발장 패널 펼침/접힘 (기존 ShoeCloset 그대로)
  //  · [📅 월 공유]      → 기존 월 마일리지 공유 모달
  //  · [📁 파일 올리기]  → 기존 .fit/.gpx 파일 선택기 바로 열기 (진행·결과는 그리드 아래 전체 폭)
  const quickActionChip =
    "inline-flex h-[38px] w-full min-w-0 items-center justify-center gap-1 rounded-xl border px-2 text-[11.5px] leading-none font-extrabold tracking-tight whitespace-nowrap transition active:scale-[0.97]";
  const quickActionPlain =
    "border-sky-200 bg-gradient-to-b from-white to-sky-50/80 text-slate-800 shadow-[0_6px_14px_-12px_rgba(37,99,235,0.7)] hover:border-blue-300";
  const showShoeAction = shoeBoard.tableReady;
  // 기록이 0건이면 아래 빈 상태 카드가 [📁 .FIT / .GPX 파일 올리기] 보조 버튼을 제공하므로
  // 액션 바의 [파일 올리기] 칩은 중복해서 두지 않는다 (신발장 · 월 공유와 나란히 한 줄 유지)
  const showUploadChip = records.length > 0;
  const quickActionCols =
    showShoeAction && showUploadChip
      ? "grid-cols-3"
      : showShoeAction || showUploadChip
        ? "grid-cols-2"
        : "grid-cols-1";
  const quickActionsBar = (
    <div
      role="group"
      aria-label={qa.groupAria}
      data-testid="me-quick-actions"
      className={`mb-3 grid items-stretch gap-x-1.5 ${quickActionCols}`}
    >
      {showShoeAction ? (
        <button
          type="button"
          data-testid="shoe-collapsed-bar"
          aria-expanded={shoePanelOpen}
          aria-controls="shoe-closet-body"
          aria-label={shoeAriaLabel}
          title={shoeAriaLabel}
          onClick={() => setShoePanelOpen((v) => !v)}
          className={`${quickActionChip} ${
            shoePanelOpen
              ? "border-blue-400 bg-sky-50 text-blue-700 ring-1 ring-blue-200"
              : quickActionPlain
          }`}
        >
          <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
            👟
          </span>
          <span className="truncate">{qa.shoeLabel}</span>
          {shoeCount > 0 ? (
            <span
              data-testid="shoe-collapsed-count"
              className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-blue-700"
            >
              {shoeCount}
            </span>
          ) : null}
        </button>
      ) : null}
      <button
        type="button"
        data-testid="monthly-share-button"
        onClick={openMonthlyShare}
        aria-label={monthlyShareAria}
        title={qa.monthlyTitle}
        className={`${quickActionChip} border-transparent bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 text-white shadow-[0_8px_20px_-12px_rgba(37,99,235,0.9)] hover:brightness-105`}
      >
        <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
          📅
        </span>
        <span className="truncate">{qa.monthlyLabel}</span>
      </button>
      {showUploadChip ? (
        <ActivityFileUpload testId="activity-import" variant="chip" chipClassName={`${quickActionChip} ${quickActionPlain}`} />
      ) : null}
    </div>
  );

  // 시계 미연동 · 러닝 기록 0건 빈 상태 — 390px 깔끔한 단일 카드
  //  · ⌚ 아이콘 + 「아직 연동된 시계·러닝 기록이 없어요」 + [⌚ 시계 연동하기](기존 시계 연동 모달) + [📁 .FIT / .GPX 파일 올리기](기존 업로더)
  const watchEmptyCard = (
    <div
      data-testid="me-watch-empty"
      className="flex flex-col items-center rounded-2xl border border-dashed border-sky-200 bg-gradient-to-b from-sky-50/70 via-white to-white px-4 py-6 text-center"
    >
      <span
        aria-hidden="true"
        data-testid="me-watch-empty-icon"
        className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-[34px] leading-none shadow-[0_10px_24px_-14px_rgba(37,99,235,0.65)] ring-1 ring-sky-100"
      >
        ⌚
      </span>
      <p
        data-testid="me-watch-empty-title"
        className="mt-3 text-[14.5px] leading-snug font-extrabold tracking-tight text-slate-900"
      >
        {meEmpty.title}
      </p>
      <p
        data-testid="me-watch-empty-hint"
        className="mt-1 text-[11.5px] leading-relaxed font-medium text-slate-500"
      >
        {meEmpty.hint}
      </p>
      <button
        type="button"
        data-testid="me-watch-empty-connect"
        aria-haspopup="dialog"
        onClick={() => setWatchOpen(true)}
        className="mt-4 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 px-3 text-[13px] font-extrabold tracking-tight text-white shadow-[0_10px_22px_-12px_rgba(37,99,235,0.9)] transition hover:brightness-105 active:scale-[0.98]"
      >
        <span aria-hidden="true" className="text-[15px] leading-none">
          ⌚
        </span>
        <span className="truncate">{meEmpty.watchButton}</span>
      </button>
      <ActivityFileUpload
        testId="me-empty-activity-import"
        variant="cta"
        chipClassName="mt-2 inline-flex h-11 w-full min-w-0 items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] leading-none font-extrabold tracking-tight whitespace-nowrap text-slate-800 shadow-[0_6px_14px_-12px_rgba(37,99,235,0.7)] transition hover:border-blue-300 hover:bg-sky-50 active:scale-[0.98]"
      />
    </div>
  );

  const recordsCard = (
  <section id="my-run-logs" className="panel scroll-mt-32 p-5" data-testid="training-records-section">
    {/* 상단 컴팩트 액션 바 — [👟 신발장] [📅 월 공유] [📁 파일 올리기] 가로 한 줄 */}
    {quickActionsBar}
    {/* 신발장 펼침 패널 — [👟 신발장] 버튼으로 열고 닫는다 (내부 헤더의 '접기'도 동일) */}
    {showShoeAction && shoePanelOpen ? (
      <div className="mb-3" data-testid="shoe-closet-panel">
        <ShoeCloset
          board={shoeBoard}
          onBoardChange={setShoeBoard}
          expanded={shoePanelOpen}
          onExpandedChange={setShoePanelOpen}
          hideTrigger
        />
      </div>
    ) : null}
    <div className="mb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold text-slate-900">🏃 내 훈련 러닝 기록</h2>
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            role="group"
            aria-label="내 러닝 기록 공개 설정"
            data-testid="records-visibility-toggle"
            className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50/70 p-0.5"
          >
            <button
              type="button"
              data-testid="records-visibility-public"
              aria-pressed={recordsPublic}
              disabled={visibilityBusy}
              onClick={() => void onSetRecordsPublic(true)}
              className={`rounded-full px-2 py-1 text-[10.5px] font-extrabold transition-colors ${
                recordsPublic ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:text-blue-700"
              }`}
            >
              🌐 공개
            </button>
            <button
              type="button"
              data-testid="records-visibility-private"
              aria-pressed={!recordsPublic}
              disabled={visibilityBusy}
              onClick={() => void onSetRecordsPublic(false)}
              className={`rounded-full px-2 py-1 text-[10.5px] font-extrabold transition-colors ${
                !recordsPublic ? "bg-slate-700 text-white shadow-sm" : "text-slate-500 hover:text-blue-700"
              }`}
            >
              🔒 비공개
            </button>
          </div>
          <span
            data-testid="records-count"
            className="shrink-0 whitespace-nowrap rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-slate-600"
          >
            {records.length}개
          </span>
        </div>
      </div>
      <div className="mt-1 flex items-center gap-1.5" data-testid="records-hint-row">
        <p
          data-testid="records-visibility-hint"
          className={`min-w-0 flex-1 truncate text-[11px] leading-snug font-semibold ${
            recordsPublic ? "text-slate-500" : "text-slate-600"
          }`}
        >
          개인 100% 반영 · {recordsPublic ? "프로필 공개 중" : "나만 보기"}
        </p>
        <button
          type="button"
          data-testid="records-rules-toggle"
          aria-expanded={rulesOpen}
          aria-controls="records-rules-detail"
          aria-label="기록 반영·공개 안내 자세히 보기"
          title="기록 반영·공개 안내"
          onClick={() => setRulesOpen((v) => !v)}
          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-extrabold leading-none transition-colors ${
            rulesOpen
              ? "border-blue-300 bg-blue-50 text-blue-700"
              : "border-sky-200 bg-white text-slate-400 hover:border-blue-300 hover:text-blue-600"
          }`}
        >
          ⓘ
        </button>
      </div>
      {rulesOpen ? (
        <div
          id="records-rules-detail"
          data-testid="records-rules-detail"
          className="mt-1.5 space-y-1 rounded-xl border border-sky-100 bg-sky-50/60 px-2.5 py-2 text-[10.5px] leading-relaxed text-slate-600"
        >
          <p>
            실제 러닝 거리가 개인 마일리지에 그대로 반영됩니다. 일일 상한·주말 배수 등은 해당 룰이 설정된 시즌·챌린지 집계에만 별도 적용됩니다.
          </p>
          <p data-testid="records-visibility-detail" className="font-semibold text-slate-500">
            {recordsPublic
              ? "🌐 공개 중 — 다른 크루원이 내 프로필 카드에서 최근 러닝 기록을 볼 수 있어요."
              : "🔒 비공개 — 다른 크루원의 프로필 카드에서는 최근 러닝 기록이 보이지 않아요. 내 화면에서는 그대로 보입니다."}
          </p>
        </div>
      ) : null}
      {visibilityError && (
        <p data-testid="records-visibility-error" className="mt-1 text-[11px] font-bold text-rose-600">
          {visibilityError}
        </p>
      )}
      {recordShoeError && (
        <p data-testid="record-shoe-error" className="mt-1 text-[11px] font-bold text-rose-600">
          {recordShoeError}
        </p>
      )}
    </div>
    {/* 📅 월 마일리지 공유 · 📁 .FIT/.GPX 파일 올리기 → 카드 최상단 컴팩트 액션 바(가로 한 줄)로 이동 */}
    {plan.showWatchEmptyCard ? (
      watchEmptyCard
    ) : (
      <>
      {/* 최근 러닝 — 가민 커넥트 스타일 3장 카드(개요 · 랩타임 · 차트·통계) */}
      <div className="mb-4">
        <RunDetailCard records={records} onOpenSticker={openSticker} />
      </div>
      <ul className="divide-y divide-sky-100">
        {visibleRecords.map((log) => {
          const garminLog = log.source === "garmin";
          const suuntoLog = log.source === "suunto";
          const corosLog = log.source === "coros";
          const fileUploadLog = log.source === "file_upload";
          const effectiveShoeId = Object.prototype.hasOwnProperty.call(recordShoeOverrides, log.id)
            ? recordShoeOverrides[log.id]
            : (log.shoe_id ?? null);
          const wornShoe = effectiveShoeId ? (shoeBoard.shoes.find((s) => s.id === effectiveShoeId) ?? null) : null;
          const paceSec =
            log.duration_seconds && Number(log.distance_km) > 0
              ? Number(log.duration_seconds) / Number(log.distance_km)
              : null;
          const paceText =
            paceSec !== null
              ? `${Math.floor(paceSec / 60)}'${String(Math.round(paceSec % 60)).padStart(2, "0")}"/km`
              : null;
          return (
            <li key={log.id} className="py-3" data-testid="record-item">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-50 text-base">
                  {CATEGORY_EMOJI[log.activity_type as keyof typeof CATEGORY_EMOJI] ?? "🏃"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 text-[13px]">
                    <span className="font-bold whitespace-nowrap text-slate-900">{formatKoreanDate(log.activity_date)}</span>
                    <span className="text-[11px] text-slate-500">{categoryLabel(log.activity_type)}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        garminLog
                          ? "bg-emerald-50 text-emerald-700"
                          : suuntoLog
                            ? "bg-sky-100 text-sky-700"
                            : corosLog
                              ? "bg-orange-100 text-orange-700"
                              : fileUploadLog
                                ? "bg-indigo-50 text-indigo-700"
                                : "bg-amber-50 text-amber-600"
                      }`}
                    >
                      {garminLog ? "⌚ 가민" : suuntoLog ? "⌚ 순토" : corosLog ? "⌚ 코로스" : fileUploadLog ? "📁 파일 업로드" : "✍️ 직접 입력"}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                    {log.duration_seconds ? `${formatDuration(log.duration_seconds)}` : ""}
                    {paceText ? ` · ${paceText}` : ""}
                    {log.memo ? ` · ${log.memo}` : ""}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono text-[14px] font-bold text-blue-600">
                    +{formatKm2(log.distance_km)}km
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="record-share-button"
                  onClick={() => openShare(log.id)}
                  aria-label="공유 카드 만들기"
                  title="이 기록으로 공유 카드 만들기"
                  className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[10.5px] font-extrabold text-blue-600 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50"
                >
                  공유
                </button>
                <button
                  type="button"
                  data-testid="record-sticker-button"
                  onClick={() => openSticker(log.id)}
                  aria-label="이 기록을 투명 PNG 스티커로 공유"
                  title="투명 PNG 스티커로 공유"
                  className="shrink-0 rounded-lg border border-sky-200 bg-white px-1.5 py-1 text-[11px] leading-none text-blue-600 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50"
                >
                  📸
                </button>
                {(log.source === "manual" || log.source === "file_upload") && (
                  <button
                    type="button"
                    className="ml-1 shrink-0 rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-sky-50 hover:text-red-600"
                    onClick={() => onDeleteRecord(log.id)}
                    aria-label="기록 삭제"
                  >
                    삭제
                  </button>
                )}
              </div>
              {/* 착용 신발 칩 — 한 줄 전체를 써서 길게 표시 (탭 → 신발 탭 2번 전환) */}
              {shoeBoard.shoes.length > 0 ? (
                <div data-testid="record-shoe-row" className="mt-1.5 pl-[48px]">
                  <button
                    type="button"
                    data-testid="record-shoe-chip"
                    data-shoe-id={effectiveShoeId ?? ""}
                    aria-expanded={openShoeMenuId === log.id}
                    disabled={shoeSavingId === log.id}
                    onClick={() => setOpenShoeMenuId((cur) => (cur === log.id ? null : log.id))}
                    title="착용한 신발 바꾸기"
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50 disabled:opacity-60"
                  >
                    <span className="truncate">👟 {wornShoe ? wornShoe.displayName : "신발 선택"}</span>
                    <span className="shrink-0 text-[9px] text-slate-400" aria-hidden="true">
                      ▾
                    </span>
                  </button>
                  {openShoeMenuId === log.id ? (
                    <div
                      data-testid="record-shoe-menu"
                      className="mt-1.5 flex flex-wrap gap-1 rounded-xl border border-sky-100 bg-sky-50/70 p-1.5"
                    >
                      {shoeBoard.shoes.map((s) => {
                        const active = s.id === effectiveShoeId;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            data-testid={`record-shoe-option-${s.id}`}
                            disabled={shoeSavingId === log.id}
                            onClick={() => void assignRecordShoe(log.id, s.id)}
                            className={`max-w-full truncate rounded-full px-2.5 py-1 text-[11px] font-extrabold transition-colors disabled:opacity-60 ${
                              active
                                ? "bg-blue-600 text-white"
                                : "border border-sky-200 bg-white text-slate-700 hover:border-blue-300"
                            }`}
                          >
                            {s.displayName}
                            {s.status !== "active" ? " (은퇴)" : ""}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        data-testid="record-shoe-option-none"
                        disabled={shoeSavingId === log.id}
                        onClick={() => void assignRecordShoe(log.id, null)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold transition-colors disabled:opacity-60 ${
                          effectiveShoeId === null
                            ? "bg-slate-700 text-white"
                            : "border border-sky-200 bg-white text-slate-600 hover:border-blue-300"
                        }`}
                      >
                        없음(미지정)
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {showRecordsPaging && (
        <div className="mt-3 flex justify-center" data-testid="records-paging">
          {remainingRecords > 0 ? (
            <button
              type="button"
              data-testid="records-more-button"
              onClick={() => setVisibleCount((count) => count + RECORDS_PAGE_SIZE)}
              className="w-full rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-2.5 text-[12.5px] font-bold text-blue-700 transition-colors hover:bg-sky-100"
            >
              {remainingRecords > RECORDS_PAGE_SIZE
                ? `더 보기 (+${RECORDS_PAGE_SIZE}개 · 남은 ${remainingRecords}개)`
                : `더 보기 (+${remainingRecords}개)`}
            </button>
          ) : (
            <button
              type="button"
              data-testid="records-collapse-button"
              onClick={() => setVisibleCount(RECORDS_PAGE_SIZE)}
              className="px-3 py-1.5 text-[11.5px] font-bold text-slate-500 hover:text-blue-600"
            >
              접기 (10개만 보기)
            </button>
          )}
        </div>
      )}
      </>
    )}
  </section>
  );

  // 가민 · 순토 · 코로스 시계 연동 섹션 — 일반 화면과 VDOT 내부 '시계 연동' 모달에서 같은 JSX 재사용
  const garminAutoLinked = !garmin.connected && Boolean(garmin.oneStepAutoLinked);
  const watchSections = (
    <>
          {/* 가민 연동 */}
          {garmin.connected && !garminBackfillEnabled ? (
            /* 연동 완료 — 컴팩트 카드 한 장 (긴 설명·과거 기록 불러오기·제한 안내는 기본 숨김) */
            <section
              className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3"
              data-testid="garmin-section"
              data-garmin-state="connected"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 text-[13.5px] font-extrabold text-slate-900">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
                    aria-hidden="true"
                  />
                  <span className="whitespace-nowrap">가민 연동 중</span>
                </div>
                <button
                  type="button"
                  data-testid="garmin-disconnect-button"
                  className="btn-danger shrink-0 !px-3 !py-1.5 !text-[12px]"
                  onClick={onDisconnectGarmin}
                  disabled={garminBusy}
                >
                  {garminBusy ? "해제 중…" : "연동 해제"}
                </button>
              </div>
              <p className="mt-1 whitespace-nowrap text-[11px] leading-snug text-slate-500">
                연결 {garmin.connectedAt ? formatKoreanDate(isoToKstDateKey(garmin.connectedAt)) : "-"} · 러닝 자동 반영 중
              </p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-slate-400" data-testid="garmin-policy-note">
                {GARMIN_SYNC_NOTE}
              </p>
            </section>
          ) : (
          <section className="panel p-5" data-testid="garmin-section">
            <h2 className="text-[15px] font-extrabold text-slate-900">⌚ 가민 자동 연동</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
              가민 커넥트 시계에 저장한 러닝이 {crewless ? "" : <><b className="text-slate-800">크루원 룰</b>에 맞춰 </>}자동으로
              인증됩니다. <b className="text-slate-800">가민 러닝(야외·트레드밀·트레일·트랙)은 모두 월간 마일리지에</b>{" "}
              반영되고, <b className="text-slate-800">훈련 추천(VDOT)은 최근 90일 가민 러닝 기록</b>을 분석합니다.
            </p>

            <div
              className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                garmin.connected || garminAutoLinked ? "border-emerald-200 bg-emerald-50" : "border-sky-200 bg-sky-50"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-full ${
                      garmin.connected || garminAutoLinked ? "bg-emerald-500" : "bg-slate-500"
                    }`}
                  />
                  {garmin.connected
                    ? "가민 자동 연동 중"
                    : garminAutoLinked
                      ? "원스텝 가민 자동 반영 중"
                      : "가민 연동 안 됨"}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-slate-500">
                  {garmin.connected
                    ? `연결 ${garmin.connectedAt ? formatKoreanDate(isoToKstDateKey(garmin.connectedAt)) : ""} · 러닝 자동 반영 중 · ID ${garmin.garminUserId?.slice(0, 8)}…`
                    : garminAutoLinked
                      ? "원스텝에 연동된 가민 계정과 동일인으로 확인되어 새 러닝이 자동 반영됩니다."
                      : "가민 커넥트 OAuth 승인만 하면 자동으로 연결됩니다."}
                </div>
              </div>
              {garmin.connected ? (
                <button
                  type="button"
                  className="btn-danger shrink-0 !px-3 !py-2 !text-[12px]"
                  onClick={onDisconnectGarmin}
                  disabled={garminBusy}
                >
                  {garminBusy ? "해제 중…" : "가민 연동 해제"}
                </button>
              ) : (
                <a href="/api/me/garmin/start" className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12px]">
                  가민 자동 연동
                </a>
              )}
            </div>

            <p className="mt-2 text-[10.5px] leading-snug text-slate-400" data-testid="garmin-policy-note">
              {GARMIN_SYNC_NOTE}
            </p>
            {!garmin.connected && (
              <p className="mt-0.5 text-[10.5px] leading-snug text-slate-400" data-testid="garmin-auto-link-note">
                {garminAutoLinked
                  ? "💡 원스텝에만 가민을 연동했어도 크루원에 자동 반영됩니다. 크루원에서 한 번 더 연결하면 연동 상태가 '가민 연동 중'으로 표시됩니다."
                  : "💡 원스텝에서 이미 가민을 연동했어도 이름·전화번호(또는 이메일)가 같으면 크루원에 자동 반영됩니다."}
              </p>
            )}

            {garmin.connected && garminBackfillEnabled && (
              <>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-extrabold text-slate-800">⌚ 과거 가민 기록 불러오기</div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                      최근 90일 가민 활동을 가민 서버에 요청해 VDOT·훈련 러닝 기록에 반영합니다. 불러온 기록도 종목·최소 거리
                      룰을 통과하면 월간 마일리지에 반영됩니다.
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="garmin-backfill-button"
                    className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12px]"
                    onClick={onLoadPastGarmin}
                    disabled={backfillBusy}
                  >
                    {backfillBusy ? "가민에 요청 중…" : "과거 가민 기록 불러오기"}
                  </button>
                </div>
                {(() => {
                  const info = garminBackfillStatusInfo(backfillResult?.status ?? garmin.backfill?.status);
                  if (!info) return null;
                  return (
                    <div
                      data-testid="garmin-backfill-status"
                      className={`mt-2 rounded-xl border px-3.5 py-2.5 text-[11.5px] leading-relaxed ${GARMIN_BACKFILL_TONE_CLASS[info.tone]}`}
                    >
                      <b className="font-extrabold">{info.title}</b>
                      <div className="mt-0.5">{backfillResult?.message || info.description}</div>
                    </div>
                  );
                })()}
              </>
            )}
          </section>
          )}

          {/* 순토(Suunto Cloud API) 연동 — 파트너 승인 전에는 컴팩트 준비 배지만, 키 설정 후 연동/해제 활성화 */}
          {suunto.configured ? (
            suunto.connected ? (
              <section
                className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3"
                data-testid="suunto-section"
                data-suunto-state="connected"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-[13.5px] font-extrabold text-slate-900">
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" aria-hidden="true" />
                    <span className="whitespace-nowrap">순토 연동 중</span>
                    {suunto.username ? (
                      <span className="truncate text-[11px] font-semibold text-slate-500">@{suunto.username}</span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    data-testid="suunto-disconnect-button"
                    className="btn-danger shrink-0 !px-3 !py-1.5 !text-[12px]"
                    onClick={onDisconnectSuunto}
                    disabled={suuntoBusy}
                  >
                    {suuntoBusy ? "해제 중…" : "연동 해제"}
                  </button>
                </div>
                <p className="mt-1 whitespace-nowrap text-[11px] leading-snug text-slate-500">
                  연결 {suunto.connectedAt ? formatKoreanDate(isoToKstDateKey(suunto.connectedAt)) : "-"} · 러닝 자동 반영 중
                </p>
              </section>
            ) : (
              <section className="panel p-5" data-testid="suunto-section" data-suunto-state="disconnected">
                <h2 className="text-[15px] font-extrabold text-slate-900">⌚ 순토 자동 연동</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                  순토 앱에 저장한 러닝이 <b className="text-slate-800">크루원 룰</b>에 맞춰 자동으로
                  인증됩니다. 순토 러닝(야외·트레드밀·트레일·트랙)은 모두 월간 마일리지에 반영됩니다.
                </p>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                      <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
                      순토 연동 안 됨
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      순토 앱 OAuth 승인만 하면 자동으로 연결됩니다.
                    </div>
                  </div>
                  <a
                    href="/api/me/suunto/start"
                    data-testid="suunto-connect-button"
                    className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12px]"
                  >
                    순토 연동하기
                  </a>
                </div>
              </section>
            )
          ) : (
            <section
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-sky-100 bg-white px-4 py-3"
              data-testid="suunto-section"
              data-suunto-state="pending"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-[13.5px] font-extrabold text-slate-900">⌚ 순토 연동</span>
                <span className="inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-sky-700">
                  순토 자동 연동 준비 중 · 파트너 승인 후 활성화
                </span>
              </div>
              <span className="text-[11px] leading-snug text-slate-500">
                파트너 승인이 완료되면 여기에서 바로 연동할 수 있어요.
              </span>
            </section>
          )}

          {/* 코로스(COROS Open API) 연동 — 순토 카드 바로 아래. 파트너 승인 전에는 컴팩트 준비 배지만, 키 설정 후 연동/해제 활성화 */}
          {coros.configured ? (
            coros.connected ? (
              <section
                className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3"
                data-testid="coros-section"
                data-coros-state="connected"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-[13.5px] font-extrabold text-slate-900">
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500" aria-hidden="true" />
                    <span className="whitespace-nowrap">코로스 연동 중</span>
                  </div>
                  <button
                    type="button"
                    data-testid="coros-disconnect-button"
                    className="btn-danger shrink-0 !px-3 !py-1.5 !text-[12px]"
                    onClick={onDisconnectCoros}
                    disabled={corosBusy}
                  >
                    {corosBusy ? "해제 중…" : "연동 해제"}
                  </button>
                </div>
                <p className="mt-1 whitespace-nowrap text-[11px] leading-snug text-slate-500">
                  연결 {coros.connectedAt ? formatKoreanDate(isoToKstDateKey(coros.connectedAt)) : "-"} · 러닝 자동 반영 중
                </p>
              </section>
            ) : (
              <section className="panel p-5" data-testid="coros-section" data-coros-state="disconnected">
                <h2 className="text-[15px] font-extrabold text-slate-900">⌚ 코로스 자동 연동</h2>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                  코로스 앱에 저장한 러닝이 <b className="text-slate-800">크루원 룰</b>에 맞춰 자동으로
                  인증됩니다. 코로스 러닝(야외·트레드밀·트레일·트랙)은 모두 월간 마일리지에 반영됩니다.
                </p>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[13px] font-bold text-slate-900">
                      <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
                      코로스 연동 안 됨
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      코로스 앱 OAuth 승인만 하면 자동으로 연결됩니다.
                    </div>
                  </div>
                  <a
                    href="/api/me/coros/start"
                    data-testid="coros-connect-button"
                    className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12px]"
                  >
                    코로스 연동하기
                  </a>
                </div>
              </section>
            )
          ) : (
            <section
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-orange-100 bg-white px-4 py-3"
              data-testid="coros-section"
              data-coros-state="pending"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-[13.5px] font-extrabold text-slate-900">⌚ 코로스 연동</span>
                <span className="inline-flex items-center rounded-full bg-orange-50 px-2 py-0.5 text-[10.5px] font-extrabold whitespace-nowrap text-orange-700">
                  코로스 자동 연동 준비 중 · 파트너 승인 후 활성화
                </span>
              </div>
              <span className="text-[11px] leading-snug text-slate-500">
                파트너 승인이 완료되면 여기에서 바로 연동할 수 있어요.
              </span>
            </section>
          )}
    </>
  );

  // VDOT 카드 — 슬라이더(일반 화면)와 포커스 모드(/me?tab=vdot&focus=1)에서 같은 JSX 재사용
  const vdotCardNode = (
          <section className="panel p-5" data-testid="vdot-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-extrabold text-slate-900">
                VDOT 자동 산출 · 나의 훈련 페이스 기준표
              </h2>
              {/* VDOT 이 이미 계산돼 파란 카드가 보일 때만 상단 [⌚ 시계 연동] 유지 — 미연동 점선 안내박스의 버튼과 중복 제거 */}
              {vdot ? (
                <button
                  type="button"
                  data-testid="vdot-watch-button"
                  aria-haspopup="dialog"
                  onClick={() => setWatchOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11.5px] font-extrabold whitespace-nowrap text-blue-700 transition-colors hover:border-blue-300 hover:bg-sky-100"
                >
                  ⌚ 시계 연동
                </button>
              ) : null}
            </div>

            {!vdot ? (
              <div className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-6 text-center" data-testid="vdot-empty">
                <p className="text-[13px] font-bold text-slate-700">
                  시계를 연동하고 최근 러닝을 기록하면 현재 실력 기준 VDOT와 훈련 페이스가 자동 계산됩니다.
                </p>
                <p className="mt-1 text-[12px] text-slate-500">
                  최근 90일 이내 3km 이상의 러닝 기록(야외 우선, 야외 기록이 1~2건뿐이면 트레드밀도 함께 포함)을 기준으로 산출하며,
                  입력한 PB는 VDOT 계산과 별도로 ‘PB 기준’ 예상 기록으로 함께 보여 줍니다.
                </p>
                {!garmin.connected && !suunto.connected && !coros.connected ? (
                  <button
                    type="button"
                    data-testid="vdot-watch-connect-button"
                    aria-haspopup="dialog"
                    onClick={() => setWatchOpen(true)}
                    className="btn-primary mt-3 !py-2 !text-[12px]"
                  >
                    ⌚ 시계 연동하기
                  </button>
                ) : (
                  <p className="mt-2 text-[11.5px] font-semibold text-emerald-700">
                    시계 연동은 되어 있습니다. 3km 이상 러닝을 기록하면 자동으로 표시됩니다.
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="mt-3 flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 px-4 py-4 text-white shadow-[0_14px_30px_-18px_rgba(37,99,235,0.75)] sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-[11px] font-extrabold tracking-wide text-blue-50">
                      시계 러닝 기록 자동 산출 · {vdot.level}
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span data-testid="vdot-value" className="font-mono text-[34px] leading-none font-extrabold tracking-tight">
                        {vdot.vdotLabel}
                      </span>
                      <span className="text-[12px] font-extrabold text-blue-50">VDOT</span>
                    </div>
                    <p className="mt-1 text-[11.5px] font-semibold text-blue-50/90">{vdot.levelHint}</p>
                  </div>
                  <div className="rounded-xl bg-white/15 px-3 py-2 text-[11px] leading-relaxed text-white sm:max-w-[60%]">
                    <b className="font-extrabold">VDOT</b>는 잭 다니엘스 코치가 고안한 러닝 체력·효율 지표예요.
                    수치가 높을수록 현재 기록이 빠르고, 내 수준에 맞는 권장 훈련 페이스(E·M·T·I·R)를 바로 계산해 줍니다.
                  </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full border-separate border-spacing-y-1.5 text-left sm:min-w-[340px]">
                    <thead>
                      <tr className="text-[10.5px] font-bold text-slate-500">
                        <th className="px-1.5 py-1 whitespace-nowrap sm:px-2">존</th>
                        <th className="px-1.5 py-1 whitespace-nowrap sm:px-2">목적</th>
                        <th className="hidden px-2 py-1 whitespace-nowrap sm:table-cell">훈련 강도</th>
                        <th className="px-1.5 py-1 text-right whitespace-nowrap sm:px-2">권장 페이스 (/km)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vdot.zones.map((z) => (
                        <tr
                          key={z.key}
                          data-testid={`vdot-zone-${z.key}`}
                          className="rounded-xl bg-sky-50/60 text-[12px]"
                        >
                          <td className="rounded-l-xl px-1.5 py-2.5 whitespace-nowrap sm:px-2">
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-[12px] font-extrabold text-white">
                              {z.key}
                            </span>
                            <span className="ml-1.5 hidden text-[11px] font-bold text-slate-600 sm:inline">{z.name}</span>
                          </td>
                          <td className="px-1.5 py-2.5 sm:px-2">
                            <div className="font-bold text-slate-800">{z.purpose}</div>
                            <div className="text-[10.5px] text-slate-500">{z.detail}</div>
                          </td>
                          <td className="hidden px-2 py-2.5 text-slate-700 sm:table-cell">{z.key}</td>
                          <td className="rounded-r-xl px-1.5 py-2.5 text-right font-mono text-[11px] font-extrabold whitespace-nowrap text-blue-700 sm:px-2 sm:text-[12px]">
                            {z.fastPace} ~ {z.slowPace}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-3">
                    <div className="text-[12px] font-extrabold text-slate-800">📅 주간 추천 훈련</div>
                    <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-slate-700">
                      {vdot.weeklyTips.map((tip) => (
                        <li key={tip} className="flex gap-1.5">
                          <span className="text-blue-500">•</span>
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl border border-sky-100 bg-white px-3.5 py-3">
                    <div className="text-[12px] font-extrabold text-slate-800">🏁 VDOT 예상 기록</div>
                    <ul className="mt-2 space-y-1.5 text-[11.5px] text-slate-700">
                      {vdot.predictions.map((p) => (
                        <li key={p.key} className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-600">{p.label}</span>
                          <span className="font-mono font-extrabold text-blue-700">{p.time}</span>
                          <span className="font-mono text-[10.5px] text-slate-500">{p.pace}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500">
                  VDOT는 잭 대니얼스(J. Daniels) 공식을 사용합니다. 최근 90일 이내 3km 이상 야외 러닝(5km 이상
                  우선)을 먼저 사용하고, 없으면 최근 90일 1.5km 이상(실외 우선→트레드밀 포함), 그것도 없으면 전체 기간
                  1km 이상 기록을 ‘보유 시계 기록 기반 참고치’로 활용합니다. 수기 입력 PB는 사용하지 않습니다.
                  컨디션·지형·고도에 따라 조정해 주세요.
                  컨디션·지형·고도에 따라 조정해 주세요.
                </p>
              </>
            )}
          </section>
  );

  return (
    <div className="space-y-5" data-testid="me-view">
      {focusSection !== null ? (
        <div className="flex items-center justify-between gap-2" data-testid="me-focus-bar">
          {/* ← 아이콘 전용 원형 버튼 — 누른 곳(MY CARD → /home · /account)으로 바로 복귀, 없으면 safe router.back() · fallback /me */}
          <BackButton href={returnTo} fallbackHref="/me" testId="me-focus-back" />
          <span className="text-[11px] font-bold text-slate-400">
            {focusSection === "vdot" ? "VDOT · 훈련 페이스" : focusSection === "records" ? "러닝 기록" : "내 뱃지"}
          </span>
        </div>
      ) : null}

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-[13px] font-semibold ${
            banner.status === "connected"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : banner.status === "disconnected"
                ? "border-sky-200 bg-sky-50 text-slate-800"
                : "border-red-200 bg-red-50 text-red-600"
          }`}
        >
          {banner.status === "connected" ? (
            <>
              {garminBackfillEnabled && banner.bf && banner.bf !== "accepted"
                ? `⌚ 가민 자동 연동이 완료되었습니다. 이제 가민 시계에 저장한 러닝이 룰에 맞춰 자동으로 올라갑니다. 최근 90일 과거 기록 불러오기: ${garminBackfillStatusInfo(banner.bf)?.title ?? banner.bf}`
                : "⌚ 가민 자동 연동이 완료되었습니다. 이제 가민 시계에 저장한 러닝이 룰에 맞춰 자동으로 올라갑니다."}
              {banner.oneStepImported && banner.oneStepImported > 0
                ? ` · 원스텝에 쌓여 있던 가민 기록 ${banner.oneStepImported}건도 함께 가져왔어요.`
                : null}
              <span className="mt-0.5 block text-[11px] font-medium text-emerald-600/80" data-testid="garmin-policy-note">
                {GARMIN_SYNC_NOTE}
              </span>
            </>
          ) : banner.status === "disconnected" ? (
            "가민 자동 연동을 해제했습니다."
          ) : (
            `가민 연동에 문제가 있었습니다${banner.reason ? ` (${banner.reason})` : ""}. 다시 시도해 주세요.`
          )}
        </div>
      )}

      {suuntoBanner && (
        <div
          data-testid="suunto-banner"
          className={`rounded-xl border px-4 py-3 text-[13px] font-semibold ${
            suuntoBanner.status === "connected"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : suuntoBanner.status === "disconnected" || suuntoBanner.status === "pending"
                ? "border-sky-200 bg-sky-50 text-slate-800"
                : "border-red-200 bg-red-50 text-red-600"
          }`}
        >
          {suuntoBanner.status === "connected"
            ? "⌚ 순토 자동 연동이 완료되었습니다. 이제 순토 시계에 저장한 러닝이 룰에 맞춰 자동으로 올라갑니다."
            : suuntoBanner.status === "disconnected"
              ? "순토 자동 연동을 해제했습니다."
              : suuntoBanner.status === "pending"
                ? "순토 자동 연동은 순토 파트너 승인 후 활성화됩니다."
                : `순토 연동에 문제가 있었습니다${suuntoBanner.reason ? ` (${suuntoBanner.reason})` : ""}. 다시 시도해 주세요.`}
        </div>
      )}

      {corosBanner && (
        <div
          data-testid="coros-banner"
          className={`rounded-xl border px-4 py-3 text-[13px] font-semibold ${
            corosBanner.status === "connected"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : corosBanner.status === "disconnected" || corosBanner.status === "pending"
                ? "border-orange-200 bg-orange-50 text-slate-800"
                : "border-red-200 bg-red-50 text-red-600"
          }`}
        >
          {corosBanner.status === "connected"
            ? "⌚ 코로스 자동 연동이 완료되었습니다. 이제 코로스 시계에 저장한 러닝이 룰에 맞춰 자동으로 올라갑니다."
            : corosBanner.status === "disconnected"
              ? "코로스 자동 연동을 해제했습니다."
              : corosBanner.status === "pending"
                ? "코로스 자동 연동은 코로스 파트너 승인 후 활성화됩니다."
                : `코로스 연동에 문제가 있었습니다${corosBanner.reason ? ` (${corosBanner.reason})` : ""}. 다시 시도해 주세요.`}
        </div>
      )}

      {/* 내 기록 요약 — 크루원 일반 화면(plan.showSummary)에서만 */}
      {plan.showSummary ? (
      <section className="panel relative overflow-hidden p-5 sm:p-6" data-testid="me-summary">
        <div className="absolute inset-x-0 top-0 h-1.5" style={{ background: crew.color }} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span
                className="rounded-full px-2.5 py-1"
                style={{ background: `${crew.color}22`, color: crew.color }}
              >
                {crew.name}
              </span>
              {team && (
                <span
                  className="rounded-full px-2.5 py-1"
                  style={{ background: `${team.color}22`, color: team.color }}
                >
                  {team.name}
                </span>
              )}
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">🏃 내 기록</span>
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
              {member.name}
            </h1>
            <p className="mt-1 text-[12px] text-slate-500" data-testid="me-summary-scope">
              {crewless
                ? `무소속 · 개인 기록 기준${monthScope ? ` · ${monthLabelKo(monthScope.monthKey)}` : ""}`
                : season
                  ? season.name
                  : monthScope
                    ? `진행 중인 시즌 없음 · ${monthLabelKo(monthScope.monthKey)} 기록 기준`
                    : "진행 중인 시즌 없음"}
            </p>
            {crewless ? (
              <p className="mt-1 text-[11px] leading-snug text-slate-400" data-testid="me-crewless-rank-hint">
                크루에 가입하면 크루 랭킹에 참여할 수 있어요. 지금 기록은 내 개인 기록에 그대로 쌓입니다.
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Link href="/account" className="inline-flex text-[11.5px] font-bold text-blue-600 hover:underline">
                ⚙️ 프로필 · 기본정보 · PB 수정 →
              </Link>
              {shareRecords.length > 0 && (
                <button
                  type="button"
                  data-testid="open-share-studio-quick"
                  onClick={() => openShare(shareRecords[0].id)}
                  title="가장 최근 러닝 기록으로 공유 카드 만들기"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 px-3 py-2 text-[11.5px] font-extrabold text-white shadow-[0_8px_20px_-10px_rgba(37,99,235,0.85)] transition hover:brightness-105 active:scale-95"
                >
                  🎨 오늘 러닝 공유 카드
                </button>
              )}
              {records.length > 0 && (
                <button
                  type="button"
                  data-testid="open-monthly-share-quick"
                  onClick={openMonthlyShare}
                  title="이번 달 기록으로 월 마일리지 카드 만들기"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-2 text-[11.5px] font-extrabold text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-sky-50 active:scale-95"
                >
                  📅 월 마일리지 공유
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3" data-testid={monthScope ? "me-summary-monthly" : "me-summary-season"}>
            <div className="panel-soft px-3 py-3 text-center">
              <div className="text-[10px] font-semibold text-slate-500">{monthScope ? "이번 달 마일리지" : "이번 시즌"}</div>
              <div className="mt-0.5 text-xl font-extrabold text-blue-600">
                {formatKm(monthScope ? monthScope.km : summary.totalKm)}
              </div>
              <div className="text-[10px] text-slate-500">{monthScope ? `km · ${monthLabelKo(monthScope.monthKey)}` : "km"}</div>
            </div>
            <div className="panel-soft px-3 py-3 text-center">
              <div className="text-[10px] font-semibold text-slate-500">{monthScope ? "이번 달 기록" : "기록"}</div>
              <div className="mt-0.5 text-xl font-extrabold text-slate-900">
                {monthScope ? monthScope.runCount : summary.runCount}
              </div>
              <div className="text-[10px] text-slate-500">회</div>
            </div>
            {crewless ? (
              <div className="panel-soft px-3 py-3 text-center" data-testid="me-summary-total">
                <div className="text-[10px] font-semibold text-slate-500">누적 거리</div>
                <div className="mt-0.5 text-xl font-extrabold text-slate-900">{formatKm(summary.totalKm)}</div>
                <div className="text-[10px] text-slate-500">km · {summary.runCount}회</div>
              </div>
            ) : (
              <div className="panel-soft px-3 py-3 text-center">
                <div className="text-[10px] font-semibold text-slate-500">{monthScope ? "크루 월간 순위" : "크루 내 순위"}</div>
                <div className="mt-0.5 text-xl font-extrabold text-slate-900">
                  {monthScope
                    ? monthScope.rank
                      ? `${monthScope.rank}위`
                      : "-"
                    : summary.rank
                      ? `${summary.rank}위`
                      : "-"}
                </div>
                <div className="text-[10px] text-slate-500">/{monthScope ? monthScope.memberCount : summary.memberCount}명</div>
              </div>
            )}
          </div>
        </div>

        {/* 대회 기록 (PB) */}
        <div className="mt-4 border-t border-slate-100 pt-4" data-testid="me-summary-pb">
          <div className="text-[12px] font-extrabold text-slate-700">🏅 대회 기록 (PB)</div>
          <div
            data-testid="pb-records"
            className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 px-4 py-3 text-white"
          >
            <span className="text-[11px] font-extrabold text-blue-50">
              🏅 대표 PB · {featuredPbLabel(featuredKey).toUpperCase()}
            </span>
            <span className="ml-auto font-mono text-[22px] leading-none font-extrabold">
              {featuredVal ?? "-"}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {otherPbs.map((p) => (
              <div key={p.key} className="panel-soft px-2 py-2.5 text-center">
                <div className="text-[10px] font-bold text-slate-500">PB {p.label}</div>
                <div className="mt-0.5 truncate text-[13px] font-extrabold text-blue-600">{p.value || "-"}</div>
              </div>
            ))}
          </div>
        </div>

        {/* 내 참여 신청한 대회 */}
        <div className="mt-4 border-t border-slate-100 pt-4" data-testid="me-summary-marathons">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="text-[12px] font-extrabold text-slate-700">🏆 내 참여 신청한 대회</div>
            <Link href="/lounge?tab=marathon" className="whitespace-nowrap text-[11px] font-bold text-blue-600 hover:underline">
              광장 대회 일정에서 더 보기 →
            </Link>
          </div>
          {marathons.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3.5 py-3 text-center text-[12px] text-slate-500">
              아직 참여 신청한 대회가 없어요.{" "}
              <Link href="/lounge?tab=marathon" className="font-bold text-blue-600 hover:underline">
                광장 대회 일정
              </Link>
              에서 참여할 대회를 골라 보세요.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {marathons.map((m) => (
                <li
                  key={m.id}
                  data-testid="my-marathon-item"
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/50 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-extrabold text-slate-900">{m.title}</span>
                      {m.status === "past" ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                          지난 대회
                        </span>
                      ) : (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          {m.ddayLabel ?? "참가 신청"}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      📅 {m.dateLabel}
                      {m.region ? ` · 📍 ${m.region}${m.location ? ` ${m.location}` : ""}` : ""}
                      {m.distances.length > 0 ? ` · 종목 ${m.distances.join(", ")}` : ""}
                    </div>
                  </div>
                  {m.detailUrl ? (
                    <a
                      href={m.detailUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-ghost shrink-0 !px-2.5 !py-1 !text-[11px]"
                    >
                      대회 정보
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      ) : null}

      {/* 뱃지 컬렉션 — 크루원 일반 화면 · 포커스(내 뱃지)에서 표시 */}
      {plan.showBadges ? (
        <div data-testid={focusSection === "badges" ? "me-focus-badges" : undefined}>
          <BadgeCollection badges={badges} />
        </div>
      ) : null}
      {/* 포커스(내 뱃지)인데 받은 뱃지가 0개 — 빈 화면 대신 안내 카드 */}
      {plan.showBadgesEmpty ? (
        <section className="panel p-5 text-center" data-testid="me-badges-empty">
          <span
            aria-hidden="true"
            className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-sky-50 text-[28px] leading-none ring-1 ring-sky-100"
          >
            🏅
          </span>
          <p className="mt-2 text-[14.5px] font-extrabold tracking-tight text-slate-900">{meEmpty.badgesTitle}</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">{meEmpty.badgesHint}</p>
          <button
            type="button"
            data-testid="me-badges-empty-connect"
            aria-haspopup="dialog"
            onClick={() => setWatchOpen(true)}
            className="btn-primary mt-3 !py-2 !text-[12px]"
          >
            ⌚ {meEmpty.watchButton}
          </button>
        </section>
      ) : null}

      {/* 가민 · 순토 · 코로스 시계 연동 섹션 — 크루원 일반 화면에만 인라인 (모달은 아래 공용) */}
      {plan.showWatchSections ? watchSections : null}

      {/* 2장 전환 카드 — 1) VDOT 페이스표 ↔ 2) 러닝 기록 (탭 · 스와이프 · 점 인디케이터) — 크루원 일반 화면 */}
      {plan.showCardSlider ? (
        <MeCardSlider
          recordCount={records.length}
          active={activeTab}
          onActiveChange={onTabChange}
          recordsCard={recordsCard}
          vdotCard={vdotCardNode}
        />
      ) : null}
      {/* 포커스 VDOT — 무소속 포함 누구나 */}
      {plan.showVdotFocus ? <div data-testid="me-focus-vdot">{vdotCardNode}</div> : null}
      {/* 러닝 기록 카드 — 포커스(러닝 기록) · 무소속 일반 화면 (기록 0건이면 ⌚ 시계 연동하기 빈 상태 카드) */}
      {plan.showRecords ? (
        <div data-testid={focusSection === "records" ? "me-focus-records" : undefined}>{recordsCard}</div>
      ) : null}

      {/* 직접 입력 (비가민 러너) — 포커스 모드에서는 숨김 */}
      {plan.showManualInput ? (
          <>
          <section className="panel p-5">
            <h2 className="text-[15px] font-extrabold text-slate-900">✍️ 직접 입력 (비가민 러너)</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              입력한 실제 거리가 그대로 개인 마일리지에 반영됩니다.
              {season && season.joined && season.phase === "active"
                ? " 참전 중인 시즌 점수에는 시즌·크루 룰이 함께 적용됩니다."
                : ""}
            </p>
            <form onSubmit={onSubmitRecord} className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="rec-date">
                      날짜
                    </label>
                    <input
                      id="rec-date"
                      type="date"
                      max={today}
                      className="field"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="rec-type">
                      종목
                    </label>
                    <select
                      id="rec-type"
                      className="field"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                    >
                      {allowedCategories.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_EMOJI[c]} {CATEGORY_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="rec-distance">
                      거리 (km)
                    </label>
                    <input
                      id="rec-distance"
                      type="number"
                      step="0.01"
                      min="0.1"
                      className="field"
                      placeholder="예) 5.2"
                      value={distance}
                      onChange={(e) => setDistance(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="rec-minutes">
                      시간 (분, 선택)
                    </label>
                    <input
                      id="rec-minutes"
                      type="number"
                      step="1"
                      min="0"
                      className="field"
                      placeholder="예) 32"
                      value={minutes}
                      onChange={(e) => setMinutes(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="rec-memo">
                    메모 (선택)
                  </label>
                  <input
                    id="rec-memo"
                    className="field"
                    placeholder="예) 토요일 한강 5k"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                  />
                </div>
                {formError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">
                    {formError}
                  </div>
                )}
                {formSuccess && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">
                    {formSuccess}
                  </div>
                )}
                <button type="submit" className="btn-primary w-full" disabled={busy}>
                  {busy ? "등록 중…" : "기록 등록하기"}
                </button>
              </form>
          </section>
          </>
          ) : null}

      {/* [⌚ 시계 연동하기] 버튼 → 가민 · 순토 · 코로스 3종 선택 모달 (기존 섹션 그대로 재사용 · 무소속 포함 모든 회원 공용) */}
      {plan.showWatchModal ? (
        <CrewModal
          open={watchOpen}
          onOpenChange={setWatchOpen}
          title="⌚ 시계 연동"
          description="가민 · 순토 · 코로스 중 내 시계에 맞는 것을 골라 연동하세요."
          maxWidthClass="max-w-lg"
        >
          <div data-testid="watch-connect-modal" className="space-y-3">
            {watchSections}
            <ActivityFileUpload testId="watch-activity-import" compact />
          </div>
        </CrewModal>
      ) : null}

      {/* 러닝 공유 카드 스튜디오 모달 */}
      <ShareCardStudio
        open={shareOpen}
        records={shareRecords}
        initialRecordId={shareRecordId}
        memberName={member.name}
        crewName={crew.name}
        crewColor={crew.color}
        monthKm={monthKm}
        badges={badges}
        isAdmin={isAdmin}
        onClose={closeShare}
      />

      {/* 투명 PNG 오버레이 스티커 공유 모달 */}
      <RunStickerModal
        key={stickerOpen ? `${stickerRecordId ?? "open"}-${stickerInitialMode}` : "closed"}
        open={stickerOpen}
        record={stickerRecord}
        memberName={member.name}
        onClose={closeSticker}
        initialMode={stickerInitialMode}
      />

      {/* 월 마일리지 공유 스튜디오 (투명 스티커 · 사진에 붙이기 · 공유) — 열 때마다 새로 마운트해 기본 월로 시작 */}
      {monthlyShareOpen ? (
        <MonthlyShareModal
          open
          records={records}
          defaultMonthKey={currentMonthKey}
          memberName={member.name}
          onClose={closeMonthlyShare}
        />
      ) : null}
    </div>
  );
}
