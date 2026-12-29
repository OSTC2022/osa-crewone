"use client";

import { useEffect, useMemo, useState } from "react";

import type { TrainingPlan } from "@/lib/training-planner";

type AssignableMember = {
  id: string;
  name: string;
  crews: string[];
  platformRole: string | null;
};

type ActivePlanBrief = {
  memberId: string;
  id: string;
  title: string;
  startDate: string;
  raceDate: string;
};

export type AssignModalResult = {
  createdCount: number;
  replacedCount: number;
  title: string;
  deliveryMode: "weekly" | "full";
};

/**
 * 관리자 /pace/planner — 「회원에게 배정」 모달
 *  · 크루원 전체 회원을 이름·소속 크루로 검색해 다중 선택 → 배정하기
 *  · 이미 활성 플랜이 있는 회원은 행에 안내 표시 + 하단 경고(기존 플랜은 종료(보관) 후 새 플랜으로 교체)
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
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<"weekly" | "full">("weekly");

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
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) => m.name.toLowerCase().includes(q) || m.crews.some((c) => c.toLowerCase().includes(q)),
    );
  }, [members, query]);
  const selectedExistingCount = useMemo(
    () => Array.from(selected).filter((id) => activeByMember.has(id)).length,
    [selected, activeByMember],
  );

  if (!open) return null;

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
          plan: {
            title: `${plan.goal.label} ${plan.goal.timeLabel} (${plan.weeksCount}주)`,
            planJson: plan,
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
                선택한 회원이 크루원에 접속하면 오늘의 훈련과 공개된 주차 스케줄을 바로 볼 수 있어요. 대회 다음 날부터는 자동으로 숨겨집니다.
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
          <div className="mt-2.5" data-testid="assign-delivery-mode">
            <p className="text-[11px] font-extrabold text-slate-700">공개 방식</p>
            <div className="mt-1.5 grid grid-cols-1 gap-1.5">
              <button
                type="button"
                data-testid="assign-delivery-weekly"
                aria-pressed={deliveryMode === "weekly"}
                onClick={() => setDeliveryMode("weekly")}
                className={
                  "rounded-xl border px-3 py-2 text-left transition " +
                  (deliveryMode === "weekly"
                    ? "border-blue-500 bg-blue-50/80 ring-1 ring-blue-300"
                    : "border-sky-100 bg-white hover:bg-sky-50/60")
                }
              >
                <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-extrabold text-slate-900">
                  1주씩 공개
                  <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] leading-none font-extrabold text-white">추천</span>
                </span>
                <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-slate-500">
                  1주차부터 시작해, 매주 토요일 18:00에 다음 주가 열려요. 코치가 컨디션 피드백을 받아 다음 주를 다듬어 공개할 수도 있어요.
                </span>
              </button>
              <button
                type="button"
                data-testid="assign-delivery-full"
                aria-pressed={deliveryMode === "full"}
                onClick={() => setDeliveryMode("full")}
                className={
                  "rounded-xl border px-3 py-2 text-left transition " +
                  (deliveryMode === "full"
                    ? "border-blue-500 bg-blue-50/80 ring-1 ring-blue-300"
                    : "border-sky-100 bg-white hover:bg-sky-50/60")
                }
              >
                <span className="block text-[12.5px] font-extrabold text-slate-900">전체 한 번에 공개</span>
                <span className="mt-0.5 block text-[10.5px] leading-snug font-semibold text-slate-500">
                  전체 주차를 저장해 두되, 회원 화면에는 매주 토요일 18:00에 한 주씩 열려요(코치 수동 공개는 즉시).
                </span>
              </button>
            </div>
          </div>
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
              placeholder="이름 · 소속 크루 검색"
              aria-label="회원 검색"
              className="h-10 w-full rounded-xl border border-sky-200 bg-white pr-3 pl-8 text-[13px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400"
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-500">
            <span data-testid="assign-count">
              검색 {filtered.length}명 · 선택 {selected.size}명
            </span>
            <div className="flex gap-2.5">
              <button
                type="button"
                data-testid="assign-select-all"
                disabled={filtered.length === 0 || filtered.every((m) => selected.has(m.id))}
                onClick={selectFiltered}
                className="text-blue-600 hover:underline disabled:opacity-40"
              >
                검색 결과 전체 선택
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
            <p className="py-8 text-center text-[12px] font-semibold text-slate-400">검색 결과가 없습니다.</p>
          ) : (
            <ul className="space-y-1.5">
              {filtered.map((m) => {
                const checked = selected.has(m.id);
                const existing = activeByMember.get(m.id);
                return (
                  <li key={m.id}>
                    <label
                      data-testid={`assign-member-${m.id}`}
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
                              <span key={c} className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold leading-none text-sky-700">
                                {c}
                              </span>
                            ))
                          ) : (
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold leading-none text-slate-500">
                              무소속
                            </span>
                          )}
                        </div>
                        {existing ? (
                          <p className="mt-0.5 text-[10.5px] leading-snug font-semibold text-amber-700">
                            기존 활성 플랜: {existing.title} · 새 배정 시 종료(보관)됨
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
              선택한 회원 중 {selectedExistingCount}명은 기존 활성 플랜이 있어요. 배정하면 기존 플랜은 종료(보관)되고 새 플랜으로
              교체됩니다.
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
              {busy ? "배정 중…" : `배정하기 (${selected.size}명)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
