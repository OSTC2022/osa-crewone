import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MeView, type MyRecord } from "@/components/me-view";
import type { MemberShoeView, ShoeBoard } from "@/lib/member-shoes";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "내 기록 컴팩트 액션 바 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /preview/me-compact — QA·E2E 전용 결정론적 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · /me 「🏃 내 훈련 러닝 기록」 카드의 실제 MeView 를 그대로 렌더해, 카드 최상단 컴팩트 액션 바
 *    [👟 신발장 5] [📅 월 공유] [📁 파일 올리기] 가 가로 한 줄(3등분)로 놓이는지 390×844 에서 검증한다.
 *  · 기본: 신발 5켤레(기본 ASICS Superblast 3 59.6km) · 2027년 1월 10.08km · 1회 · 46m · 기록 13개
 *  · ?shoes=empty → 신발장 0켤레(신발장 버튼은 그대로 · 켤레 수 배지 없음)
 *  · ?focus=1     → MY CARD 링크로 들어온 포커스 모드(상단 요약 숨김 · 러닝 기록 카드만)
 *  · ?tab=vdot    → 페이스표·VDOT 카드(액션 바는 러닝 기록 카드 안에만 있다)
 *  · ?tab=badges  → 내 뱃지 포커스
 *  · ?crewless=1  → 무소속 회원(시계 미연동 · 러닝 기록 0건) — /me?tab=logs&focus=1 빈 화면 회귀 검증
 *  · ?records=empty → 크루원이지만 시계 미연동 · 러닝 기록 0건 → ⌚ 시계 연동하기 빈 상태 카드
 */

const PREVIEW_TODAY = "2027-01-01";

function previewShoe(n: number, over: Partial<MemberShoeView>): MemberShoeView {
  const brand = over.brand ?? "ASICS";
  const model = over.model ?? `Superblast ${n}`;
  const fullName = `${brand} ${model}`;
  const totalKm = over.totalKm ?? 59.6;
  const targetKm = over.targetKm ?? 800;
  const percent = Math.round((totalKm / targetKm) * 100);
  return {
    id: `preview-shoe-${n}`,
    catalogId: null,
    brand,
    model,
    nickname: null,
    category: "daily",
    weightG: 239,
    dropMm: 8,
    stackHeelMm: 45,
    stackForefootMm: 37,
    plate: null,
    foam: null,
    initialKm: 0,
    loggedKm: totalKm,
    totalKm,
    targetKm,
    isDefault: false,
    status: "active",
    purchasedAt: null,
    notes: null,
    wear: "ok",
    percent,
    createdAt: "2026-11-01T00:00:00Z",
    fullName,
    displayName: over.nickname ? `${fullName} (${over.nickname})` : fullName,
    specChips: ["239g", "8mm"],
    ...over,
  };
}

const PREVIEW_SHOES: MemberShoeView[] = [
  previewShoe(1, { brand: "ASICS", model: "Superblast 3", isDefault: true, totalKm: 59.6, targetKm: 800 }),
  previewShoe(2, { brand: "Nike", model: "Vaporfly 4", totalKm: 112.4, targetKm: 350 }),
  previewShoe(3, { brand: "ASICS", model: "Novablast 5", totalKm: 486.1, targetKm: 700 }),
  previewShoe(4, { brand: "HOKA", model: "Mach 6", totalKm: 693.2, targetKm: 650, wear: "replace", percent: 107 }),
  previewShoe(5, { brand: "adidas", model: "Adizero SL2", totalKm: 15.3, targetKm: 600 }),
];

const SHOE_BOARD: ShoeBoard = { tableReady: true, shoes: PREVIEW_SHOES };
const SHOE_BOARD_EMPTY: ShoeBoard = { tableReady: true, shoes: [] };

