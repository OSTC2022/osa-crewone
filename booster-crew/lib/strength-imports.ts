/**
 * 크루원 「보강운동 불러오기」 저장소 — localStorage 에 userId + 날짜 단위로 추가한 운동 id 목록을 보관한다.
 *
 *  · DB 스키마 변경 없이 즉시 동작 (서버 쓰기 0) — /my-plan 의 완료 체크(crewone:strength-done:{planId})와 같은 방식.
 *  · 키: `crewone:strength-imports:{memberId}` → 값: `{ "YYYY-MM-DD": ["wall-sit", "plank"] }`
 *  · 순수 모듈(저장소 I/O 없음) — 클라이언트 컴포넌트·단위 테스트가 그대로 공유한다.
 */
import { getStrengthExerciseById } from "@/lib/training-strength-library";

export const STRENGTH_IMPORTS_PREFIX = "crewone:strength-imports:";

/** 날짜별 불러온 보강운동 id 목록 */
export type StrengthImportsByDate = Record<string, string[]>;

export function strengthImportsStorageKey(memberId: string | null | undefined): string {
  const key = String(memberId ?? "").trim() || "guest";
  return `${STRENGTH_IMPORTS_PREFIX}${key}`;
}

/** 날짜 키 정규화 — YYYY-MM-DD 만 받는다 */
export function normalizeImportDate(dateKey: string | null | undefined): string | null {
  const value = String(dateKey ?? "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/** id 목록 정제 — 라이브러리에 있는 운동 id 만, 중복 제거, 순서 유지 */
export function sanitizeImportIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== "string") continue;
    const id = raw.trim();
    if (!id || out.includes(id)) continue;
    if (!getStrengthExerciseById(id)) continue;
    out.push(id);
  }
  return out;
}

/** localStorage 문자열 → 날짜별 목록 (깨진 값은 빈 목록으로) */
export function parseStrengthImports(raw: string | null | undefined): StrengthImportsByDate {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: StrengthImportsByDate = {};
  for (const [dateKey, ids] of Object.entries(parsed as Record<string, unknown>)) {
    const date = normalizeImportDate(dateKey);
    if (!date) continue;
    const clean = sanitizeImportIds(ids);
    if (clean.length > 0) out[date] = clean;
  }
  return out;
}

/** 그 날 이미 루틴에 들어 있는 운동(기본 루틴 + 불러온 운동) id 집합 */
export function importedIdSet(
  map: StrengthImportsByDate | null | undefined,
  dateKey: string | null | undefined,
): Set<string> {
  const date = normalizeImportDate(dateKey);
  if (!date || !map) return new Set<string>();
  return new Set(map[date] ?? []);
}

/** 날짜 루틴에 id 들을 추가 — 이미 그 날 목록에 있는 id 는 건너뛴다(중복 추가 방지) */
export function addStrengthImports(
  map: StrengthImportsByDate,
  dateKey: string,
  ids: string[],
): StrengthImportsByDate {
  const date = normalizeImportDate(dateKey);
  const clean = sanitizeImportIds(ids);
  if (!date || clean.length === 0) return map;
  const cur = map[date] ?? [];
  const nextIds = [...cur];
  for (const id of clean) {
    if (!nextIds.includes(id)) nextIds.push(id);
  }
  if (nextIds.length === cur.length) return map;
  return { ...map, [date]: nextIds };
}

/** 날짜 루틴에서 id 하나를 제거 — 빈 날짜 키는 지운다 */
export function removeStrengthImport(
  map: StrengthImportsByDate,
  dateKey: string,
  id: string,
): StrengthImportsByDate {
  const date = normalizeImportDate(dateKey);
  if (!date) return map;
  const cur = map[date] ?? [];
  if (!cur.includes(id)) return map;
  const nextIds = cur.filter((v) => v !== id);
  const next = { ...map };
  if (nextIds.length === 0) delete next[date];
  else next[date] = nextIds;
  return next;
}
