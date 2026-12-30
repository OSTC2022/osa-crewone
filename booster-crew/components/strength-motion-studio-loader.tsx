"use client";

/**
 * 크루원 「3D 모션 스튜디오」 — 클라이언트 전용 로더
 *  · 서버 컴포넌트(/strength/studio)에서 next/dynamic(..., { ssr: false }) 를 쓰기 위한 얇은 클라이언트 경계.
 *  · three.js 를 포함한 에디터 청크(components/strength-motion-studio.tsx)는 이 페이지에서만 내려받는다
 *    → 일반 회원 페이지 번들/성능에 영향 0.
 */
import dynamic from "next/dynamic";

import type { StrengthMotionOverrides } from "@/lib/strength-motion-overrides";

const StrengthMotionStudioDynamic = dynamic(
  () => import("@/components/strength-motion-studio").then((m) => m.StrengthMotionStudio),
  {
    ssr: false,
    loading: () => (
      <div
        data-testid="motion-studio-loading"
        className="panel flex min-h-[280px] flex-col items-center justify-center gap-2 p-8 text-center"
      >
        <span className="text-[13px] font-extrabold text-slate-700">🧊 3D 모션 스튜디오를 불러오는 중…</span>
        <span className="text-[11px] font-semibold text-slate-400">3D 아바타와 모션 컨트롤러를 준비하고 있어요.</span>
      </div>
    ),
  },
);

export function StrengthMotionStudioLoader({
  initialExerciseId,
  initialMotionOverrides,
}: {
  initialExerciseId: string;
  /** 서버(crew_site_settings)에서 미리 읽어 온 운동별 저장된 3D 모션 */
  initialMotionOverrides?: StrengthMotionOverrides;
}) {
  return (
    <StrengthMotionStudioDynamic initialExerciseId={initialExerciseId} initialMotionOverrides={initialMotionOverrides} />
  );
}
