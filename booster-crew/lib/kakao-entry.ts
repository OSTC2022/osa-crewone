/**
 * 크루원(CrewOne) — 카톡 1탭 진입용 '다음 정기런 · 참석 현황' 공유 문구 / OG 메타 빌더 (순수 모듈)
 *
 *  · 크루장이 카톡방에 링크 하나를 던졌을 때 크루원이 1탭으로 열어 참석까지 끝내도록,
 *    "다음 정기런 일시 · 장소 · 거리/페이스 · 지금 N명 참석 중 · 1탭 링크"를 실제 데이터로 만든다.
 *  · 클라이언트(공개 캘린더 히어로 · 크루방 캘린더 [💬 카톡 공유] 버튼) · 서버(generateMetadata) · 단위 테스트가 함께 쓴다.
 *  · DB · next import 없음 — 날짜 계산만 @/lib/kst 의 순수 함수를 쓴다.
 *  · 문구는 ko/en 두 벌 — 방문자의 국가 쿠키 언어(locale)에 맞춰 고른다.
 *    (팀 i18n Batch 4 이후 lib/i18n/messages.ts 로 옮길 후보 — 이 모듈의 ENTRY_TEXT 참고)
 */
import { diffDateKeys, isDateKey, weekdayOfDateKey } from "@/lib/kst";

export type EntryLocale = "ko" | "en";

/** 다음 정기런·일정 1건 — 공개 캘린더 참여 체크 항목 · 크루방 캘린더 월 데이터 어디서든 이 모양으로 맞춰 넘긴다 */
export type EntryRunInfo = {
  /** 정기런 이름 · 일정 제목 (예: "정기런" · "10km LSD" · "주말 정모") */
  title?: string | null;
  /** YYYY-MM-DD */
  dateKey?: string | null;
  /** "07:00" · "19:00,21:00" */
  startTime?: string | null;
  location?: string | null;
  /** 목표 거리 (예: "10km") */
  distance?: string | null;
  /** 목표 페이스 (예: "5'30\"/km") */
  pace?: string | null;
  /** 지금 참석(참여 체크) 인원 — 0 이거나 없으면 문구에서 생략 */
  attendeeCount?: number | null;
  /** 정기런 여부 — true 면 "정기런" 으로 표기 */
  isRegularRun?: boolean;
  /** 정기런이 아닌 일정의 종류 (정모·번개·훈련·대회·기타) */
  eventType?: string | null;
};

export type EntryShareInput = EntryRunInfo & {
  crewName: string;
  /** 1탭 링크 (공개 캘린더 딥링크) */
  url: string;
  locale?: EntryLocale | null;
  /** 다음 정기런이 없을 때 대신 보여 줄 크루 정기런 안내 (예: "매주 토요일 07:00") */
  regularRunInfo?: string | null;
};

/** 공개 캘린더 참여 체크 항목(PublicRsvpItem)을 그대로 넘기기 위한 최소 모양 */
export type EntryRsvpLike = {
  occurrenceDate: string;
  title: string;
  eventType?: string | null;
  startTime?: string | null;
  location?: string | null;
  isRegularRun?: boolean;
  count?: number;
  distance?: string | null;
  pace?: string | null;
};

/* ─────────────────────────── 날짜·인원 표기 ─────────────────────────── */

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;
const WEEKDAY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function normalizeLocale(locale: EntryLocale | string | null | undefined): EntryLocale {
  return locale === "en" ? "en" : "ko";
}

/** YYYY-MM-DD → "1월 2일 (토)" / "Jan 2 (Sat)" — 잘못된 값이면 "" */
export function entryDateLabel(dateKey: string | null | undefined, locale: EntryLocale | string | null = "ko"): string {
  if (!isDateKey(dateKey ?? "")) return "";
  const key = dateKey as string;
  const [, m, d] = key.split("-").map(Number);
  const wd = weekdayOfDateKey(key);
  if (normalizeLocale(locale) === "en") return `${MONTH_EN[m - 1]} ${d} (${WEEKDAY_EN[wd]})`;
  return `${m}월 ${d}일 (${WEEKDAY_KO[wd]})`;
}

