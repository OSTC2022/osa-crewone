/**
 * 라이브 코스 지도(live-course-map)의 출발·골인 핀 계산 — 순수 헬퍼 (React·Leaflet 의존 없음)
 *
 *  · 왕복 코스(출발지와 골인지가 사실상 같은 곳 — 예: 여수해양마라톤)에서는 두 핀을 같은 좌표에
 *    겹쳐 그리면 「골인」이 「출발」을 덮어 혼동을 준다 → 일정 거리(기본 150m) 이내면 「출발 · 골인」
 *    통합 핀 1개로 깔끔하게 표시한다.
 *  · 편도 코스(출발 ≠ 골인 — 예: 2027 서울마라톤)는 기존처럼 「출발」·「골인」 핀 2개를 유지한다.
 */

/** 왕복 코스로 묶어 「출발 · 골인」 통합 핀 1개로 표시하는 출발↔골인 거리 임계값 (미터) */
export const ROUND_TRIP_PIN_THRESHOLD_M = 150;

export type CoursePinKind = "start" | "finish" | "round-trip";

export type CoursePin = {
  kind: CoursePinKind;
  /** 핀을 찍을 위도 */
  lat: number;
  /** 핀을 찍을 경도 */
  lng: number;
  /** 핀에 표시할 문구 */
  label: string;
  /** 핀 배경(CSS background 값 — 단색 또는 그라디언트) */
  color: string;
};

/** 핀 종류별 표시 문구·색 — 왕복 통합 핀은 출발(에메랄드)→골인(블루) 그라디언트 */
export const COURSE_PIN_META: Record<CoursePinKind, { label: string; labelEn: string; color: string }> = {
  start: { label: "출발", labelEn: "Start", color: "#10b981" },
  finish: { label: "골인", labelEn: "Finish", color: "#2563eb" },
  "round-trip": {
    label: "출발 · 골인",
    labelEn: "Start · Finish",
    color: "linear-gradient(135deg,#10b981 0%,#0ea5e9 55%,#2563eb 100%)",
  },
};

/** 핀 종류별 로케일 라벨 — 영문(en)이면 영문, 그 외에는 기존 한국어 */
export function coursePinLabel(kind: CoursePinKind, locale: string | null | undefined): string {
  const meta = COURSE_PIN_META[kind];
  return locale === "en" ? meta.labelEn : meta.label;
}

type PointLike = readonly number[];

function isFiniteLatLng(p: PointLike | null | undefined): p is readonly [number, number] {
  return p != null && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

/** 두 좌표([lat, lng]) 사이의 대원 거리 (미터) — Haversine */
export function haversineMeters(a: PointLike, b: PointLike): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLat = lat2 - lat1;
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 코스 첫 좌표(출발)와 마지막 좌표(골인) 사이 거리 (미터) — 유효한 좌표가 2개 미만이면 null */
export function courseStartFinishMeters(points: readonly PointLike[] | null | undefined): number | null {
  if (!points || points.length < 2) return null;
  const start = points[0];
  const finish = points[points.length - 1];
  if (!isFiniteLatLng(start) || !isFiniteLatLng(finish)) return null;
  return haversineMeters(start, finish);
}

/** 출발·골인이 임계값 이내로 붙어 있는 왕복 코스인지 (좌표가 2개 미만이면 false) */
export function isRoundTripCourse(
  points: readonly PointLike[] | null | undefined,
  thresholdM: number = ROUND_TRIP_PIN_THRESHOLD_M,
): boolean {
  const d = courseStartFinishMeters(points);
  return d != null && d <= thresholdM;
}

/**
 * 코스 좌표 목록 → 지도에 찍을 핀 목록.
 *  · 왕복(출발↔골인 ≤ 150m): 「출발 · 골인」 통합 핀 1개 (좌표는 두 지점의 중점 — 같으면 그 좌표)
 *  · 편도: 「출발」·「골인」 핀 2개 (기존 동작 유지)
 *  · 유효 좌표 2개 미만: 빈 배열
 */
export function resolveCoursePins(
  points: readonly PointLike[] | null | undefined,
  options?: { thresholdM?: number; locale?: string | null },
): CoursePin[] {
  if (!points || points.length < 2) return [];
  const start = points[0];
  const finish = points[points.length - 1];
  if (!isFiniteLatLng(start) || !isFiniteLatLng(finish)) return [];
  const thresholdM = options?.thresholdM ?? ROUND_TRIP_PIN_THRESHOLD_M;
  const locale = options?.locale;
  const distance = haversineMeters(start, finish);

  if (distance <= thresholdM) {
    const meta = COURSE_PIN_META["round-trip"];
    return [
      {
        kind: "round-trip",
        lat: (start[0] + finish[0]) / 2,
        lng: (start[1] + finish[1]) / 2,
        label: coursePinLabel("round-trip", locale),
        color: meta.color,
      },
    ];
  }

  return [
    { kind: "start", lat: start[0], lng: start[1], label: coursePinLabel("start", locale), color: COURSE_PIN_META.start.color },
    { kind: "finish", lat: finish[0], lng: finish[1], label: coursePinLabel("finish", locale), color: COURSE_PIN_META.finish.color },
  ];
}
