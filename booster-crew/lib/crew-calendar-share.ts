/**
 * 크루원(CrewOne) — 크루방 캘린더 공개 공유 링크(로그인 없이 보기)
 *  · crew_calendar_shares : 크루당 1개의 추측 불가능한 난수 토큰(054 migration)
 *  · 공개 주소: /cal/{token} — 크루 일정(제목·종류·날짜·시간·장소·메모·반복·정기런) + 정기런만 공개
 *    (작성자 이름 · 크루원 이름 · 대회 참가자 명단 같은 개인정보는 내려 주지 않는다)
 *  · rsvp_enabled(056 migration) : 공개 캘린더에서 비로그인 간편 참여 체크(이름만)를 받을지 — 기본 켜짐
 *
 *  · 2027-01-02 — 공개 캘린더는 **모든 크루에 기본 항상 ON** (누구나 /cal/{token} 로 조회·참여 가능)
 *      - 별도로 '공유 켜기'를 누르지 않아도 크루 캘린더를 열면 토큰이 자동으로 확보(발급/조회)된다
 *      - 명시적으로 OFF 로 저장한 경우에만 비공개: crew_site_settings(key = crew_calendar_share_setting:<crewId>)
 *        에 { enabled: false } 를 저장한다(새 테이블·컬럼 없음 · 기존 crew_site_settings 재사용)
 *      - 저장된 설정이 없거나 이상하면 기본 ON 으로 동작한다(하위 호환)
 *  · 서버 전용(service role) — crew_calendar_shares 는 RLS 전면 차단
 */
import { randomBytes } from "crypto";

import { withCrewAvatarProxyOne } from "@/lib/avatar-proxy-server";
import { invalidateCrewSiteSetting, readCrewSiteSetting } from "@/lib/crew-site-settings";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";
import { getDb, isDbConfigured } from "@/lib/supabase";
import type { CrewRow } from "@/lib/types";

export type CrewCalendarShareInfo = {
  token: string;
  path: string;
  createdAt: string;
  /** 공개 캘린더 비로그인 참여 체크 받기 (기본 true) */
  rsvpEnabled: boolean;
};

/** 공개 캘린더 공유 설정 — enabled=false 로 명시 저장했을 때만 OFF (기본 ON) */
export type CrewCalendarShareSetting = { enabled: boolean };

/** crew_site_settings key 접두사 — 크루마다 키가 달라 독립 저장 */
export const CREW_CALENDAR_SHARE_SETTING_PREFIX = "crew_calendar_share_setting:";

export function crewCalendarShareSettingKey(crewId: string): string {
  return `${CREW_CALENDAR_SHARE_SETTING_PREFIX}${crewId}`;
}

/**
 * 저장된 공유 설정 정규화 — 없거나 · 비었거나 · 이상한 모양이면 **기본 ON**
 *  · { enabled: false } 로 명시 저장된 경우에만 OFF
 */
export function normalizeCrewCalendarShareSetting(raw: unknown): CrewCalendarShareSetting {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object") return { enabled: true };
  const rec = value as Record<string, unknown>;
  return { enabled: rec.enabled !== false };
}

export function calendarSharePath(token: string): string {
  return `/cal/${token}`;
}

export function isCalendarShareToken(value: string | null | undefined): value is string {
  return Boolean(value && /^[A-Za-z0-9_-]{16,80}$/.test(value));
}

type ShareRow = { token: string; created_at: string; rsvp_enabled?: boolean | null };

function toShareInfo(row: ShareRow): CrewCalendarShareInfo {
  return {
    token: row.token,
    path: calendarSharePath(row.token),
    createdAt: row.created_at,
    rsvpEnabled: row.rsvp_enabled !== false,
  };
}

