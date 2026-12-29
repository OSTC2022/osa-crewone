"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  buildStrengthGuideOverrideFromDraft,
  guideDraftFromExercise,
  STRENGTH_GUIDE_TEXT_LIMITS,
  type StrengthGuideDraft,
  type StrengthGuideOverride,
  type StrengthGuideTextSource,
} from "@/lib/strength-guide-overrides";

/** 편집 시트가 다루는 운동 정보 — 자세 가이드 모달이 넘겨주는 운동 객체와 같은 모양 */
export type StrengthGuideEditorExercise = StrengthGuideTextSource & {
  exerciseId: string | null;
};

const INPUT_CLASS =
  "h-9 w-full rounded-xl border border-sky-200 bg-white px-2.5 text-[12.5px] font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100";
const TEXTAREA_CLASS =
  "w-full resize-none overflow-hidden rounded-xl border border-sky-200 bg-white px-2.5 py-2 text-[12px] leading-relaxed font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100";
const LABEL_CLASS = "block text-[10.5px] leading-none font-extrabold text-slate-500";

/** 내용 높이에 맞춰 자라나는 텍스트영역 — 긴 문구도 스크롤 없이 전부 보인다 */
function GrowTextarea({
  value,
  onValueChange,
  minHeight = 56,
  className = "",
  ...rest
}: {
  value: string;
  onValueChange: (value: string) => void;
  minHeight?: number;
  className?: string;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "className">) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    fitTextareaHeight(ref.current, minHeight);
  }, [value, minHeight]);
  return (
    <textarea
      {...rest}
      ref={(el) => {
        ref.current = el;
        fitTextareaHeight(el, minHeight);
      }}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
      className={`${TEXTAREA_CLASS} ${className}`.trim()}
    />
  );
}

/** 텍스트영역 높이를 내용에 맞춘다 (최소 minHeight) */
function fitTextareaHeight(el: HTMLTextAreaElement | null, minHeight: number) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="block">
      <span className={LABEL_CLASS}>{label}</span>
      <span className="mt-1 block">{children}</span>
    </label>
  );
}

/**
 * 자세 가이드 「글 수정」 편집 시트 — 플랫폼 관리자에게만 자세 가이드 모달 안에서 열린다.
 *  · 제목 · 상단 배지(부위 · 세트 · 횟수/시간 · 휴식 · 장비) · 힘 들어가는 곳 · 따라 하는 법(추가/삭제) ·
 *    핵심 체크포인트 · 자주 하는 실수 · 집에서 더 쉽게 를 고쳐 저장(PATCH)하거나 기본값으로 되돌린다(DELETE).
 *  · 저장 성공 시 부모(onSaved)가 화면 상태를 즉시 갱신한다 — 모달 · /strength · /my-plan 목록에 바로 반영.
 *  · 문구를 바꾼 필드만 서버로 보낸다(손대지 않은 필드는 라이브러리 기본값 유지).
 */
