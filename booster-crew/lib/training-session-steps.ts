/**
 * 훈련 세션 실행 방법(main) 줄 → 입문자용 단계 카드 파서 (순수 함수 · DB/React 의존 없음)
 *
 *  · 공용 컴포넌트 components/training-session-steps.tsx 가 사용한다
 *    — /home 「이번 주 스케줄」 팝업 아코디언 + /my-plan 날짜 상세 시트 공용(두 화면 완전 통일)
 *  · 1️⃣~5️⃣ 단계 줄 → 단계별 색상 배지 카드(워밍업 sky · 본훈련 blue · 회복 emerald · 반복/세트 amber · 쿨다운 slate)
 *  · 문장 안에 섞인 페이스(1km당 ○'○○"/km · 400m(1바퀴) ○'○○" · 1회 ○○ ○'○○")는 별도 미니 칩으로 뽑는다
 *  · 📖 용어 설명 줄은 맨 아래 용어 박스로 분리
 *  · 1️⃣~5️⃣ 마커가 없는 옛 플랜 문장은 그대로 불릿/문단 카드(note)로 — 깨짐 없이 폴백
 */

/** 단계 카드 색상 톤 */
export type SessionStepTone = "sky" | "blue" | "emerald" | "amber" | "slate";

/** 페이스 칩 존 — 칩 색상 구분용 */
export type SessionPaceChipTone = "E" | "M" | "T" | "I" | "R" | "none";

/** 페이스 미니 칩 — 문장에서 뽑아낸 페이스 표현 그대로 */
export type SessionPaceChip = {
  /** 예: "M 1km당 4'51\"~5'18\"/km" · "400m(1바퀴) 1'56\"~2'07\"" · "1회 1km 4'51\"~5'18\"" */
  text: string;
  /** 존 색상 — 앞 칩의 존을 이어받는다(400m·1회 칩은 존이 없으므로) */
  key: SessionPaceChipTone;
};

/** 본문 강조 조각 — plain(그대로) · set(세트/반복 숫자 강조) · recover(회복 문구 강조) */
export type SessionTextSegment = {
  kind: "plain" | "set" | "recover";
  text: string;
};

export type SessionStepItem = {
  type: "step";
  /** 1~5 */
  order: number;
  /** "1️⃣" */
  badgeEmoji: string;
  /** "워밍업" · "본훈련" · "세트 사이 회복" · "반복/피니시" … */
  label: string;
  tone: SessionStepTone;
  /** 페이스 칩을 걷어 낸 본문 (비어 있을 수 있음) */
  body: string;
  segments: SessionTextSegment[];
  paceChips: SessionPaceChip[];
};

export type SessionNoteItem = {
  type: "note";
  /** 페이스 칩을 걷어 낸 문장 (비어 있을 수 있음) */
  text: string;
  segments: SessionTextSegment[];
  paceChips: SessionPaceChip[];
};

export type SessionItem = SessionStepItem | SessionNoteItem;

export type SessionGlossaryEntry = {
  /** 용어 (예: "E(Easy) 페이스") — 없으면 빈 문자열 */
  term: string;
  /** 설명 */
  desc: string;
};

export type ParsedSessionLines = {
  items: SessionItem[];
  glossary: SessionGlossaryEntry[];
};

/** "1️⃣ 워밍업: 조깅 15분 …" — 번호 이모지 + 짧은 단계 이름 + 콜론 + 본문 */
const STEP_LINE_RE = /^([1-5]\uFE0F?\u20E3)\s*([^:]{1,28}?)\s*:\s*([\s\S]+)$/;

/** 문장 안 페이스 표현 — 긴 것부터 순서대로 */
const PACE_EXPR_SOURCE = [
  // "M 1km당 4'51\"~5'18\"/km" · "1km당 5'22\"~6'25\"/km"
  "(?:[A-Z]{1,3}\\s+)?1km당\\s+\\d{1,2}'\\d{1,2}\"~\\d{1,2}'\\d{1,2}\"(?:\\/km)?",
  // "E 5'22\"~6'25\"/km" · "4'56\"~5'02\"/km"
  "(?:[A-Z]{1,3}\\s+)?\\d{1,2}'\\d{2}\"~\\d{1,2}'\\d{2}\"\\/km",
  // "400m(1바퀴) 1'56\"~2'07\"" (60초 미만은 "54\"~58\"")
  "400m\\(1바퀴\\)\\s+\\d{1,2}(?:'\\d{2})?\"(?:~\\d{1,2}(?:'\\d{2})?\")?",
  // "1회 1km 4'51\"~5'18\"" · "1회 200m 54\"~58\"" · "1회(3km) 3km 15'11\"~15'51\""
  "1회(?:\\([^)]*\\))?\\s*(?:\\d+(?:\\.\\d+)?(?:km|m)\\s+)?\\d{1,2}(?:'\\d{2})?\"(?:~\\d{1,2}(?:'\\d{2})?\")?",
].join("|");

