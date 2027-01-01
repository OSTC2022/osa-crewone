"use client";

import { useCallback, useEffect, useState } from "react";

import { formatKstDateTime } from "@/lib/kst";
import {
  PLAN_REQUEST_EVENT_LABELS,
  formatGoalTimeLabel,
  type PlanRequestAdminItem,
} from "@/lib/plan-requests";
import { plannerIntensityLabel } from "@/lib/planner-intensity-i18n";
import {
  PLANNER_INJURY_STATUS_LABELS,
  PLANNER_RUNNING_EXPERIENCE_LABELS,
} from "@/lib/training-planner";
import { Card } from "./planner-ui";

/**
 * 관리자 /pace/planner — 「📥 받은 스케줄 신청」 인박스
 *  · /plan-request 로 회원이 보낸 신청서 목록 (최신 순) — 총관리자 전용 API
 *  · 요약: 이름 · (매칭 회원 소속 크루) · 목표 대회/날짜 · 종목·목표 기록 · 메인 훈련 요일 · 키/체중 · 메모 · 작성일
 *  · 「불러오기」 → 플래너 폼(회원 이름·종목·목표 기록·대회일·키·체중·포인트 요일·회원 현재 기록/주간 마일리지) 자동 세팅
 *  · 「삭제」 → 인라인 확인 후 DELETE /api/admin/plan-requests/[id]
 */
