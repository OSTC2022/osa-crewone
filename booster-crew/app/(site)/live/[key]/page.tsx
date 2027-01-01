import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import LiveRoomClient from "@/components/live-room";
import { getSession } from "@/lib/auth";
import { formatKoreanDate } from "@/lib/kst";
import { distanceShortLabel, roomStatusLabel } from "@/lib/live-tracking";
import { canManageLiveRoom, liveNowMs, loadLiveRoomBundle } from "@/lib/live-tracking-data";
import { getRequestLocale } from "@/lib/i18n/server";
import { formatMessage, getMessages } from "@/lib/i18n/messages";
import { loadOfficialRecords } from "@/lib/official-records-data";
import { officialFinishRecordsForRoom } from "@/lib/race-certificate";
import {
  CREW_OG_HEIGHT,
  CREW_OG_WIDTH,
  buildCrewOgImageUrl,
  crewOgAltText,
  crewOgVersion,
} from "@/lib/crew-og";
import { findCrewById } from "@/lib/crew-training-data";
import {
  SITE_NAME,
  SITE_NAME_EN,
  SITE_LOCALE,
  SITE_OG_IMAGE,
  SITE_OG_IMAGE_ALT,
  SITE_URL,
} from "@/lib/site-brand";

export const dynamic = "force-dynamic";

const getBundle = cache(async (key: string) => loadLiveRoomBundle(key));

type PageProps = { params: Promise<{ key: string }> };

/** 공유 링크(share_code)·id 모두 이 경로로 열린다 — 카톡·문자 미리보기용 OpenGraph 메타 포함 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { key } = await params;
  const locale = await getRequestLocale();
  const ld = getMessages(locale).liveDetail;
  const bundle = await getBundle(key);
  if (!bundle) {
    return {
      title: ld.metaTitle,
      description: ld.notFound,
      alternates: { canonical: "/live" },
    };
  }
  const { room, runners } = bundle;
  const dist = distanceShortLabel(room.distance_km, locale);
  const dateLabel = formatKoreanDate(room.race_date, locale);
  const status = roomStatusLabel(room.status, locale);
  const ogTitle = formatMessage(ld.ogTitle, { title: room.title, dist });
  const description = formatMessage(ld.ogDesc, {
    date: dateLabel,
    time: room.start_time,
    dist,
    status,
    who: runners.length > 0 ? formatMessage(ld.whoRunners, { count: runners.length }) : ld.whoGeneric,
  });
  const url = `${SITE_URL}/live/${room.share_code}`;
  // 크루 라이브 방이면 그 크루의 엠블럼 + 이름으로 동적 OG 카드 — 플랫폼 공용 방은 기본 배너 유지
  const crew = room.crew_id ? await findCrewById(room.crew_id) : null;
  const crewOgImage = crew
    ? buildCrewOgImageUrl(SITE_URL, {
        type: "live",
        key: room.share_code,
        version: crewOgVersion({
          crewName: crew.name,
          crewColor: crew.color,
          avatarUrl: crew.avatar_url,
          updatedAt: crew.updated_at,
          extra: `live:${room.share_code}:${room.title}`,
        }),
      })
    : "";
  const ogImage = crewOgImage || SITE_OG_IMAGE;
  const ogImageAlt = crewOgImage && crew ? crewOgAltText(crew.name, "live") : SITE_OG_IMAGE_ALT;
  return {
    title: ogTitle,
    description,
    alternates: { canonical: `/live/${room.share_code}` },
    openGraph: {
      title: `${ogTitle} · ${SITE_NAME}`,
      description,
      url,
      siteName: SITE_NAME_EN,
      locale: SITE_LOCALE,
      type: "website",
      images: [
        {
          url: ogImage,
          width: CREW_OG_WIDTH,
          height: CREW_OG_HEIGHT,
          alt: ogImageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${ogTitle} · ${SITE_NAME}`,
      description,
      images: [ogImage],
    },
  };
}

export default async function LiveRoomPage({ params }: PageProps) {
  const { key } = await params;
  const [bundle, session, officialAll] = await Promise.all([
    getBundle(key),
    getSession(),
    loadOfficialRecords({ includeDeleted: false, limit: 500 }),
  ]);
  if (!bundle) notFound();

  const viewer = {
    memberId: session?.member.id ?? null,
    memberName: session?.member.name ?? "",
    canManage: canManageLiveRoom(session, bundle.room),
    crewName: session?.crew?.name ?? null,
  };
  const shareUrl = `${SITE_URL}/live/${bundle.room.share_code}`;
  // 이 대회방과 매칭되는 공식기록만 골라 완주 기록 · 기록증 섹션에 전달 (실측 골인 기록은 클라이언트에서 합친다)
  const officialFinishRecords = officialFinishRecordsForRoom(
    bundle.room,
    officialAll.map((r) => ({
      id: r.id,
      memberId: r.memberId,
      memberName: r.memberName,
      crewName: r.crewName,
      distance: r.distance,
      recordSeconds: r.recordSeconds,
      raceName: r.raceName,
      raceDate: r.raceDate,
    })),
  );

  return (
    <LiveRoomClient
      initialBundle={bundle}
      viewer={viewer}
      shareUrl={shareUrl}
      serverNowMs={liveNowMs()}
      officialFinishRecords={officialFinishRecords}
    />
  );
}
