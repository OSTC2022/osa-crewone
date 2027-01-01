/**
 * 크루원 「보강운동 영상 보관함」(/strength) 접근 정책 — 관리자 전용
 *
 *  · 🔒 일반 유저 전체 블라인드: 비로그인("login") · 로그인·비관리자("member") 모두
 *    /strength · /strength/studio 에서 「보강운동은 현재 준비 중입니다」 안내만 본다.
 *  · 플랫폼 총관리자(admin) → 100종 영상 보관함 · 보관함 진입 링크 · ＋ 보강운동 불러오기 피커 ("admin")
 *
 *  · 관리자 판별은 기존 크루원 총괄 운영자 헬퍼 isPlatformAdmin(member) (platform_role === "admin")을 그대로 쓴다.
 *    이 모듈은 그 결과를 받아 접근 상태만 정하는 순수 함수 — 서버 페이지·단위 테스트 공용.
 *  · 일반 회원은 자기 /my-plan 스케줄에 뜬 운동의 자세 가이드 모달(영상)만 볼 수 있고,
 *    영상 보관함 · 보관함 링크 · 보강운동 불러오기 버튼/피커는 관리자에게만 노출한다.
 */

export type StrengthLibraryAccess = "login" | "member" | "admin";

/** 보관함 차단 안내 문구 (일반 회원) */
export const STRENGTH_LIBRARY_ADMIN_ONLY_MESSAGE = "관리자 전용 메뉴예요.";

export function resolveStrengthLibraryAccess(input: {
  /** 로그인 세션(getSession)이 있는가 */
  hasSession: boolean;
  /** 기존 크루원 관리자 헬퍼 isPlatformAdmin(session.member) 결과 */
  isPlatformAdmin: boolean;
}): StrengthLibraryAccess {
  if (!input.hasSession) return "login";
  return input.isPlatformAdmin ? "admin" : "member";
}

/** 관리자만 쓰는 보강운동 불러오기 버튼·피커·보관함 링크를 보여 줄지 */
export function canUseStrengthLibraryTools(isPlatformAdmin: boolean): boolean {
  return Boolean(isPlatformAdmin);
}

/**
 * 일반 회원에게는 「＋ 보강운동 불러오기」 버튼을 숨기지 않고 잠근 채로 보여 준다.
 *  · 버튼은 disabled(회색 잠금 스타일)이고, 버튼 아래 안내 문구를 이 문구로 바꾼다.
 *  · 실제 동작(피커 열기)은 canUseStrengthLibraryTools(isPlatformAdmin) 가드로 막는다.
 */
export const STRENGTH_IMPORT_ADMIN_LOCK_MESSAGE = "🔒 관리자 권한 필요 (준비 중)";

/** 보강운동 불러오기 버튼이 잠긴 상태인지 (일반 회원) */
export function isStrengthImportLocked(isPlatformAdmin: boolean): boolean {
  return !canUseStrengthLibraryTools(isPlatformAdmin);
}