/** 오늘·내일·D-n 배지 문구 — 오늘 이전이거나 일주일 넘게 남았으면 null */
export function entryRelativeDay(
  dateKey: string | null | undefined,
  todayKey: string | null | undefined,
  locale: EntryLocale | string | null = "ko",
): string | null {
  if (!isDateKey(dateKey ?? "") || !isDateKey(todayKey ?? "")) return null;
  const diff = diffDateKeys(todayKey as string, dateKey as string);
  const loc = normalizeLocale(locale);
  if (diff === 0) return loc === "en" ? "Today" : "오늘";
  if (diff === 1) return loc === "en" ? "Tomorrow" : "내일";
  if (diff > 1 && diff <= 6) return `D-${diff}`;
  return null;
}

/** "1월 2일 (토) 07:00" — 시간이 없으면 날짜만, 날짜가 없으면 "" */
export function formatEntryWhen(
  info: Pick<EntryRunInfo, "dateKey" | "startTime">,
  locale: EntryLocale | string | null = "ko",
): string {
  const date = entryDateLabel(info.dateKey, locale);
  if (!date) return "";
  const time = clean(info.startTime);
  return time ? `${date} ${time}` : date;
}

/** "10km · 5'30\"/km" — 거리·페이스 목표 (없으면 "") */
export function formatEntryTarget(info: Pick<EntryRunInfo, "distance" | "pace">): string {
  const distance = clean(info.distance);
  const pace = clean(info.pace);
  if (distance && pace) return `${distance} · ${pace}`;
  return distance || pace || "";
}

function normalizeCount(count: number | null | undefined): number {
  if (typeof count !== "number" || !Number.isFinite(count)) return 0;
  return Math.max(0, Math.floor(count));
}

/** "🙋 지금 12명 참석 중" / "🙋 12 going now" — 0명이면 null (문구에서 생략) */
export function formatEntryAttendees(
  count: number | null | undefined,
  locale: EntryLocale | string | null = "ko",
): string | null {
  const n = normalizeCount(count);
  if (n <= 0) return null;
  return normalizeLocale(locale) === "en" ? `🙋 ${n} going now` : `🙋 지금 ${n}명 참석 중`;
}

/** 참석자 닉네임 미리보기 — "김러너, 박러너 외 10명" (3명까지 이름, 나머지는 외 N명) */
export function formatEntryRosterPreview(
  nicknames: readonly string[],
  locale: EntryLocale | string | null = "ko",
  maxNames = 3,
): string {
  const names = nicknames.map((n) => clean(n)).filter(Boolean);
  if (names.length === 0) return "";
  const shown = names.slice(0, Math.max(1, maxNames));
  const more = names.length - shown.length;
  if (more <= 0) return shown.join(", ");
  return normalizeLocale(locale) === "en" ? `${shown.join(", ")} +${more}` : `${shown.join(", ")} 외 ${more}명`;
}

/* ─────────────────────────── 다음 정기런 고르기 ─────────────────────────── */

/**
 * 다음 정기런·일정 1건 고르기 — 오늘(todayKey) 이후 항목 중 날짜 → 시간 → 정기런 우선 순.
 *  · 날짜가 없거나 오늘 이전인 항목은 뺀다. 남는 게 없으면 null.
 */
export function pickNextEntryRun<T extends EntryRunInfo & { dateKey?: string | null }>(
  candidates: readonly T[],
  todayKey: string | null | undefined,
): T | null {
  const today = isDateKey(todayKey ?? "") ? (todayKey as string) : "";
  const upcoming = candidates.filter((c) => {
    const key = c.dateKey ?? "";
    if (!isDateKey(key)) return false;
    return !today || key >= today;
  });
  if (upcoming.length === 0) return null;
  const sorted = [...upcoming].sort((a, b) => {
    const byDate = (a.dateKey as string).localeCompare(b.dateKey as string);
    if (byDate !== 0) return byDate;
    const byTime = clean(a.startTime || "99:99").localeCompare(clean(b.startTime || "99:99"));
    if (byTime !== 0) return byTime;
    return Number(b.isRegularRun === true) - Number(a.isRegularRun === true);
  });
  return sorted[0] ?? null;
}

/** 공개 캘린더 참여 체크 항목 → EntryRunInfo (dateKey = occurrenceDate) */
export function entryRunFromRsvpItem(item: EntryRsvpLike): EntryRunInfo & { dateKey: string } {
  return {
    dateKey: item.occurrenceDate,
    title: item.title,
    eventType: item.eventType ?? null,
    startTime: item.startTime ?? null,
    location: item.location ?? null,
    distance: item.distance ?? null,
    pace: item.pace ?? null,
    attendeeCount: typeof item.count === "number" ? item.count : 0,
    isRegularRun: item.isRegularRun === true,
  };
}

