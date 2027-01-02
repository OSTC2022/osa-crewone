/**
 * ⏰ 크루방 공지·게시물 예약 발행 단위 테스트
 *   실행: node --test scripts/room-scheduled-post.test.mjs   (booster-crew 폴더에서)
 *
 *  · 예약 노출 필터링(일반 크루원 숨김 · 운영진 노출 · 예약 시각 경계)
 *  · KST datetime-local → UTC ISO 변환 · 과거 시각 거부("미래 시간을 선택해 주세요")
 *  · 예약 발행 권한(크루장·운영진·총관리자만)
 *  · 컬럼 미적용(42703 · PGRST204 · PGRST205) 안전 폴백 판별
 *  · 배지 문구(`⏰ 예약됨 · 1월 5일 (화) 09:00`) · 게시판 정렬
 *  · API·화면 소스가 서버 권한·서버 필터·폴백을 실제로 쓰는지 확인
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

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

const {
  SCHEDULE_PAST_ERROR,
  SCHEDULE_FORMAT_ERROR,
  SCHEDULE_FORBIDDEN_ERROR,
  SCHEDULE_UNAVAILABLE_ERROR,
  canScheduleCrewPosts,
  parseScheduledAtInput,
  isScheduledPostPending,
  isScheduledPostPublished,
  filterRoomPostsBySchedule,
  sortRoomPostsForBoard,
  formatScheduledPostWhen,
  isMissingScheduledColumnError,
  isFutureScheduledInput,
  defaultScheduledAtInput,
} = await import("@/lib/room-schedule");
const { KO, EN, formatMessage } = await import("@/lib/i18n/messages");

const NOW = Date.parse("2027-01-02T09:00:00.000Z"); // 2027-01-02 18:00 KST
const FUTURE = "2027-01-05T00:00:00.000Z"; // 2027-01-05 09:00 KST (화)
const PAST = "2027-01-01T00:00:00.000Z"; // 2027-01-01 09:00 KST

/* ───────────────────────── 1) 예약 노출 필터링 ───────────────────────── */
test("예약 노출 — 일반 크루원에게는 예약 대기 글이 숨고 예약 시각이 지나면 자동 공개된다", () => {
  const posts = [
    { id: "a", scheduled_at: null },
    { id: "b", scheduled_at: FUTURE },
    { id: "c", scheduled_at: PAST },
  ];
  assert.deepEqual(
    filterRoomPostsBySchedule(posts, { includeScheduled: false, nowMs: NOW }).map((p) => p.id),
    ["a", "c"],
  );
  assert.deepEqual(
    filterRoomPostsBySchedule(posts, { includeScheduled: true, nowMs: NOW }).map((p) => p.id),
    ["a", "b", "c"],
  );
});

test("예약 시각 경계 — 정확히 지금이면 공개(<= now), 1ms 뒤면 예약 대기", () => {
  const nowIso = new Date(NOW).toISOString();
  assert.equal(isScheduledPostPending(nowIso, NOW), false);
  assert.equal(isScheduledPostPublished(nowIso, NOW), true);
  assert.equal(isScheduledPostPending(new Date(NOW + 1).toISOString(), NOW), true);
  assert.equal(isScheduledPostPending(null, NOW), false);
  assert.equal(isScheduledPostPending(undefined, NOW), false);
});

test("컬럼 미적용(행에 scheduled_at 없음 · undefined)은 모두 공개로 통과 — 기존 게시판 무회귀", () => {
  const legacy = [{ id: "x" }, { id: "y", scheduled_at: undefined }];
  assert.deepEqual(
    filterRoomPostsBySchedule(legacy, { includeScheduled: false, nowMs: NOW }).map((p) => p.id),
    ["x", "y"],
  );
  assert.equal(isScheduledPostPending("invalid-date", NOW), false);
});

/* ───────────────────── 2) KST → UTC 변환 · 과거 시각 거부 ───────────────────── */
test("KST datetime-local → UTC ISO 변환 (자정 경계 포함)", () => {
  const ok = parseScheduledAtInput("2027-01-05T09:00", NOW);
  assert.deepEqual(ok, { ok: true, iso: "2027-01-05T00:00:00.000Z" });
  const midnight = parseScheduledAtInput("2027-01-03T00:00", NOW);
  assert.deepEqual(midnight, { ok: true, iso: "2027-01-02T15:00:00.000Z" });
  assert.equal(formatScheduledPostWhen("2027-01-05T00:00:00.000Z", "ko"), "1월 5일 (화) 09:00");
});

