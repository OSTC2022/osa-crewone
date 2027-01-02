"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { getCountry } from "@/lib/i18n/countries";
import { localizeProvince, localizeRegionFilter, localizeWeekday } from "@/lib/i18n/labels";
import { formatMessage } from "@/lib/i18n/messages";
import {
  SHARED_MARATHON_COUNTRY_CODES,
  countSharedMarathonByCountry,
  filterSharedMarathonEvents,
  isSharedMarathonCountryEmpty,
  normalizeSharedMarathonCountry,
  shouldShowSharedMarathonRegionFilter,
  type SharedMarathonCountryFilter,
} from "@/lib/shared-marathon-country";
import { IconCheck, IconLink } from "@/components/crewone-icons";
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

/** 헤더 우상단 아이콘 전용 버튼(링크 복사 · 라이브 트래킹) 공통 모양 — 글자 없이 36×36 */
const HEADER_ICON_BUTTON_CLASS =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border p-0 leading-none transition active:scale-95 disabled:opacity-50";

/** 카드 하단 링크 복사 아이콘 버튼 공통 모양 — 글자 없이 36×36 */
const CARD_LINK_ICON_BUTTON_CLASS =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-white p-0 text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50 active:scale-95 disabled:opacity-50";

/** 복사 준비 중 — 아이콘 자리에 도는 스피너 */
function CopyBusySpinner() {
  return <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" aria-hidden="true" />;
}

