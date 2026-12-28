"use client";

import { useState } from "react";

import { formatPbDate, type PbDetail } from "@/lib/pb";

/** MY CARD 꾸미기 — 대표 PB 배너 톤별 그라데이션 클래스 (lib/card-custom.ts 의 pbTone id 와 대응) */
const PB_TONE_CLASSES: Record<
  string,
  { front: string; back: string; label: string; backLabel: string }
> = {
  classic: {
    front: "bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 shadow-[0_12px_26px_-16px_rgba(37,99,235,0.75)]",
    back: "border-blue-400/60 bg-gradient-to-r from-slate-900 via-blue-900 to-blue-700 shadow-[0_12px_26px_-16px_rgba(37,99,235,0.85)]",
    label: "text-blue-50",
    backLabel: "text-sky-200",
  },
  navy: {
    front: "bg-gradient-to-r from-slate-800 via-blue-900 to-slate-950 shadow-[0_12px_26px_-16px_rgba(15,23,42,0.8)]",
    back: "border-slate-500/60 bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 shadow-[0_12px_26px_-16px_rgba(15,23,42,0.9)]",
    label: "text-slate-100",
    backLabel: "text-sky-200",
  },
  gold: {
    front: "bg-gradient-to-r from-amber-700 via-amber-500 to-yellow-400 shadow-[0_12px_26px_-16px_rgba(217,119,6,0.75)]",
    back: "border-amber-500/60 bg-gradient-to-r from-amber-950 via-amber-900 to-yellow-900 shadow-[0_12px_26px_-16px_rgba(180,83,9,0.85)]",
    label: "text-amber-50",
    backLabel: "text-amber-100",
  },
  midnight: {
    front: "bg-gradient-to-r from-indigo-950 via-violet-900 to-fuchsia-900 shadow-[0_12px_26px_-16px_rgba(109,40,217,0.8)]",
    back: "border-violet-500/60 bg-gradient-to-r from-slate-950 via-indigo-950 to-fuchsia-950 shadow-[0_12px_26px_-16px_rgba(109,40,217,0.85)]",
    label: "text-violet-50",
    backLabel: "text-fuchsia-200",
  },
};

/**
 *  대표 PB 카드 — 누르면 3D 플립(rotateY(180deg))으로 뒤집혀 달성 대회명·달성 일시·신었던 신발이 보이고,
 * 다시 누르면 앞면으로 돌아온다.
 *  · 달성 대회 정보가 없으면 "달성 대회 정보 미입력 · 프로필에서 추가" 안내를 보여 준다.
 *  · 신었던 신발(detail.shoe)은 입력돼 있을 때만 뒷면 오른쪽에 `👟 신발명` 으로 표시한다.
 *  · tone: MY CARD 꾸미기의 대표 PB 배너 톤(classic | navy | gold | midnight)
 */
export function PbFlipCard({
  label,
  value,
  detail,
  testId = "pb-flip-card",
  heightClass = "h-[96px]",
  tone = "classic",
}: {
  /** 종목 라벨 (5K · 10K · Half · Full) */
  label: string;
  /** 기록 시간 문자열 (예: 2:18:00) */
  value: string | null;
  /** 달성 대회 정보 { race, date, shoe } — 없으면 null */
  detail: PbDetail | null;
  testId?: string;
  heightClass?: string;
  /** MY CARD 꾸미기 — 대표 PB 배너 톤 */
  tone?: string;
}) {
  const [flipped, setFlipped] = useState(false);
  const hasDetail = Boolean(detail && (detail.race || detail.date || detail.shoe));
  const dateLabel = formatPbDate(detail?.date ?? null);
  const toneClass = PB_TONE_CLASSES[tone] ?? PB_TONE_CLASSES.classic;

  return (
    <button
      type="button"
      onClick={() => setFlipped((v) => !v)}
      aria-pressed={flipped}
      aria-label={`대표 PB ${label} ${value ?? "-"} — 눌러서 달성 대회 ${flipped ? "앞면으로" : "보기"}`}
      title={flipped ? "눌러서 앞면으로" : "눌러서 달성 대회 보기"}
      data-testid={testId}
      data-tone={tone}
      data-flipped={flipped ? "true" : "false"}
      className={`pb-flip group block w-full shrink-0 cursor-pointer text-left ${heightClass}`}
    >
      <span className={`pb-flip-inner ${flipped ? "is-flipped" : ""}`}>
        {/* 앞면 — 대표 PB */}
        <span
          className={`pb-flip-face pb-flip-front flex flex-col justify-center rounded-2xl px-4 py-3 text-white ${toneClass.front}`}
        >
          <span className="flex items-center justify-between gap-2">
            <span className={`text-[11px] font-extrabold tracking-wide ${toneClass.label}`}>
              🏅 대표 PB · {label.toUpperCase()}
            </span>
            <span
              data-testid={`${testId}-flip-icon`}
              aria-hidden="true"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20 text-white/95"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </span>
          </span>
          <span className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-[26px] leading-none font-extrabold tracking-tight sm:text-[30px]">
              {value ?? "-"}
            </span>
            <span className={`text-[11.5px] font-bold ${toneClass.label}`}>{label}</span>
          </span>
        </span>

        {/* 뒷면 — 달성 대회명 · 달성 일시 · 신었던 신발 */}
        <span
          data-testid={`${testId}-back`}
          className={`pb-flip-face pb-flip-back flex flex-col justify-center rounded-2xl border px-4 py-3 text-white ${toneClass.back}`}
        >
          <span className={`flex items-center justify-between gap-2 text-[10.5px] font-extrabold tracking-wide ${toneClass.backLabel}`}>
            <span>
              🏁 달성 대회 · {label.toUpperCase()}
            </span>
            <span className="font-mono text-sky-100">{value ?? "-"}</span>
          </span>
          {hasDetail ? (
            <>
              <span
                data-testid={`${testId}-race`}
                className="mt-0.5 truncate text-[14px] leading-snug font-extrabold text-white"
              >
                {detail?.race ?? "대회명 미입력"}
              </span>
              <span className="mt-0.5 flex items-center justify-between gap-2 pr-7 text-[11px] leading-snug font-bold text-sky-100">
                <span data-testid={`${testId}-date`} className="shrink-0 whitespace-nowrap">
                  {dateLabel ? `📅 ${dateLabel}` : "달성 일시 미입력"}
                </span>
                {detail?.shoe ? (
                  <span
                    data-testid={`${testId}-shoe`}
                    title={`신었던 신발 · ${detail.shoe}`}
                    className="inline-flex min-w-0 items-center gap-0.5 whitespace-nowrap"
                  >
                    <span aria-hidden="true" className="shrink-0">
                      👟
                    </span>
                    <span className="min-w-0 truncate">{detail.shoe}</span>
                  </span>
                ) : null}
              </span>
            </>
          ) : (
            <span
              data-testid={`${testId}-empty`}
              className="mt-1 text-[12px] leading-snug font-bold text-sky-100"
            >
              달성 대회 정보 미입력 · 프로필에서 추가
            </span>
          )}
          <span
            data-testid={`${testId}-back-flip-icon`}
            aria-hidden="true"
            className="absolute right-3 bottom-2.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-sky-100"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 12a9 9 0 1 0 2.64-6.36" />
              <path d="M3 21v-6h6" />
            </svg>
          </span>
        </span>
      </span>
    </button>
  );
}