function previewRecord(id: number, date: string, distanceKm: number, durationSeconds: number): MyRecord {
  return {
    id: `preview-record-${id}`,
    crew_id: "preview-crew",
    member_id: "preview-member",
    season_id: null,
    team_id: null,
    activity_date: date,
    distance_km: distanceKm,
    credited_km: distanceKm,
    duration_seconds: durationSeconds,
    activity_type: "run",
    raw_activity_type: "running",
    memo: null,
    source: "garmin",
    garmin_summary_id: `preview-garmin-${id}`,
    shoe_id: id % 2 === 0 ? "preview-shoe-1" : null,
    verification_status: "garmin_verified",
    rule_note: null,
    mileage_counted: true,
    created_at: `${date}T09:30:00Z`,
    updated_at: `${date}T09:30:00Z`,
    avg_hr: 148 + (id % 9),
    max_hr: 171,
    cadence_spm: 176,
    calories_kcal: Math.round(distanceKm * 62),
    elevation_gain_m: 42,
    elevation_loss_m: 41,
    laps: [],
    route_points: [],
    start_time: `${date}T00:10:00Z`,
    device_name: "Garmin Forerunner 965",
    steps: Math.round(distanceKm * 1150),
    vo2max: 54,
    training_effect: 3.1,
    training_effect_label: "유지",
  };
}

/** 2027년 1월 1회(10.08km · 46m) + 2026년 12월 12회 = 13개(10개 초과 → '더 보기' 페이징 그대로) */
const PREVIEW_RECORDS: MyRecord[] = [
  previewRecord(1, "2027-01-01", 10.08, 2760),
  previewRecord(2, "2026-12-30", 8.25, 2460),
  previewRecord(3, "2026-12-28", 12.4, 3720),
  previewRecord(4, "2026-12-27", 6.02, 1830),
  previewRecord(5, "2026-12-25", 15.1, 4620),
  previewRecord(6, "2026-12-23", 5.0, 1500),
  previewRecord(7, "2026-12-21", 10.63, 3120),
  previewRecord(8, "2026-12-19", 21.1, 6420),
  previewRecord(9, "2026-12-17", 7.4, 2220),
  previewRecord(10, "2026-12-15", 9.02, 2700),
  previewRecord(11, "2026-12-12", 14.32, 4320),
  previewRecord(12, "2026-12-10", 6.5, 1980),
  previewRecord(13, "2026-12-08", 8.08, 2400),
];

export default async function MeCompactPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ shoes?: string; focus?: string; tab?: string; crewless?: string; records?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const crewless = sp.crewless === "1";
  const shoeBoard = sp.shoes === "empty" ? SHOE_BOARD_EMPTY : SHOE_BOARD;
  const focusMode = sp.focus === "1";
  const initialTab = sp.tab === "vdot" ? "vdot" : sp.tab === "badges" ? "badges" : "records";
  // 무소속은 시계 미연동 · 러닝 기록 0건(실서버의 crewless 분기와 동일) · ?records=empty 는 기록만 0건
  const records = crewless || sp.records === "empty" ? [] : PREVIEW_RECORDS;

  return (
    <div
      data-testid="me-compact-preview"
      data-shoes={sp.shoes === "empty" ? "empty" : "filled"}
      data-crewless={crewless ? "1" : "0"}
      data-records={records.length === 0 ? "empty" : "filled"}
      data-focus={focusMode ? initialTab : "off"}
    >
      <MeView
        today={PREVIEW_TODAY}
        member={{ name: crewless ? "무소속 러너" : "데모 러너", crewRole: "member", platformRole: "member" }}
        crew={crewless ? { id: "", name: "무소속", color: "#2563eb" } : { id: "preview-crew", name: "데모 러닝크루", color: "#2563eb" }}
        team={crewless ? null : { name: "A팀", color: "#0ea5e9" }}
        garmin={
          crewless
            ? { connected: false, connectedAt: null, garminUserId: null, backfill: null }
            : { connected: true, connectedAt: "2026-11-01T00:00:00Z", garminUserId: "preview-garmin-user", backfill: null }
        }
        season={null}
        summary={{ totalKm: 0, runCount: 0, rank: null, memberCount: crewless ? 0 : 12 }}
        monthlySummary={crewless ? null : { monthKey: "2027-01", km: 10.08, runCount: 1, rank: 3, memberCount: 12 }}
        records={records}
        recordsPublic
        badges={[]}
        monthKm={crewless ? 0 : 10.08}
        banner={null}
        vdot={null}
        marathons={[]}
        crewless={crewless}
        initialTab={initialTab}
        focusMode={focusMode}
        initialShoeBoard={crewless ? undefined : shoeBoard}
        pb={{ featuredPb: "full", pb5k: "19:40", pb10k: "41:20", pbHalf: "1:32:10", pbFull: "3:28:45" }}
      />
    </div>
  );
}
