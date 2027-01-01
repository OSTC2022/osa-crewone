/**
 * 크루방 상단 탭 순서 — 서버 사이드바/크루방/크루 관리 공용
 *  · crews.room_tab_order (jsonb) 에 저장
 *  · 기본값은 월간 랭킹(ranking)이 첫 화면
 *  · 출석은 별도 탭 없이 '멤버(members)' 화면의 날짜 선택기 + 출석 토글로 관리한다
 *    — 예전에 저장된 room_tab_order 에 남은 "attendance" 는 정규화할 때 버린다
 *  · 크루 관리(/crew) 탭은 운영진·크루장에게 항상 우측 끝 고정이므로 순서 배열에 넣지 않는다.
 */
export const ROOM_TAB_KEYS = [
  "ranking",
  "board",
  "training",
  "marathon",
  "calendar",
  "votes",
  "challenge",
  "members",
  "mileage",
] as const;

/**
 * 크루방 상단 탭 1줄/2줄 설정 쿠키 — 서버가 첫 HTML부터 같은 줄 수로 그려야
 * 하이드레이션 직후 1줄→2줄 높이 점프(CLS)가 생기지 않는다. 값은 "2"(2줄) 또는 "1"(1줄).
 */
export const ROOM_TABS_TWO_ROW_COOKIE = "crewone_room_tabs_rows";

export type RoomTabKey = (typeof ROOM_TAB_KEYS)[number];

export const DEFAULT_ROOM_TAB_ORDER: RoomTabKey[] = [
  "ranking",
  "board",
  "training",
  "marathon",
  "calendar",
  "votes",
  "challenge",
  "members",
  "mileage",
];

export function isRoomTabKey(value: unknown): value is RoomTabKey {
  return typeof value === "string" && (ROOM_TAB_KEYS as readonly string[]).includes(value);
}

/**
 * DB·요청의 탭 순서를 항상 7개 탭(중복·누락 정리)의 완전한 배열로 정규화.
 *  · 기존 저장 순서에 attendance 가 없으면(마이그레이션 전 크루 포함) '멤버' 바로 오른쪽에 끼워 넣는다.
 *    — 멤버가 없는 비정상 배열이면 기본 순서 끝에 추가.
 */
