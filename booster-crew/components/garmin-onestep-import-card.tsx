"use client";

import { useState } from "react";

/**
 * ⌚ 원스텝 가민 기록 → 크루원 가져오기 (플랫폼 관리자 전용)
 *  · [미리보기] 먼저 읽기 전용 플랜(매칭 결과 · 가져올 기록 수 · 보류 사유)을 불러온다.
 *  · 확인 모달에서 [가져오기]를 눌러야 실제로 crew_mileage_logs 에 적재한다 (idempotent — 중복은 건너뜀).
 */

type PlanActivity = {
  summaryId: string;
  activityDate: string;
  distanceKm: number;
  category: string;
  memo: string;
};

type PlanMember = {
  oneStepMemberId: string;
  oneStepName: string;
  email: string | null;
  garminUserId: string | null;
  crewMemberId: string | null;
  crewMemberName: string | null;
  crewGarminConnected: boolean;
  matchMethod: "garmin_user_id" | "email+name" | "phone+name" | null;
  status: "confirmed" | "skipped_no_member" | "skipped_ambiguous" | "skipped_mismatch";
  reason: string | null;
  runningActivityCount: number;
  alreadyImportedCount: number;
  pendingCount: number;
  pendingKm: number;
  pending: PlanActivity[];
};

type Plan = {
  generatedAt: string;
  members: PlanMember[];
  confirmedMemberCount: number;
  confirmedPendingCount: number;
  confirmedPendingKm: number;
};

type AutoSyncHealth = {
  lastAutoSyncAt: string | null;
  lastAutoSyncOk: boolean | null;
  lastAutoSyncImported: number | null;
  lastAutoSyncFailed: number | null;
  lastAutoSyncPending: number | null;
  lastAutoSyncError: string | null;
  fanoutFailureCount: number;
  lastFanoutFailureAt: string | null;
  lastFanoutFailureMessage: string | null;
};

