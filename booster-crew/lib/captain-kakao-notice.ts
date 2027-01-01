/**
 * 크루원(CrewOne) — 크루장 '첫 3초 카톡 공지' CTA 공용 순수 모듈
 *
 *  · 크루방 첫 화면 상단(크루장·운영진 전용)에서 1탭으로
 *    "공개 캘린더 공유 ON → 이번 주 정기런 카톡 공지 문구·링크 복사"까지 끝낸다.
 *  · 여기에는 DB·next import 없이 순수 함수만 둔다 (클라이언트 컴포넌트 · 서버 로더 · 단위 테스트가 함께 쓴다).
 *      - pickCaptainNoticeRun(month) : 크루 캘린더 월 데이터에서 '다음 정기런·일정' 1건 고르기
 *        (크루방 캘린더 [💬 카톡 공유] · 공개 캘린더 /cal/{token} 와 같은 규칙 — 문구가 달라지지 않는다)
 *      - CAPTAIN_NOTICE_TEXT / captainNoticeText(locale) : CTA·토스트 문구 ko/en
 *        (추후 lib/i18n/messages.ts 네임스페이스로 정렬할 때를 위해 한곳에 모아 둔다)
 */
import { pickNextEntryRun, type EntryRunInfo } from "@/lib/kakao-entry";

/* ─────────────────────────── 다음 정기런·일정 고르기 ─────────────────────────── */

/** 크루 캘린더 월 데이터 중 고르기에 필요한 최소 모양 (CrewCalendarMonth 를 그대로 넘길 수 있다) */
export type CaptainNoticeMonthLike = {
  todayKey: string;
  regularRuns: ReadonlyArray<{
    dateKey: string;
    time?: string | null;
    location?: string | null;
    summary?: string | null;
    targetDistance?: string | null;
    pace?: string | null;
    guestRsvps?: readonly unknown[] | null;
  }>;
  events: ReadonlyArray<{
    dateKey: string;
    startTime?: string | null;
    location?: string | null;
    title?: string | null;
    eventType?: string | null;
    isRegularRun?: boolean | null;
    guestRsvps?: readonly unknown[] | null;
  }>;
};

/**
 * [💬 카톡 공지] 문구용 — 이 달 데이터에서 '다음 정기런·일정' 1건과 지금 공개 참여 체크 인원을 고른다.
 *  · 정기런이 우선(훈련표 정기런 행 + 정기런 일정) · 이 달에 남은 정기런이 없으면 다음 일정으로
 *  · 인원은 공개 캘린더(/cal) 참여 체크와 같은 수(guestRsvps = crew_event_rsvps 행 수)
 */
export function pickCaptainNoticeRun(month: CaptainNoticeMonthLike): EntryRunInfo | null {
  const regularCandidates: Array<EntryRunInfo & { dateKey: string }> = [];
  for (const run of month.regularRuns) {
    regularCandidates.push({
      dateKey: run.dateKey,
      startTime: run.time ?? null,
      location: run.location ?? null,
      title: (run.summary ?? "").trim() || "정기런",
      distance: run.targetDistance ?? null,
      pace: run.pace ?? null,
      attendeeCount: run.guestRsvps?.length ?? 0,
      isRegularRun: true,
    });
  }
  for (const ev of month.events) {
    if (!ev.isRegularRun) continue;
    regularCandidates.push({
      dateKey: ev.dateKey,
      startTime: ev.startTime ?? null,
      location: ev.location ?? null,
      title: ev.title ?? null,
      attendeeCount: ev.guestRsvps?.length ?? 0,
      isRegularRun: true,
    });
  }
  const nextRegular = pickNextEntryRun(regularCandidates, month.todayKey);
  if (nextRegular) return nextRegular;
  const eventCandidates: Array<EntryRunInfo & { dateKey: string }> = month.events.map((ev) => ({
    dateKey: ev.dateKey,
    startTime: ev.startTime ?? null,
    location: ev.location ?? null,
    title: ev.title ?? null,
    eventType: ev.eventType ?? null,
    attendeeCount: ev.guestRsvps?.length ?? 0,
    isRegularRun: false,
  }));
  return pickNextEntryRun(eventCandidates, month.todayKey);
}

/* ─────────────────────────── CTA · 토스트 문구 (ko/en) ─────────────────────────── */

export type CaptainNoticeLocale = "ko" | "en";

/**
 * 크루방 첫 화면 상단 크루장 CTA 문구.
 *  · `\n` 은 토스트에서 실제 줄바꿈으로 보인다(whitespace-pre-line · break-keep).
 *  · 문구를 바꿀 때는 이 객체만 고치면 컴포넌트·단위 테스트가 함께 따라간다.
 */
export type CaptainNoticeText = {
  /** 작은 상단 배지 */
  badge: string;
  /** 카드 제목 */
  title: string;
  /** 카드 보조 설명 (1줄) */
  subtitle: string;
  /** 공개 공유 OFF 상태 — 1탭 버튼 */
  buttonOff: string;
  /** 공개 공유 ON 상태 — 왼쪽 상태 라벨 */
  onLabel: string;
  /** 공개 공유 ON 상태 — 가벼운 복사 버튼 */
  copyBtn: string;
  /** 첫 1탭 성공 토스트: 공유 ON + 복사 완료 */
  enabledAndCopied: string;
  /** 이미 켜진 상태에서 복사 성공 토스트 */
  copied: string;
  /** 공개 공유를 켜지 못했을 때 오류 토스트 */
  shareFailed: string;
  /** 클립보드·공유 시트가 모두 막혔을 때 오류 토스트 (뒤에 링크가 붙는다) */
  copyFailed: string;
};

export const CAPTAIN_NOTICE_TEXT: Record<CaptainNoticeLocale, CaptainNoticeText> = {
  ko: {
    badge: "💬 크루장 1탭 공지",
    title: "이번 주 정기런 카톡 공지",
    subtitle: "누르면 공개 캘린더가 켜지고 안내 문구·링크가 복사돼요",
    buttonOff: "💬 이번 주 정기런 카톡 공지",
    onLabel: "공개 캘린더 켜짐",
    copyBtn: "💬 카톡 공지 복사",
    enabledAndCopied: "✅ 공개 캘린더 ON · 카톡 공지 복사 완료\n카톡방에 붙여넣기만 하면 돼요",
    copied: "✅ 카톡 공지 복사 완료\n카톡방에 붙여넣기만 하면 돼요",
    shareFailed: "공개 공유를 켜지 못했어요 · 잠시 후 다시 시도해 주세요",
    copyFailed: "복사가 막혔어요 · 주소를 길게 눌러 복사해 주세요",
  },
  en: {
    badge: "💬 Captain one-tap notice",
    title: "Kakao notice for this week's run",
    subtitle: "One tap turns on the public calendar and copies the notice and link",
    buttonOff: "💬 Kakao notice for this week's run",
    onLabel: "Public calendar on",
    copyBtn: "💬 Copy Kakao notice",
    enabledAndCopied: "✅ Public calendar ON · Kakao notice copied\nJust paste it in your Kakao chat",
    copied: "✅ Kakao notice copied\nJust paste it in your Kakao chat",
    shareFailed: "Couldn't turn on public sharing · Please try again in a moment",
    copyFailed: "Copy was blocked · Long-press the link to copy it",
  },
};

export function captainNoticeText(locale: CaptainNoticeLocale | string | null | undefined): CaptainNoticeText {
  return locale === "en" ? CAPTAIN_NOTICE_TEXT.en : CAPTAIN_NOTICE_TEXT.ko;
}
