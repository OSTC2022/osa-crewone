"use client";

import { useMemo, useState } from "react";

import { CrewModal } from "@/components/crew-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { localizeProvince, localizeWeekday } from "@/lib/i18n/labels";
import {
  MARATHON_DISTANCE_FILTERS,
  MARATHON_REGIONS,
  compareMarathonEventsForDisplay,
  formatMarathonDistanceLabel,
  formatMarathonDistancesLabel,
  nextMarathonDateKey,
  normalizeMarathonDistances,
  type MarathonBundle,
  type MarathonDistance,
  type MarathonEventInput,
  type MarathonEventView,
  type MarathonSignupView,
} from "@/lib/marathon-shared";

type Message = { type: "ok" | "err"; text: string } | null;

function DistanceBadges({ distances, emptyLabel }: { distances: string[]; emptyLabel?: string }) {
  const list = normalizeMarathonDistances(distances);
  if (list.length === 0) {
    return emptyLabel ? <span className="text-[11px] text-slate-400">{emptyLabel}</span> : null;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {list.map((d) => (
        <span
          key={d}
          className="rounded-full border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-extrabold text-blue-700"
        >
          {formatMarathonDistanceLabel(d)}
        </span>
      ))}
    </span>
  );
}

function ParticipationToggle({
  active,
  pending,
  disabled,
  onToggle,
  testId,
}: {
  active: boolean;
  pending: boolean;
  disabled: boolean;
  onToggle: () => void;
  testId?: string;
}) {
  const { m } = useI18n();
  const mb = m.marathonBoard;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={active ? mb.joinToggleAriaActive : mb.joinToggleAriaInactive}
      data-testid={testId}
      disabled={disabled || pending}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`relative h-8 w-[5.1rem] shrink-0 rounded-full border p-0.5 transition-all duration-300 ${
        active
          ? "border-blue-400 bg-blue-50 shadow-[0_6px_16px_-8px_rgba(37,99,235,0.7)]"
          : "border-sky-200 bg-slate-50"
      } ${disabled || pending ? "opacity-60" : ""}`}
    >
      <span
        className={`pointer-events-none absolute bottom-0.5 top-0.5 w-[calc(50%-2px)] rounded-full transition-all duration-300 ease-out ${
          active ? "left-0.5 bg-gradient-to-r from-blue-600 to-sky-500" : "left-[calc(50%)] bg-white shadow-sm"
        }`}
      />
      <span className="relative z-10 grid h-full grid-cols-2 text-[10.5px] font-extrabold leading-none">
        <span className={`flex items-center justify-center transition-colors ${active ? "text-white" : "text-slate-400"}`}>
          {mb.toggleJoin}
        </span>
        <span className={`flex items-center justify-center transition-colors ${active ? "text-slate-400" : "text-blue-700"}`}>
          {mb.toggleCancel}
        </span>
      </span>
      {pending ? (
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-white/60 text-[10px] font-bold text-blue-700">
          {mb.processing}
        </span>
      ) : null}
    </button>
  );
}

/** 참가 종목 선택 모달 (참여 신청 / 종목 변경 공용) — 열린 때마다 key로 새로 마운트해서 초기 선택값을 세팅 */
function initialDistanceSelection(options: MarathonDistance[], initial: MarathonDistance[]): MarathonDistance[] {
  const allowed = new Set(options);
  const seeded = normalizeMarathonDistances(initial).filter((d) => allowed.has(d));
  if (seeded.length > 0) return seeded;
  return options.length === 1 ? [...options] : [];
}

