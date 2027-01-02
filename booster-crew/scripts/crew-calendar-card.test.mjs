/**
 * 크루 캘린더 일정 카드 개편 · 상단 헤더 초깔끔 정리 — 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/crew-calendar-card.test.mjs)
 *
 *  · lib/crew-events.ts — buildCalendarParticipantList (참여자 명단 모달 행 목록)
 *  · components/rsvp-switch-toggle.tsx — 1탭 참여 스위치 (role="switch" · aria-checked)
 *  · components/crew-calendar-board.tsx — 링크·수정 아이콘, 인플레이스 정기런 편집, 참여자 명단 모달,
 *                                        헤더 3줄 초깔끔 구조 (카톡 공유 버튼·안내 문구 제거)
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

const { buildCalendarParticipantList } = await import("../lib/crew-events.ts");
const { KO, EN } = await import("../lib/i18n/messages.ts");
const { normalizeCrewCalendarShareSetting } = await import("../lib/crew-calendar-share.ts");

const BOARD = fs.readFileSync(path.join(ROOT, "components/crew-calendar-board.tsx"), "utf8");
const SWITCH = fs.readFileSync(path.join(ROOT, "components/rsvp-switch-toggle.tsx"), "utf8");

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

/* ── ② 1탭 참여 스위치 ── */

test("참여 스위치 — role=switch · aria-checked · 한 번 누르면 참여/다시 누르면 취소 라벨", () => {
  assert.match(SWITCH, /role="switch"/);
  assert.match(SWITCH, /aria-checked=\{active\}/);
  assert.match(SWITCH, /data-signed-up=\{active \? "true" : "false"\}/);
  // 켜짐이면 참여 취소 안내, 꺼짐이면 참여하기 안내
  assert.match(SWITCH, /aria-label=\{active \? ariaLabelCancel \?\? joinedLabel : ariaLabelJoin \?\? joinLabel\}/);
  // 스위치 트랙·노브 — 켜지면 노브가 오른쪽으로 이동
  assert.match(SWITCH, /translate-x-\[14px\]/);
  assert.match(SWITCH, /role="switch"[\s\S]*onToggle\(\)/);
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

test("카드 — [👥 참여 N명] 버튼을 누르면 참여자 명단 모달이 바로 열린다", () => {
  assert.match(
    BOARD,
    /data-testid=\{`\$\{testIdBase\}-signup-count-\$\{id\}`\}[\s\S]*?aria-haspopup="dialog"[\s\S]*?onClick=\{\(\) => setParticipantTarget\(\{ kind, id, dateKey, title \}\)\}/,
  );
  assert.match(BOARD, /data-testid="calendar-participants-modal"/);
  assert.match(BOARD, /data-testid="calendar-participants-list"/);
  assert.match(BOARD, /buildCalendarParticipantList\(\{/);
  // 출석 수는 작게 — 출석이 있을 때만 액션 줄에 표시
  assert.match(BOARD, /p\.attendedCount > 0 \? \(/);
  // 출석 관리 버튼은 운영진만
  assert.match(BOARD, /\{canManage \? \(\s*<button[\s\S]*?data-testid=\{`\$\{testIdBase\}-attendance-manage-\$\{id\}`\}/);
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
  // 참여 스위치 라벨 — 꺼짐 "참여" · 켜짐 "✓ 참여중"
  assert.equal(KO.calBoard.joinSwitchOff, "참여");
  assert.equal(KO.calBoard.joinSwitchOn, "✓ 참여중");
});
