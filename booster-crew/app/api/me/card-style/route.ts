import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession } from "@/lib/api";
import { loadMemberBadges } from "@/lib/badges-server";
import { avatarFrameProgress, getAvatarFrame } from "@/lib/avatar-frames";
import {
  CARD_DISPLAY_SCHEMA_VERSION,
  CARD_MAX_PICKED_BADGES,
  cardTierLockLabel,
  cardUnlockStats,
  getFrame,
  getPbTone,
  getTopColor,
  isCardTierUnlocked,
  normalizeCardDday,
  parseCardCustomization,
} from "@/lib/card-custom";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * MY CARD 꾸미기 저장 (본인만)
 *  · 요청: { topColor, frame, pbTone, avatarFrame, badgeIds[], hidden[] }
 *  · 해금 조건(뱃지 5개 / 뱃지 15개 또는 월 100km / Sub-3 또는 뱃지 25개)을 서버에서 재검증한다.
 *  · 개인 원형 프로필 테두리(avatarFrame)도 개인 업적(뱃지·이번 달/누적 km·출석·Sub-3)으로 서버에서 재검증해
 *    미달이면 403 + 조건·진행률 메시지를 돌렸다.
 *  · 대표 뱃지는 획득한 개인 뱃지 중 최대 1개만 저장한다(카드 뱃지 줄에 1순위 1개만 표시 · 예전 배열은 맨 앞 1개만 유지).
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member } = auth.session;

  const body = await readJsonBody(request);
  const parsed = parseCardCustomization(body);

  const db = getDb();
  // 운영자(총관리자) 테스터 혜택 — card_customization.adminUnlockAll === true 면 잠금 조건 없이 모든 옵션 저장 허용
  const { data: memberRow } = await db
    .from("crew_members")
    .select("card_customization")
    .eq("id", member.id)
    .maybeSingle();
  const existing = parseCardCustomization((memberRow as { card_customization?: unknown } | null)?.card_customization);
  const unlockAll = existing.adminUnlockAll === true;
  const { badges, summary, community } = await loadMemberBadges(db, {
    id: member.id,
    crew_id: member.crew_id,
    team_id: member.team_id,
  });
  const stats = {
    ...cardUnlockStats({
      badges,
      monthKm: summary.monthKm,
      pbFull: member.pb_full,
      totalKm: summary.totalKm,
      totalRuns: summary.totalRuns,
      attendanceCount: community.attendanceCount,
    }),
    unlockAll,
  };

  const top = getTopColor(parsed.topColor);
  if (!isCardTierUnlocked(top.tier, stats)) {
    return jsonError(`아직 잠긴 색상입니다. ${cardTierLockLabel(top.tier)}`, 403);
  }
  const frame = getFrame(parsed.frame);
  if (!isCardTierUnlocked(frame.tier, stats)) {
    return jsonError(`아직 잠긴 테두리입니다. ${cardTierLockLabel(frame.tier)}`, 403);
  }
  const tone = getPbTone(parsed.pbTone);
  if (!isCardTierUnlocked(tone.tier, stats)) {
    return jsonError(`아직 잠긴 PB 배너입니다. ${cardTierLockLabel(tone.tier)}`, 403);
  }
  // 개인 원형 프로필 테두리 — 미달이면 403 + 해금 조건·현재 진행률을 함께 돌려 준다
  const avatarFrame = getAvatarFrame(parsed.avatarFrame);
  const avatarFrameState = avatarFrameProgress(avatarFrame, stats);
  if (!avatarFrameState.unlocked) {
    return jsonError(
      `아직 잠긴 원형 프로필 테두리입니다. 해금 조건 · ${avatarFrameState.condition} — ${avatarFrameState.progressText}`,
      403,
    );
  }

  // ⏳ MY CARD D-Day 알약 배지 — card_customization.dday { enabled, title, targetDate }
  //  · 본문에 dday 키가 없으면 기존 저장값 유지(구버전 클라이언트 저장 호환)
  const hasDdayKey = Object.prototype.hasOwnProperty.call(body, "dday");
  const rawDday = body.dday && typeof body.dday === "object" ? (body.dday as Record<string, unknown>) : null;
  const dday = hasDdayKey ? normalizeCardDday(body.dday) : (existing.dday ?? null);
  if (dday && dday.enabled) {
    if (!dday.title) return jsonError("D-Day 제목을 입력해 주세요. (24자 이내)", 400);
    const rawDate = rawDday && typeof rawDday.targetDate === "string" ? rawDday.targetDate.trim() : "";
    if (!dday.targetDate) return jsonError("D-Day 날짜를 YYYY-MM-DD 형식으로 선택해 주세요.", 400);
    if (rawDate && rawDate.slice(0, 10) !== dday.targetDate) {
      return jsonError("D-Day 날짜를 YYYY-MM-DD 형식으로 선택해 주세요.", 400);
    }
  }

  const earnedIds = new Set(badges.filter((b) => b.earned).map((b) => b.id));
  const badgeIds: string[] = [];
  for (const id of parsed.badgeIds) {
    if (!earnedIds.has(id) || badgeIds.includes(id)) continue;
    badgeIds.push(id);
    if (badgeIds.length >= CARD_MAX_PICKED_BADGES) break;
  }

  const next = {
    topColor: top.id,
    frame: frame.id,
    pbTone: tone.id,
    avatarFrame: avatarFrame.id,
    badgeIds,
    hidden: parsed.hidden,
    // 표시 항목 스키마 버전 — 이후에는 새 3종 기본값을 다시 덮어쓰지 않는다
    displayVersion: CARD_DISPLAY_SCHEMA_VERSION,
    // 운영자 해금 플래그·메모는 꾸미기 저장 때도 그대로 보존한다
    ...(unlockAll ? { adminUnlockAll: true } : {}),
    ...(existing.unlockNote ? { unlockNote: existing.unlockNote } : {}),
    ...(dday ? { dday } : {}),
  };

  const { error } = await db
    .from("crew_members")
    .update({ card_customization: next, updated_at: new Date().toISOString() })
    .eq("id", member.id);
  if (error) {
    console.error("[me/card-style] update", error.message);
    return jsonError("카드 꾸미기를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }

  // 홈 MY CARD · 프로필 모달 · 멤버 탭 등에서 즉시 최신 꾸미기로 보이도록 캐시 무효화
  revalidatePath("/", "layout");
  revalidatePath("/home");
  revalidatePath("/account");
  revalidatePath("/me");
  revalidatePath("/lounge");
  revalidatePath("/board");
  revalidatePath("/crews", "layout");
  return jsonOk({ cardCustomization: next, stats });
}
