import { localizeProvince } from "@/lib/i18n/labels";
import { diffDateKeys, formatKoreanDate } from "@/lib/kst";
import { formatRecordTime, officialDistanceLabel } from "@/lib/official-records";
import { isSharedScopeToken } from "@/lib/shared-marathon-scope";

/**
 * /home 카드 아래 "최근 참가 대회 · 시즌" 바 + 상세 모달용 데이터 모델/판별.
 *
 *  · 크루대항전(crew_battle) : 로열 블루/스카이 그라데이션
 *  · 메이저 대회(major)      : 골드/앰버 그라데이션 — 서울마라톤·동아·JTBC·춘천·중앙 + 세계 6대 메이저 등
 *  · 일반 대회(regular)      : 에메랄드/틸 그라데이션
 *  · manual override: crew_shared_marathons.custom_labels 배열에 "메이저"/"major"/"일반"/"regular"/"크루대항전" 이 있으면 우선 적용
 */

export type HomeRaceKind = "crew_battle" | "major" | "regular";

export type HomeRaceItem = {
  id: string;
  kind: HomeRaceKind;
  kindLabel: string;
  icon: string;
  title: string;
  /** 바에 표시하는 짧은 날짜 (예: 2026.10.05 · 12.01 ~ 12.21) */
  dateLabel: string;
  /** 바 우측 상태 뱃지 (최종 1위 · D-12 · 완주 · 공식 인증 등) */
  statusLabel: string;
  /** 바 아래/모달의 한 줄 요약 */
  subtitle: string;
  /** 모달 상세 */
  eventDateLabel: string | null;
  location: string | null;
  region: string | null;
  distances: string[];
  myResult: string | null;
  official: boolean;
  linkUrl: string | null;
  linkLabel: string | null;
  href: string | null;
  hrefLabel: string | null;
  notes: string | null;
  organizer: string | null;
};

const MAJOR_KEYWORDS = [
  // 국내 메이저
  "서울마라톤",
  "동아마라톤",
  "동아서울마라톤",
  "jtbc",
  "춘천마라톤",
  "중앙마라톤",
  "대구국제마라톤",
  "경주국제마라톤",
  // 세계 6대 메이저
  "보스턴",
  "뉴욕시티마라톤",
  "뉴욕마라톤",
  "시카고마라톤",
  "베를린마라톤",
  "런던마라톤",
  "도쿄마라톤",
  "세계마라톤",
  "월드마라톤",
  "국제마라톤",
];

function normalizeTitle(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\s()·\-_,.]+/g, "");
}

function labelTokens(value: unknown): string[] {
  let raw: unknown = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      raw = value.split(/[,|/·\s]+/);
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => String(v ?? "").trim().toLowerCase()).filter(Boolean);
}

/** 대회 분류 — 수동 라벨 우선, 없으면 대회명 키워드로 자동 판별 */
export function classifyMarathon(title: string, customLabels?: unknown): "major" | "regular" | "crew_battle" {
  const tokens = labelTokens(customLabels);
  if (tokens.some((t) => t === "크루대항전" || t === "crew_battle" || t === "crew-battle" || t === "crew")) {
    return "crew_battle";
  }
  if (tokens.some((t) => t === "메이저" || t === "major")) return "major";
  if (tokens.some((t) => t === "일반" || t === "regular" || t === "normal")) return "regular";

  const norm = normalizeTitle(title);
  if (MAJOR_KEYWORDS.some((k) => norm.includes(normalizeTitle(k)))) return "major";
  return "regular";
}

export function kindLabelOf(kind: HomeRaceKind, locale: string = "ko"): string {
  if (locale === "en") return kind === "crew_battle" ? "Crew Battle" : kind === "major" ? "Major" : "Open race";
  if (kind === "crew_battle") return "크루대항전";
  if (kind === "major") return "메이저";
  return "일반 대회";
}

export function prettyDistance(raw: string): string {
  // 참여 스코프 토큰(@crew:<id> · @square)은 종목이 아니다
  if (isSharedScopeToken(raw)) return "";
  const t = String(raw ?? "").trim();
  const l = t.toLowerCase();
  if (["full", "풀", "풀마라톤", "42km", "42.195km", "42k"].includes(l)) return "Full";
  if (["half", "하프", "하프마라톤", "21km", "21.0975km", "21k"].includes(l)) return "Half";
  if (["10km", "10k"].includes(l)) return "10K";
  if (["5km", "5k"].includes(l)) return "5K";
  return t;
}

