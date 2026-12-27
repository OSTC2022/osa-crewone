import type { PlannerDayKind } from "@/lib/training-planner";

/**
 * 배정 맞춤 훈련 달력·오늘 카드 파스텔 색 (training-planner KindBadge 스타일과 동일 계열)
 */
export const PLAN_KIND_PASTEL: Record<
  PlannerDayKind,
  { cell: string; chip: string; dot: string; short: string }
> = {
  rest: {
    cell: "border-slate-200 bg-slate-50 text-slate-500",
    chip: "border-slate-200 bg-slate-100 text-slate-600",
    dot: "bg-slate-400",
    short: "휴식",
  },
  recovery: {
    cell: "border-sky-100 bg-sky-50/80 text-sky-700",
    chip: "border-sky-200 bg-sky-50 text-sky-700",
    dot: "bg-sky-400",
    short: "회복",
  },
  easy: {
    cell: "border-sky-100 bg-sky-50 text-sky-700",
    chip: "border-sky-200 bg-sky-50 text-sky-700",
    dot: "bg-sky-500",
    short: "이지",
  },
  long: {
    cell: "border-indigo-100 bg-indigo-50 text-indigo-700",
    chip: "border-indigo-200 bg-indigo-50 text-indigo-700",
    dot: "bg-indigo-500",
    short: "LSD",
  },
  hills: {
    cell: "border-emerald-100 bg-emerald-50 text-emerald-700",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dot: "bg-emerald-500",
    short: "언덕",
  },
  tempo: {
    cell: "border-amber-100 bg-amber-50 text-amber-700",
    chip: "border-amber-200 bg-amber-50 text-amber-700",
    dot: "bg-amber-500",
    short: "템포",
  },
  threshold: {
    cell: "border-orange-100 bg-orange-50 text-orange-700",
    chip: "border-orange-200 bg-orange-50 text-orange-700",
    dot: "bg-orange-500",
    short: "역치",
  },
  interval: {
    cell: "border-rose-100 bg-rose-50 text-rose-700",
    chip: "border-rose-200 bg-rose-50 text-rose-700",
    dot: "bg-rose-500",
    short: "인터벌",
  },
  speed: {
    cell: "border-fuchsia-100 bg-fuchsia-50 text-fuchsia-700",
    chip: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700",
    dot: "bg-fuchsia-500",
    short: "스피드",
  },
  race: {
    cell: "border-red-200 bg-red-100 text-red-700",
    chip: "border-red-600 bg-red-600 text-white",
    dot: "bg-red-600",
    short: "RACE",
  },
};

export function planKindStyle(kind: PlannerDayKind) {
  return PLAN_KIND_PASTEL[kind] ?? PLAN_KIND_PASTEL.easy;
}

/** 달력 셀 2번째 줄 — 아주 짧은 라벨 */
export function planKindShortLabel(kind: PlannerDayKind, kindLabel?: string | null): string {
  return PLAN_KIND_PASTEL[kind]?.short ?? (kindLabel || "훈련");
}
