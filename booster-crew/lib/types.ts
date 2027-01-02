export type CrewPlan = "basic" | "standard" | "pro";
export type CrewSubscriptionStatus = "trialing" | "active" | "canceled" | "past_due";
export type CrewRole = "owner" | "manager" | "member";
export type CrewApprovalStatus = "pending" | "approved";

export type CrewRow = {
  id: string;
  name: string;
  /** 현재 크루장(crew_members.id) — crew_members.crew_role = owner 와 함께 갱신 */
  owner_member_id?: string | null;
  tagline: string | null;
  color: string;
  /** 크루 대표 사진 (https URL 또는 data:image URL) — null 이면 색상+이니셜 아바타 */
  avatar_url?: string | null;
  /** 크루방 히어로 카드 배경 커버(단체사진) 이미지 URL — null 이면 대표 컬러+블루 그라데이션 */
  cover_image_url?: string | null;
  /** 크루 공개 인스타그램 아이디(@ 제외 순수 handle, 선택/공개) */
  instagram_handle?: string | null;
  invite_code: string;
  region: string;
  region_city: string | null;
  main_spot: string | null;
  approval_status: CrewApprovalStatus;
  description: string | null;
  regular_run_info: string | null;
  card_border_style: string;
  card_font_style: string;
  plan: CrewPlan;
  subscription_status: CrewSubscriptionStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  created_at: string;
  updated_at: string;
  /** 추가 활동 지역 [{region, regionCity, mainSpot}] — 대표 활동 지역은 region/region_city/main_spot */
  extra_regions?: unknown;
  /** 크루방 상단 탭 순서 JSON 배열 (기본: ranking · board · training · marathon · challenge · members) */
  room_tab_order?: unknown;
  /** MY CREW 카드 꾸미기 JSON — { topColor, glow, badgeIds[] } (크루 뱃지 해금형) */
  card_customization?: unknown;
  /** 신규 크루원 모집 여부 — false(모집 마감)면 가입 신청 API 403 차단·광장/초대 링크에 모집 마감 표시 (기본 true) */
  is_recruiting?: boolean;
  /** 광장 원형 크루 엠블럼 테두리 프리셋 id — null = 자동(TOP 3 골드·목표 글로우·기본 화이트), lib/crew-emblem-frames.ts */
  emblem_frame?: string | null;
  /** 크루 월간 마일리지 목표(한도) km — null 이면 자동 스케일업(monthlyKmTarget). 10~100,000 자유 설정, 052 migration */
  monthly_target_km?: number | string | null;
};

export type CrewSubscriptionEventRow = {
  id: string;
  crew_id: string;
  event_type: string;
  plan: string | null;
  note: string | null;
  created_at: string;
};

export type CrewSeasonStatus = "scheduled" | "active" | "ended";

