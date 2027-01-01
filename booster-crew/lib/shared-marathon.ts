/**
 * 전역 공용 마라톤 대회 일정 — 클라이언트·서버 공용 순수 타입/헬퍼
 * (원스텝 OneStep-Coach center_marathon_events 의 종목·상태 구조를 크루원 공용 일정으로 이식)
 */
import { diffDateKeys, todayKstDateKey } from "@/lib/kst";
import type { SharedMarathonCountry } from "@/lib/shared-marathon-country";
import { isSharedScopeToken, type SharedScopeViewer, type SharedViewerCrew } from "@/lib/shared-marathon-scope";

export type {
  SharedMarathonCountry,
  SharedMarathonCountryCounts,
  SharedMarathonCountryFilter,
} from "@/lib/shared-marathon-country";

export type SharedMarathonStatus = "open" | "closed" | "cancelled" | "unknown";

export const STANDARD_SHARED_DISTANCES = ["5km", "10km", "half", "full"] as const;

export const SHARED_DISTANCE_FILTERS: Array<{ id: string; label: string }> = [
  { id: "5km", label: "5KM" },
  { id: "10km", label: "10KM" },
  { id: "half", label: "HALF" },
  { id: "full", label: "FULL" },
];

export const SHARED_MARATHON_REGIONS = [
  "전체",
  "서울",
  "경기",
  "인천",
  "강원",
  "충북",
  "충남",
  "대전",
  "세종",
  "전북",
  "전남",
  "광주",
  "경북",
  "대구",
  "경남",
  "부산",
  "울산",
  "제주",
  "해외",
  "기타",
] as const;

export function normalizeSharedDistanceId(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  const key = text.toLowerCase().replace(/\s+/g, "");
  if (key === "5km" || key === "5k") return "5km";
  if (key === "10km" || key === "10k") return "10km";
  if (key === "half" || key === "하프" || key === "하프마라톤") return "half";
  if (key === "full" || key === "풀" || key === "풀마라톤") return "full";
  if (key === "풀코스") return "full";
  if (key === "하프코스") return "half";
  return text;
}

/** 배열/JSON/문자열 → 정규화된 종목 목록 (표준 4종목 먼저, 그 외 거리·종목은 뒤에 유지) */
export function normalizeSharedDistances(value: unknown): string[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      raw = JSON.parse(trimmed);
    } catch {
      raw = trimmed.split(/[,|/·]+/);
    }
  }
  if (!Array.isArray(raw)) return [];
  const normalized: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    // 참여 스코프 토큰(@crew:<id> · @square)은 종목이 아니다 — 어디서 읽어도 표시·집계에서 빠지게 중앙에서 걷어낸다
    if (isSharedScopeToken(item)) continue;
    const id = normalizeSharedDistanceId(item);
    if (!id || normalized.includes(id)) continue;
    normalized.push(id);
  }
  const standardOrder = STANDARD_SHARED_DISTANCES as readonly string[];
  const standards = standardOrder.filter((id) => normalized.includes(id));
  const extras = normalized.filter((id) => !standardOrder.includes(id));
  return [...standards, ...extras];
}

export function resolveSharedDistanceOptions(distances: unknown): string[] {
  const list = normalizeSharedDistances(distances);
  return list.length > 0 ? list : [...STANDARD_SHARED_DISTANCES];
}

export function formatSharedDistanceLabel(id: string): string {
  switch (id) {
    case "5km":
      return "5KM";
    case "10km":
      return "10KM";
    case "half":
      return "HALF";
    case "full":
      return "FULL";
    default:
      return id;
  }
}

export function formatSharedDistancesLabel(distances: string[]): string {
  return distances.map(formatSharedDistanceLabel).join(" · ");
}

export function sharedMarathonStatusLabel(status: string | null | undefined, locale: string = "ko"): string {
  if (locale === "en") {
    switch (status) {
      case "open":
        return "Open";
      case "closed":
        return "Closed";
      case "cancelled":
        return "Canceled";
      default:
        return "Check date";
    }
  }
  switch (status) {
    case "open":
      return "접수중";
    case "closed":
      return "접수마감";
    case "cancelled":
      return "대회취소";
    default:
      return "일정확인";
  }
}

export function sharedMarathonStatusClass(status: string | null | undefined): string {
  switch (status) {
    case "open":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "closed":
      return "border-slate-200 bg-slate-100 text-slate-500";
    case "cancelled":
      return "border-red-200 bg-red-50 text-red-600";
    default:
      return "border-amber-200 bg-amber-50 text-amber-700";
  }
}

export function formatSharedMarathonDateLabel(eventDate: string): string {
  const raw = eventDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return eventDate;
  const [, mm, dd] = raw.split("-");
  return `${mm}/${dd}`;
}

export function sharedMarathonWeekdayLabel(eventDate: string): string {
  const raw = eventDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const [y, m, d] = raw.split("-").map(Number);
  return ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
}