test("과거·현재 시각 예약은 '미래 시간을 선택해 주세요'로 거부한다", () => {
  const past = parseScheduledAtInput("2027-01-02T17:59", NOW); // 1분 전
  assert.equal(past.ok, false);
  assert.equal(past.error, SCHEDULE_PAST_ERROR);
  assert.equal(SCHEDULE_PAST_ERROR, "미래 시간을 선택해 주세요");

  const same = parseScheduledAtInput("2027-01-02T18:00", NOW); // 정확히 지금
  assert.equal(same.ok, false);
  assert.equal(same.error, SCHEDULE_PAST_ERROR);

  const future = parseScheduledAtInput("2027-01-02T18:01", NOW);
  assert.equal(future.ok, true);
  assert.equal(future.iso, "2027-01-02T09:01:00.000Z");
});

test("폼 클라이언트 검증 도우미 — 과거 입력 false · 기본값은 1시간 뒤 KST", () => {
  assert.equal(isFutureScheduledInput("2027-01-02T17:59", NOW), false);
  assert.equal(isFutureScheduledInput("2027-01-02T18:00", NOW), false);
  assert.equal(isFutureScheduledInput("2027-01-02T18:01", NOW), true);
  assert.equal(isFutureScheduledInput("", NOW), false);
  assert.equal(isFutureScheduledInput("not-a-date", NOW), false);
  // NOW = 2027-01-02 18:00 KST → 1시간 뒤 = 2027-01-02T19:00
  assert.equal(defaultScheduledAtInput(NOW), "2027-01-02T19:00");
});

test("빈 값은 예약 아님(null), 잘못된 형식은 형식 오류", () => {
  assert.deepEqual(parseScheduledAtInput("", NOW), { ok: true, iso: null });
  assert.deepEqual(parseScheduledAtInput(null, NOW), { ok: true, iso: null });
  assert.deepEqual(parseScheduledAtInput(undefined, NOW), { ok: true, iso: null });
  for (const bad of ["2027-01-05", "tomorrow 9am", "2027-01-05T09:00:00Z", 12345]) {
    const res = parseScheduledAtInput(bad, NOW);
    assert.equal(res.ok, false, `${bad}`);
    assert.equal(res.error, SCHEDULE_FORMAT_ERROR);
  }
});

/* ───────────────────────── 3) 예약 발행 권한 ───────────────────────── */
test("예약 발행은 크루장·운영진·플랫폼 총관리자만 가능", () => {
  assert.equal(canScheduleCrewPosts({ crew_role: "owner" }), true);
  assert.equal(canScheduleCrewPosts({ crew_role: "manager" }), true);
  assert.equal(canScheduleCrewPosts({ crew_role: "member", platform_role: "admin" }), true);
  assert.equal(canScheduleCrewPosts({ crew_role: "member" }), false);
  assert.equal(canScheduleCrewPosts(null), false);
  assert.equal(canScheduleCrewPosts(undefined), false);
  assert.match(SCHEDULE_FORBIDDEN_ERROR, /크루장·운영진/);
  assert.match(SCHEDULE_UNAVAILABLE_ERROR, /예약 발행/);
});

/* ─────────────── 4) 컬럼 미적용 안전 폴백 판별 ─────────────── */
test("컬럼 부재 오류(42703 · PGRST204 · PGRST205 · 메시지)는 폴백으로 판별한다", () => {
  assert.equal(isMissingScheduledColumnError({ code: "42703" }), true);
  assert.equal(isMissingScheduledColumnError({ code: "PGRST204" }), true);
  assert.equal(isMissingScheduledColumnError({ code: "PGRST205" }), true);
  assert.equal(
    isMissingScheduledColumnError({
      code: "42703",
      message: "column crew_posts.scheduled_at does not exist",
    }),
    true,
  );
  assert.equal(
    isMissingScheduledColumnError({
      message: "Could not find the 'scheduled_at' column of 'crew_posts' in the schema cache",
    }),
    true,
  );
  // 그 밖의 오류(네트워크 등)는 컬럼 부재가 아니다 — 캐시하지 않고 실패로 본다
  assert.equal(isMissingScheduledColumnError(null), false);
  assert.equal(isMissingScheduledColumnError({ code: "57014", message: "timeout" }), false);
  assert.equal(isMissingScheduledColumnError({ message: "fetch failed" }), false);
});

