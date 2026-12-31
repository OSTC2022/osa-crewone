"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { MemberAvatar } from "@/components/member-avatar";
import { MemberNameButton } from "@/components/member-profile-modal";
import { MileageThemeBox } from "@/components/crew-card";
import {
  CREW_MONTHLY_TARGET_MAX_KM,
  CREW_MONTHLY_TARGET_MIN_KM,
  CREW_MONTHLY_TARGET_PRESETS,
} from "@/lib/crew-monthly-target";
import { getCrewMileageTheme } from "@/lib/crew-mileage-themes";
import { formatMessage, type Messages } from "@/lib/i18n/messages";
import { formatKm } from "@/lib/format";

export type CrewMileageMemberItem = {
  id: string;
  name: string;
  avatarUrl: string | null;
  avatarFrame?: string | null;
  crewRole: string;
  monthlyKm: number;
  runCount: number;
};

function roleTag(role: string, cm: Messages["crewMileage"]): string | null {
  if (role === "owner") return cm.roleOwner;
  if (role === "manager") return cm.roleAdmin;
  return null;
}

/**
 * 크루방 「📊 마일리지」 탭 — 이번 달 크루 합산 마일리지 · 월간 목표(한도) 설정 · 멤버별 기여 목록
 *  · 실제 개인 마일리지(crew_mileage_logs.distance_km 100%)를 크루원 기준으로 합산해 집계
 *  · 크루장·운영진·플랫폼 총관리자만 월간 목표를 바꿀 수 있다 (일반 크루원은 숫자만 조회)
 *  · 저장: POST /api/crew/monthly-target → crews.monthly_target_km → 카드 게이지·홈 MY CREW 즉시 갱신
 */
