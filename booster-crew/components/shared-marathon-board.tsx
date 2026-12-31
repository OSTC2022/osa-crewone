"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { ShareLinkButton } from "@/components/share-link-button";
import { buildMarathonShareUrl, clientShareOrigin } from "@/lib/share-links";
import {
  SHARED_DISTANCE_FILTERS,
  SHARED_MARATHON_REGIONS,
  compareSharedMarathonEvents,
  formatSharedDistanceLabel,
  formatSharedDistancesLabel,
  normalizeSharedDistances,
  resolveSharedDistanceOptions,
  sharedMarathonStatusClass,
  sharedMarathonStatusLabel,
  type SharedMarathonBundle,
  type SharedMarathonEventView,
  type SharedMarathonSignupView,
} from "@/lib/shared-marathon";
import { SHARED_SCOPE_SQUARE_VALUE, type SharedViewerCrew } from "@/lib/shared-marathon-scope";

type Message = { type: "ok" | "err"; text: string } | null;

/** "부스터 러닝크루로 참여" / "원스텝으로 참여" / "광장(무소속)으로" — 마지막 한글 글자의 받침에 맞는 조사 */
function withRoParticle(name: string): string {
  const cleaned = name.trim();
  const lastHangul = cleaned.match(/[가-힣](?=[^가-힣]*$)/);
  if (lastHangul) {
    const code = lastHangul[0].charCodeAt(0);
    const hasBatchim = (code - 0xac00) % 28 !== 0;
    return `${cleaned}${hasBatchim ? "으로" : "로"}`;
  }
  return `${cleaned}(으)로`;
}

function DistanceBadges({
  distances,
  highlight = [],
}: {
  distances: string[];
  highlight?: string[];
}) {
  if (distances.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {distances.map((d) => {
        const mine = highlight.includes(d);
        return (
          <span
            key={d}
            className={`rounded-full border px-1.5 py-0.5 text-[10px] font-extrabold ${
              mine
                ? "border-blue-500 bg-blue-600 text-white"
                : "border-sky-200 bg-sky-50 text-slate-600"
            }`}
          >
            {formatSharedDistanceLabel(d)}
          </span>
        );
      })}
    </span>
  );
}

function CrewBadge({ signup }: { signup: SharedMarathonSignupView }) {
  if (!signup.crew_id) {
    return <span className="text-[9.5px] font-bold text-slate-400">무소속</span>;
  }
  const color = signup.crew_color ?? "#2563eb";
  return (
    <span
      className="rounded-full px-1.5 py-0 text-[9.5px] font-extrabold"
      style={{ background: `${color}1f`, color }}
    >
      {signup.crew_name ?? "크루"}
    </span>
  );
}

type ScopePickerState = {
  /** 크루방처럼 스코프가 고정일 때 그 크루 */
  fixedCrew: SharedViewerCrew | null;
  /** 광장 참여 크루 후보(0=무소속 · 1=자동 · 2=선택) */
  options: SharedViewerCrew[];
  selected: string;
  onSelect: (value: string) => void;
  /** 지금 보는 범위 밖에 이미 참여가 있을 때 그 스코프 이름 */
  otherScopeName: string | null;
  /** 종목 변경(edit)일 때 현재 참여 스코프 이름 */
  currentScopeName: string | null;
};

