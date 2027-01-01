/**
 * 🌏 해외 대회 자동 수집 어댑터 레지스트리 — 2단계(PH·SG 활성) + 2.5단계(MY 스텁)
 *
 *  · 2단계(PH Pinoy Fitness · SG RunSociety)만 enabled: true — 오케스트레이터는 enabled 어댑터만 실행한다.
 *  · 2.5단계 MY(RaceXasia · Howei · JomRun)는 인터페이스만 확정한 스텁(enabled: false) — 구현 PR 에서
 *    어댑터 파일을 추가하고 여기서 enabled 만 켜면 오케스트레이터·라우트·업서트는 그대로 동작한다.
 *  · CheckPointSpot 은 Cloudflare 403 + Next.js CSR 로 일반 HTTP 클라이언트가 차단됨 → 자동 크롤 금지.
 *    robots: "partner-only" · enabled: false · maxDetailRequestsPerRun: 0 (크론에서 요청 0회) — 제휴/허락 전까지
 *    시드/수동 등재·아웃링크만 유지한다.
 *  · homepage 는 lib/global-race-sources.ts 의 공식 소스 URL 과 동일하게 유지한다(단일 출처 일관성).
 */

import { pinoyFitnessAdapter } from "@/lib/global-race/adapters/pinoyfitness";
import { runSocietyAdapter } from "@/lib/global-race/adapters/runsociety";
import type { GlobalRaceAdapter } from "@/lib/global-race/types";

/** 2.5단계 스텁 공통 — 호출되면 즉시 실패(레지스트리에 enabled:false 로만 존재) */
async function notImplementedYet(): Promise<never> {
  throw new Error("해외 대회 어댑터가 아직 구현되지 않았습니다(2.5단계 스텁).");
}

export const GLOBAL_RACE_ADAPTERS: GlobalRaceAdapter[] = [
  pinoyFitnessAdapter,
  runSocietyAdapter,
  // ── 2.5단계: 인터페이스만 확정, 구현은 후속 PR ─────────────────────────────────────────────
  {
    id: "racexasia",
    country: "MY",
    label: "RaceXasia",
    homepage: "https://racexasia.com/events",
    stage: 2.5,
    enabled: false,
    crawlPolicy: { robots: "allow", minDelayMs: 400, maxDetailRequestsPerRun: 60 },
    fetchUpcoming: notImplementedYet,
  },
  {
    id: "howei",
    country: "MY",
    label: "Howei",
    homepage: "https://howei.com/calendar",
    stage: 2.5,
    enabled: false,
    crawlPolicy: { robots: "allow", minDelayMs: 5000, maxDetailRequestsPerRun: 30, honorCrawlDelay: true },
    fetchUpcoming: notImplementedYet,
  },
  {
    id: "jomrun",
    country: "MY",
    label: "JomRun",
    homepage: "https://www.jomrun.com/events",
    stage: 2.5,
    enabled: false,
    crawlPolicy: { robots: "allow", minDelayMs: 400, maxDetailRequestsPerRun: 60 },
    fetchUpcoming: notImplementedYet,
  },
  {
    id: "checkpointspot",
    country: "MY",
    label: "CheckPointSpot",
    homepage: "https://checkpointspot.asia/events",
    stage: 2.5,
    enabled: false,
    crawlPolicy: { robots: "partner-only", minDelayMs: 0, maxDetailRequestsPerRun: 0 },
    fetchUpcoming: notImplementedYet,
  },
];

/** 오케스트레이터가 실제로 실행할 어댑터 — enabled 만 */
export function enabledGlobalRaceAdapters(): GlobalRaceAdapter[] {
  return GLOBAL_RACE_ADAPTERS.filter((adapter) => adapter.enabled);
}

export function globalRaceAdapterById(id: string): GlobalRaceAdapter | null {
  return GLOBAL_RACE_ADAPTERS.find((adapter) => adapter.id === id) ?? null;
}