/* ───────────────────── 5) 배지 문구 · 게시판 정렬 ───────────────────── */
test("예약 배지 문구 — ko `⏰ 예약됨 · 1월 5일 (화) 09:00` · en `⏰ Scheduled · Jan 5 (Tue) 09:00`", () => {
  const koWhen = formatScheduledPostWhen(FUTURE, "ko");
  assert.equal(koWhen, "1월 5일 (화) 09:00");
  assert.equal(formatMessage(KO.roomBoard.scheduledBadge, { when: koWhen }), "⏰ 예약됨 · 1월 5일 (화) 09:00");

  const enWhen = formatScheduledPostWhen(FUTURE, "en");
  assert.equal(enWhen, "Jan 5 (Tue) 09:00");
  assert.equal(formatMessage(EN.roomBoard.scheduledBadge, { when: enWhen }), "⏰ Scheduled · Jan 5 (Tue) 09:00");
  assert.equal(formatScheduledPostWhen(null, "ko"), "-");
});

test("정렬 — 예약 대기(공개 예정 빠른 순) → 고정(pin_order) → 최신순", () => {
  const posts = [
    { id: "old", pinned: false, created_at: "2027-01-01T00:00:00.000Z" },
    { id: "pin2", pinned: true, pin_order: 2, created_at: "2026-12-30T00:00:00.000Z" },
    { id: "pin1", pinned: true, pin_order: 1, created_at: "2026-12-29T00:00:00.000Z" },
    { id: "new", pinned: false, created_at: "2027-01-02T00:00:00.000Z" },
    { id: "schedLate", pinned: false, created_at: "2027-01-02T01:00:00.000Z", scheduled_at: "2027-01-06T00:00:00.000Z" },
    { id: "schedSoon", pinned: true, created_at: "2027-01-02T01:00:00.000Z", scheduled_at: FUTURE },
  ];
  // 운영진 화면(includeScheduled) — 예약 대기 글은 고정 여부와 무관하게 맨 위, 공개 예정 빠른 순
  assert.deepEqual(
    sortRoomPostsForBoard(posts, { includeScheduled: true, nowMs: NOW }).map((p) => p.id),
    ["schedSoon", "schedLate", "pin1", "pin2", "new", "old"],
  );
  // 일반 크루원 — 예약 대기는 이미 서버에서 걸러졌으므로 고정 → 최신순만
  const visible = filterRoomPostsBySchedule(posts, { includeScheduled: false, nowMs: NOW });
  assert.deepEqual(
    sortRoomPostsForBoard(visible, { includeScheduled: false, nowMs: NOW }).map((p) => p.id),
    ["pin1", "pin2", "new", "old"],
  );
});

test("i18n — 예약 발행 문구가 ko·en 양쪽에 모두 있다", () => {
  for (const key of ["scheduleToggle", "scheduleAtLabel", "scheduleHint", "schedulePreview", "schedulePast", "scheduleSubmit"]) {
    assert.ok(KO.postForm[key], `KO.postForm.${key}`);
    assert.ok(EN.postForm[key], `EN.postForm.${key}`);
  }
  for (const key of ["publishNow", "errPublish"]) {
    assert.ok(KO.roomPostAdmin[key] && EN.roomPostAdmin[key], `roomPostAdmin.${key}`);
  }
  for (const key of ["scheduledBadge", "scheduledNotice", "publishNow"]) {
    assert.ok(KO.postDetail[key] && EN.postDetail[key], `postDetail.${key}`);
  }
  assert.equal(KO.postForm.schedulePast, "미래 시간을 선택해 주세요");
  assert.ok(KO.postForm.scheduleSubmit.includes("예약"));
});

