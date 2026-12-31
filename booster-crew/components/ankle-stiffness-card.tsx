'use client'

import { ANKLE_MEMBER_SAFETY_CUE, type AnkleRoutineSession } from '@/lib/elite-ankle-stiffness'

/**
 * 회원 /my-plan — 「⚡ 발목 탄성 · 짧은 접지 루틴」 컴팩트 카드 (엘리트 코칭 엔진 2단계)
 *  · 동작 · 세트 · 시간 · 핵심 큐잉만 보여 준다(근거 · 논문 · 비율 공식 없음 — 노하우 보호).
 *  · strengthIncluded === true && eliteStrengthMode === true 인 배정에서, 배치된 훈련일에만 렌더된다.
 */
export function AnkleStiffnessCard({
  session,
  testIdPrefix = 'my-plan-ankle-routine',
}: {
  session: AnkleRoutineSession
  testIdPrefix?: string
}) {
  return (
    <div
      data-testid={testIdPrefix}
      data-session-code={session.code}
      className="mt-2.5 rounded-2xl border border-blue-200 bg-blue-50/60 px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <p className="text-[12.5px] leading-tight font-extrabold text-blue-900">⚡ 발목 탄성 · 짧은 접지 루틴</p>
        <span className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[10px] leading-none font-bold text-blue-700">
          {session.badge}
        </span>
      </div>
      <p className="mt-0.5 text-[10.5px] leading-snug font-semibold text-blue-700/80">{session.focus}</p>

      <div className="mt-2 space-y-2">
        {session.blocks.map((block) => (
          <div key={block.id} data-testid={`${testIdPrefix}-block-${block.id}`}>
            <p className="text-[11px] leading-tight font-extrabold text-slate-700">{block.memberTitle}</p>
            <ul className="mt-1 space-y-1">
              {block.exercises.map((ex) => (
                <li key={ex.id} className="rounded-lg bg-white/85 px-2 py-1.5">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-[11.5px] leading-snug">
                    <span className="font-bold break-keep text-slate-800">{ex.name}</span>
                    <span className="font-extrabold tabular-nums text-blue-700">{ex.dose}</span>
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-snug font-semibold break-keep text-slate-500">
                    {ex.cue}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <p
        data-testid={`${testIdPrefix}-safety`}
        className="mt-2 flex items-start gap-1.5 rounded-lg bg-white/70 px-2 py-1 text-[10.5px] leading-snug font-semibold break-keep text-blue-800"
      >
        <span className="shrink-0" aria-hidden="true">
          🦶
        </span>
        <span className="min-w-0">{ANKLE_MEMBER_SAFETY_CUE}</span>
      </p>
    </div>
  )
}