export function StrengthGuideEditor({
  exercise,
  existingOverride,
  onCancel,
  onSaved,
}: {
  exercise: StrengthGuideEditorExercise;
  /** 이 운동에 이미 저장된 수정값 — 「기본값으로 되돌리기」 활성화 판단과 변경 병합에 쓴다 */
  existingOverride: StrengthGuideOverride | null;
  onCancel: () => void;
  onSaved: (override: StrengthGuideOverride | null) => void;
}) {
  const exerciseId = exercise.exerciseId ?? "";
  // 화면에 보이던 값(기본값 + 저장된 수정값) — draft 와 비교해 바뀐 필드만 저장한다
  const initial = useMemo(() => guideDraftFromExercise(exercise), [exercise]);
  const [draft, setDraft] = useState<StrengthGuideDraft>(initial);
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasOverride = Boolean(existingOverride && Object.keys(existingOverride).length > 0);

  function setField<K extends keyof StrengthGuideDraft>(key: K, value: StrengthGuideDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (error) setError(null);
  }

  function updateStep(index: number, value: string) {
    setDraft((prev) => ({ ...prev, howTo: prev.howTo.map((step, i) => (i === index ? value : step)) }));
    if (error) setError(null);
  }

  function addStep() {
    setDraft((prev) =>
      prev.howTo.length >= STRENGTH_GUIDE_TEXT_LIMITS.howToMaxSteps ? prev : { ...prev, howTo: [...prev.howTo, ""] },
    );
  }

  function removeStep(index: number) {
    setDraft((prev) => (prev.howTo.length <= 1 ? prev : { ...prev, howTo: prev.howTo.filter((_, i) => i !== index) }));
  }

  async function save() {
    if (busy) return;
    const built = buildStrengthGuideOverrideFromDraft(initial, draft, existingOverride);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    if (!built.changed) {
      setError("바뀐 내용이 없어요. 문구를 고친 뒤 저장을 눌러 주세요.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const res = await fetch("/api/strength/guides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exerciseId, override: built.override }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        override?: StrengthGuideOverride;
      };
      if (!res.ok || data.ok !== true || !data.override) {
        throw new Error(data.error || "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      }
      onSaved(data.override);
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  async function resetToDefault() {
    if (busy || !hasOverride) return;
    setBusy("reset");
    setError(null);
    try {
      const res = await fetch(`/api/strength/guides?exerciseId=${encodeURIComponent(exerciseId)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || data.ok !== true) {
        throw new Error(data.error || "되돌리지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      }
      onSaved(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "되돌리지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {/* ── 헤더 ── */}
      <div data-testid="guide-edit-header" className="shrink-0 border-b border-sky-50 px-4 pt-4 pb-2.5 sm:px-5 sm:pt-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <span className="inline-flex shrink-0 items-center rounded-full bg-blue-600 px-2 py-0.5 text-[10px] leading-none font-extrabold whitespace-nowrap text-white">
              ✏️ 글 수정
            </span>
            <h3
              data-testid="guide-edit-title"
              className="mt-1.5 line-clamp-1 text-[14px] leading-snug font-extrabold break-keep text-slate-900"
            >
              {exercise.name}
            </h3>
            <p className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500">
              저장하면 모든 회원의 자세 가이드에 바로 반영돼요.
            </p>
          </div>
          <button
            type="button"
            data-testid="guide-edit-close-x"
            aria-label="편집 닫기"
            onClick={onCancel}
            disabled={busy !== null}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[15px] font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-40"
          >
            ✕
          </button>
        </div>
      </div>

      {/* ── 편집 본문 ── */}
      <div
        data-testid="guide-edit-body"
        data-no-swipe="1"
        className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5"
      >
        <Field label="제목" htmlFor="guide-edit-name">
          <input
            id="guide-edit-name"
            data-testid="guide-edit-name"
            value={draft.name}
            onChange={(e) => setField("name", e.target.value)}
            maxLength={STRENGTH_GUIDE_TEXT_LIMITS.name}
            className={INPUT_CLASS}
          />
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <Field label="짧은 이름 (목록 카드)" htmlFor="guide-edit-short-name">
            <input
              id="guide-edit-short-name"
              data-testid="guide-edit-short-name"
              value={draft.shortName}
              onChange={(e) => setField("shortName", e.target.value)}
              maxLength={STRENGTH_GUIDE_TEXT_LIMITS.shortName}
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="부위 (배지)" htmlFor="guide-edit-body-part">
            <input
              id="guide-edit-body-part"
              data-testid="guide-edit-body-part"
              value={draft.bodyPart}
              onChange={(e) => setField("bodyPart", e.target.value)}
              maxLength={STRENGTH_GUIDE_TEXT_LIMITS.bodyPart}
              className={INPUT_CLASS}
            />
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Field label="세트 (배지)" htmlFor="guide-edit-sets">
            <input
              id="guide-edit-sets"
              data-testid="guide-edit-sets"
              type="text"
              inputMode="numeric"
              value={draft.sets}
              onChange={(e) => setField("sets", e.target.value)}
              maxLength={2}
              className={INPUT_CLASS + " tabular-nums"}
            />
          </Field>
          <Field label="횟수 · 시간 (배지)" htmlFor="guide-edit-reps">
            <input
              id="guide-edit-reps"
              data-testid="guide-edit-reps"
              value={draft.reps}
              onChange={(e) => setField("reps", e.target.value)}
              maxLength={STRENGTH_GUIDE_TEXT_LIMITS.reps}
              className={INPUT_CLASS}
            />
          </Field>
          <Field label="휴식 초 (배지)" htmlFor="guide-edit-rest">
            <input
              id="guide-edit-rest"
              data-testid="guide-edit-rest"
              type="text"
              inputMode="numeric"
              value={draft.restSec}
              onChange={(e) => setField("restSec", e.target.value)}
              maxLength={3}
              className={INPUT_CLASS + " tabular-nums"}
            />
          </Field>
        </div>

        <Field label="장비 (배지)" htmlFor="guide-edit-equipment">
          <input
            id="guide-edit-equipment"
            data-testid="guide-edit-equipment"
            value={draft.equipment}
            onChange={(e) => setField("equipment", e.target.value)}
            maxLength={STRENGTH_GUIDE_TEXT_LIMITS.equipment}
            className={INPUT_CLASS}
          />
        </Field>

        <Field label="힘 들어가는 곳" htmlFor="guide-edit-muscle">
          <input
            id="guide-edit-muscle"
            data-testid="guide-edit-muscle"
            value={draft.targetMuscleLabel}
            onChange={(e) => setField("targetMuscleLabel", e.target.value)}
            maxLength={STRENGTH_GUIDE_TEXT_LIMITS.targetMuscleLabel}
            className={INPUT_CLASS}
          />
        </Field>

        <div>
          <div className="flex items-center justify-between gap-2">
            <span className={LABEL_CLASS}>따라 하는 법 단계</span>
            <button
              type="button"
              data-testid="guide-edit-step-add"
              onClick={addStep}
              disabled={draft.howTo.length >= STRENGTH_GUIDE_TEXT_LIMITS.howToMaxSteps || busy !== null}
              className="h-6 rounded-full border border-sky-200 bg-white px-2 text-[10.5px] leading-none font-extrabold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
            >
              ＋ 단계 추가
            </button>
          </div>
          <div className="mt-1 space-y-1.5">
            {draft.howTo.map((step, i) => (
              <div key={i} data-testid={`guide-edit-step-row-${i}`} className="flex items-start gap-1.5">
                <span className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[9.5px] leading-none font-extrabold text-white">
                  {i + 1}
                </span>
                <GrowTextarea
                  data-testid={`guide-edit-step-${i}`}
                  aria-label={`따라 하는 법 ${i + 1}단계`}
                  value={step}
                  onValueChange={(value) => updateStep(i, value)}
                  rows={2}
                  maxLength={STRENGTH_GUIDE_TEXT_LIMITS.howToStep}
                  className="min-w-0 flex-1"
                />
                <button
                  type="button"
                  data-testid={`guide-edit-step-remove-${i}`}
                  aria-label={`따라 하는 법 ${i + 1}단계 삭제`}
                  onClick={() => removeStep(i)}
                  disabled={draft.howTo.length <= 1 || busy !== null}
                  className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[12px] leading-none font-bold text-slate-400 hover:bg-rose-50 hover:text-rose-500 disabled:opacity-30"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>

        <Field label="핵심 체크포인트" htmlFor="guide-edit-checkpoint">
          <GrowTextarea
            id="guide-edit-checkpoint"
            data-testid="guide-edit-checkpoint"
            value={draft.checkpoint}
            onValueChange={(value) => setField("checkpoint", value)}
            rows={2}
            maxLength={STRENGTH_GUIDE_TEXT_LIMITS.checkpoint}
          />
        </Field>

        <Field label="자주 하는 실수" htmlFor="guide-edit-mistake">
          <GrowTextarea
            id="guide-edit-mistake"
            data-testid="guide-edit-mistake"
            value={draft.mistake}
            onValueChange={(value) => setField("mistake", value)}
            rows={2}
            maxLength={STRENGTH_GUIDE_TEXT_LIMITS.mistake}
          />
        </Field>

        <Field label="집에서 더 쉽게" htmlFor="guide-edit-home">
          <GrowTextarea
            id="guide-edit-home"
            data-testid="guide-edit-home"
            value={draft.homeAlternative}
            onValueChange={(value) => setField("homeAlternative", value)}
            rows={2}
            maxLength={STRENGTH_GUIDE_TEXT_LIMITS.homeAlternative}
          />
        </Field>
      </div>

      {/* ── 하단 고정 버튼 ── */}
      <div data-testid="guide-edit-footer" className="shrink-0 border-t border-sky-100 bg-white px-4 pt-2.5 pb-4 sm:px-5">
        {error ? (
          <p
            data-testid="guide-edit-error"
            role="alert"
            className="mb-2 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed font-bold break-keep text-rose-700"
          >
            {error}
          </p>
        ) : null}
        <button
          type="button"
          data-testid="guide-edit-reset"
          onClick={resetToDefault}
          disabled={!hasOverride || busy !== null}
          className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11.5px] font-extrabold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          {busy === "reset" ? "되돌리는 중…" : "기본값으로 되돌리기"}
        </button>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            data-testid="guide-edit-cancel"
            onClick={onCancel}
            disabled={busy !== null}
            className="h-11 w-[92px] shrink-0 rounded-xl border border-sky-200 bg-white px-3 text-[12.5px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-40"
          >
            취소
          </button>
          <button
            type="button"
            data-testid="guide-edit-save"
            onClick={save}
            disabled={busy !== null}
            className="h-11 flex-1 rounded-xl bg-blue-600 px-3 text-[13px] font-extrabold text-white shadow-[0_10px_20px_-12px_rgba(37,99,235,0.9)] hover:bg-blue-700 active:scale-[0.98] disabled:opacity-50"
          >
            {busy === "save" ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>
    </>
  );
}
