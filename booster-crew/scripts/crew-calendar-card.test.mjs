/**
 * 크루 캘린더 일정 카드 · 통합 참여/출석 명단 모달 · 참여 스위치 방향 반전 — 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/crew-calendar-card.test.mjs)
 *
 *  · lib/crew-events.ts — buildCalendarParticipantList · buildUnifiedCalendarParticipantList · countUnifiedParticipants
 *  · components/rsvp-switch-toggle.tsx — 왼쪽 = 켜짐(ON · 파랑 glow) · 오른쪽 = 꺼짐(OFF · 회색) · 켜짐/꺼짐 같은 폭·같은 라벨 "참여" 1탭 참여 스위치
 *  · components/crew-calendar-board.tsx — 별도 [👥 출석 관리] 제거(카드 하단 [👥 참여 N명] + 스위치 딱 2개),
 *     통합 명단 모달(운영진 이름 검색 추가 · ✕ → 예/아니요 확인 후 제외), 링크·수정 아이콘, 인플레이스 정기런 편집,
 *     헤더 3줄 초깔끔 구조 (카톡 공유 버튼·안내 문구 제거)
 *  · lib/i18n/messages.ts — calBoard 새 문구 KO/EN 키·자리표시자 일치
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
function tryFile(base) {
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = tryFile(path.join(ROOT, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const file = tryFile(path.resolve(parentDir, specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { buildCalendarParticipantList, buildUnifiedCalendarParticipantList, countUnifiedParticipants } = await import(
  "../lib/crew-events.ts"
);
const { KO, EN } = await import("../lib/i18n/messages.ts");
const { normalizeCrewCalendarShareSetting } = await import("../lib/crew-calendar-share.ts");

const BOARD = fs.readFileSync(path.join(ROOT, "components/crew-calendar-board.tsx"), "utf8");
const SWITCH = fs.readFileSync(path.join(ROOT, "components/rsvp-switch-toggle.tsx"), "utf8");
const MESSAGES = fs.readFileSync(path.join(ROOT, "lib/i18n/messages.ts"), "utf8");

/* ── ① 참여자 명단 행 목록 ── */

const MEMBERS = [
  { id: "m1", name: "홍길동", crew_role: "owner" },
  { id: "m2", name: "김철수", crew_role: "member" },
  { id: "m3", name: "최석진", crew_role: "manager" },
];

test("참여자 명단 — 신청 순서 유지 · 이름·역할·출석 표시", () => {
  const rows = buildCalendarParticipantList({
    signedUpMemberIds: ["m3", "m1"],
    attendedMemberIds: ["m1"],
    members: MEMBERS,
    unknownName: "크루원",
  });
  assert.deepEqual(rows, [
    { id: "m3", name: "최석진", crewRole: "manager", attended: false },
    { id: "m1", name: "홍길동", crewRole: "owner", attended: true },
  ]);
});

test("참여자 명단 — 빈 신청 · 중복 id 제거 · 크루원 목록에 없는 id 는 대체 이름", () => {
  assert.deepEqual(buildCalendarParticipantList({ signedUpMemberIds: [], members: MEMBERS }), []);
  const rows = buildCalendarParticipantList({
    signedUpMemberIds: ["m2", "m2", "  ", "ghost", "m2"],
    members: MEMBERS,
    unknownName: "크루원",
  });
  assert.deepEqual(rows, [
    { id: "m2", name: "김철수", crewRole: "member", attended: false },
    { id: "ghost", name: "크루원", crewRole: null, attended: false },
  ]);
  // 대체 이름이 없으면 기본값 "크루원"
  const fallback = buildCalendarParticipantList({ signedUpMemberIds: ["ghost"], members: [] });
  assert.equal(fallback[0].name, "크루원");
  // attendedMemberIds 가 없거나 null 이어도 안전
  assert.equal(buildCalendarParticipantList({ signedUpMemberIds: ["m1"], attendedMemberIds: null, members: MEMBERS })[0].attended, false);
});

