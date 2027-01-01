/**
 * 크루원(CrewOne) — 크루별 OG(카톡 미리보기) 카드 렌더러 (Satori · next/og)
 *
 *  · 왼쪽: 크루의 실제 엠블럼(대표 사진)을 흰 링 + 그림자 원형 프레임에 선명하게.
 *          엠블럼이 없으면 크루 대표색 → 브랜드 블루 그라데이션 원에 크루명 앞 2글자 모노그램.
 *  · 오른쪽: 작은 라벨(주간 훈련표 · 정기런 …) + 크루 이름(크게) + 일정 줄(날짜 범위·다음 정기런) + 보조 한 줄.
 *  · 아래: 안내 문구(왼쪽) · CrewOne 워터마크(오른쪽).
 *  · 1200×630 PNG · 한글 폰트 Pretendard(public/fonts/crew-og) · 캐시 헤더는 CREW_OG_CACHE_CONTROL.
 */
import { ImageResponse } from "next/og";

import {
  CREW_OG_CACHE_CONTROL,
  CREW_OG_HEIGHT,
  CREW_OG_WIDTH,
  clampCrewOgLine,
  clampCrewOgTitle,
  crewOgInitials,
  crewOgSubtitleFontSize,
  crewOgTitleFontSize,
  sanitizeCrewOgColor,
} from "@/lib/crew-og";
import { loadCrewOgFonts } from "@/lib/crew-og-server";

export type CrewOgCardModel = {
  crewName: string;
  crewColor?: string | null;
  /** Satori 가 그릴 수 있는 PNG 데이터 URL (lib/crew-og-server.loadCrewEmblemDataUrl) — 없으면 모노그램 */
  emblemDataUrl?: string | null;
  /** 작은 라벨 — "주간 훈련표" · "정기런" · "크루 캘린더" · "라이브 트래킹" */
  eyebrow: string;
  /** 큰 제목 아래 첫 줄 — 주간 범위 · 다음 정기런 일시 */
  subtitle?: string | null;
  /** 보조 한 줄 — 장소 · 거리/페이스 · 상태 */
  detail?: string | null;
  /** 아래 왼쪽 안내 문구 */
  footnote?: string | null;
};

const TITLE_COLOR = "#0f172a";
const SUBTITLE_COLOR = "#334155";
const DETAIL_COLOR = "#64748b";
const BRAND_BLUE = "#2563eb";

