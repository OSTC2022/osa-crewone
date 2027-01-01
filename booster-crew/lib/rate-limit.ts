/**
 * 크루원(CrewOne) — 0원 서버 메모리 레이트리밋 (슬라이딩 윈도우)
 *
 *  · 외부 유료 서비스(Upstash·Redis·WAF) 없이 Next.js 서버 함수 메모리에서 동작한다.
 *  · 키 = 버킷(라우트 정책) + (선택 scope) + 클라이언트 IP, 창 = 1분 슬라이딩 윈도(요청 시각 로그).
 *  · Map 크기 상한(maxKeys)과 주기적 만료 키 청소로 메모리 누수를 막는다.
 *  · 한도는 "정상 사용자를 절대 막지 않을 만큼" 넉넉하게 잡았다(RATE_LIMIT_POLICIES).
 *  · 초과 시 HTTP 429 + Retry-After + X-RateLimit-* 헤더 + 한국어 안내 JSON.
 *
 * ⚠️ Vercel 서버리스 주의
 *   서버 메모리는 함수 인스턴스(리전 icn1)별로 따로 존재한다. 즉 차단은 인스턴스 단위이며,
 *   인스턴스가 늘어나거나 콜드 스타트로 새로 뜨면 카운트는 0에서 다시 시작한다.
 *   같은 IP의 폭주를 "강하게" 전역 차단하는 용도가 아니라, 비용이 드는 DB 조회(로그인 해시 검증·메일 발송 등)와
 *   단순 도배 요청이 한 인스턴스에 몰려 타격을 주는 것을 막는 1차 방파제다.
 *   완벽한 전역 분산 차단이 필요해지면 `RateLimitBackend` 인터페이스를 구현한 Upstash Redis(무료 티어)
 *   어댑터를 만들어 `setRateLimitBackend()` 로 갈아끼우면 라우트 코드는 그대로 쓸 수 있다.
 */

export type RateLimitRule = {
  /** 창(window) 안에서 허용하는 최대 요청 수 */
  limit: number;
  /** 슬라이딩 윈도 길이(ms) */
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  count: number;
  remaining: number;
  /** 차단 시 몇 초 뒤에 다시 시도하면 되는지 (허용이면 0) */
  retryAfterSec: number;
  /** 가장 오래된 요청이 창에서 빠지는 시각(epoch ms) */
  resetAtMs: number;
};

/**
 * 레이트리밋 저장소 어댑터.
 * 지금은 서버 메모리(MemoryRateLimitBackend) 하나뿐이고, 전역 분산 차단이 필요해지면
 * 이 인터페이스를 구현한 Upstash Redis 백엔드로 교체한다. (async 반환도 허용)
 */
export interface RateLimitBackend {
  consume(key: string, rule: RateLimitRule, nowMs?: number): RateLimitResult | Promise<RateLimitResult>;
  reset(): void;
}

export type MemoryRateLimitOptions = {
  /** 동시에 보관하는 최대 키 수(메모리 상한). 기본 5,000 */
  maxKeys?: number;
  /** 전체 만료 키 청소 주기(consume 호출 횟수 기준). 기본 500 */
  sweepEvery?: number;
};

type WindowBucket = {
  /** 창 안에 남아 있는 요청 시각(오름차순) */
  hits: number[];
  windowMs: number;
  lastSeenAt: number;
};

export const DEFAULT_MAX_KEYS = 5_000;
export const DEFAULT_SWEEP_EVERY = 500;

/** 순수 서버 메모리 슬라이딩 윈도 저장소 (키 수 상한 + 만료 청소로 메모리 누수 방지) */
export class MemoryRateLimitBackend implements RateLimitBackend {
  private readonly store = new Map<string, WindowBucket>();
  private readonly maxKeys: number;
  private readonly sweepEvery: number;
  private ops = 0;

  constructor(options: MemoryRateLimitOptions = {}) {
    this.maxKeys = Math.max(1, Math.floor(options.maxKeys ?? DEFAULT_MAX_KEYS));
    this.sweepEvery = Math.max(1, Math.floor(options.sweepEvery ?? DEFAULT_SWEEP_EVERY));
  }

  /** 현재 보관 중인 키 수(테스트·진단용) */
  get size(): number {
    return this.store.size;
  }