/** 세트·반복 숫자 강조 — "총 6세트" · "1km × 6" · "100m × 3~4" · "6번째 세트" */
const SET_EMPHASIS_SOURCE = [
  "총\\s*\\d+\\s*(?:세트|회|회차)",
  "\\d+(?:\\.\\d+)?\\s*(?:km|m)\\s*[×x]\\s*\\d+(?:\\s*~\\s*\\d+)?(?:\\s*세트)?",
  "\\d+\\s*번째\\s*세트",
  "\\d+\\s*(?:세트|회차)",
  "\\d+\\s*회",
].join("|");

/** 회복 강조 문구 — "걷지 말고" · "완전히 숨을 고르며" … */
const RECOVER_EMPHASIS_SOURCE = "걷지 말고|완전히 숨을 고르며|완전 회복|충분히 회복";

/** 존 표기가 없는 페이스 문장(예: "후반 5km M 페이스 피니시 — 1km당 …")의 앞 문장에서 존을 추정 */
const PACE_HINT_RE = /(?:^|[\s(])([EMTIR])\s*(?:페이스|스피드)/;

const PACE_KEY_RE = /^([A-Z]{1,3})\s+/;
const PACE_KEYS: SessionPaceChipTone[] = ["E", "M", "T", "I", "R"];

/** 단계 이름 → 색상 톤 */
export function sessionStepTone(label: string): SessionStepTone {
  if (/워밍업/.test(label)) return "sky";
  if (/쿨다운|마무리/.test(label)) return "slate";
  if (/회복/.test(label)) return "emerald";
  if (/반복|세트/.test(label)) return "amber";
  return "blue";
}

/** 칩 문구의 앞 글자(존 키) — "M 1km당 …" → "M", "400m(1바퀴) …" → null */
export function sessionPaceKeyOf(text: string): SessionPaceChipTone | null {
  const m = PACE_KEY_RE.exec(text);
  if (!m) return null;
  const key = m[1] as SessionPaceChipTone;
  return PACE_KEYS.includes(key) ? key : null;
}

/** 페이스 칩에 존 색상 입히기 — 존 없는 칩(400m·1회)은 앞 칩이나 문장 앞부분에서 고른 존을 이어받는다 */
export function assignSessionChipKeys(raw: string[], hintKey: SessionPaceChipTone = "none"): SessionPaceChip[] {
  const out: SessionPaceChip[] = [];
  let inherited: SessionPaceChipTone = hintKey;
  for (const text of raw) {
    const explicit = sessionPaceKeyOf(text);
    if (explicit) inherited = explicit;
    out.push({ text, key: explicit ?? inherited });
  }
  return out;
}

/** 페이스 토큰을 걷어낸 나머지 문장 정리 — 빈 괄호·덩그러니 남은 구분자 제거 */
function cleanPaceRemainder(value: string): string {
  let t = value;
  for (let pass = 0; pass < 3; pass += 1) {
    t = t.replace(/\(\s*\)/g, "");
    t = t.replace(/\(\s*[,·]\s*\)/g, "");
    // "( / 전력질주 아님)" 처럼 페이스만 걷어내고 남은 빗금
    t = t.replace(/([(\[])\s*\/\s*/g, "$1");
    t = t.replace(/\s*\/\s*(?=[)\]])/g, "");
    t = t.replace(/\s*·\s*·\s*/g, " · ");
    t = t.replace(/\s*·\s*(?=[)\]])/g, "");
    t = t.replace(/([(\[])\s*·\s*/g, "$1");
    t = t.replace(/\s*[—–-]\s*(?=[)\]])/g, "");
    t = t.replace(/([(\[])\s*[—–-]\s*/g, "$1");
    t = t.replace(/\s*·\s*(?=\()/g, " ");
    t = t.replace(/\s*[—–-]\s*(?=\()/g, " ");
    // "조깅 · → 마지막" 처럼 페이스만 걷어내 동그라미·화살표 앞에 덩그러니 남은 구분자
    t = t.replace(/\s*·\s*(?=[→])/g, " ");
    t = t.replace(/(→)\s*·\s*/g, "$1 ");
    t = t.replace(/^\s*[·—–-]\s*/, "");
    t = t.replace(/\s*[·—–-]\s*$/, "");
    t = t.replace(/\s+/g, " ").trim();
  }
  return t;
}

/** 문장에서 페이스 표현을 뽑아 { 나머지 문장, 칩[] } 으로 나눈다 */
export function extractSessionPace(value: string): { text: string; paceChips: SessionPaceChip[] } {
  const re = new RegExp(PACE_EXPR_SOURCE, "g");
  const raw: string[] = [];
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    out += value.slice(last, m.index);
    raw.push(m[0].trim());
    last = m.index + m[0].length;
  }
  out += value.slice(last);
  const hintMatch = PACE_HINT_RE.exec(value);
  const hintKey = hintMatch && PACE_KEYS.includes(hintMatch[1] as SessionPaceChipTone) ? (hintMatch[1] as SessionPaceChipTone) : "none";
  return { text: cleanPaceRemainder(out), paceChips: assignSessionChipKeys(raw, hintKey) };
}

/** 본문을 일반/세트 강조/회복 강조 조각으로 나눈다 */
export function splitSessionEmphasis(value: string): SessionTextSegment[] {
  const segments: SessionTextSegment[] = [];
  if (!value) return segments;
  const setRe = new RegExp(SET_EMPHASIS_SOURCE, "g");
  const recRe = new RegExp(RECOVER_EMPHASIS_SOURCE, "g");
  let pos = 0;
  while (pos < value.length) {
    setRe.lastIndex = pos;
    recRe.lastIndex = pos;
    const setMatch = setRe.exec(value);
    const recMatch = recRe.exec(value);
    let next: { index: number; text: string; kind: "set" | "recover" } | null = null;
    if (setMatch && setMatch[0].length > 0) next = { index: setMatch.index, text: setMatch[0], kind: "set" };
    if (recMatch && recMatch[0].length > 0 && (!next || recMatch.index < next.index)) {
      next = { index: recMatch.index, text: recMatch[0], kind: "recover" };
    }
    if (!next) {
      segments.push({ kind: "plain", text: value.slice(pos) });
      break;
    }
    if (next.index > pos) segments.push({ kind: "plain", text: value.slice(pos, next.index) });
    segments.push({ kind: next.kind, text: next.text });
    pos = next.index + next.text.length;
  }
  return segments.filter((s) => s.text.length > 0);
}

/** "📖 용어 설명 — E(Easy) 페이스: 숨이 차지 …" → { term, desc } */
export function parseSessionGlossaryLine(line: string): SessionGlossaryEntry {
  const stripped = line.replace(/^📖\s*/, "").trim();
  const noLabel = stripped.replace(/^(용어 설명|Glossary)\s*[—–-]\s*/i, "").trim();
  const idx = noLabel.indexOf(":");
  if (idx > 0 && idx <= 48) {
    const term = noLabel.slice(0, idx).trim();
    const desc = noLabel.slice(idx + 1).trim();
    if (term && desc) return { term, desc };
  }
  return { term: "", desc: noLabel || stripped };
}

/** 레이스 데이 "목표 페이스: 4'56\"~5'02\"/km (평균 4'59\"/km)" — 페이스 전부를 칩으로 */
function parseRacePaceLine(line: string): SessionNoteItem | null {
  const m = /^목표\s*페이스\s*:\s*([\s\S]+)$/.exec(line);
  if (!m) return null;
  const rest = m[1];
  const re = /(?:평균\s*)?\d{1,2}'\d{2}"(?:~\d{1,2}'\d{2}")?\/km/g;
  const chips: SessionPaceChip[] = [];
  for (const found of rest.matchAll(re)) chips.push({ text: found[0].trim(), key: "none" });
  if (chips.length === 0) return null;
  const leftover = cleanPaceRemainder(rest.replace(re, ""));
  const text = leftover ? `목표 페이스 · ${leftover}` : "목표 페이스";
  return { type: "note", text, segments: splitSessionEmphasis(text), paceChips: chips };
}

/**
 * main 줄 배열을 단계 카드·노트 카드·용어 박스로 분해한다.
 *  · 옛 플랜의 짧은 문장(1️⃣~5️⃣ 없음)은 note 카드로 그대로 — 모르는 형식이어도 절대 버리지 않는다.
 */
export function parseSessionLines(lines: string[] | null | undefined): ParsedSessionLines {
  const items: SessionItem[] = [];
  const glossary: SessionGlossaryEntry[] = [];
  for (const raw of Array.isArray(lines) ? lines : []) {
    if (typeof raw !== "string") continue;
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("📖")) {
      glossary.push(parseSessionGlossaryLine(line));
      continue;
    }
    const step = STEP_LINE_RE.exec(line);
    if (step) {
      const order = Number(step[1].replace(/[^1-5]/g, ""));
      const label = step[2].trim();
      const { text: body, paceChips } = extractSessionPace(step[3].trim());
      items.push({
        type: "step",
        order,
        badgeEmoji: step[1],
        label,
        tone: sessionStepTone(label),
        body,
        segments: splitSessionEmphasis(body),
        paceChips,
      });
      continue;
    }
    const racePace = parseRacePaceLine(line);
    if (racePace) {
      items.push(racePace);
      continue;
    }
    const { text, paceChips } = extractSessionPace(line);
    items.push({ type: "note", text, segments: splitSessionEmphasis(text), paceChips });
  }
  return { items, glossary };
}