/** 크루별 OG 카드 한 장 → ImageResponse (1200×630 PNG) */
export async function renderCrewOgResponse(model: CrewOgCardModel, origin?: string | null): Promise<ImageResponse> {
  const fonts = await loadCrewOgFonts(origin);
  const color = sanitizeCrewOgColor(model.crewColor);
  const title = clampCrewOgTitle(model.crewName);
  const titleSize = crewOgTitleFontSize(title);
  const initials = crewOgInitials(model.crewName);
  const emblem = model.emblemDataUrl || null;
  const eyebrow = clampCrewOgLine(model.eyebrow, 18);
  const subtitle = clampCrewOgLine(model.subtitle, 44);
  const detail = clampCrewOgLine(model.detail, 52);
  const footnote = clampCrewOgLine(model.footnote, 40);
  const subtitleSize = crewOgSubtitleFontSize(subtitle);

  const element = (
    <div
      style={{
        width: CREW_OG_WIDTH,
        height: CREW_OG_HEIGHT,
        display: "flex",
        position: "relative",
        overflow: "hidden",
        background: "linear-gradient(135deg, #eff6ff 0%, #dbeafe 48%, #f8fafc 100%)",
        fontFamily: "Pretendard",
        color: TITLE_COLOR,
      }}
    >
      {/* 상단 크루 대표색 → 브랜드 블루 포인트 바 */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: CREW_OG_WIDTH,
          height: 14,
          display: "flex",
          background: `linear-gradient(90deg, ${color} 0%, ${BRAND_BLUE} 68%, #93c5fd 100%)`,
        }}
      />
      {/* 배경 장식 원 */}
      <div
        style={{
          position: "absolute",
          right: -140,
          top: -120,
          width: 420,
          height: 420,
          borderRadius: 210,
          display: "flex",
          background: "rgba(37, 99, 235, 0.08)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: -110,
          bottom: -170,
          width: 400,
          height: 400,
          borderRadius: 200,
          display: "flex",
          background: "rgba(37, 99, 235, 0.06)",
        }}
      />

      {/* 본문 — 엠블럼 + 글 */}
      <div
        style={{
          position: "relative",
          width: CREW_OG_WIDTH,
          height: CREW_OG_HEIGHT,
          display: "flex",
          alignItems: "center",
          gap: 52,
          padding: "58px 64px 92px 72px",
        }}
      >
        {/* 엠블럼 프레임 */}
        <div
          style={{
            width: 340,
            height: 340,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              width: 340,
              height: 340,
              borderRadius: 170,
              padding: 13,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "linear-gradient(135deg, #ffffff 0%, #e0f2fe 100%)",
              boxShadow: "0 28px 60px -24px rgba(37, 99, 235, 0.55)",
            }}
          >
            <div
              style={{
                width: 314,
                height: 314,
                borderRadius: 157,
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: emblem ? "#ffffff" : `linear-gradient(135deg, ${color} 0%, ${BRAND_BLUE} 100%)`,
              }}
            >
              {emblem ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={emblem}
                  width={314}
                  height={314}
                  alt=""
                  style={{ width: 314, height: 314, objectFit: "cover" }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 314,
                    height: 314,
                    fontSize: 112,
                    fontWeight: 800,
                    color: "#ffffff",
                    letterSpacing: -2,
                  }}
                >
                  {initials}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 텍스트 */}
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: "flex",
              alignSelf: "flex-start",
              alignItems: "center",
              background: BRAND_BLUE,
              color: "#ffffff",
              fontSize: 30,
              fontWeight: 700,
              lineHeight: 1.2,
              padding: "9px 24px",
              borderRadius: 999,
            }}
          >
            {eyebrow}
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 22,
              fontSize: titleSize,
              fontWeight: 800,
              lineHeight: 1.14,
              letterSpacing: -2,
              color: TITLE_COLOR,
              wordBreak: "keep-all",
            }}
          >
            {title}
          </div>
          {subtitle ? (
            <div
              style={{
                display: "flex",
                marginTop: 16,
                fontSize: subtitleSize,
                fontWeight: 700,
                lineHeight: 1.25,
                color: SUBTITLE_COLOR,
              }}
            >
              {subtitle}
            </div>
          ) : null}
          {detail ? (
            <div
              style={{
                display: "flex",
                marginTop: 8,
                fontSize: 28,
                fontWeight: 700,
                lineHeight: 1.3,
                color: DETAIL_COLOR,
              }}
            >
              {detail}
            </div>
          ) : null}
        </div>
      </div>

      {/* 아래 왼쪽 안내 문구 */}
      {footnote ? (
        <div
          style={{
            position: "absolute",
            left: 72,
            bottom: 42,
            display: "flex",
            alignItems: "center",
            fontSize: 26,
            fontWeight: 700,
            color: DETAIL_COLOR,
          }}
        >
          {footnote}
        </div>
      ) : null}

      {/* CrewOne 워터마크 */}
      <div
        style={{
          position: "absolute",
          right: 56,
          bottom: 40,
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div style={{ width: 16, height: 16, borderRadius: 8, display: "flex", background: BRAND_BLUE }} />
        <div style={{ display: "flex", fontSize: 30, fontWeight: 800, color: BRAND_BLUE }}>CrewOne</div>
      </div>
    </div>
  );

  const response = new ImageResponse(element, {
    width: CREW_OG_WIDTH,
    height: CREW_OG_HEIGHT,
    fonts,
  });
  response.headers.set("Cache-Control", CREW_OG_CACHE_CONTROL);
  return response;
}
