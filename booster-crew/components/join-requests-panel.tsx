"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatQuickPhone } from "@/lib/admin-quick-access";
import { formatMessage } from "@/lib/i18n/messages";
import type { PendingJoinItem } from "@/lib/join-requests";

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}.${g("month")}.${g("day")}`;
}

type RowDecision = { action: "approve" | "reject"; done: boolean };

/**
 * 가입 신청 관리 — 낙관적 UI(클릭 0ms 반응)
 *  · 클릭 즉시: 행 상태 전환(✓ 승인됨 / 거절됨) + 대기 카운트 감소 + 버튼 잠금
 *  · 백그라운드에서 API 요청 → 실패 시에만 행 롤백 + 에러 메시지
 *  · 성공 후에는 무거운 router.refresh() 로 화면 전체를 다시 그리지 않는다(자동 개설 승인 때만 예외)
 */
export function JoinRequestsPanel({ requests, crewId }: { requests: PendingJoinItem[]; crewId?: string }) {
  const router = useRouter();
  const { m } = useI18n();
  const jr = m.joinRequests;
  const [decided, setDecided] = useState<Record<string, RowDecision>>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
      timersRef.current = [];
    };
  }, []);

  const pendingCount = requests.filter((r) => !decided[`${r.kind}-${r.id}`]).length;

  async function decide(item: PendingJoinItem, action: "approve" | "reject") {
    const key = `${item.kind}-${item.id}`;
    if (decided[key]) return;

    // 1) 즉시 반영 — 서버 응답을 기다리지 않는다
    setDecided((d) => ({ ...d, [key]: { action, done: false } }));
    setMsg(null);

    try {
      const res = await fetch("/api/crew/join-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, kind: item.kind, id: item.id, ...(crewId ? { crewId } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : jr.errProcess);
      }
      // 2) 성공 확정 — 체크 표시 유지 후 2.5초 뒤 행 정리
      setDecided((d) => ({ ...d, [key]: { action, done: true } }));
      setMsg({
        type: "ok",
        text:
          action === "approve"
            ? formatMessage(data.autoApprovedCrew ? jr.approvedAuto : jr.approvedMsg, { name: item.name })
            : formatMessage(jr.rejectedMsg, { name: item.name }),
      });
      const timer = window.setTimeout(() => {
        setHidden((h) => ({ ...h, [key]: true }));
      }, 2500);
      timersRef.current.push(timer);
      // 자동 개설 승인처럼 화면 상태가 실제로 바뀌는 경우에만 비차단 새로고침
      if (data.autoApprovedCrew) window.setTimeout(() => router.refresh(), 60);
    } catch (err) {
      // 3) 실패 시 롤백 + 에러 표시
      setDecided((d) => {
        const next = { ...d };
        delete next[key];
        return next;
      });
      setMsg({ type: "err", text: err instanceof Error ? err.message : jr.errProcess });
    }
  }

  const visibleRequests = requests.filter((r) => !hidden[`${r.kind}-${r.id}`]);

  return (
    <section id="join-requests" className="panel p-5" data-testid="join-requests-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold text-slate-900">
          {jr.title}{" "}
          <span className="ml-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-700" data-testid="join-requests-count">
            {formatMessage(jr.pendingCount, { count: pendingCount })}
          </span>
        </h2>
        <span className="text-[11px] text-slate-400">{jr.hint}</span>
      </div>

      {visibleRequests.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-4 text-center text-[12.5px] text-slate-500">
          {pendingCount === 0 && requests.length > 0 ? jr.allDone : jr.none}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {visibleRequests.map((req) => {
            const key = `${req.kind}-${req.id}`;
            const state = decided[key];
            const pbParts = [
              req.pb5k ? `5K ${req.pb5k}` : null,
              req.pb10k ? `10K ${req.pb10k}` : null,
              req.pbHalf ? formatMessage(jr.pbHalf, { time: req.pbHalf }) : null,
              req.pbFull ? formatMessage(jr.pbFull, { time: req.pbFull }) : null,
            ].filter(Boolean);
            return (
              <li
                key={key}
                data-testid={`join-request-row-${key}`}
                data-decided={state ? (state.done ? state.action : `${state.action}-pending`) : "false"}
                className={`flex flex-col gap-2 rounded-xl border px-3.5 py-3 transition-colors sm:flex-row sm:items-center ${
                  state
                    ? state.action === "approve"
                      ? "border-emerald-200 bg-emerald-50/70"
                      : "border-rose-200 bg-rose-50/60"
                    : "border-sky-100 bg-sky-50/40"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13.5px] font-extrabold text-slate-900">{req.name}</span>
                    <span className="rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500">
                      {req.kind === "member"
                        ? jr.kindCode
                        : req.fromCrewName
                          ? formatMessage(jr.kindMoveFrom, { crew: req.fromCrewName })
                          : jr.kindMove}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {formatMessage(jr.requestedAt, { date: fmtDate(req.createdAt) })}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-slate-500">
                    {formatQuickPhone(req.phone) ? <span>📞 {formatQuickPhone(req.phone)}</span> : null}
                    {req.username ? <span>{formatMessage(jr.username, { username: req.username })}</span> : null}
                    {pbParts.length > 0 ? (
                      <span className="font-semibold text-slate-700">🏅 {pbParts.join(" · ")}</span>
                    ) : (
                      <span className="text-slate-400">{jr.pbNone}</span>
                    )}
                  </div>
                  {req.message ? <p className="mt-1 text-[11.5px] text-slate-600">“{req.message}”</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {state ? (
                    <span
                      data-testid={`join-decided-${key}`}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-[12px] font-extrabold ${
                        state.action === "approve"
                          ? "border-emerald-300 bg-emerald-100 text-emerald-700"
                          : "border-rose-300 bg-rose-100 text-rose-700"
                      }`}
                    >
                      {state.action === "approve" ? jr.approvedBadge : jr.rejectedBadge}
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-testid={`join-approve-${key}`}
                        onClick={() => void decide(req, "approve")}
                        className="btn-primary !px-3.5 !py-2 !text-[12px] active:scale-95"
                      >
                        {jr.approve}
                      </button>
                      <button
                        type="button"
                        data-testid={`join-reject-${key}`}
                        onClick={() => void decide(req, "reject")}
                        className="rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-[12px] font-bold text-slate-600 transition hover:border-rose-200 hover:text-rose-600 active:scale-95"
                      >
                        {jr.reject}
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {msg ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="join-requests-message"
          className={`mt-2.5 text-[12.5px] font-semibold ${msg.type === "ok" ? "text-emerald-700" : "text-rose-600"}`}
        >
          {msg.text}
        </p>
      ) : null}
    </section>
  );
}
