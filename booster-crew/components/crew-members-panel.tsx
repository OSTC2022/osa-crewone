"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { JoinRequestsPanel } from "@/components/join-requests-panel";
import { MemberNameButton } from "@/components/member-profile-modal";
import { MemberAvatar } from "@/components/member-avatar";
import { attendanceDateLabel, shiftDateKey } from "@/lib/attendance";
import { formatKm } from "@/lib/format";
import type { PendingJoinItem } from "@/lib/join-requests";

/** 멤버 탭 출석 날짜 선택기 초기값 — 선택한 날짜(기본 오늘)의 정기런 행·출석 인정 크루원 id */
export type MemberAttendanceInitial = {
  /** 선택한 날짜 YYYY-MM-DD (기본 오늘, KST) */
  date: string;
  /** 오늘(YST) — 다음 날짜 이동 제한·오늘 배지 기준 */
  today: string;
  /** 그 날짜 훈련표 정기런 행 id (없으면 null — 출석을 누르면 만들어짐) */
  dayId: string | null;
  /** 그 날짜 출석 인정 크루원 id 목록 */
  attendedMemberIds: string[];
};

export type RoomMemberItem = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  /** 개인 원형 프로필 테두리 프리셋 id (lib/avatar-frames.ts) */
  avatarFrame?: string | null;
  crewRole: "owner" | "manager" | "member" | string;
  pb5k: string | null;
  pb10k: string | null;
  pbHalf: string | null;
  pbFull: string | null;
  monthlyKm: number;
  totalKm: number;
  /** 이번 달 정기런 출석 인정 횟수 */
  attendanceCount?: number;
  garminConnected: boolean;
  joinedAt: string;
};

