import { getDb } from "@/lib/supabase";
import { resolveMemberAvatarUrls } from "@/lib/avatar-proxy-server";
import { hasBlockedMember } from "@/lib/blocks";
import {
  excludeActorMemberIds,
  filterMemberIdsByCategoryPrefs,
  type MemberPrefRow,
  type NotificationCategory,
} from "@/lib/notification-shared";
import { sendWebPushToMembers, type PushSendResult } from "@/lib/push";

/**
 * 크루원 소셜 — 프로필 카드 좋아요 · 작성자 글 알림 구독 · 인앱 알림(🔔)
 *  · crew_profile_likes      : 프로필 카드 좋아요 (대상 · 누른 회원 unique)
 *  · crew_author_subscriptions: 작성자 글 알림 구독 (작성자 · 구독자 unique)
 *  · crew_notifications      : 인앱 알림함
 *  · 테이블은 RLS 전면 차단 → 이 모듈(서버)에서만 접근한다.
 */

export type MemberSocialState = {
  likeCount: number;
  likedByMe: boolean;
  subscriberCount: number;
  subscribedByMe: boolean;
  isSelf: boolean;
  blockedByMe: boolean;
};

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
  actorName: string | null;
  actorAvatarUrl: string | null;
};

type CountResult = { count: number | null };

function countOf(res: unknown): number {
  return (res as CountResult | null)?.count ?? 0;
}