const SHARE_COLUMNS = "token, created_at, rsvp_enabled";

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** 테이블이 아직 없는 경우(마이그레이션 전) — 오류로 치지 않고 기본값(ON)으로 조용히 내려간다 */
function isMissingTableError(error: DbErrorLike): boolean {
  const code = error?.code ?? "";
  return code === "42P01" || code === "PGRST205";
}

/** 이 크루의 공개 캘린더 공유 설정을 읽는다 — 실패해도 절대 throw 하지 않고 기본 ON */
async function readCrewCalendarShareSetting(crewId: string): Promise<CrewCalendarShareSetting> {
  if (!crewId || !isDbConfigured()) return { enabled: true };
  try {
    // 공유 캘린더는 180초 폴링마다 이 설정을 읽으므로 60초 TTL 서버 캐시를 쓴다
    const res = await readCrewSiteSetting(crewCalendarShareSettingKey(crewId));
    if (!res.ok) {
      if (res.error && !isMissingTableError(res.error)) console.error("[calendar-share] setting load", res.error.message);
      return { enabled: true };
    }
    return normalizeCrewCalendarShareSetting(res.value);
  } catch (error) {
    console.error("[calendar-share] setting load", error instanceof Error ? error.message : error);
    return { enabled: true };
  }
}

/** 명시적으로 OFF 저장된 크루인지 — 저장된 게 없으면 false(기본 ON) */
export async function isCrewCalendarShareExplicitlyOff(crewId: string): Promise<boolean> {
  const setting = await readCrewCalendarShareSetting(crewId);
  return setting.enabled === false;
}