function DistancePickerModal({
  event,
  mode,
  pending,
  scope,
  onClose,
  onConfirm,
}: {
  event: SharedMarathonEventView | null;
  mode: "join" | "edit";
  pending: boolean;
  scope: ScopePickerState;
  onClose: () => void;
  onConfirm: (distances: string[], scopeValue: string) => void;
}) {
  const options = event ? resolveSharedDistanceOptions(event.distances) : [];
  const [selected, setSelected] = useState<string[]>(() => {
    if (!event) return [];
    if (mode === "edit") {
      const allowed = new Set(options);
      return normalizeSharedDistances(event.my_distances).filter((d) => allowed.has(d));
    }
    return options.length === 1 ? [...options] : [];
  });

  function toggle(id: string) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((v) => v !== id) : [...cur, id]));
  }

  const pickedCrew =
    scope.options.find((c) => c.id === scope.selected) ?? (scope.fixedCrew?.id === scope.selected ? scope.fixedCrew : null);
  const targetLabel = scope.fixedCrew
    ? scope.fixedCrew.name
    : scope.options.length === 0
      ? "개인(광장)"
      : pickedCrew?.name ?? scope.options[0].name;

  return (
    <CrewModal
      open={event != null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={mode === "edit" ? "종목 변경" : "참가 종목 선택"}
      description={
        event ? (
          <>
            <span className="block font-bold text-slate-800">{event.title}</span>
            <span className="mt-0.5 block">
              {mode === "edit"
                ? "참가할 종목을 다시 선택하세요. 하나 이상 필요합니다."
                : "참가할 종목을 하나 이상 선택하세요."}
            </span>
          </>
        ) : undefined
      }
      footer={
        <>
          <button type="button" className="btn-ghost !px-3.5 !py-2 !text-[12px]" disabled={pending} onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            data-testid="shared-distance-confirm-btn"
            className="btn-primary !px-3.5 !py-2 !text-[12px]"
            disabled={pending || selected.length === 0}
            onClick={() => onConfirm(normalizeSharedDistances(selected), scope.selected)}
          >
            {pending ? "처리 중…" : mode === "edit" ? "변경" : "참여"}
          </button>
        </>
      }
    >
      {/* 참여 스코프 — 어느 크루(또는 광장)로 참여 신청하는지 분명하게 */}
      {mode === "join" ? (
        <div
          data-testid="shared-distance-scope"
          className="mb-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2.5"
        >
          {scope.fixedCrew ? (
            <p className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-slate-800">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: scope.fixedCrew.color ?? "#2563eb" }}
              />
              <span className="truncate">{withRoParticle(scope.fixedCrew.name)} 참여</span>
              <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-blue-700">
                현재 크루방
              </span>
            </p>
          ) : scope.options.length === 0 ? (
            <p className="text-[12.5px] font-extrabold text-slate-800">🌊 개인(광장) 참여</p>
          ) : scope.options.length === 1 ? (
            <p className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-slate-800">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: scope.options[0].color ?? "#2563eb" }}
              />
              <span className="truncate">{withRoParticle(scope.options[0].name)} 참여</span>
            </p>
          ) : (
            <>
              <p className="text-[12.5px] font-extrabold text-slate-800">어느 크루로 참여할까요?</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="참여 크루 선택">
                {scope.options.map((crew) => {
                  const active = scope.selected === crew.id;
                  return (
                    <button
                      key={crew.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`shared-distance-scope-${crew.id}`}
                      onClick={() => scope.onSelect(crew.id)}
                      className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[12px] font-extrabold transition-colors ${
                        active
                          ? "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
                      }`}
                    >
                      <span
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{ background: crew.color ?? "#2563eb" }}
                      />
                      <span className="truncate">{crew.name}</span>
                      {crew.isPrimary ? (
                        <span className="shrink-0 text-[9px] font-extrabold text-blue-500">대표</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[10.5px] font-semibold text-slate-400">대표 크루가 기본으로 선택돼 있어요.</p>
            </>
          )}
          {scope.otherScopeName ? (
            <p className="mt-1.5 text-[11px] font-bold leading-snug text-amber-600">
              이미 {scope.otherScopeName} 참여 중이에요 · 확인하면 {targetLabel} 참여로 변경됩니다.
            </p>
          ) : null}
        </div>
      ) : scope.currentScopeName ? (
        <div className="mb-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
          <p className="text-[12px] font-extrabold text-slate-700">현재 참여: {scope.currentScopeName}</p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2" data-testid="shared-distance-options">
        {options.map((distance) => {
          const active = selected.includes(distance);
          return (
            <button
              key={distance}
              type="button"
              data-testid={`shared-distance-option-${distance}`}
              aria-pressed={active}
              onClick={() => toggle(distance)}
              className={`rounded-xl border px-3 py-3 text-[13.5px] font-extrabold transition-colors ${
                active
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-sky-100 bg-sky-50/60 text-slate-500 hover:border-sky-300 hover:text-slate-800"
              }`}
            >
              {formatSharedDistanceLabel(distance)}
            </button>
          );
        })}
      </div>
    </CrewModal>
  );
}

function ParticipantsModal({
  event,
  scopeTitle,
  emptyText,
  showCrewBadge,
  onClose,
}: {
  event: SharedMarathonEventView | null;
  scopeTitle: string;
  emptyText: string;
  showCrewBadge: boolean;
  onClose: () => void;
}) {
  return (
    <CrewModal
      open={event != null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={
        event ? (
          <>
            {event.title}
            <span className="ml-1.5 text-[12px] font-bold text-slate-400">
              {event.weekday_label} · {event.event_date_label} · {event.day_label}
            </span>
          </>
        ) : (
          "참여자 명단"
        )
      }
      description={event ? [event.region, event.location_label].filter(Boolean).join(" · ") || "참여자 명단" : undefined}
      maxWidthClass="max-w-lg"
    >
      {event ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-testid="shared-marathon-participant-scope"
              className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-extrabold text-blue-700"
            >
              {scopeTitle}
            </span>
            <span className="text-[12px] font-bold text-slate-600">👥 총 {event.signup_count}명 참여</span>
          </div>
          {event.signups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 py-5 text-center text-[12.5px] text-slate-500">
              {emptyText}
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto" data-testid="shared-marathon-participant-list">
              {event.signups.map((signup) => (
                <li
                  key={signup.member_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-3 py-2"
                >
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="truncate text-[12.5px] font-bold text-slate-800">{signup.member_name}</span>
                    {showCrewBadge ? <CrewBadge signup={signup} /> : null}
                  </span>
                  <DistanceBadges distances={signup.distances} />
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end pt-1">
            <button type="button" className="btn-ghost !px-3 !py-1.5 !text-[12px]" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>
      ) : null}
    </CrewModal>
  );
}

export function SharedMarathonBoard({
  initialBundle,
  focusEventId = null,
}: {
  initialBundle: SharedMarathonBundle;
  /** 딥링크 — ?event={대회 id} 그 대회 카드로 스크롤·강조 */
  focusEventId?: string | null;
}) {
  const bundle = initialBundle;
  const [events, setEvents] = useState<SharedMarathonEventView[]>(initialBundle.events);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [query, setQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState("전체");
  const [distanceFilter, setDistanceFilter] = useState("all");
  const [myOnly, setMyOnly] = useState(false);
  // 딥링크로 들어온 대회가 이미 지난 대회여도 보이도록 — 지난 대회 포함으로 시작
  const [includePast, setIncludePast] = useState(Boolean(focusEventId));
  const [participantEventId, setParticipantEventId] = useState<string | null>(null);
  const [distancePicker, setDistancePicker] = useState<{ eventId: string; mode: "join" | "edit" } | null>(null);
  const [pickerScope, setPickerScope] = useState<string>(SHARED_SCOPE_SQUARE_VALUE);
  const [cancelEventId, setCancelEventId] = useState<string | null>(null);

  const crewId = bundle.crewId;
  const canPinCrew = bundle.canPinCrew;
  const isCrewMode = bundle.mode === "crew";
  const canViewSignups = bundle.canViewSignups;
  const viewerCrews = bundle.viewerCrews;
  const multiViewerCrews = viewerCrews.length >= 2;
  const defaultLoungeScope =
    viewerCrews.find((c) => c.isPrimary)?.id ?? viewerCrews[0]?.id ?? SHARED_SCOPE_SQUARE_VALUE;
  const roomCrew: SharedViewerCrew | null =
    isCrewMode && bundle.crewId
      ? {
          id: bundle.crewId,
          name: bundle.crewName ?? "우리 크루",
          color: bundle.crewColor ?? null,
          isPrimary: true,
        }
      : null;
  const scopeTitle = isCrewMode
    ? `${bundle.crewName ?? "크루"} 참여자`
    : viewerCrews.length > 0
      ? `${viewerCrews.map((c) => c.name).join(" · ")} 참여자`
      : "광장(무소속) 참여자";
  const emptyText = isCrewMode
    ? "아직 이 크루에서 참여 신청한 크루원이 없어요."
    : viewerCrews.length > 0
      ? "아직 우리 크루에서 참여 신청한 크루원이 없어요."
      : "아직 광장(무소속) 참여자가 없어요.";

  const participantEvent = participantEventId ? events.find((e) => e.id === participantEventId) ?? null : null;
  const distanceEvent = distancePicker ? events.find((e) => e.id === distancePicker.eventId) ?? null : null;
  const cancelEvent = cancelEventId ? events.find((e) => e.id === cancelEventId) ?? null : null;

  // 딥링크(?event=) — 그 대회 카드로 스크롤
  useEffect(() => {
    if (!focusEventId) return;
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-testid="shared-marathon-event-${focusEventId}"]`);
      if (el && "scrollIntoView" in el) {
        (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [focusEventId]);

  /** 대회 일정 카톡용 직링크 — 크루방 /crews/{id}/marathon?event= · 광장 /lounge?tab=marathon&event= */
  function marathonShareUrl(eventId?: string | null): string {
    return buildMarathonShareUrl(clientShareOrigin(), {
      mode: isCrewMode ? "crew" : "lounge",
      crewId: bundle.crewId ?? bundle.viewerCrewId,
      eventId: eventId ?? null,
    });
  }

  function patchEvent(eventId: string, patch: Partial<SharedMarathonEventView>) {
    setEvents((prev) =>
      prev
        .map((e) => (e.id === eventId ? { ...e, ...patch } : e))
        .sort(compareSharedMarathonEvents),
    );
  }

  async function post<T extends Record<string, unknown>>(
    payload: Record<string, unknown>,
  ): Promise<({ ok: true } & T) | { ok: false; error: string }> {
    try {
      const res = await fetch("/api/marathon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        return { ok: false, error: typeof data.error === "string" ? data.error : "요청을 처리하지 못했습니다." };
      }
      return data as { ok: true } & T;
    } catch {
      return { ok: false, error: "네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." };
    }
  }

  /** 참여 모달에서 고른 스코프 값(crew id | "square")을 화면 표시용 크루 정보로 바꾼다 */
  function scopeCrewOf(scopeValue: string): SharedViewerCrew | null {
    if (!scopeValue || scopeValue === SHARED_SCOPE_SQUARE_VALUE) return null;
    if (roomCrew && roomCrew.id === scopeValue) return roomCrew;
    return viewerCrews.find((c) => c.id === scopeValue) ?? null;
  }

  async function toggleCrewPin(event: SharedMarathonEventView) {
    if (!crewId) return;
    setBusy(`pin-${event.id}`);
    const result = await post<{ pinned: boolean }>({ action: "toggle-crew-pin", crewId, eventId: event.id });
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, { is_crew_pinned: result.pinned });
    setMessage({
      type: "ok",
      text: result.pinned
        ? `[${event.title}] 대회를 우리 크루 상단에 고정했습니다.`
        : `[${event.title}] 대회 상단 고정을 해제했습니다.`,
    });
  }

  async function toggleAlert(event: SharedMarathonEventView) {
    setBusy(`alert-${event.id}`);
    setMessage(null);
    const payload: Record<string, unknown> = { action: "toggle-alert", eventId: event.id };
    if (isCrewMode && crewId) payload.crewId = crewId;
    const result = await post<{ subscribed: boolean }>(payload);
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, { is_alert_subscribed: result.subscribed });
    setMessage({
      type: "ok",
      text: result.subscribed
        ? `[${event.title}] 접수 시작 D-1·당일에 알림으로 알려 드려요.`
        : `[${event.title}] 접수 알림을 해제했습니다.`,
    });
  }

  function openJoinPicker(event: SharedMarathonEventView) {
    setPickerScope(isCrewMode && bundle.crewId ? bundle.crewId : defaultLoungeScope);
    setDistancePicker({ eventId: event.id, mode: "join" });
  }

  async function submitJoin(event: SharedMarathonEventView, distances: string[], scopeValue: string) {
    const wasSignedUp = event.is_signed_up;
    const prevSnapshot = event;
    const targetCrew = scopeCrewOf(scopeValue);
    setBusy(`signup-${event.id}`);
    setMessage(null);
    // 즉시 반영(낙관적) — 서버 응답 전에 버튼·참여자 표시가 바로 바뀐다
    if (wasSignedUp) {
      const myId = bundle.viewerMemberId ?? "me";
      patchEvent(event.id, {
        is_signed_up: false,
        my_distances: [],
        my_signup_scope_crew_id: null,
        my_signup_scope_crew_name: null,
        signup_count: Math.max(0, event.signup_count - 1),
        signups: event.signups.filter((s) => s.member_id !== myId),
      });
    } else {
      const myId = bundle.viewerMemberId ?? "me";
      const optimisticSignup: SharedMarathonSignupView = {
        member_id: myId,
        member_name: bundle.viewerName ?? "나",
        crew_id: targetCrew?.id ?? null,
        crew_name: targetCrew?.name ?? null,
        crew_color: targetCrew?.color ?? null,
        signed_at: new Date().toISOString(),
        distances,
      };
      patchEvent(event.id, {
        is_signed_up: true,
        my_distances: distances,
        my_signup_scope_crew_id: targetCrew?.id ?? null,
        my_signup_scope_crew_name: targetCrew?.name ?? "광장(무소속)",
        my_other_scope_crew_name: null,
        signup_count: event.signup_count + 1,
        signups: [...event.signups.filter((s) => s.member_id !== myId), optimisticSignup],
      });
    }
    const payload: Record<string, unknown> = { action: "toggle-signup", eventId: event.id, distances };
    if (isCrewMode && crewId) payload.crewId = crewId;
    else payload.signupScope = scopeValue;
    const result = await post<{
      signedUp: boolean;
      signupCount: number;
      distances: string[];
      signups: SharedMarathonSignupView[];
      movedFromCrewId: string | null;
      movedFromCrewName: string | null;
    }>(payload);
    setBusy(null);
    if (!result.ok) {
      patchEvent(event.id, prevSnapshot);
      setMessage({ type: "err", text: result.error });
      return;
    }
    const myId = bundle.viewerMemberId ?? "me";
    const mine = result.signedUp ? result.signups.find((s) => s.member_id === myId) : undefined;
    const myScopeName = result.signedUp ? mine?.crew_name ?? "광장(무소속)" : null;
    patchEvent(event.id, {
      is_signed_up: result.signedUp,
      signup_count: result.signupCount,
      signups: result.signups,
      my_distances: result.signedUp ? result.distances : [],
      my_signup_scope_crew_id: result.signedUp ? mine?.crew_id ?? null : null,
      my_signup_scope_crew_name: myScopeName,
      my_other_scope_crew_name: null,
    });
    setMessage({
      type: "ok",
      text: result.signedUp
        ? result.movedFromCrewName
          ? `${event.title} 참여를 ${result.movedFromCrewName} → ${withRoParticle(myScopeName ?? "광장(무소속)")} 변경했습니다. (${formatSharedDistancesLabel(result.distances)})`
          : `${event.title} 참여 신청 완료 · ${myScopeName ?? "광장(무소속)"} (${formatSharedDistancesLabel(result.distances)})`
        : `${event.title} 참여를 취소했습니다.`,
    });
  }

  async function submitDistanceUpdate(event: SharedMarathonEventView, distances: string[]) {
    const prevSnapshot = event;
    setBusy(`signup-${event.id}`);
    setMessage(null);
    patchEvent(event.id, {
      my_distances: distances,
      signups: event.signups.map((s) =>
        s.member_id === (bundle.viewerMemberId ?? "me") ? { ...s, distances } : s,
      ),
    });
    const payload: Record<string, unknown> = { action: "update-distances", eventId: event.id, distances };
    if (isCrewMode && crewId) payload.crewId = crewId;
    const result = await post<{ distances: string[]; signupCount: number; signups: SharedMarathonSignupView[] }>(payload);
    setBusy(null);
    if (!result.ok) {
      patchEvent(event.id, prevSnapshot);
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, {
      my_distances: result.distances,
      signup_count: result.signupCount,
      signups: result.signups,
    });
    setMessage({
      type: "ok",
      text: `참가 종목을 변경했습니다. (${formatSharedDistancesLabel(result.distances)})`,
    });
  }

  function confirmDistancePicker(distances: string[], scopeValue: string) {
    const picker = distancePicker;
    if (!picker || !distanceEvent) return;
    setDistancePicker(null);
    if (picker.mode === "join") void submitJoin(distanceEvent, distances, scopeValue);
    else void submitDistanceUpdate(distanceEvent, distances);
  }

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((event) => {
        if (!includePast && event.is_past) return false;
        if (myOnly && !event.is_signed_up) return false;
        if (regionFilter !== "전체") {
          if (regionFilter === "기타") {
            if (event.region && event.region !== "기타") return false;
          } else if (event.region !== regionFilter) {
            return false;
          }
        }
        if (distanceFilter !== "all" && !event.distances.includes(distanceFilter)) return false;
        if (q) {
          const hay = [
            event.title,
            event.location_label,
            event.region,
            event.organizer ?? "",
            event.event_date_label,
            event.distances.join(" "),
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareSharedMarathonEvents);
  }, [events, query, myOnly, distanceFilter, includePast, regionFilter]);

  const myCount = events.filter((e) => e.is_signed_up).length;
  const upcomingCount = events.filter((e) => !e.is_past).length;
  const crewPinnedCount = events.filter((e) => e.is_crew_pinned).length;

  const pickerState: ScopePickerState = {
    fixedCrew: isCrewMode ? roomCrew : null,
    options: isCrewMode ? [] : viewerCrews,
    selected: pickerScope,
    onSelect: setPickerScope,
    otherScopeName: distanceEvent && distancePicker?.mode === "join" ? distanceEvent.my_other_scope_crew_name : null,
    currentScopeName: distanceEvent ? distanceEvent.my_signup_scope_crew_name ?? "광장(무소속)" : null,
  };

  return (
    <div className="space-y-5" data-testid="shared-marathon-board">
      <section className="panel p-5 sm:p-6" data-testid="shared-marathon-header">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              {isCrewMode && bundle.crewName ? (
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">{bundle.crewName}</span>
              ) : null}
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-slate-600">🏆 전국 공용 대회 일정</span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">🔄 자동 업데이트</span>
              {!isCrewMode && canViewSignups ? (
                <span
                  data-testid="shared-marathon-viewer-scope"
                  className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700"
                >
                  {viewerCrews.length > 0
                    ? `👥 ${viewerCrews.map((c) => c.name).join(" · ")} 참여 현황`
                    : "🌊 광장(무소속) 참여 현황"}
                </span>
              ) : null}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">
              {isCrewMode ? "🏆 대회 일정" : "🏆 전국 마라톤 대회 일정"}
            </h1>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
              {isCrewMode
                ? "전국 공용 마라톤 대회 일정입니다. 이 크루방에서 참여 신청한 크루원만 표시돼요. 함께 나갈 주요 대회를 골라 종목을 선택해 참여 신청하고, 크루장·운영진은 우리 크루 주요 대회를 ⭐ 상단 고정할 수 있어요."
                : canViewSignups
                  ? "전국의 마라톤 대회가 자동으로 업데이트됩니다. 참여 명단과 카운트는 내 크루 참여자끼리만 표시돼요. [참여 신청]을 누르면 어느 크루로 참여할지 고를 수 있어요."
                  : "전국의 마라톤 대회 일정과 공식 신청 링크를 누구나 볼 수 있어요. 로그인하면 우리 크루 참여 현황도 확인할 수 있습니다."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 text-[11.5px] font-bold text-slate-500">
            <span className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-1.5">
              다가오는 대회 <b className="text-slate-800">{upcomingCount}</b>개
            </span>
            {bundle.isLoggedIn ? (
              <span className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-1.5">
                내 참여 <b className="text-blue-700">{myCount}</b>개
              </span>
            ) : null}
            {isCrewMode && canPinCrew ? (
              <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5">
                ⭐ 우리 크루 고정 <b className="text-amber-700">{crewPinnedCount}</b>개
              </span>
            ) : null}
            <ShareLinkButton
              testId="marathon-share-copy"
              url={marathonShareUrl(focusEventId)}
              label="🔗 링크 복사"
              title="대회 일정 카톡용 링크 복사"
              shareTitle={isCrewMode ? `${bundle.crewName ?? "크루"} 대회 일정` : "전국 마라톤 대회 일정"}
              shareText="눌러서 대회 일정 확인하고 참여하기"
              className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
            />
            <Link
              href="/live"
              data-testid="shared-marathon-live-link"
              className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-white px-3 py-1.5 text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
            >
              📡 라이브 트래킹 <span className="text-blue-400">→</span>
            </Link>
          </div>
        </div>

        {message ? (
          <div
            data-testid="shared-marathon-message"
            className={`mt-3 rounded-xl border px-3.5 py-2.5 text-[12.5px] font-semibold ${
              message.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-red-200 bg-red-50 text-red-600"
            }`}
          >
            {message.text}
          </div>
        ) : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            data-testid="shared-marathon-search"
            className="field !py-2 !text-[13px]"
            placeholder="대회명 · 지역 · 장소 검색"
            aria-label="대회 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            data-testid="shared-marathon-region"
            aria-label="지역 선택"
            className="field !w-full !py-2 !text-[12.5px] sm:!w-32"
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
          >
            {SHARED_MARATHON_REGIONS.map((r) => (
              <option key={r} value={r}>
                {r === "전체" ? "전체 지역" : r}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="shared-marathon-filter-all"
            aria-pressed={distanceFilter === "all"}
            onClick={() => setDistanceFilter("all")}
            className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
              distanceFilter === "all"
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
            }`}
          >
            전체
          </button>
          {SHARED_DISTANCE_FILTERS.map((f) => {
            const active = distanceFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`shared-marathon-filter-${f.id}`}
                aria-pressed={active}
                onClick={() => setDistanceFilter(active ? "all" : f.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
                  active
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
                }`}
              >
                {f.label}
              </button>
            );
          })}
          {bundle.isLoggedIn ? (
            <button
              type="button"
              data-testid="shared-marathon-filter-mine"
              aria-pressed={myOnly}
              onClick={() => setMyOnly((v) => !v)}
              className={`rounded-lg border px-3 py-1 text-[11.5px] font-extrabold transition-colors ${
                myOnly
                  ? "border-blue-500 bg-blue-600 text-white"
                  : "border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300"
              }`}
            >
              ⭐ 내 참여 대회{myCount > 0 ? ` ${myCount}` : ""}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="shared-marathon-filter-past"
            aria-pressed={includePast}
            onClick={() => setIncludePast((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
              includePast
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
            }`}
          >
            지난 대회 포함
          </button>
        </div>
      </section>

      <section className="space-y-2.5" data-testid="shared-marathon-event-list">
        {filteredEvents.length === 0 ? (
          <div className="panel p-8 text-center">
            <p className="text-[14px] font-bold text-slate-900">
              {events.length === 0
                ? "아직 등록된 대회 일정이 없어요."
                : query.trim()
                  ? "검색 결과가 없습니다."
                  : myOnly
                    ? "참여 신청한 대회가 없습니다."
                    : "조건에 맞는 대회가 없습니다."}
            </p>
            <p className="mt-1 text-[12.5px] text-slate-500">
              {events.length === 0
                ? "전국 공용 대회 일정이 동기화되면 여기에 자동으로 보여요."
                : "검색어나 필터를 바꿔 보세요."}
            </p>
          </div>
        ) : (
          filteredEvents.map((event) => {
            const pending = busy === `signup-${event.id}`;
            const pinPending = busy === `pin-${event.id}`;
            return (
              <div
                key={event.id}
                data-testid={`shared-marathon-event-${event.id}`}
                data-focus={focusEventId === event.id ? "true" : undefined}
                className={`panel p-4 ${focusEventId === event.id ? "ring-2 ring-blue-400 " : ""}${
                  event.is_crew_pinned ? "border-amber-300 bg-amber-50/30" : ""
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="mt-0.5 flex shrink-0 flex-col items-center gap-0.5">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-[13px] font-extrabold text-white">
                        {event.weekday_label}
                      </span>
                      <span className="text-[10.5px] font-bold tabular-nums text-slate-400">
                        {event.event_date_label}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {event.is_crew_pinned ? (
                          <span
                            data-testid={`shared-marathon-pinned-badge-${event.id}`}
                            className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700"
                          >
                            ⭐ 우리 크루 고정
                          </span>
                        ) : null}
                        <span className="text-[14.5px] font-extrabold leading-snug text-slate-900">{event.title}</span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10.5px] font-extrabold tabular-nums ${
                            event.days_until === 0
                              ? "border-blue-400 bg-blue-600 text-white"
                              : event.days_until > 0
                                ? "border-sky-300 bg-sky-50 text-blue-700"
                                : "border-slate-200 bg-slate-100 text-slate-400"
                          }`}
                        >
                          {event.day_label}
                        </span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-extrabold ${sharedMarathonStatusClass(event.status)}`}
                        >
                          {sharedMarathonStatusLabel(event.status)}
                        </span>
                      </div>
                      {event.location_label || event.region ? (
                        <p className="mt-1 flex flex-wrap items-center gap-1 text-[12px] font-semibold text-slate-600">
                          📍 {[event.region, event.location_label].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                      {event.organizer ? (
                        <p className="mt-0.5 text-[11px] text-slate-400">주최 {event.organizer}</p>
                      ) : null}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <DistanceBadges distances={event.distances} highlight={event.my_distances} />
                        {event.registration_end_date ? (
                          <span className="text-[10.5px] font-semibold text-slate-400">
                            접수 마감 {event.registration_end_date.slice(5).replace("-", ".")}
                          </span>
                        ) : null}
                        {event.registration_period ? (
                          <span className="text-[10.5px] text-slate-400">· {event.registration_period}</span>
                        ) : null}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {event.registration_href ? (
                          <a
                            href={event.registration_href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded-full border border-blue-200 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 hover:bg-blue-50"
                          >
                            공식 신청 ↗
                          </a>
                        ) : null}
                        {event.registration_info_href ? (
                          <a
                            href={event.registration_info_href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded-full border border-sky-200 px-2 py-0.5 text-[10.5px] font-bold text-slate-600 hover:bg-sky-50"
                          >
                            대회 정보 ↗
                          </a>
                        ) : null}
                        {event.is_signed_up && event.my_distances.length > 0 ? (
                          <span
                            data-testid={`shared-marathon-my-scope-${event.id}`}
                            className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white"
                          >
                            내 종목 {formatSharedDistancesLabel(event.my_distances)}
                            {!isCrewMode && event.my_signup_scope_crew_name
                              ? ` · ${event.my_signup_scope_crew_name}`
                              : ""}
                          </span>
                        ) : null}
                      </div>

                      {/* 참여자 명단 — 지금 보는 범위(크루방 / 광장 내 크루)의 참여자만. 비로그인은 비노출 */}
                      {canViewSignups ? (
                        <div
                          data-testid={`shared-marathon-participants-${event.id}`}
                          className="mt-2.5 rounded-xl border border-sky-100 bg-sky-50/50 px-3 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => setParticipantEventId(event.id)}
                            className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-slate-600 hover:text-blue-700"
                          >
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                                event.signup_count > 0
                                  ? "border-blue-300 bg-blue-50 text-blue-700"
                                  : "border-sky-100 bg-white text-slate-400"
                              }`}
                            >
                              👥 {event.signup_count}명 참여
                            </span>
                            {event.signup_count > 0 ? <span className="text-[10.5px]">명단 보기 →</span> : null}
                          </button>
                          {event.signups.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {event.signups.map((signup) => (
                                <span
                                  key={signup.member_id}
                                  data-testid={`shared-marathon-participant-chip-${event.id}-${signup.member_id}`}
                                  className="inline-flex flex-wrap items-center gap-1 rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-700"
                                >
                                  <span>{signup.member_name}</span>
                                  {!isCrewMode ? <CrewBadge signup={signup} /> : null}
                                  {signup.distances.length > 0 ? (
                                    <span className="text-blue-700">{formatSharedDistancesLabel(signup.distances)}</span>
                                  ) : null}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div
                          data-testid={`shared-marathon-participants-locked-${event.id}`}
                          className="mt-2.5 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-1.5"
                        >
                          <Link
                            href={`/login?next=${encodeURIComponent("/lounge?tab=marathon")}`}
                            className="text-[11px] font-bold text-slate-500 hover:text-blue-700"
                          >
                            🔒 로그인하면 우리 크루 참여 현황을 볼 수 있어요
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-end">
                    <ShareLinkButton
                      testId={`shared-marathon-share-${event.id}`}
                      url={marathonShareUrl(event.id)}
                      label="🔗 링크"
                      title="이 대회 링크 복사 — 카톡에 붙여 넣으면 바로 이 대회로 열려요"
                      shareTitle={event.title}
                      className="rounded-lg border border-sky-100 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                    />
                    {bundle.isLoggedIn ? (
                      <button
                        type="button"
                        data-testid={`shared-marathon-alert-${event.id}`}
                        aria-pressed={event.is_alert_subscribed}
                        disabled={busy === `alert-${event.id}`}
                        onClick={() => void toggleAlert(event)}
                        title="대회 접수 시작 D-1·당일과 내 참여 대회 D-7·D-1에 알려 드려요"
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors ${
                          event.is_alert_subscribed
                            ? "border-blue-300 bg-blue-50 text-blue-700"
                            : "border-sky-100 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-700"
                        }`}
                      >
                        {event.is_alert_subscribed ? "🔔 접수 알림 중" : "🔔 접수 알림"}
                      </button>
                    ) : null}
                    {isCrewMode && canPinCrew ? (
                      <button
                        type="button"
                        data-testid={`shared-marathon-pin-${event.id}`}
                        disabled={pinPending}
                        onClick={() => void toggleCrewPin(event)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors ${
                          event.is_crew_pinned
                            ? "border-amber-300 bg-amber-50 text-amber-700"
                            : "border-sky-100 bg-white text-slate-500 hover:border-amber-300 hover:text-amber-700"
                        }`}
                      >
                        {event.is_crew_pinned ? "⭐ 상단 고정됨" : "⭐ 상단 고정"}
                      </button>
                    ) : null}

                    {!bundle.isLoggedIn ? (
                      <Link
                        href={`/login?next=${encodeURIComponent("/lounge?tab=marathon")}`}
                        data-testid={`shared-marathon-login-${event.id}`}
                        className="btn-ghost !px-3 !py-1.5 !text-[11.5px]"
                      >
                        로그인하고 참여
                      </Link>
                    ) : event.is_signed_up ? (
                      <>
                        <button
                          type="button"
                          data-testid={`shared-marathon-toggle-${event.id}`}
                          disabled={pending}
                          onClick={() => setCancelEventId(event.id)}
                          className="btn-danger !px-3 !py-1.5 !text-[11.5px]"
                        >
                          {pending ? "처리 중…" : "참여 취소"}
                        </button>
                        <button
                          type="button"
                          data-testid={`shared-marathon-change-${event.id}`}
                          disabled={pending}
                          onClick={() => {
                            setPickerScope(
                              event.my_signup_scope_crew_id ?? SHARED_SCOPE_SQUARE_VALUE,
                            );
                            setDistancePicker({ eventId: event.id, mode: "edit" });
                          }}
                          className="text-[10.5px] font-bold text-blue-600 hover:underline"
                        >
                          종목 변경
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid={`shared-marathon-toggle-${event.id}`}
                        disabled={pending}
                        onClick={() => openJoinPicker(event)}
                        className="btn-primary !px-3.5 !py-1.5 !text-[12px]"
                      >
                        {pending ? "처리 중…" : "🙋 참여 신청"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {distancePicker && distanceEvent ? (
        <DistancePickerModal
          key={`${distancePicker.eventId}-${distancePicker.mode}`}
          event={distanceEvent}
          mode={distancePicker.mode}
          pending={busy === `signup-${distanceEvent.id}`}
          scope={pickerState}
          onClose={() => setDistancePicker(null)}
          onConfirm={confirmDistancePicker}
        />
      ) : null}

      {participantEvent ? (
        <ParticipantsModal
          event={participantEvent}
          scopeTitle={scopeTitle}
          emptyText={emptyText}
          showCrewBadge={!isCrewMode}
          onClose={() => setParticipantEventId(null)}
        />
      ) : null}

      <CrewModal
        open={cancelEvent != null}
        onOpenChange={(next) => {
          if (!next) setCancelEventId(null);
        }}
        title="참여를 취소할까요?"
        description={
          cancelEvent
            ? cancelEvent.my_signup_scope_crew_name && !isCrewMode
              ? `${cancelEvent.title} · ${cancelEvent.my_signup_scope_crew_name} 참여 신청을 취소합니다.`
              : `${cancelEvent.title} 참여 신청을 취소합니다.`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={cancelEvent ? busy === `signup-${cancelEvent.id}` : false}
              onClick={() => setCancelEventId(null)}
            >
              유지
            </button>
            <button
              type="button"
              data-testid="shared-marathon-cancel-confirm"
              className="btn-danger !px-3.5 !py-2 !text-[12px]"
              disabled={cancelEvent ? busy === `signup-${cancelEvent.id}` : true}
              onClick={() => {
                const target = cancelEvent;
                setCancelEventId(null);
                if (target) {
                  void submitJoin(
                    target,
                    [],
                    target.my_signup_scope_crew_id ?? SHARED_SCOPE_SQUARE_VALUE,
                  );
                }
              }}
            >
              참여 취소
            </button>
          </>
        }
      >
        <p className="text-[12.5px] text-slate-500">언제든 다시 참여 신청할 수 있어요.</p>
      </CrewModal>
    </div>
  );
}