test("통합 명단 — 참여 신청자(신청 순서) 뒤에 운영진이 추가한 출석자(출석 순서) · signedUp 구분", () => {
  const rows = buildUnifiedCalendarParticipantList({
    signedUpMemberIds: ["m3", "m1"],
    attendedMemberIds: ["m1", "m2", "ghost"],
    members: MEMBERS,
    unknownName: "크루원",
  });
  assert.deepEqual(rows, [
    { id: "m3", name: "최석진", crewRole: "manager", attended: false, signedUp: true },
    { id: "m1", name: "홍길동", crewRole: "owner", attended: true, signedUp: true },
    { id: "m2", name: "김철수", crewRole: "member", attended: true, signedUp: false },
    { id: "ghost", name: "크루원", crewRole: null, attended: true, signedUp: false },
  ]);
  // 참여 신청 ∪ 출석 인원 (중복·빈 값 제외)
  assert.equal(countUnifiedParticipants(["m3", "m1"], ["m1", "m2", " ", "m2"]), 3);
  assert.equal(countUnifiedParticipants([], []), 0);
  assert.equal(countUnifiedParticipants(null, ["m2"]), 1);
});

/* ── ② 1탭 참여 스위치 ── */

test("참여 스위치 — 왼쪽 = 켜짐(ON · 파랑) · 오른쪽 = 꺼짐(OFF · 회색) 방향 반전", () => {
  assert.match(SWITCH, /role="switch"/);
  assert.match(SWITCH, /aria-checked=\{active\}/);
  assert.match(SWITCH, /data-signed-up=\{active \? "true" : "false"\}/);
  assert.match(SWITCH, /data-knob-side=\{active \? "left" : "right"\}/);
  // 켜짐이면 참여 취소 안내, 꺼짐이면 참여하기 안내
  assert.match(SWITCH, /aria-label=\{active \? ariaLabelCancel \?\? joinedLabel : ariaLabelJoin \?\? joinLabel\}/);
  // 노브 — 켜짐(active)이면 왼쪽(translate-x-0), 꺼짐이면 오른쪽(translate-x-[14px])
  assert.match(SWITCH, /active \? "translate-x-0 shadow-sm" : "translate-x-\[14px\] shadow-sm"/);
  // 색 — 켜짐은 크루원 블루 트랙 + 은은한 glow(불 들어온 느낌), 꺼짐은 회색 트랙 · 회색 글자
  assert.match(SWITCH, /active \? "bg-white\/35" : "bg-slate-300"/);
  assert.match(SWITCH, /"border-blue-600 bg-blue-600 text-white shadow-\[0_0_0_3px_rgba\(37,99,235,0\.16\),0_0_14px_rgba\(37,99,235,0\.55\)/);
  assert.match(SWITCH, /"border-slate-300 bg-white text-slate-600/);
  assert.match(SWITCH, /role="switch"[\s\S]*onToggle\(\)/);
});

test("참여 스위치 — 켜짐/꺼짐 라벨·폭 고정(\"참여\" / \"Join\") · 상태 차이는 색·glow·노브 위치 이팩트로만", () => {
  // 라벨 계산은 그대로지만, 호출부가 넘기는 켜짐 라벨이 꺼짐 라벨과 같아야 폭이 커지지 않는다
  assert.match(SWITCH, /const label = pending && pendingLabel \? pendingLabel : active \? joinedLabel : joinLabel;/);
  assert.equal(KO.calBoard.joinSwitchOn, "참여");
  assert.equal(KO.calBoard.joinSwitchOn, KO.calBoard.joinSwitchOff);
  assert.equal(EN.calBoard.joinSwitchOn, "Join");
  assert.equal(EN.calBoard.joinSwitchOn, EN.calBoard.joinSwitchOff);
  // 옛 "✓ 참여중" 처럼 길이가 다른 켜짐 라벨이 남아 있지 않다
  assert.ok(!SWITCH.includes("참여중") && !SWITCH.includes("✓"), "스위치에 긴 켜짐 라벨이 남아 있음");
  assert.ok(!MESSAGES.includes("✓ 참여중"), "messages.ts 에 옛 켜짐 라벨이 남아 있음");
});

/* ── ③ 일정 카드 — 링크·수정 아이콘 · 참여자 명단 · 1탭 스위치 ── */

test("카드 — 링크는 글자 없이 아이콘(제목 줄 우측 끝) · 기존 [🏃 정기런 참여] 버튼은 스위치로 통합", () => {
  // 카드 링크 버튼은 글자 라벨(cb.link)이 아니라 SVG 아이콘을 쓴다
  assert.ok(!BOARD.includes("label={cb.link}"), "카드 링크 버튼에 글자 라벨이 남아 있음");
  assert.match(BOARD, /label=\{<CalendarLinkIcon \/>\}/);
  assert.match(BOARD, /ariaLabel=\{cb\.copyLinkAria\}/);
  // 기존 참여 버튼 문구는 더 이상 렌더링하지 않는다
  assert.ok(!/\bcb\.joinRun\b/.test(BOARD), "옛 [🏃 정기런 참여] 버튼 라벨이 남아 있음");
  assert.ok(!/\bcb\.joinCancel\b/.test(BOARD), "옛 [참여 취소] 버튼 라벨이 남아 있음");
  // 일정 카드 액션 줄은 RsvpSwitchToggle 하나로 참여/취소를 토글한다
  assert.match(BOARD, /<RsvpSwitchToggle[\s\S]*joinLabel=\{cb\.joinSwitchOff\}[\s\S]*joinedLabel=\{cb\.joinSwitchOn\}/);
  // 수정은 카드 제목 줄의 ✏️ 아이콘 버튼 (글자 "수정" 버튼 없음)
  assert.match(BOARD, /data-testid=\{`calendar-event-edit-\$\{ev\.id\}`\}[\s\S]*aria-label=\{cb\.edit\}[\s\S]*✏️/);
  assert.match(BOARD, /data-testid=\{`calendar-regular-edit-\$\{run\.id\}`\}[\s\S]*aria-label=\{cb\.edit\}[\s\S]*✏️/);
});

test("카드 — [👥 참여 N명] 버튼이 통합 명단 모달을 열고, 별도 [👥 출석 관리] 버튼·출석 수 표시는 없다", () => {
  assert.match(
    BOARD,
    /data-testid=\{`\$\{testIdBase\}-signup-count-\$\{id\}`\}[\s\S]*?data-count=\{participantCount\}[\s\S]*?aria-haspopup="dialog"[\s\S]*?onClick=\{\(\) => openParticipantModal\(\{ kind, id, dateKey, title \}\)\}/,
  );
  // 카드 인원 = 참여 신청 ∪ 출석 (통합 명단 인원)
  assert.match(BOARD, /const participantCount = countUnifiedParticipants\(p\.signedUpMemberIds, p\.attendedMemberIds\)/);
  assert.match(BOARD, /👥 참여 \{participantCount\}명/);
  // 별도 출석 관리 버튼·출석 수 표시 제거 — 카드 하단은 [👥 참여 N명] · [스위치] 딱 2개
  assert.ok(!BOARD.includes("attendance-manage"), "출석 관리 버튼이 남아 있음");
  assert.ok(!BOARD.includes("cb.attendanceManage"), "출석 관리 라벨이 남아 있음");
  assert.ok(!BOARD.includes("attended-count"), "카드 출석 수 표시가 남아 있음");
  assert.ok(!BOARD.includes("attendanceTarget") && !BOARD.includes("calendar-attendance-modal"));
  assert.match(BOARD, /data-testid="calendar-participants-modal"/);
  assert.match(BOARD, /data-testid="calendar-participants-list"/);
});

test("통합 참여/출석 명단 모달 — 운영진 이름 검색 추가(부분 일치 · 초성) · ✕ → 예/아니요 확인 후 제외", () => {
  // 검색은 lib/compact-ui.ts 의 공용 검색 함수 재사용 (부분 일치 + 한글 초성)
  // 달력 접기/펼치기 헬퍼와 같은 이름 있는 import 묶음으로 가져올 수 있다
  assert.match(BOARD, /import \{[^}]*\bfilterRowsByName\b[^}]*\} from "@\/lib\/compact-ui"/);
  assert.match(BOARD, /filterRowsByName\(month\.members \?\? \[\], participantQueryTrimmed, \(member\) => member\.name\)/);
  // 검색은 추가 후보만 추린다 — 명단 자체는 검색 중에도 그대로 보인다
  assert.ok(!BOARD.includes("participantVisibleRows"), "명단을 검색어로 걸러 숨기지 않는다");
  // 상단 검색 입력칸 — 운영진·크루장 전용
  assert.match(
    BOARD,
    /\{canManage \? \([\s\S]*?placeholder=\{cb\.participantSearchPlaceholder\}[\s\S]*?data-testid="calendar-participant-search-input"/,
  );
  assert.equal(KO.calBoard.participantSearchPlaceholder, "크루원 이름 검색…");
  // [+ 추가] → 기존 API 재사용: 날짜 행이 없으면 toggle-date/event-attendance 로 만들고 staff-add-signup 으로 참여 등록
  assert.match(BOARD, /action: "staff-add-signup"/);
  assert.match(BOARD, /action: "toggle-date-attendance"/);
  assert.match(BOARD, /action: "toggle-event-attendance"/);
  assert.match(BOARD, /data-testid=\{`calendar-participant-add-\$\{member\.id\}`\}/);
  // ✕ → 인라인 예/아니요 확인 — [예] 를 눌러야만 제외 API 호출
  assert.match(BOARD, /data-testid=\{`calendar-participant-remove-\$\{row\.id\}`\}[\s\S]*?setParticipantConfirmId\(row\.id\)/);
  assert.match(BOARD, /data-testid=\{`calendar-participant-remove-confirm-\$\{row\.id\}`\}/);
  assert.match(
    BOARD,
    /data-testid=\{`calendar-participant-remove-yes-\$\{row\.id\}`\}[\s\S]*?onClick=\{\(\) => void removeCalendarParticipant\(row\.id\)\}/,
  );
  assert.match(BOARD, /data-testid=\{`calendar-participant-remove-no-\$\{row\.id\}`\}[\s\S]*?setParticipantConfirmId\(null\)/);
  // 제외 = 출석 제외 + 참여 신청 삭제 (기존 API 재사용 · 새 DB 없음)
  assert.match(BOARD, /action: "staff-remove-signup"/);
  assert.match(BOARD, /action: "toggle-attendance"/);
  // ✕ 는 운영진·크루장에게만 — 일반 크루원은 명단만 조회
  assert.match(
    BOARD,
    /\{canManage \? \(\s*<button\s*type="button"\s*data-testid=\{`calendar-participant-remove-\$\{row\.id\}`\}/,
  );
  // 예/아니요 확인 전에는 삭제를 실행하지 않는다
  assert.match(BOARD, /const confirming = canManage && participantConfirmId === row\.id;/);
});

/* ── ④ 정기런 수정 — 주간 훈련표로 이동하지 않고 그 자리에서 편집·저장 ── */

test("정기런 ✏️ — 주간 훈련표 페이지로 이동하지 않고 인플레이스 편집 모달을 연다", () => {
  // 예전 <Link href="/crews/{id}/training?...&editDate=..."> 이동 코드가 없어야 한다
  assert.ok(!BOARD.includes("/training?week="), "주간 훈련표로 이동하는 링크가 남아 있음");
  assert.ok(!BOARD.includes("editDate="));
  assert.match(BOARD, /onClick=\{\(\) => void openRegularEdit\(run\)\}/);
  // 주간 훈련표의 '이번 주만 수정' 편집 창(스마트 시간·지도 링크·장소·프리셋)을 그대로 연다
  assert.match(BOARD, /<RegularRunSettingsModal[\s\S]*request=\{\{ mode: "week", dateKey: regularEditRun\.dateKey \}\}/);
  assert.match(BOARD, /from "@\/components\/crew-regular-run-editor"/);
  // 편집 창을 열 때 그 날짜가 속한 주의 훈련표 묶음을 불러온다
  assert.match(BOARD, /\/api\/crew\/training\?crewId=\$\{encodeURIComponent\(crewId\)\}&week=\$\{encodeURIComponent\(week\)\}/);
  // 저장하면 달을 다시 불러와 카드를 그 자리에서 갱신
  assert.match(BOARD, /function applyRegularEdit\(bundle: TrainingWeekBundle\)[\s\S]*loadMonth\(month\.monthKey, \{ keepSelection: true \}\)/);
  // 일반 크루 일정(EventForm 모달) 인플레이스 수정은 그대로 유지
  assert.match(BOARD, /onClick=\{\(\) => openEdit\(ev\)\}/);
  assert.match(BOARD, /data-testid="calendar-event-modal"/);
});

/* ── ⑤ 상단 헤더 초깔끔 정리 ── */

test("헤더 — 제목 앞 📅 아이콘·설명 문구 제거 · 우상단 공유 시트 → 링크 복사 아이콘 2개", () => {
  assert.equal(KO.calBoard.calendarTitle, "크루 캘린더");
  assert.equal(EN.calBoard.calendarTitle, "Crew calendar");
  assert.ok(!BOARD.includes("cb.calendarSubtitle"), "헤더 설명 문구가 남아 있음");
  assert.ok(!BOARD.includes("calendarSubtitlePublic"));
  // 공유 시트(왼쪽) → 링크 복사(오른쪽) — 글자 없이 32×32 원형 아이콘
  assert.match(BOARD, /nativeShare\n\s*nativeFirst/);
  assert.match(BOARD, /nativeLabel=\{<CalendarShareSheetIcon \/>\}/);
  assert.match(BOARD, /label=\{<CalendarLinkIcon \/>\}/);
  assert.match(BOARD, /ariaLabel=\{cb\.shareCopyAria\}/);
  assert.match(BOARD, /nativeAriaLabel=\{cb\.shareNativeAria\}/);
  assert.match(BOARD, /const HEADER_ICON_BUTTON_CLASS =\s*"inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full/);
});

test("헤더 — 카톡 공유·3줄 토글 칩 제거로 딱 2줄 · 범례 안내 문구 제거", () => {
  assert.ok(!BOARD.includes("KakaoShareCopyButton"), "카톡 공유 버튼이 남아 있음");
  assert.ok(!BOARD.includes("pickCaptainNoticeRun"));
  assert.ok(!BOARD.includes("calendar-kakao-share"));
  // 공개 캘린더 기본 항상 ON — '참여 체크 받는 중' / '공유 끄기(켜기)' 3줄 칩 줄 자체가 없다
  assert.ok(!BOARD.includes("calendar-rsvp-toggle"), "참여 체크 토글 칩이 남아 있음");
  assert.ok(!BOARD.includes("calendar-share-disable"), "공유 끄기 칩이 남아 있음");
  assert.ok(!BOARD.includes("calendar-share-enable"), "공유 켜기 칩이 남아 있음");
  assert.ok(!BOARD.includes("calendar-share-controls"), "3줄 공유 컨트롤 줄이 남아 있음");
  assert.ok(!BOARD.includes("toggleShareRsvp") && !BOARD.includes("disableShare") && !BOARD.includes("enableShare"));
  // 범례 줄 우측 안내 문구 제거
  assert.ok(!BOARD.includes("cb.swipeHint"), "좌우로 밀어 달 이동 안내 문구가 남아 있음");
  // 2줄 — 오늘 · ＋ 일정 추가는 한 줄 compact(h-8)
  assert.match(BOARD, /data-testid="calendar-add-open"[\s\S]*btn-primary ml-auto !h-8/);
});

/* ── ⑤-b. 공개 캘린더 기본 항상 ON — 명시 OFF 만 예외 ── */

test("공개 캘린더 공유 설정 — 저장된 게 없거나 이상하면 기본 ON · { enabled:false } 만 OFF", () => {
  // normalizeCrewCalendarShareSetting 은 DB 없이 순수하게 동작한다
  assert.deepEqual(normalizeCrewCalendarShareSetting(null), { enabled: true });
  assert.deepEqual(normalizeCrewCalendarShareSetting(undefined), { enabled: true });
  assert.deepEqual(normalizeCrewCalendarShareSetting({}), { enabled: true });
  assert.deepEqual(normalizeCrewCalendarShareSetting("not-json"), { enabled: true });
  assert.deepEqual(normalizeCrewCalendarShareSetting({ enabled: true }), { enabled: true });
  assert.deepEqual(normalizeCrewCalendarShareSetting({ enabled: "false" }), { enabled: true });
  assert.deepEqual(normalizeCrewCalendarShareSetting({ enabled: false }), { enabled: false });
  assert.deepEqual(normalizeCrewCalendarShareSetting(JSON.stringify({ enabled: false })), { enabled: false });
});

test("공개 캘린더 기본 ON — 캘린더 화면은 토큰을 자동 확보(발급/조회)하고, 공개 조회는 명시 OFF 를 막는다", () => {
  const SHARE_LIB = fs.readFileSync(path.join(ROOT, "lib/crew-calendar-share.ts"), "utf8");
  const PAGE = fs.readFileSync(path.join(ROOT, "app/(site)/crews/[id]/(tabs)/calendar/page.tsx"), "utf8");
  // 크루 캘린더 페이지 — 크루원이 달력만 열어도 공유 토큰이 확보된다(별도 '공유 켜기' 단계 없음)
  assert.match(PAGE, /getOrEnsureCrewCalendarShare\(crew\.id, viewer\.id\)/);
  assert.ok(!PAGE.includes("initialShareRsvpEnabled"));
  // 기본 ON — 명시 OFF 가 아니면 토큰 행을 확보, 명시 OFF 면 null
  assert.match(SHARE_LIB, /export async function getOrEnsureCrewCalendarShare[\s\S]*?if \(await isCrewCalendarShareExplicitlyOff\(crewId\)\) return null;[\s\S]*?return ensureShareRow\(crewId, createdBy\);/);
  // 링크·공유 아이콘(POST ensure) — OFF 였다면 다시 켜고 토큰을 확보해 바로 공유
  assert.match(SHARE_LIB, /export async function ensureCrewCalendarShare[\s\S]*?await writeCrewCalendarShareSetting\(crewId, true\);[\s\S]*?return ensureShareRow\(crewId, createdBy\);/);
  // 공개 토큰 조회 — 명시 OFF 크루면 null(공개 페이지·API·OG 모두 닫힘)
  assert.match(SHARE_LIB, /if \(await isCrewCalendarShareExplicitlyOff\(crew\.id\)\) return null;\n\s*return \{ crew, share: toShareInfo\(row\) \};/);
  // 공유 끄기 = 명시 OFF 저장(crew_site_settings · 새 테이블/컬럼 없음)
  assert.match(SHARE_LIB, /export async function revokeCrewCalendarShare[\s\S]*?return writeCrewCalendarShareSetting\(crewId, false\);/);
  assert.match(SHARE_LIB, /CREW_CALENDAR_SHARE_SETTING_PREFIX = "crew_calendar_share_setting:"/);
  // 링크 복사·공유 아이콘은 beforeUrl 로 토큰을 먼저 확보(POST /api/crew/calendar-share) → 바로 복사·공유
  assert.match(BOARD, /beforeUrl=\{\(\) => deepUrlWithToken\(\{\}\)\}/);
  assert.match(BOARD, /async function ensureShareToken\(\)[\s\S]*?fetch\("\/api\/crew\/calendar-share"/);
});

/* ── ⑥ 새 문구 KO/EN 키·자리표시자 일치 ── */

test("calBoard 새 문구 — KO/EN 키·자리표시자 일치 · EN 에 한글 없음", () => {
  const NEW_KEYS = [
    "copyLinkAria",
    "joinSwitchOff",
    "joinSwitchOn",
    "joinSwitchAriaJoin",
    "joinSwitchAriaCancel",
    "participantsAria",
    "participantsModalTitle",
    "participantsModalTitlePlain",
    "participantsEmpty",
    "participantAttendedBadge",
    "participantUnknown",
    "participantSearchPlaceholder",
    "participantAddTitle",
    "participantAdd",
    "participantAddAria",
    "participantSearchEmpty",
    "participantSearchAllAdded",
    "participantRemoveAria",
    "participantRemoveConfirm",
    "participantRemoveYes",
    "participantRemoveNo",
    "participantAddedToast",
    "participantRemovedToast",
    "participantUpdateError",
    "regularEditTitle",
    "regularEditLoading",
    "regularEditLoadError",
    "retry",
    "shareCopyAria",
    "shareNativeAria",
    "shareTitle",
    "shareText",
    "shareOn",
    "shareOnTitle",
    "shareOnToast",
    "shareOnError",
  ];
  const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of NEW_KEYS) {
    const ko = KO.calBoard[key];
    const en = EN.calBoard[key];
    assert.ok(typeof ko === "string" && ko.trim(), `KO.calBoard.${key} 없음`);
    assert.ok(typeof en === "string" && en.trim(), `EN.calBoard.${key} 없음`);
    assert.deepEqual(placeholders(ko), placeholders(en), `calBoard.${key} placeholder 불일치`);
    assert.ok(!/[\uAC00-\uD7A3]/.test(en), `EN.calBoard.${key} 에 한글`);
  }
  // 참여 스위치 라벨 — 꺼짐/켜짐 모두 "참여" (폭 고정, 켜짐은 파란 불·glow 로만)
  assert.equal(KO.calBoard.joinSwitchOff, "참여");
  assert.equal(KO.calBoard.joinSwitchOn, "참여");
  // 통합 명단 예/아니요 확인 문구
  assert.equal(KO.calBoard.participantRemoveYes, "예");
  assert.equal(KO.calBoard.participantRemoveNo, "아니요");
});