export function normalizeRoomTabOrder(raw: unknown): RoomTabKey[] {
  let source: unknown = raw;
  if (typeof raw === "string") {
    try {
      source = JSON.parse(raw);
    } catch {
      source = [];
    }
  }
  const seen = new Set<RoomTabKey>();
  const out: RoomTabKey[] = [];
  if (Array.isArray(source)) {
    for (const item of source) {
      if (!isRoomTabKey(item) || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
  }
  // 누락된 탭 보충: calendar 는 대회 일정 바로 오른쪽에 우선 삽입 (기존 크루도 탭 추가 시 같은 자리)
  if (!seen.has("calendar")) {
    const marathonIdx = out.indexOf("marathon");
    if (marathonIdx >= 0) {
      out.splice(marathonIdx + 1, 0, "calendar");
      seen.add("calendar");
    }
  }
  // 누락된 탭 보충: votes(투표) 는 캘린더 바로 오른쪽에 우선 삽입 (기존 크루도 탭 추가 시 같은 자리)
  if (!seen.has("votes")) {
    const calendarIdx = out.indexOf("calendar");
    if (calendarIdx >= 0) {
      out.splice(calendarIdx + 1, 0, "votes");
      seen.add("votes");
    }
  }
  // 누락된 탭 보충: mileage 는 멤버 바로 오른쪽에 우선 삽입 (기존 크루도 탭 추가 시 같은 자리)
  if (!seen.has("mileage")) {
    const membersIdx = out.indexOf("members");
    if (membersIdx >= 0) {
      out.splice(membersIdx + 1, 0, "mileage");
      seen.add("mileage");
    }
  }
  for (const key of DEFAULT_ROOM_TAB_ORDER) {
    if (!seen.has(key)) out.push(key);
  }
  return out;
}

export function roomTabLabel(key: RoomTabKey, memberCount?: number, locale?: string): string {
  if (locale === "en") {
    const en: Record<RoomTabKey, string> = {
      ranking: "🏅 Crew room",
      board: "💬 Board",
      training: "🏃 Weekly training",
      marathon: "🏆 Races",
      calendar: "📅 Calendar",
      votes: "🗳️ Votes",
      challenge: "🔥 Challenge",
      members:
        memberCount !== undefined ? `👥 Members (${memberCount})` : "👥 Members",
      mileage: "📊 Mileage",
    };
    return en[key];
  }
  switch (key) {
    case "ranking":
      return "🏅 크루방";
    case "board":
      return "💬 게시판";
    case "training":
      return "🏃 주간 훈련표";
    case "marathon":
      return "🏆 대회 일정";
    case "calendar":
      return "📅 캘린더";
    case "votes":
      return "🗳️ 투표";
    case "challenge":
      return "🔥 챌린지";
    case "members":
      return memberCount !== undefined ? `👥 멤버 (${memberCount}명)` : "👥 멤버";
    case "mileage":
      return "📊 마일리지";
  }
}

/**
 * 현재 주소(pathname · ?tab=)에서 활성 탭을 해석한다 — 상단 메뉴바(CrewRoomTabsShell)와
 * 크루방 좌우 스와이프(CrewRoomSwipeArea)가 같은 규칙을 쓰도록 한 곳에 둔다.
 *  · 별도 경로 탭(/training · /marathon · /calendar · /votes · /challenge)은 경로로 판정
 *  · /room 이면 ?tab= (없으면 운영진이 저장한 순서의 맨 앞 탭)
 */
export function resolveActiveRoomTab(
  pathname: string | null | undefined,
  tabParam: string | null | undefined,
  order?: unknown,
): RoomTabKey {
  const p = pathname ?? "";
  if (p.endsWith("/training")) return "training";
  if (p.endsWith("/marathon")) return "marathon";
  if (p.endsWith("/calendar")) return "calendar";
  if (p.endsWith("/votes")) return "votes";
  if (p.endsWith("/challenge")) return "challenge";
  const list = Array.isArray(order) && order.length > 0 ? (order as RoomTabKey[]) : normalizeRoomTabOrder(order);
  return isRoomTabKey(tabParam) ? tabParam : list[0];
}

/**
 * 크루방 메뉴 좌우 스와이프 — 지금 메뉴에 보이는 순서(order)를 그대로 따라
 * 현재 탭에서 dir(+1 = 다음/오른쪽, -1 = 이전/왼쪽) 방향의 탭을 돌려준다.
 *  · 양 끝 순환: 첫 탭에서 -1 이면 마지막 탭, 마지막 탭에서 +1 이면 첫 탭
 *  · order 가 바뀌면(크루장이 순서 편집을 저장하면) 다음 스와이프부터 바로 그 순서를 따른다
 */
export function resolveRoomTabSwipeTarget(
  order: readonly RoomTabKey[],
  active: RoomTabKey,
  dir: 1 | -1,
): { key: RoomTabKey; index: number } {
  const list = order.length > 0 ? order : DEFAULT_ROOM_TAB_ORDER;
  const n = list.length;
  const cur = list.indexOf(active);
  const nextIndex = cur < 0 ? (dir === 1 ? 0 : n - 1) : ((((cur + dir) % n) + n) % n);
  return { key: list[nextIndex], index: nextIndex };
}

/** 탭 클릭 이동 경로 — room 에서 렌더링하는 탭은 ?tab=, 별도 페이지 탭은 해당 경로 */
export function roomTabHref(crewId: string, key: RoomTabKey): string {
  switch (key) {
    case "ranking":
      return `/crews/${crewId}/room?tab=ranking`;
    case "board":
      return `/crews/${crewId}/room?tab=board`;
    case "training":
      return `/crews/${crewId}/training`;
    case "marathon":
      return `/crews/${crewId}/marathon`;
    case "calendar":
      return `/crews/${crewId}/calendar`;
    case "votes":
      return `/crews/${crewId}/votes`;
    case "challenge":
      return `/crews/${crewId}/challenge`;
    case "members":
      return `/crews/${crewId}/room?tab=members`;
    case "mileage":
      return `/crews/${crewId}/room?tab=mileage`;
  }
}

export const ROOM_TAB_SHORT_LABEL: Record<RoomTabKey, string> = {
  ranking: "크루방",
  board: "게시판",
  training: "주간 훈련표",
  marathon: "대회 일정",
  calendar: "캘린더",
  votes: "투표",
  challenge: "챌린지",
  members: "멤버",
  mileage: "마일리지",
};

/** 탭 짧은 이름 영문 — 편집 모드 칩·좌우 이동 aria 에 쓴다 (ko 는 ROOM_TAB_SHORT_LABEL 그대로) */
export const ROOM_TAB_SHORT_LABEL_EN: Record<RoomTabKey, string> = {
  ranking: "Crew room",
  board: "Board",
  training: "Training",
  marathon: "Races",
  calendar: "Calendar",
  votes: "Votes",
  challenge: "Challenge",
  members: "Members",
  mileage: "Mileage",
};

export function roomTabShortLabel(key: RoomTabKey, locale?: string): string {
  return locale === "en" ? ROOM_TAB_SHORT_LABEL_EN[key] : ROOM_TAB_SHORT_LABEL[key];
}