function roleBadge(role: string) {
  if (role === "owner") {
    return (
      <span className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10.5px] font-extrabold text-white">
        👑 크루장
      </span>
    );
  }
  if (role === "manager") {
    return (
      <span className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700">
        운영진
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-600">
      크루원
    </span>
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}.${g("month")}.${g("day")}`;
}

export function CrewMembersPanel({
  crewId,
  members,
  pendingRequests,
  viewerId,
  viewerRole,
  canManage,
  canAssignRoles,
  viewerIsAdmin = false,
  attendanceInitial,
}: {
  /** 보고 있는 크루 id — 크루 나가기 시 해당 크루 소속만 나가도록 */
  crewId?: string;
  members: RoomMemberItem[];
  pendingRequests: PendingJoinItem[];
  viewerId: string;
  viewerRole: string;
  canManage: boolean;
  /** 직급 변경(운영진 임명/해제·크루장 위임) 가능 여부 — 크루장 또는 플랫폼 총괄 관리자 */
  canAssignRoles?: boolean;
  /** 플랫폼 총괄 관리자 — 크루장이 아니어도 크루장 위임(지정) 가능 */
  viewerIsAdmin?: boolean;
  /** 멤버 탭 출석 날짜 선택기·토글 초기 상태 (날짜 기본 오늘) */
  attendanceInitial?: MemberAttendanceInitial;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [transferTarget, setTransferTarget] = useState<{ id: string; name: string } | null>(null);
  const [transferDemote, setTransferDemote] = useState<"manager" | "member">("manager");
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // 낙관적 UI 오버라이드 — 역할 변경·내보내기를 서버 새로고침 없이 즉시 반영(실패 시 롤백)
  const [roleOverrides, setRoleOverrides] = useState<Record<string, string>>({});
  const [removedIds, setRemovedIds] = useState<Record<string, boolean>>({});
  // 멤버 탭 출석 — 선택한 날짜(기본 오늘)의 출석 불 켜짐/꺼짐 상태
  const attToday = attendanceInitial?.today ?? "";
  const [attDate, setAttDate] = useState(attendanceInitial?.date ?? attToday);
  const [attDayId, setAttDayId] = useState<string | null>(attendanceInitial?.dayId ?? null);
  const [attendedIds, setAttendedIds] = useState<string[]>(attendanceInitial?.attendedMemberIds ?? []);
  const [attLoading, setAttLoading] = useState(false);
  const [attBusyId, setAttBusyId] = useState<string | null>(null);
  const attendedSet = new Set(attendedIds);

  /** 출석 날짜 이동 (◀ ▶ · 날짜 입력 · 오늘) — `/api/crew/attendance` 로 그 날짜 출석 상태를 불러온다 */
  async function changeAttendanceDate(nextRaw: string) {
    const next = /^\d{4}-\d{2}-\d{2}$/.test(nextRaw) ? nextRaw : attToday;
    if (!next || next === attDate || attLoading) return;
    if (attToday && next > attToday) return; // 미래 날짜는 선택하지 않는다
    if (!crewId) return;
    setAttDate(next);
    setAttLoading(true);
    setMsg(null);
    try {
      const res = await fetch(
        `/api/crew/attendance?crewId=${encodeURIComponent(crewId)}&date=${encodeURIComponent(next)}`,
        { cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        dayId?: string | null;
        attendedMemberIds?: string[];
      };
      if (!res.ok || data.ok !== true) throw new Error(data.error || "출석 현황을 불러오지 못했어요.");
      setAttDayId(data.dayId ?? null);
      setAttendedIds(Array.isArray(data.attendedMemberIds) ? data.attendedMemberIds : []);
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : "출석 현황을 불러오지 못했어요." });
      setAttDayId(null);
      setAttendedIds([]);
    } finally {
      setAttLoading(false);
    }
  }

  /** 출석 불 켜기/끄기 (크루장·운영진) — 누르는 즉시 낙관적 반영 후 서버 toggle-date-attendance */
  async function toggleMemberAttendance(m: RoomMemberItem) {
    if (!canManage || attBusyId || attLoading || !crewId) return;
    const prev = attendedIds;
    const wasAttended = prev.includes(m.id);
    setAttBusyId(m.id);
    setMsg(null);
    setAttendedIds(wasAttended ? prev.filter((id) => id !== m.id) : [...prev, m.id]);
    try {
      const data = await postApi(
        "/api/crew/training",
        { crewId, action: "toggle-date-attendance", date: attDate, memberId: m.id },
        `att-${m.id}`,
      );
      const nextIds = Array.isArray(data.attendedMemberIds) ? (data.attendedMemberIds as string[]) : [];
      setAttendedIds(nextIds);
      if (typeof data.dayId === "string") setAttDayId(data.dayId);
      setMsg({
        type: "ok",
        text:
          data.attended === true
            ? `✅ ${m.name} 님 ${attendanceDateLabel(attDate)} 출석 — 불이 켜졌어요 (출석률·출석 랭킹 반영)`
            : `${m.name} 님 ${attendanceDateLabel(attDate)} 출석을 꼈어요 (출석 제외)`,
      });
      router.refresh(); // 이번 달 출석 횟수 등 서버 집계 새로고침
    } catch (err) {
      setAttendedIds(prev); // 실패 시 롤백
      setMsg({ type: "err", text: err instanceof Error ? err.message : "출석을 처리하지 못했습니다." });
    } finally {
      setAttBusyId(null);
    }
  }

  const isOwner = viewerRole === "owner";
  const canRoleManage = canAssignRoles ?? isOwner;
  const canTransferOwner = isOwner || viewerIsAdmin;

  // 성공 토스트는 3.5초 뒤 자동으로 사라진다 (실패 메시지는 유지)
  useEffect(() => {
    if (!msg || msg.type !== "ok") return;
    const timer = window.setTimeout(() => setMsg(null), 3500);
    return () => window.clearTimeout(timer);
  }, [msg]);
  const q = query.trim().toLowerCase();
  const effectiveMembers = members
    .filter((m) => !removedIds[m.id])
    .map((m) => (roleOverrides[m.id] ? { ...m, crewRole: roleOverrides[m.id] } : m));
  const filtered = q ? effectiveMembers.filter((m) => m.name.toLowerCase().includes(q)) : effectiveMembers;

  async function postApi(url: string, body: Record<string, unknown>, key: string) {
    setBusy(key);
    setMsg(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || data.ok !== true) {
      throw new Error(typeof data.error === "string" ? data.error : "처리하지 못했습니다.");
    }
    return data;
  }

  async function setRole(m: RoomMemberItem, role: "manager" | "member") {
    const prev = roleOverrides[m.id] ?? m.crewRole;
    // 즉시 반영 (0ms) → 실패 시 롤백
    setRoleOverrides((o) => ({ ...o, [m.id]: role }));
    setMsg(null);
    try {
      await postApi("/api/crew/roles", { action: "set-role", memberId: m.id, role, ...(crewId ? { crewId } : {}) }, `role-${m.id}`);
      setMsg({ type: "ok", text: role === "manager" ? `${m.name} 님을 운영진으로 임명했습니다.` : `${m.name} 님의 운영진을 해제했습니다.` });
    } catch (err) {
      setRoleOverrides((o) => ({ ...o, [m.id]: prev }));
      setMsg({ type: "err", text: err instanceof Error ? err.message : "처리하지 못했습니다." });
    } finally {
      setBusy(null);
    }
  }

  /** 직급 변경 드롭다운 — 크루원/운영진은 즉시 반영(낙관적), 크루장 위임은 확인 모달 */
  function onRoleSelect(m: RoomMemberItem, value: string) {
    if (value === "transfer") {
      if (!canTransferOwner) return;
      setTransferDemote("manager");
      setTransferTarget({ id: m.id, name: m.name });
      return;
    }
    if ((value === "manager" || value === "member") && value !== m.crewRole) {
      void setRole(m, value);
    }
  }

  async function confirmTransfer() {
    if (!transferTarget) return;
    const target = transferTarget;
    setTransferTarget(null);
    // 낙관적 오버라이드 — 크루장 본인이 위임할 때만 본인 역할도 바뀐다 (플랫폼 총관리자는 본인 역할 유지)
    setRoleOverrides((o) => {
      const next: Record<string, string> = { ...o, [target.id]: "owner" };
      if (isOwner) next[viewerId] = transferDemote;
      return next;
    });
    setMsg(null);
    try {
      await postApi(
        "/api/crew/roles",
        { action: "transfer", memberId: target.id, demoteTo: transferDemote, ...(crewId ? { crewId } : {}) },
        "transfer",
      );
      const demoteLabel = transferDemote === "member" ? "일반 크루원" : "운영진";
      setMsg({
        type: "ok",
        text: isOwner
          ? `${target.name} 님에게 크루장을 넘겼습니다.${transferDemote === "member" ? " 이제 일반 크루원입니다." : " 이제 운영진입니다."}`
          : `${target.name} 님을 새 크루장으로 지정했습니다. 기존 크루장은 ${demoteLabel}(으)로 전환됐습니다.`,
      });
      router.refresh();
    } catch (err) {
      setRoleOverrides((o) => {
        const next = { ...o };
        delete next[target.id];
        if (isOwner) delete next[viewerId];
        return next;
      });
      setMsg({ type: "err", text: err instanceof Error ? err.message : "처리하지 못했습니다." });
    } finally {
      setBusy(null);
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return;
    const target = removeTarget;
    setRemoveTarget(null);
    // 즉시 목록에서 숨김 → 실패 시 롤백
    setRemovedIds((o) => ({ ...o, [target.id]: true }));
    setMsg(null);
    try {
      await postApi("/api/crew/members/remove", { memberId: target.id, ...(crewId ? { crewId } : {}) }, "remove");
      setMsg({ type: "ok", text: `${target.name} 님을 크루에서 내보냈습니다.` });
    } catch (err) {
      setRemovedIds((o) => {
        const next = { ...o };
        delete next[target.id];
        return next;
      });
      setMsg({ type: "err", text: err instanceof Error ? err.message : "처리하지 못했습니다." });
    } finally {
      setBusy(null);
    }
  }

  async function leaveCrew() {
    setBusy("leave");
    setMsg(null);
    try {
      const res = await fetch("/api/crew/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(crewId ? { crewId } : {}),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "크루를 나가지 못했습니다.");
      }
      router.push("/home");
      router.refresh();
    } catch (err) {
      setMsg({ type: "err", text: err instanceof Error ? err.message : "크루를 나가지 못했습니다." });
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5" data-testid="crew-members-panel">
      {canManage ? <JoinRequestsPanel requests={pendingRequests} /> : null}

      <section className="panel p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[16px] font-extrabold text-slate-900" data-testid="room-member-count">
              👥 크루 멤버 <span className="text-blue-600">{effectiveMembers.length}명</span>
            </h2>
            <p className="mt-0.5 text-[12px] text-slate-500">
              이름을 누르면 프로필이 열립니다. 이번 달·누적 거리와 가민 연동까지 한눈에 보여요.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <input
              data-testid="member-search"
              className="field !py-2 !text-[12.5px]"
              placeholder="🔎 크루원 이름 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="크루원 검색"
            />
          </div>
        </div>

        {attendanceInitial ? (
          <div
            className="mt-3 rounded-2xl border border-blue-100 bg-blue-50/50 px-3 py-2.5"
            data-testid="member-attendance-bar"
            data-date={attDate}
            data-day-id={attDayId ?? ""}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[12px] font-extrabold text-slate-800">✅ 정기런 출석</span>
                <span
                  className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-extrabold text-emerald-700"
                  data-testid="member-attendance-count"
                >
                  출석 <span className="tabular-nums">{attendedIds.length}</span>명 / {effectiveMembers.length}명
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="출석 날짜 선택">
                <button
                  type="button"
                  data-testid="member-attendance-prev"
                  aria-label="이전 날짜"
                  disabled={attLoading}
                  onClick={() => void changeAttendanceDate(shiftDateKey(attDate, -1))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-white text-[12px] text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-40"
                >
                  ◀
                </button>
                <span
                  data-testid="member-attendance-date-label"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-100 bg-white px-2 text-[12px] font-extrabold tabular-nums text-slate-800"
                >
                  📅 {attendanceDateLabel(attDate)}
                  {attDate === attendanceInitial.today ? (
                    <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-white">
                      오늘
                    </span>
                  ) : null}
                </span>
                <button
                  type="button"
                  data-testid="member-attendance-next"
                  aria-label="다음 날짜"
                  disabled={attLoading || attDate >= attendanceInitial.today}
                  onClick={() => void changeAttendanceDate(shiftDateKey(attDate, 1))}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-white text-[12px] text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-40"
                >
                  ▶
                </button>
                <input
                  type="date"
                  data-testid="member-attendance-date-input"
                  aria-label="출석 날짜 직접 선택"
                  value={attDate}
                  max={attendanceInitial.today}
                  disabled={attLoading}
                  onChange={(e) => {
                    if (e.target.value) void changeAttendanceDate(e.target.value);
                  }}
                  className="h-8 rounded-lg border border-sky-200 bg-white px-2 text-[12px] font-bold tabular-nums text-slate-700"
                />
                {attDate !== attendanceInitial.today ? (
                  <button
                    type="button"
                    data-testid="member-attendance-today"
                    disabled={attLoading}
                    onClick={() => void changeAttendanceDate(attendanceInitial.today)}
                    className="inline-flex h-8 items-center rounded-lg border border-blue-200 bg-white px-2 text-[11.5px] font-extrabold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                  >
                    오늘
                  </button>
                ) : null}
              </div>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed font-semibold text-slate-500">
              {canManage
                ? "각 크루원의 [출석] 버튼을 누르면 불이 켜지고 그 날짜 출석으로 인정돼요. 다시 누르면 꺼지며 출석에서 빠져요. 출석률·출석 랭킹에 함께 반영됩니다."
                : "크루장·운영진이 선택한 날짜의 출석 현황이에요. 출석 체크는 크루장·운영진만 할 수 있어요."}
              {attLoading ? <span className="ml-1.5 text-blue-700">불러오는 중…</span> : null}
            </p>
          </div>
        ) : null}

        {msg ? (
          <p
            data-testid="members-panel-message"
            role="status"
            aria-live="polite"
            className={`mt-3 rounded-xl px-3 py-2 text-[12.5px] font-semibold ${msg.type === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"}`}
          >
            {msg.text}
          </p>
        ) : null}

        {filtered.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-6 text-center text-[12.5px] text-slate-500">
            {q ? `'${query.trim()}' 이름의 크루원이 없습니다.` : "아직 크루원이 없습니다."}
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {filtered.map((m) => {
              const pbText = [
                m.pb5k ? `5K ${m.pb5k}` : null,
                m.pb10k ? `10K ${m.pb10k}` : null,
                m.pbHalf ? `하프 ${m.pbHalf}` : null,
                m.pbFull ? `풀 ${m.pbFull}` : null,
              ]
                .filter(Boolean)
                .join(" · ");
              const isSelf = m.id === viewerId;
              // 직급 변경 — 크루장 또는 플랫폼 총괄 관리자, 대상이 크루장이 아니고 본인이 아닐 때
              const canChangeRole = canRoleManage && m.crewRole !== "owner" && !isSelf;
              const canRemove = canManage && m.crewRole !== "owner" && !isSelf && (m.crewRole !== "manager" || isOwner);
              return (
                <li
                  key={m.id}
                  data-testid={`member-row-${m.id}`}
                  className="flex flex-col gap-2.5 rounded-2xl border border-sky-100 bg-white px-3.5 py-3 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <MemberAvatar
                      name={m.name}
                      avatarUrl={m.avatarUrl ?? null}
                      size={40}
                      frame={m.avatarFrame ?? null}
                      testId={`member-row-avatar-${m.id}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MemberNameButton
                          memberId={m.id}
                          name={m.name}
                          avatarUrl={m.avatarUrl ?? null}
                          showAvatar={false}
                          className="text-[13.5px] font-extrabold text-slate-900 hover:text-blue-700 hover:underline"
                        />
                        {roleBadge(m.crewRole)}
                        {isSelf ? (
                          <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">나</span>
                        ) : null}
                        {m.garminConnected ? (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            ⌚ 가민 연동
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-slate-500">
                        <span>
                          이번 달 <b className="text-blue-700">{formatKm(m.monthlyKm)}km</b>
                        </span>
                        <span>
                          ✅ 출석 <b className="text-emerald-700">{m.attendanceCount ?? 0}회</b>
                        </span>
                        <span>
                          누적 <b className="text-slate-800">{formatKm(m.totalKm)}km</b>
                        </span>
                        {pbText ? <span className="text-slate-600">🏅 {pbText}</span> : <span className="text-slate-400">PB 미입력</span>}
                        <span className="text-slate-400">가입 {fmtDate(m.joinedAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {attendanceInitial ? (
                      canManage ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={attendedSet.has(m.id)}
                          aria-label={`${m.name} 출석 ${attendedSet.has(m.id) ? "끄기" : "켜기"}`}
                          data-testid={`member-attendance-toggle-${m.id}`}
                          data-attended={attendedSet.has(m.id) ? "true" : "false"}
                          disabled={attBusyId !== null || attLoading}
                          onClick={() => void toggleMemberAttendance(m)}
                          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-extrabold whitespace-nowrap transition active:scale-95 disabled:opacity-60 ${
                            attendedSet.has(m.id)
                              ? "border-blue-500 bg-gradient-to-r from-blue-600 to-sky-500 text-white shadow-[0_6px_16px_-8px_rgba(37,99,235,0.85)]"
                              : "border-slate-200 bg-slate-100 text-slate-500 hover:border-sky-300 hover:text-blue-700"
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`h-2 w-2 rounded-full ${
                              attendedSet.has(m.id)
                                ? "bg-emerald-300 shadow-[0_0_8px_2px_rgba(110,231,183,0.95)]"
                                : "bg-slate-300"
                            }`}
                          />
                          출석 {attBusyId === m.id ? "…" : attendedSet.has(m.id) ? "ON" : "OFF"}
                        </button>
                      ) : (
                        <span
                          data-testid={`member-attendance-state-${m.id}`}
                          data-attended={attendedSet.has(m.id) ? "true" : "false"}
                          className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2 text-[11px] font-extrabold whitespace-nowrap ${
                            attendedSet.has(m.id)
                              ? "border-blue-300 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-slate-50 text-slate-400"
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`h-2 w-2 rounded-full ${attendedSet.has(m.id) ? "bg-blue-500" : "bg-slate-300"}`}
                          />
                          {attendedSet.has(m.id) ? "출석" : "미출석"}
                          {isSelf ? " · 나" : ""}
                        </span>
                      )
                    ) : null}
                    {canChangeRole || canRemove ? (
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        data-testid={`member-role-actions-${m.id}`}
                      >
                        {canChangeRole ? (
                          <label className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-extrabold text-blue-700">
                            <span aria-hidden="true">🎖️</span>
                            <span className="sr-only">{m.name} 직급 변경</span>
                            <select
                              data-testid={`member-role-select-${m.id}`}
                              aria-label={`${m.name} 직급 변경`}
                              disabled={busy !== null}
                              value={m.crewRole === "manager" ? "manager" : "member"}
                              onChange={(e) => onRoleSelect(m, e.target.value)}
                              className="bg-transparent text-[11.5px] font-extrabold text-blue-700 outline-none disabled:opacity-50"
                            >
                              <option value="member">크루원</option>
                              <option value="manager">운영진</option>
                              {canTransferOwner ? <option value="transfer">👑 크루장 위임…</option> : null}
                            </select>
                          </label>
                        ) : null}
                        {canRemove ? (
                          <button
                            type="button"
                            data-testid={`room-remove-member-${m.id}`}
                            disabled={busy !== null}
                            onClick={() => setRemoveTarget({ id: m.id, name: m.name })}
                            className="rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-slate-500 hover:border-rose-200 hover:text-rose-600"
                          >
                            내보내기
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-sky-100 pt-3">
          <span className="text-[11.5px] text-slate-400">
            {isOwner
              ? "크루장: 직급 변경·크루장 위임·내보내기 가능"
              : canRoleManage
                ? "플랫폼 총관리자: 직급 변경·크루장 위임·내보내기 가능"
                : canManage
                  ? "운영진: 일반 크루원 내보내기 가능"
                  : "멤버 목록은 크루원 누구나 볼 수 있어요"}
          </span>
          <button
            type="button"
            data-testid="room-leave-crew-btn"
            onClick={() => setConfirmLeave(true)}
            className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-[11.5px] font-bold text-rose-600 hover:bg-rose-50"
          >
            크루 나가기
          </button>
        </div>
      </section>

      {/* 크루장 위임 확인 모달 */}
      <CrewModal
        open={Boolean(transferTarget)}
        onOpenChange={(open) => {
          if (!open) setTransferTarget(null);
        }}
        maxWidthClass="max-w-md"
        title="👑 크루장 위임"
        description={
          transferTarget
            ? isOwner
              ? `${transferTarget.name} 님에게 크루장을 넘기면 크루 정보·시즌·크루원·운영진 관리 권한이 ${transferTarget.name} 님에게 넘어갑니다.`
              : `${transferTarget.name} 님을 새 크루장으로 지정합니다. 현재 크루장은 아래에서 고른 역할로 전환됩니다.`
            : undefined
        }
      >
        <div className="space-y-3" data-testid="room-transfer-modal">
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-[12.5px] font-bold text-slate-700">
              <input
                type="radio"
                name="room-transfer-demote"
                data-testid="room-transfer-demote-manager"
                checked={transferDemote === "manager"}
                onChange={() => setTransferDemote("manager")}
              />
              {isOwner ? "넘긴 뒤 나는 운영진으로" : "현재 크루장 → 운영진"}
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-[12.5px] font-bold text-slate-700">
              <input
                type="radio"
                name="room-transfer-demote"
                data-testid="room-transfer-demote-member"
                checked={transferDemote === "member"}
                onChange={() => setTransferDemote("member")}
              />
              {isOwner ? "넘긴 뒤 나는 일반 크루원으로" : "현재 크루장 → 일반 크루원"}
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost !py-2 !text-[12.5px]" onClick={() => setTransferTarget(null)}>
              취소
            </button>
            <button
              type="button"
              data-testid="room-transfer-confirm"
              disabled={busy === "transfer"}
              onClick={() => void confirmTransfer()}
              className="btn-primary !py-2 !text-[12.5px]"
            >
              {busy === "transfer" ? "넘기는 중…" : "크루장 넘기기"}
            </button>
          </div>
        </div>
      </CrewModal>

      {/* 내보내기 확인 모달 */}
      <CrewModal
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        maxWidthClass="max-w-md"
        title="크루원 내보내기"
        description={removeTarget ? `${removeTarget.name} 님을 이 크루에서 내보낼까요? 계정은 유지되고 무소속 회원이 됩니다.` : undefined}
      >
        <div className="flex justify-end gap-2" data-testid="room-remove-modal">
          <button type="button" className="btn-ghost !py-2 !text-[12.5px]" onClick={() => setRemoveTarget(null)}>
            취소
          </button>
          <button
            type="button"
            data-testid="room-remove-confirm"
            disabled={busy === "remove"}
            onClick={() => void confirmRemove()}
            className="rounded-xl bg-rose-500 px-4 py-2 text-[12.5px] font-extrabold text-white hover:bg-rose-600 disabled:opacity-50"
          >
            {busy === "remove" ? "내보내는 중…" : "내보내기"}
          </button>
        </div>
      </CrewModal>

      {/* 크루 나가기 확인 모달 */}
      <CrewModal
        open={confirmLeave}
        onOpenChange={(open) => {
          if (!open) setConfirmLeave(false);
        }}
        maxWidthClass="max-w-md"
        title="🚪 정말 크루를 나가시겠어요?"
        description="나가면 이 크루의 크루방·훈련표·대회 일정을 볼 수 없게 됩니다."
      >
        <div className="space-y-3" data-testid="room-leave-modal">
          {viewerRole === "owner" ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800">
              {members.length > 1
                ? "먼저 다른 크루원에게 크루장을 위임한 뒤 나갈 수 있습니다."
                : "혼자 남은 크루장입니다. 나가면 이 크루의 데이터가 정리됩니다."}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost !py-2 !text-[12.5px]" onClick={() => setConfirmLeave(false)}>
              취소
            </button>
            <button
              type="button"
              data-testid="room-leave-confirm"
              disabled={busy === "leave"}
              onClick={() => void leaveCrew()}
              className="rounded-xl bg-rose-500 px-4 py-2 text-[12.5px] font-extrabold text-white hover:bg-rose-600 disabled:opacity-50"
            >
              {busy === "leave" ? "나가는 중…" : "크루 나가기"}
            </button>
          </div>
        </div>
      </CrewModal>
    </div>
  );
}