  consume(key: string, rule: RateLimitRule, nowMs: number = Date.now()): RateLimitResult {
    const windowMs = Math.max(1, Math.floor(rule.windowMs));
    const limit = Math.max(1, Math.floor(rule.limit));
    const cutoff = nowMs - windowMs;
    this.ops += 1;

    const existing = this.store.get(key);
    let hits: number[];
    if (existing) {
      // 창 밖으로 나간 오래된 기록 제거 — 슬라이딩 윈도
      hits =
        existing.hits.length > 0 && existing.hits[0] <= cutoff
          ? existing.hits.filter((t) => t > cutoff)
          : existing.hits;
      existing.hits = hits;
      existing.windowMs = windowMs;
      existing.lastSeenAt = nowMs;
      // 최근 사용한 키를 Map 뒤쪽으로 옮겨 LRU 청소 순서 유지
      this.store.delete(key);
      this.store.set(key, existing);
    } else {
      hits = [];
      this.store.set(key, { hits, windowMs, lastSeenAt: nowMs });
    }

    // 이미 한도만큼 쌓였으면 차단 — 거부된 요청은 기록하지 않는다(메모리·잠금 연장 방지)
    if (hits.length >= limit) {
      const oldest = hits[0];
      return {
        allowed: false,
        limit,
        count: hits.length,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000)),
        resetAtMs: oldest + windowMs,
      };
    }

    hits.push(nowMs);
    const count = hits.length;
    const result: RateLimitResult = {
      allowed: true,
      limit,
      count,
      remaining: Math.max(0, limit - count),
      retryAfterSec: 0,
      resetAtMs: hits[0] + windowMs,
    };

    if (this.store.size > this.maxKeys) this.evict(nowMs);
    if (this.ops % this.sweepEvery === 0) this.sweep(nowMs);
    return result;
  }

  reset(): void {
    this.store.clear();
    this.ops = 0;
  }

  /** 만료된 키 삭제 → 그래도 상한을 넘으면 가장 오래 안 쓴 키부터 삭제 */
  private evict(nowMs: number): void {
    this.sweep(nowMs);
    while (this.store.size > this.maxKeys) {
      const oldestKey = this.store.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  private sweep(nowMs: number): void {
    if (this.store.size === 0) return;
    for (const [key, bucket] of this.store) {
      if (nowMs - bucket.lastSeenAt >= bucket.windowMs) this.store.delete(key);
    }
  }
}

type GlobalWithRateLimit = typeof globalThis & { __crewoneRateLimitBackend?: RateLimitBackend };

/** 전역(함수 인스턴스) 공용 백엔드 — 모듈이 다시 로드돼도 카운트가 이어진다 */
export function getRateLimitBackend(): RateLimitBackend {
  const g = globalThis as GlobalWithRateLimit;
  if (!g.__crewoneRateLimitBackend) g.__crewoneRateLimitBackend = new MemoryRateLimitBackend();
  return g.__crewoneRateLimitBackend;
}

/** 전역 분산 차단(Upstash Redis 등) 어댑터를 주입할 때 사용 */
export function setRateLimitBackend(backend: RateLimitBackend): void {
  (globalThis as GlobalWithRateLimit).__crewoneRateLimitBackend = backend;
}

/** 테스트용 — 기본 메모리 백엔드로 되돌린다 */
export function resetRateLimits(): void {
  (globalThis as GlobalWithRateLimit).__crewoneRateLimitBackend = new MemoryRateLimitBackend();
}

export const RATE_LIMIT_MESSAGE = "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";

/**
 * 라우트별 한도 — 모두 1분(60,000ms) 슬라이딩 윈도, 정상 사용자를 막지 않을 만큼 넉넉하게.
 *  · 인증 민감 API: 로그인·간편 입장 20회/분, 가입·참여 10회/분, 메일 발송(비번 찾기·인증번호) 5회/분
 *  · 공개 쓰기: 라이브 응원 30회/분, 입점 문의 10회/분, 응원방 개설 10회/분, 공개 캘린더 참여 체크 20회/분
 */
export const RATE_LIMIT_POLICIES = {
  // 인증 민감 API (비로그인 호출 가능)
  "auth:login": { limit: 20, windowMs: 60_000 },
  "auth:signup": { limit: 10, windowMs: 60_000 },
  "auth:session": { limit: 20, windowMs: 60_000 },
  "auth:join": { limit: 10, windowMs: 60_000 },
  "auth:create-crew": { limit: 5, windowMs: 60_000 },
  "auth:forgot-password": { limit: 5, windowMs: 60_000 },
  "auth:send-email-code": { limit: 5, windowMs: 60_000 },
  "auth:verify-email-code": { limit: 10, windowMs: 60_000 },
  "auth:reset-password": { limit: 10, windowMs: 60_000 },
  "auth:credentials": { limit: 10, windowMs: 60_000 },
  // 소셜 로그인(카카오·구글) 시작 · 신규 온보딩 완료
  "auth:oauth_start": { limit: 30, windowMs: 60_000 },
  "auth:oauth_complete": { limit: 10, windowMs: 60_000 },
  // 공개 쓰기 / 응원 API
  "live:cheer": { limit: 30, windowMs: 60_000 },
  "live:create-room": { limit: 10, windowMs: 60_000 },
  "shop:inquiry": { limit: 10, windowMs: 60_000 },
  // 스토어 주문 생성 · 비회원 주문 조회(주문번호+연락처)
  "shop:order": { limit: 15, windowMs: 60_000 },
  "shop:order-lookup": { limit: 20, windowMs: 60_000 },
  // 공개 캘린더(/cal/{token}) 비로그인 간편 참여 체크(RSVP) — 등록·취소
  "public:rsvp": { limit: 20, windowMs: 60_000 },
  // 초대 링크(?from=) 방문 기록 — InviteTracker 가 방문당 1회만 보낸다
  "invite:track": { limit: 30, windowMs: 60_000 },
  // 회원 배정 맞춤 훈련 — 회원 완료 체크 토글 · 주간 컨디션 피드백 · 관리자 배정/중지/삭제/주간 발행
  "training-plan:check": { limit: 30, windowMs: 60_000 },
  "training-plan:seen": { limit: 30, windowMs: 60_000 },
  "training-plan:feedback": { limit: 30, windowMs: 60_000 },
  // 일별 컨디션 체크 자동 저장(POST /api/training-plans/me/condition)
  "training-plan:condition": { limit: 30, windowMs: 60_000 },
  // 069 — 회원 「내 대회 설정」(메인 대회·종목·서브 대회) 저장 — 종목/날짜 변경 시 스케줄 재생성
  "training-plan:race-setup": { limit: 20, windowMs: 60_000 },
  // 일반 회원 러닝 전용 셀프 주간 프로그램 생성 (POST /api/training-plans/me/self)
  "training-plan:self-create": { limit: 10, windowMs: 60_000 },
  // 내 훈련 플랜 v2 — /my-plan 에서 강도(4단계) 바로 바꾸기 (PATCH /api/training-plans/me/self)
  "training-plan:self-intensity": { limit: 20, windowMs: 60_000 },
  "admin:training-plan-write": { limit: 30, windowMs: 60_000 },
  // 간편 스케줄 신청 링크(/plan-request) 제출 — 비로그인 포함 공개 POST · 관리자 받은 신청 삭제
  "plan-request:submit": { limit: 10, windowMs: 60_000 },
  "admin:plan-request-write": { limit: 30, windowMs: 60_000 },
  // 활동 파일(.FIT/.GPX) 업로드 · 원스텝 가민 기록 가져오기
  "activity:import": { limit: 20, windowMs: 60_000 },
  "admin:garmin-import": { limit: 30, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitBucket = keyof typeof RATE_LIMIT_POLICIES;

function firstForwardedIp(value: string | null): string {
  if (!value) return "";
  const first = value.split(",")[0]?.trim() ?? "";
  return first.slice(0, 64);
}

/** 클라이언트 IP — Vercel이 붙여 주는 신뢰 헤더 우선(x-vercel-forwarded-for → x-real-ip → x-forwarded-for) */
export function getClientIp(request: Request): string {
  const headers = request.headers;
  return (
    firstForwardedIp(headers.get("x-vercel-forwarded-for")) ||
    firstForwardedIp(headers.get("x-real-ip")) ||
    firstForwardedIp(headers.get("x-forwarded-for")) ||
    "unknown"
  );
}

export type RateLimitKeyOptions = {
  /** 같은 버킷 안에서 IP 외에 추가로 구분할 값(예: 응원방 id) */
  scope?: string;
};

export async function checkRateLimit(
  request: Request,
  bucket: RateLimitBucket,
  options: RateLimitKeyOptions = {},
): Promise<RateLimitResult> {
  const ip = getClientIp(request);
  const scope = options.scope ? `${options.scope.slice(0, 80)}:` : "";
  const key = `${bucket}:${scope}${ip}`;
  return Promise.resolve(getRateLimitBackend().consume(key, RATE_LIMIT_POLICIES[bucket], Date.now()));
}

/** 429 Too Many Requests — Retry-After + X-RateLimit-* 헤더 + 한국어 안내 JSON */
export function rateLimitResponse(result: RateLimitResult): Response {
  const headers = new Headers();
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Retry-After", String(result.retryAfterSec));
  headers.set("X-RateLimit-Limit", String(result.limit));
  headers.set("X-RateLimit-Remaining", "0");
  headers.set("X-RateLimit-Reset", String(Math.ceil(result.resetAtMs / 1000)));
  headers.set("Cache-Control", "no-store");
  return new Response(
    JSON.stringify({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      retryAfter: result.retryAfterSec,
    }),
    { status: 429, headers },
  );
}

/**
 * 라우트 핸들러 첫 줄에서 호출 — 한도 이내면 null, 초과면 429 Response 를 돌려준다.
 *   const limited = await enforceRateLimit(request, "auth:login");
 *   if (limited) return limited;
 */
export async function enforceRateLimit(
  request: Request,
  bucket: RateLimitBucket,
  options: RateLimitKeyOptions = {},
): Promise<Response | null> {
  const result = await checkRateLimit(request, bucket, options);
  if (result.allowed) return null;
  return rateLimitResponse(result);
}
