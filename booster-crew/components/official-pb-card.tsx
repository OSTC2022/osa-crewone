"use client";

import Link from "next/link";
import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";

export type OfficialPbItem = {
  id: string;
  distance: "full" | "half" | "10k" | "5k";
  distanceLabel: string;
  timeLabel: string;
  paceLabel: string;
  raceName: string;
  raceDateLabel: string;
  proofUrl: string | null;
};

const DISTANCE_KM: Record<OfficialPbItem["distance"], string> = {
  full: "42.195KM",
  half: "21.0975KM",
  "10k": "10KM",
  "5k": "5KM",
};

/* ── 이미지 저장(1080×1350 PNG) — 순수 Canvas 2D ───────────────────── */

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  baseSize: number,
  family: string,
  maxWidth: number,
): number {
  let size = baseSize;
  ctx.font = `${weight} ${size}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && size > 24) {
    size -= 4;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of Array.from(text)) {
    if (cur && ctx.measureText(cur + ch).width > maxWidth) {
      out.push(cur);
      cur = ch === " " ? "" : ch;
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function renderOfficialPbPng(input: {
  hero: OfficialPbItem;
  others: OfficialPbItem[];
  memberName: string;
  crewName: string;
  labels: {
    badgeSub: string;
    verified: string;
    pace: string;
    watermark: string;
    canvasError: string;
    pngError: string;
  };
}): Promise<Blob> {
  const { hero, others, memberName, crewName, labels } = input;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(labels.canvasError);

  const bodyFont = getComputedStyle(document.body).fontFamily || "sans-serif";
  const monoFont =
    'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

  // 1) 딥 네이비 → 로열 블루 → 시안 메탈릭 그라데이션
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#050f2a");
  bg.addColorStop(0.36, "#0a2463");
  bg.addColorStop(0.64, "#1450b8");
  bg.addColorStop(0.85, "#1a9fe0");
  bg.addColorStop(1, "#3fd0f0");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 은은한 빛 번짐
  let glow = ctx.createRadialGradient(960, 110, 0, 960, 110, 580);
  glow.addColorStop(0, "rgba(125, 211, 252, 0.42)");
  glow.addColorStop(1, "rgba(125, 211, 252, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  glow = ctx.createRadialGradient(60, 1280, 0, 60, 1280, 580);
  glow.addColorStop(0, "rgba(37, 99, 235, 0.5)");
  glow.addColorStop(1, "rgba(37, 99, 235, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 포일 광택 라인
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 7);
  for (let i = -8; i <= 8; i += 1) {
    const x = i * 140;
    const line = ctx.createLinearGradient(x, -H, x + 60, H);
    line.addColorStop(0, "rgba(255,255,255,0)");
    line.addColorStop(0.5, i % 3 === 0 ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.05)");
    line.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = line;
    ctx.fillRect(x, -H, i % 3 === 0 ? 10 : 4, H * 2);
  }
  ctx.restore();

  // 인터로킹 트랙을 닮은 배경 링
  ctx.save();
  ctx.translate(905, 255);
  ctx.rotate(-0.35);
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 250 - i * 58, 130 - i * 30, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,255,255,${0.07 + i * 0.015})`;
    ctx.lineWidth = 20 - i * 3;
    ctx.stroke();
  }
  ctx.restore();

  // 골드·스카이 프레임
  const frame = ctx.createLinearGradient(0, 0, W, H);
  frame.addColorStop(0, "rgba(255, 228, 150, 0.88)");
  frame.addColorStop(0.5, "rgba(255, 255, 255, 0.22)");
  frame.addColorStop(1, "rgba(125, 211, 252, 0.72)");
  roundRect(ctx, 34, 34, W - 68, H - 68, 64);
  ctx.strokeStyle = frame;
  ctx.lineWidth = 4;
  ctx.stroke();
  roundRect(ctx, 52, 52, W - 104, H - 104, 50);
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 헤더 — CrewOne 심볼(흰 라운드 타일) + 워드마크
  const logo = await loadImage("/crewone-symbol.png?v=9");
  const boxX = 84;
  const boxY = 86;
  const boxS = 108;
  roundRect(ctx, boxX, boxY, boxS, boxS, 30);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  if (logo) {
    ctx.drawImage(logo, boxX + 12, boxY + 12, boxS - 24, boxS - 24);
  } else {
    ctx.strokeStyle = "#2563eb";
    ctx.lineWidth = 9;
    roundRect(ctx, boxX + 22, boxY + 32, 54, 42, 21);
    ctx.stroke();
    roundRect(ctx, boxX + 36, boxY + 44, 54, 42, 21);
    ctx.stroke();
  }
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `900 54px ${bodyFont}`;
  const crewW = ctx.measureText("Crew").width;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("Crew", 214, 152);
  ctx.fillStyle = "#7dd3fc";
  ctx.fillText("One", 214 + crewW, 152);
  ctx.font = `800 22px ${bodyFont}`;
  ctx.fillStyle = "rgba(186, 230, 253, 0.85)";
  ctx.fillText("OFFICIAL PB CARD", 218, 190);

  // 골드 인증 배지
  const badgeW = 420;
  const badgeH = 104;
  const badgeX = W - 84 - badgeW;
  const badgeY = 88;
  const gold = ctx.createLinearGradient(0, badgeY, 0, badgeY + badgeH);
  gold.addColorStop(0, "#fff3c4");
  gold.addColorStop(0.5, "#fbd46b");
  gold.addColorStop(1, "#e7a21b");
  roundRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#3b2500";
  ctx.font = `900 27px ${bodyFont}`;
  ctx.fillText("★ OFFICIAL VERIFIED", badgeX + badgeW / 2, badgeY + 46);
  ctx.font = `800 25px ${bodyFont}`;
  ctx.fillStyle = "rgba(59, 37, 0, 0.82)";
  ctx.fillText(labels.badgeSub, badgeX + badgeW / 2, badgeY + 82);
  ctx.textAlign = "left";

  // 종목 칩 + 기록증 인증 칩
  const chipText = `${hero.distanceLabel.toUpperCase()} · ${DISTANCE_KM[hero.distance]}`;
  ctx.font = `800 30px ${bodyFont}`;
  const chipW = ctx.measureText(chipText).width + 60;
  roundRect(ctx, 84, 300, chipW, 62, 31);
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#e0f2fe";
  ctx.fillText(chipText, 114, 342);

  const verifyText = labels.verified;
  ctx.font = `800 26px ${bodyFont}`;
  const verifyW = ctx.measureText(verifyText).width + 44;
  if (84 + chipW + 16 + verifyW <= W - 84) {
    roundRect(ctx, 84 + chipW + 16, 306, verifyW, 50, 25);
    ctx.fillStyle = "rgba(52, 211, 153, 0.2)";
    ctx.fill();
    ctx.fillStyle = "#a7f3d0";
    ctx.fillText(verifyText, 84 + chipW + 16 + 22, 340);
  }

  // 대형 기록 시간
  fitFont(ctx, hero.timeLabel, 900, 190, monoFont, W - 168);
  const timeGrad = ctx.createLinearGradient(84, 380, 84, 580);
  timeGrad.addColorStop(0, "#ffffff");
  timeGrad.addColorStop(1, "#bfdbfe");
  ctx.shadowColor = "rgba(2, 12, 42, 0.55)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = timeGrad;
  ctx.fillText(hero.timeLabel, 84, 548);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.font = `700 34px ${bodyFont}`;
  ctx.fillStyle = "#bae6fd";
  ctx.fillText(formatMessage(labels.pace, { pace: hero.paceLabel }), 88, 614);

  // 구분선
  const divider = ctx.createLinearGradient(84, 0, W - 84, 0);
  divider.addColorStop(0, "rgba(255,255,255,0.45)");
  divider.addColorStop(1, "rgba(255,255,255,0.04)");
  ctx.fillStyle = divider;
  ctx.fillRect(84, 650, W - 168, 2);

  // 대회 정보
  ctx.font = `800 24px ${bodyFont}`;
  ctx.fillStyle = "rgba(147, 197, 253, 0.9)";
  ctx.fillText("RACE", 84, 700);

  ctx.font = `900 54px ${bodyFont}`;
  ctx.fillStyle = "#ffffff";
  const raceLines = wrapText(ctx, hero.raceName, W - 168);
  const displayLines = raceLines.slice(0, 2);
  if (raceLines.length > 2) {
    let last = displayLines[1] ?? "";
    while (last.length > 1 && ctx.measureText(`${last}…`).width > W - 168) {
      last = last.slice(0, -1);
    }
    displayLines[1] = `${last}…`;
  }
  let ry = 762;
  for (const line of displayLines) {
    ctx.fillText(line, 84, ry);
    ry += 64;
  }
  const dateY = ry + 4;
  ctx.font = `700 32px ${bodyFont}`;
  ctx.fillStyle = "rgba(203, 213, 225, 0.95)";
  ctx.fillText(`DATE  ${hero.raceDateLabel}`, 84, dateY);

  // 회원 · 크루
  const memberY = dateY + 84;
  ctx.fillStyle = divider;
  ctx.fillRect(84, memberY - 46, W - 168, 2);
  ctx.font = `800 24px ${bodyFont}`;
  ctx.fillStyle = "rgba(147, 197, 253, 0.9)";
  ctx.fillText("OFFICIAL FINISHER", 84, memberY);
  ctx.font = `900 60px ${bodyFont}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(memberName, 84, memberY + 68, W - 168);
  ctx.font = `700 36px ${bodyFont}`;
  ctx.fillStyle = "rgba(186, 230, 253, 0.92)";
  ctx.fillText(crewName, 84, memberY + 120, W - 168);

  // 다른 종목 공식 인증 기록 미니 칩
  if (others.length > 0) {
    let cx = 84;
    const chipY = memberY + 158;
    ctx.font = `800 30px ${bodyFont}`;
    for (const r of others) {
      const label = `${r.distanceLabel.toUpperCase()}  ${r.timeLabel}`;
      const cw = ctx.measureText(label).width + 48;
      if (cx + cw > W - 84) break;
      roundRect(ctx, cx, chipY, cw, 58, 29);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, cx + 24, chipY + 39);
      cx += cw + 14;
    }
  }

  // 워터마크
  ctx.font = `900 34px ${bodyFont}`;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillText("crewone.co.kr", 84, H - 78);
  ctx.font = `700 26px ${bodyFont}`;
  ctx.fillStyle = "rgba(186, 230, 253, 0.75)";
  ctx.textAlign = "right";
  ctx.fillText(labels.watermark, W - 84, H - 78);
  ctx.textAlign = "left";

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(labels.pngError));
    }, "image/png");
  });
}

/* ── 카드 UI ───────────────────────────────────────────────────── */

export function OfficialPbCard({
  hero,
  others,
  memberName,
  crewName,
}: {
  hero: OfficialPbItem;
  others: OfficialPbItem[];
  memberName: string;
  crewName: string;
}) {
  const { m } = useI18n();
  const pb = m.pbCard;
  const [saving, setSaving] = useState(false);
  const proofHref = hero.proofUrl ?? `/ranking?event=${hero.distance}&me=1`;

  async function onSaveImage() {
    if (saving) return;
    setSaving(true);
    try {
      const blob = await renderOfficialPbPng({
        hero,
        others,
        memberName,
        crewName,
        labels: {
          badgeSub: pb.badgeSub,
          verified: pb.verified,
          pace: pb.pace,
          watermark: pb.watermark,
          canvasError: pb.canvasError,
          pngError: pb.pngError,
        },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `crewone-official-pb-${hero.distance}-${hero.timeLabel.replace(/[:.]/g, "-")}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      console.error("[official-pb-card] image save failed", err);
      window.alert(pb.saveFailed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <article
      data-testid="official-pb-card"
      className="relative flex w-full flex-1 flex-col overflow-hidden rounded-3xl border border-amber-200/70 p-5 text-white shadow-[0_24px_60px_-28px_rgba(8,47,120,0.85)] sm:p-6"
      style={{
        background:
          "linear-gradient(135deg, #050f2a 0%, #0a2463 34%, #1450b8 62%, #1a9fe0 84%, #3fd0f0 100%)",
      }}
    >
      {/* 메탈릭 포일 광택 · 배경 장식 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden="true">
        <div
          className="absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/20 to-transparent"
          style={{ animation: "official-pb-shine 5.5s ease-in-out infinite" }}
        />
        <div className="absolute -top-24 -right-20 h-64 w-64 rounded-full bg-cyan-300/30 blur-3xl" />
        <div className="absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-blue-500/30 blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(115deg, rgba(255,255,255,0.55) 0px, rgba(255,255,255,0.55) 1px, transparent 1px, transparent 42px)",
          }}
        />
        <div className="absolute inset-[10px] rounded-[20px] border border-white/15" />
      </div>

      <div className="relative flex flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white shadow-[0_8px_20px_-8px_rgba(0,0,0,0.6)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/crewone-symbol.png?v=9" alt="" className="h-8 w-8 object-contain" />
            </span>
            <div className="min-w-0 leading-none">
              <div className="text-[15px] font-extrabold tracking-tight">
                <span className="text-white">Crew</span>
                <span className="text-sky-300">One</span>
              </div>
              <div className="mt-1 text-[8px] font-extrabold tracking-[0.12em] whitespace-nowrap text-sky-200/80 sm:text-[8.5px] sm:tracking-[0.2em]">
                OFFICIAL PB CARD
              </div>
            </div>
          </div>
          <span
            data-testid="official-pb-badge"
            className="inline-flex shrink-0 items-center rounded-full bg-gradient-to-b from-amber-100 via-amber-300 to-amber-500 px-2 py-1 text-[8.5px] font-black tracking-wide whitespace-nowrap text-amber-950 shadow-[0_6px_18px_-8px_rgba(245,166,35,0.9)]"
          >
            {pb.badge}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-1.5">
          <span
            data-testid="official-pb-distance"
            className="rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-[10.5px] font-extrabold tracking-wider text-sky-100"
          >
            {hero.distanceLabel.toUpperCase()} · {DISTANCE_KM[hero.distance]}
          </span>
          <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
            {pb.verified}
          </span>
        </div>

        <div
          data-testid="official-pb-time"
          className="mt-2 font-mono text-[44px] leading-none font-black tracking-tight text-white tabular-nums drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)] sm:text-[50px]"
        >
          {hero.timeLabel}
        </div>
        <div className="mt-1.5 text-[11.5px] font-bold text-sky-200">
          {formatMessage(pb.pace, { pace: hero.paceLabel })}
        </div>

        <div className="mt-4 rounded-2xl border border-white/15 bg-white/[0.08] px-3.5 py-3 backdrop-blur-sm">
          <div className="text-[9px] font-extrabold tracking-[0.18em] text-sky-300/80">RACE</div>
          <div
            data-testid="official-pb-race"
            className="mt-1 line-clamp-2 text-[14px] leading-snug font-extrabold break-keep text-white"
            title={hero.raceName}
          >
            {hero.raceName}
          </div>
          <div data-testid="official-pb-date" className="mt-1 text-[11px] font-semibold text-sky-100/80">
            DATE · {hero.raceDateLabel}
          </div>
        </div>

        <div className="mt-4 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[9px] font-extrabold tracking-[0.18em] text-sky-300/80">
              OFFICIAL FINISHER
            </div>
            <div
              data-testid="official-pb-member"
              className="mt-1 truncate text-[20px] leading-tight font-black text-white"
            >
              {memberName}
            </div>
            <div data-testid="official-pb-crew" className="mt-0.5 truncate text-[11.5px] font-bold text-sky-100/85">
              {crewName}
            </div>
          </div>
          <div className="shrink-0 text-right text-[8px] font-extrabold tracking-[0.18em] text-sky-200/70">
            CREW ONE
            <br />
            OFFICIAL
          </div>
        </div>

        {others.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5" data-testid="official-pb-other-chips">
            {others.map((r) => (
              <span
                key={r.id}
                data-testid={`official-pb-chip-${r.distance}`}
                className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[10.5px] font-extrabold text-white"
              >
                <span className="text-sky-300">{r.distanceLabel.toUpperCase()}</span>
                <span className="font-mono tabular-nums">{r.timeLabel}</span>
              </span>
            ))}
          </div>
        )}

        <div className="mt-auto pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={proofHref}
              target={hero.proofUrl ? "_blank" : undefined}
              rel={hero.proofUrl ? "noopener noreferrer" : undefined}
              data-testid="official-pb-proof-link"
              className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-[11.5px] font-extrabold text-blue-800 shadow-sm transition hover:bg-sky-50"
            >
              {pb.proofLink}
            </Link>
            <Link
              href={`/ranking?event=${hero.distance}&me=1`}
              data-testid="official-pb-ranking-link"
              className="inline-flex items-center gap-1 rounded-xl border border-white/30 bg-white/10 px-3 py-2 text-[11.5px] font-extrabold text-white transition hover:bg-white/20"
            >
              {pb.rankingLink}
            </Link>
            <button
              type="button"
              data-testid="official-pb-save-button"
              onClick={onSaveImage}
              disabled={saving}
              className="ml-auto inline-flex items-center gap-1 rounded-xl border border-amber-200/70 bg-gradient-to-b from-amber-200/95 to-amber-400/95 px-3 py-2 text-[11.5px] font-extrabold text-amber-950 shadow-[0_8px_20px_-10px_rgba(245,166,35,0.9)] transition hover:brightness-105 disabled:opacity-60"
            >
              {saving ? pb.saving : pb.save}
            </button>
          </div>
          <div className="mt-2 text-center text-[9px] font-bold tracking-[0.18em] text-sky-200/60">
            {pb.footer}
          </div>
        </div>
      </div>
    </article>
  );
}