function shortDate(key: string | null | undefined, locale: string = "ko"): string {
  const k = String(key ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(k) ? k.replace(/-/g, ".") : locale === "en" ? "Date TBD" : "날짜 미정";
}

export type HomeRaceSeasonSource = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  phase: "scheduled" | "active" | "ended";
  ddayLabel: string;
  rankLabel: string;
  seasonCrewCount: number;
  mySeasonRank: number | null;
};

export type HomeRaceSignupSource = {
  eventId: string;
  distances: string[] | null;
  event: {
    id: string;
    title: string;
    event_date: string | null;
    location_label: string | null;
    region: string | null;
    distances: string[] | null;
    status: string | null;
    detail_url: string | null;
    homepage_url: string | null;
    registration_url: string | null;
    notes: string | null;
    custom_labels: unknown;
    is_hidden?: boolean | null;
  } | null;
};

export type HomeRaceOfficialSource = {
  id: string;
  distance: string;
  record_seconds: number | string;
  race_name: string;
  race_date: string | null;
  proof_url: string | null;
};

/** /home "최근 참가 대회 · 시즌" 목록 생성 — 최대 maxItems개(기본 5), 크루대항전이 맨 위 */
export function buildHomeRaces(input: {
  today: string;
  season: HomeRaceSeasonSource | null;
  signups: HomeRaceSignupSource[];
  officialRecords: HomeRaceOfficialSource[];
  maxItems?: number;
  locale?: string;
}): HomeRaceItem[] {
  const { today, season, signups, officialRecords } = input;
  const en = input.locale === "en";
  const maxItems = input.maxItems ?? 5;
  const items: HomeRaceItem[] = [];

  if (season) {
    const barDate = `${shortDate(season.startDate, en ? "en" : "ko")} ~ ${shortDate(season.endDate, en ? "en" : "ko")}`;
    items.push({
      id: `season-${season.id}`,
      kind: "crew_battle",
      kindLabel: kindLabelOf("crew_battle", en ? "en" : "ko"),
      icon: "🏆",
      title: season.name,
      dateLabel: barDate,
      statusLabel: season.ddayLabel || (en ? (season.phase === "ended" ? "Ended" : "In progress") : season.phase === "ended" ? "종료" : "진행 중"),
      subtitle: season.rankLabel,
      eventDateLabel: `${formatKoreanDate(season.startDate, en ? "en" : "ko")} ~ ${formatKoreanDate(season.endDate, en ? "en" : "ko")}`,
      location: null,
      region: null,
      distances: [],
      myResult: season.rankLabel,
      official: true,
      linkUrl: null,
      linkLabel: null,
      href: "/board",
      hrefLabel: en ? "View Crew Battle board →" : "크루대항전 보드 보기 →",
      notes: season.seasonCrewCount > 0 ? (en ? `${season.seasonCrewCount} crews competing` : `참전 크루 ${season.seasonCrewCount}개 크루`) : null,
      organizer: en ? "CrewOne" : "크루원",
    });
  }

  const usedOfficialIds = new Set<string>();
  const findOfficial = (raceName: string) => {
    const n = normalizeTitle(raceName);
    if (!n) return null;
    return (
      officialRecords.find((o) => {
        const on = normalizeTitle(o.race_name);
        return on && (on === n || on.includes(n) || n.includes(on));
      }) ?? null
    );
  };

  const raceItems: { item: HomeRaceItem; dateKey: string; isPast: boolean }[] = [];

  for (const s of signups) {
    const ev = s.event;
    if (!ev || ev.is_hidden) continue;
    if ((ev.status ?? "").toLowerCase() === "cancelled") continue;
    const dateKey = String(ev.event_date ?? "").slice(0, 10);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
    const diff = validDate ? diffDateKeys(today, dateKey) : null;
    const isPast = diff !== null && diff < 0;
    const dday = diff === null ? null : diff === 0 ? "D-DAY" : diff > 0 ? `D-${diff}` : null;
    const official = findOfficial(ev.title);
    if (official) usedOfficialIds.add(official.id);
    const rawDistances = (s.distances && s.distances.length > 0 ? s.distances : ev.distances) ?? [];
    const distances = rawDistances.map(prettyDistance).filter(Boolean);
    const myResult = official
      ? `${officialDistanceLabel(official.distance)} ${formatRecordTime(Number(official.record_seconds))}`
      : null;
    const kind = classifyMarathon(ev.title, ev.custom_labels);
    const linkUrl = ev.detail_url?.trim() || ev.homepage_url?.trim() || ev.registration_url?.trim() || null;
    raceItems.push({
      dateKey: validDate ? dateKey : "9999-12-31",
      isPast,
      item: {
        id: `event-${ev.id}`,
        kind,
        kindLabel: kindLabelOf(kind, en ? "en" : "ko"),
        icon: kind === "major" ? "👑" : "🏃",
        title: ev.title,
        dateLabel: shortDate(dateKey, en ? "en" : "ko"),
        statusLabel: isPast
          ? en ? (official ? "Finished" : "Past race") : official ? "완주" : "지난 대회"
          : (dday ?? (en ? "Registered" : "참가 신청")),
        subtitle:
          [distances.join(" · "), ev.region ? `📍 ${en ? localizeProvince(ev.region, "en") : ev.region}` : ""].filter(Boolean).join(" · ") ||
          (en ? (isPast ? "Joined" : "Registered") : isPast ? "참가" : "참가 신청"),
        eventDateLabel: validDate ? formatKoreanDate(dateKey, en ? "en" : "ko") : en ? "Date TBD" : "날짜 미정",
        location: ev.location_label ?? null,
        region: ev.region ?? null,
        distances,
        myResult,
        official: Boolean(official),
        linkUrl: /^https?:\/\//i.test(linkUrl ?? "") ? linkUrl : linkUrl ? `https://${linkUrl}` : null,
        linkLabel: en ? "Race info ↗" : "대회 정보 보기 ↗",
        href: "/lounge?tab=marathon",
        hrefLabel: en ? "View race calendar →" : "광장 대회 일정 보기 →",
        notes: ev.notes ?? null,
        organizer: null,
      },
    });
  }

  // 참여 신청 대회에는 없지만 공식 인증 기록이 따로 있는 대회
  for (const r of officialRecords) {
    if (usedOfficialIds.has(r.id)) continue;
    const dateKey = String(r.race_date ?? "").slice(0, 10);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
    const diff = validDate ? diffDateKeys(today, dateKey) : null;
    const isPast = diff === null ? true : diff < 0;
    const kind = classifyMarathon(r.race_name);
    const result = `${officialDistanceLabel(r.distance)} ${formatRecordTime(Number(r.record_seconds))}`;
    const proofUrl = /^https?:\/\//i.test(r.proof_url ?? "") ? r.proof_url : null;
    raceItems.push({
      dateKey: validDate ? dateKey : "0000-01-01",
      isPast,
      item: {
        id: `official-${r.id}`,
        kind,
        kindLabel: kindLabelOf(kind, en ? "en" : "ko"),
        icon: "🏅",
        title: r.race_name,
        dateLabel: shortDate(dateKey, en ? "en" : "ko"),
        statusLabel: en ? "Official" : "공식 인증",
        subtitle: result,
        eventDateLabel: validDate ? formatKoreanDate(dateKey, en ? "en" : "ko") : en ? "Date TBD" : "날짜 미정",
        location: null,
        region: null,
        distances: [officialDistanceLabel(r.distance)],
        myResult: result,
        official: true,
        linkUrl: proofUrl,
        linkLabel: en ? "View proof ↗" : "기록 증빙 보기 ↗",
        href: "/ranking",
        hrefLabel: en ? "View official ranking →" : "공식기록 랭킹 보기 →",
        notes: null,
        organizer: null,
      },
    });
  }

  // 다가오는 대회(가까운 순) → 지난 대회(최근 순)
  const upcoming = raceItems
    .filter((x) => !x.isPast)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const past = raceItems.filter((x) => x.isPast).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  for (const x of [...upcoming, ...past]) {
    if (items.length >= maxItems) break;
    items.push(x.item);
  }
  return items.slice(0, maxItems);
}