/** 프로필 카드의 좋아요·구독 상태를 한 번에 조회 (4개 경량 조회 병렬) */
export async function getMemberSocialState(
  targetMemberId: string,
  viewerId: string | null,
): Promise<MemberSocialState> {
  const db = getDb();
  const [likesRes, subsRes, likedRes, subRes, blockedByMe] = await Promise.all([
    db
      .from("crew_profile_likes")
      .select("id", { count: "exact", head: true })
      .eq("target_member_id", targetMemberId),
    db
      .from("crew_author_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("author_member_id", targetMemberId),
    viewerId
      ? db
          .from("crew_profile_likes")
          .select("id")
          .eq("target_member_id", targetMemberId)
          .eq("liker_member_id", viewerId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    viewerId
      ? db
          .from("crew_author_subscriptions")
          .select("id")
          .eq("author_member_id", targetMemberId)
          .eq("subscriber_member_id", viewerId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    hasBlockedMember(viewerId, targetMemberId),
  ]);
  return {
    likeCount: countOf(likesRes),
    likedByMe: Boolean((likedRes as { data?: { id?: string } | null }).data?.id),
    subscriberCount: countOf(subsRes),
    subscribedByMe: Boolean((subRes as { data?: { id?: string } | null }).data?.id),
    isSelf: Boolean(viewerId && viewerId === targetMemberId),
    blockedByMe,
  };
}

export type ToggleResult =
  | { ok: true; liked?: boolean; likeCount?: number; subscribed?: boolean; subscriberCount?: number }
  | { ok: false; error: string; status?: number };

/** 프로필 카드 ❤️ 좋아요 토글 — 본인 카드도 허용(요청: 내 카드 눌러서 좋아요) */
export async function toggleProfileLike(likerId: string, targetId: string): Promise<ToggleResult> {
  const db = getDb();
  const { data: target } = await db.from("crew_members").select("id").eq("id", targetId).maybeSingle();
  if (!target) return { ok: false, error: "회원을 찾을 수 없습니다.", status: 404 };

  const { data: existing } = await db
    .from("crew_profile_likes")
    .select("id")
    .eq("target_member_id", targetId)
    .eq("liker_member_id", likerId)
    .maybeSingle();

  if (existing?.id) {
    const { error } = await db.from("crew_profile_likes").delete().eq("id", existing.id);
    if (error) return { ok: false, error: "좋아요를 취소하지 못했습니다.", status: 500 };
  } else {
    const { error } = await db
      .from("crew_profile_likes")
      .insert({ target_member_id: targetId, liker_member_id: likerId });
    if (error && error.code !== "23505") {
      console.error("[social] like insert", error.message);
      return { ok: false, error: "좋아요를 저장하지 못했습니다.", status: 500 };
    }
  }

  const { count } = await db
    .from("crew_profile_likes")
    .select("id", { count: "exact", head: true })
    .eq("target_member_id", targetId);
  return { ok: true, liked: !existing?.id, likeCount: count ?? 0 };
}

/** 🔔 작성자 글 알림 구독 토글 — 본인 구독은 불가 */
export async function toggleAuthorSubscription(
  subscriberId: string,
  authorId: string,
): Promise<ToggleResult> {
  if (subscriberId === authorId) {
    return { ok: false, error: "내 글은 직접 쓰니 팔로우할 필요가 없어요.", status: 400 };
  }
  const db = getDb();
  const { data: author } = await db.from("crew_members").select("id").eq("id", authorId).maybeSingle();
  if (!author) return { ok: false, error: "회원을 찾을 수 없습니다.", status: 404 };

  const { data: existing } = await db
    .from("crew_author_subscriptions")
    .select("id")
    .eq("author_member_id", authorId)
    .eq("subscriber_member_id", subscriberId)
    .maybeSingle();

  if (existing?.id) {
    const { error } = await db.from("crew_author_subscriptions").delete().eq("id", existing.id);
    if (error) return { ok: false, error: "팔로우를 해제하지 못했습니다.", status: 500 };
  } else {
    const { error } = await db
      .from("crew_author_subscriptions")
      .insert({ author_member_id: authorId, subscriber_member_id: subscriberId });
    if (error && error.code !== "23505") {
      console.error("[social] subscribe insert", error.message);
      return { ok: false, error: "팔로우를 저장하지 못했습니다.", status: 500 };
    }
    if (!error) {
      // 새 팔로워 소식 (social 카테고리 · 인앱 + 웹 푸시 · 실패해도 팔로우 자체는 성공)
      const follower = await db.from("crew_members").select("name").eq("id", subscriberId).maybeSingle();
      const followerName = (follower.data as { name?: string } | null)?.name ?? "크루원";
      await notifyMembers({
        memberIds: [authorId],
        category: "social",
        type: "new_follower",
        title: `${followerName} 님이 회원님을 팔로우했어요`,
        body: "새 글을 올리면 알림으로 알려 드려요.",
        linkUrl: "/me",
        actorMemberId: subscriberId,
      });
    }
  }

  const { count } = await db
    .from("crew_author_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("author_member_id", authorId);
  return { ok: true, subscribed: !existing?.id, subscriberCount: count ?? 0 };
}

type RawNotificationRow = {
  id: string;
  actor_member_id: string | null;
  type: string;
  title: string;
  body: string | null;
  link_url: string | null;
  is_read: boolean;
  created_at: string;
};

/** 인앱 알림 목록 + 미읽음 개수 — 목록은 최신순 최대 20개 */
export async function listNotifications(
  memberId: string,
  limit = 20,
): Promise<{ items: NotificationItem[]; unreadCount: number }> {
  const db = getDb();
  try {
    const [listRes, countRes] = await Promise.all([
      db
        .from("crew_notifications")
        .select("id, actor_member_id, type, title, body, link_url, is_read, created_at")
        .eq("member_id", memberId)
        .order("created_at", { ascending: false })
        .limit(limit),
      db
        .from("crew_notifications")
        .select("id", { count: "exact", head: true })
        .eq("member_id", memberId)
        .eq("is_read", false),
    ]);
    if (listRes.error) {
      console.error("[social] listNotifications", listRes.error.message);
      return { items: [], unreadCount: countOf(countRes) };
    }
    const rows = (listRes.data as RawNotificationRow[] | null) ?? [];
    const actorIds = Array.from(new Set(rows.map((r) => r.actor_member_id).filter((v): v is string => Boolean(v))));
    const actorMap = new Map<string, { name: string; avatarUrl: string | null }>();
    if (actorIds.length > 0) {
      const [{ data: actors }, avatarUrls] = await Promise.all([
        db.from("crew_members").select("id, name").in("id", actorIds),
        resolveMemberAvatarUrls(actorIds),
      ]);
      for (const a of (actors as { id: string; name: string }[]) ?? []) {
        actorMap.set(a.id, { name: a.name, avatarUrl: avatarUrls.get(a.id) ?? null });
      }
    }
    return {
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        linkUrl: r.link_url,
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
        actorName: r.actor_member_id ? (actorMap.get(r.actor_member_id)?.name ?? null) : null,
        actorAvatarUrl: r.actor_member_id ? (actorMap.get(r.actor_member_id)?.avatarUrl ?? null) : null,
      })),
      unreadCount: countOf(countRes),
    };
  } catch (error) {
    console.error("[social] listNotifications", error instanceof Error ? error.message : error);
    return { items: [], unreadCount: 0 };
  }
}

/** 헤더 종(🔔) 배지용 미읽음 개수 — 실패해도 화면은 그대로 뜬다 */
export async function getUnreadNotificationCount(memberId: string): Promise<number> {
  try {
    const db = getDb();
    const { count } = await db
      .from("crew_notifications")
      .select("id", { count: "exact", head: true })
      .eq("member_id", memberId)
      .eq("is_read", false);
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** 알림 읽음 처리 — id 지정 시 1건, all=true 시 전체 */
export async function markNotificationsRead(
  memberId: string,
  options: { id?: string; all?: boolean },
): Promise<{ unreadCount: number }> {
  const db = getDb();
  if (options.all) {
    await db.from("crew_notifications").update({ is_read: true }).eq("member_id", memberId).eq("is_read", false);
  } else if (options.id) {
    await db
      .from("crew_notifications")
      .update({ is_read: true })
      .eq("member_id", memberId)
      .eq("id", options.id)
      .eq("is_read", false);
  }
  const { count } = await db
    .from("crew_notifications")
    .select("id", { count: "exact", head: true })
    .eq("member_id", memberId)
    .eq("is_read", false);
  return { unreadCount: count ?? 0 };
}

export type NotifyMembersInput = {
  /** 알림 받을 회원 id 목록 (중복·actorMemberId 본인은 자동 제외) */
  memberIds: string[];
  /** 알림 종류 — notification_prefs[category] === false 인 회원은 인앱·푸시 모두 제외 */
  category: NotificationCategory;
  /** crew_notifications.type 값 (기본값 = category) */
  type?: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
  /** 알림을 일으킨 회원 — 작성자 본인에게는 보내지 않는다 */
  actorMemberId?: string | null;
  /** 웹 푸시 tag (같은 tag 는 기기에 1개만 유지) */
  pushTag?: string | null;
};

export type NotifyMembersResult = {
  count: number;
  memberIds: string[];
  push: PushSendResult | null;
};

/**
 * 통합 알림 발송 헬퍼 — 인앱 알림(🔔 crew_notifications) + 웹 푸시를 한 번에.
 *   1) 작성자 본인(actorMemberId) 제외
 *   2) 각 수신자의 notification_prefs[category] !== false 필터링 (OFF 회원은 인앱·푸시 모두 제외)
 *   3) crew_notifications INSERT
 *   4) sendWebPushToMembers(...) — 실패·키 미설정은 no-op, 본 요청에 영향 없음
 *  · 어떤 실패도 던지지 않는다 (non-blocking)
 */
export async function notifyMembers(input: NotifyMembersInput): Promise<NotifyMembersResult> {
  const empty: NotifyMembersResult = { count: 0, memberIds: [], push: null };
  try {
    const candidates = excludeActorMemberIds(input.memberIds ?? [], input.actorMemberId);
    if (candidates.length === 0) return empty;
    const db = getDb();
    const { data, error } = await db
      .from("crew_members")
      .select("id, notification_prefs")
      .in("id", candidates);
    if (error) {
      console.warn("[social] notifyMembers prefs", error.message);
      return empty;
    }
    const recipients = filterMemberIdsByCategoryPrefs(
      candidates,
      (data as MemberPrefRow[] | null) ?? [],
      input.category,
    );
    if (recipients.length === 0) return empty;

    const title = input.title.slice(0, 120);
    const body = input.body ? input.body.slice(0, 200) : null;
    const linkUrl = input.linkUrl ?? null;
    const rows = recipients.map((memberId) => ({
      member_id: memberId,
      actor_member_id: input.actorMemberId ?? null,
      type: input.type ?? input.category,
      title,
      body,
      link_url: linkUrl,
    }));
    const { error: insertError } = await db.from("crew_notifications").insert(rows);
    if (insertError) {
      console.warn("[social] notifyMembers insert", insertError.message);
      return empty;
    }

    let push: PushSendResult | null = null;
    try {
      push = await sendWebPushToMembers(recipients, {
        title,
        body,
        url: linkUrl,
        tag: input.pushTag ?? input.type ?? input.category,
        category: input.category,
      });
    } catch (pushError) {
      console.warn("[social] notifyMembers push", pushError instanceof Error ? pushError.message : pushError);
    }
    return { count: rows.length, memberIds: recipients, push };
  } catch (error) {
    console.warn("[social] notifyMembers", error instanceof Error ? error.message : error);
    return empty;
  }
}

/** 해당 크루의 승인된 전체 크루원 id (주 크루 crew_members + 다중 소속 crew_memberships 합집합) */
export async function getCrewApprovedMemberIds(crewId: string): Promise<string[]> {
  try {
    const db = getDb();
    const ids = new Set<string>();
    const [legacy, memberships] = await Promise.all([
      db.from("crew_members").select("id").eq("crew_id", crewId).eq("join_status", "approved"),
      db.from("crew_memberships").select("member_id").eq("crew_id", crewId).eq("join_status", "approved"),
    ]);
    for (const r of (legacy.data as { id: string }[] | null) ?? []) if (r.id) ids.add(r.id);
    for (const r of (memberships.data as { member_id: string }[] | null) ?? []) if (r.member_id) ids.add(r.member_id);
    return Array.from(ids);
  } catch (error) {
    console.warn("[social] getCrewApprovedMemberIds", error instanceof Error ? error.message : error);
    return [];
  }
}

/** 해당 크루의 크루장·운영진 id (승인된 소속만) */
export async function getCrewAdminMemberIds(crewId: string): Promise<string[]> {
  try {
    const db = getDb();
    const ids = new Set<string>();
    const [legacyAdmins, membershipAdmins] = await Promise.all([
      db
        .from("crew_members")
        .select("id")
        .eq("crew_id", crewId)
        .eq("join_status", "approved")
        .in("crew_role", ["owner", "manager"]),
      db
        .from("crew_memberships")
        .select("member_id")
        .eq("crew_id", crewId)
        .eq("join_status", "approved")
        .in("role", ["owner", "manager"]),
    ]);
    for (const r of (legacyAdmins.data as { id: string }[] | null) ?? []) if (r.id) ids.add(r.id);
    for (const r of (membershipAdmins.data as { member_id: string }[] | null) ?? []) if (r.member_id) ids.add(r.member_id);
    return Array.from(ids);
  } catch (error) {
    console.warn("[social] getCrewAdminMemberIds", error instanceof Error ? error.message : error);
    return [];
  }
}

/** 플랫폼 총관리자(platform_role = 'admin') id 목록 */
export async function getPlatformAdminMemberIds(): Promise<string[]> {
  try {
    const db = getDb();
    const { data } = await db.from("crew_members").select("id").eq("platform_role", "admin");
    return ((data as { id: string }[] | null) ?? []).map((r) => r.id).filter(Boolean);
  } catch (error) {
    console.warn("[social] getPlatformAdminMemberIds", error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * 구독자에게 작성자 새 글 알림 (social 카테고리 · 인앱 + 웹 푸시)
 *  · 작성자 본인 제외 · 실패는 본 요청에 영향 없음
 */
export async function notifySubscribers(input: {
  authorId: string;
  authorName: string;
  type?: string;
  title?: string;
  body?: string | null;
  linkUrl?: string | null;
}): Promise<number> {
  try {
    const db = getDb();
    const { data: subs, error } = await db
      .from("crew_author_subscriptions")
      .select("subscriber_member_id")
      .eq("author_member_id", input.authorId);
    if (error) {
      console.warn("[social] notifySubscribers lookup", error.message);
      return 0;
    }
    const subscribers = ((subs as { subscriber_member_id: string }[] | null) ?? [])
      .map((s) => s.subscriber_member_id)
      .filter((id): id is string => Boolean(id));
    if (subscribers.length === 0) return 0;
    const result = await notifyMembers({
      memberIds: subscribers,
      category: "social",
      type: input.type ?? "author_post",
      title: input.title ?? `${input.authorName} 님이 새 글을 올렸어요`,
      body: input.body ?? null,
      linkUrl: input.linkUrl ?? null,
      actorMemberId: input.authorId,
    });
    return result.count;
  } catch (error) {
    console.warn("[social] notifySubscribers", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * 크루 가입 신청 알림 — 해당 크루의 크루장·운영진 전원에게 (join 카테고리 · 인앱 + 웹 푸시)
 *  · type='join_request' · 클릭 시 /crew?crewId=...&tab=approvals#approvals (가입 승인 탭 직행)
 *  · 실패해도 가입 신청 자체에는 영향 없음(non-blocking)
 */
export async function notifyCrewJoinRequest(input: {
  crewId: string;
  crewName: string;
  actorMemberId: string;
  actorName: string;
}): Promise<number> {
  try {
    const adminIds = await getCrewAdminMemberIds(input.crewId);
    if (adminIds.length === 0) return 0;
    const result = await notifyMembers({
      memberIds: adminIds,
      category: "join",
      type: "join_request",
      title: `${input.actorName}님이 '${input.crewName}' 가입을 신청했습니다.`,
      body: "가입 승인 탭에서 승인·거절할 수 있어요.",
      linkUrl: `/crew?crewId=${encodeURIComponent(input.crewId)}&tab=approvals#approvals`,
      actorMemberId: input.actorMemberId,
    });
    return result.count;
  } catch (error) {
    console.warn("[social] notifyCrewJoinRequest", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * 가입 승인/거절 결과를 신청자 본인에게 알림 (join 카테고리 · 인앱 + 웹 푸시)
 */
export async function notifyCrewJoinDecision(input: {
  crewId: string;
  crewName: string;
  applicantMemberId: string;
  approved: boolean;
  actorMemberId?: string | null;
}): Promise<number> {
  try {
    const result = await notifyMembers({
      memberIds: [input.applicantMemberId],
      category: "join",
      type: input.approved ? "join_approved" : "join_rejected",
      title: input.approved
        ? `'${input.crewName}' 크루 가입이 승인됐어요 🎉`
        : `'${input.crewName}' 가입 신청이 거절됐어요`,
      body: input.approved
        ? "이제 크루방에서 함께 뛰어요!"
        : "다른 크루에 다시 신청할 수 있어요.",
      linkUrl: input.approved
        ? `/crews/${encodeURIComponent(input.crewId)}/room`
        : "/lounge",
      actorMemberId: input.actorMemberId ?? null,
    });
    return result.count;
  } catch (error) {
    console.warn("[social] notifyCrewJoinDecision", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * 개설 승인 대기(pending) 크루가 생겼을 때 플랫폼 총관리자에게 승인 요청 알림 (join 카테고리)
 */
export async function notifyCrewApprovalRequest(input: {
  crewId: string;
  crewName: string;
  actorMemberId: string;
  actorName: string;
}): Promise<number> {
  try {
    const adminIds = await getPlatformAdminMemberIds();
    if (adminIds.length === 0) return 0;
    const result = await notifyMembers({
      memberIds: adminIds,
      category: "join",
      type: "crew_approval_request",
      title: `새 크루 개설 승인 요청: '${input.crewName}'`,
      body: `${input.actorName}님이 새 크루를 개설했습니다. 관리자 콘솔에서 승인해 주세요.`,
      linkUrl: `/admin?crewId=${encodeURIComponent(input.crewId)}`,
      actorMemberId: input.actorMemberId,
    });
    return result.count;
  } catch (error) {
    console.warn("[social] notifyCrewApprovalRequest", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * 개설 승인 대기(pending) 크루가 승인(자동 10명 도달 또는 플랫폼 관리자 수동)됐을 때 크루장·운영진에게 알림
 */
export async function notifyCrewApproved(input: {
  crewId: string;
  crewName: string;
  actorMemberId?: string | null;
}): Promise<number> {
  try {
    const adminIds = await getCrewAdminMemberIds(input.crewId);
    if (adminIds.length === 0) return 0;
    const result = await notifyMembers({
      memberIds: adminIds,
      category: "join",
      type: "crew_approved",
      title: `'${input.crewName}' 크루 개설이 승인됐어요 🎉`,
      body: "이제 크루원을 모으고 크루방을 열 수 있어요.",
      linkUrl: `/crew?crewId=${encodeURIComponent(input.crewId)}`,
      actorMemberId: input.actorMemberId ?? null,
    });
    return result.count;
  } catch (error) {
    console.warn("[social] notifyCrewApproved", error instanceof Error ? error.message : error);
    return 0;
  }
}