export function CrewMileagePanel({
  crewId,
  canManage,
  monthLabel,
  totalKm,
  initialTargetKm,
  initialTargetIsCustom,
  themeId,
  viewerId,
  members,
  prevMonthHref,
  nextMonthHref,
  memberCount,
}: {
  crewId: string;
  canManage: boolean;
  monthLabel: string;
  totalKm: number;
  initialTargetKm: number;
  initialTargetIsCustom: boolean;
  themeId?: string | null;
  viewerId: string;
  members: CrewMileageMemberItem[];
  prevMonthHref: string;
  nextMonthHref: string | null;
  memberCount: number;
}) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const cm = m.crewMileage;
  const fmtNum = (n: number) => n.toLocaleString(locale === "en" ? "en-US" : "ko-KR");
  const t = getCrewMileageTheme(themeId);
  const [targetKm, setTargetKm] = useState<number>(initialTargetKm);
  const [isCustom, setIsCustom] = useState<boolean>(initialTargetIsCustom);
  const [input, setInput] = useState<string>(String(initialTargetKm));
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const pctRaw = targetKm > 0 ? (totalKm / targetKm) * 100 : 0;
  const pct = Math.max(0, Math.min(100, Math.round(pctRaw)));
  const pctLabel = Math.round(pctRaw * 10) / 10;
  const done = targetKm > 0 && totalKm >= targetKm;
  const barStyle = {
    width: `${totalKm > 0 ? Math.max(pct, 4) : 0}%`,
    background: t.barBackground,
    ...(t.barGlow !== "none" ? { boxShadow: t.barGlow } : {}),
  };
  const maxKm = Math.max(members[0]?.monthlyKm ?? 0, 0.01);

  const inputNum = useMemo(() => Number(String(input).replace(/,/g, "").trim()), [input]);
  const inputValid =
    Number.isFinite(inputNum) &&
    inputNum >= CREW_MONTHLY_TARGET_MIN_KM &&
    inputNum <= CREW_MONTHLY_TARGET_MAX_KM;
  const dirty = inputValid && Math.round(inputNum * 10) / 10 !== targetKm;

  function flash(type: "ok" | "err", text: string) {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((cur) => (cur && cur.text === text ? null : cur));
    }, 2600);
  }

  async function saveTarget() {
    if (saving || !canManage) return;
    if (!inputValid) {
      flash("err", formatMessage(cm.errRange, { min: CREW_MONTHLY_TARGET_MIN_KM, max: fmtNum(CREW_MONTHLY_TARGET_MAX_KM) }));
      return;
    }
    const next = Math.round(inputNum * 10) / 10;
    setSaving(true);
    try {
      const res = await fetch("/api/crew/monthly-target", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, monthlyTargetKm: next }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        monthlyTargetKm?: number;
      };
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error || cm.errSave);
      }
      const saved = typeof data.monthlyTargetKm === "number" ? data.monthlyTargetKm : next;
      setTargetKm(saved);
      setIsCustom(true);
      setInput(String(saved));
      flash("ok", formatMessage(cm.savedMsg, { km: formatKm(saved) }));
      router.refresh();
    } catch (e) {
      flash("err", e instanceof Error ? e.message : cm.errSave);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="crew-mileage-tab">
      {/* 1) 이번 달 요약 카드 — 마일리지 창 색상 테마 연동 */}
      <section className="panel relative overflow-hidden p-4 sm:p-5" data-testid="mileage-summary">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-[17px] font-extrabold tracking-tight text-slate-900 sm:text-[19px]">
              {formatMessage(cm.title, { month: monthLabel })}
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
              {cm.subtitlePre}
              <b className="text-slate-700">{cm.subtitleBold}</b>
              {cm.subtitlePost}
            </p>
          </div>
          <span
            data-testid="mileage-achieved-badge"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold ring-1 ${
              done
                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                : "bg-blue-50 text-blue-700 ring-blue-200"
            }`}
          >
            {done ? cm.achieved : formatMessage(cm.achievedPct, { pct: pctLabel })}
          </span>
        </div>

        <MileageThemeBox
          theme={themeId}
          data-testid="mileage-summary-box"
          className="!mt-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-bold" style={{ color: t.subColor }}>
                {cm.sumThisMonth}
              </span>
              <span
                data-testid="mileage-total-km"
                className="text-[26px] leading-none font-extrabold tabular-nums sm:text-[30px]"
                style={{ color: t.kmColor }}
              >
                {formatKm(totalKm)}
                <span className="ml-0.5 text-[13px] font-bold" style={{ color: t.subColor }}>
                  km
                </span>
              </span>
            </div>
            <div className="flex items-baseline gap-1 text-[13px] font-extrabold tabular-nums sm:text-[14px]">
              <span className="text-xs font-bold" style={{ color: t.subColor }}>
                {cm.goalLabel}
              </span>
              <span data-testid="mileage-target-km" style={{ color: t.targetColor }}>
                {formatKm(targetKm)}km
              </span>
              <span className="ml-1" style={{ color: done ? t.doneColor : t.pctColor }}>
                {pct}%
              </span>
            </div>
          </div>
          <div
            className="mt-2.5 h-3 w-full overflow-hidden rounded-full"
            style={{ background: t.trackColor }}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label={cm.summaryAria}
            data-testid="mileage-summary-bar"
          >
            <div className="h-full rounded-full transition-[width] duration-500" style={barStyle} />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] font-semibold" style={{ color: t.subColor }}>
            <span>{formatMessage(cm.membersLine, { count: memberCount, month: monthLabel })}</span>
            <span>
              {formatMessage(cm.remaining, {
                type: isCustom ? cm.customGoal : cm.autoGoal,
                km: formatKm(Math.max(0, Math.round((targetKm - totalKm) * 10) / 10)),
              })}
            </span>
          </div>
        </MileageThemeBox>
      </section>

      {/* 2) 월간 목표(한도) 설정 — 크루장·운영진·플랫폼 총관리자만 수정, 일반 크루원은 조회만 */}
      <section className="panel relative overflow-hidden p-4 sm:p-5" data-testid="mileage-target-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-extrabold tracking-tight text-slate-900 sm:text-[16px]">{cm.goalSectionTitle}</h3>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
              {canManage
                ? formatMessage(cm.goalManageHint, {
                    min: CREW_MONTHLY_TARGET_MIN_KM,
                    max: fmtNum(CREW_MONTHLY_TARGET_MAX_KM),
                  })
                : cm.goalViewHint}
            </p>
          </div>
          {toast ? (
            <span
              role={toast.type === "err" ? "alert" : "status"}
              data-testid="mileage-toast"
              className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                toast.type === "ok"
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                  : "bg-rose-50 text-rose-600 ring-1 ring-rose-200"
              }`}
            >
              {toast.text}
            </span>
          ) : null}
        </div>

        {canManage ? (
          <div className="mt-3 space-y-2.5" data-testid="mileage-target-form">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={cm.presetGroupAria}>
              {CREW_MONTHLY_TARGET_PRESETS.map((p) => {
                const active = inputValid && Math.round(inputNum * 10) / 10 === p;
                return (
                  <button
                    key={p}
                    type="button"
                    data-testid={`mileage-preset-${p}`}
                    data-selected={active ? "true" : "false"}
                    aria-pressed={active}
                    disabled={saving}
                    onClick={() => {
                      setInput(String(p));
                      setToast(null);
                    }}
                    className={`inline-flex h-9 shrink-0 items-center rounded-xl border px-3 text-[12px] font-extrabold tabular-nums transition-colors disabled:opacity-60 ${
                      active
                        ? "border-blue-400 bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                        : "border-sky-100 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                    }`}
                  >
                    {formatKm(p)}km
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="inline-flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100 sm:max-w-[220px]">
                <span className="sr-only">{cm.goalInputSr}</span>
                <input
                  data-testid="mileage-target-input"
                  inputMode="decimal"
                  type="number"
                  min={CREW_MONTHLY_TARGET_MIN_KM}
                  max={CREW_MONTHLY_TARGET_MAX_KM}
                  step="1"
                  value={input}
                  disabled={saving}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setToast(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void saveTarget();
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent text-right text-[15px] font-extrabold tabular-nums text-slate-900 outline-none"
                  aria-label={cm.goalInputAria}
                />
                <span className="text-[12px] font-bold text-slate-500">km</span>
              </label>
              <button
                type="button"
                data-testid="mileage-target-save"
                disabled={saving || !dirty}
                onClick={() => void saveTarget()}
                className="btn-primary h-10 shrink-0 !px-4 !py-0 !text-[12.5px] disabled:opacity-50"
              >
                {saving ? cm.saving : cm.saveGoal}
              </button>
              <span className="text-[10.5px] font-semibold text-slate-400" data-testid="mileage-target-hint">
                {!inputValid
                  ? formatMessage(cm.hintRange, {
                      min: CREW_MONTHLY_TARGET_MIN_KM,
                      max: fmtNum(CREW_MONTHLY_TARGET_MAX_KM),
                    })
                  : dirty
                    ? formatMessage(cm.hintChange, { from: formatKm(targetKm), to: formatKm(inputNum) })
                    : cm.hintType}
              </span>
            </div>
          </div>
        ) : (
          <div
            data-testid="mileage-target-readonly"
            className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2.5 text-[12px] font-bold text-slate-600"
          >
            <span>
              {cm.readonlyGoal} <b className="text-slate-900">{formatKm(targetKm)}km</b>
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700 ring-1 ring-sky-100">
              {isCustom ? cm.customGoal : cm.autoGoal}
            </span>
            <span className="ml-auto text-[10.5px] font-semibold text-slate-400">{cm.readonlyOnly}</span>
          </div>
        )}
      </section>

      {/* 3) 월 이동 + 멤버별 기여 마일리지 목록 */}
      <section className="panel relative overflow-hidden p-4 sm:p-5" data-testid="mileage-members-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px] font-extrabold tracking-tight text-slate-900 sm:text-[16px]">{cm.membersTitle}</h3>
          <div className="flex items-center gap-1" data-testid="mileage-month-picker">
            <Link
              href={prevMonthHref}
              data-testid="mileage-month-prev"
              aria-label={cm.prevMonth}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 bg-white text-[12px] font-extrabold text-slate-600 hover:border-sky-300 hover:text-blue-700"
            >
              ◀
            </Link>
            <span
              data-testid="mileage-month-label"
              className="inline-flex h-8 min-w-[102px] items-center justify-center rounded-lg border border-sky-100 bg-sky-50 px-3 text-[12px] font-extrabold tabular-nums text-slate-800"
            >
              {monthLabel}
            </span>
            {nextMonthHref ? (
              <Link
                href={nextMonthHref}
                data-testid="mileage-month-next"
                aria-label={cm.nextMonth}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-100 bg-white text-[12px] font-extrabold text-slate-600 hover:border-sky-300 hover:text-blue-700"
              >
                ▶
              </Link>
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-50 bg-slate-50 text-[12px] font-extrabold text-slate-300"
              >
                ▶
              </span>
            )}
          </div>
        </div>

        {members.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-8 text-center text-[12.5px] text-slate-500">
            {cm.noMembers}
          </p>
        ) : (
          <ol className="mt-3 space-y-2" data-testid="mileage-member-list">
            {members.map((m, idx) => {
              const rank = idx + 1;
              const isSelf = m.id === viewerId;
              const role = roleTag(m.crewRole, cm);
              const barPct = Math.min(100, Math.max(0, (m.monthlyKm / maxKm) * 100));
              return (
                <li
                  key={m.id}
                  data-testid={`mileage-member-row-${m.id}`}
                  data-rank={rank}
                  data-self={isSelf ? "true" : "false"}
                  className={`rounded-2xl border px-2.5 py-2 transition-colors ${
                    isSelf ? "border-blue-300 bg-blue-50/70" : "border-sky-100 bg-white hover:border-sky-200"
                  }`}
                >
                  <MemberNameButton memberId={m.id} name={m.name} avatarUrl={m.avatarUrl} className="w-full">
                    <span className="flex w-full items-center gap-2.5">
                      <span className="w-5 shrink-0 text-center text-[13px] font-extrabold tabular-nums text-slate-500">
                        {rank <= 3 ? ["🥇", "🥈", "🥉"][rank - 1] : rank}
                      </span>
                      <MemberAvatar
                        name={m.name}
                        avatarUrl={m.avatarUrl}
                        size={34}
                        ring={false}
                        frame={m.avatarFrame ?? null}
                        testId={`mileage-member-avatar-${m.id}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1">
                          <span className="truncate text-[13px] font-extrabold text-slate-900">{m.name}</span>
                          {isSelf ? (
                            <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">{cm.me}</span>
                          ) : null}
                          {role ? (
                            <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-700">{role}</span>
                          ) : null}
                        </span>
                        <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-sky-50">
                          <span
                            className="block h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                            style={{ width: `${barPct}%` }}
                          />
                        </span>
                      </span>
                      <span className="shrink-0 text-right whitespace-nowrap">
                        <span className="block font-mono text-[13.5px] font-extrabold text-blue-600">
                          {m.monthlyKm.toFixed(1)}
                          <span className="ml-0.5 text-[10px] font-bold text-slate-500">km</span>
                        </span>
                        <span className="mt-0.5 block text-[10px] font-semibold text-slate-500">
                          {formatMessage(cm.runsCount, { count: m.runCount })}
                        </span>
                      </span>
                    </span>
                  </MemberNameButton>
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-3 text-center text-[10.5px] text-slate-400">
          {formatMessage(cm.footnote, { month: monthLabel })}
        </p>
      </section>
    </div>
  );
}
