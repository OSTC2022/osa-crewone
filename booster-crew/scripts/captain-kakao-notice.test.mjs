/**
 * lib/captain-kakao-notice.ts — 크루장 '첫 3초 카톡 공지' CTA 단위 테스트
 *   실행: npm run test:unit (또는 node --test scripts/captain-kakao-notice.test.mjs)
 *
 *  · 다음 정기런 고르기 — 정기런 우선(훈련표 정기런 행 + 정기런 일정) · 지난 날짜 제외 · 날짜→시간 순
 *  · 참석 인원 — 공개 캘린더 참여 체크(guestRsvps) 행 수를 그대로 문구에 넘긴다
 *  · 이 달에 정기런이 없으면 다음 일정으로 · 아무것도 없으면 null
 *  · CTA·토스트 문구 ko/en — 같은 키 구조 · 빈 값 없음 · 영문에 한글 음절 없음 · 토스트는 두 줄
 *  · 고른 정기런으로 만든 카톡 공지 문구에 일시·장소·거리/페이스·인원·1탭 링크가 들어간다
 *  · 크루방 페이지는 canManage(크루장·운영진)일 때만 · 크루방 홈(ranking) 탭에서만 공지 데이터를 불러온다 (일반 크루원·다른 탭 미노출)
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

const { CAPTAIN_NOTICE_TEXT, captainNoticeText, pickCaptainNoticeRun } = await import(
  "../lib/captain-kakao-notice.ts"
);
const { buildKakaoEntryMessage } = await import("../lib/kakao-entry.ts");
const { buildCalendarShareUrl } = await import("../lib/share-links.ts");

const TODAY = "2027-01-01";

function regular(overrides = {}) {
  return {
    dateKey: "2027-01-02",
    time: "07:00",
    location: "오산 호수공원",
    summary: "",
    targetDistance: "10km",
    pace: "5'30\"/km",
    guestRsvps: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
    ...overrides,
  };
}

function event(overrides = {}) {
  return {
    dateKey: "2027-01-03",
    startTime: "08:00",
    location: "세교 호수",
    title: "주말 정모",
    eventType: "정모",
    isRegularRun: false,
    guestRsvps: [],
    ...overrides,
  };
}

test("다음 정기런 고르기 — 지난 날짜 제외 · 날짜→시간 순 · 정기런 이름 없으면 '정기런'", () => {
  const month = {
    todayKey: TODAY,
    regularRuns: [
      regular({ dateKey: "2026-12-31" }), // 지난 정기런
      regular({ dateKey: "2027-01-09", time: "07:00", summary: "토요 LSD" }),
      regular({ dateKey: "2027-01-02", time: "07:00", guestRsvps: [{ id: "a" }, { id: "b" }] }),
      regular({ dateKey: "2027-01-02", time: "06:00", summary: "새벽런" }),
    ],
    events: [],
  };
  const run = pickCaptainNoticeRun(month);
  assert.ok(run);
  assert.equal(run.dateKey, "2027-01-02");
  assert.equal(run.startTime, "06:00"); // 같은 날이면 이른 시간이 먼저
  assert.equal(run.title, "새벽런");
  assert.equal(run.isRegularRun, true);
  assert.equal(run.distance, "10km");
  assert.equal(run.pace, "5'30\"/km");

  // 오늘 날짜 정기런은 포함된다 · 이름이 비어 있으면 '정기런'
  const todayRun = pickCaptainNoticeRun({
    todayKey: TODAY,
    regularRuns: [regular({ dateKey: TODAY, summary: "" })],
    events: [],
  });
  assert.equal(todayRun?.dateKey, TODAY);
  assert.equal(todayRun?.title, "정기런");
  assert.equal(todayRun?.attendeeCount, 3); // guestRsvps 행 수
});

test("정기런이 우선 — 정기런 일정(isRegularRun)은 정기런으로, 이 달에 정기런이 없으면 다음 일정으로", () => {
  const withRegularEvent = {
    todayKey: TODAY,
    regularRuns: [],
    events: [
      event({ dateKey: "2027-01-02", title: "정기런", isRegularRun: true, startTime: "07:00", guestRsvps: [{ id: "x" }] }),
      event({ dateKey: "2027-01-03", title: "번개런", eventType: "번개" }),
    ],
  };
  const regularPick = pickCaptainNoticeRun(withRegularEvent);
  assert.equal(regularPick?.dateKey, "2027-01-02");
  assert.equal(regularPick?.isRegularRun, true);
  assert.equal(regularPick?.attendeeCount, 1);
  assert.equal(regularPick?.title, "정기런");

  const eventOnly = {
    todayKey: TODAY,
    regularRuns: [],
    events: [
      event({ dateKey: "2026-12-30", title: "지난 정모" }),
      event({ dateKey: "2027-01-05", title: "신년 정모", eventType: "정모" }),
    ],
  };
  const eventPick = pickCaptainNoticeRun(eventOnly);
  assert.equal(eventPick?.dateKey, "2027-01-05");
  assert.equal(eventPick?.isRegularRun, false);
  assert.equal(eventPick?.title, "신년 정모");
  assert.equal(eventPick?.eventType, "정모");
});

test("아무 일정도 없으면 null — 크루 정기런 안내(regularRunInfo)만 남는다", () => {
  assert.equal(pickCaptainNoticeRun({ todayKey: TODAY, regularRuns: [], events: [] }), null);
  assert.equal(
    pickCaptainNoticeRun({
      todayKey: TODAY,
      regularRuns: [regular({ dateKey: "2026-12-25" })],
      events: [event({ dateKey: "2026-12-20" })],
    }),
    null,
  );
});

test("CTA·토스트 문구 — ko/en 같은 키 · 빈 값 없음 · 영문에 한글 없음 · 완료 토스트는 두 줄", () => {
  const ko = CAPTAIN_NOTICE_TEXT.ko;
  const en = CAPTAIN_NOTICE_TEXT.en;
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
  for (const key of Object.keys(ko)) {
    assert.equal(typeof ko[key], "string", key);
    assert.ok(ko[key].trim().length > 0, `ko.${key} 비어 있음`);
    assert.ok(en[key].trim().length > 0, `en.${key} 비어 있음`);
    assert.doesNotMatch(en[key], /[가-힣]/, `en.${key} 에 한글 음절이 남음`);
  }
  for (const text of [ko, en]) {
    assert.equal(text.enabledAndCopied.split("\n").length, 2);
    assert.equal(text.copied.split("\n").length, 2);
    assert.match(text.enabledAndCopied, /ON/);
  }
  assert.match(ko.buttonOff, /이번 주 정기런 카톡 공지/);
  assert.match(ko.onLabel, /공개 캘린더/);
  // 알 수 없는 locale 은 한국어로 안전하게
  assert.deepEqual(captainNoticeText("fr"), ko);
  assert.deepEqual(captainNoticeText("en"), en);
  assert.deepEqual(captainNoticeText(null), ko);
});

test("고른 정기런 + /cal/{token} 링크 → 카톡 공지 문구 한 덩어리 (실제 데이터 · 1탭 참석 안내)", () => {
  const run = pickCaptainNoticeRun({
    todayKey: TODAY,
    regularRuns: [regular({ dateKey: "2027-01-02", time: "07:00" })],
    events: [],
  });
  const url = buildCalendarShareUrl("https://crewone.co.kr", {
    token: "abcdefghijklmnopqrstuvwx",
    crewId: "preview-crew-1",
    date: run?.dateKey ?? null,
  });
  assert.match(url, /^https:\/\/crewone\.co\.kr\/cal\/abcdefghijklmnopqrstuvwx\?month=2027-01&date=2027-01-02$/);

  const message = buildKakaoEntryMessage({
    ...run,
    crewName: "데모 러닝크루",
    url,
    locale: "ko",
    regularRunInfo: "매주 토요일 07:00 · 오산 호수공원",
  });
  assert.match(message, /^🏃 데모 러닝크루 정기런/);
  assert.match(message, /📅 1월 2일 \(토\) 07:00/);
  assert.match(message, /📍 오산 호수공원/);
  assert.match(message, /🎯 10km · 5'30"\/km/);
  assert.match(message, /🙋 지금 3명 참석 중/);
  assert.match(message, /이름만 남기면 참석 체크 완료/);
  assert.ok(message.endsWith(url));

  // 다음 정기런이 없으면 크루 정기런 안내 줄만 남고 링크는 그대로 붙는다
  const fallback = buildKakaoEntryMessage({
    crewName: "데모 러닝크루",
    run: undefined,
    url,
    locale: "ko",
    regularRunInfo: "매주 토요일 07:00 · 오산 호수공원",
  });
  assert.match(fallback, /🗓 매주 토요일 07:00 · 오산 호수공원/);
  assert.ok(fallback.endsWith(url));
});

test("크루방 페이지 — 크루장·운영진(canManage)일 때만 공지 데이터를 불러온다 (일반 크루원 미노출)", () => {
  const roomPage = fs.readFileSync(path.join(ROOT, "app/(site)/crews/[id]/(tabs)/room/page.tsx"), "utf8");
  assert.match(roomPage, /const canManage = isMember && \(isCrewAdmin\(viewerMember\) \|\| isPlatformAdmin\(viewerMember\)\);/);
  assert.match(roomPage, /canManage && showRoomHeader\s*\n\s*\? loadCaptainKakaoNotice\(crew\)/);
  assert.match(roomPage, /if \(!notice\) return null;/);
  // 공개 캘린더 공지 바는 크루방 홈(ranking) 탭에서만 RoomUnifiedHeader 바로 아래에 렌더한다
  //  · 게시판·멤버·마일리지 탭에서는 상단 큰 크루 카드와 함께 이 바도 그리지 않는다
  const renders = roomPage.match(/\{renderCaptainNotice\(captainNotice\)\}/g) ?? [];
  assert.equal(renders.length, 1);
  const rankingAt = roomPage.indexOf('if (activeTab === "ranking")');
  const mileageAt = roomPage.indexOf('if (activeTab === "mileage")');
  const noticeAt = roomPage.indexOf("{renderCaptainNotice(captainNotice)}");
  assert.ok(rankingAt >= 0 && noticeAt > rankingAt && noticeAt < mileageAt);
  assert.ok(roomPage.includes('const showRoomHeader = activeTab === "ranking";'));

  // CTA 컴포넌트는 기존 공개 공유 API · kakao-entry 문구 빌더 · 공식 주소 빌더를 재사용한다
  const cta = fs.readFileSync(path.join(ROOT, "components/captain-kakao-notice-cta.tsx"), "utf8");
  assert.match(cta, /fetch\("\/api\/crew\/calendar-share"/);
  assert.match(cta, /buildKakaoEntryMessage/);
  assert.match(cta, /buildCalendarShareUrl/);
  assert.match(cta, /whitespace-pre-line/);
});