/** 라이브 트래킹 아이콘 — 안테나 전파 */
function LiveTrackingIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      <path d="M16.24 7.76a6 6 0 0 1 0 8.49" />
      <path d="M7.76 16.24a6 6 0 0 1 0-8.49" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      <path d="M4.93 19.07a10 10 0 0 1 0-14.14" />
    </svg>
  );
}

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
  const { m } = useI18n();
  if (!signup.crew_id) {
    return <span className="text-[9.5px] font-bold text-slate-400">{m.marathon.noCrew}</span>;
  }
  const color = signup.crew_color ?? "#2563eb";
  return (
    <span
      className="rounded-full px-1.5 py-0 text-[9.5px] font-extrabold"
      style={{ background: `${color}1f`, color }}
    >
      {signup.crew_name ?? m.marathon.crewFallback}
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
  const { m, locale } = useI18n();
  const ms = m.marathon;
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
      ? ms.personalScope
      : pickedCrew?.name ?? scope.options[0].name;

  return (
    <CrewModal
      open={event != null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={mode === "edit" ? ms.titleEdit : ms.titlePick}
      description={
        event ? (
          <>
            <span className="block font-bold text-slate-800">{event.title}</span>
            <span className="mt-0.5 block">{mode === "edit" ? ms.descEdit : ms.descPick}</span>
          </>
        ) : undefined
      }
      footer={
        <>
          <button type="button" className="btn-ghost !px-3.5 !py-2 !text-[12px]" disabled={pending} onClick={onClose}>
            {ms.cancel}
          </button>
          <button
            type="button"
            data-testid="shared-distance-confirm-btn"
            className="btn-primary !px-3.5 !py-2 !text-[12px]"
            disabled={pending || selected.length === 0}
            onClick={() => onConfirm(normalizeSharedDistances(selected), scope.selected)}
          >
            {pending ? ms.processing : mode === "edit" ? ms.change : ms.join}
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
              <span className="truncate">
                {locale === "en" ? formatMessage(ms.joinAs, { crew: scope.fixedCrew.name }) : `${withRoParticle(scope.fixedCrew.name)} 참여`}
              </span>
              <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-blue-700">
                {ms.currentCrewRoom}
              </span>
            </p>
          ) : scope.options.length === 0 ? (
            <p className="text-[12.5px] font-extrabold text-slate-800">{ms.personalJoin}</p>
          ) : scope.options.length === 1 ? (
            <p className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-slate-800">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: scope.options[0].color ?? "#2563eb" }}
              />
              <span className="truncate">
                {locale === "en" ? formatMessage(ms.joinAs, { crew: scope.options[0].name }) : `${withRoParticle(scope.options[0].name)} 참여`}
              </span>
            </p>
          ) : (
            <>
              <p className="text-[12.5px] font-extrabold text-slate-800">{ms.whichCrew}</p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={ms.chooseCrewAria}>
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
                        <span className="shrink-0 text-[9px] font-extrabold text-blue-500">{ms.primaryTag}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[10.5px] font-semibold text-slate-400">{ms.primaryHint}</p>
            </>
          )}
          {scope.otherScopeName ? (
            <p className="mt-1.5 text-[11px] font-bold leading-snug text-amber-600">
              {formatMessage(ms.otherScope, { other: scope.otherScopeName, target: targetLabel })}
            </p>
          ) : null}
        </div>
      ) : scope.currentScopeName ? (
        <div className="mb-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2">
          <p className="text-[12px] font-extrabold text-slate-700">{formatMessage(ms.currentJoin, { scope: scope.currentScopeName })}</p>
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
  const { m, locale } = useI18n();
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
              {localizeWeekday(event.weekday_label, locale)} · {event.event_date_label} · {event.day_label}
            </span>
          </>
        ) : (
          m.marathon.rosterTitle
        )
      }
      description={
        event
          ? [event.region ? localizeProvince(event.region, locale) : "", event.location_label].filter(Boolean).join(" · ") ||
            m.marathon.rosterTitle
          : undefined
      }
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
            <span className="text-[12px] font-bold text-slate-600">{formatMessage(m.marathon.rosterTotal, { count: event.signup_count })}</span>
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
              {m.marathon.close}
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
  const { m, locale, country } = useI18n();
  const ms = m.marathon;
  const bundle = initialBundle;
  const [events, setEvents] = useState<SharedMarathonEventView[]>(initialBundle.events);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [query, setQuery] = useState("");
  // 🌏 지구본에서 누른 지역(국가)이 대회 일정의 기본 필터 — ?event= 딥링크 대회가 있으면 그 대회의 국가로 시작.
  //    사용자가 국가 칩을 누른 값은 "그 지구본 국가에서 고른 값"으로만 유지 된다: 지구본 국가가 바꾸면 즉시 새 국가로 따라간다.
  const globeCountry = normalizeSharedMarathonCountry(country);
  const [countryPick, setCountryPick] = useState<{ base: string; value: SharedMarathonCountryFilter } | null>(null);
  // 한국 시/도(region) 필터 — 그 국가(KR)에서 고른 값으로만 유지, 다른 국가·전체 보기에서는 항상 "전체"
  const [regionPick, setRegionPick] = useState<{ base: SharedMarathonCountryFilter; value: string } | null>(null);
  const [distanceFilter, setDistanceFilter] = useState("all");
  const [myOnly, setMyOnly] = useState(false);
  // 딥링크로 들어온 대회가 이미 지난 대회여도 보이도록 — 지난 대회 포함으로 시작
  const [includePast, setIncludePast] = useState(Boolean(focusEventId));
  const [participantEventId, setParticipantEventId] = useState<string | null>(null);
  const [distancePicker, setDistancePicker] = useState<{ eventId: string; mode: "join" | "edit" } | null>(null);
  const [pickerScope, setPickerScope] = useState<string>(SHARED_SCOPE_SQUARE_VALUE);
  const [cancelEventId, setCancelEventId] = useState<string | null>(null);
  const countryStripRef = useRef<HTMLDivElement>(null);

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
          name: bundle.crewName ?? ms.ourCrew,
          color: bundle.crewColor ?? null,
          isPrimary: true,
        }
      : null;
  const scopeTitle = isCrewMode
    ? formatMessage(ms.participantsOf, { name: bundle.crewName ?? ms.crewFallback })
    : viewerCrews.length > 0
      ? formatMessage(ms.participantsOf, { name: viewerCrews.map((c) => c.name).join(" · ") })
      : ms.participantsOpen;
  const emptyText = isCrewMode ? ms.emptyCrew : viewerCrews.length > 0 ? ms.emptyMyCrew : ms.emptyOpen;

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

  // 🌏 지구본 선택 국가가 바뀌면(country) 기본 국가 필터가 즉시 따라간다 — 파생 값이라 effect 없이도 반영된다
  const focusCountry = focusEventId
    ? (() => {
        const focused = initialBundle.events.find((e) => e.id === focusEventId);
        return focused ? normalizeSharedMarathonCountry(focused.country) : null;
      })()
    : null;
  const countryFilter: SharedMarathonCountryFilter =
    countryPick && countryPick.base === globeCountry ? countryPick.value : (focusCountry ?? globeCountry);
  function pickCountry(next: SharedMarathonCountryFilter) {
    setCountryPick({ base: globeCountry, value: next });
  }
  // 국가 칩 가로 스크롤 — 선택된 국가 칩(예: SG·MY)이 화면 밖이면 가운데로 보이게 맞춘다
  useEffect(() => {
    const el = countryStripRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active) return;
    const elRect = el.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const left = activeRect.left - elRect.left + el.scrollLeft;
    const right = left + activeRect.width;
    if (left >= el.scrollLeft + 8 && right <= el.scrollLeft + el.clientWidth - 8) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    const target = Math.max(0, Math.min(max, Math.round(left - (el.clientWidth - activeRect.width) / 2)));
    el.scrollTo({ left: target, behavior: "auto" });
  }, [countryFilter]);
  const showRegionFilter = shouldShowSharedMarathonRegionFilter(countryFilter);
  const regionFilter = showRegionFilter && regionPick && regionPick.base === countryFilter ? regionPick.value : "전체";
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
        return { ok: false, error: typeof data.error === "string" ? data.error : ms.errReq };
      }
      return data as { ok: true } & T;
    } catch {
      return { ok: false, error: ms.errNet };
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
      text: result.pinned ? formatMessage(ms.pinnedOn, { title: event.title }) : formatMessage(ms.pinnedOff, { title: event.title }),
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
      text: result.subscribed ? formatMessage(ms.alertOn, { title: event.title }) : formatMessage(ms.alertOff, { title: event.title }),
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
        member_name: bundle.viewerName ?? ms.meFallback,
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
        my_signup_scope_crew_name: targetCrew?.name ?? ms.openScope,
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
    const myScopeName = result.signedUp ? mine?.crew_name ?? ms.openScope : null;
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
          ? formatMessage(ms.joinMoved, {
              title: event.title,
              from: result.movedFromCrewName,
              to: myScopeName ?? ms.openScope,
              dist: formatSharedDistancesLabel(result.distances),
            })
          : formatMessage(ms.joinDone, {
              title: event.title,
              scope: myScopeName ?? ms.openScope,
              dist: formatSharedDistancesLabel(result.distances),
            })
        : formatMessage(ms.joinCanceled, { title: event.title }),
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
      text: formatMessage(ms.distChanged, { dist: formatSharedDistancesLabel(result.distances) }),
    });
  }

  function confirmDistancePicker(distances: string[], scopeValue: string) {
    const picker = distancePicker;
    if (!picker || !distanceEvent) return;
    setDistancePicker(null);
    if (picker.mode === "join") void submitJoin(distanceEvent, distances, scopeValue);
    else void submitDistanceUpdate(distanceEvent, distances);
  }

  const filteredEvents = useMemo(
    () =>
      filterSharedMarathonEvents(events, {
        country: countryFilter,
        region: regionFilter,
        distance: distanceFilter,
        query,
        myOnly,
        includePast,
      }).sort(compareSharedMarathonEvents),
    [events, countryFilter, regionFilter, distanceFilter, query, myOnly, includePast],
  );

  // 국가 칩 건수(다가오는 대회만) · 0건 폴백 판정
  const countryCounts = useMemo(() => countSharedMarathonByCountry(events), [events]);
  const countryEmpty = isSharedMarathonCountryEmpty(countryCounts, countryFilter);
  const countryLabel =
    countryFilter === "ALL"
      ? ""
      : (() => {
          const cfg = getCountry(countryFilter);
          return locale === "ko" ? cfg.nameKo : cfg.name;
        })();

  function countryChipClass(active: boolean): string {
    return `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-extrabold transition-colors ${
      active
        ? "border-blue-500 bg-blue-600 text-white shadow-sm"
        : "border-sky-100 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50"
    }`;
  }

  function distanceChipClass(active: boolean): string {
    return `inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-3 py-1 text-[11.5px] font-bold transition-colors ${
      active
        ? "border-blue-500 bg-blue-50 text-blue-700"
        : "border-sky-100 bg-white text-slate-500 hover:border-sky-300 hover:text-slate-800"
    }`;
  }

  const myCount = events.filter((e) => e.is_signed_up).length;

  const pickerState: ScopePickerState = {
    fixedCrew: isCrewMode ? roomCrew : null,
    options: isCrewMode ? [] : viewerCrews,
    selected: pickerScope,
    onSelect: setPickerScope,
    otherScopeName: distanceEvent && distancePicker?.mode === "join" ? distanceEvent.my_other_scope_crew_name : null,
    currentScopeName: distanceEvent ? distanceEvent.my_signup_scope_crew_name ?? ms.openScope : null,
  };

  const countBadgeClass = (active: boolean) =>
    `rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${active ? "bg-white/20 text-white" : "bg-sky-50 text-slate-500"}`;

  return (
    <div className="space-y-4" data-testid="shared-marathon-board">
      <section className="panel p-4 sm:p-6" data-testid="shared-marathon-header">
        {/* 제목 + 한 줄 안내 + 우측 상단 아이콘 전용(링크 복사 · 라이브 트래킹) */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[21px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">
              {isCrewMode ? ms.headingCrew : ms.headingNational}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] font-medium leading-snug text-slate-500">
              {isCrewMode && bundle.crewName ? (
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-extrabold text-blue-700">{bundle.crewName}</span>
              ) : null}
              {!isCrewMode && canViewSignups ? (
                <span
                  data-testid="shared-marathon-viewer-scope"
                  className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-extrabold text-indigo-700"
                >
                  {viewerCrews.length > 0
                    ? formatMessage(ms.statusCrew, { names: viewerCrews.map((c) => c.name).join(" · ") })
                    : ms.statusOpen}
                </span>
              ) : null}
              <span>{isCrewMode ? ms.introCrew : canViewSignups ? ms.introSignedIn : ms.introGuest}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5" data-testid="shared-marathon-header-actions">
            <ShareLinkButton
              testId="marathon-share-copy"
              url={marathonShareUrl(focusEventId)}
              label={<IconLink className="h-[18px] w-[18px]" />}
              copiedLabel={<IconCheck className="h-[18px] w-[18px]" />}
              busyLabel={<CopyBusySpinner />}
              ariaLabel={ms.copyLinkAria}
              title={ms.copyTitle}
              shareTitle={isCrewMode ? formatMessage(ms.shareCrew, { crew: bundle.crewName ?? ms.crewFallback }) : ms.shareNational}
              shareText={ms.shareText}
              className={`${HEADER_ICON_BUTTON_CLASS} border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100`}
            />
            <Link
              href="/live"
              data-testid="shared-marathon-live-link"
              aria-label={ms.liveLinkAria}
              title={ms.liveLinkAria}
              className={`${HEADER_ICON_BUTTON_CLASS} border-sky-100 bg-white text-slate-600 hover:border-sky-300 hover:bg-sky-50`}
            >
              <LiveTrackingIcon />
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

        {/* 🌏 국가(지역) — 종목·보기 필터와 분리한 상단 독립 스트립. 지구본에서 고른 국가가 기본 선택, 건수는 다가오는 대회 기준. 390px에서도 한 줄 가로 스크롤 */}
        <div
          className="mt-3.5 rounded-2xl border border-sky-100 bg-sky-50/60 px-2.5 py-2"
          data-testid="shared-marathon-country-strip"
        >
          <p className="mb-1 text-[10.5px] font-extrabold tracking-wide text-slate-500">{ms.filterCountry}</p>
          <div
            ref={countryStripRef}
            className="no-scrollbar -mx-0.5 flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5"
            role="group"
            aria-label={ms.countryAria}
            data-testid="shared-marathon-country-chips"
          >
            <button
              type="button"
              data-testid="shared-marathon-country-ALL"
              aria-pressed={countryFilter === "ALL"}
              onClick={() => pickCountry("ALL")}
              className={countryChipClass(countryFilter === "ALL")}
            >
              {ms.allCountries}
              <span className={countBadgeClass(countryFilter === "ALL")}>{countryCounts.ALL}</span>
            </button>
            {SHARED_MARATHON_COUNTRY_CODES.map((code) => {
              const cfg = getCountry(code);
              const active = countryFilter === code;
              return (
                <button
                  key={code}
                  type="button"
                  data-testid={`shared-marathon-country-${code}`}
                  aria-pressed={active}
                  onClick={() => pickCountry(code)}
                  className={countryChipClass(active)}
                >
                  {cfg.flag} {locale === "ko" ? cfg.nameKo : cfg.name}
                  <span className={countBadgeClass(active)}>{countryCounts[code]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 검색 + 종목 · 보기 필터 */}
        <div className="mt-3 space-y-2.5 border-t border-sky-100 pt-3">
          <div className="flex items-center gap-2">
            <input
              data-testid="shared-marathon-search"
              className="field min-w-0 flex-1 !py-2 !text-[13px]"
              placeholder={ms.searchPh}
              aria-label={ms.searchAria}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {/* 시/도 지역 필터는 한국(KR)을 볼 때만 — 해외 국가는 도시·주 이름을 검색어로 찾는다 */}
            {showRegionFilter ? (
              <select
                data-testid="shared-marathon-region"
                aria-label={ms.regionAria}
                className="field !w-[6.75rem] shrink-0 !px-2 !py-2 !text-[12px] sm:!w-32 sm:!text-[12.5px]"
                value={regionFilter}
                onChange={(e) => setRegionPick({ base: countryFilter, value: e.target.value })}
              >
                {SHARED_MARATHON_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r === "전체" ? ms.allRegions : localizeRegionFilter(r, locale)}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* 종목(거리) — 한 줄 가로 스크롤 */}
          <div className="min-w-0">
            <p className="mb-1 text-[10.5px] font-extrabold tracking-wide text-slate-400">{ms.filterDistance}</p>
            <div className="no-scrollbar -mx-0.5 flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto px-0.5 py-0.5">
              <button
                type="button"
                data-testid="shared-marathon-filter-all"
                aria-pressed={distanceFilter === "all"}
                onClick={() => setDistanceFilter("all")}
                className={distanceChipClass(distanceFilter === "all")}
              >
                {ms.all}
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
                    className={distanceChipClass(active)}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 보기 토글 — 내 참여 대회(로그인) · 지난 대회 포함 */}
          <div className="min-w-0">
            <p className="mb-1 text-[10.5px] font-extrabold tracking-wide text-slate-400">{ms.filterView}</p>
            <div className="flex flex-wrap items-center gap-1.5">
            {bundle.isLoggedIn ? (
              <button
                type="button"
                data-testid="shared-marathon-filter-mine"
                aria-pressed={myOnly}
                onClick={() => setMyOnly((v) => !v)}
                className={`rounded-full border px-3 py-1 text-[11.5px] font-extrabold transition-colors ${
                  myOnly
                    ? "border-blue-500 bg-blue-600 text-white"
                    : "border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300"
                }`}
              >
                {ms.myRaces}
                {myCount > 0 ? ` ${myCount}` : ""}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="shared-marathon-filter-past"
              aria-pressed={includePast}
              onClick={() => setIncludePast((v) => !v)}
              className={`rounded-full border px-3 py-1 text-[11.5px] font-bold transition-colors ${
                includePast
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-sky-100 bg-white text-slate-500 hover:border-sky-300 hover:text-slate-800"
              }`}
            >
              {ms.includePast}
            </button>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-2.5" data-testid="shared-marathon-event-list">
        {countryEmpty ? (
          /* 선택 국가 0건 폴백 — 안내 + 전체(글로벌) 보기 버튼 */
          <div className="panel p-6 text-center" data-testid="shared-marathon-country-empty">
            <p className="text-[14px] font-bold text-slate-900">
              {formatMessage(ms.countryEmpty, { country: countryLabel })}
            </p>
            <p className="mt-1 text-[12.5px] text-slate-500">{ms.countryEmptyHint}</p>
            {countryCounts.ALL > 0 ? (
              <button
                type="button"
                data-testid="shared-marathon-show-all"
                onClick={() => pickCountry("ALL")}
                className="btn-primary mt-3 !px-4 !py-2 !text-[12.5px]"
              >
                {ms.showAllCountries}
              </button>
            ) : (
              <p className="mt-2 text-[12px] text-slate-400">{ms.emptySync}</p>
            )}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="panel p-8 text-center">
            <p className="text-[14px] font-bold text-slate-900">
              {events.length === 0 ? ms.emptyNoEvents : query.trim() ? ms.emptySearch : myOnly ? ms.emptyMine : ms.emptyFilter}
            </p>
            <p className="mt-1 text-[12.5px] text-slate-500">
              {events.length === 0 ? ms.emptySync : ms.emptyHint}
            </p>
          </div>
        ) : (
          filteredEvents.map((event) => {
            const pending = busy === `signup-${event.id}`;
            const pinPending = busy === `pin-${event.id}`;
            return (
              <article
                key={event.id}
                data-testid={`shared-marathon-event-${event.id}`}
                data-focus={focusEventId === event.id ? "true" : undefined}
                className={`panel p-3.5 sm:p-4 ${focusEventId === event.id ? "ring-2 ring-blue-400 " : ""}${
                  event.is_crew_pinned ? "border-amber-300 bg-amber-50/30" : ""
                }`}
              >
                <div className="flex items-start gap-3">
                  {/* 날짜 배지 — 요일 + MM.DD */}
                  <div className="flex w-10 shrink-0 flex-col items-center gap-1">
                    <span className="inline-flex h-9 w-10 items-center justify-center rounded-xl bg-blue-600 text-[12.5px] font-extrabold text-white">
                      {localizeWeekday(event.weekday_label, locale)}
                    </span>
                    <span className="text-[10.5px] font-bold tabular-nums text-slate-400">
                      {event.event_date_label}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    {/* 대회명 + D-day + 접수 상태 */}
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <h2 className="text-[14.5px] font-extrabold leading-snug text-slate-900">{event.title}</h2>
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
                        {sharedMarathonStatusLabel(event.status, locale)}
                      </span>
                    </div>

                    {/* 공식 일정 · 우리 크루 고정 · 장소 */}
                    {event.is_crew_pinned || event.is_seed || event.location_label || event.region ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] font-semibold text-slate-600">
                        {event.is_crew_pinned ? (
                          <span
                            data-testid={`shared-marathon-pinned-badge-${event.id}`}
                            className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700"
                          >
                            {ms.pinnedBadge}
                          </span>
                        ) : null}
                        {event.is_seed ? (
                          <span
                            data-testid={`shared-marathon-seed-${event.id}`}
                            className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-700"
                          >
                            {ms.seedBadge}
                          </span>
                        ) : null}
                        {event.location_label || event.region ? (
                          <span className="min-w-0">
                            📍 {[event.region ? localizeProvince(event.region, locale) : "", event.location_label].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* 종목(거리) + 접수 마감 */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <DistanceBadges distances={event.distances} highlight={event.my_distances} />
                      {event.registration_end_date ? (
                        <span className="text-[10.5px] font-semibold text-slate-400">
                          {formatMessage(ms.regEnd, { date: event.registration_end_date.slice(5).replace("-", ".") })}
                        </span>
                      ) : null}
                    </div>

                    {/* 공식 신청 · 접수 플랫폼 · 대회 정보 · 내 종목 */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {event.registration_href ? (
                        <a
                          href={event.registration_href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-extrabold text-white transition-colors hover:bg-blue-700"
                        >
                          {ms.officialApply}
                        </a>
                      ) : null}
                      {event.registration_href && event.source_platform ? (
                        <span
                          data-testid={`shared-marathon-platform-${event.id}`}
                          className="inline-flex items-center rounded-lg border border-blue-100 bg-blue-50 px-2 py-1 text-[10px] font-extrabold text-blue-700"
                        >
                          {formatMessage(ms.viaPlatform, { platform: event.source_platform })}
                        </span>
                      ) : null}
                      {event.registration_info_href ? (
                        <a
                          href={event.registration_info_href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-sky-50"
                        >
                          {ms.raceInfo}
                        </a>
                      ) : null}
                      {event.is_signed_up && event.my_distances.length > 0 ? (
                        <span
                          data-testid={`shared-marathon-my-scope-${event.id}`}
                          className="inline-flex items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white"
                        >
                          {formatMessage(ms.myDistances, { dist: formatSharedDistancesLabel(event.my_distances) })}
                          {!isCrewMode && event.my_signup_scope_crew_name
                            ? ` · ${event.my_signup_scope_crew_name}`
                            : ""}
                        </span>
                      ) : null}
                    </div>

                    {/* 참여자 명단 — 로그인한 크루원에게만. 시드(공식 일정) 카드는 명단 없음 */}
                    {event.is_seed ? null : canViewSignups ? (
                      <div
                        data-testid={`shared-marathon-participants-${event.id}`}
                        className="mt-2 flex flex-wrap items-center gap-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => setParticipantEventId(event.id)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                            event.signup_count > 0
                              ? "border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300"
                              : "border-sky-100 bg-sky-50/60 text-slate-400"
                          }`}
                        >
                          {formatMessage(ms.joinedCount, { count: event.signup_count })}
                          {event.signup_count > 0 ? <span className="text-[10.5px] font-bold">{ms.rosterLink}</span> : null}
                        </button>
                        {event.signups.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {event.signups.map((signup) => (
                              <span
                                key={signup.member_id}
                                data-testid={`shared-marathon-participant-chip-${event.id}-${signup.member_id}`}
                                className="inline-flex flex-wrap items-center gap-1 rounded-full border border-sky-100 bg-sky-50/60 px-2 py-0.5 text-[10.5px] font-bold text-slate-600"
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
                    ) : null}
                  </div>
                </div>

                {/* 카드 하단 액션 — 시드(공식 일정) 카드는 공식 신청 아웃링크만 */}
                {event.is_seed ? null : (
                  <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-sky-50 pt-2.5">
                    {bundle.isLoggedIn ? (
                      <button
                        type="button"
                        data-testid={`shared-marathon-alert-${event.id}`}
                        aria-pressed={event.is_alert_subscribed}
                        disabled={busy === `alert-${event.id}`}
                        onClick={() => void toggleAlert(event)}
                        title={ms.alertTitle}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition-colors ${
                          event.is_alert_subscribed
                            ? "border-blue-300 bg-blue-50 text-blue-700"
                            : "border-sky-100 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-700"
                        }`}
                      >
                        {event.is_alert_subscribed ? ms.alertOnBtn : ms.alertBtn}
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
                        {event.is_crew_pinned ? ms.pinnedOnBtn : ms.pinnedBtn}
                      </button>
                    ) : null}

                    {!bundle.isLoggedIn ? (
                      <Link
                        href={`/login?next=${encodeURIComponent("/lounge?tab=marathon")}`}
                        data-testid={`shared-marathon-login-${event.id}`}
                        className="btn-ghost !px-3 !py-1.5 !text-[11.5px]"
                      >
                        {ms.loginAndJoin}
                      </Link>
                    ) : event.is_signed_up ? (
                      <>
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
                          className="rounded-lg px-1.5 py-1.5 text-[11px] font-bold text-blue-600 hover:underline"
                        >
                          {ms.titleEdit}
                        </button>
                        <button
                          type="button"
                          data-testid={`shared-marathon-toggle-${event.id}`}
                          disabled={pending}
                          onClick={() => setCancelEventId(event.id)}
                          className="btn-danger !px-3 !py-1.5 !text-[11.5px]"
                        >
                          {pending ? ms.processing : ms.cancelJoin}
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
                        {pending ? ms.processing : ms.joinCta}
                      </button>
                    )}
                    {/* 링크 복사 — 글자 없이 아이콘만, 액션 바 맨 오른쪽 한쪽으로 정렬 */}
                    <ShareLinkButton
                      testId={`shared-marathon-share-${event.id}`}
                      url={marathonShareUrl(event.id)}
                      label={<IconLink className="h-4 w-4" />}
                      copiedLabel={<IconCheck className="h-4 w-4" />}
                      busyLabel={<CopyBusySpinner />}
                      ariaLabel={ms.linkLabelAria}
                      title={ms.linkTitle}
                      shareTitle={event.title}
                      className={CARD_LINK_ICON_BUTTON_CLASS}
                    />
                  </div>
                )}
              </article>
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
        title={ms.cancelTitle}
        description={
          cancelEvent
            ? cancelEvent.my_signup_scope_crew_name && !isCrewMode
              ? formatMessage(ms.cancelDesc, { title: cancelEvent.title, scope: cancelEvent.my_signup_scope_crew_name })
              : formatMessage(ms.cancelDescNoScope, { title: cancelEvent.title })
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
              {ms.keep}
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
              {ms.cancelJoin}
            </button>
          </>
        }
      >
        <p className="text-[12.5px] text-slate-500">{ms.cancelNote}</p>
      </CrewModal>
    </div>
  );
}