/* ─────────────────────────── 카톡 공유 문구 · OG 메타 ─────────────────────────── */

function isDefaultRegularTitle(title: string, locale: EntryLocale): boolean {
  if (!title) return true;
  return title === "정기런" || (locale === "en" && title.toLowerCase() === "weekly run");
}

/** 공유 문구 첫 줄 제목 — "남문부지런크루 정기런" · "남문부지런크루 · 10km LSD" · "남문부지런크루 · 주말 정모" */
export function buildEntryHeadline(input: Pick<EntryShareInput, "crewName" | "title" | "isRegularRun" | "locale">): string {
  const locale = normalizeLocale(input.locale);
  const crew = clean(input.crewName) || (locale === "en" ? "CrewOne crew" : "크루원");
  const title = clean(input.title);
  if (input.isRegularRun === true) {
    if (isDefaultRegularTitle(title, locale)) return locale === "en" ? `${crew} weekly run` : `${crew} 정기런`;
    return `${crew} · ${title}`;
  }
  if (title) return `${crew} · ${title}`;
  return locale === "en" ? `${crew} crew event` : `${crew} 크루 일정`;
}

/**
 * 카톡방에 그대로 붙여 넣는 공유 문구 (여러 줄).
 *
 *   🏃 남문부지런크루 정기런
 *
 *   📅 1월 2일 (토) 07:00
 *   📍 진해루
 *   🎯 10km · 5'30"/km
 *   🙋 지금 12명 참석 중
 *
 *   👇 링크 누르고 이름만 남기면 참석 체크 완료!
 *   https://crewone.co.kr/cal/...
 */
export function buildKakaoEntryMessage(input: EntryShareInput): string {
  const locale = normalizeLocale(input.locale);
  const lines: string[] = [`🏃 ${buildEntryHeadline(input)}`];

  const when = formatEntryWhen(input, locale);
  if (when) {
    lines.push("");
    lines.push(`📅 ${when}`);
    const location = clean(input.location);
    if (location) lines.push(`📍 ${location}`);
    const target = formatEntryTarget(input);
    if (target) lines.push(`🎯 ${target}`);
    const attendees = formatEntryAttendees(input.attendeeCount, locale);
    if (attendees) lines.push(attendees);
  } else {
    const regularInfo = clean(input.regularRunInfo);
    if (regularInfo) {
      lines.push("");
      lines.push(`🗓 ${regularInfo}`);
    }
  }

  lines.push("");
  lines.push(
    locale === "en"
      ? "👇 Tap the link and leave just your name to RSVP!"
      : "👇 링크 누르고 이름만 남기면 참석 체크 완료!",
  );
  lines.push(clean(input.url));
  return lines.join("\n");
}

/** 카톡 미리보기 제목 — "남문부지런크루 정기런 · 1월 2일 (토) 07:00" */
export function buildEntryOgTitle(input: EntryShareInput): string {
  const locale = normalizeLocale(input.locale);
  const head = buildEntryHeadline(input);
  const when = formatEntryWhen(input, locale);
  return when ? `${head} · ${when}` : head;
}

/**
 * 카톡 미리보기 설명 — "다음 정기런 1월 2일 (토) 07:00 · 진해루 · 지금 12명 참석 중 — 링크 누르고 이름만 남기면 참석 체크"
 *  · 일시·장소·참석 인원이 실제 데이터라 링크를 열기 전에 카톡방에서 바로 현황이 보인다.
 */
export function buildEntryOgDescription(input: EntryShareInput): string {
  const locale = normalizeLocale(input.locale);
  const isRegular = input.isRegularRun === true;
  const when = formatEntryWhen(input, locale);
  const parts: string[] = [];
  if (when) {
    if (locale === "en") parts.push(`${isRegular ? "Next weekly run" : "Next"} ${when}`);
    else parts.push(`${isRegular ? "다음 정기런" : "다음 일정"} ${when}`);
  }
  const location = clean(input.location);
  if (location) parts.push(location);
  const count = normalizeCount(input.attendeeCount);
  if (count > 0) parts.push(locale === "en" ? `${count} going now` : `지금 ${count}명 참석 중`);

  const head = parts.join(" · ");
  const cta =
    locale === "en"
      ? "tap the link and leave your name to RSVP"
      : "로그인 없이 이름만 남기면 참석 체크!";
  if (head) return `${head} — ${cta}`;
  return locale === "en"
    ? `Crew events and weekly runs at a glance — ${cta}`
    : `크루 일정과 정기런을 한눈에 — ${cta}`;
}

