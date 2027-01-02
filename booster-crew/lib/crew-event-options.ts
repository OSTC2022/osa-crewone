/**
 * 크루원(CrewOne) — 크루 캘린더 일정별 "참여 옵션"(참여 버튼 · 투표) 공용 순수 로직
 *
 *  · 일정(crew_events)마다 ① 참여 버튼(RSVP 스위치)을 보여 줄지 ② 메뉴 투표를 붙일지 정한다
 *  · 새 DB 컬럼/테이블 없이 crews.card_customization JSONB 의 `calendarEventOptions` 에 저장한다
 *      { "<eventId>": { rsvp: boolean, pollId?: "<crew_votes.id>" } }
 *    - 참여 버튼은 저장된 값이 없으면 기존 유형 규칙을 따른다
 *        정기런(is_regular_run) · 번개 = 기본 ON, 그 밖(정모·훈련·대회·기타) = 기본 OFF
 *    - 투표 자체(질문·선택지·응답)는 기존 크루 투표 테이블(crew_votes / crew_vote_options / crew_vote_responses)과
 *      기존 API(/api/crew/votes ...)를 그대로 재사용하고, 일정↔투표 연결만 여기에 둔다
 *  · card_customization 을 통째로 다시 쓰는 곳(card-style · dday · events)은 이 필드를 보존해야 한다
 */
import { parseCrewVoteInput } from "@/lib/crew-votes";

export const CREW_EVENT_OPTIONS_KEY = "calendarEventOptions";

export type CrewEventOptionSetting = {
  /** 일정 카드에 참여 스위치(참여 버튼)를 보여 줄지 */
  rsvp: boolean;
  /** 연결된 크루 투표(crew_votes.id) — 없으면 투표 없음 */
  pollId?: string;
};

export type CrewEventOptionsMap = Record<string, CrewEventOptionSetting>;

/** 저장된 옵션 값(JSON)을 안전하게 정규화 — 깨진 값·모르는 필드는 버린다 */
export function parseCrewEventOptionsMap(raw: unknown): CrewEventOptionsMap {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  const rec = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  if (!rec) return {};
  const rawMap = rec[CREW_EVENT_OPTIONS_KEY];
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) return {};
  const out: CrewEventOptionsMap = {};
  for (const [eventId, rawOpt] of Object.entries(rawMap as Record<string, unknown>)) {
    const id = eventId.trim();
    if (!id) continue;
    if (!rawOpt || typeof rawOpt !== "object" || Array.isArray(rawOpt)) continue;
    const opt = rawOpt as Record<string, unknown>;
    if (typeof opt.rsvp !== "boolean") continue;
    const rawPollId = typeof opt.pollId === "string" ? opt.pollId.trim() : "";
    out[id] = rawPollId ? { rsvp: opt.rsvp, pollId: rawPollId } : { rsvp: opt.rsvp };
  }
  return out;
}

/** crews.card_customization 원본(JSONB)에 일정 참여 옵션만 갈아 끼운 새 객체 — 다른 키는 그대로 보존 */
export function withCrewEventOptions(rawCustomization: unknown, map: CrewEventOptionsMap): Record<string, unknown> {
  let base: Record<string, unknown> = {};
  if (rawCustomization && typeof rawCustomization === "object" && !Array.isArray(rawCustomization)) {
    base = { ...(rawCustomization as Record<string, unknown>) };
  } else if (typeof rawCustomization === "string") {
    try {
      const parsed = JSON.parse(rawCustomization);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) base = { ...(parsed as Record<string, unknown>) };
    } catch {
      base = {};
    }
  }
  if (Object.keys(map).length > 0) base[CREW_EVENT_OPTIONS_KEY] = map;
  else delete base[CREW_EVENT_OPTIONS_KEY];
  return base;
}

/** 기존 유형 규칙 — 정기런·번개는 참여 버튼 기본 ON, 정모·훈련·대회·기타(공지)는 기본 OFF */
export function defaultEventRsvpEnabled(eventType: string | null | undefined, isRegularRun: boolean): boolean {
  if (isRegularRun) return true;
  return eventType === "번개";
}

/** 이 일정에 참여 버튼을 보여 줄지 — 저장된 값이 있으면 그 값, 없으면 유형 기본값 */
export function resolveEventRsvpEnabled(
  map: CrewEventOptionsMap,
  eventId: string,
  eventType: string | null | undefined,
  isRegularRun: boolean,
): boolean {
  const stored = map[eventId];
  if (stored && typeof stored.rsvp === "boolean") return stored.rsvp;
  return defaultEventRsvpEnabled(eventType, isRegularRun);
}

/** 이 일정에 연결된 투표 id — 없으면 null */
export function resolveEventPollId(map: CrewEventOptionsMap, eventId: string): string | null {
  return map[eventId]?.pollId ?? null;
}

/** 옵션 맵에 일정 하나의 설정을 갈아 끼운 새 맵 — option 이 null 이면 그 일정 항목을 지운다 */
export function setEventOption(
  map: CrewEventOptionsMap,
  eventId: string,
  option: CrewEventOptionSetting | null,
): CrewEventOptionsMap {
  const next: CrewEventOptionsMap = { ...map };
  if (option) next[eventId] = option.pollId ? { rsvp: option.rsvp, pollId: option.pollId } : { rsvp: option.rsvp };
  else delete next[eventId];
  return next;
}

/** 삭제된 투표 id 를 가리키는 연결을 모두 끊은 새 맵 (일정의 참여 버튼 설정은 유지) */
export function detachPollFromOptions(map: CrewEventOptionsMap, pollId: string): CrewEventOptionsMap {
  const next: CrewEventOptionsMap = {};
  for (const [eventId, opt] of Object.entries(map)) {
    if (opt.pollId === pollId) next[eventId] = { rsvp: opt.rsvp };
    else next[eventId] = opt.pollId ? { rsvp: opt.rsvp, pollId: opt.pollId } : { rsvp: opt.rsvp };
  }
  return next;
}

/**
 * 일정 폼의 "투표 만들기" 입력값 검증 — 기존 parseCrewVoteInput(질문 1~120자 · 선택지 2~10개 중복 불가) 재사용
 *  · 제목을 비우면 일정 제목을 투표 제목으로 쓴다
 */
export function parseEventPollInput(
  raw: unknown,
  fallbackTitle: string,
): { ok: true; value: { title: string; options: string[] } } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "투표 내용을 확인해 주세요." };
  }
  const rec = raw as Record<string, unknown>;
  const rawTitle = typeof rec.title === "string" ? rec.title.trim() : "";
  const title = rawTitle || fallbackTitle.trim();
  if (!title) return { ok: false, error: "투표 제목을 입력해 주세요." };
  const parsed = parseCrewVoteInput({ title, options: rec.options, allowMultiple: false });
  if (!parsed.ok) return parsed;
  return { ok: true, value: { title: parsed.value.title, options: parsed.value.options } };
}
