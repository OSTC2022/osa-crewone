"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import type { MyJoinApplicationItem } from "@/lib/join-requests";
import { formatMessage } from "@/lib/i18n/messages";

function statusMeta(status: string, labels: { pending: string; approved: string; rejected: string }): { label: string; cls: string } {
  if (status === "pending") return { label: labels.pending, cls: "bg-amber-50 text-amber-700 border-amber-200" };
  if (status === "approved") return { label: labels.approved, cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  return { label: labels.rejected, cls: "bg-rose-50 text-rose-600 border-rose-200" };
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}.${g("month")}.${g("day")}`;
}

export function MyJoinApplications({
  items,
  canApply = true,
  showApplyForm = true,
  applyLimitReached = false,
  embedded = false,
}: {
  items: MyJoinApplicationItem[];
  canApply?: boolean;
  showApplyForm?: boolean;
  /** 승인+대기 합계 2개 크루로 꽉 참 — 추가 신청 폼 대신 안내 */
  applyLimitReached?: boolean;
  /** 다른 카드 안에 구분선 아래로 들어갈 때 — 자체 panel 상자·여백 없이 내용만 (무소속 러너 통합 카드) */
  embedded?: boolean;
}) {
  const router = useRouter();
  const { m } = useI18n();
  const jm = m.joinApps;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function post(body: Record<string, unknown>, key: string) {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/crew/join-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : jm.errRequest);
      }
      if (data.loggedOut) {
        router.push("/login?reset=1");
        router.refresh();
        return;
      }
      router.refresh();
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : jm.errRequest });
    } finally {
      setBusy(null);
    }
  }

  async function cancel(item: MyJoinApplicationItem) {
    await post(
      { action: item.kind === "member" ? "cancel-signup" : "cancel", id: item.id },
      `cancel-${item.id}`,
    );
  }

  async function applyByCode(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean) {
      setMsg({ type: "err", text: jm.errCodeRequired });
      return;
    }
    setBusy("apply");
    setMsg(null);
    try {
      const res = await fetch("/api/crew/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : jm.errApply);
      }
      const crew = data.crew as { name?: string } | undefined;
      setMsg({ type: "ok", text: formatMessage(jm.applied, { crew: crew?.name ?? jm.crewFallback }) });
      setCode("");
      router.refresh();
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : jm.errApply });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      className={embedded ? "relative mt-4 border-t border-sky-100 pt-4" : "panel p-4 sm:p-5"}
      data-testid="my-join-applications"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14.5px] font-extrabold text-slate-900">{jm.title}</h2>
        <span className="text-[11px] text-slate-400">{jm.sub}</span>
      </div>

      {items.length === 0 ? (
        <p className="mt-2 text-[12.5px] text-slate-500">{jm.empty}</p>
      ) : (
        <ul className="mt-2.5 space-y-2">
          {items.map((it) => {
            const st = statusMeta(it.status, { pending: jm.stPending, approved: jm.stApproved, rejected: jm.stRejected });
            return (
              <li
                key={`${it.kind}-${it.id}`}
                data-testid={`join-app-row-${it.id}`}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/40 px-3 py-2.5"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: it.crewColor }} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-extrabold text-slate-900">{it.crewName}</span>
                <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${st.cls}`}>{st.label}</span>
                <span className="text-[11px] text-slate-400">{formatMessage(jm.appliedOn, { date: fmtDate(it.createdAt) })}</span>
                {it.status === "pending" ? (
                  <button
                    type="button"
                    data-testid={`join-cancel-${it.id}`}
                    disabled={busy === `cancel-${it.id}`}
                    onClick={() => void cancel(it)}
                    className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:border-rose-200 hover:text-rose-600"
                  >
                    {busy === `cancel-${it.id}` ? jm.canceling : jm.cancel}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {showApplyForm ? (
        applyLimitReached ? (
          <p
            data-testid="apply-limit-reached"
            className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] font-bold text-amber-800"
          >
            {jm.limitReached}
          </p>
        ) : canApply ? (
          <form onSubmit={applyByCode} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              data-testid="apply-code-input"
              className="field font-mono uppercase tracking-[0.12em]"
              placeholder={jm.codePh}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))}
              aria-label={jm.codeAria}
            />
            <button type="submit" data-testid="apply-code-btn" disabled={busy === "apply"} className="btn-primary shrink-0 !py-2.5 !text-[12.5px]">
              {busy === "apply" ? jm.applying : jm.apply}
            </button>
          </form>
        ) : (
          <p className="mt-3 text-[12px] text-slate-500">{jm.waitApproval}</p>
        )
      ) : null}

      {msg ? (
        <p className={`mt-2 text-[12px] font-semibold ${msg.type === "ok" ? "text-emerald-700" : "text-rose-600"}`} data-testid="apply-message">
          {msg.text}
        </p>
      ) : null}
    </section>
  );
}