export function PlanRequestsInbox({
  onLoad,
  refreshKey = 0,
}: {
  onLoad: (item: PlanRequestAdminItem) => void;
  refreshKey?: number;
}) {
  const [open, setOpen] = useState(true);
  const [items, setItems] = useState<PlanRequestAdminItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/plan-requests", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        requests?: PlanRequestAdminItem[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "받은 신청 목록을 불러오지 못했습니다.");
      setItems(Array.isArray(data.requests) ? data.requests : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "받은 신청 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
      setLoadedOnce(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey]);

  async function removeRequest(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/plan-requests/${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "신청서를 삭제하지 못했습니다.");
      setItems((prev) => prev.filter((r) => r.id !== id));
      setConfirmDeleteId(null);
      if (loadedId === id) setLoadedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "신청서를 삭제하지 못했습니다.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="p-3 sm:p-4" dataTestId="plan-requests-inbox">
      <button
        type="button"
        data-testid="plan-requests-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-2 text-left"
      >
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-extrabold text-slate-900 sm:text-sm">
            <span>📥 받은 스케줄 신청</span>
            <span
              data-testid="plan-requests-count"
              className={
                "rounded-full px-2 py-0.5 text-[10.5px] leading-none font-extrabold " +
                (items.length > 0 ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-700")
              }
            >
              {loadedOnce ? `${items.length}건` : "…"}
            </span>
          </h3>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
            스케줄 신청 링크로 회원이 보낸 내용이에요. 「불러오기」를 누르면 아래 폼에 한 번에 채워집니다.
          </p>
        </div>
        <span className="shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] font-bold text-sky-700">
          {open ? "접기 ▲" : "펼치기 ▼"}
        </span>
      </button>

      {open ? (
        <div className="mt-3 space-y-2.5" data-testid="plan-requests-body">
          <div className="flex items-center justify-end">
            <button
              type="button"
              data-testid="plan-requests-refresh"
              disabled={loading}
              onClick={() => void load()}
              className="h-7 rounded-lg border border-sky-200 bg-white px-2.5 text-[11px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
            >
              {loading ? "불러오는 중…" : "새로고침"}
            </button>
          </div>

          {error ? (
            <p
              data-testid="plan-requests-error"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-700"
            >
              {error}
            </p>
          ) : null}

          {!loadedOnce && loading ? (
            <p className="py-4 text-center text-[12px] font-semibold text-slate-400">받은 신청을 불러오는 중…</p>
          ) : items.length === 0 ? (
            <p
              data-testid="plan-requests-empty"
              className="rounded-xl bg-sky-50/60 px-3 py-4 text-center text-[12px] font-semibold text-slate-500"
            >
              아직 받은 스케줄 신청이 없어요. 상단의 「🔗 스케줄 신청 링크 복사」로 회원에게 링크를 보내 보세요.
            </p>
          ) : (
            <ul className="space-y-2" data-testid="plan-requests-list">
              {items.map((req) => {
                const member = req.member;
                const confirming = confirmDeleteId === req.id;
                return (
                  <li
                    key={req.id}
                    data-testid={`plan-request-item-${req.id}`}
                    className="rounded-xl border border-sky-100 bg-sky-50/40 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13.5px] font-extrabold text-slate-900">{req.name}</span>
                      {member?.crews?.length ? (
                        member.crews.map((c) => (
                          <span
                            key={c}
                            className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-sky-700"
                          >
                            {c}
                          </span>
                        ))
                      ) : (
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-slate-500">
                          {req.memberId ? "회원" : "비회원·미매칭"}
                        </span>
                      )}
                      <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold text-white">
                        {PLAN_REQUEST_EVENT_LABELS[req.goalEvent]} {formatGoalTimeLabel(req.goalSeconds)}
                      </span>
                      {req.intensityMode ? (
                        <span
                          data-testid={`plan-request-intensity-badge-${req.id}`}
                          className={
                            "rounded-full px-2 py-0.5 text-[10px] leading-none font-extrabold " +
                            (req.intensityMode === "very_aggressive"
                              ? "bg-orange-100 text-orange-800"
                              : "bg-sky-100 text-sky-800")
                          }
                        >
                          강도 {plannerIntensityLabel(req.intensityMode, "ko")}
                        </span>
                      ) : null}
                      {req.runningExperience ? (
                        <span
                          data-testid={`plan-request-experience-badge-${req.id}`}
                          className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] leading-none font-extrabold text-emerald-800"
                        >
                          경력 {PLANNER_RUNNING_EXPERIENCE_LABELS[req.runningExperience]}
                        </span>
                      ) : null}
                      {req.injuryStatus ? (
                        <span
                          data-testid={`plan-request-injury-badge-${req.id}`}
                          className={
                            "rounded-full px-2 py-0.5 text-[10px] leading-none font-extrabold " +
                            (req.injuryStatus === "recovering"
                              ? "bg-rose-100 text-rose-800"
                              : req.injuryStatus === "minor"
                                ? "bg-orange-100 text-orange-800"
                                : "bg-slate-100 text-slate-600")
                          }
                        >
                          부상 {PLANNER_INJURY_STATUS_LABELS[req.injuryStatus]}
                        </span>
                      ) : null}
                      {loadedId === req.id ? (
                        <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] leading-none font-extrabold text-emerald-700">
                          불러옴 ✓
                        </span>
                      ) : null}
                      <span className="ml-auto text-[10px] font-semibold text-slate-400 tabular-nums">
                        {req.createdAt ? formatKstDateTime(req.createdAt) : ""}
                      </span>
                    </div>

                    <div className="mt-1.5 space-y-1 text-[11.5px] leading-relaxed font-semibold text-slate-600">
                      <p>
                        🏆{" "}
                        {req.goalRaceName ? (
                          <b className="text-slate-800">{req.goalRaceName}</b>
                        ) : (
                          <span className="text-slate-400">목표 대회 미입력</span>
                        )}
                        {req.goalRaceDate ? (
                          <span className="text-slate-500"> · {req.goalRaceDate.replace(/-/g, ".")}</span>
                        ) : null}
                        <span className="text-slate-400"> · </span>키 {req.heightCm}cm · 체중 {req.weightKg}kg
                      </p>
                      <p>
                        📅 메인 훈련 요일:{" "}
                        <span className="inline-flex flex-wrap gap-1 align-middle">
                          {req.pointDays.map((d) => (
                            <span
                              key={d}
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-600 text-[10.5px] leading-none font-extrabold text-white"
                            >
                              {d}
                            </span>
                          ))}
                        </span>
                      </p>
                      {member?.pb ? (
                        <p className="text-[11px] text-slate-500">
                          현재 기록 <b className="text-slate-700">{member.pb.label}</b>
                          {member.weeklyKm != null ? (
                            <>
                              {" "}
                              · 최근 주간 <b className="text-slate-700">{member.weeklyKm}km</b>
                            </>
                          ) : null}
                        </p>
                      ) : null}
                      {req.memo ? <p className="text-slate-500">📝 {req.memo}</p> : null}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`plan-request-load-${req.id}`}
                        disabled={busyId === req.id}
                        onClick={() => {
                          onLoad(req);
                          setLoadedId(req.id);
                        }}
                        className="h-9 rounded-lg bg-blue-600 px-3 text-[12px] font-extrabold text-white shadow-[0_8px_18px_-10px_rgba(37,99,235,0.9)] hover:bg-blue-700 disabled:opacity-50"
                      >
                        불러오기
                      </button>
                      {confirming ? (
                        <>
                          <span className="text-[11px] font-bold text-rose-600">삭제할까요?</span>
                          <button
                            type="button"
                            data-testid={`plan-request-delete-confirm-${req.id}`}
                            disabled={busyId === req.id}
                            onClick={() => void removeRequest(req.id)}
                            className="h-9 rounded-lg bg-rose-600 px-3 text-[12px] font-extrabold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {busyId === req.id ? "삭제 중…" : "삭제"}
                          </button>
                          <button
                            type="button"
                            data-testid={`plan-request-delete-cancel-${req.id}`}
                            disabled={busyId === req.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-600 hover:bg-slate-50"
                          >
                            취소
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          data-testid={`plan-request-delete-${req.id}`}
                          disabled={busyId === req.id}
                          onClick={() => setConfirmDeleteId(req.id)}
                          className="h-9 rounded-lg border border-rose-200 bg-white px-3 text-[12px] font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          삭제
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  );
}
