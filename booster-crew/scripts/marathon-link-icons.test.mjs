/**
 * 🏆 대회일정(shared-marathon-board) — 국가 필터 분리 · 링크 복사/라이브 트래킹 아이콘 전용 버튼 단위 테스트
 *   실행: node --test scripts/marathon-link-icons.test.mjs   (booster-crew 폴더에서)
 *
 *  · 국가 칩 스트립은 검색·종목·보기 필터 바깥, 헤더 바로 아래 독립 영역(shared-marathon-country-strip)
 *  · 상단 우측 링크 복사 · 라이브 트래킹은 글자 없이 아이콘만(36×36 = h-9 w-9), aria-label · title 유지
 *  · 카드 하단 링크 복사도 글자 없이 아이콘만, 복사 성공 시 체크 아이콘(copiedLabel) 피드백
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(root, rel), "utf8");
const BOARD = read("components/shared-marathon-board.tsx");
const SHARE_BTN = read("components/share-link-button.tsx");

test("국가 필터 — 검색·종목·보기 필터와 분리한 상단 독립 스트립", () => {
  const strip = BOARD.indexOf('data-testid="shared-marathon-country-strip"');
  const chips = BOARD.indexOf('data-testid="shared-marathon-country-chips"');
  const search = BOARD.indexOf('data-testid="shared-marathon-search"');
  const distance = BOARD.indexOf('data-testid="shared-marathon-filter-all"');
  const view = BOARD.indexOf('data-testid="shared-marathon-filter-past"');
  assert.ok(strip > 0 && chips > strip, "국가 스트립·칩 컨테이너가 있어야 한다");
  assert.ok(search > chips, "국가 스트립은 검색 필터보다 위(앞)에 독립 영역으로 있다");
  assert.ok(distance > search && view > distance, "종목·보기는 검색 아래 같은 필터 블록에 남는다");
  // 국가 칩 5종(전체 + KR/PH/SG/MY 시드) 유지
  assert.match(BOARD, /data-testid="shared-marathon-country-ALL"/);
  assert.match(BOARD, /data-testid=\{`shared-marathon-country-\$\{code\}`\}/);
});

test("헤더 우상단 — 링크 복사 · 라이브 트래킹은 글자 없이 아이콘 전용(36×36)", () => {
  // 헤더 액션 줄
  assert.match(BOARD, /data-testid="shared-marathon-header-actions"/);
  assert.match(BOARD, /const HEADER_ICON_BUTTON_CLASS =\s*\n\s*"inline-flex h-9 w-9 /);
  // 링크 복사 — 텍스트 라벨 제거, 아이콘 + 접근성 라벨 유지
  assert.ok(!BOARD.includes("label={ms.copyLink}"), "헤더 링크 복사에 글자 라벨이 남아 있음");
  assert.match(BOARD, /testId="marathon-share-copy"[\s\S]*?label=\{<IconLink className="h-\[18px\] w-\[18px\]" \/>\}[\s\S]*?ariaLabel=\{ms\.copyLinkAria\}[\s\S]*?title=\{ms\.copyTitle\}/);
  assert.match(BOARD, /testId="marathon-share-copy"[\s\S]*?copiedLabel=\{<IconCheck /);
  // 라이브 트래킹 — 화살표·글자 제거, 아이콘 + aria-label/title
  assert.ok(!BOARD.includes("{ms.liveLink}"), "라이브 트래킹 글자 라벨이 남아 있음");
  assert.match(BOARD, /data-testid="shared-marathon-live-link"[\s\S]*?aria-label=\{ms\.liveLinkAria\}[\s\S]*?title=\{ms\.liveLinkAria\}[\s\S]*?<LiveTrackingIcon \/>/);
});

test("카드 하단 링크 복사 — 모든 링크 복사 아이콘 전용 통일 · 복사 후 체크 피드백", () => {
  assert.ok(!BOARD.includes("label={ms.linkLabel}"), "카드 링크 복사에 글자 라벨이 남아 있음");
  assert.match(BOARD, /const CARD_LINK_ICON_BUTTON_CLASS =\s*\n\s*"inline-flex h-9 w-9 /);
  assert.match(BOARD, /testId=\{`shared-marathon-share-\$\{event\.id\}`\}[\s\S]*?label=\{<IconLink className="h-4 w-4" \/>\}[\s\S]*?copiedLabel=\{<IconCheck className="h-4 w-4" \/>\}[\s\S]*?ariaLabel=\{ms\.linkLabelAria\}[\s\S]*?title=\{ms\.linkTitle\}/);
  // 링크 복사 버튼은 카드 액션 바의 마지막(맨 오른쪽)에 온다
  const barStart = BOARD.indexOf("{event.is_seed ? null : (\n                  <div className=\"mt-2.5 flex flex-wrap items-center justify-end");
  const shareBtn = BOARD.indexOf("testId={`shared-marathon-share-${event.id}`}");
  const barEnd = BOARD.indexOf("</article>", shareBtn);
  const afterShare = BOARD.slice(shareBtn, barEnd);
  assert.ok(barStart > 0 && shareBtn > barStart, "카드 액션 바 안에 링크 복사가 있어야 한다");
  assert.equal(afterShare.includes("shared-marathon-toggle-"), false, "링크 복사 버튼이 액션 바 맨 끝(오른쪽)에 정렬된다");
});

test("ShareLinkButton — copiedLabel 이 있으면 복사 성공 뒤 체크 아이콘으로 잠깐 바뀐다", () => {
  assert.match(SHARE_BTN, /copiedLabel\?: ReactNode;/);
  assert.match(SHARE_BTN, /const \[copied, setCopied\] = useState\(false\);/);
  assert.match(SHARE_BTN, /function markCopied\(\)[\s\S]*?setCopied\(true\)[\s\S]*?setCopied\(false\)/);
  assert.match(SHARE_BTN, /if \(copiedOk\) \{\s*\n\s*markCopied\(\);/);
  assert.match(SHARE_BTN, /\{busy \? busyLabel : copied && copiedLabel \? copiedLabel : label\}/);
});

test("i18n — 대회 일정 아이콘 버튼 접근성 라벨(한/영)", () => {
  const messages = read("lib/i18n/messages.ts");
  assert.match(messages, /copyLinkAria: "대회 일정 링크 복사",/);
  assert.match(messages, /linkLabelAria: "이 대회 링크 복사",/);
  assert.match(messages, /liveLinkAria: "라이브 트래킹",/);
  assert.match(messages, /copyLinkAria: "Copy race calendar link",/);
  assert.match(messages, /linkLabelAria: "Copy this race link",/);
  assert.match(messages, /liveLinkAria: "Live tracking",/);
});
