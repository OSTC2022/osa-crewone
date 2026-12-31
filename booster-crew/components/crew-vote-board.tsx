"use client";

import { useEffect, useRef, useState } from "react";

import { ConfirmDeleteModal } from "@/components/confirm-delete-modal";
import { CrewModal } from "@/components/crew-modal";
import { ShareLinkButton } from "@/components/share-link-button";
import {
  CREW_VOTE_DESCRIPTION_MAX,
  CREW_VOTE_OPTION_LABEL_MAX,
  CREW_VOTE_OPTION_MAX,
  CREW_VOTE_OPTION_MIN,
  CREW_VOTE_TITLE_MAX,
  formatVoteDeadline,
  type CrewVoteItem,
} from "@/lib/crew-votes";
import { buildVoteShareUrl, clientShareOrigin } from "@/lib/share-links";

type VoteForm = {
  title: string;
  description: string;
  options: string[];
  allowMultiple: boolean;
  /** datetime-local 값 (로컬 시간 "YYYY-MM-DDTHH:mm") — 비우면 마감 없음 */
  closesAt: string;
};

function emptyVoteForm(): VoteForm {
  return {
    title: "",
    description: "",
    options: ["", ""],
    allowMultiple: false,
    closesAt: "",
  };
}

/** 현재 시각(ms) — 렌더 밖(이벤트 핸들러)에서만 호출한다 */
function nowMs(): number {
  return Date.now();
}

type VotesResponse = { ok?: boolean; error?: string; votes?: CrewVoteItem[] };

/**
 * 크루방 투표 — 크루원 누구나 투표를 만들고(질문·선택지 2~10개·복수 선택·마감 시각),
 * 모든 크루원이 눌러서 투표·선택 변경하고 결과(득표 수·비율·투표자)를 바로 볼 수 있다.
 *  · 마감·다시 열기·삭제: 투표를 만든 사람 또는 크루장·운영진·플랫폼 관리자
 *  · API: POST /api/crew/votes · POST /api/crew/votes/{id}/vote · PATCH·DELETE /api/crew/votes/{id}
 */