export function formatSharedMarathonDayLabel(
  eventDate: string,
  todayKey: string = todayKstDateKey(),
): { day_label: string; days_until: number } {
  const raw = eventDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { day_label: "—", days_until: 0 };
  const daysUntil = diffDateKeys(todayKey, raw);
  if (daysUntil === 0) return { day_label: "D-Day", days_until: 0 };
  if (daysUntil > 0) return { day_label: `D-${daysUntil}`, days_until: daysUntil };
  return { day_label: `D+${Math.abs(daysUntil)}`, days_until: daysUntil };
}

export function resolveSharedMarathonHref(url: string | null | undefined): string | null {
  const trimmed = url?.trim() ?? "";
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export type SharedMarathonSignupView = {
  member_id: string;
  member_name: string;
  /** 이 참여가 속한 스코프(크루) id — null 이면 광장(무소속) 참여 */
  crew_id: string | null;
  crew_name: string | null;
  crew_color: string | null;
  signed_at: string;
  distances: string[];
};

/** 스코프 필터 판정용 내부 행 — 화면에 내보내지 않는다 */
export type SharedMarathonScopedSignup = SharedMarathonSignupView & { scope_crew_id: string | null };

export type SharedMarathonEventView = {
  id: string;
  source_key: string | null;
  title: string;
  event_date: string;
  event_date_label: string;
  weekday_label: string;
  day_label: string;
  days_until: number;
  is_past: boolean;
  /** 🌏 지역(지구본) 필터용 국가 코드 — 070 미적용 DB 행은 "KR"(레거시) */
  country: SharedMarathonCountry;
  /** 접수·일정 출처 플랫폼 표시명(예: Race Roster · JustRunLah Connect · Howei) — 없으면 null */
  source_platform: string | null;
  /** DB 행이 아니라 lib/global-race-sources.ts 정적 시드로 표시되는 대회인지(참여 신청·알림 대상 아님) */
  is_seed: boolean;
  region: string;
  location_label: string;
  registration_url: string | null;
  registration_href: string | null;
  registration_info_href: string | null;
  registration_end_date: string | null;
  registration_period: string | null;
  distances: string[];
  status: SharedMarathonStatus;
  organizer: string | null;
  notes: string;
  is_crew_pinned: boolean;
  signup_count: number;
  signups: SharedMarathonSignupView[];
  is_signed_up: boolean;
  my_distances: string[];
  /** 내 참여(있다면)의 스코프 크루 id — null 이면 광장(무소속) 참여 */
  my_signup_scope_crew_id: string | null;
  /** 내 참여의 스코프 크루 이름 — 없으면 null(무소속이면 UI 가 '광장(무소속)'으로 표시) */
  my_signup_scope_crew_name: string | null;
  /** 지금 보는 범위 밖에 내 참여가 이미 있을 때 그 스코프 이름(다른 크루/광장) — 없으면 null */
  my_other_scope_crew_name: string | null;
  /** 🔔 접수 알림 구독 여부 (접수 시작 D-1/당일 + 신청 대회 D-7/D-1 알림) */
  is_alert_subscribed: boolean;
};

export type SharedMarathonBundle = {
  mode: "lounge" | "crew";
  crewId: string | null;
  crewName: string | null;
  crewColor: string | null;
  viewerMemberId: string | null;
  viewerName: string | null;
  viewerCrewId: string | null;
  viewerCrewName: string | null;
  /** 로그인 회원의 승인 크루 목록(주 크루 우선) — 광장 참여 시 크루 선택·스코프 표시에 사용 */
  viewerCrews: SharedViewerCrew[];
  /** 지금 보고 있는 참여 명단 스코프 구분 — crew(크루방) · lounge(광장) · guest(비로그인) */
  viewerScopeKind: SharedScopeViewer["kind"];
  /** 참여 명단·카운트를 볼 수 있는지(비로그인은 false → 명단 비노출) */
  canViewSignups: boolean;
  isLoggedIn: boolean;
  canPinCrew: boolean;
  events: SharedMarathonEventView[];
  lastSyncedAt: string | null;
  todayKey: string;
};

export function compareSharedMarathonEvents(
  a: Pick<SharedMarathonEventView, "is_crew_pinned" | "event_date" | "is_past" | "title" | "status">,
  b: Pick<SharedMarathonEventView, "is_crew_pinned" | "event_date" | "is_past" | "title" | "status">,
): number {
  if (Boolean(a.is_crew_pinned) !== Boolean(b.is_crew_pinned)) return a.is_crew_pinned ? -1 : 1;
  if (Boolean(a.is_past) !== Boolean(b.is_past)) return a.is_past ? 1 : -1;
  if (a.is_past && b.is_past) {
    const recent = b.event_date.localeCompare(a.event_date);
    if (recent !== 0) return recent;
  } else {
    const byDate = a.event_date.localeCompare(b.event_date);
    if (byDate !== 0) return byDate;
  }
  return a.title.localeCompare(b.title, "ko");
}