/** OG 설명이 너무 길어지지 않도록 다듬기 — 120자 기준, 넘치면 단어 경계에서 자른다 (문장 자체는 120자 미만이 되게 설계) */
export const ENTRY_OG_DESCRIPTION_MAX = 120;
export function clampEntryDescription(text: string, max = ENTRY_OG_DESCRIPTION_MAX): string {
  const value = clean(text);
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1)).replace(/[\s,·—-]+$/, "")}…`;
}

/* ─────────────────────────── UI 문구 (ko/en) ─────────────────────────── */

export type EntryText = {
  today: string;
  tomorrow: string;
  attendees: string;
  attendeesNone: string;
  attendingAs: string;
  attendingNamesMore: string;
  joinCta: string;
  joinedDone: string;
  cancel: string;
  nicknameOnceHint: string;
  changeName: string;
  signupCta: string;
  loginCta: string;
  joinCrewCta: string;
  privacyNote: string;
  moreHeading: string;
  stickyJoin: string;
  stickyJoined: string;
  kakaoShareLabel: string;
  kakaoShareTitle: string;
  kakaoShareCopied: string;
  kakaoShareFailed: string;
  linkFailed: string;
};

export const ENTRY_TEXT: Record<EntryLocale, EntryText> = {
  ko: {
    today: "오늘",
    tomorrow: "내일",
    attendees: "🙋 {count}명 참석 중",
    attendeesNone: "🙋 아직 0명",
    attendingAs: "{name} 님으로 참석",
    attendingNamesMore: "{names} 외 {more}명",
    joinCta: "🙋 참석하기",
    joinedDone: "✅ {name} 님 참석 완료",
    cancel: "취소",
    nicknameOnceHint: "이름(닉네임)은 한 번만 입력하면 다음부터 1탭으로 참석돼요.",
    changeName: "다른 이름으로 참석",
    signupCta: "1초 가입하고 참석 →",
    loginCta: "이미 크루원이신가요? 로그인 →",
    joinCrewCta: "크루 가입 신청 →",
    privacyNote: "로그인 없이 이름만 남기면 참여 체크 완료 · 전화번호 같은 개인정보는 받지 않아요.",
    moreHeading: "이번 주 다른 일정",
    stickyJoin: "🙋 참석하기",
    stickyJoined: "✅ 참석 완료",
    kakaoShareLabel: "💬 카톡 공유",
    kakaoShareTitle: "다음 정기런·참석 현황·링크가 담긴 카톡 공유 문구를 복사 — 카톡방에 그대로 붙여 넣으세요",
    kakaoShareCopied: "카톡 공유 문구를 복사했어요! 카톡방에 그대로 붙여 넣으세요",
    kakaoShareFailed: "공유 문구를 복사하지 못했어요. 잠시 후 다시 시도해 주세요.",
    linkFailed: "링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
  },
  en: {
    today: "Today",
    tomorrow: "Tomorrow",
    attendees: "🙋 {count} going",
    attendeesNone: "🙋 0 going",
    attendingAs: "Going as {name}",
    attendingNamesMore: "{names} +{more}",
    joinCta: "🙋 I'm going",
    joinedDone: "✅ {name}, you're going",
    cancel: "Cancel",
    nicknameOnceHint: "Enter your name once — after that it's one tap.",
    changeName: "Use another name",
    signupCta: "Sign up in 1 second →",
    loginCta: "Already a crew member? Log in →",
    joinCrewCta: "Apply to join →",
    privacyNote: "No login needed — name only, no phone number or personal details.",
    moreHeading: "More this week",
    stickyJoin: "🙋 I'm going",
    stickyJoined: "✅ You're going",
    kakaoShareLabel: "💬 Share to Kakao",
    kakaoShareTitle: "Copy a ready-to-paste Kakao message with the next run, attendee count and link",
    kakaoShareCopied: "Kakao message copied — paste it straight into the chat",
    kakaoShareFailed: "Couldn't copy the share message. Please try again.",
    linkFailed: "Couldn't create the link. Please try again.",
  },
};

export function entryText(locale: EntryLocale | string | null | undefined): EntryText {
  return ENTRY_TEXT[normalizeLocale(locale)];
}
