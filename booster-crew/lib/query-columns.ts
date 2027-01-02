/**
 * Supabase select 컬럼 상수 — `select("*")`/`crews(*)` 임베드 축소용.
 *
 *  · crews / crew_members 의 avatar_url 은 base64 data URL(수십 KB)이 들어 있어
 *    통째로 읽으면 요청마다 Egress 가 폭증한다. 그래서 공용 컬럼 목록에서 avatar_url 만 빼고,
 *    아바타가 필요한 행에는 lib/avatar-proxy-server 의 경량 프록시 주소를 채운다.
 *  · 그 외 컬럼은 기존 `select("*")` 와 동일하게 모두 포함해 화면·타입 회귀가 없다.
 *  · Supabase 타입 파서가 컬럼을 추론할 수 있도록 배열 join 이 아닌 문자열 리터럴로 둔다.
 */

/** crews 테이블 — avatar_url 제외 전체 컬럼 (updated_at 포함: 아바타 캐시 버전) */
export const CREW_PUBLIC_COLUMNS =
  "id, name, tagline, color, cover_image_url, instagram_handle, invite_code, region, region_city, main_spot, approval_status, description, regular_run_info, card_border_style, card_font_style, plan, subscription_status, trial_ends_at, current_period_end, cancel_at_period_end, created_at, updated_at, owner_member_id, extra_regions, room_tab_order, card_customization, is_recruiting, emblem_frame, monthly_target_km, country, time_zone";

/** crew_members 테이블 — avatar_url·session_token 제외 (로그인·계정 상태 판정용 password_hash 포함) */
export const MEMBER_SESSION_COLUMNS =
  "id, crew_id, name, phone, email, team_id, crew_role, platform_role, garmin_link_token, created_at, updated_at, bio, pb_5k, pb_10k, pb_half, pb_full, username, password_hash, birth_date6, gender_digit, address, join_status, featured_pb, instagram_handle, pb_details, records_public, cover_photo_url, card_customization, notification_prefs, signup_source, last_active_at, country, time_zone";

/** crew_members — avatar_url·session_token·password_hash 제외 (목록·공개 프로필용) */
export const MEMBER_PUBLIC_COLUMNS =
  "id, crew_id, name, phone, email, team_id, crew_role, platform_role, garmin_link_token, created_at, updated_at, bio, pb_5k, pb_10k, pb_half, pb_full, username, birth_date6, gender_digit, address, join_status, featured_pb, instagram_handle, pb_details, records_public, cover_photo_url, card_customization, notification_prefs, signup_source, last_active_at, country, time_zone";

/** crew_mileage_logs 목록·집계용 — raw_payload(평균 1.8KB·최대 17KB) 제외 */
export const MILEAGE_LOG_LIST_COLUMNS =
  "id, crew_id, member_id, season_id, team_id, activity_date, distance_km, credited_km, season_counted_km, duration_seconds, activity_type, raw_activity_type, memo, source, garmin_summary_id, shoe_id, external_id, verification_status, rule_note, mileage_counted, created_at, updated_at";
