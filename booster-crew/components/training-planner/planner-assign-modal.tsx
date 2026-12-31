"use client";

import { useEffect, useMemo, useState } from "react";

import {
  ALL_CREW_KEY,
  NO_CREW_KEY,
  crewFilterLabel,
  filterAssignableMembers,
  listAssignableCrewChips,
} from "@/lib/assign-member-filter";
import type { TrainingPlan } from "@/lib/training-planner";
import { resolveWeightTier } from "@/lib/training-planner-patterns";

type AssignableMember = {
  id: string;
  name: string;
  crews: string[];
  platformRole: string | null;
  email?: string | null;
};

type ActivePlanBrief = {
  memberId: string;
  id: string;
  title: string;
  startDate: string;
  raceDate: string;
  /** 069 — 기존 플랜 요약: 종목 · 메인 대회 · 서브 대회 수 */
  eventLabel?: string | null;
  mainName?: string | null;
  mainDate?: string | null;
  subRaceCount?: number;
  /** 070 — 보강운동 포함 여부(없음/false = 러닝만) */
  strengthIncluded?: boolean;
};

export type AssignModalResult = {
  createdCount: number;
  replacedCount: number;
  title: string;
  deliveryMode: "weekly" | "full";
  /** 070 — 러닝 + 근력·보강운동 포함 여부 */
  includeStrength: boolean;
  /** 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(러닝 + 근력·보강운동일 때만 true) */
  eliteStrengthMode: boolean;
};

/**
 * 관리자 /pace/planner — 「회원에게 배정」 모달 (069 개선)
 *  · 크루 필터 칩(전체 크루 / 특정 크루 / 무소속)으로 그 크루 승인 멤버만 좁혀 보고, 이름·크루·이메일로 검색
 *  · 각 회원 행에 소속 크루 배지 · 기존 활성 플랜 요약(종목 · 메인 대회 · 서브 대회 수) → 「업데이트(교체)」 표시
 *  · 특정 회원 1명 선택 또는 크루 전체 선택(다중 선택 일괄 배정) → 배정하기
 *  · 이미 활성 플랜이 있는 회원은 배정 시 기존 플랜을 종료(보관)하고 새 플랜으로 교체
 */
