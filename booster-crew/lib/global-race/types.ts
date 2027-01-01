/**
 * 🌏 해외 대회 자동 수집(2단계 · PH Pinoy Fitness · SG RunSociety) 공통 타입 — 크루원(CrewOne)
 *
 *  · 순수 타입 모듈 (런타임 의존성 없음) — 어댑터(adapters/*)·오케스트레이터(sync-global-races.ts)·
 *    단위 테스트(scripts/global-race-adapters.test.mjs)가 함께 쓴다.
 *  · GlobalRaceRecord 는 crew_shared_marathons 업서트 페이로드와 1:1 로 대응한다(070 마이그레이션의
 *    country · source_platform 컬럼 포함). country 컬럼이 없으면 오케스트레이터가 수집 자체를 건너뛴다.
 *  · 2.5단계(MY: RaceXasia · Howei · JomRun · CheckPointSpot)도 같은 GlobalRaceAdapter 인터페이스를 구현한다.
 */

export type GlobalRaceCountryCode = "KR" | "PH" | "SG" | "MY";
export type GlobalRaceStatus = "open" | "closed" | "cancelled" | "unknown";
export type GlobalRaceUrlKind = "registration" | "form" | "official" | "social" | "unknown";

/** 어댑터 1개가 내놓는 정규화 레코드 — DB 컬럼 이름과 1:1 */
export type GlobalRaceRecord = {
  /** "PH:pinoyfitness:<slug>" | "SG:runsociety:<slug>" — 업서트 충돌키(onConflict: source_key) */
  source_key: string;
  country: GlobalRaceCountryCode;
  /** 어댑터 id (DB 컬럼 아님 — 로그·통계용) */
  source: string;
  /** 원본 게시물 id (WP post id) */
  source_id: string | number;
  title: string;
  /** YYYY-MM-DD (개최지 로컬 날짜 — 타임존 변환 금지) */
  event_date: string;
  /** 다일 대회 종료일(없으면 null) — crew_shared_marathons 에 end_date 컬럼은 없어 notes 로도 안내 */
  end_date: string | null;
  location_label: string;
  region: string;
  /** 5km · 10km · half · full 먼저 + 그 외 "16KM" · "500M" 라벨 */
  distances: string[];
  registration_url: string | null;
  registration_url_kind: GlobalRaceUrlKind;
  /** 출처 상세 페이지 (Pinoy Fitness /event/<slug>/ · RunSociety /race/<slug>/) */
  detail_url: string;
  homepage_url: string | null;
  organizer: string | null;
  source_platform: string | null;
  status: GlobalRaceStatus;
  registration_period: string | null;
  registration_end_date: string | null;
  notes: string;
  latitude: number | null;
  longitude: number | null;
  /** 파싱 근거 URL (= detail_url) */
  evidence_url: string;
  /** REST modified */
  source_updated_at: string | null;
  virtual?: boolean;
};

export type GlobalRaceAdapterContext = {
  /** 테스트 주입·타임아웃 래퍼 */
  fetchImpl?: typeof fetch;
  /** KST 기준 실행 시각 */
  now: Date;
  /** "YYYY-MM-DD" */
  todayKst: string;
  /** 마지막 성공 동기화 시각(ISO) — null 이면 전수 */
  cursor: string | null;
  /** true 면 전수 재확인 (주간 전수 · 관리자 ?full=1) */
  forceFull: boolean;
  /** 안전 상한(기본 150) */
  maxDetailRequests: number;
  /** 상세 병렬 수(기본 3, 호스트당 ≤4) */
  concurrency: number;
  /** 요청 간 최소 간격(기본 200ms) */
  minDelayMs: number;
  /** "Mozilla/5.0 (compatible; CrewOneRaceSync/1.0; +https://crewone.co.kr)" */
  userAgent: string;
  log: (msg: string, meta?: Record<string, unknown>) => void;
};

export type GlobalRaceAdapterStats = {
  listRequests: number;
  detailRequests: number;
  scanned: number;
  candidates: number;
  upcoming: number;
  skippedPast: number;
  skippedNonCountry: number;
  errors: Array<{ url: string; reason: string }>;
};

export type GlobalRaceFetchResult = {
  sourceId: string;
  country: GlobalRaceCountryCode;
  records: GlobalRaceRecord[];
  stats: GlobalRaceAdapterStats;
  /** 이번에 성공한 최대 modified 시각(ISO) */
  nextCursor: string | null;
};

/** 2단계(PH·SG)와 2.5단계(MY HTML 파서)가 같은 인터페이스를 구현한다 */
export type GlobalRaceAdapter = {
  /** "pinoyfitness" | "runsociety" | "racexasia" | "howei" | "jomrun" | "checkpointspot" | "justrunlah" */
  id: string;
  country: GlobalRaceCountryCode;
  /** "Pinoy Fitness" */
  label: string;
  /** lib/global-race-sources.ts 의 소스 URL 과 동일하게 유지 */
  homepage: string;
  stage: 2 | 2.5;
  /** 2.5 · CheckPointSpot 은 false */
  enabled: boolean;
  crawlPolicy: {
    robots: "allow" | "partner-only";
    minDelayMs: number;
    maxDetailRequestsPerRun: number;
    /** Howei: Crawl-delay 5 */
    honorCrawlDelay?: boolean;
  };
  fetchUpcoming(ctx: GlobalRaceAdapterContext): Promise<GlobalRaceFetchResult>;
};

/** schema.org Event / SportsEvent JSON-LD 에서 어댑터가 읽는 필드만 (실제 응답 발췌 기준) */
export type GlobalRaceJsonLdPlace = {
  "@type"?: string;
  name?: string;
  url?: string;
  address?: {
    addressLocality?: string;
    addressRegion?: string;
    addressCountry?: string;
  };
};

export type GlobalRaceJsonLdEvent = {
  "@type"?: string | string[];
  name?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  url?: string;
  location?: GlobalRaceJsonLdPlace | GlobalRaceJsonLdPlace[];
  offers?: { url?: string } | Array<{ url?: string }>;
  organizer?: { name?: string } | Array<{ name?: string }>;
};
