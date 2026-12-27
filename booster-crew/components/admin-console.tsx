"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { AdminQuickAccessWidget } from "@/components/admin-quick-access";
import { GarminOneStepImportCard } from "@/components/garmin-onestep-import-card";
import {
  ADMIN_MEMBER_SORT_LABEL,
  adminMemberSortDefaultDir,
  adminMemberSortSummaryLabel,
  compareAdminMembers,
  type AdminMemberSort,
  type QuickSignupMethod,
  type QuickSortDir,
} from "@/lib/admin-quick-access";
import { CopyButton } from "@/components/copy-button";
import { ConfirmDeleteModal } from "@/components/confirm-delete-modal";
import { MemberProfileModal } from "@/components/member-profile-modal";
import { SignupMethodBadges } from "@/components/signup-method-badge";
import { formatBirthGender, genderDigitLabel } from "@/lib/account";
import { formatKm, formatPhone } from "@/lib/format";
import { formatInviteConversionRate, inviteLinkUrl, type InviteLinkStat } from "@/lib/invite-links";
import { formatKstDateTime, formatKoreanDate } from "@/lib/kst";
import {
  CREW_APPROVAL_THRESHOLD,
  CREW_PLANS,
  SUBSCRIPTION_EVENT_LABEL,
  SUBSCRIPTION_STATUS_LABEL,
  getPlan,
} from "@/lib/plans";
import { SeasonCountdown } from "@/components/season-countdown";
import { ACTIVITY_CATEGORIES, CATEGORY_LABELS } from "@/lib/rules";
import { SEASON_PHASE_LABEL, type SeasonPhase } from "@/lib/season";
import type { CrewSubscriptionStatus } from "@/lib/types";

type CrewRowView = {
  id: string;
  name: string;
  inviteCode: string;
  plan: string;
  status: CrewSubscriptionStatus;
  approvalStatus: string;
  region: string;
  regionCity: string;
  mainSpot: string;
  description: string;
  createdAt: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  memberCount: number;
  ownerName: string;
  totalKm: number;
  recentRunCount: number;
  recentKm: number;
  joinedSeason: boolean;
  /** 운영자 꾸미기 전체 해금(테스터 혜택) — MY CREW 카드 꾸미기 잠금 해제 여부 */
  cardUnlockAll: boolean;
};

type MemberMembershipView = {
  crewId: string;
  crewName: string;
  crewColor: string;
  role: string;
  joinStatus: string;
  isPrimary: boolean;
  isCompetitionCrew: boolean;
};

type MemberRowView = {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  /** 가입·로그인 수단(카카오·구글·네이버·일반) — 통합 조회 배지·관리 모달 */
  signupMethods: QuickSignupMethod[];
  crewId: string;
  crewName: string;
  crewColor: string;
  crewRole: string;
  platformRole: string;
  birthDate6: string;
  genderDigit: string;
  address: string;
  pb5k: string;
  pb10k: string;
  pbHalf: string;
  pbFull: string;
  garminConnected: boolean;
  totalKm: number;
  /** 이번 달 마일리지(km) — 회원 프로필 카드와 같은 기준(활동일 KST 월) */
  monthKm: number;
  createdAt: string;
  /** 마지막 접속 시각(ISO) — 한 번도 접속한 적 없으면 null */
  lastActiveAt: string | null;
  /** 운영자 꾸미기 전체 해금(테스터 혜택) — MY CARD 꾸미기 잠금 해제 여부 */
  cardUnlockAll: boolean;
  /** 회원의 전체 크루 소속(최대 2개) — 주 크루 우선 */
  memberships: MemberMembershipView[];
};

type SeasonView = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  startsAt: string;
  endsAt: string;
  startsAtLocal: string;
  endsAtLocal: string;
  status: string;
  phase: SeasonPhase;
  allowedTypes: string[];
  minDistanceKm: number | null;
  dailyMaxKm: number | null;
  weekendBonusMultiplier: number | null;
  isActive: boolean;
  current: boolean;
};

type ResetRequestView = {
  id: string;
  memberName: string;
  username: string;
  email: string;
  contact: string;
  createdAt: string;
  expiresAt: string;
  resetUrl: string;
};

type Props = {
  crewRows: CrewRowView[];
  memberRows: MemberRowView[];
  inviteLinks: InviteLinkStat[];
  betaInstantCrewApproval: boolean;
  myCrewId: string;
  seasons: SeasonView[];
  resetRequests: ResetRequestView[];
  events: { id: string; crewName: string; eventType: string; plan: string | null; note: string | null; createdAt: string }[];
  summary: {
    totalCrews: number;
    pendingCrews: number;
    totalMembers: number;
    joinedCrews: number;
    trialing: number;
    active: number;
    canceled: number;
    basic: number;
    currentSeasonName: string | null;
  };
};

const STATUSES: CrewSubscriptionStatus[] = ["trialing", "active", "canceled", "past_due"];