export function PlannerAssignModal({
  open,
  plan,
  onClose,
  onAssigned,
}: {
  open: boolean;
  plan: TrainingPlan;
  onClose: () => void;
  onAssigned: (result: AssignModalResult) => void;
}) {
  const [members, setMembers] = useState<AssignableMember[]>([]);
  const [activePlans, setActivePlans] = useState<ActivePlanBrief[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [crewFilter, setCrewFilter] = useState<string>(ALL_CREW_KEY);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<"weekly" | "full">("weekly");
  // 070 — 보강운동 포함 선택: 기본 러닝만(회원 화면에서 근력·보강운동 숨김)
  const [includeStrength, setIncludeStrength] = useState(false);
  // 엘리트 코칭 엔진 2단계 — ⚡ 엘리트 탄력·발목 강성 모드(기본은 플랜 설정값 · 러닝만이면 무시)
  const [eliteStrengthMode, setEliteStrengthMode] = useState(plan.eliteStrengthMode === true);
  const eliteOn = includeStrength && eliteStrengthMode;
  const planWeightTier = resolveWeightTier(plan.weight?.tier ?? plan.input?.weightTier ?? null);

  // 모달은 열릴 때마다 새로 마운트된다(초기 상태 = 검색어·선택 없음·loading). 마운트 시 회원 목록·기존 활성 플랜을 읽는다
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/admin/training-plans?view=members", { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          members?: AssignableMember[];
          activePlans?: ActivePlanBrief[];
        };
        if (!res.ok || data.ok !== true) throw new Error(data.error || "회원 목록을 불러오지 못했습니다.");
        if (cancelled) return;
        setMembers(Array.isArray(data.members) ? data.members : []);
        setActivePlans(Array.isArray(data.activePlans) ? data.activePlans : []);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "회원 목록을 불러오지 못했습니다.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  // ESC 닫기 + 배경 스크롤 잠금
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, busy, onClose]);

  const activeByMember = useMemo(() => new Map(activePlans.map((a) => [a.memberId, a])), [activePlans]);

  // 크루 필터 칩 목록 — 회원들의 소속 크루별 인원수 (많은 순 → 이름순). 무소속은 있을 때만.
  const crewChips = useMemo(() => listAssignableCrewChips(members), [members]);
  const crewFiltered = useMemo(() => filterAssignableMembers(members, { crew: crewFilter }), [members, crewFilter]);
  const filtered = useMemo(
    () => filterAssignableMembers(members, { crew: crewFilter, query }),
    [members, crewFilter, query],
  );

  const selectedExistingCount = useMemo(
    () => Array.from(selected).filter((id) => activeByMember.has(id)).length,
    [selected, activeByMember],
  );
  const selectedInCrewCount = useMemo(() => {
    const ids = new Set(crewFiltered.map((m) => m.id));
    return Array.from(selected).filter((id) => ids.has(id)).length;
  }, [selected, crewFiltered]);

  if (!open) return null;

  const crewFilterLabelText = crewFilterLabel(crewFilter);

  function toggleMember(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectFiltered() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const m of filtered) next.add(m.id);
      return next;
    });
  }

  function toggleCrewFilter(key: string) {
    setCrewFilter((cur) => (cur === key ? ALL_CREW_KEY : key));
  }

  async function submit() {
    if (busy || selected.size === 0) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/admin/training-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberIds: Array.from(selected),
          deliveryMode,
          includeStrength,
          eliteStrengthMode: eliteOn,
          plan: {
            title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
            planJson: plan,
            includeStrength,
            eliteStrengthMode: eliteOn,
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        created?: { id: string; memberId: string; memberName: string }[];
        replaced?: { memberId: string; memberName: string; title: string }[];
        planTitle?: string;
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "배정에 실패했습니다.");
      onAssigned({
        createdCount: Array.isArray(data.created) ? data.created.length : selected.size,
        replacedCount: Array.isArray(data.replaced) ? data.replaced.length : 0,
        title: data.planTitle ?? `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
        deliveryMode,
        includeStrength,
        eliteStrengthMode: eliteOn,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "배정에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const lastWeek = plan.weeks[plan.weeks.length - 1];

  return (
    <div
      data-testid="assign-modal-overlay"
      className="fixed inset-0 z-[150] flex items-end justify-center bg-slate-900/45 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="회원에게 맞춤 훈련 배정"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        data-testid="assign-modal"
        className="flex max-h-[88svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-sky-100 px-4 py-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-extrabold text-slate-900">회원에게 맞춤 훈련 배정</h2>
              <p className="mt-0.5 text-[11.5px] leading-relaxed font-semibold text-slate-500">
                크루를 고르면 그 크루 승인 회원만 보여요. 회원을 고르면(1명 또는 여러 명) 크루원 접속 시 오늘의
                훈련과 공개 주차 스케줄이 바로 보이고, 대회 다음 날부터 자동 숨김돼요.
              </p>
            </div>
            <button
              type="button"
              data-testid="assign-modal-close"
              aria-label="닫기"
              disabled={busy}
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[14px] font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              ✕
            </button>
          </div>
          <div className="mt-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-[11.5px] font-bold text-slate-700 tabular-nums">
            <span className="text-blue-700">
              {plan.goal.label} {plan.goal.timeLabel}
            </span>{" "}
            · {plan.weeksCount}주 · {plan.weeks[0]?.startDate} ~ {lastWeek?.endDate}
          </div>
          {/* 공개 방식 — 초컴팩트 2버튼 (모바일 390px 에서도 회원 목록이 넉넉히 보이도록) */}
          <div className="mt-2.5" data-testid="assign-delivery-mode">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold text-slate-700">공개 방식</p>
              <span className="text-[10px] font-semibold text-slate-400">매주 토요일 18:00 자동 공개</span>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-1.5" role="group" aria-label="공개 방식">
              <button
                type="button"
                data-testid="assign-delivery-weekly"
                aria-pressed={deliveryMode === "weekly"}
                onClick={() => setDeliveryMode("weekly")}
                className={
                  "rounded-xl border px-2.5 py-2 text-[12px] font-extrabold transition " +
                  (deliveryMode === "weekly"
                    ? "border-blue-500 bg-blue-50/80 text-slate-900 ring-1 ring-blue-300"
                    : "border-sky-100 bg-white text-slate-600 hover:bg-sky-50/60")
                }
              >
                1주씩 공개 <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-white">추천</span>
              </button>
              <button
                type="button"
                data-testid="assign-delivery-full"
                aria-pressed={deliveryMode === "full"}
                onClick={() => setDeliveryMode("full")}
                className={
                  "rounded-xl border px-2.5 py-2 text-[12px] font-extrabold transition " +
                  (deliveryMode === "full"
                    ? "border-blue-500 bg-blue-50/80 text-slate-900 ring-1 ring-blue-300"
                    : "border-sky-100 bg-white text-slate-600 hover:bg-sky-50/60")
                }
              >
                전체 한 번에 공개
              </button>
            </div>
          </div>
          {/* 070 — 보강운동 포함 선택: 러닝만(기본) ↔ 러닝 + 근력·보강운동 포함 */}
          <div className="mt-2.5" data-testid="assign-strength-mode">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold text-slate-700">보강운동 포함</p>
              <span className="text-[10px] font-semibold text-slate-400">
                {includeStrength ? "회원 화면에 보강 루틴·영상까지 노출" : "회원 화면에 러닝 훈련만 노출"}
              </span>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-1.5" role="group" aria-label="보강운동 포함 선택">
              <button
                type="button"
                data-testid="assign-strength-running"
                aria-pressed={!includeStrength}
                onClick={() => setIncludeStrength(false)}
                className={
                  "rounded-xl border px-2.5 py-2 text-[12px] font-extrabold transition " +
                  (!includeStrength
                    ? "border-blue-500 bg-blue-50/80 text-slate-900 ring-1 ring-blue-300"
                    : "border-sky-100 bg-white text-slate-600 hover:bg-sky-50/60")
                }
              >
                🏃 러닝만 <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-white">기본</span>
              </button>
              <button
                type="button"
                data-testid="assign-strength-included"
                aria-pressed={includeStrength}
                onClick={() => setIncludeStrength(true)}
                className={
                  "rounded-xl border px-2.5 py-2 text-[12px] font-extrabold transition " +
                  (includeStrength
                    ? "border-blue-500 bg-blue-50/80 text-slate-900 ring-1 ring-blue-300"
                    : "border-sky-100 bg-white text-slate-600 hover:bg-sky-50/60")
                }
              >
                🏋️ 러닝 + 근력·보강운동
              </button>
            </div>
          </div>
          {/* 엘리트 코칭 엔진 2단계 — 「러닝 + 근력·보강운동」 선택 시 ⚡ 엘리트 탄력·발목 강성 모드 토글 (기본 OFF) */}
          {includeStrength ? (
            <div className="mt-2.5" data-testid="assign-elite-strength-mode">
              <label
                className={
                  "flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 transition " +
                  (eliteOn
                    ? "border-blue-500 bg-blue-50/80 ring-1 ring-blue-300"
                    : planWeightTier === 'general'
                      ? "border-sky-100 bg-white hover:bg-sky-50/60"
                      : "border-amber-300 bg-amber-50/70 hover:bg-amber-50")
                }
              >
                <input
                  type="checkbox"
                  data-testid="assign-elite-strength-checkbox"
                  checked={eliteStrengthMode}
                  onChange={(e) => setEliteStrengthMode(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                />
                <span className="min-w-0">
                  <span className="block text-[12px] leading-tight font-extrabold text-slate-900">
                    ⚡ 엘리트 탄력·발목 강성 모드
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
                    주 2회 · 48시간 간격 — 등척성 카프 홀드 · 저접지 플라이오 · 전방 회복 드릴
                  </span>
                  <span
                    className={
                      "mt-1 block text-[10.5px] leading-snug font-bold break-keep " +
                      (planWeightTier === 'general' ? "text-slate-500" : "text-amber-800")
                    }
                  >
                    {planWeightTier === 'general'
                      ? "일반 건강 — 기본형(양발 포고 홉)으로 자동 조정 · 켜면 회원 훈련일에 발목 탄성 루틴 표시"
                      : "기록형·엘리트 권장 — 켜면 회원 훈련일에 발목 탄성·짧은 접지 루틴 표시"}
                  </span>
                </span>
              </label>
            </div>
          ) : null}
        </div>

        <div className="px-4 pt-3">
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[12px] text-slate-400" aria-hidden="true">
              🔍
            </span>
            <input
              type="search"
              data-testid="assign-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="이름 · 소속 크루 · 이메일 검색"
              aria-label="회원 검색"
              className="h-10 w-full rounded-xl border border-sky-200 bg-white pr-3 pl-8 text-[13px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400"
            />
          </div>

          {/* 069 — 크루 필터: 전체 크루 / 특정 크루(승인 멤버만) / 무소속 */}
          <div
            data-testid="assign-crew-filters"
            className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-1"
            role="group"
            aria-label="크루 필터"
          >
            <button
              type="button"
              data-testid="assign-crew-all"
              data-crew=""
              aria-pressed={crewFilter === ALL_CREW_KEY}
              onClick={() => setCrewFilter(ALL_CREW_KEY)}
              className={
                "h-8 shrink-0 rounded-full border px-2.5 text-[11px] font-bold whitespace-nowrap transition " +
                (crewFilter === ALL_CREW_KEY
                  ? "border-blue-500 bg-blue-600 text-white shadow-[0_6px_14px_-10px_rgba(37,99,235,0.95)]"
                  : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
              }
            >
              전체 크루 <span className="tabular-nums opacity-80">{members.length}</span>
            </button>
            {crewChips.map((chip) => {
              const active = crewFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  data-testid="assign-crew-chip"
                  data-crew={chip.name}
                  aria-pressed={active}
                  onClick={() => toggleCrewFilter(chip.key)}
                  className={
                    "h-8 shrink-0 rounded-full border px-2.5 text-[11px] font-bold whitespace-nowrap transition " +
                    (active
                      ? "border-blue-500 bg-blue-600 text-white shadow-[0_6px_14px_-10px_rgba(37,99,235,0.95)]"
                      : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {chip.name} <span className="tabular-nums opacity-80">{chip.count}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500">
            <span data-testid="assign-count">
              <b className="text-blue-700">{crewFilterLabelText}</b> · 검색 {filtered.length}명 · 선택 {selected.size}명
            </span>
            <div className="flex gap-2.5">
              <button
                type="button"
                data-testid="assign-select-all"
                disabled={filtered.length === 0 || filtered.every((m) => selected.has(m.id))}
                onClick={selectFiltered}
                className="text-blue-600 hover:underline disabled:opacity-40"
              >
                {crewFilter === ALL_CREW_KEY ? "검색 결과 전체 선택" : `${crewFilterLabelText} 전체 선택`}
              </button>
              <button
                type="button"
                data-testid="assign-clear"
                disabled={selected.size === 0}
                onClick={() => setSelected(new Set())}
                className="text-slate-500 hover:underline disabled:opacity-40"
              >
                선택 해제
              </button>
            </div>
          </div>
        </div>

        <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-4 pb-2" data-testid="assign-member-list">
          {loading ? (
            <p className="py-8 text-center text-[12px] font-semibold text-slate-400">회원 목록을 불러오는 중…</p>
          ) : loadError ? (
            <p className="py-6 text-center text-[12px] font-semibold text-rose-600" data-testid="assign-load-error">
              {loadError}
            </p>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-[12px] font-semibold text-slate-400" data-testid="assign-empty">
              {crewFilter === ALL_CREW_KEY ? "검색 결과가 없습니다." : `${crewFilterLabelText} 크루에 검색 결과가 없습니다.`}
            </p>
          ) : (
            <ul className="space-y-1.5">
              {filtered.map((m) => {
                const checked = selected.has(m.id);
                const existing = activeByMember.get(m.id);
                const summaryParts = existing
                  ? [
                      existing.eventLabel ? existing.eventLabel : null,
                      existing.mainName ? `🏆 ${existing.mainName}` : `🏆 ${existing.mainDate ?? existing.raceDate} 대회`,
                      `🏁 서브 ${existing.subRaceCount ?? 0}개`,
                      existing.strengthIncluded ? "🏋️ 보강운동 포함" : "🏃 러닝만",
                    ].filter(Boolean)
                  : [];
                return (
                  <li key={m.id}>
                    <label
                      data-testid={`assign-member-${m.id}`}
                      data-crews={m.crews.join("|")}
                      className={
                        "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 transition " +
                        (checked ? "border-blue-500 bg-blue-50/70" : "border-sky-100 bg-white hover:bg-sky-50/50")
                      }
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMember(m.id)}
                        className="h-4 w-4 shrink-0 accent-blue-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-extrabold text-slate-900">{m.name}</span>
                          {m.crews.length > 0 ? (
                            m.crews.map((c) => (
                              <span
                                key={c}
                                data-testid={`assign-member-crew-${m.id}`}
                                className={
                                  "rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold " +
                                  (crewFilter !== ALL_CREW_KEY && crewFilter === c
                                    ? "bg-blue-600 text-white"
                                    : "bg-sky-100 text-sky-700")
                                }
                              >
                                {c}
                              </span>
                            ))
                          ) : (
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-slate-500">
                              무소속
                            </span>
                          )}
                          {existing ? (
                            <span
                              data-testid={`assign-existing-badge-${m.id}`}
                              className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-amber-700"
                            >
                              🔄 업데이트(교체)
                            </span>
                          ) : null}
                        </div>
                        {m.email ? (
                          <p className="mt-0.5 truncate text-[10px] leading-snug font-semibold text-slate-400">{m.email}</p>
                        ) : null}
                        {existing ? (
                          <p
                            data-testid={`assign-existing-summary-${m.id}`}
                            className="mt-0.5 text-[10.5px] leading-snug font-semibold text-amber-700"
                          >
                            현재 플랜: {summaryParts.join(" · ")} · {existing.title} — 새 배정 시 업데이트(교체)돼요
                          </p>
                        ) : null}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-sky-100 bg-white px-4 py-3">
          {selectedExistingCount > 0 ? (
            <p
              data-testid="assign-replace-warning"
              className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed font-semibold text-amber-800"
            >
              선택한 회원 중 {selectedExistingCount}명은 기존 활성 플랜이 있어요. 배정하면 기존 플랜은 종료(보관)되고 새
              플랜으로 <b>업데이트(교체)</b>됩니다.
            </p>
          ) : null}
          {submitError ? (
            <p data-testid="assign-error" className="mb-2 text-[11.5px] font-semibold text-rose-600">
              {submitError}
            </p>
          ) : null}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="h-11 flex-1 rounded-xl border border-slate-200 bg-white text-[13px] font-bold text-slate-600 disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              data-testid="assign-submit"
              onClick={submit}
              disabled={busy || selected.size === 0}
              className="h-11 flex-[2] rounded-xl bg-blue-600 text-[13.5px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] transition hover:bg-blue-700 disabled:opacity-50"
            >
              {busy
                ? "배정 중…"
                : selectedExistingCount > 0
                  ? `업데이트(교체) 배정 (${selected.size}명)`
                  : `배정하기 (${selected.size}명)`}
            </button>
          </div>
          {selectedInCrewCount > 0 && crewFilter !== ALL_CREW_KEY && selectedExistingCount > 0 ? (
            <p className="mt-1.5 text-[10px] font-semibold text-slate-400">
              {crewFilterLabelText}에서 선택된 {selectedInCrewCount}명 중 {selectedExistingCount}명이 기존 플랜을 교체해요.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
