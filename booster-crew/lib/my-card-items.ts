/**
 * MY CARD 「카드에 표시할 항목」 중 새 3종(최근 러닝 · 소속 크루 · 대표 신발)의 표시 데이터 — 순수 모듈 (import 없음 · 단위 테스트용)
 *
 *  · 최근 러닝: crew_mileage_logs 최신 1건(activity_date desc · created_at desc)을
 *      "12.26 · 13.71km · 4'23"/km · 1:00:00" 한 줄 요약으로 만든다. 없는 값(페이스·시간)은 생략.
 *  · 대표 신발: 내 신발장(crew_member_shoes)의 활성 신발 중 기본 신발 → 없으면 첫 활성 신발. 없으면 null(카드에서 숨김).
 *  · 소속 크루: 호출부(페이지)가 대표 크루 1개(⭐ 대항전 대표 → 주 크루 → 먼저 가입한 승인 크루)를 넘긴다.
 *      MY CARD 뱃지 줄 맨 앞 엠블럼(이미지 또는 블루톤 이니셜)으로만 보이고, 없으면 null(카드에서 숨김).
 */

export type MyCardRecentRunLog = {
  activity_date?: string | null;
  distance_km?: number | string | null;
  duration_seconds?: number | string | null;
};

export type MyCardRecentRun = {
  dateKey: string;
  /** "12.26" */
  dateLabel: string;
  /** "13.71" */
  distanceLabel: string;
  /** "4'23"" (페이스 — 시간이 없으면 null) */
  paceLabel: string | null;
  /** "1:00:00" (시간 — 없으면 null) */
  durationLabel: string | null;
  /** 카드에 표시하는 한 줄 요약 */
  summary: string;
};

/**
 * MY CARD 「최근 러닝」 표시 여부 — 데이터 없음·항목 OFF 면 숨김.
 *  · 타인 화면(viewerIsSelf=false)에서는 러닝 기록 공개 설정(records_public=false)을 존중해 숨긴다.
 *  · 본인 화면(viewerIsSelf=true)에서는 비공개여도 그대로 보인다.
 */
export function canShowMyCardRecentRun(input: {
  hidden: boolean;
  hasRun: boolean;
  viewerIsSelf: boolean;
  recordsPublic: boolean;
}): boolean {
  if (input.hidden || !input.hasRun) return false;
  if (!input.viewerIsSelf && input.recordsPublic === false) return false;
  return true;
}

/** km 소수 둘째 자리까지, 뒤의 0 은 떼고 표시 (lib/format.formatKm2 와 동일 규칙) */
function formatKm2Lite(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return value.toFixed(2).replace(/\.?0+$/, "") || "0";
}

/** 초 → 시계 표기 ("1:00:00" · "48:20" · "0:59") */
export function formatMyCardRunClock(seconds: number | string | null | undefined): string | null {
  const total = Math.round(Number(seconds ?? 0));
  if (!Number.isFinite(total) || total <= 0) return null;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** 초/km → "4'23"" (60초 반올림은 분으로 올림) */
export function formatMyCardPace(secondsPerKm: number | null | undefined): string | null {
  const pace = Number(secondsPerKm);
  if (!Number.isFinite(pace) || pace <= 0) return null;
  let m = Math.floor(pace / 60);
  let s = Math.round(pace % 60);
  if (s >= 60) {
    m += 1;
    s = 0;
  }
  return `${m}'${String(s).padStart(2, "0")}"`;
}

/** 최신 러닝 기록 1건 → MY CARD 「최근 러닝」 요약 (기록이 없거나 거리가 0이면 null) */
export function buildMyCardRecentRun(log: MyCardRecentRunLog | null | undefined): MyCardRecentRun | null {
  if (!log) return null;
  const dateKey = String(log.activity_date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const distance = Number(log.distance_km ?? 0);
  if (!Number.isFinite(distance) || distance <= 0) return null;
  const durationSec = Number(log.duration_seconds ?? 0);
  const hasDuration = Number.isFinite(durationSec) && durationSec > 0;

  const dateLabel = `${dateKey.slice(5, 7)}.${dateKey.slice(8, 10)}`;
  const distanceLabel = formatKm2Lite(distance);
  const paceLabel = hasDuration ? formatMyCardPace(durationSec / distance) : null;
  const durationLabel = hasDuration ? formatMyCardRunClock(durationSec) : null;

  const parts = [dateLabel, `${distanceLabel}km`];
  if (paceLabel) parts.push(`${paceLabel}/km`);
  if (durationLabel) parts.push(durationLabel);

  return {
    dateKey,
    dateLabel,
    distanceLabel,
    paceLabel,
    durationLabel,
    summary: parts.join(" · "),
  };
}

export type MyCardShoeLike = {
  brand?: string | null;
  model?: string | null;
  nickname?: string | null;
  status?: string | null;
  isDefault?: boolean | null;
};

/** lib/member-shoes.shoeDisplayName 과 같은 규칙 — 별칭 우선, 없으면 "브랜드 모델" */
function shoeLabelOf(shoe: MyCardShoeLike): string | null {
  const nick = (shoe.nickname ?? "").trim();
  if (nick) return nick;
  const full = [(shoe.brand ?? "").trim(), (shoe.model ?? "").trim()].filter(Boolean).join(" ");
  return full || null;
}

/** 내 신발장 활성 신발 중 대표 신발 이름 — 기본 신발 우선, 없으면 첫 활성 신발, 활성 신발이 없으면 null */
export function pickMyCardShoeName(shoes: readonly MyCardShoeLike[] | null | undefined): string | null {
  const active = (shoes ?? []).filter((s) => s && s.status !== "retired");
  if (active.length === 0) return null;
  const picked = active.find((s) => s.isDefault) ?? active[0];
  return shoeLabelOf(picked);
}