function kstLabel(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

type ApplyMemberResult = {
  oneStepMemberId: string;
  oneStepName: string;
  crewMemberId: string;
  crewMemberName: string;
  imported: number;
  duplicates: number;
  failed: number;
  importedKm: number;
  error?: string;
};

type ApplyResult = {
  appliedAt: string;
  members: ApplyMemberResult[];
  totalImported: number;
  totalDuplicates: number;
  totalFailed: number;
  totalKm: number;
};

const METHOD_LABEL: Record<NonNullable<PlanMember["matchMethod"]>, string> = {
  garmin_user_id: "가민 계정 일치",
  "email+name": "이메일 + 이름 일치",
  "phone+name": "전화번호 + 이름 일치",
};

const SKIP_LABEL: Record<PlanMember["status"], string> = {
  confirmed: "대상",
  skipped_no_member: "크루원 계정 없음",
  skipped_ambiguous: "후보 여러 명 (보류)",
  skipped_mismatch: "동일인 아님 (보류)",
};

export function GarminOneStepImportCard() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [health, setHealth] = useState<AutoSyncHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<ApplyResult | null>(null);

  async function loadPlan() {
    setLoading(true);
    setError(null);
    setApplied(null);
    try {
      const res = await fetch("/api/admin/garmin-onestep", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        plan?: Plan;
        health?: AutoSyncHealth;
      } | null;
      if (!res.ok || !data?.ok || !data.plan) throw new Error(data?.error || "현황을 불러오지 못했습니다.");
      setPlan(data.plan);
      setHealth(data.health ?? null);
      setOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "현황을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  async function applyImport() {
    if (!plan || applying) return;
    const ids = plan.members
      .filter((m) => m.status === "confirmed" && m.crewMemberId && m.pendingCount > 0)
      .map((m) => m.crewMemberId as string);
    if (ids.length === 0) return;
    setApplying(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/garmin-onestep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewMemberIds: ids }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; result?: ApplyResult } | null;
      if (!res.ok || !data?.ok || !data.result) throw new Error(data?.error || "동기화에 실패했습니다.");
      setApplied(data.result);
      // 결과 반영 후 플랜을 다시 읽어 pending 0 으로 갱신
      const refreshed = await fetch("/api/admin/garmin-onestep", { cache: "no-store" });
      const refreshedData = (await refreshed.json().catch(() => null)) as {
        ok?: boolean;
        plan?: Plan;
        health?: AutoSyncHealth;
      } | null;
      if (refreshed.ok && refreshedData?.ok && refreshedData.plan) setPlan(refreshedData.plan);
      if (refreshed.ok && refreshedData?.ok && refreshedData.health) setHealth(refreshedData.health);
    } catch (e) {
      setError(e instanceof Error ? e.message : "동기화에 실패했습니다.");
    } finally {
      setApplying(false);
    }
  }

  const confirmed = plan?.members.filter((m) => m.status === "confirmed") ?? [];
  const skipped = plan?.members.filter((m) => m.status !== "confirmed") ?? [];

  return (
    <section
      data-testid="admin-onestep-garmin-card"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-100 bg-white px-4 py-3"
    >
      <div className="min-w-0">
        <div className="text-[13px] font-extrabold text-slate-900">⌚ 원스텝 가민 기록 가져오기</div>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
          원스텝(OneStep-Coach)에만 쌓여 있는 가민 기록을 동일인으로 확인된 크루원 회원에게 옮깁니다. (미리보기 → 확인 후 실행 ·
          중복은 건너뜀)
        </p>
      </div>
      <button
        type="button"
        data-testid="admin-onestep-garmin-open"
        onClick={() => void loadPlan()}
        disabled={loading}
        className="shrink-0 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11.5px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-sky-100 disabled:opacity-60"
      >
        {loading ? "확인 중…" : "매칭 확인"}
      </button>
      {error && !open ? (
        <p role="alert" className="w-full text-[11px] font-bold text-rose-600">
          {error}
        </p>
      ) : null}

      {open && plan ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="원스텝 가민 기록 가져오기"
          data-testid="admin-onestep-garmin-modal"
        >
          <div className="max-h-[86vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-extrabold text-slate-900">원스텝 가민 기록 가져오기</h3>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                  동일인으로 확인된 회원만 가져옵니다. 보류·제외된 회원은 아무것도 쓰지 않습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-bold text-slate-500 hover:bg-sky-50"
              >
                닫기
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5 text-[11.5px] font-extrabold">
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-blue-700 ring-1 ring-sky-100">
                확인된 회원 {plan.confirmedMemberCount}명
              </span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-100">
                가져올 기록 {plan.confirmedPendingCount}건 · {plan.confirmedPendingKm}km
              </span>
            </div>

            {health ? (
              <div
                data-testid="admin-onestep-health"
                className="mt-2 rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2 text-[10.5px] leading-snug font-semibold text-slate-500"
              >
                <div>
                  ⏱ 30분 자동 동기화:{" "}
                  {health.lastAutoSyncAt
                    ? `${kstLabel(health.lastAutoSyncAt)} · 가져옴 ${health.lastAutoSyncImported ?? 0}건 · 남음 ${health.lastAutoSyncPending ?? 0}건 · 실패 ${health.lastAutoSyncFailed ?? 0}건`
                    : "아직 실행 기록 없음"}
                </div>
                {health.lastAutoSyncError ? (
                  <div className="mt-0.5 text-rose-600">⚠ 최근 자동 동기화 오류: {health.lastAutoSyncError}</div>
                ) : null}
                {health.fanoutFailureCount > 0 ? (
                  <div className="mt-0.5 text-rose-600">
                    ⚠ 웹훅 자동 반영 실패 {health.fanoutFailureCount}건 · 최근 {kstLabel(health.lastFanoutFailureAt)}
                    {health.lastFanoutFailureMessage ? ` (${health.lastFanoutFailureMessage})` : ""}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="mt-3 space-y-2">
              {confirmed.length === 0 ? (
                <p className="rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-3 py-4 text-center text-[12px] font-semibold text-slate-500">
                  지금 가져올 수 있는 원스텝 가민 기록이 없습니다.
                </p>
              ) : null}
              {confirmed.map((m) => (
                <div
                  key={m.oneStepMemberId}
                  data-testid={`onestep-plan-member-${m.crewMemberId}`}
                  className="rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] font-extrabold text-slate-900">
                    <span>{m.crewMemberName ?? m.oneStepName}</span>
                    <span className="rounded-full bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-blue-700 ring-1 ring-sky-100">
                      {m.matchMethod ? METHOD_LABEL[m.matchMethod] : "확인"}
                    </span>
                    <span className="rounded-full bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-slate-500 ring-1 ring-sky-100">
                      {m.crewGarminConnected ? "크루원 가민 연동됨" : "크루원 가민 미연동"}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] font-semibold text-slate-500">
                    {m.email ?? "이메일 없음"} · 러닝 {m.runningActivityCount}건 중 이미 {m.alreadyImportedCount}건 ·{" "}
                    <b className="text-emerald-700">
                      가져올 {m.pendingCount}건 ({m.pendingKm}km)
                    </b>
                  </div>
                  {m.pending.length > 0 ? (
                    <ul className="mt-1.5 space-y-0.5">
                      {m.pending.map((a) => (
                        <li key={a.summaryId} className="flex items-center gap-2 text-[10.5px] font-semibold text-slate-600">
                          <span className="font-mono text-slate-400">{a.activityDate}</span>
                          <span className="truncate">{a.memo}</span>
                          <span className="ml-auto shrink-0 font-mono font-bold text-blue-600">{a.distanceKm}km</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
              {skipped.length > 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                  <div className="text-[11px] font-extrabold text-slate-600">가져오지 않는 원스텝 가민 연동 회원</div>
                  <ul className="mt-1 space-y-1">
                    {skipped.map((m) => (
                      <li key={m.oneStepMemberId} className="text-[11px] leading-snug text-slate-500">
                        <span className="font-bold text-slate-700">{m.oneStepName}</span>{" "}
                        <span className="rounded-full bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 ring-1 ring-amber-200">
                          {SKIP_LABEL[m.status]}
                        </span>
                        <span className="block text-[10.5px] text-slate-400">{m.reason ?? "보류"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {applied ? (
              <div
                data-testid="admin-onestep-garmin-result"
                className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12px] font-bold text-emerald-700"
              >
                가져옴 {applied.totalImported}건 · 중복 제외 {applied.totalDuplicates}건 · 실패 {applied.totalFailed}건 (
                {applied.totalKm}km)
                <ul className="mt-1 space-y-0.5 text-[11px] font-semibold text-emerald-700/90">
                  {applied.members.map((m) => (
                    <li key={m.crewMemberId}>
                      {m.crewMemberName}: {m.imported}건 가져옴{m.importedKm > 0 ? ` (${m.importedKm}km)` : ""}
                      {m.duplicates ? ` · 중복 ${m.duplicates}` : ""}
                      {m.failed ? ` · 실패 ${m.failed}` : ""}
                      {m.error ? ` · ${m.error}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="mt-3 text-[11.5px] font-bold text-rose-600">
                {error}
              </p>
            ) : null}

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-[12px] font-extrabold text-slate-600 hover:bg-sky-50"
              >
                닫기
              </button>
              <button
                type="button"
                data-testid="admin-onestep-garmin-apply"
                disabled={applying || plan.confirmedPendingCount === 0}
                onClick={() => void applyImport()}
                className="btn-primary !px-4 !py-2 !text-[12px] disabled:opacity-50"
              >
                {applying
                  ? "가져오는 중…"
                  : plan.confirmedPendingCount > 0
                    ? `${plan.confirmedPendingCount}건 가져오기`
                    : "가져올 기록 없음"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