/* ───────── 6) API·화면 소스가 서버 권한·서버 필터·폴백을 쓰는지 ───────── */
test("글 작성 API — 예약 권한 403 · 과거 시각 400 · 컬럼 미적용 폴백", () => {
  const src = read("app/api/room/posts/route.ts");
  assert.match(src, /canScheduleCrewPosts\(member\)/);
  assert.match(src, /SCHEDULE_FORBIDDEN_ERROR, 403/);
  assert.match(src, /parseScheduledAtInput\(/);
  assert.match(src, /crewPostScheduledColumnAvailable\(\)/);
  assert.match(src, /SCHEDULE_UNAVAILABLE_ERROR, 400/);
  // 예약 시각이 있을 때만 scheduled_at 을 insert payload 에 넣는다(일반 글은 기존과 동일)
  assert.match(src, /if \(isScheduled\) insertPayload\.scheduled_at = scheduledAtIso/);
  // 예약 글이면 즉시 알림을 보내지 않는다
  assert.match(src, /if \(!isScheduled\) \{\s*after\(/);
});

test("글 수정 API — 즉시 발행(예약 해제) · 예약 변경 · 일반 회원 403", () => {
  const src = read("app/api/room/posts/[id]/route.ts");
  assert.match(src, /hasScheduleKey\(body\)/);
  assert.match(src, /update\(\{ scheduled_at: parsedSchedule\.iso/);
  assert.match(src, /SCHEDULE_FORBIDDEN_ERROR, 403/);
  assert.match(src, /scheduledAtNext = null/);
  assert.match(src, /if \(scheduledAtNext !== undefined\) updatePayload\.scheduled_at = scheduledAtNext/);
});

test("서버 데이터 계층 — 예약 대기 글은 운영진에게만 내려가고 일반 조회는 서버에서 필터한다", () => {
  const src = read("lib/room-data.ts");
  assert.match(src, /includeScheduled\?: boolean/);
  assert.match(src, /filterRoomPostsBySchedule\(/);
  assert.match(src, /scheduledPending: includeScheduled && isScheduledPostPending/);
  const page = read("app/(site)/crews/[id]/(tabs)/room/page.tsx");
  assert.match(page, /includeScheduled: canManage/);
  const detail = read("app/(site)/crews/[id]/room/[postId]/page.tsx");
  assert.match(detail, /isScheduledPostPending\(detail\.post\.scheduled_at\)/);
  assert.match(detail, /if \(scheduledPending && !canManage\) notFound\(\)/);
  const edit = read("app/(site)/crews/[id]/room/[postId]/edit/page.tsx");
  assert.match(edit, /if \(isScheduledPostPending\(detail\.post\.scheduled_at\) && !admin\) notFound\(\)/);
});

test("예약 대기 글에는 일반 크루원이 댓글·좋아요·참석하지 못한다", () => {
  for (const rel of [
    "app/api/room/posts/[id]/comments/route.ts",
    "app/api/room/posts/[id]/like/route.ts",
    "app/api/room/posts/[id]/rsvp/route.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /isScheduledPostPending\(post\.scheduled_at\) && !isCrewManagerOrAdmin\(member\)/, rel);
  }
});

test("화면 — 예약 토글은 운영진에게만, 예약됨 배지·지금 발행 메뉴는 예약 대기 글에만", () => {
  const form = read("components/post-form.tsx");
  assert.match(form, /\{canSchedule && \(/);
  assert.match(form, /data-testid="post-schedule-toggle"/);
  assert.match(form, /data-testid="post-scheduled-at"/);
  assert.match(form, /type="datetime-local"/);
  assert.match(form, /scheduledPayload = ""/);
  const board = read("components/room-board-list.tsx");
  assert.match(board, /data-testid=\{`room-post-scheduled-\$\{post\.id\}`\}/);
  assert.match(board, /m\.roomBoard\.scheduledBadge/);
  assert.match(board, /scheduledPosts\.map/);
  const actions = read("components/room-post-admin-actions.tsx");
  assert.match(actions, /data-testid=\{`\$\{testIdPrefix\}-publish-\$\{postId\}`\}/);
  assert.match(actions, /PATCH", \{ scheduledAt: "" \}/);
  const detail = read("components/post-detail.tsx");
  assert.match(detail, /data-testid="post-publish-now"/);
  assert.match(detail, /data-testid="post-scheduled-banner"/);
});

test("마이그레이션 072 — scheduled_at 컬럼·인덱스 초안이 있고 운영 DB 에 자동 적용하지 않는다", () => {
  const sql = read("supabase/072_crew_post_scheduled_publish.sql");
  assert.match(sql, /alter table public\.crew_posts add column if not exists scheduled_at timestamptz;/i);
  assert.match(sql, /create index if not exists idx_crew_posts_scheduled_at/i);
  assert.match(sql, /notify pgrst, 'reload schema';/i);
  // 072 이전 최신 번호(071) 다음 번호인지
  assert.ok(fs.existsSync(path.join(ROOT, "supabase/071_crewless_personal_records.sql")));
});