function DistancePickerModal({
  open,
  event,
  mode,
  memberName,
  initialDistances,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  event: MarathonEventView | null;
  mode: "join" | "edit" | "staff-add";
  memberName?: string;
  initialDistances: MarathonDistance[];
  pending: boolean;
  onClose: () => void;
  onConfirm: (distances: MarathonDistance[]) => void;
}) {
  const { m } = useI18n();
  const mb = m.marathonBoard;
  const options = event ? event.available_distances : MARATHON_DISTANCE_FILTERS.map((d) => d.id);
  const [selected, setSelected] = useState<MarathonDistance[]>(() =>
    initialDistanceSelection(options, initialDistances),
  );

  function toggle(id: MarathonDistance) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((v) => v !== id) : [...cur, id]));
  }

  const title = mode === "edit" ? mb.pickerTitleEdit : mode === "staff-add" ? mb.pickerTitleStaff : mb.pickerTitleJoin;
  const description =
    mode === "staff-add" && memberName
      ? formatMessage(mb.pickerDescStaff, { name: memberName })
      : mode === "edit"
        ? mb.pickerDescEdit
        : mb.pickerDescJoin;

  return (
    <CrewModal
      open={open && event != null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={title}
      description={
        event ? (
          <>
            <span className="block font-bold text-slate-800">{event.title}</span>
            <span className="mt-0.5 block">{description}</span>
          </>
        ) : undefined
      }
      footer={
        <>
          <button
            type="button"
            className="btn-ghost !px-3.5 !py-2 !text-[12px]"
            disabled={pending}
            onClick={onClose}
          >
            {m.common.cancel}
          </button>
          <button
            type="button"
            data-testid="distance-confirm-btn"
            className="btn-primary !px-3.5 !py-2 !text-[12px]"
            disabled={pending || selected.length === 0}
            onClick={() => onConfirm(normalizeMarathonDistances(selected))}
          >
            {pending ? mb.confirmBusy : mode === "edit" ? mb.changeAction : mode === "staff-add" ? mb.addAction : mb.toggleJoin}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {options.map((distance) => {
          const active = selected.includes(distance);
          return (
            <button
              key={distance}
              type="button"
              data-testid={`distance-option-${distance}`}
              aria-pressed={active}
              onClick={() => toggle(distance)}
              className={`rounded-xl border px-3 py-3 text-[13.5px] font-extrabold transition-colors ${
                active
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-sky-100 bg-sky-50/60 text-slate-500 hover:border-sky-300 hover:text-slate-800"
              }`}
            >
              {formatMarathonDistanceLabel(distance)}
            </button>
          );
        })}
      </div>
    </CrewModal>
  );
}

type EventFormState = {
  title: string;
  event_date: string;
  region: string;
  location_label: string;
  registration_url: string;
  registration_end_date: string;
  distances: MarathonDistance[];
  notes: string;
  is_pinned: boolean;
  is_hidden: boolean;
};

function formStateFromEvent(event: MarathonEventView | null): EventFormState {
  if (!event) {
    return {
      title: "",
      event_date: nextMarathonDateKey(30),
      region: "",
      location_label: "",
      registration_url: "",
      registration_end_date: "",
      distances: MARATHON_DISTANCE_FILTERS.map((d) => d.id),
      notes: "",
      is_pinned: false,
      is_hidden: false,
    };
  }
  return {
    title: event.title,
    event_date: event.event_date,
    region: event.region,
    location_label: event.location_label,
    registration_url: event.registration_url ?? "",
    registration_end_date: event.registration_end_date ?? "",
    distances: event.distances.length > 0 ? event.distances : MARATHON_DISTANCE_FILTERS.map((d) => d.id),
    notes: event.notes,
    is_pinned: event.is_pinned,
    is_hidden: event.is_hidden,
  };
}

function EventFormModal({
  open,
  editing,
  pending,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing: MarathonEventView | null;
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: MarathonEventInput) => void;
}) {
  const { locale, m } = useI18n();
  const mb = m.marathonBoard;
  const [form, setForm] = useState<EventFormState>(() => formStateFromEvent(editing));
  const editingId = editing?.id ?? null;

  function patch(next: Partial<EventFormState>) {
    setForm((cur) => ({ ...cur, ...next }));
  }

  function toggleDistance(id: MarathonDistance) {
    setForm((cur) => ({
      ...cur,
      distances: cur.distances.includes(id) ? cur.distances.filter((d) => d !== id) : [...cur.distances, id],
    }));
  }

  function submit() {
    onSubmit({
      id: editingId,
      title: form.title,
      event_date: form.event_date,
      location_label: form.location_label,
      region: form.region,
      registration_url: form.registration_url,
      registration_end_date: form.registration_end_date,
      distances: normalizeMarathonDistances(form.distances),
      notes: form.notes,
      is_pinned: form.is_pinned,
      is_hidden: form.is_hidden,
    });
  }

  return (
    <CrewModal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={editingId ? mb.modalEditTitle : mb.modalAddTitle}
      description={mb.modalDesc}
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button
            type="button"
            className="btn-ghost !px-3.5 !py-2 !text-[12px]"
            disabled={pending}
            onClick={onClose}
          >
            {m.common.cancel}
          </button>
          <button
            type="button"
            data-testid="event-save-btn"
            className="btn-primary !px-3.5 !py-2 !text-[12px]"
            disabled={pending || !form.title.trim() || !form.event_date}
            onClick={submit}
          >
            {pending ? m.common.saving : editingId ? mb.saveEdit : mb.addEvent}
          </button>
        </>
      }
    >
      <div className="space-y-2.5">
        <div>
          <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-title">
            {mb.labelTitle}
          </label>
          <input
            id="event-title"
            data-testid="event-title"
            className="field"
            placeholder={mb.phTitle}
            value={form.title}
            maxLength={100}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-date">
              {mb.labelDate}
            </label>
            <input
              id="event-date"
              data-testid="event-date"
              type="date"
              className="field"
              value={form.event_date}
              onChange={(e) => patch({ event_date: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-region">
              {mb.labelRegion}
            </label>
            <select
              id="event-region"
              data-testid="event-region"
              className="field"
              value={MARATHON_REGIONS.includes(form.region as (typeof MARATHON_REGIONS)[number]) ? form.region : ""}
              onChange={(e) => patch({ region: e.target.value })}
            >
              <option value="">{mb.regionNone}</option>
              {MARATHON_REGIONS.filter((r) => r !== "전체").map((region) => (
                <option key={region} value={region}>
                  {localizeProvince(region, locale)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-location">
            {mb.labelLocation}
          </label>
          <input
            id="event-location"
            data-testid="event-location"
            className="field"
            placeholder={mb.phLocation}
            value={form.location_label}
            maxLength={100}
            onChange={(e) => patch({ location_label: e.target.value })}
          />
        </div>
        <div>
          <span className="mb-1 block text-[11.5px] font-bold text-slate-700">{mb.labelDistances}</span>
          <div className="flex flex-wrap gap-1.5">
            {MARATHON_DISTANCE_FILTERS.map((d) => {
              const active = form.distances.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  data-testid={`event-distance-${d.id}`}
                  aria-pressed={active}
                  onClick={() => toggleDistance(d.id)}
                  className={`rounded-xl border px-3 py-1.5 text-[12px] font-extrabold transition-colors ${
                    active
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-sky-100 bg-sky-50/60 text-slate-500 hover:border-sky-300"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-reg-url">
              {mb.labelRegUrl} <span className="font-normal text-slate-400">{mb.optional}</span>
            </label>
            <input
              id="event-reg-url"
              data-testid="event-registration-url"
              className="field"
              placeholder="https://..."
              value={form.registration_url}
              onChange={(e) => patch({ registration_url: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-reg-end">
              {mb.labelRegEnd} <span className="font-normal text-slate-400">{mb.optional}</span>
            </label>
            <input
              id="event-reg-end"
              data-testid="event-registration-end"
              type="date"
              className="field"
              value={form.registration_end_date}
              onChange={(e) => patch({ registration_end_date: e.target.value })}
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-[11.5px] font-bold text-slate-700" htmlFor="event-notes">
            {mb.labelNotes} <span className="font-normal text-slate-400">{mb.notesHint}</span>
          </label>
          <textarea
            id="event-notes"
            data-testid="event-notes"
            rows={2}
            className="field resize-y text-[13px]"
            placeholder={mb.phNotes}
            value={form.notes}
            maxLength={600}
            onChange={(e) => patch({ notes: e.target.value })}
          />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex cursor-pointer items-center gap-1.5 text-[12px] font-semibold text-slate-600">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-blue-600"
              checked={form.is_pinned}
              onChange={(e) => patch({ is_pinned: e.target.checked })}
            />
            {mb.pinCheck}
          </label>
          <label className="flex cursor-pointer items-center gap-1.5 text-[12px] font-semibold text-slate-600">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-blue-600"
              checked={form.is_hidden}
              onChange={(e) => patch({ is_hidden: e.target.checked })}
            />
            {mb.hideCheck}
          </label>
        </div>
      </div>
    </CrewModal>
  );
}

/** 대회 참여자 명단 모달 — 크루원은 참여/취소, 운영진은 참가자 추가·삭제 */
function ParticipantsModal({
  event,
  members,
  canEdit,
  pending,
  busyKey,
  onClose,
  onToggleSignup,
  onOpenDistancePicker,
  onStaffAdd,
  onStaffRemove,
}: {
  event: MarathonEventView | null;
  members: MarathonBundle["members"];
  canEdit: boolean;
  pending: boolean;
  busyKey: string | null;
  onClose: () => void;
  onToggleSignup: (event: MarathonEventView) => void;
  onOpenDistancePicker: (event: MarathonEventView, mode: "join" | "edit") => void;
  onStaffAdd: (event: MarathonEventView, memberId: string, distances: MarathonDistance[]) => void;
  onStaffRemove: (event: MarathonEventView, memberId: string) => void;
}) {
  const { locale, m } = useI18n();
  const mb = m.marathonBoard;
  const [staffMemberId, setStaffMemberId] = useState("");
  const [staffDistances, setStaffDistances] = useState<MarathonDistance[]>(() => {
    if (!event) return [];
    const options = event.available_distances;
    return options.length === 1 ? [options[0]] : [];
  });

  const addable = useMemo(() => {
    if (!event) return members;
    const signed = new Set(event.signups.map((s) => s.member_id));
    return members.filter((m) => !signed.has(m.id));
  }, [event, members]);

  function toggleStaffDistance(id: MarathonDistance) {
    setStaffDistances((cur) => (cur.includes(id) ? cur.filter((v) => v !== id) : [...cur, id]));
  }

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
          mb.participantsFallback
        )
      }
      description={
        event
          ? [localizeProvince(event.region, locale), event.location_label].filter(Boolean).join(" · ") || mb.participantsFallback
          : undefined
      }
      maxWidthClass="max-w-lg"
    >
      {event ? (
        <div className="space-y-3">
          {event.signups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-sky-100 bg-sky-50/40 py-5 text-center text-[12.5px] text-slate-500">
              {mb.noSignups}
            </p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto" data-testid="marathon-participant-list">
              {event.signups.map((signup: MarathonSignupView) => (
                <li
                  key={signup.member_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-sky-100 bg-white px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-bold text-slate-800">
                      {signup.member_name}
                    </span>
                    <span className="mt-0.5 block">
                      <DistanceBadges distances={signup.distances} emptyLabel={mb.noDistance} />
                    </span>
                  </span>
                  {canEdit ? (
                    <button
                      type="button"
                      aria-label={formatMessage(mb.removeSignupAria, { name: signup.member_name })}
                      disabled={busyKey === `staff-remove-${signup.member_id}`}
                      className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold text-slate-400 hover:bg-red-50 hover:text-red-500"
                      onClick={() => onStaffRemove(event, signup.member_id)}
                    >
                      {mb.deleteAction}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {canEdit ? (
            <div className="space-y-2 rounded-xl border border-sky-100 bg-sky-50/60 p-3">
              <p className="text-[11.5px] font-extrabold text-slate-600">{mb.staffAddTitle}</p>
              {addable.length === 0 ? (
                <p className="text-[12px] text-slate-400">{mb.staffNoMembers}</p>
              ) : (
                <>
                  <select
                    data-testid="marathon-staff-member-select"
                    aria-label={mb.staffMemberAria}
                    className="field !py-1.5 !text-[12.5px]"
                    value={staffMemberId}
                    onChange={(e) => setStaffMemberId(e.target.value)}
                  >
                    <option value="">{mb.staffMemberNone}</option>
                    {addable.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-1.5">
                    {event.available_distances.map((d) => {
                      const active = staffDistances.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleStaffDistance(d)}
                          className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-extrabold transition-colors ${
                            active
                              ? "border-blue-500 bg-blue-50 text-blue-700"
                              : "border-sky-200 bg-white text-slate-500 hover:border-sky-300"
                          }`}
                        >
                          {formatMarathonDistanceLabel(d)}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    data-testid="marathon-staff-add-btn"
                    className="btn-primary !px-3 !py-1.5 !text-[12px]"
                    disabled={!staffMemberId || staffDistances.length === 0 || busyKey === "staff-add"}
                    onClick={() => onStaffAdd(event, staffMemberId, normalizeMarathonDistances(staffDistances))}
                  >
                    {mb.staffAddBtn}
                  </button>
                </>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              className="btn-ghost !px-3 !py-1.5 !text-[12px]"
              onClick={onClose}
            >
              {m.common.close}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {event.is_signed_up ? (
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 !text-[12px]"
                  disabled={pending}
                  onClick={() => onOpenDistancePicker(event, "edit")}
                >
                  {mb.changeEvent}
                  {event.my_distances.length ? ` · ${formatMarathonDistancesLabel(event.my_distances)}` : ""}
                </button>
              ) : null}
              <ParticipationToggle
                testId="marathon-modal-toggle"
                active={event.is_signed_up}
                pending={pending}
                disabled={false}
                onToggle={() => onToggleSignup(event)}
              />
            </div>
          </div>
        </div>
      ) : null}
    </CrewModal>
  );
}

export function CrewMarathonBoard({ initialBundle }: { initialBundle: MarathonBundle }) {
  const { locale, m } = useI18n();
  const mb = m.marathonBoard;
  const crewId = initialBundle.crewId;
  const [bundle, setBundle] = useState<MarathonBundle>(initialBundle);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [query, setQuery] = useState("");
  const [distanceFilter, setDistanceFilter] = useState<"all" | MarathonDistance>("all");
  const [myOnly, setMyOnly] = useState(false);
  const [includePast, setIncludePast] = useState(false);
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<MarathonEventView | null>(null);
  const [participantEventId, setParticipantEventId] = useState<string | null>(null);
  const [distancePicker, setDistancePicker] = useState<{
    eventId: string;
    mode: "join" | "edit" | "staff-add";
    member?: { id: string; name: string };
  } | null>(null);
  const [cancelEventId, setCancelEventId] = useState<string | null>(null);
  const [deleteEventTarget, setDeleteEventTarget] = useState<MarathonEventView | null>(null);

  const canEdit = bundle.canEdit;
  const events = bundle.events;
  const participantEvent = participantEventId ? events.find((e) => e.id === participantEventId) ?? null : null;
  const distanceEvent = distancePicker ? events.find((e) => e.id === distancePicker.eventId) ?? null : null;
  const cancelEvent = cancelEventId ? events.find((e) => e.id === cancelEventId) ?? null : null;

  function patchEvent(eventId: string, patch: Partial<MarathonEventView>) {
    setBundle((prev) => ({
      ...prev,
      events: prev.events.map((e) => (e.id === eventId ? { ...e, ...patch } : e)),
    }));
  }

  async function post<T extends Record<string, unknown>>(
    payload: Record<string, unknown>,
  ): Promise<({ ok: true } & T) | { ok: false; error: string }> {
    try {
      const res = await fetch("/api/crew/marathon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, ...payload }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        return { ok: false, error: typeof data.error === "string" ? data.error : mb.errRequest };
      }
      return data as { ok: true } & T;
    } catch {
      return { ok: false, error: mb.errNetwork };
    }
  }

  async function saveEvent(input: MarathonEventInput) {
    setBusy("save-event");
    const result = await post<{ bundle: MarathonBundle }>({ action: "save-event", input });
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    setBundle(result.bundle);
    setEventFormOpen(false);
    setEditingEvent(null);
    setMessage({ type: "ok", text: input.id ? mb.toastEventSaved : mb.toastEventAdded });
  }

  async function confirmDeleteEvent() {
    const target = deleteEventTarget;
    if (!target) return;
    setBusy("delete-event");
    const result = await post<{ bundle: MarathonBundle }>({ action: "delete-event", eventId: target.id });
    setBusy(null);
    setDeleteEventTarget(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    setBundle(result.bundle);
    setMessage({ type: "ok", text: formatMessage(mb.toastEventDeleted, { title: target.title }) });
  }

  async function togglePin(event: MarathonEventView) {
    setBusy(`pin-${event.id}`);
    const result = await post<{ pinned: boolean }>({ action: "toggle-pin", eventId: event.id });
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, { is_pinned: result.pinned });
    setMessage({ type: "ok", text: result.pinned ? mb.toastPinned : mb.toastUnpinned });
  }

  async function submitSignupToggle(event: MarathonEventView, distances: MarathonDistance[]) {
    const wasSignedUp = event.is_signed_up;
    const prevSnapshot = event;
    const myId = bundle.viewerMemberId;
    setBusy(`signup-${event.id}`);
    setMessage(null);
    // 즉시 반영(낙관적) — 서버 응답 전에 버튼·참여자 표시가 바로 바뀐다
    if (wasSignedUp) {
      patchEvent(event.id, {
        is_signed_up: false,
        my_distances: [],
        signup_count: Math.max(0, event.signup_count - 1),
        signups: event.signups.filter((s) => s.member_id !== myId),
      });
    } else {
      const optimisticSignup: MarathonSignupView = {
        member_id: myId,
        member_name: bundle.viewerName ?? mb.meName,
        signed_at: new Date().toISOString(),
        distances,
      };
      patchEvent(event.id, {
        is_signed_up: true,
        my_distances: distances,
        signup_count: event.signup_count + 1,
        signups: [...event.signups.filter((s) => s.member_id !== myId), optimisticSignup],
      });
    }
    const result = await post<{
      signedUp: boolean;
      signupCount: number;
      distances: MarathonDistance[];
      signups: MarathonSignupView[];
      memberId: string;
      memberName: string;
    }>({ action: "toggle-signup", eventId: event.id, distances });
    setBusy(null);
    if (!result.ok) {
      patchEvent(event.id, prevSnapshot);
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, {
      is_signed_up: result.signedUp,
      signup_count: result.signupCount,
      signups: result.signups,
      my_distances: result.signedUp ? result.distances : [],
    });
    setMessage({
      type: "ok",
      text: result.signedUp
        ? formatMessage(mb.toastJoined, { title: event.title, distances: formatMarathonDistancesLabel(result.distances) })
        : formatMessage(mb.toastJoinCancelled, { title: event.title }),
    });
  }

  async function submitDistanceUpdate(event: MarathonEventView, distances: MarathonDistance[]) {
    const prevSnapshot = event;
    const myId = bundle.viewerMemberId;
    setBusy(`signup-${event.id}`);
    setMessage(null);
    patchEvent(event.id, {
      my_distances: distances,
      signups: event.signups.map((s) => (s.member_id === myId ? { ...s, distances } : s)),
    });
    const result = await post<{ distances: MarathonDistance[]; signupCount: number; signups: MarathonSignupView[] }>({
      action: "update-distances",
      eventId: event.id,
      distances,
    });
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
      text: formatMessage(mb.toastDistancesChanged, { distances: formatMarathonDistancesLabel(result.distances) }),
    });
  }

  async function staffAddSignup(event: MarathonEventView, memberId: string, distances: MarathonDistance[]) {
    setBusy("staff-add");
    const result = await post<{ alreadySignedUp: boolean; signupCount: number; signups: MarathonSignupView[] }>({
      action: "staff-add-signup",
      eventId: event.id,
      memberId,
      distances,
    });
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, { signup_count: result.signupCount, signups: result.signups });
    setMessage({ type: "ok", text: result.alreadySignedUp ? mb.toastStaffChanged : mb.toastStaffAdded });
  }

  async function staffRemoveSignup(event: MarathonEventView, memberId: string) {
    setBusy(`staff-remove-${memberId}`);
    const result = await post<{ signupCount: number; signups: MarathonSignupView[] }>({
      action: "staff-remove-signup",
      eventId: event.id,
      memberId,
    });
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "err", text: result.error });
      return;
    }
    patchEvent(event.id, { signup_count: result.signupCount, signups: result.signups });
    setMessage({ type: "ok", text: mb.toastStaffRemoved });
  }

  function openSignupToggle(event: MarathonEventView) {
    if (event.is_signed_up) {
      setCancelEventId(event.id);
      return;
    }
    setDistancePicker({ eventId: event.id, mode: "join" });
  }

  function confirmDistancePicker(distances: MarathonDistance[]) {
    const picker = distancePicker;
    if (!picker || !distanceEvent) return;
    setDistancePicker(null);
    if (picker.mode === "join") {
      void submitSignupToggle(distanceEvent, distances);
    } else if (picker.mode === "edit") {
      void submitDistanceUpdate(distanceEvent, distances);
    } else if (picker.mode === "staff-add" && picker.member) {
      void staffAddSignup(distanceEvent, picker.member.id, distances);
    }
  }

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events
      .filter((event) => {
        if (!includePast && event.is_past) return false;
        if (myOnly && !event.is_signed_up) return false;
        if (distanceFilter !== "all") {
          const wanted = distanceFilter;
          const inAvailable = event.available_distances.includes(wanted);
          const myHas = event.my_distances.includes(wanted);
          if (!inAvailable && !myHas) return false;
        }
        if (q) {
          const hay = [event.title, event.location_label, event.region, event.notes, event.event_date_label]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareMarathonEventsForDisplay);
  }, [events, query, myOnly, distanceFilter, includePast]);

  const myCount = events.filter((e) => e.is_signed_up).length;
  const upcomingCount = events.filter((e) => !e.is_past).length;

  return (
    <div className="space-y-5">
      <section className="panel p-5 sm:p-6" data-testid="marathon-board">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">{bundle.crewName}</span>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-slate-600">{mb.internalBadge}</span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">{mb.pageTitle}</h1>
            <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
              {mb.introBefore}
              <b className="text-blue-700">{mb.boldJoin}</b>
              {mb.introAfter}
              {canEdit ? mb.introEdit : ""}
            </p>
          </div>
          {canEdit ? (
            <button
              type="button"
              data-testid="open-event-form"
              className="btn-primary shrink-0 !px-4 !py-2 !text-[12.5px]"
              onClick={() => {
                setEditingEvent(null);
                setEventFormOpen(true);
              }}
            >
              {mb.addEventBtn}
            </button>
          ) : null}
        </div>

        {message ? (
          <div
            data-testid="marathon-message"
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
            data-testid="marathon-search"
            className="field !py-2 !text-[13px]"
            placeholder={mb.searchPh}
            aria-label={mb.searchAria}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="shrink-0 text-[11.5px] font-bold text-slate-500">
            {formatMessage(mb.summaryLine, { upcoming: upcomingCount, mine: myCount })}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="marathon-filter-all"
            aria-pressed={distanceFilter === "all"}
            onClick={() => setDistanceFilter("all")}
            className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
              distanceFilter === "all"
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
            }`}
          >
            {mb.filterAll}
          </button>
          {MARATHON_DISTANCE_FILTERS.map((f) => {
            const active = distanceFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                data-testid={`marathon-filter-${f.id}`}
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
          <button
            type="button"
            data-testid="marathon-filter-mine"
            aria-pressed={myOnly}
            onClick={() => setMyOnly((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
              myOnly
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
            }`}
          >
            {mb.filterMine}
            {myCount > 0 ? ` ${myCount}` : ""}
          </button>
          <button
            type="button"
            data-testid="marathon-filter-past"
            aria-pressed={includePast}
            onClick={() => setIncludePast((v) => !v)}
            className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
              includePast
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-sky-100 bg-white text-slate-500 hover:border-sky-300"
            }`}
          >
            {mb.filterPast}
          </button>
        </div>
      </section>

      <section className="space-y-2.5" data-testid="marathon-event-list">
        {filteredEvents.length === 0 ? (
          <div className="panel p-8 text-center">
            <p className="text-[14px] font-bold text-slate-900">
              {events.length === 0
                ? mb.emptyNoEvents
                : query.trim()
                  ? mb.emptyNoSearch
                  : myOnly
                    ? mb.emptyNoMine
                    : mb.emptyNoMatch}
            </p>
            <p className="mt-1 text-[12.5px] text-slate-500">
              {events.length === 0
                ? canEdit
                  ? mb.emptyEditorHint
                  : mb.emptyMemberHint
                : mb.emptyFilterHint}
            </p>
          </div>
        ) : (
          filteredEvents.map((event) => {
            const pending = busy === `signup-${event.id}`;
            const pinPending = busy === `pin-${event.id}`;
            return (
              <div
                key={event.id}
                data-testid={`marathon-event-${event.id}`}
                className={`panel p-4 ${event.is_pinned ? "border-amber-200 bg-amber-50/30" : ""} ${
                  event.is_hidden ? "border-dashed opacity-80" : ""
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    onClick={() => setParticipantEventId(event.id)}
                    aria-label={formatMessage(mb.participantsAria, { title: event.title })}
                  >
                    <span className="mt-0.5 flex shrink-0 flex-col items-center gap-0.5">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-[13px] font-extrabold text-white">
                        {localizeWeekday(event.weekday_label, locale)}
                      </span>
                      <span className="text-[10.5px] font-bold tabular-nums text-slate-400">
                        {event.event_date_label}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {event.is_pinned ? (
                          <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700">
                            {mb.pinnedBadge}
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
                        {event.is_hidden ? (
                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                            {mb.hiddenBadge}
                          </span>
                        ) : null}
                      </span>
                      {event.location_label || event.region ? (
                        <span className="mt-1 flex items-center gap-1 text-[12px] font-semibold text-slate-600">
                          📍 {[localizeProvince(event.region, locale), event.location_label].filter(Boolean).join(" · ")}
                        </span>
                      ) : null}
                      {event.notes ? (
                        <span className="mt-0.5 block whitespace-pre-line text-[11.5px] text-slate-500">
                          {event.notes}
                        </span>
                      ) : null}
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {event.available_distances.map((d) => (
                          <span
                            key={d}
                            className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-600"
                          >
                            {formatMarathonDistanceLabel(d)}
                          </span>
                        ))}
                        {event.registration_end_date ? (
                          <span className="text-[10.5px] font-semibold text-slate-400">
                            {formatMessage(mb.regEndPrefix, { date: event.registration_end_date.slice(5).replace("-", ".") })}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {event.registration_href ? (
                          <a
                            href={event.registration_href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center rounded-full border border-blue-200 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 hover:bg-blue-50"
                          >
                            {mb.regLink}
                          </a>
                        ) : null}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                            event.signup_count > 0
                              ? "border-blue-300 bg-blue-50 text-blue-700"
                              : "border-sky-100 bg-slate-50 text-slate-400"
                          }`}
                        >
                          {formatMessage(mb.signupCount, { n: event.signup_count })}
                        </span>
                        {event.is_signed_up && event.my_distances.length > 0 ? (
                          <DistanceBadges distances={event.my_distances} />
                        ) : null}
                      </span>
                    </span>
                  </button>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {canEdit ? (
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <button
                          type="button"
                          data-testid={`pin-event-${event.id}`}
                          className={`rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-colors ${
                            event.is_pinned
                              ? "border-amber-300 bg-amber-50 text-amber-700"
                              : "border-sky-100 bg-white text-slate-500 hover:border-amber-300 hover:text-amber-700"
                          }`}
                          disabled={pinPending}
                          onClick={() => togglePin(event)}
                        >
                          {event.is_pinned ? mb.pinOn : mb.pinOff}
                        </button>
                        <button
                          type="button"
                          data-testid={`edit-event-${event.id}`}
                          className="rounded-lg border border-sky-100 bg-white px-2 py-1 text-[10.5px] font-bold text-slate-500 hover:border-sky-300 hover:text-blue-700"
                          onClick={() => {
                            setEditingEvent(event);
                            setEventFormOpen(true);
                          }}
                        >
                          {mb.editAction}
                        </button>
                        <button
                          type="button"
                          data-testid={`delete-event-${event.id}`}
                          className="rounded-lg border border-red-100 bg-white px-2 py-1 text-[10.5px] font-bold text-red-500 hover:bg-red-50"
                          onClick={() => setDeleteEventTarget(event)}
                        >
                          {mb.deleteAction}
                        </button>
                      </div>
                    ) : null}
                    <ParticipationToggle
                      testId={`marathon-toggle-${event.id}`}
                      active={event.is_signed_up}
                      pending={pending}
                      disabled={false}
                      onToggle={() => openSignupToggle(event)}
                    />
                    {event.is_signed_up ? (
                      <button
                        type="button"
                        className="text-[10.5px] font-bold text-blue-600 hover:underline"
                        disabled={pending}
                        onClick={() => setDistancePicker({ eventId: event.id, mode: "edit" })}
                      >
                        {mb.changeEvent}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {eventFormOpen ? (
        <EventFormModal
          key={editingEvent?.id ?? "new"}
          open
          editing={editingEvent}
          pending={busy === "save-event"}
          onClose={() => {
            setEventFormOpen(false);
            setEditingEvent(null);
          }}
          onSubmit={saveEvent}
        />
      ) : null}

      {distancePicker && distancePicker.mode !== "staff-add" && distanceEvent ? (
        <DistancePickerModal
          key={`${distancePicker.eventId}-${distancePicker.mode}`}
          open
          event={distanceEvent}
          mode={distancePicker.mode === "edit" ? "edit" : "join"}
          initialDistances={
            distancePicker.mode === "edit"
              ? distanceEvent.my_distances
              : distanceEvent.available_distances.length === 1
                ? distanceEvent.available_distances
                : []
          }
          pending={busy === `signup-${distanceEvent.id}`}
          onClose={() => setDistancePicker(null)}
          onConfirm={confirmDistancePicker}
        />
      ) : null}

      {participantEvent ? (
        <ParticipantsModal
          key={participantEvent.id}
          event={participantEvent}
          members={bundle.members}
          canEdit={canEdit}
          pending={busy === `signup-${participantEvent.id}`}
          busyKey={busy}
          onClose={() => setParticipantEventId(null)}
          onToggleSignup={(event) => {
            setParticipantEventId(null);
            openSignupToggle(event);
          }}
          onOpenDistancePicker={(event, mode) => {
            setParticipantEventId(null);
            setDistancePicker({ eventId: event.id, mode });
          }}
          onStaffAdd={(event, memberId, distances) => void staffAddSignup(event, memberId, distances)}
          onStaffRemove={(event, memberId) => void staffRemoveSignup(event, memberId)}
        />
      ) : null}

      {/* 참여 취소 확인 */}
      <CrewModal
        open={cancelEvent != null}
        onOpenChange={(next) => {
          if (!next) setCancelEventId(null);
        }}
        title={mb.cancelConfirmTitle}
        description={cancelEvent ? formatMessage(mb.cancelConfirmDesc, { title: cancelEvent.title }) : undefined}
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={cancelEvent ? busy === `signup-${cancelEvent.id}` : false}
              onClick={() => setCancelEventId(null)}
            >
              {mb.keepBtn}
            </button>
            <button
              type="button"
              data-testid="marathon-cancel-confirm"
              className="btn-danger !px-3.5 !py-2 !text-[12px]"
              disabled={cancelEvent ? busy === `signup-${cancelEvent.id}` : true}
              onClick={() => {
                const target = cancelEvent;
                setCancelEventId(null);
                if (target) void submitSignupToggle(target, []);
              }}
            >
              {mb.cancelJoinBtn}
            </button>
          </>
        }
      >
        <p className="text-[12.5px] text-slate-500">{mb.cancelConfirmNote}</p>
      </CrewModal>

      {/* 대회 삭제 확인 */}
      <CrewModal
        open={deleteEventTarget != null}
        onOpenChange={(next) => {
          if (!next) setDeleteEventTarget(null);
        }}
        title={mb.deleteConfirmTitle}
        description={
          deleteEventTarget
            ? formatMessage(mb.deleteConfirmDesc, {
                title: deleteEventTarget.title,
                count: deleteEventTarget.signup_count,
              })
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              className="btn-ghost !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "delete-event"}
              onClick={() => setDeleteEventTarget(null)}
            >
              {m.common.cancel}
            </button>
            <button
              type="button"
              data-testid="event-delete-confirm"
              className="btn-danger !px-3.5 !py-2 !text-[12px]"
              disabled={busy === "delete-event"}
              onClick={confirmDeleteEvent}
            >
              {busy === "delete-event" ? mb.deleting : mb.deleteBtn}
            </button>
          </>
        }
      >
        <p className="text-[12.5px] text-slate-500">{mb.deleteNote}</p>
      </CrewModal>
    </div>
  );
}
