import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CaptainKakaoNoticeCta } from "@/components/captain-kakao-notice-cta";
import type { EntryRunInfo } from "@/lib/kakao-entry";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "크루장 첫 3초 카톡 공지 미리보기 · CrewOne",
  robots: { index: false, follow: false },
};

/**
 * /preview/captain-kakao-notice — QA·E2E 전용 결정론적 미리보기 (실DB·실회원 데이터 0)
 *  · Vercel production(VERCEL_ENV=production)에서는 404 — CI(로컬 next start)·개발에서만 열린다.
 *  · 크루방 첫 화면 상단(RoomUnifiedHeader 바로 아래)에 붙는 크루장 CTA 를 그대로 렌더한다.
 *      - 기본(?state=off)      : 크루장 · 공개 공유 OFF → [💬 이번 주 정기런 카톡 공지] 1버튼 카드
 *      - ?state=on             : 크루장 · 공개 공유 ON  → 가벼운 [💬 카톡 공지 복사] 한 줄
 *      - ?state=member         : 일반 크루원            → CTA 미노출(서버가 아예 렌더하지 않는 상태)
 *  · 버튼을 누르면 POST /api/crew/calendar-share 를 호출한다 — E2E 는 이 요청을 네트워크 단에서 가로채
 *    가짜 토큰으로 응답한다(실DB 쓰기 0).
 */

/** 샘플 정기런 — 중립 예시 데이터(실제 크루·회원 아님) */
const PREVIEW_RUN: EntryRunInfo = {
  dateKey: "2027-01-02",
  startTime: "07:00",
  location: "오산 호수공원",
  distance: "10km",
  pace: "5'30\"/km",
  attendeeCount: 12,
  isRegularRun: true,
  title: "정기런",
};

const PREVIEW_CREW = { id: "preview-crew-1", name: "데모 러닝크루" };
const PREVIEW_TOKEN = "previewtoken0123456789abcdef";
const PREVIEW_REGULAR_INFO = "매주 토요일 07:00 · 오산 호수공원";

export default async function CaptainKakaoNoticePreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  if (process.env.VERCEL_ENV === "production") notFound();
  const sp = await searchParams;
  const state = sp.state === "on" || sp.state === "member" ? sp.state : "off";

  return (
    <div className="space-y-4" data-testid="captain-notice-preview" data-preview-state={state}>
      {/* 크루방 상단 히어로 자리(중립 목업) — CTA 가 첫 화면 상단에 붙는 위치를 그대로 보여 준다 */}
      <section className="panel relative overflow-hidden p-4">
        <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-sky-200/50 blur-3xl" />
        <div className="relative">
          <p className="text-[10.5px] font-extrabold text-blue-600">미리보기 · QA 전용</p>
          <h1 className="mt-1 text-[18px] font-extrabold tracking-tight text-slate-900">{PREVIEW_CREW.name}</h1>
          <p className="mt-0.5 text-[11.5px] text-slate-500">크루방 첫 화면 상단 — {state === "member" ? "일반 크루원" : "크루장·운영진"}</p>
        </div>
      </section>

      {state === "member" ? (
        <section className="panel p-3.5" data-testid="captain-notice-member-note">
          <p className="text-[12.5px] font-bold text-slate-500">일반 크루원 화면 — 크루장 CTA는 표시되지 않아요</p>
        </section>
      ) : (
        <CaptainKakaoNoticeCta
          crewId={PREVIEW_CREW.id}
          crewName={PREVIEW_CREW.name}
          initialShareEnabled={state === "on"}
          initialToken={state === "on" ? PREVIEW_TOKEN : null}
          run={PREVIEW_RUN}
          regularRunInfo={PREVIEW_REGULAR_INFO}
        />
      )}

      {/* 아래 크루방 본문 자리(중립 목업) */}
      <section className="panel space-y-2 p-4">
        <div className="h-3 w-24 rounded-full bg-slate-100" />
        <div className="h-3 w-full rounded-full bg-slate-100" />
        <div className="h-3 w-4/5 rounded-full bg-slate-100" />
      </section>
    </div>
  );
}
