/**
 * 아바타 경량 프록시 URL — 순수 헬퍼(서버·클라이언트 공용, DB 의존 없음).
 *
 * 크루원·크루 대표 사진(avatar_url)은 base64 data URL(17~56KB)로 DB text 컬럼에 들어 있어
 * `select *`/`crews(*)` 임베드가 있는 모든 조회에 통째로 실려 나가 Egress 를 폭증시켰다.
 *  · 서버 조회는 avatar_url 대신 `/api/avatar/{kind}/{id}?v=<updated_at>` 주소만 내려 주고,
 *  · 실제 이미지 바이트는 브라우저가 한 번만 받아 캐시(`/api/avatar/[kind]/[id]`)한다.
 *  · 값이 바뀌면(크루·회원 updated_at 변경) `?v=` 가 달라져 캐시가 자동으로 무효화된다.
 */
export type AvatarKind = "member" | "crew";

export const AVATAR_API_BASE = "/api/avatar";

/** updated_at 등 버전 문자열 → URL 쿼리용 짧은 값 (ms 타임스탬프) */
export function avatarVersion(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(Math.trunc(value)) : "";
  const ms = Date.parse(String(value));
  if (Number.isFinite(ms)) return String(ms);
  return String(value).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
}

/** 경량 아바타 주소 — version 이 비면 쿼리 없이 경로만 */
export function avatarProxyPath(kind: AvatarKind, id: string, version?: string | number | null): string {
  const v = avatarVersion(version);
  const base = `${AVATAR_API_BASE}/${kind}/${encodeURIComponent(id)}`;
  return v ? `${base}?v=${encodeURIComponent(v)}` : base;
}

export function memberAvatarProxyPath(memberId: string, version?: string | number | null): string {
  return avatarProxyPath("member", memberId, version);
}

export function crewAvatarProxyPath(crewId: string, version?: string | number | null): string {
  return avatarProxyPath("crew", crewId, version);
}

/** 이미 경량 프록시 주소인지 (중복 변환 방지) */
export function isAvatarProxyPath(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(`${AVATAR_API_BASE}/`);
}

/**
 * 원본 avatar_url 값이 의미 있는 이미지인지 — null/빈 문자열이면 아바타 없음.
 *  · data:image/... base64 또는 http(s) 이미지 주소만 유효로 본다.
 */
export function hasUsableAvatar(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (!v) return false;
  return v.startsWith("data:image/") || v.startsWith("http://") || v.startsWith("https://");
}
