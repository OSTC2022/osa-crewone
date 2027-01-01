import type {
  SessionGlossaryEntry,
  SessionItem,
  SessionNoteItem,
  SessionPaceChip,
  SessionPaceChipTone,
  SessionStepItem,
  SessionStepTone,
  SessionTextSegment,
} from "@/lib/training-session-steps";
import { parseSessionLines } from "@/lib/training-session-steps";

/**
 * 훈련 세션 실행 방법 공용 컴포넌트 — /home 「이번 주 스케줄」 팝업 아코디언 + /my-plan 날짜 상세 시트 공용
 *
 *  · 1️⃣~5️⃣ 단계 줄 → 단계별 색상 배지 카드로 뚝뚝 분리(space-y-2.5)
 *      워밍업 sky · 본훈련 blue(진한 테두리) · 회복 emerald(문구 굵게) · 반복/세트 amber(숫자 굵게) · 쿨다운 slate
 *  · 문장 안에 섞인 페이스(1km당 ○'○○"/km · 400m(1바퀴) ○'○○" · 1회 ○○ ○'○○")는 별도 줄의 미니 컬러 칩으로
 *  · 📖 용어 설명 줄은 맨 아래 은은한 슬레이트 박스(제목 + 본문 두 줄)로 분리
 *  · 1️⃣~5️⃣ 마커가 없는 옛 플랜 문장은 점 불릿 문단 카드로 깨짐 없이 폴백 (이중 불릿 금지)
 */

const STEP_TONE_STYLE: Record<SessionStepTone, { card: string; badge: string }> = {
  sky: {
    card: "border-sky-200 bg-sky-50/70",
    badge: "bg-sky-100 text-sky-800 ring-1 ring-sky-300",
  },
  blue: {
    card: "border-blue-300 bg-blue-50/70 shadow-[0_10px_22px_-18px_rgba(37,99,235,0.9)]",
    badge: "bg-blue-600 text-white",
  },
  emerald: {
    card: "border-emerald-200 bg-emerald-50/70",
    badge: "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300",
  },
  amber: {
    card: "border-amber-300 bg-amber-50/80",
    badge: "bg-amber-500 text-white",
  },
  slate: {
    card: "border-slate-200 bg-slate-50/90",
    badge: "bg-slate-600 text-white",
  },
};

const CHIP_TONE_STYLE: Record<SessionPaceChipTone, string> = {
  E: "bg-sky-50 text-sky-700 ring-sky-200",
  M: "bg-blue-50 text-blue-700 ring-blue-200",
  T: "bg-violet-50 text-violet-700 ring-violet-200",
  I: "bg-rose-50 text-rose-700 ring-rose-200",
  R: "bg-amber-50 text-amber-800 ring-amber-300",
  none: "bg-white text-slate-600 ring-slate-200",
};

function SegmentText({ segments }: { segments: SessionTextSegment[] }) {
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === "set") {
          return (
            <strong key={i} className="font-extrabold text-amber-700">
              {seg.text}
            </strong>
          );
        }
        if (seg.kind === "recover") {
          return (
            <strong key={i} className="font-extrabold text-emerald-700">
              {seg.text}
            </strong>
          );
        }
        return <span key={i}>{seg.text}</span>;
      })}
    </>
  );
}

function PaceChips({ chips }: { chips: SessionPaceChip[] }) {
  if (chips.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {chips.map((chip, i) => (
        <span
          key={i}
          className={`inline-flex items-center rounded-lg px-2 py-1 text-[11px] leading-tight font-bold tabular-nums ring-1 ${CHIP_TONE_STYLE[chip.key]}`}
        >
          {chip.text}
        </span>
      ))}
    </div>
  );
}

function StepCard({ item, testIdPrefix }: { item: SessionStepItem; testIdPrefix?: string }) {
  const tone = STEP_TONE_STYLE[item.tone];
  return (
    <li
      data-testid={testIdPrefix ? `${testIdPrefix}-step-${item.order}` : undefined}
      data-step-tone={item.tone}
      className={`rounded-xl border px-3 py-2.5 ${tone.card}`}
    >
      <span
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] leading-none font-extrabold ${tone.badge}`}
      >
        <span aria-hidden="true" className="text-[11.5px] leading-none">
          {item.badgeEmoji}
        </span>
        {item.label}
      </span>
      {item.body ? (
        <p className="mt-2 text-[12.5px] leading-relaxed font-medium break-keep text-slate-700">
          <SegmentText segments={item.segments} />
        </p>
      ) : null}
      <PaceChips chips={item.paceChips} />
    </li>
  );
}

function NoteCard({ item, testIdPrefix, index }: { item: SessionNoteItem; testIdPrefix?: string; index: number }) {
  return (
    <li
      data-testid={testIdPrefix ? `${testIdPrefix}-note-${index}` : undefined}
      className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
    >
      {item.text ? (
        <p className="flex gap-1.5 text-[12.5px] leading-relaxed font-medium break-keep text-slate-700">
          <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
          <span className="min-w-0">
            <SegmentText segments={item.segments} />
          </span>
        </p>
      ) : null}
      <PaceChips chips={item.paceChips} />
    </li>
  );
}

function GlossaryBox({
  entries,
  title,
  testIdPrefix,
}: {
  entries: SessionGlossaryEntry[];
  title: string;
  testIdPrefix?: string;
}) {
  return (
    <div
      data-testid={testIdPrefix ? `${testIdPrefix}-glossary` : undefined}
      className="rounded-xl bg-slate-100/80 px-3 py-2.5 ring-1 ring-slate-200/80"
    >
      <p className="flex items-center gap-1 text-[11px] leading-none font-extrabold tracking-tight text-slate-600">
        <span aria-hidden="true">📖</span>
        {title}
      </p>
      <ul className="mt-2 space-y-2">
        {entries.map((g, i) => (
          <li key={i} className="text-[11.5px] leading-relaxed break-keep text-slate-600">
            {g.term ? <p className="text-[12px] leading-snug font-extrabold text-slate-800">{g.term}</p> : null}
            <p className={g.term ? "mt-0.5" : undefined}>{g.desc}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TrainingSessionSteps({
  lines,
  testIdPrefix,
  glossaryTitle = "용어 설명",
  className,
}: {
  lines: string[] | null | undefined;
  /** data-testid 접두사 — 단계 `…-step-2`, 문단 `…-note-3`, 용어 박스 `…-glossary` */
  testIdPrefix?: string;
  glossaryTitle?: string;
  className?: string;
}) {
  const { items, glossary } = parseSessionLines(lines);
  if (items.length === 0 && glossary.length === 0) return null;
  return (
    <div data-testid={testIdPrefix} className={className ? `space-y-2.5 ${className}` : "space-y-2.5"}>
      {items.length > 0 ? (
        <ul className="space-y-2.5">
          {items.map((item: SessionItem, i: number) =>
            item.type === "step" ? (
              <StepCard key={`step-${item.order}-${i}`} item={item} testIdPrefix={testIdPrefix} />
            ) : (
              <NoteCard key={`note-${i}`} item={item} testIdPrefix={testIdPrefix} index={i} />
            ),
          )}
        </ul>
      ) : null}
      {glossary.length > 0 ? <GlossaryBox entries={glossary} title={glossaryTitle} testIdPrefix={testIdPrefix} /> : null}
    </div>
  );
}