export function CrewVoteBoard({
  crewId,
  initialVotes,
  focusVoteId = null,
}: {
  crewId: string;
  initialVotes: CrewVoteItem[];
  /** 딥링크 — ?vote={투표 id} 그 투표 카드로 스크롤·강조 */
  focusVoteId?: string | null;
}) {
  const [votes, setVotes] = useState<CrewVoteItem[]>(initialVotes);
  const [form, setForm] = useState<VoteForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CrewVoteItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 딥링크(?vote=) — 그 투표 카드로 스크롤
  useEffect(() => {
    if (!focusVoteId) return;
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-testid="crew-vote-${focusVoteId}"]`);
      if (el && "scrollIntoView" in el) {
        (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [focusVoteId]);

  /** 투표 카톡용 직링크 — 목록 /crews/{id}/votes · 개별 투표 ?vote={id} */
  function voteShareUrl(voteId?: string | null): string {
    return buildVoteShareUrl(clientShareOrigin(), { crewId, voteId: voteId ?? null });
  }

  function showToast(text: string) {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 2400);
  }

  /* ── 투표 만들기 ── */
  function openCreate() {
    setFormError(null);
    setForm(emptyVoteForm());
  }

  function updateOption(index: number, value: string) {
    if (!form) return;
    const next = [...form.options];
    next[index] = value;
    setForm({ ...form, options: next });
  }

  function addOption() {
    if (!form || form.options.length >= CREW_VOTE_OPTION_MAX) return;
    setForm({ ...form, options: [...form.options, ""] });
  }

  function removeOption(index: number) {
    if (!form || form.options.length <= CREW_VOTE_OPTION_MIN) return;
    setForm({ ...form, options: form.options.filter((_, i) => i !== index) });
  }

  async function submitVote() {
    if (!form || saving) return;
    const title = form.title.trim();
    if (!title) {
      setFormError("투표 질문을 입력해 주세요.");
      return;
    }
    if (title.length > CREW_VOTE_TITLE_MAX) {
      setFormError(`질문은 ${CREW_VOTE_TITLE_MAX}자 이내로 입력해 주세요.`);
      return;
    }
    const options = form.options.map((o) => o.trim()).filter(Boolean);
    if (options.length < CREW_VOTE_OPTION_MIN) {
      setFormError(`선택지를 ${CREW_VOTE_OPTION_MIN}개 이상 입력해 주세요.`);
      return;
    }
    if (new Set(options).size !== options.length) {
      setFormError("같은 선택지는 두 번 넣을 수 없어요.");
      return;
    }
    if (options.some((o) => o.length > CREW_VOTE_OPTION_LABEL_MAX)) {
      setFormError(`선택지는 ${CREW_VOTE_OPTION_LABEL_MAX}자 이내로 입력해 주세요.`);
      return;
    }
    let closesAt = "";
    if (form.closesAt.trim()) {
      const d = new Date(form.closesAt);
      if (Number.isNaN(d.getTime())) {
        setFormError("마감 시각을 올바르게 입력해 주세요.");
        return;
      }
      if (d.getTime() <= nowMs()) {
        setFormError("마감 시각은 지금보다 이후로 정해 주세요.");
        return;
      }
      closesAt = d.toISOString();
    }

    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/crew/votes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crewId,
          title,
          description: form.description.trim(),
          options,
          allowMultiple: form.allowMultiple,
          closesAt,
        }),
      });
      const data = (await res.json().catch(() => null)) as VotesResponse | null;
      if (!res.ok || !data || data.ok !== true || !Array.isArray(data.votes)) {
        throw new Error(data?.error || "투표를 만들지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
      setVotes(data.votes);
      setForm(null);
      showToast("투표를 만들었어요 · 크루원들이 바로 투표할 수 있어요.");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "투표를 만들지 못했어요.");
    } finally {
      setSaving(false);
    }
  }

  /* ── 투표하기 / 선택 변경 ── */
  async function castVote(vote: CrewVoteItem, optionId: string) {
    if (votingId || actionBusyId) return;
    let nextIds: string[];
    if (vote.allowMultiple) {
      nextIds = vote.myOptionIds.includes(optionId)
        ? vote.myOptionIds.filter((id) => id !== optionId)
        : [...vote.myOptionIds, optionId];
    } else {
      if (vote.myOptionIds.length === 1 && vote.myOptionIds[0] === optionId) return;
      nextIds = [optionId];
    }
    if (nextIds.length === 0) {
      showToast("복수 선택 투표도 최소 한 개는 선택해야 해요.");
      return;
    }
    setVotingId(vote.id);
    try {
      const res = await fetch(`/api/crew/votes/${encodeURIComponent(vote.id)}/vote`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, optionIds: nextIds }),
      });
      const data = (await res.json().catch(() => null)) as VotesResponse | null;
      if (!res.ok || !data || data.ok !== true || !Array.isArray(data.votes)) {
        throw new Error(data?.error || "투표를 저장하지 못했어요.");
      }
      setVotes(data.votes);
      showToast(vote.myVoted ? "선택을 바꿨어요." : "투표했어요!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "투표를 저장하지 못했어요.");
    } finally {
      setVotingId(null);
    }
  }

  /* ── 마감 / 다시 열기 ── */
  async function toggleClose(vote: CrewVoteItem) {
    if (actionBusyId) return;
    const action = vote.isClosed ? "reopen" : "close";
    setActionBusyId(vote.id);
    try {
      const res = await fetch(`/api/crew/votes/${encodeURIComponent(vote.id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId, action }),
      });
      const data = (await res.json().catch(() => null)) as VotesResponse | null;
      if (!res.ok || !data || data.ok !== true || !Array.isArray(data.votes)) {
        throw new Error(data?.error || "투표를 변경하지 못했어요.");
      }
      setVotes(data.votes);
      showToast(action === "close" ? "투표를 마감했어요." : "투표를 다시 열었어요.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "투표를 변경하지 못했어요.");
    } finally {
      setActionBusyId(null);
    }
  }

  /* ── 삭제 ── */
  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/crew/votes/${encodeURIComponent(deleting.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crewId }),
      });
      const data = (await res.json().catch(() => null)) as VotesResponse | null;
      if (!res.ok || !data || data.ok !== true || !Array.isArray(data.votes)) {
        throw new Error(data?.error || "투표를 삭제하지 못했어요.");
      }
      setVotes(data.votes);
      setDeleting(null);
      showToast("투표를 삭제했어요.");
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "투표를 삭제하지 못했어요.");
    } finally {
      setDeleteBusy(false);
    }
  }

  const openCount = votes.filter((v) => !v.isClosed).length;

  return (
    <div className="space-y-4" data-testid="crew-votes-page">
      {/* 헤더 — 제목 · 투표 만들기 */}
      <section className="panel relative overflow-hidden p-4 sm:p-5">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-blue-100/70 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[17px] font-extrabold tracking-tight text-slate-900 sm:text-[19px]">🗳️ 크루 투표</h2>
            <p className="mt-1 text-[11.5px] text-slate-500">
              질문을 올리고 투표하세요 · 결과는 바로 반영됩니다 (복수 선택·마감 설정 가능)
            </p>
          </div>
          <div className="relative flex shrink-0 flex-wrap items-center gap-1.5">
            <ShareLinkButton
              testId="vote-share-copy"
              url={voteShareUrl(focusVoteId)}
              label="🔗 링크 복사"
              title="크루 투표 카톡용 링크 복사"
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12px] font-extrabold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 disabled:opacity-50"
            />
            <button
              type="button"
              data-testid="vote-create-open"
              onClick={openCreate}
              className="btn-primary !h-9 shrink-0 !px-3 !py-0 !text-[12px] whitespace-nowrap"
            >
              + 투표 만들기
            </button>
          </div>
        </div>
        <p className="relative mt-2 text-[10.5px] font-semibold text-slate-400" data-testid="crew-votes-count">
          총 {votes.length}개 투표 · 진행 중 {openCount}개
        </p>
      </section>

      {votes.length === 0 ? (
        <section
          className="panel px-4 py-10 text-center text-[12.5px] text-slate-500"
          data-testid="crew-votes-empty"
        >
          아직 등록된 투표가 없어요.
          <br />
          위 <b className="text-slate-700">+ 투표 만들기</b> 로 크루원 의견을 모아 보세요.
        </section>
      ) : (
        <ul className="space-y-3" data-testid="crew-votes-list">
          {votes.map((vote) => {
            const isVoting = votingId === vote.id;
            const isActionBusy = actionBusyId === vote.id;
            const optionsLocked = vote.isClosed || isVoting;
            return (
              <li
                key={vote.id}
                data-testid={`crew-vote-${vote.id}`}
                data-focus={focusVoteId === vote.id ? "true" : undefined}
                className={`panel p-4 sm:p-5 ${focusVoteId === vote.id ? "ring-2 ring-blue-400" : ""}`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    data-testid={`vote-status-${vote.id}`}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold ${
                      vote.isClosed
                        ? "border-slate-200 bg-slate-100 text-slate-600"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {vote.isClosed ? (vote.closedReason === "deadline" ? "⏰ 기한 마감" : "🔒 마감됨") : "🟢 진행 중"}
                  </span>
                  {vote.allowMultiple ? (
                    <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10.5px] font-extrabold text-indigo-700">
                      ☑️ 복수 선택
                    </span>
                  ) : null}
                  {vote.myVoted && !vote.isClosed ? (
                    <span
                      data-testid={`vote-done-badge-${vote.id}`}
                      className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700"
                    >
                      ✅ 투표 완료
                    </span>
                  ) : null}
                  {vote.closesAt ? (
                    <span className="text-[10.5px] font-bold text-slate-400" data-testid={`vote-deadline-${vote.id}`}>
                      {vote.isClosed ? "마감" : "마감"} {formatVoteDeadline(vote.closesAt)}
                    </span>
                  ) : null}
                </div>

                <h3 className="mt-1.5 text-[15px] font-extrabold text-slate-900" data-testid={`vote-title-${vote.id}`}>
                  {vote.title}
                </h3>
                {vote.description ? (
                  <p className="mt-1 text-[12px] leading-relaxed whitespace-pre-line text-slate-600">
                    {vote.description}
                  </p>
                ) : null}
                <p className="mt-1 text-[10.5px] font-semibold text-slate-400">
                  {vote.createdByName ?? "크루원"} · {formatVoteDeadline(vote.createdAt)}
                </p>

                <ul className="mt-3 space-y-1.5" data-testid={`vote-options-${vote.id}`}>
                  {vote.options.map((opt) => {
                    const selected = opt.votedByMe;
                    return (
                      <li key={opt.id}>
                        <button
                          type="button"
                          data-testid={`vote-option-${vote.id}-${opt.id}`}
                          aria-pressed={selected}
                          disabled={optionsLocked}
                          onClick={() => void castVote(vote, opt.id)}
                          className={`relative w-full overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
                            selected
                              ? "border-blue-500 bg-blue-50 ring-1 ring-blue-300"
                              : "border-sky-100 bg-white hover:border-sky-300"
                          } ${optionsLocked ? "cursor-default" : "cursor-pointer active:scale-[0.99]"}`}
                        >
                          <span
                            aria-hidden
                            className={`absolute inset-y-0 left-0 transition-[width] ${
                              selected ? "bg-blue-100/80" : "bg-sky-50"
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, opt.percent))}%` }}
                          />
                          <span className="relative flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2">
                              {vote.allowMultiple ? (
                                <span
                                  aria-hidden
                                  className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] leading-none font-extrabold ${
                                    selected
                                      ? "border-blue-600 bg-blue-600 text-white"
                                      : "border-slate-300 bg-white text-transparent"
                                  }`}
                                >
                                  ✓
                                </span>
                              ) : selected ? (
                                <span aria-hidden className="shrink-0 text-[11px] leading-none text-blue-600">
                                  ●
                                </span>
                              ) : null}
                              <span
                                className={`min-w-0 text-[13px] font-extrabold break-words ${
                                  selected ? "text-blue-800" : "text-slate-800"
                                }`}
                              >
                                {opt.label}
                              </span>
                            </span>
                            <span
                              data-testid={`vote-option-count-${opt.id}`}
                              className="shrink-0 text-right text-[11.5px] font-extrabold tabular-nums whitespace-nowrap text-slate-600"
                            >
                              {opt.count}표 · {opt.percent}%
                            </span>
                          </span>
                        </button>
                        {opt.voters.length > 0 ? (
                          <p className="mt-1 px-1 text-[10.5px] leading-snug font-semibold text-slate-400">
                            {opt.voters
                              .slice(0, 8)
                              .map((v) => v.name)
                              .join(", ")}
                            {opt.voters.length > 8 ? ` 외 ${opt.voters.length - 8}명` : ""}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-sky-50 pt-2.5">
                  <span className="text-[11px] font-bold text-slate-500" data-testid={`vote-total-${vote.id}`}>
                    {vote.totalVoters}명 참여
                    {vote.isClosed ? "" : isVoting ? " · 저장 중…" : " · 눌러서 투표 · 다시 누르면 변경"}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ShareLinkButton
                      testId={`vote-share-${vote.id}`}
                      url={voteShareUrl(vote.id)}
                      label="🔗 링크"
                      title="이 투표 링크 복사 — 카톡에 붙여 넣으면 바로 이 투표로 열려요"
                      className="inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold whitespace-nowrap text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50"
                    />
                    {vote.canManage ? (
                      <>
                      <button
                        type="button"
                        data-testid={`vote-close-toggle-${vote.id}`}
                        disabled={isActionBusy}
                        onClick={() => void toggleClose(vote)}
                        className="inline-flex h-8 items-center rounded-lg border border-sky-200 bg-white px-2.5 text-[11.5px] font-bold text-slate-600 transition hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
                      >
                        {isActionBusy ? "처리 중…" : vote.isClosed ? "다시 열기" : "마감하기"}
                      </button>
                      <button
                        type="button"
                        data-testid={`vote-delete-${vote.id}`}
                        onClick={() => {
                          setDeleteError(null);
                          setDeleting(vote);
                        }}
                        className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-white px-2.5 text-[11.5px] font-bold text-rose-600 transition hover:bg-rose-50"
                      >
                        삭제
                      </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* 투표 만들기 모달 */}
      <CrewModal
        open={form !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setForm(null);
        }}
        title="크루 투표 만들기"
        description="질문과 선택지를 넣으면 크루원들이 바로 투표할 수 있어요. 복수 선택 허용과 마감 시각은 선택 사항입니다."
        maxWidthClass="max-w-lg"
      >
        {form ? (
          <div className="space-y-3" data-testid="crew-vote-modal">
            <div>
              <label htmlFor="vote-title" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                질문 <span className="text-rose-500">*</span>
              </label>
              <input
                id="vote-title"
                data-testid="vote-title-input"
                className="field"
                value={form.title}
                maxLength={CREW_VOTE_TITLE_MAX}
                placeholder="예) 이번 달 정기런 장소는 어디로 갈까요?"
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="vote-description" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                설명 <span className="font-bold text-slate-400">(선택)</span>
              </label>
              <textarea
                id="vote-description"
                data-testid="vote-description-input"
                className="field min-h-[60px] resize-y"
                value={form.description}
                maxLength={CREW_VOTE_DESCRIPTION_MAX}
                placeholder="투표 배경·참고 사항"
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div>
              <div className="mb-1 text-[11.5px] font-extrabold text-slate-700">
                선택지 <span className="text-rose-500">*</span>{" "}
                <span className="font-bold text-slate-400">
                  ({CREW_VOTE_OPTION_MIN}~{CREW_VOTE_OPTION_MAX}개)
                </span>
              </div>
              <div className="space-y-1.5">
                {form.options.map((value, index) => (
                  <div key={index} className="flex items-center gap-1.5">
                    <input
                      data-testid={`vote-option-input-${index}`}
                      className="field min-w-0 flex-1"
                      value={value}
                      maxLength={CREW_VOTE_OPTION_LABEL_MAX}
                      placeholder={`선택지 ${index + 1}`}
                      onChange={(e) => updateOption(index, e.target.value)}
                    />
                    <button
                      type="button"
                      data-testid={`vote-option-remove-${index}`}
                      aria-label={`선택지 ${index + 1} 삭제`}
                      disabled={form.options.length <= CREW_VOTE_OPTION_MIN}
                      onClick={() => removeOption(index)}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white text-[13px] font-bold text-slate-500 transition hover:border-rose-200 hover:text-rose-600 disabled:opacity-30"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              {form.options.length < CREW_VOTE_OPTION_MAX ? (
                <button
                  type="button"
                  data-testid="vote-option-add"
                  onClick={addOption}
                  className="mt-1.5 inline-flex h-8 items-center rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11.5px] font-extrabold text-blue-700 transition hover:border-blue-300"
                >
                  + 선택지 추가
                </button>
              ) : null}
            </div>
            <label
              htmlFor="vote-allow-multiple"
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2.5"
            >
              <span>
                <span className="block text-[12px] font-extrabold text-slate-800">복수 선택 허용</span>
                <span className="mt-0.5 block text-[10.5px] text-slate-500">
                  켜면 크루원이 여러 선택지를 한꺼번에 고를 수 있어요. 끄면 1개만 고를 수 있어요.
                </span>
              </span>
              <span className="relative inline-flex shrink-0">
                <input
                  id="vote-allow-multiple"
                  type="checkbox"
                  data-testid="vote-allow-multiple-toggle"
                  className="peer sr-only"
                  checked={form.allowMultiple}
                  onChange={(e) => setForm({ ...form, allowMultiple: e.target.checked })}
                />
                <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-300" />
                <span className="pointer-events-none absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
              </span>
            </label>
            <div>
              <label htmlFor="vote-closes-at" className="mb-1 block text-[11.5px] font-extrabold text-slate-700">
                마감 시각 <span className="font-bold text-slate-400">(선택 · 비우면 마감 없음)</span>
              </label>
              <input
                id="vote-closes-at"
                type="datetime-local"
                data-testid="vote-closes-at-input"
                className="field"
                value={form.closesAt}
                onChange={(e) => setForm({ ...form, closesAt: e.target.value })}
              />
              <p className="mt-1 text-[10.5px] font-semibold text-slate-500">
                마감 시각이 지나면 자동으로 마감되어 결과만 볼 수 있어요. 언제든 작성자·운영진이 다시 열 수 있어요.
              </p>
            </div>
            {formError ? (
              <p role="alert" data-testid="vote-form-error" className="text-[11.5px] font-bold text-rose-600">
                {formError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="vote-create-cancel"
                disabled={saving}
                onClick={() => setForm(null)}
                className="btn-ghost !px-3.5 !py-2 !text-[12.5px]"
              >
                취소
              </button>
              <button
                type="button"
                data-testid="vote-create-submit"
                disabled={saving}
                onClick={() => void submitVote()}
                className="btn-primary !px-4 !py-2 !text-[12.5px]"
              >
                {saving ? "저장 중…" : "투표 만들기"}
              </button>
            </div>
          </div>
        ) : null}
      </CrewModal>

      {/* 투표 삭제 확인 */}
      <ConfirmDeleteModal
        open={deleting !== null}
        onClose={() => {
          if (!deleteBusy) setDeleting(null);
        }}
        title="투표 삭제"
        targetLabel="삭제할 투표"
        targetName={deleting?.title ?? ""}
        warning="투표와 크루원들의 응답이 모두 삭제됩니다. 되돌릴 수 없습니다."
        busy={deleteBusy}
        error={deleteError}
        testIdPrefix="vote-delete-confirm"
        onConfirm={() => void confirmDelete()}
      />

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4" role="status" aria-live="polite">
          <div className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur" data-testid="vote-toast">
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
}