async function writeCrewCalendarShareSetting(crewId: string, enabled: boolean): Promise<boolean> {
  if (!crewId || !isDbConfigured()) return false;
  try {
    const db = getDb();
    const { error } = await db.from("crew_site_settings").upsert(
      {
        key: crewCalendarShareSettingKey(crewId),
        value: { enabled: enabled === true },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (error) {
      console.error("[calendar-share] setting save", error.message);
      return false;
    }
    invalidateCrewSiteSetting(crewCalendarShareSettingKey(crewId));
    return true;
  } catch (error) {
    console.error("[calendar-share] setting save", error instanceof Error ? error.message : error);
    return false;
  }
}

/** 현재 크루의 공유 토큰(없으면 null) — 명시 OFF 여부는 따로 본다 */
export async function getCrewCalendarShare(crewId: string): Promise<CrewCalendarShareInfo | null> {
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_calendar_shares")
      .select(SHARE_COLUMNS)
      .eq("crew_id", crewId)
      .maybeSingle();
    if (error) {
      console.error("[calendar-share] get", error.message);
      return null;
    }
    if (!data) return null;
    return toShareInfo(data as ShareRow);
  } catch (error) {
    console.error("[calendar-share] get", error instanceof Error ? error.message : error);
    return null;
  }
}

/** 토큰 행이 없으면 새로 만든다(있으면 그대로 재사용 — 기존 링크 유지) */
async function ensureShareRow(crewId: string, createdBy: string | null): Promise<CrewCalendarShareInfo | null> {
  const existing = await getCrewCalendarShare(crewId);
  if (existing) return existing;
  try {
    const db = getDb();
    const token = randomBytes(18).toString("base64url"); // 24자 URL-safe 난수
    const { data, error } = await db
      .from("crew_calendar_shares")
      .insert({ crew_id: crewId, token, created_by: createdBy })
      .select(SHARE_COLUMNS)
      .maybeSingle();
    if (error || !data) {
      // 동시에 두 요청이 만들었으면 이미 저장된 토큰을 다시 읽는다
      if (error?.code === "23505") return getCrewCalendarShare(crewId);
      console.error("[calendar-share] ensure", error?.message);
      return null;
    }
    return toShareInfo(data as ShareRow);
  } catch (error) {
    console.error("[calendar-share] ensure", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * 크루 캘린더 화면용 — 명시 OFF 가 아니면(기본 ON) 토큰을 확보(없으면 발급)해 돌려준다.
 *  · 크루원이 캘린더를 열기만 해도 공개 링크가 자동으로 살아 있다(별도 '공유 켜기' 단계 없음)
 *  · 명시적으로 OFF 저장한 크루는 null (비공개 유지)
 */
export async function getOrEnsureCrewCalendarShare(
  crewId: string,
  createdBy: string | null,
): Promise<CrewCalendarShareInfo | null> {
  if (await isCrewCalendarShareExplicitlyOff(crewId)) return null;
  return ensureShareRow(crewId, createdBy);
}

/**
 * 링크 복사·공유 시트 아이콘(POST /api/crew/calendar-share)용 —
 * 명시 OFF 였다면 다시 켜고(기본 ON), 토큰이 없으면 새로 만들어 돌려준다(있으면 그대로 재사용).
 */
export async function ensureCrewCalendarShare(
  crewId: string,
  createdBy: string | null,
): Promise<CrewCalendarShareInfo | null> {
  if (await isCrewCalendarShareExplicitlyOff(crewId)) {
    await writeCrewCalendarShareSetting(crewId, true);
  }
  return ensureShareRow(crewId, createdBy);
}

/** 공개 캘린더 참여 체크 받기 켜기/끄기 — 크루장·운영진·플랫폼 관리자만 (라우트에서 검증) */
export async function setCrewCalendarRsvpEnabled(
  crewId: string,
  rsvpEnabled: boolean,
): Promise<CrewCalendarShareInfo | null | "not_found"> {
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_calendar_shares")
      .update({ rsvp_enabled: rsvpEnabled, updated_at: new Date().toISOString() })
      .eq("crew_id", crewId)
      .select(SHARE_COLUMNS)
      .maybeSingle();
    if (error) {
      console.error("[calendar-share] rsvp toggle", error.message);
      return null;
    }
    if (!data) return "not_found";
    return toShareInfo(data as ShareRow);
  } catch (error) {
    console.error("[calendar-share] rsvp toggle", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * 공유 끄기(명시적 OFF) — crew_site_settings 에 { enabled: false } 저장.
 *  · 토큰 행은 지우지 않고 남겨 두어, 다시 켜면 같은 링크를 재사용한다
 *  · OFF 인 동안에는 토큰으로 들어와도 resolveCrewCalendarShareByToken 이 null → 공개 페이지·API·OG 모두 닫힌다
 */
export async function revokeCrewCalendarShare(crewId: string): Promise<boolean> {
  return writeCrewCalendarShareSetting(crewId, false);
}

/** 공개 토큰으로 크루 찾기 — 없거나 · 형식이 이상하거나 · 명시 OFF 인 크루면 null */
export async function resolveCrewCalendarShareByToken(
  token: string,
): Promise<{ crew: CrewRow; share: CrewCalendarShareInfo } | null> {
  if (!isCalendarShareToken(token)) return null;
  try {
    const db = getDb();
    const { data, error } = await db
      .from("crew_calendar_shares")
      .select(`${SHARE_COLUMNS}, crew:crews(${CREW_PUBLIC_COLUMNS})`)
      .eq("token", token)
      .maybeSingle();
    if (error) {
      console.error("[calendar-share] resolve", error.message);
      return null;
    }
    if (!data) return null;
    const row = data as unknown as ShareRow & { crew: CrewRow | CrewRow[] | null };
    const rawCrew = Array.isArray(row.crew) ? row.crew[0] ?? null : row.crew;
    const crew = await withCrewAvatarProxyOne(rawCrew);
    if (!crew) return null;
    // 명시적으로 OFF 저장한 크루는 공개 링크를 닫는다(기본 ON)
    if (await isCrewCalendarShareExplicitlyOff(crew.id)) return null;
    return { crew, share: toShareInfo(row) };
  } catch (error) {
    console.error("[calendar-share] resolve", error instanceof Error ? error.message : error);
    return null;
  }
}