export function AdminConsole({ crewRows, memberRows, inviteLinks, myCrewId, seasons, resetRequests, events, summary, betaInstantCrewApproval }: Props) {
  const router = useRouter();
  const inviteTotalVisits = inviteLinks.reduce((sum, link) => sum + link.visits, 0);
  const inviteTotalSignups = inviteLinks.reduce((sum, link) => sum + link.signups, 0);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [betaMode, setBetaMode] = useState(betaInstantCrewApproval);
  const [memberQuery, setMemberQuery] = useState("");
  const [memberCrew, setMemberCrew] = useState<string>("전체");
  // 전체 회원 통합 조회 정렬 — 가입순 · 접속일순 · ㄱㄴㄷ순 · 이번 달 / 활성 칩을 다시 누르면 ↑↔↓
  const [memberSort, setMemberSort] = useState<AdminMemberSort>("joined");
  const [memberSortDir, setMemberSortDir] = useState<QuickSortDir>("desc");
  function changeMemberSort(next: AdminMemberSort) {
    if (next === memberSort) {
      setMemberSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setMemberSort(next);
      setMemberSortDir(adminMemberSortDefaultDir(next));
    }
  }
  // 크루장 지정(양도) — 크루별 선택한 크루원 id / 이전 크루장 전환 역할
  const [ownerPicks, setOwnerPicks] = useState<Record<string, string>>({});
  const [ownerDemotes, setOwnerDemotes] = useState<Record<string, "manager" | "member">>({});
  // 회원 프로필 카드 모달(기존 MemberProfileModal 재사용) — 모바일 슬림 바 · PC 표 행 클릭으로 오픈
  const [profileTarget, setProfileTarget] = useState<{ id: string; name: string } | null>(null);
  // 회원 관리(총관리자 전용) — 크루 배정 · 이동 · 역할 변경 · 크루에서 추방
  const [manageMemberId, setManageMemberId] = useState<string | null>(null);
  const [manageCrewId, setManageCrewId] = useState<string>("");
  const [manageRole, setManageRole] = useState<"member" | "manager" | "owner">("member");
  const [manageError, setManageError] = useState<string | null>(null);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<{
    member: MemberRowView;
    crewId: string;
    crewName: string;
  } | null>(null);
  const [removeMemberError, setRemoveMemberError] = useState<string | null>(null);
  // 안전 삭제 모달("삭제" 입력 필수) — 크루 삭제 · 시즌 삭제
  const [deleteCrewTarget, setDeleteCrewTarget] = useState<{ id: string; name: string } | null>(null);
  const [seasonDeleteOpen, setSeasonDeleteOpen] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  // 꾸미기 전체 해금 토글 결과 플로팅 토스트 (2.4초)
  const [toast, setToast] = useState<{ seq: number; tone: "ok" | "err"; text: string } | null>(null);
  const toastSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );
  function showToast(text: string, tone: "ok" | "err" = "ok") {
    toastSeqRef.current += 1;
    setToast({ seq: toastSeqRef.current, tone, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }

  // 시즌 폼
  const current = seasons.find((s) => s.current) ?? seasons[0] ?? null;
  const [editId, setEditId] = useState<string>(current?.id ?? "");
  const [name, setName] = useState(current?.name ?? "");
  const [startsAtLocal, setStartsAtLocal] = useState(current?.startsAtLocal ?? "2027-01-01T00:00");
  const [endsAtLocal, setEndsAtLocal] = useState(current?.endsAtLocal ?? "2027-01-31T23:59");
  const [allowedTypes, setAllowedTypes] = useState<string[]>(
    current?.allowedTypes ?? [...ACTIVITY_CATEGORIES],
  );
  // 룰 입력은 비워 두면 "미설정(제한 없음 · 1배)" — 시즌/대항전 점수에만 적용된다
  const [minDistance, setMinDistance] = useState(current?.minDistanceKm == null ? "" : String(current.minDistanceKm));
  const [dailyMax, setDailyMax] = useState(current?.dailyMaxKm == null ? "" : String(current.dailyMaxKm));
  const [weekendBonus, setWeekendBonus] = useState(
    current?.weekendBonusMultiplier == null ? "" : String(current.weekendBonusMultiplier),
  );
  const [isActive, setIsActive] = useState(current?.isActive ?? true);

  const selectedSeason = seasons.find((s) => s.id === editId) ?? null;

  function loadSeason(s: SeasonView) {
    setEditId(s.id);
    setName(s.name);
    setStartsAtLocal(s.startsAtLocal);
    setEndsAtLocal(s.endsAtLocal);
    setAllowedTypes(s.allowedTypes);
    setMinDistance(s.minDistanceKm == null ? "" : String(s.minDistanceKm));
    setDailyMax(s.dailyMaxKm == null ? "" : String(s.dailyMaxKm));
    setWeekendBonus(s.weekendBonusMultiplier == null ? "" : String(s.weekendBonusMultiplier));
    setIsActive(s.isActive);
    setMessage(null);
  }

  function resetSeasonForm() {
    setEditId("");
    setName("");
    setStartsAtLocal("2027-01-01T00:00");
    setEndsAtLocal("2027-01-31T23:59");
    setAllowedTypes([...ACTIVITY_CATEGORIES]);
    setMinDistance("");
    setDailyMax("");
    setWeekendBonus("");
    setIsActive(true);
    setMessage(null);
  }

  async function post(url: string, body: Record<string, unknown>, key: string) {
    setBusyKey(key);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "요청을 처리하지 못했습니다.");
      }
      return data;
    } finally {
      setBusyKey(null);
    }
  }

  async function saveSeason() {
    try {
      await post(
        "/api/admin/seasons",
        {
          action: editId ? "update" : "create",
          id: editId || undefined,
          name,
          startsAt: startsAtLocal,
          endsAt: endsAtLocal,
          allowedTypes,
          minDistanceKm: minDistance.trim() === "" ? null : Number(minDistance),
          dailyMaxKm: dailyMax.trim() === "" ? null : Number(dailyMax),
          weekendBonusMultiplier: weekendBonus.trim() === "" ? null : Number(weekendBonus),
          isActive,
        },
        "season-save",
      );
      setMessage({ type: "ok", text: editId ? "시즌을 수정했습니다." : "새 시즌을 만들었습니다." });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function changeSeasonStatus(action: "start" | "end") {
    if (!editId) return;
    if (
      action === "end" &&
      !window.confirm(
        "지금 종료하면 이 시각으로 시즌 결과가 확정되고, 이후 기록은 집계되지 않습니다. 지금 종료할까요?",
      )
    ) {
      return;
    }
    try {
      await post("/api/admin/seasons", { action, id: editId }, `season-${action}`);
      setMessage({
        type: "ok",
        text: action === "start" ? "시즌을 지금 바로 시작했습니다. 지금부터 기록이 집계됩니다." : "시즌을 지금 종료하고 결과를 확정했습니다.",
      });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function toggleBetaMode() {
    const next = !betaMode;
    try {
      await post("/api/admin/settings", { action: "setBetaMode", enabled: next }, "beta-mode");
      setBetaMode(next);
      setMessage({
        type: "ok",
        text: next
          ? "베타 모드를 ON으로 바꿨습니다. 새 크루는 개설 즉시 정식 승인됩니다."
          : "베타 모드를 OFF로 바꿨습니다. 새 크루는 10명이 모일 때까지 개설 승인 대기 상태가 됩니다.",
      });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function changeCrewStatus(crewId: string, status: string) {
    try {
      await post("/api/admin/crews", { crewId, subscriptionStatus: status }, `crew-${crewId}`);
      setMessage({ type: "ok", text: "크루 상태를 바꿨습니다." });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function approveCrew(crewId: string, crewName: string) {
    try {
      await post("/api/admin/crews", { crewId, approvalStatus: "approved" }, `approve-${crewId}`);
      setMessage({ type: "ok", text: `${crewName} 크루를 예외 수동 승인했습니다.` });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  async function deleteCrew(crew: { id: string; name: string }) {
    setDeleteModalError(null);
    try {
      await post("/api/admin/crews", { action: "delete", crewId: crew.id, confirmName: crew.name }, `delete-${crew.id}`);
      setDeleteCrewTarget(null);
      setMessage({
        type: "ok",
        text: `[${crew.name}] 크루를 삭제했습니다. 소속 크루원은 무소속 회원으로 전환되었습니다.`,
      });
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "크루를 삭제하지 못했습니다.";
      setDeleteModalError(msg);
      setMessage({ type: "err", text: msg });
    }
  }

  async function toggleCardUnlock(kind: "crew" | "member", id: string, name: string, unlockAll: boolean) {
    try {
      await post("/api/admin/card-unlock", { kind, id, unlockAll, note: unlockAll ? "테스터 혜택" : undefined }, `unlock-${kind}-${id}`);
      showToast(
        unlockAll
          ? `🔓 [${name}] 꾸미기 전체 해금 ON — 모든 색상·테두리·배너를 고를 수 있어요.`
          : `🔒 [${name}] 꾸미기 잠금을 복구했습니다.`,
      );
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "꾸미기 해금 상태를 바꾸지 못했습니다.";
      showToast(msg, "err");
      setMessage({ type: "err", text: msg });
    }
  }

  async function deleteSeason() {
    if (!editId) return;
    setDeleteModalError(null);
    setBusyKey("season-delete");
    try {
      const res = await fetch(`/api/admin/seasons/${encodeURIComponent(editId)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "시즌을 삭제하지 못했습니다.");
      }
      const deletedName = selectedSeason?.name ?? name;
      setSeasonDeleteOpen(false);
      setMessage({ type: "ok", text: `[${deletedName}] 시즌을 삭제했습니다.` });
      resetSeasonForm();
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "시즌을 삭제하지 못했습니다.";
      setDeleteModalError(msg);
      setMessage({ type: "err", text: msg });
    } finally {
      setBusyKey(null);
    }
  }

  async function assignCrewOwner(crew: CrewRowView) {
    const memberId = ownerPicks[crew.id];
    if (!memberId) {
      setMessage({ type: "err", text: "크루장으로 지정할 크루원을 선택해 주세요." });
      return;
    }
    const target = memberRows.find((m) => m.id === memberId);
    const demoteTo = ownerDemotes[crew.id] ?? "manager";
    try {
      await post(
        "/api/admin/crews",
        { crewId: crew.id, ownerMemberId: memberId, demoteTo },
        `owner-${crew.id}`,
      );
      setOwnerPicks((cur) => ({ ...cur, [crew.id]: "" }));
      setMessage({
        type: "ok",
        text: `${crew.name} 크루장을 ${target?.name ?? "선택한 크루원"} 님으로 지정했습니다. 이전 크루장은 ${
          demoteTo === "manager" ? "운영진" : "일반 크루원"
        }으로 전환됐습니다.`,
      });
      router.refresh();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "오류가 발생했습니다." });
    }
  }

  // ── 회원 관리(총관리자 전용) — 크루 배정 · 이동 · 역할 변경 · 크루에서 추방 ──
  function openManage(m: MemberRowView) {
    setManageError(null);
    setManageMemberId(m.id);
    setManageCrewId(m.crewId || m.memberships[0]?.crewId || crewRows[0]?.id || "");
    setManageRole(m.crewRole === "owner" || m.crewRole === "manager" ? m.crewRole : "member");
  }

  function onManageCrewChange(nextCrewId: string) {
    setManageCrewId(nextCrewId);
    const m = memberRows.find((x) => x.id === manageMemberId);
    const ms = m?.memberships.find((x) => x.crewId === nextCrewId);
    setManageRole(ms && (ms.role === "owner" || ms.role === "manager") ? ms.role : "member");
  }

  async function submitManage() {
    const m = memberRows.find((x) => x.id === manageMemberId);
    if (!m) return;
    if (m.platformRole === "admin") {
      setManageError("총관리자 보호 계정은 변경할 수 없습니다.");
      return;
    }
    const crew = crewRows.find((c) => c.id === manageCrewId);
    if (!crew) {
      setManageError("크루를 선택해 주세요.");
      return;
    }
    setManageError(null);
    const prevCrewId = m.crewId;
    try {
      await post(
        "/api/admin/members",
        { action: "assign", memberId: m.id, crewId: crew.id, role: manageRole },
        "admin-member-assign",
      );
      const what = !prevCrewId ? "배정" : prevCrewId === crew.id ? "역할 변경" : "이동";
      const text = `[${m.name}] 회원을 [${crew.name}] · ${roleLabel(manageRole)} 역할로 ${what}했습니다.`;
      setMessage({ type: "ok", text });
      showToast(`✅ ${text}`);
      setManageMemberId(null);
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "회원 정보를 변경하지 못했습니다.";
      setManageError(msg);
      setMessage({ type: "err", text: msg });
    }
  }

  async function confirmRemoveMember() {
    const target = removeMemberTarget;
    if (!target) return;
    setRemoveMemberError(null);
    try {
      await post(
        "/api/admin/members",
        { action: "remove", memberId: target.member.id, crewId: target.crewId },
        "admin-member-remove",
      );
      const text = `[${target.member.name}] 회원을 [${target.crewName}] 크루에서 추방했습니다. 계정은 삭제되지 않았습니다.`;
      setRemoveMemberTarget(null);
      setManageMemberId(null);
      setMessage({ type: "ok", text });
      showToast(`✅ ${text}`);
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "크루에서 추방하지 못했습니다.";
      setRemoveMemberError(msg);
      setMessage({ type: "err", text: msg });
    }
  }

  const pendingCrews = crewRows.filter((c) => c.approvalStatus !== "approved");
  const cleanNote = (note: string | null) =>
    (note ?? "").replace(/14일 무료\s*체험 시작/g, "이용 시작").replace(/무료\s*체험/g, "무료 이용");
  const q = memberQuery.trim().toLowerCase();
  const filteredMembers = memberRows.filter((m) => {
    if (memberCrew !== "전체" && m.crewId !== memberCrew) return false;
    if (!q) return true;
    const hay = [m.name, m.username, m.email, m.phone, m.crewName, m.address, m.pb5k, m.pb10k, m.pbHalf, m.pbFull]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
  // 필터 결과를 그대로 두고 정렬만 적용 — 공식 총회원 정렬 규칙(compareAdminMembers)을 재사용한다
  const visibleMembers = [...filteredMembers].sort((a, b) =>
    compareAdminMembers(a, b, memberSort, memberSortDir),
  );
  const roleLabel = (role: string) => (role === "owner" ? "크루장" : role === "manager" ? "운영진" : "크루원");

  // 회원 관리 모달 파생값
  const manageMember = manageMemberId ? (memberRows.find((m) => m.id === manageMemberId) ?? null) : null;
  const manageCrew = crewRows.find((c) => c.id === manageCrewId) ?? null;
  const manageMembership = manageMember?.memberships.find((ms) => ms.crewId === manageCrewId) ?? null;
  const manageProtected = manageMember?.platformRole === "admin";
  const manageSameCrew = Boolean(manageMember && manageMember.crewId === manageCrewId);
  const manageIsOwnerThere = manageMembership?.role === "owner";
  const manageAssignLabel = !manageMember
    ? "배정"
    : manageProtected
      ? "🛡️ 보호 계정"
      : manageIsOwnerThere
        ? "이미 크루장"
        : manageSameCrew
          ? "역할 변경"
          : manageMember.crewId
            ? "이 크루로 이동"
            : "크루에 배정";
  const manageAssignDisabled = !manageMember || manageProtected || manageIsOwnerThere;
  const manageRemoveDisabled = !manageMember || manageProtected || !manageMembership || manageIsOwnerThere;
  const manageBusy = busyKey === "admin-member-assign";
  const managePbText = manageMember
    ? [
        manageMember.pb5k && `5K ${manageMember.pb5k}`,
        manageMember.pb10k && `10K ${manageMember.pb10k}`,
        manageMember.pbHalf && `하프 ${manageMember.pbHalf}`,
        manageMember.pbFull && `풀 ${manageMember.pbFull}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          {/* 플랫폼 관리자 빠른 메뉴 — 좌상단(데스크톱) / 모바일 상단 2줄 카드 */}
          <div className="w-full sm:w-[232px] sm:shrink-0">
            <AdminQuickAccessWidget />
          </div>
          <div>
            <span className="chip text-blue-600">PLATFORM ADMIN</span>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">크루원 플랫폼 관리</h1>
            <p className="mt-1 text-[12px] text-slate-500">
              모든 크루·회원을 통합으로 조회하고, 개설 승인·시즌과 기본 룰을 관리합니다. (총 책임 운영자 전용)
            </p>
          </div>
        </div>
        {/* 언제든 일반 화면으로 오갈 수 있는 바로가기 */}
        <div className="flex flex-wrap items-center gap-2" id="admin-view-switch">
          <Link href="/home" className="btn-primary !px-3.5 !py-2 !text-[12px]">
            🏠 일반 화면(홈)으로 보기
          </Link>
          <Link href="/lounge" className="btn-ghost !px-3.5 !py-2 !text-[12px]">
            🏟️ 광장
          </Link>
          <Link href={`/crews/${myCrewId}/room`} className="btn-ghost !px-3.5 !py-2 !text-[12px]">
            💬 우리 크루방
          </Link>
          <Link href="/board" className="btn-ghost !px-3.5 !py-2 !text-[12px]">
            🏆 대항전
          </Link>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-[13px] font-semibold ${
            message.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-red-200 bg-red-50 text-red-600"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* 원스텝 가민 기록 → 크루원 가져오기 (동일인 확인된 회원만 · 미리보기 → 확인 모달) */}
      <GarminOneStepImportCard />

      {/* 요약 */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="panel p-4">
          <div className="text-[10px] font-bold text-slate-500">전체 크루</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900">{summary.totalCrews}</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-bold text-slate-500">전체 회원</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900">{summary.totalMembers}</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-bold text-slate-500">승인 대기</div>
          <div className="mt-1 text-2xl font-extrabold text-amber-600">{summary.pendingCrews}</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-bold text-slate-500">이번 시즌 참전</div>
          <div className="mt-1 text-2xl font-extrabold text-blue-600">{summary.joinedCrews}</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-bold text-slate-500">이용 중</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700">{summary.active}</div>
        </div>
        <div className="panel p-4">
          <div className="text-[10px] font-bold text-slate-500">베이직(무료) 크루</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900">{summary.basic}</div>
        </div>
      </section>

      {/* 초대 링크(?from=) 유입 현황 — 슬러그별 방문·가입·전환율 */}
      <section className="panel p-5" id="invite-links" data-testid="admin-invite-links">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-[15px] font-extrabold text-slate-900">🔗 초대 링크 유입 현황</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              주소 끝에{" "}
              <code className="rounded bg-sky-50 px-1 py-0.5 font-mono text-[11px] text-blue-600">?from=슬러그</code>를 붙여
              공유한 링크의 방문·가입입니다. (첫 유입 기준 30일 쿠키 · 봇·중복 방문 제외)
            </p>
          </div>
          {inviteLinks.length > 0 && (
            <span className="shrink-0 text-[11px] font-semibold text-slate-500">
              {inviteLinks.length}개 링크 · 방문 {inviteTotalVisits} · 가입 {inviteTotalSignups}
            </span>
          )}
        </div>
        {inviteLinks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-sky-200 bg-sky-50/60 px-4 py-7 text-center">
            <p className="text-[13px] font-bold text-slate-600">아직 초대 링크 유입이 없어요.</p>
            <p className="mt-1 text-[11.5px] text-slate-500">
              예: <code className="font-mono text-blue-600">https://crewone.co.kr/?from=instagram</code>
            </p>
          </div>
        ) : (
          <>
            {/* 모바일(＜640px): 슬러그 카드 + 방문·가입·전환율·최근 방문을 한 화면에 */}
            <ul className="space-y-2 sm:hidden" data-testid="admin-invite-cards">
              {inviteLinks.map((link) => (
                <li
                  key={link.slug}
                  className="rounded-xl border border-sky-100 bg-sky-50/50 p-3"
                  data-testid={`admin-invite-card-${link.slug}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex shrink-0 items-center rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[11.5px] font-bold text-blue-600">
                      ?from={link.slug}
                    </span>
                    <span className="min-w-0 truncate font-mono text-[10px] text-slate-400">
                      {inviteLinkUrl(link.slug)}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-1 text-center">
                    <div>
                      <div className="text-[10px] font-bold text-slate-500">방문수</div>
                      <div className="font-mono text-[15px] font-extrabold text-slate-900">{link.visits}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-slate-500">가입수</div>
                      <div className="font-mono text-[15px] font-extrabold text-blue-600">{link.signups}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-slate-500">전환율</div>
                      <div className="font-mono text-[15px] font-extrabold text-emerald-700">
                        {formatInviteConversionRate(link.conversionRate)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-1.5 text-center text-[10.5px] text-slate-500">
                    최근 방문 {link.lastVisitAt ? formatKstDateTime(link.lastVisitAt) : "—"}
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[560px] text-left text-[12px]" data-testid="admin-invite-table">
                <thead className="text-[11px] text-slate-500">
                  <tr className="border-b border-sky-100">
                    <th className="py-2 pr-3 font-bold">슬러그</th>
                    <th className="py-2 pr-3 text-right font-bold">방문수</th>
                    <th className="py-2 pr-3 text-right font-bold">가입수</th>
                    <th className="py-2 pr-3 text-right font-bold">전환율</th>
                    <th className="py-2 pr-3 text-right font-bold">최근 방문 시각</th>
                  </tr>
                </thead>
                <tbody>
                  {inviteLinks.map((link) => (
                    <tr
                      key={link.slug}
                      className="border-b border-sky-100 last:border-b-0"
                      data-testid={`admin-invite-row-${link.slug}`}
                    >
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[11.5px] font-bold text-blue-600">
                          ?from={link.slug}
                        </span>
                        <span className="mt-1 block max-w-[260px] truncate font-mono text-[10px] text-slate-400">
                          {inviteLinkUrl(link.slug)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-slate-900">{link.visits}</td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-blue-600">{link.signups}</td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-emerald-700">
                        {formatInviteConversionRate(link.conversionRate)}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-slate-500">
                        {link.lastVisitAt ? formatKstDateTime(link.lastVisitAt) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 플랫폼 설정 — 베타 모드(새 크루 개설 즉시 승인) ON/OFF */}
      <section className="panel p-5" id="platform-settings" data-testid="admin-beta-mode">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[15px] font-extrabold text-slate-900">🧪 베타 모드 설정 — 새 크루 개설 즉시 승인</h2>
            <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-slate-500">
              <b className="text-emerald-700">ON(베타)</b> 새 크루는 10명을 기다리지 않고{" "}
              <b className="text-slate-800">개설 즉시 정식 승인(approved)</b>됩니다. 크루 코드로 가입 신청한 크루원은
              그대로 크루장·운영진의 승인 후 입장해요.{" "}
              <b className="text-slate-700">OFF(정식)</b> 새 크루는 첫 신청자 포함{" "}
              <b className="text-slate-800">{CREW_APPROVAL_THRESHOLD}명</b>이 모일 때까지 개설 승인 대기(pending)로 잠깁니다.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span
              data-testid="admin-beta-state"
              className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                betaMode ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
              }`}
            >
              {betaMode ? "ON · 베타 모드" : "OFF · 정식 모드"}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={betaMode}
              aria-label="베타 모드 전환"
              data-testid="admin-beta-toggle"
              disabled={busyKey === "beta-mode"}
              onClick={() => void toggleBetaMode()}
              className={`inline-flex h-8 w-16 items-center rounded-full px-1 transition-colors ${
                betaMode ? "bg-emerald-500" : "bg-slate-300"
              }`}
            >
              <span
                className={`inline-block h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${
                  betaMode ? "translate-x-8" : "translate-x-0"
                }`}
              />
              <span className="sr-only">{betaMode ? "ON" : "OFF"}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 전체 회원 통합 조회 — 이름·아이디·소속 크루·역할·연락처·주소·생년월일 성별·PB·가민·누적 km·가입일 */}
      <section className="panel p-5" id="all-members">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-[15px] font-extrabold text-slate-900">👥 전체 회원 통합 조회</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              모든 크루의 회원을 한 화면에서 검색·조회합니다. (플랫폼 관리자 전용 — 이름·아이디·연락처·주소·생년월일
              성별·PB·가민 연동·누적 마일리지·가입일)
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <select
              aria-label="소속 크루 필터"
              className="field !w-44 !py-1.5 !text-[12px]"
              value={memberCrew}
              onChange={(e) => setMemberCrew(e.target.value)}
            >
              <option value="전체">전체 크루</option>
              {crewRows.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            id="admin-member-search"
            className="field"
            placeholder="이름 · 아이디 · 연락처 · 소속 크루 · 주소 · PB 로 검색"
            aria-label="전체 회원 검색"
            value={memberQuery}
            onChange={(e) => setMemberQuery(e.target.value)}
          />
          <span className="shrink-0 text-[11.5px] font-bold text-slate-500" data-testid="admin-members-count">
            {filteredMembers.length}명 / 전체 {memberRows.length}명 · {adminMemberSortSummaryLabel({ sort: memberSort, dir: memberSortDir })}
          </span>
        </div>
        {/* 정렬 칩 — 운영자 콘솔 「총회원」 탭과 같은 패턴: 가입순 · 접속일순 · ㄱㄴㄷ순 · 이번 달 (다시 누르면 ↑↔↓) */}
        <div
          role="group"
          aria-label="전체 회원 정렬"
          data-testid="admin-members-sort-bar"
          className="mt-2 flex w-full items-center gap-1.5"
        >
          {(Object.keys(ADMIN_MEMBER_SORT_LABEL) as AdminMemberSort[]).map((key) => {
            const active = memberSort === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => changeMemberSort(key)}
                aria-pressed={active}
                data-testid={`admin-members-sort-${key}`}
                data-dir={active ? memberSortDir : ""}
                className={`inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 rounded-full border px-1.5 text-[11px] font-extrabold whitespace-nowrap transition-colors sm:flex-none sm:px-3 ${
                  active
                    ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                    : "border-sky-200 bg-white text-slate-600 hover:bg-sky-50 hover:text-blue-700"
                }`}
              >
                {ADMIN_MEMBER_SORT_LABEL[key]}
                {active ? (
                  <span aria-label={memberSortDir === "asc" ? "오름차순" : "내림차순"} className="text-[11px] leading-none">
                    {memberSortDir === "asc" ? "↑" : "↓"}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {/* 모바일(390px) — 슬림 1줄 바(높이 48px): 이름·소속 크루 배지 | 이번 달/누적 km · ⚙️(관리)
            · 바(이름·빈 공간) 탭 → 기존 회원 프로필 카드 모달 · ⚙️ 탭 → 회원 관리 모달(상세 정보·전체 해금 포함)
            · 상세 항목(아이디·연락처·생년월일·주소·PB·가입일·전체 해금)은 ⚙️ 관리 모달 안으로 이동 — 정보 손실 0 */}
        <div className="mt-3 space-y-1.5 md:hidden" data-testid="admin-member-cards">
          {filteredMembers.length === 0 ? (
            <p className="rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-5 text-center text-[12px] text-slate-500">
              검색 결과가 없습니다.
            </p>
          ) : (
            visibleMembers.map((m) => {
              const crews = (
                m.memberships.length > 0
                  ? m.memberships.map((ms) => ({
                      crewId: ms.crewId,
                      crewName: ms.crewName,
                      crewColor: ms.crewColor,
                    }))
                  : [{ crewId: m.crewId || "-", crewName: m.crewName, crewColor: m.crewColor }]
              ).slice(0, 2);
              return (
                <div
                  key={m.id}
                  role="button"
                  tabIndex={0}
                  data-member-id={m.id}
                  data-testid={`admin-member-card-${m.id}`}
                  onClick={() => setProfileTarget({ id: m.id, name: m.name })}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setProfileTarget({ id: m.id, name: m.name });
                    }
                  }}
                  title={`${m.name} 프로필 카드 보기`}
                  className="flex h-12 cursor-pointer items-center gap-1.5 rounded-xl border border-sky-100 bg-sky-50/50 px-2.5 transition hover:border-sky-200 hover:bg-sky-50 active:scale-[0.99]"
                >
                  <span
                    data-field="name"
                    className="max-w-[88px] shrink-0 truncate whitespace-nowrap text-[13px] leading-5 font-extrabold text-slate-900"
                  >
                    {m.name}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                    {m.signupMethods?.[0] ? (
                      <span
                        data-field="signup-method-mobile"
                        className={`inline-block shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9.5px] leading-4 font-bold ${
                          m.signupMethods[0].key === "kakao"
                            ? "bg-amber-50 text-amber-800"
                            : m.signupMethods[0].key === "google"
                              ? "bg-blue-50 text-blue-700"
                              : m.signupMethods[0].key === "naver"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                        }`}
                        title={`가입 수단: ${m.signupMethods.map((x) => x.label).join(" · ")}`}
                      >
                        {m.signupMethods[0].badge}
                      </span>
                    ) : null}
                    {crews.map((c) => (
                      <span
                        key={c.crewId}
                        data-field="crew"
                        className="inline-block min-w-0 max-w-[84px] shrink truncate whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] leading-4 font-bold"
                        style={{
                          background: c.crewName === "-" ? "#64748b1a" : `${c.crewColor}1f`,
                          color: c.crewName === "-" ? "#64748b" : c.crewColor,
                        }}
                        title={c.crewName}
                      >
                        {c.crewName}
                      </span>
                    ))}
                  </span>
                  <span data-field="km" className="flex shrink-0 flex-col items-end leading-none">
                    <span className="whitespace-nowrap text-[10px] font-bold text-slate-600">
                      이번 달 <b className="font-mono text-blue-600">{formatKm(m.monthKm)}</b>km
                    </span>
                    <span className="mt-0.5 whitespace-nowrap text-[9.5px] font-bold text-slate-400">
                      누적 <b className="font-mono text-slate-700">{formatKm(m.totalKm)}</b>km
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid={`admin-member-manage-m-${m.id}`}
                    aria-label={`${m.name} 회원 관리`}
                    title="회원 관리"
                    onClick={(e) => {
                      e.stopPropagation();
                      openManage(m);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-blue-200 bg-white text-[13px] leading-none transition hover:bg-blue-50 active:scale-95"
                  >
                    ⚙️
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* 데스크톱(md+) — 전체 컬럼 표. 이름·역할·소속 크루 배지는 whitespace-nowrap 로 한 줄 고정 */}
        <div className="mt-3 hidden overflow-x-auto md:block" data-testid="admin-member-table-wrap">
          <table className="w-full min-w-[1440px] text-left text-[12px]">
            <thead className="text-[11px] text-slate-500">
              <tr className="border-b border-sky-100">
                <th className="whitespace-nowrap py-2 pr-3 font-bold">이름</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">관리</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">아이디</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">소속 크루</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">역할</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">가입 수단</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">연락처</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">생년월일 · 성별</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">주소</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">PB</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">가민</th>
                <th className="whitespace-nowrap py-2 pr-3 text-right font-bold">총 마일리지</th>
                <th className="whitespace-nowrap py-2 pr-3 font-bold">꾸미기 해금</th>
                <th className="whitespace-nowrap py-2 font-bold">가입일</th>
              </tr>
            </thead>
            <tbody>
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-6 text-center text-slate-500">
                    검색 결과가 없습니다.
                  </td>
                </tr>
              ) : (
                visibleMembers.map((m) => (
                  <tr
                    key={m.id}
                    data-testid={`admin-member-row-${m.id}`}
                    data-member-id={m.id}
                    onClick={() => setProfileTarget({ id: m.id, name: m.name })}
                    title={`${m.name} 프로필 카드 보기`}
                    className="cursor-pointer border-b border-sky-100 align-middle transition-colors hover:bg-sky-50/60"
                  >
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      <span
                        data-field="name"
                        className="whitespace-nowrap font-bold text-slate-900 underline-offset-2"
                      >
                        {m.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      <button
                        type="button"
                        data-testid={`admin-member-manage-${m.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openManage(m);
                        }}
                        className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg border border-blue-200 bg-white px-2 text-[10.5px] font-extrabold text-blue-700 transition hover:bg-blue-50"
                      >
                        ⚙️ 관리
                      </button>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                      <span className="block max-w-[190px] truncate" title={m.username}>
                        {m.username || "-"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      <span
                        data-field="crew"
                        className="inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{ background: `${m.crewColor}1f`, color: m.crewColor }}
                        title={m.memberships.length > 1 ? m.memberships.map((ms) => ms.crewName).join(", ") : undefined}
                      >
                        {m.crewName}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-slate-700">
                      <span data-field="role" className="whitespace-nowrap">
                        {roleLabel(m.crewRole)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3" data-field="signup-method-cell">
                      <SignupMethodBadges methods={m.signupMethods} />
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                      {formatPhone(m.phone) || "-"}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-slate-700">
                      {formatBirthGender(m.birthDate6, m.genderDigit) || "-"}
                      {m.genderDigit ? (
                        <span className="ml-1 text-[10px] text-slate-500">{genderDigitLabel(m.genderDigit)}</span>
                      ) : null}
                    </td>
                    <td className="max-w-[180px] truncate py-2.5 pr-3 text-slate-700" title={m.address || ""}>
                      {m.address || "-"}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-[11px] text-slate-700">
                      {[m.pb5k && `5K ${m.pb5k}`, m.pb10k && `10K ${m.pb10k}`, m.pbHalf && `하프 ${m.pbHalf}`, m.pbFull && `풀 ${m.pbFull}`]
                        .filter(Boolean)
                        .join(" · ") || "-"}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      {m.garminConnected ? (
                        <span className="whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          ⌚ 연동
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right font-mono font-bold text-blue-600">
                      {formatKm(m.totalKm)}km
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      <button
                        type="button"
                        data-testid={`admin-member-unlock-${m.id}`}
                        data-unlocked={m.cardUnlockAll ? "true" : "false"}
                        aria-pressed={m.cardUnlockAll}
                        title={m.cardUnlockAll ? "클릭하면 꾸미기 잠금을 복구합니다" : "테스터 혜택 — 이 회원의 MY CARD 꾸미기 잠금을 모두 해제합니다"}
                        disabled={busyKey === `unlock-member-${m.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleCardUnlock("member", m.id, m.name, !m.cardUnlockAll);
                        }}
                        className={`shrink-0 whitespace-nowrap rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition disabled:opacity-50 ${
                          m.cardUnlockAll
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                        }`}
                      >
                        {busyKey === `unlock-member-${m.id}` ? "저장 중…" : m.cardUnlockAll ? "🔓 해금됨 · 잠금" : "🔓 전체 해금"}
                      </button>
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-slate-500">{formatKoreanDate(m.createdAt.slice(0, 10))}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 전체 크루 통합 상세 — 크루 코드·승인 대기 인원·지역·활동 내역 */}
      <section className="panel p-5" id="all-crews">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">🏠 전체 크루 통합 상세 ({crewRows.length})</h2>
          <span className="text-[11px] text-slate-500">크루 코드 · 대기 인원 · 지역 · 활동 내역 · 가입일</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {crewRows.map((c) => (
            <div key={c.id} className="rounded-xl border border-sky-100 bg-sky-50/60 p-4" data-crew-id={c.id}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: memberRows.find((m) => m.crewId === c.id)?.crewColor ?? "#2563eb" }} />
                <span className="text-[14px] font-extrabold text-slate-900">{c.name}</span>
                {c.approvalStatus === "approved" ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">승인</span>
                ) : (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                    승인 대기 · {c.memberCount}/{CREW_APPROVAL_THRESHOLD}명
                  </span>
                )}
                {c.joinedSeason && (
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">시즌 참전</span>
                )}
                <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">
                  {getPlan(c.plan).name} · {getPlan(c.plan).priceLabel}
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="text-[10.5px] font-bold text-slate-500">크루 코드</span>
                <span className="rounded-lg border border-blue-200 bg-white px-2 py-0.5 font-mono text-[12px] font-extrabold tracking-[0.14em] text-slate-900">
                  {c.inviteCode}
                </span>
                <CopyButton value={c.inviteCode} label="복사" className="btn-ghost !px-2 !py-0.5 !text-[11px]" />
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11.5px]">
                <div className="col-span-2">
                  <dt className="inline font-bold text-slate-500">지역 </dt>
                  <dd className="inline text-slate-800">
                    📍 {c.region}
                    {c.regionCity ? ` ${c.regionCity}` : ""}
                    {c.mainSpot ? ` · ${c.mainSpot}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-bold text-slate-500">크루장 </dt>
                  <dd className="inline text-slate-800">{c.ownerName}</dd>
                </div>
                <div>
                  <dt className="inline font-bold text-slate-500">멤버 </dt>
                  <dd className="inline text-slate-800">
                    {c.memberCount}명
                    {c.approvalStatus !== "approved" ? ` (대기 ${c.memberCount}명)` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="inline font-bold text-slate-500">이번 시즌 </dt>
                  <dd className="inline font-mono font-bold text-blue-600">{formatKm(c.totalKm)}km</dd>
                </div>
                <div>
                  <dt className="inline font-bold text-slate-500">최근 28일 </dt>
                  <dd className="inline text-slate-800">
                    러닝 {c.recentRunCount}회 · {formatKm(c.recentKm)}km
                  </dd>
                </div>
                <div>
                  <dt className="inline font-bold text-slate-500">개설일 </dt>
                  <dd className="inline text-slate-800">{formatKoreanDate(c.createdAt.slice(0, 10))}</dd>
                </div>
                <div>
                  <dt className="inline font-bold text-slate-500">이용 상태 </dt>
                  <dd className="inline text-slate-800">{SUBSCRIPTION_STATUS_LABEL[c.status]}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="inline font-bold text-slate-500">크루 소개 </dt>
                  <dd className="inline text-slate-700">{c.description || "-"}</dd>
                </div>
              </dl>

              {/* 플랫폼 관리자 — 어떤 크루든 크루장 지정/변경 (실제 크루장이 따로 가입했을 때 양도) */}
              <div className="mt-3 rounded-xl border border-sky-100 bg-white p-2.5" data-testid={`admin-owner-box-${c.id}`}>
                <p className="text-[11px] font-extrabold text-slate-600">👑 크루장 지정 / 변경</p>
                <div className="mt-1.5 flex flex-col gap-1.5">
                  <select
                    aria-label={`${c.name} 크루장 지정 크루원`}
                    data-testid={`admin-owner-select-${c.id}`}
                    className="field !py-1.5 !text-[12px]"
                    value={ownerPicks[c.id] ?? ""}
                    onChange={(e) =>
                      setOwnerPicks((cur) => ({ ...cur, [c.id]: e.target.value }))
                    }
                  >
                    <option value="">크루장으로 지정할 크루원 선택</option>
                    {memberRows
                      .filter((m) => m.crewId === c.id && m.crewRole !== "owner")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                          {m.crewRole === "manager" ? " (운영진)" : " (크루원)"}
                        </option>
                      ))}
                  </select>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={`${c.name} 이전 크루장 전환 역할`}
                      className="field !w-auto !py-1.5 !text-[11.5px]"
                      value={ownerDemotes[c.id] ?? "manager"}
                      onChange={(e) =>
                        setOwnerDemotes((cur) => ({
                          ...cur,
                          [c.id]: e.target.value === "member" ? "member" : "manager",
                        }))
                      }
                    >
                      <option value="manager">이전 크루장 → 운영진</option>
                      <option value="member">이전 크루장 → 일반 크루원</option>
                    </select>
                    <button
                      type="button"
                      data-testid={`admin-owner-btn-${c.id}`}
                      className="btn-primary ml-auto !px-2.5 !py-1.5 !text-[11.5px]"
                      disabled={busyKey === `owner-${c.id}` || !(ownerPicks[c.id] ?? "")}
                      onClick={() => assignCrewOwner(c)}
                    >
                      {busyKey === `owner-${c.id}` ? "지정 중…" : "크루장 지정"}
                    </button>
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                {c.cardUnlockAll ? (
                  <span
                    data-testid={`admin-crew-unlocked-${c.id}`}
                    className="mr-auto rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700"
                  >
                    🔓 꾸미기 해금됨
                  </span>
                ) : null}
                <button
                  type="button"
                  data-testid={`admin-crew-card-unlock-${c.id}`}
                  data-unlocked={c.cardUnlockAll ? "true" : "false"}
                  aria-pressed={c.cardUnlockAll}
                  title={c.cardUnlockAll ? "클릭하면 꾸미기 잠금을 복구합니다" : "테스터 혜택 — 이 크루의 MY CREW 꾸미기 잠금을 모두 해제합니다"}
                  disabled={busyKey === `unlock-crew-${c.id}`}
                  onClick={() => void toggleCardUnlock("crew", c.id, c.name, !c.cardUnlockAll)}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11.5px] font-bold transition disabled:opacity-50 ${
                    c.cardUnlockAll
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                  }`}
                >
                  {busyKey === `unlock-crew-${c.id}` ? "저장 중…" : c.cardUnlockAll ? "🔓 해금됨 · 잠금 복구" : "🔓 꾸미기 전체 해금"}
                </button>
                <Link
                  href={`/crew?crewId=${encodeURIComponent(c.id)}`}
                  data-testid={`admin-crew-edit-${c.id}`}
                  className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-blue-700 transition hover:bg-blue-50"
                >
                  크루 정보·수정 →
                </Link>
                <button
                  type="button"
                  data-testid={`admin-delete-crew-${c.id}`}
                  className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                  disabled={busyKey === `delete-${c.id}`}
                  onClick={() => {
                    setDeleteModalError(null);
                    setDeleteCrewTarget({ id: c.id, name: c.name });
                  }}
                >
                  {busyKey === `delete-${c.id}` ? "삭제 중…" : "🗑️ 크루 삭제"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 개설 승인 대기 크루 — 첫 신청자 포함 10명 도달 시 자동 승인, 필요시 관리자가 예외 수동 승인 */}
      <section className="panel p-5" id="pending-crews">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">⏳ 개설 승인 대기 크루 ({pendingCrews.length})</h2>
          <span className="text-[11px] text-slate-500">
            첫 신청자 포함 {CREW_APPROVAL_THRESHOLD}명 도달 시 자동 승인
          </span>
        </div>
        {pendingCrews.length === 0 ? (
          <p className="text-[12.5px] text-slate-500">승인 대기 중인 크루가 없습니다.</p>
        ) : (
          <ul className="space-y-2.5">
            {pendingCrews.map((c) => {
              const pct = Math.min(100, Math.round((c.memberCount / CREW_APPROVAL_THRESHOLD) * 100));
              return (
                <li
                  key={c.id}
                  className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-extrabold text-slate-900">{c.name}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-amber-700">
                        현재 {c.memberCount} / {CREW_APPROVAL_THRESHOLD}명
                      </span>
                      <span className="text-[11px] text-slate-500">크루장 {c.ownerName}</span>
                      <span className="font-mono text-[11px] text-slate-400">{c.inviteCode}</span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-amber-100">
                      <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12px]"
                      disabled={busyKey === `approve-${c.id}`}
                      onClick={() => approveCrew(c.id, c.name)}
                    >
                      {busyKey === `approve-${c.id}` ? "승인 중…" : "예외 수동 승인"}
                    </button>
                    <button
                      type="button"
                      data-testid={`admin-delete-pending-${c.id}`}
                      className="shrink-0 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-[12px] font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                      disabled={busyKey === `delete-${c.id}`}
                      onClick={() => {
                        setDeleteModalError(null);
                        setDeleteCrewTarget({ id: c.id, name: c.name });
                      }}
                    >
                      {busyKey === `delete-${c.id}` ? "삭제 중…" : "신청 취소 · 삭제"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 비밀번호 재설정 요청 — 발송 서비스 연결 전 운영자가 링크를 복사해 전달 */}
      <section className="panel p-5" id="reset-requests">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">🔑 비밀번호 재설정 요청 ({resetRequests.length})</h2>
          <span className="text-[11px] text-slate-500">일회용 링크 · 30분 만료 · 1회 사용 후 폐기</span>
        </div>
        {resetRequests.length === 0 ? (
          <p className="text-[12.5px] text-slate-500">진행 중인 비밀번호 재설정 요청이 없습니다.</p>
        ) : (
          <ul className="space-y-2.5">
            {resetRequests.map((r) => (
              <li key={r.id} className="rounded-xl border border-sky-100 bg-sky-50/70 p-3.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                  <span className="font-extrabold text-slate-900">{r.memberName}</span>
                  {r.username && <span className="text-slate-600">아이디 {r.username}</span>}
                  {r.email && <span className="text-slate-500">{r.email}</span>}
                  {r.contact && <span className="text-slate-500">요청 연락처 {r.contact}</span>}
                  <span className="text-slate-400">요청 {formatKstDateTime(r.createdAt)}</span>
                  <span className="font-bold text-amber-600">만료 {formatKstDateTime(r.expiresAt)}</span>
                </div>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-sky-100 bg-white px-2.5 py-1.5 text-[11px] text-slate-700">
                    {r.resetUrl}
                  </code>
                  <CopyButton value={r.resetUrl} label="재설정 링크 복사" className="btn-primary shrink-0 !px-3 !py-1.5 !text-[12px]" />
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          ※ 재설정 링크는 본인에게만 전달해 주세요. 메일 발송 서비스(RESEND_API_KEY / SMTP_URL)가 연결되면 요청 시
          자동으로 발송됩니다.
        </p>
      </section>

      {/* 크루 현황 */}
      <section className="panel p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">크루 현황</h2>
          <span className="text-[11px] text-slate-500">
            {summary.currentSeasonName ? `${summary.currentSeasonName} 기준` : "진행 중인 시즌 없음"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-[12px]">
            <thead className="text-[11px] text-slate-500">
              <tr className="border-b border-sky-100">
                <th className="py-2 pr-3 font-bold">크루</th>
                <th className="py-2 pr-3 font-bold">크루장</th>
                <th className="py-2 pr-3 font-bold">멤버</th>
                <th className="py-2 pr-3 font-bold">플랜</th>
                <th className="py-2 pr-3 font-bold">이용 상태</th>
                <th className="py-2 pr-3 font-bold">이용 기간</th>
                <th className="py-2 pr-3 font-bold">해지 예약</th>
                <th className="py-2 pr-3 text-right font-bold">이번 시즌</th>
              </tr>
            </thead>
            <tbody>
              {crewRows.map((c) => (
                <tr key={c.id} className="border-b border-sky-100">
                  <td className="py-2.5 pr-3">
                    <span className="font-bold text-slate-900">{c.name}</span>
                    <span className="ml-1.5 font-mono text-[10px] text-slate-500">{c.inviteCode}</span>
                    {c.approvalStatus !== "approved" ? (
                      <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                        승인 대기
                      </span>
                    ) : null}
                    {c.joinedSeason && (
                      <span className="ml-1.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                        참전
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700">{c.ownerName}</td>
                  <td className="py-2.5 pr-3 text-slate-700">{c.memberCount}명</td>
                  <td className="py-2.5 pr-3 text-slate-700">{getPlan(c.plan).name}</td>
                  <td className="py-2.5 pr-3">
                    <select
                      aria-label={`${c.name} 이용 상태`}
                      className="field !w-28 !px-2 !py-1.5 !text-[12px]"
                      value={c.status}
                      disabled={busyKey === `crew-${c.id}`}
                      onChange={(e) => changeCrewStatus(c.id, e.target.value)}
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {SUBSCRIPTION_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-500">
                    {c.currentPeriodEnd
                      ? formatKoreanDate(c.currentPeriodEnd.slice(0, 10))
                      : c.trialEndsAt
                        ? formatKoreanDate(c.trialEndsAt.slice(0, 10))
                        : "-"}
                  </td>
                  <td className="py-2.5 pr-3">
                    {c.cancelAtPeriodEnd ? (
                      <span className="text-red-600">예약됨</span>
                    ) : (
                      <span className="text-slate-500">-</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono font-bold text-blue-600">
                    {formatKm(c.totalKm)}km
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
          {CREW_PLANS.map((p) => (
            <span key={p.id} className="chip text-slate-500">
              {p.name} · {p.priceLabel}
            </span>
          ))}
        </div>
      </section>

      {/* 시즌 관리 */}
      <section className="panel p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-slate-900">시즌 &amp; 기본 룰 관리</h2>
          <button type="button" className="btn-ghost !px-3 !py-1.5 !text-[12px]" onClick={resetSeasonForm}>
            + 새 시즌 만들기
          </button>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {seasons.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => loadSeason(s)}
              className={`rounded-xl border px-3 py-2 text-left text-[12px] ${
                editId === s.id
                  ? "border-blue-400 bg-blue-50"
                  : "border-sky-100 bg-sky-50 hover:border-sky-300"
              }`}
            >
              <span className="block font-extrabold text-slate-900">{s.name}</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">
                {formatKstDateTime(s.startsAt)} ~ {formatKstDateTime(s.endsAt)} ·{" "}
                <span
                  className={
                    s.phase === "active"
                      ? "font-bold text-emerald-700"
                      : s.phase === "scheduled"
                        ? "font-bold text-amber-600"
                        : "font-bold text-slate-700"
                  }
                >
                  {SEASON_PHASE_LABEL[s.phase]}
                </span>
                {s.current ? " · 현재" : ""}
              </span>
            </button>
          ))}
        </div>

        <div className="space-y-3 rounded-xl border border-sky-100 bg-sky-50 p-4">
          <div className="text-[12px] font-extrabold text-blue-600">
            {editId ? "시즌 수정" : "새 시즌 만들기"}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="season-name">
                시즌 이름
              </label>
              <input
                id="season-name"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예) 2027 크루원 · 1월 시즌"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="season-starts-at">
                시작 일시 (한국 시간)
              </label>
              <input
                id="season-starts-at"
                type="datetime-local"
                step={60}
                className="field"
                value={startsAtLocal}
                onChange={(e) => setStartsAtLocal(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="season-ends-at">
                종료 일시 (한국 시간)
              </label>
              <input
                id="season-ends-at"
                type="datetime-local"
                step={60}
                className="field"
                value={endsAtLocal}
                onChange={(e) => setEndsAtLocal(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-blue-600"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                시즌 사용 (끄면 종료 처리)
              </label>
            </div>
          </div>

          {/* 예약 현황 · 수동 시작/종료 */}
          {editId && selectedSeason && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-[12px] leading-relaxed text-slate-700">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                        selectedSeason.phase === "active"
                          ? "bg-emerald-100 text-emerald-700"
                          : selectedSeason.phase === "scheduled"
                            ? "bg-amber-100 text-amber-600"
                            : "bg-sky-100 text-slate-700"
                      }`}
                    >
                      {SEASON_PHASE_LABEL[selectedSeason.phase]}
                    </span>
                    <span>
                      <b className="text-slate-900">{formatKstDateTime(selectedSeason.startsAt)}</b> ~{" "}
                      <b className="text-slate-900">{formatKstDateTime(selectedSeason.endsAt)}</b>
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
                    {selectedSeason.phase === "scheduled" && (
                      <SeasonCountdown
                        targetIso={selectedSeason.startsAt}
                        prefix="시작까지"
                        className="font-bold text-amber-700"
                        doneLabel="시작 시각 도래!"
                      />
                    )}
                    {selectedSeason.phase === "active" && (
                      <SeasonCountdown
                        targetIso={selectedSeason.endsAt}
                        prefix="종료까지"
                        className="font-bold text-emerald-700"
                        doneLabel="종료 시각 도래!"
                      />
                    )}
                    <span>
                      {selectedSeason.phase === "scheduled"
                        ? "아직 시작 전 — 기록이 집계되지 않습니다. 시작 시각이 되면 자동으로 열립니다."
                        : selectedSeason.phase === "active"
                          ? "진행 중 — 시작 시각부터의 기록만 랭킹에 집계됩니다."
                          : "종료 — 결과가 확정되어 포디움(명예의 전당)에 보관됩니다."}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {selectedSeason.phase === "scheduled" && (
                    <button
                      type="button"
                      className="btn-primary !px-3.5 !py-2 !text-[12.5px]"
                      disabled={busyKey === "season-start"}
                      onClick={() => changeSeasonStatus("start")}
                    >
                      {busyKey === "season-start" ? "시작 중…" : "▶ 지금 바로 시작"}
                    </button>
                  )}
                  {selectedSeason.phase === "active" && (
                    <button
                      type="button"
                      className="btn-danger !px-3.5 !py-2 !text-[12.5px]"
                      disabled={busyKey === "season-end"}
                      onClick={() => changeSeasonStatus("end")}
                    >
                      {busyKey === "season-end" ? "종료 중…" : "■ 지금 종료"}
                    </button>
                  )}
                  {(selectedSeason.phase === "scheduled" || selectedSeason.phase === "active") && (
                    <Link
                      href="/board"
                      className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
                    >
                      대항전 보드 보기 →
                    </Link>
                  )}
                  {selectedSeason.phase === "ended" && (
                    <Link href="/hall" className="btn-ghost !px-3.5 !py-2 !text-[12.5px]">
                      🏆 명예의 전당 보기 →
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="season-min">
                최소 거리 (km)
              </label>
              <input
                id="season-min"
                type="number"
                step="0.1"
                min="0"
                className="field"
                placeholder="비우면 제한 없음"
                value={minDistance}
                onChange={(e) => setMinDistance(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="season-max">
                일일 최대 인정 (km)
              </label>
              <input
                id="season-max"
                type="number"
                step="0.5"
                min="0.5"
                className="field"
                placeholder="비우면 무제한"
                value={dailyMax}
                onChange={(e) => setDailyMax(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-500" htmlFor="season-bonus">
                주말 보너스 배율
              </label>
              <input
                id="season-bonus"
                type="number"
                step="0.05"
                min="1"
                max="3"
                className="field"
                placeholder="비우면 1배(없음)"
                value={weekendBonus}
                onChange={(e) => setWeekendBonus(e.target.value)}
              />
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            시즌 룰은 시즌·대항전 점수에만 적용됩니다. 개인 마일리지(오늘·이번 달·내 훈련 러닝 기록)에는 실제 거리가 그대로 반영되고, 비워 둔 항목은 제한 없음으로 동작합니다.
          </p>
          <div>
            <span className="mb-1 block text-[11px] font-bold text-slate-500">기본 인정 종목</span>
            <div className="flex flex-wrap gap-2">
              {ACTIVITY_CATEGORIES.map((c) => {
                const checked = allowedTypes.includes(c);
                return (
                  <label
                    key={c}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] font-semibold ${
                      checked
                        ? "border-blue-400 bg-blue-50 text-blue-700"
                        : "border-sky-200 bg-sky-50 text-slate-500"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-blue-600"
                      checked={checked}
                      onChange={(e) =>
                        setAllowedTypes((prev) =>
                          e.target.checked ? [...new Set([...prev, c])] : prev.filter((x) => x !== c),
                        )
                      }
                    />
                    {CATEGORY_LABELS[c]}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            {editId && (
              <button
                type="button"
                data-testid="admin-season-delete"
                className="btn-ghost mr-auto !border-red-200 !text-[12px] !text-red-600 hover:!bg-red-50"
                disabled={busyKey === "season-delete"}
                onClick={() => {
                  setDeleteModalError(null);
                  setSeasonDeleteOpen(true);
                }}
              >
                🗑️ 시즌 삭제
              </button>
            )}
            {editId && (
              <button
                type="button"
                className="btn-ghost !text-[12px]"
                onClick={() => loadSeason(selectedSeason ?? current ?? seasons[0])}
                disabled={!current && !selectedSeason}
              >
                되돌리기
              </button>
            )}
            <button type="button" className="btn-primary" disabled={busyKey === "season-save"} onClick={saveSeason}>
              {busyKey === "season-save" ? "저장 중…" : editId ? "시즌 수정 저장" : "새 시즌 만들기"}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            · 예약: 시작 일시와 종료 일시를 저장하면 그 시각에 맞춰 자동으로 시작·종료됩니다. (한국 시간 기준)
            <br />
            · 수동: 시즌을 선택한 뒤 [지금 바로 시작]을 누르면 그 시각부터 집계가 열리고, [지금 종료]를 누르면 그
            시각으로 결과가 확정됩니다. 시작 전·종료 후에는 가민 웹훅·직접 입력 모두 랭킹에 합산되지 않습니다.
          </p>
        </div>
      </section>

      {/* 최근 크루 상태 이벤트 */}
      <section className="panel p-5">
        <h2 className="mb-2 text-[15px] font-extrabold text-slate-900">최근 크루 상태 기록</h2>
        {events.length === 0 ? (
          <p className="text-[12px] text-slate-500">기록이 없습니다.</p>
        ) : (
          <ul className="space-y-1.5 text-[12px] text-slate-700">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-2">
                <span className="font-bold text-slate-900">{e.crewName}</span>
                <span className="text-slate-500">
                  {SUBSCRIPTION_EVENT_LABEL[e.eventType] ?? e.eventType}
                </span>
                {e.note && <span className="text-slate-500">— {cleanNote(e.note)}</span>}
                <span className="ml-auto text-[11px] text-slate-500">
                  {formatKstDateTime(e.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDeleteModal
        open={!!deleteCrewTarget}
        onClose={() => {
          if (busyKey !== null) return;
          setDeleteCrewTarget(null);
          setDeleteModalError(null);
        }}
        title="크루 삭제"
        targetLabel="삭제할 크루"
        targetName={deleteCrewTarget?.name ?? ""}
        warning={
          <>
            · 승인 대기 신청 크루든 개설된 크루든 삭제됩니다.
            <br />
            · 소속 크루원은 삭제되지 않고 무소속 회원으로 전환됩니다.
            <br />
            · 크루 게시글·댓글·팀·기록·가민 연동 등이 함께 삭제되며 되돌릴 수 없습니다.
          </>
        }
        busy={busyKey === `delete-${deleteCrewTarget?.id}`}
        error={deleteModalError}
        testIdPrefix="confirm-delete-crew"
        onConfirm={() => {
          if (deleteCrewTarget) void deleteCrew(deleteCrewTarget);
        }}
      />

      <ConfirmDeleteModal
        open={seasonDeleteOpen}
        onClose={() => {
          if (busyKey !== null) return;
          setSeasonDeleteOpen(false);
          setDeleteModalError(null);
        }}
        title="대항전 시즌 삭제"
        targetLabel="삭제할 대항전 시즌"
        targetName={selectedSeason?.name ?? name}
        warning={
          <>
            · 시즌과 참전 기록·순위 조정·경품 배너가 함께 삭제되며 되돌릴 수 없습니다.
            <br />
            · 크루별 마일리지 기록 자체는 지워지지 않습니다.
          </>
        }
        busy={busyKey === "season-delete"}
        error={deleteModalError}
        testIdPrefix="confirm-delete-season"
        onConfirm={() => void deleteSeason()}
      />

      {/* 회원 관리 모달 — 크루 배정 · 이동 · 역할 변경 · 크루에서 추방 (총관리자 전용) */}
      {manageMember && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[85] flex items-end justify-center bg-slate-900/45 p-3 backdrop-blur-sm sm:items-center sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="admin-member-modal-title"
              data-testid="admin-member-modal"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget && busyKey === null) setManageMemberId(null);
              }}
            >
              <div className="panel relative max-h-[88vh] w-full max-w-md overflow-y-auto p-5 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.55)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3
                      id="admin-member-modal-title"
                      className="text-[16px] leading-snug font-extrabold text-slate-900"
                    >
                      회원 관리 — {manageMember.name}
                    </h3>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500" title={manageMember.username}>
                      {manageMember.username || "-"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="닫기"
                    data-testid="admin-member-modal-close"
                    disabled={busyKey !== null}
                    onClick={() => setManageMemberId(null)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white text-[14px] font-bold text-slate-500 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-blue-700 disabled:opacity-40"
                  >
                    ✕
                  </button>
                </div>

                {/* 회원 상세 정보 — 모바일 슬림 1줄 바에서 빼낸 아이디·연락처·생년월일·가입일·주소·PB·해금 상태를
                    관리 모달 안에 그대로 유지(정보 손실 0). [🔓 전체 해금]도 이 안에서 바로 실행한다. */}
                <div
                  className="mt-3 rounded-xl border border-sky-100 bg-sky-50/50 p-3"
                  data-testid="admin-member-info"
                >
                  <div className="text-[11px] font-extrabold text-slate-500">회원 정보</div>
                  <dl className="mt-1.5 grid grid-cols-[54px_minmax(0,1fr)] gap-x-2 gap-y-1 text-[11.5px] leading-relaxed">
                    <dt className="font-bold text-slate-500">아이디</dt>
                    <dd className="min-w-0 break-all font-mono text-slate-800">{manageMember.username || "-"}</dd>
                    <dt className="font-bold text-slate-500">이메일</dt>
                    <dd className="min-w-0 break-all text-slate-800">{manageMember.email || "-"}</dd>
                    <dt className="font-bold text-slate-500">연락처</dt>
                    <dd className="whitespace-nowrap font-mono text-slate-800">{formatPhone(manageMember.phone) || "-"}</dd>
                    <dt className="font-bold text-slate-500">생년월일</dt>
                    <dd className="text-slate-800">
                      {formatBirthGender(manageMember.birthDate6, manageMember.genderDigit) || "-"}
                      {manageMember.genderDigit ? (
                        <span className="ml-1 text-[10px] text-slate-500">
                          {genderDigitLabel(manageMember.genderDigit)}
                        </span>
                      ) : null}
                    </dd>
                    <dt className="font-bold text-slate-500">주소</dt>
                    <dd className="min-w-0 break-words text-slate-800">{manageMember.address || "-"}</dd>
                    <dt className="font-bold text-slate-500">PB</dt>
                    <dd className="min-w-0 break-words text-slate-800">{managePbText || "-"}</dd>
                    <dt className="font-bold text-slate-500">가민</dt>
                    <dd className="text-slate-800">
                      {manageMember.garminConnected ? (
                        <span className="whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          ⌚ 연동
                        </span>
                      ) : (
                        "-"
                      )}
                    </dd>
                    <dt className="font-bold text-slate-500">마일리지</dt>
                    <dd className="whitespace-nowrap font-mono text-slate-800">
                      이번 달 {formatKm(manageMember.monthKm)}km · 누적 {formatKm(manageMember.totalKm)}km
                    </dd>
                    <dt className="font-bold text-slate-500">가입 수단</dt>
                    <dd className="text-slate-800" data-testid={`admin-member-signup-method-${manageMember.id}`}>
                      {manageMember.signupMethods?.length ? (
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <SignupMethodBadges methods={manageMember.signupMethods} />
                          <span className="text-[10.5px] font-semibold text-slate-500">
                            {manageMember.signupMethods.map((x) => x.label).join(" · ")}
                          </span>
                        </span>
                      ) : (
                        "-"
                      )}
                    </dd>
                    <dt className="font-bold text-slate-500">가입일</dt>
                    <dd className="text-slate-800">{formatKoreanDate(manageMember.createdAt.slice(0, 10))}</dd>
                  </dl>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-sky-100 pt-2.5">
                    <span className="text-[11px] font-bold text-slate-500">꾸미기 전체 해금</span>
                    <button
                      type="button"
                      data-testid={`admin-member-unlock-modal-${manageMember.id}`}
                      data-unlocked={manageMember.cardUnlockAll ? "true" : "false"}
                      aria-pressed={manageMember.cardUnlockAll}
                      title={
                        manageMember.cardUnlockAll
                          ? "클릭하면 꾸미기 잠금을 복구합니다"
                          : "테스터 혜택 — 이 회원의 MY CARD 꾸미기 잠금을 모두 해제합니다"
                      }
                      disabled={busyKey === `unlock-member-${manageMember.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleCardUnlock(
                          "member",
                          manageMember.id,
                          manageMember.name,
                          !manageMember.cardUnlockAll,
                        );
                      }}
                      className={`shrink-0 whitespace-nowrap rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition disabled:opacity-50 ${
                        manageMember.cardUnlockAll
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                      }`}
                    >
                      {busyKey === `unlock-member-${manageMember.id}`
                        ? "저장 중…"
                        : manageMember.cardUnlockAll
                          ? "🔓 해금됨 · 잠금"
                          : "🔓 전체 해금"}
                    </button>
                  </div>
                </div>

                {manageProtected ? (
                  <div
                    data-testid="admin-member-protected"
                    className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] font-semibold text-amber-800"
                  >
                    🛡️ 총관리자 보호 계정입니다. 크루 배정·이동·추방·역할 변경이 차단되어 있습니다.
                  </div>
                ) : null}

                <div className="mt-3" data-testid="admin-member-memberships">
                  <div className="text-[11px] font-extrabold text-slate-500">현재 소속 크루</div>
                  {manageMember.memberships.length === 0 ? (
                    <p className="mt-1 text-[12px] text-slate-500">무소속 (-)</p>
                  ) : (
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {manageMember.memberships.map((ms) => (
                        <li
                          key={ms.crewId}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold"
                          style={{ background: `${ms.crewColor}1f`, color: ms.crewColor }}
                          title={ms.isPrimary ? "주 크루" : "추가 소속"}
                        >
                          {ms.crewName} · {roleLabel(ms.role)}
                          {ms.isPrimary ? <span className="text-[9.5px] text-slate-500">주 크루</span> : null}
                          {ms.joinStatus !== "approved" ? (
                            <span className="text-[9.5px] text-amber-600">승인 대기</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold text-slate-600">크루</span>
                    <select
                      data-testid="admin-member-crew-select"
                      className="field !py-2 !text-[12.5px]"
                      value={manageCrewId}
                      onChange={(e) => onManageCrewChange(e.target.value)}
                      disabled={manageProtected}
                    >
                      <option value="">크루 선택</option>
                      {crewRows.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold text-slate-600">역할</span>
                    <select
                      data-testid="admin-member-role-select"
                      className="field !py-2 !text-[12.5px]"
                      value={manageRole}
                      onChange={(e) =>
                        setManageRole(e.target.value === "owner" ? "owner" : e.target.value === "manager" ? "manager" : "member")
                      }
                      disabled={manageProtected || manageIsOwnerThere}
                    >
                      <option value="member">크루원</option>
                      <option value="manager">운영진</option>
                      <option value="owner">크루장</option>
                    </select>
                  </label>
                </div>

                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  · <b className="text-slate-700">이동</b>하면 기존 주 크루 소속이 해제되고 선택한 크루로 옮겨집니다. (두 번째
                  크루 소속은 유지 · 최대 2개)
                  <br />· <b className="text-slate-700">크루장</b>으로 지정하면 기존 크루장은 운영진으로 전환됩니다.
                  <br />· <b className="text-slate-700">크루에서 추방</b>은 선택한 크루 소속만 해제하며 계정은 삭제되지 않습니다.
                </p>

                {manageError ? (
                  <p
                    role="alert"
                    data-testid="admin-member-modal-error"
                    className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-semibold text-red-600"
                  >
                    {manageError}
                  </p>
                ) : null}

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    data-testid="admin-member-remove-btn"
                    disabled={manageRemoveDisabled || busyKey !== null}
                    onClick={() => {
                      if (!manageMember) return;
                      setRemoveMemberError(null);
                      setRemoveMemberTarget({
                        member: manageMember,
                        crewId: manageCrewId,
                        crewName: manageCrew?.name ?? "크루",
                      });
                    }}
                    className="btn-danger !px-3 !py-2 !text-[12px] disabled:opacity-40"
                  >
                    크루에서 추방
                  </button>
                  <button
                    type="button"
                    data-testid="admin-member-assign-btn"
                    disabled={manageAssignDisabled || busyKey !== null}
                    onClick={() => void submitManage()}
                    className="btn-primary !px-3.5 !py-2 !text-[12px]"
                  >
                    {manageBusy ? "처리 중…" : manageAssignLabel}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      <ConfirmDeleteModal
        open={!!removeMemberTarget}
        onClose={() => {
          if (busyKey !== null) return;
          setRemoveMemberTarget(null);
          setRemoveMemberError(null);
        }}
        title="크루에서 추방"
        targetLabel="추방할 회원 · 소속 크루"
        targetName={removeMemberTarget ? `${removeMemberTarget.member.name} (${removeMemberTarget.crewName})` : ""}
        warning={
          <>
            · 선택한 크루에서 이 회원의 소속이 해제됩니다. (추방)
            <br />· 회원 계정 자체는 삭제되지 않으며, 다른 크루 소속은 그대로 유지됩니다.
            <br />· 이 크루가 주 크루였고 남은 크루가 없으면 무소속(-)이 됩니다.
          </>
        }
        busy={busyKey === "admin-member-remove"}
        error={removeMemberError}
        confirmLabel="추방"
        confirmKeyword="추방"
        busyLabel="추방 중…"
        testIdPrefix="confirm-remove-member"
        onConfirm={() => void confirmRemoveMember()}
      />

      {/* 회원 프로필 카드 모달 — 기존 MemberProfileModal 그대로 재사용 (모바일 바 · PC 표 행 클릭) */}
      {profileTarget ? (
        <MemberProfileModal
          memberId={profileTarget.id}
          name={profileTarget.name}
          onClose={() => setProfileTarget(null)}
        />
      ) : null}

      {/* 꾸미기 전체 해금 토글 토스트 (2.4초) */}
      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-[95] flex justify-center px-4" role="status" aria-live="polite">
          <div
            key={toast.seq}
            data-testid="admin-toast"
            data-toast-tone={toast.tone}
            className={
              toast.tone === "ok"
                ? "toast-pop max-w-[min(92vw,460px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[12.5px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
                : "toast-pop max-w-[min(92vw,460px)] rounded-2xl border border-rose-200 bg-white/95 px-4 py-2.5 text-center text-[12.5px] font-extrabold text-rose-600 shadow-[0_12px_32px_-10px_rgba(244,63,94,0.4),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
            }
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </div>
  );
}