export type CrewSeasonRow = {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  starts_at: string | null;
  ends_at: string | null;
  status: CrewSeasonStatus;
  activated_at: string | null;
  ended_at: string | null;
  allowed_types: string[];
  min_distance_km: number | string | null;
  daily_max_km: number | string | null;
  weekend_bonus_multiplier: number | string | null;
  is_active: boolean;
  /** 시즌 경품·보상 배너 (운영자 사이드바에서 설정, /board 상단 표시) */
  prize_badge?: string | null;
  prize_title?: string | null;
  prize_body?: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewSeasonEntryRow = {
  id: string;
  season_id: string;
  crew_id: string;
  team_target_km: number | string;
  allowed_types: string[] | null;
  min_distance_km: number | string | null;
  daily_max_km: number | string | null;
  weekend_bonus_multiplier: number | string | null;
  joined_at: string;
};

export type CrewTeamRow = {
  id: string;
  crew_id: string;
  name: string;
  color: string;
  /** 팀 상세 설명 (팀 상세 카드 모달·팀명 수정에서 편집) */
  description?: string | null;
  sort_order: number;
  created_at: string;
};

export type CrewMemberRow = {
  id: string;
  crew_id: string;
  name: string;
  phone: string;
  email: string | null;
  /** 생년월일 앞 6자리(YYMMDD) — 본인 전용, 공개 API 노출 금지 */
  birth_date6?: string | null;
  /** 주민등록번호 뒷자리 1자리(1~4, 성별) — 본인 전용, 공개 API 노출 금지 */
  gender_digit?: string | null;
  /** 주소(경품·대회 안내용) — 본인 전용, 공개 API 노출 금지 */
  address?: string | null;
  /** 공개 인스타그램 아이디(@ 제외 순수 handle, 선택/공개) */
  instagram_handle?: string | null;
  username?: string | null;
  password_hash?: string | null;
  team_id: string | null;
  crew_role: CrewRole;
  /** 가입 승인 상태 — pending(승인 대기) / approved(정식 크루원) / rejected(거절) */
  join_status?: "pending" | "approved" | "rejected";
  platform_role: "member" | "admin";
  session_token: string | null;
  garmin_link_token: string;
  bio?: string | null;
  /** 개인 프로필 사진 (원형 크롭 256×256 JPEG data URL) */
  avatar_url?: string | null;
  /** MY CARD 배경·뒷면 카드 배경 사진 URL — /account 에서 업로드 (avatar_url 과 별개) */
  cover_photo_url?: string | null;
  /** MY CARD 꾸미기 설정 JSON — { topColor, frame, pbTone, badgeIds[] } (lib/card-custom.ts) */
  card_customization?: unknown;
  pb_5k?: string | null;
  pb_10k?: string | null;
  pb_half?: string | null;
  pb_full?: string | null;
  /** 대표 PB 종목 (5k | 10k | half | full) — 내 카드·공개 프로필 상단에 크게 표시 */
  featured_pb?: string | null;
  /** PB 달성 대회 정보 {5k|10k|half|full: {race, date}} — 대표 PB 카드 3D 플립 뒷면 */
  pb_details?: unknown;
  /** 내 러닝 기록 공개 여부 — true 공개(기본) / false 비공개(다른 크루원 프로필 카드에서 최근 러닝 기록 숨김) */
  records_public?: boolean | null;
  /** 알림 종류별 ON/OFF JSONB — lib/notification-shared.ts (기본 '{}'=전부 ON) */
  notification_prefs?: unknown;
  /** 마지막 접속 시각 — getSession(5분 쓰로틀)·로그인 시 갱신, 운영자 콘솔 접속일 표시·정렬 */
  last_active_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewGarminConnectionRow = {
  id: string;
  crew_id: string;
  member_id: string;
  garmin_user_id: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  refresh_token_expires_at: string | null;
  permissions: string[];
  connected_at: string;
  updated_at: string;
};

export type CrewMileageLogRow = {
  id: string;
  crew_id: string;
  member_id: string;
  season_id: string | null;
  team_id: string | null;
  activity_date: string;
  /** 실제 원거리(km) — 항상 원본 그대로 */
  distance_km: number | string;
  /** 개인 마일리지 인정 거리(km) — 실제 원거리와 같다(어떤 룰도 적용하지 않음) */
  credited_km: number | string;
  /** 대항전/시즌 점수 전용 거리(km) — 활성 시즌 참전 크루가 설정한 룰을 적용한 값. 시즌 밖이면 null */
  season_counted_km?: number | string | null;
  duration_seconds: number | null;
  activity_type: string;
  raw_activity_type: string | null;
  memo: string | null;
  source: "garmin" | "manual" | "suunto" | "coros" | "file_upload";
  garmin_summary_id: string | null;
  /** 이 기록에 착용한 러닝화(crew_member_shoes.id) — 미지정이면 null. 기본 신발 자동 누적 */
  shoe_id?: string | null;
  /** 외부 연동 기록 고유 id — 순토는 workoutKey, 코로스는 labelId, 파일 업로드는 file:<memberId>:<sha256> */
  external_id?: string | null;
  verification_status: "garmin_verified" | "manual" | "suunto_verified" | "coros_verified" | "file_verified";
  rule_note: string | null;
  /** 개인 마일리지 포함 여부 — 모든 러닝 기록이 true (과거 룰 컷 기록도 원거리로 재계산됨) */
  mileage_counted?: boolean;
  created_at: string;
  updated_at: string;
};

export type CrewPostRow = {
  id: string;
  crew_id: string;
  author_id: string | null;
  category: "notice" | "regular" | "flash" | "training" | "free" | "course" | "race" | "qna";
  title: string;
  content: string;
  pinned: boolean;
  /** 상단 고정 순서 (고정 글이 여러 개일 때 ▲/▼ 정렬) */
  pin_order?: number | null;
  /** 첨부 사진 URL 목록 (최대 4장, 브라우저 압축 후 Storage 저장) */
  images?: string[] | null;
  meetup_at: string | null;
  meetup_place: string | null;
  meetup_pace: string | null;
  meetup_capacity: number | null;
  course_km: number | string | null;
  /** 예약 발행 시각(UTC ISO · 마이그레이션 072) — NULL 이면 즉시 공개. 미래면 예약 대기 */
  scheduled_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewPostCommentRow = {
  id: string;
  post_id: string;
  crew_id: string;
  author_id: string | null;
  content: string;
  created_at: string;
};

export type CrewMeetupRsvpRow = {
  id: string;
  post_id: string;
  member_id: string;
  created_at: string;
};

export type CrewTrainingDayRow = {
  id: string;
  crew_id: string;
  schedule_date: string;
  weekday: number;
  training_summary: string;
  training_time: string | null;
  target_distance: string;
  target_pace: string;
  location_label: string;
  map_url: string;
  is_hidden: boolean;
  /** 정기런 여부 — 정기런 일정 카드에 🏃 정기런 배지·출석 인정 */
  is_regular_run?: boolean;
  created_at: string;
  updated_at: string;
};

export type CrewTrainingSignupRow = {
  id: string;
  crew_id: string;
  day_id: string;
  schedule_date: string;
  weekday: number;
  member_id: string;
  created_at: string;
};

export type CrewTrainingPlaceRow = {
  id: string;
  crew_id: string;
  location_label: string;
  map_url: string;
  saved_at: string;
  created_at: string;
};

export type CrewTrainingSnapshotRow = {
  id: string;
  crew_id: string;
  name: string;
  week_start_date: string | null;
  is_template: boolean;
  days: unknown;
  saved_at: string;
  created_at: string;
};

export type CrewMarathonEventRow = {
  id: string;
  crew_id: string;
  title: string;
  event_date: string;
  location_label: string;
  region: string;
  registration_url: string;
  registration_end_date: string | null;
  distances: string[];
  notes: string;
  is_pinned: boolean;
  is_hidden: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewMarathonSignupRow = {
  id: string;
  crew_id: string;
  event_id: string;
  member_id: string;
  distances: string[];
  created_at: string;
  updated_at: string;
};

export type CrewSharedMarathonRow = {
  id: string;
  source_key: string | null;
  catalog_key: string | null;
  title: string;
  event_date: string;
  location_label: string;
  region: string;
  registration_url: string | null;
  registration_start_date?: string | null;
  registration_end_date: string | null;
  registration_period: string | null;
  distances: string[] | null;
  notes: string;
  status: "open" | "closed" | "cancelled" | "unknown";
  homepage_url: string | null;
  detail_url: string | null;
  organizer: string | null;
  /** 🌏 070 마이그레이션 이후에만 select 된다 — 없으면 undefined(레거시 호환: country ?? "KR") */
  country?: string | null;
  /** 접수/일정 출처 플랫폼 표시명(예: Race Roster) — 없으면 undefined */
  source_platform?: string | null;
  latitude: number | null;
  longitude: number | null;
  is_manual: boolean;
  is_hidden: boolean;
  is_featured: boolean;
  is_pinned: boolean;
  custom_labels: unknown;
  registration_open: boolean;
  synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewSharedMarathonSignupRow = {
  id: string;
  event_id: string;
  member_id: string;
  distances: string[];
  created_at: string;
  updated_at: string;
};

export type CrewBattleAdjustmentRow = {
  id: string;
  season_id: string;
  crew_id: string;
  hidden: boolean;
  rank_override: number | null;
  note: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewOfficialRecordRow = {
  id: string;
  member_id: string;
  crew_id: string;
  distance: "full" | "half" | "10k" | "5k";
  record_seconds: number;
  race_name: string;
  race_date: string | null;
  proof_url: string | null;
  proof_image_url: string | null;
  age_group: string | null;
  status: "active" | "deleted";
  delete_reason: string | null;
  deleted_by: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewShopProductRow = {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  summary: string | null;
  description: string | null;
  price_text: string | null;
  image_url: string | null;
  emoji: string | null;
  purchase_url: string | null;
  purchase_label: string | null;
  is_partner: boolean;
  is_featured: boolean;
  is_hidden: boolean;
  coupon_rate: number | null;
  coupon_condition: "top_crew" | "active_member" | "all" | null;
  coupon_code: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  /** 060 마이그레이션 — 판매자(crew_sellers.id). NULL 이면 크루원 공식 스토어 상품 */
  seller_id?: string | null;
  /** 판매가(원) — 판매자 상품 필수, 공식 상품은 NULL 가능 */
  price_krw?: number | null;
  /** 정상가(원) — 할인율 표시용 */
  original_price_krw?: number | null;
  /** 재고 수량 — NULL 이면 무제한 */
  stock_qty?: number | null;
  /** 옵션 배열 [{label, priceDelta, stock}] */
  options_json?: unknown;
  /** 영양·섭취 가이드 {servingSize, timing, ingredients:[{name, amount}], notes} */
  nutrition_json?: unknown;
  shipping_fee_krw?: number;
  free_shipping_over_krw?: number;
  detail_md?: string | null;
  images_json?: unknown;
  /** active 판매 중 | soldout 품절 | hidden 숨김 */
  status?: "active" | "soldout" | "hidden";
};

/** 060 — 판매자(셀러) — 총관리자가 지정 */
export type CrewSellerRow = {
  id: string;
  member_id: string;
  store_name: string;
  slug: string | null;
  bio: string | null;
  cs_contact: string | null;
  business_no: string | null;
  bank_name: string | null;
  bank_account: string | null;
  bank_holder: string | null;
  status: "active" | "suspended";
  created_at: string;
  updated_at: string;
};

/** 060 — 스토어 주문 */
export type CrewShopOrderRow = {
  id: string;
  order_no: string;
  buyer_member_id: string | null;
  buyer_name: string;
  buyer_phone: string;
  buyer_email: string | null;
  receiver_name: string;
  receiver_phone: string;
  zip_code: string | null;
  address1: string;
  address2: string | null;
  delivery_memo: string | null;
  subtotal_krw: number;
  shipping_fee_krw: number;
  total_krw: number;
  payment_method: "toss_card" | "bank_transfer";
  payment_status: "pending" | "paid" | "failed" | "canceled" | "refunded";
  payment_key: string | null;
  payment_meta_json: unknown;
  order_status: "placed" | "paid" | "preparing" | "shipped" | "delivered" | "canceled";
  created_at: string;
  updated_at: string;
};

/** 060 — 주문 상품 (판매자별 배송·운송장) */
export type CrewShopOrderItemRow = {
  id: string;
  order_id: string;
  product_id: string | null;
  seller_id: string | null;
  title_snapshot: string;
  option_label: string | null;
  unit_price_krw: number;
  qty: number;
  line_total_krw: number;
  carrier: string | null;
  tracking_no: string | null;
  fulfillment_status: "placed" | "preparing" | "shipped" | "delivered" | "canceled";
  shipped_at: string | null;
  created_at: string;
};

export type CrewChallengeMode = "individual" | "team";
export type CrewChallengeScope = "all" | "outdoor";
export type CrewChallengeStatus = "active" | "ended";

export type CrewChallengeRow = {
  id: string;
  crew_id: string;
  title: string;
  mode: CrewChallengeMode;
  start_date: string;
  end_date: string;
  target_km: number | string;
  min_distance_km: number | string;
  /** 하루 개인 최대 인정 거리(km) — null/undefined = 무제한 */
  daily_max_km?: number | string | null;
  activity_scope: CrewChallengeScope;
  reward_text: string | null;
  status: CrewChallengeStatus;
  created_by: string | null;
  ended_by: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewChallengeEventRow = {
  id: string;
  challenge_id: string;
  crew_id: string;
  kind: "event" | "gift";
  title: string;
  description: string | null;
  /** 특정 날짜(선택) */
  event_date: string | null;
  /** true = event_date 당일 하루 개인 최대 인정 거리 상한 해제 */
  unlock_daily_limit: boolean;
  is_active: boolean;
  created_by: string | null;
  ended_by: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CrewChallengeAdjustmentRow = {
  id: string;
  challenge_id: string;
  crew_id: string;
  target_type: "member" | "team";
  member_id: string | null;
  team_id: string | null;
  km: number | string;
  reason: string | null;
  created_by: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  created_at: string;
};
