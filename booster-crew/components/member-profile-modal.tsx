"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";

import { CrewCardFace, resolveCrewCardFace, type CrewCardFaceExtras } from "@/components/crew-card-face";
import { MemberBadgeMiniRow } from "@/components/badge-collection";
import { FlipPhotoBack } from "@/components/flip-photo-back";
import { MemberAvatar } from "@/components/member-avatar";
import { PbFlipCard } from "@/components/pb-flip-card";
import type { MemberBadgeResult } from "@/lib/badges";
import { cardFrameClass, getTopColor, parseCardCustomization } from "@/lib/card-custom";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";
import {
  MEMBER_CARD_SLIDE_LABELS,
  buildCrewSlideInfoRows,
  clampMemberCardSlide,
  memberCardDragOffset,
  memberCardSlideCount,
  resolveMemberCardSwipe,
  stepMemberCardSlide,
  type MemberCardSlide,
} from "@/lib/member-card-slides";
import { regionLabel } from "@/lib/regions";
import { formatDuration, formatKm, formatKm2 } from "@/lib/format";
import {
  FEATURED_PB_OPTIONS,
  featuredPbLabel,
  featuredPbValue,
  normalizeFeaturedPb,
  normalizePbDetails,
  pbDetailFor,
  type PbDetails,
} from "@/lib/pb";
import { formatKstShort } from "@/lib/room";

type Profile = {
  id: string;
  name: string;
  crew: {
    id: string;
    name: string;
    color: string;
    tagline?: string | null;
    region?: string | null;
    regionCity?: string | null;
    mainSpot?: string | null;
    extraRegions?: { region: string; regionCity: string | null; mainSpot: string | null }[];
    avatarUrl?: string | null;
    /** 크루 커버 사진(단체사진) 공개 URL — 있으면 소속 크루 카드 우상단 ↻ 로 모달 전체 3D 플립해 크게 본다 */
    coverUrl?: string | null;
  } | null;
  team: { name: string; color: string } | null;
  crewRole: string;
  platformRole: string;
  garminConnected: boolean;
  bio: string | null;
  avatarUrl?: string | null;
  /** MY CARD 배경·뒷면 카드 배경 사진 — 없으면 카드 배경·뒷면에 아무 사진도 쓰지 않는다 (프로필 원 사진도 안 쓴다) */
  coverPhotoUrl?: string | null;
  instagramHandle?: string | null;
  pbs: { pb5k: string | null; pb10k: string | null; pbHalf: string | null; pbFull: string | null };
  featuredPb?: string | null;
  /** PB 달성 대회 정보 {5k|10k|half|full: {race, date}} — 대표 PB 카드 3D 플립 뒷면 */
  pbDetails?: PbDetails | null;
  /** ❤️ 좋아요 · 🔔 팔로우 · 조용한 차단 상태 (로그인한 보는 사람 기준) */
  social?: {
    likeCount: number;
    likedByMe: boolean;
    subscriberCount: number;
    subscribedByMe: boolean;
    isSelf: boolean;
    blockedByMe?: boolean;
  };
  /** 크루원 전용 뱃지 — 대표 획득 뱃지(최대 3개) 미니 칩 */
  badges?: MemberBadgeResult[];
  /** MY CARD 꾸미기 설정 — 상단 바 색상·테두리·대표 PB 배너 톤·대표 뱃지 선택·원형 프로필 테두리 */
  cardCustomization?: {
    topColor?: string;
    frame?: string;
    pbTone?: string;
    avatarFrame?: string;
    badgeIds?: string[];
  } | null;
  stats: {
    seasonName: string | null;
    seasonKm: number;
    monthKm: number;
    totalKm: number;
    totalRuns: number;
    avgPace: string | null;
  };
  /** 내 러닝 기록 공개 여부 — false 면 recentLogs 가 비어 있고 비공개 안내를 표시한다 */
  recordsPublic?: boolean;
  recentLogs: {
    id: string;
    activityDate: string;
    distanceKm: number;
    creditedKm: number;
    durationSeconds: number | null;
    activityType: string;
    activityLabel: string;
    source: "garmin" | "manual" | "suunto" | "coros" | "file_upload";
    ruleNote: string | null;
    memo: string | null;
  }[];
};

const ROLE_LABEL: Record<string, string> = { owner: "크루장", manager: "운영진", member: "크루원" };

type MemberProfileModalProps = {
  memberId: string;
  name: string;
  avatarUrl?: string | null;
  onClose: () => void;
  /** 오버레이 z-index 클래스 — 운영자 콘솔 드로어(z-80)·관리자 빠른 메뉴(z-92) 위에 띄울 때 "z-[110]" 등으로 덮어쓴다 */
  overlayClassName?: string;
};

/**
 * 공개 프로필 카드 모달 단독 컴포넌트 — 크루원 이름 버튼(MemberNameButton)과 /admin 회원 목록
 * (모바일 슬림 바 · PC 표 행)에서 같은 프로필 카드 모달을 그대로 재사용한다.
 * 소속 크루 미니 카드 + 대표 PB 하이라이트 + 나머지 PB + 이번 달/누적 마일리지 + 최근 기록.
 * (연락처·주소·생년월일 등 민감정보는 API에서도 내보내지 않는다)
 */
export function MemberProfileModal({ memberId, name, avatarUrl, onClose, overlayClassName = "z-[75]" }: MemberProfileModalProps) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  // ❤️ 좋아요 · 🔔 팔로우 — 낙관적 UI(클릭 즉시 반영, 실패 시 롤백)
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [subscribed, setSubscribed] = useState(false);
  const [subscriberCount, setSubscriberCount] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [subBusy, setSubBusy] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [socialMsg, setSocialMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  // 전체 카드 3D 플립 — 누른 사진 1장만 모달 전체를 뒤집어 크게 보여준다
  //  · photoFlipTarget: "member" = 이 회원의 카드 배경 사진(상단 ↻) / "crew" = 소속 크루 카드의 커버 사진(소속 크루 ↻)
  //  · 되돌릴 때 회전 중 사진이 사라지지 않도록 src 는 남겨 두고 flipped 만 끈다 · 다른 회원이면 아래 파생값이 자동으로 앞면이 된다
  const [photoFlip, setPhotoFlip] = useState<{
    memberId: string;
    target: "member" | "crew";
    src: string | null;
    flipped: boolean;
  } | null>(null);
  const photoFlipActive = photoFlip !== null && photoFlip.memberId === memberId;
  const photoFlipped = photoFlipActive ? photoFlip.flipped : false;
  const photoFlipSrc = photoFlipActive ? photoFlip.src : null;
  const photoFlipTarget: "member" | "crew" | null = photoFlipActive ? photoFlip.target : null;
  const closePhotoFlip = () => setPhotoFlip((cur) => (cur ? { ...cur, flipped: false } : cur));
  // 개인 카드(MY CARD) ↔ 크루 카드 슬라이드 — 초기 화면은 개인 카드(0) 단독, 소속 크루가 있을 때만 1(크루 카드)로 넘긴다
  //  · 탭 클릭 · 인디케이터 dot · 좌우 터치/포인터 스와이프 모두 같은 전환 로직(lib/member-card-slides.ts)을 쓴다
  const [cardSlide, setCardSlide] = useState<MemberCardSlide>(0);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [slideDragX, setSlideDragX] = useState(0);
  const [slideDragging, setSlideDragging] = useState(false);
  const slideDrag = useRef<{ pointerId: number; x: number; y: number; locked: "x" | "y" | null; dx: number } | null>(
    null,
  );
  const slideSuppressClick = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // 크루 카드 슬라이드 — 정식 크루 카드(광장 CrewIntroModal 과 똑같은 비주얼) 데이터
  //  · /api/crews/:id/card (디렉토리 항목 + 크루장 이름) + /api/crews/:id/badges (뱃지·최신 인원/아바타·순위)
  const [crewCard, setCrewCard] = useState<{ entry: CrewDirectoryEntry; ownerName: string | null } | null>(null);
  const [crewExtras, setCrewExtras] = useState<CrewCardFaceExtras | null>(null);
  const [crewCardLoading, setCrewCardLoading] = useState(false);
  const [crewCardError, setCrewCardError] = useState<string | null>(null);
  const [crewCardReloadKey, setCrewCardReloadKey] = useState(0);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = useCallback(() => onCloseRef.current(), []);

  // 열려 있는 동안 배경 스크롤 잠금 — 닫히면 원래 값으로 복원
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, []);

  async function toggleLike() {
    if (!profile || likeBusy) return;
    const next = !liked;
    const prevCount = likeCount;
    setLiked(next);
    setLikeCount((c) => Math.max(0, c + (next ? 1 : -1)));
    setLikeBusy(true);
    setSocialMsg(null);
    try {
      const res = await fetch(`/api/members/${profile.id}/like`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "좋아요를 처리하지 못했습니다.");
      }
      setLiked(Boolean(data.liked));
      setLikeCount(Number(data.likeCount ?? 0));
    } catch (err) {
      setLiked(!next);
      setLikeCount(prevCount);
      setSocialMsg({ type: "err", text: err instanceof Error ? err.message : "좋아요를 처리하지 못했습니다." });
    } finally {
      setLikeBusy(false);
    }
  }

  async function toggleSubscribe() {
    if (!profile || subBusy || profile.social?.isSelf) return;
    const next = !subscribed;
    const prevCount = subscriberCount;
    setSubscribed(next);
    setSubscriberCount((c) => Math.max(0, c + (next ? 1 : -1)));
    setSubBusy(true);
    setSocialMsg(null);
    try {
      const res = await fetch(`/api/members/${profile.id}/subscribe`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "팔로우를 처리하지 못했습니다.");
      }
      const nowSubscribed = Boolean(data.subscribed);
      setSubscribed(nowSubscribed);
      setSubscriberCount(Number(data.subscriberCount ?? 0));
      setSocialMsg({
        type: "ok",
        text: nowSubscribed
          ? `팔로우 시작! ${profile.name} 님의 새 글이 헤더 🔔에 표시됩니다.`
          : `${profile.name} 님 팔로우를 해제했습니다.`,
      });
    } catch (err) {
      setSubscribed(!next);
      setSubscriberCount(prevCount);
      setSocialMsg({ type: "err", text: err instanceof Error ? err.message : "팔로우를 처리하지 못했습니다." });
    } finally {
      setSubBusy(false);
    }
  }

  async function toggleBlock() {
    if (!profile || blockBusy || profile.social?.isSelf) return;
    const next = !blocked;
    if (
      next &&
      !window.confirm(
        "차단하면 이 회원의 글과 댓글이 내 화면에서 보이지 않아요. 상대방에게는 알려지지 않습니다.",
      )
    ) {
      return;
    }
    const prev = blocked;
    setBlocked(next);
    setBlockBusy(true);
    setSocialMsg(null);
    try {
      const res = await fetch(`/api/members/${profile.id}/block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blocked: next }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "차단을 처리하지 못했습니다.");
      }
      const nowBlocked = Boolean(data.blocked);
      setBlocked(nowBlocked);
      setSocialMsg({
        type: "ok",
        text: nowBlocked
          ? "차단했습니다. 이 회원의 글과 댓글이 내 화면에서 보이지 않아요."
          : "차단을 해제했습니다.",
      });
      router.refresh();
    } catch (err) {
      setBlocked(prev);
      setSocialMsg({ type: "err", text: err instanceof Error ? err.message : "차단을 처리하지 못했습니다." });
    } finally {
      setBlockBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/members/${memberId}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok || data.ok !== true) {
          throw new Error(typeof data.error === "string" ? data.error : "프로필을 불러오지 못했습니다.");
        }
        if (!cancelled) {
          const p = data.profile as Profile;
          setProfile(p);
          setLiked(Boolean(p.social?.likedByMe));
          setLikeCount(Number(p.social?.likeCount ?? 0));
          setSubscribed(Boolean(p.social?.subscribedByMe));
          setSubscriberCount(Number(p.social?.subscriberCount ?? 0));
          setBlocked(Boolean(p.social?.blockedByMe));
          // 다른 회원을 열면 슬라이드는 항상 개인 카드(0)부터
          setCardSlide(0);
          setSlideDir(1);
          setSlideDragX(0);
          setSlideDragging(false);
          slideDrag.current = null;
          setCrewCard(null);
          setCrewExtras(null);
          setCrewCardError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "프로필을 불러오지 못했습니다.");
      });
    // ESC — 캪처 단계에서 먼저 닫고 전파를 막아 뒤의 드로어·다이얼로그까지 함께 닫히지 않게 한다
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      cancelled = true;
      document.removeEventListener("keydown", onKey, true);
    };
  }, [memberId, close]);

  // 소속 크루가 있으면 정식 크루 카드 데이터를 미리 불러온다 — 크루 카드 탭을 누르면 바로 같은 비주얼이 뜬다
  const profileCrewId = profile?.crew?.id ?? null;
  useEffect(() => {
    if (!profileCrewId) return;
    let cancelled = false;
    (async () => {
      setCrewCardLoading(true);
      setCrewCardError(null);
      try {
        const [cardRes, badgesRes] = await Promise.all([
          fetch(`/api/crews/${encodeURIComponent(profileCrewId)}/card`, { cache: "no-store" }),
          fetch(`/api/crews/${encodeURIComponent(profileCrewId)}/badges`, { cache: "no-store" }).catch(() => null),
        ]);
        const cardData = (await cardRes.json().catch(() => ({}))) as Record<string, unknown>;
        if (!cardRes.ok || cardData.ok !== true || !cardData.entry) {
          throw new Error(
            typeof cardData.error === "string" ? cardData.error : "크루 카드를 불러오지 못했습니다.",
          );
        }
        let extras: CrewCardFaceExtras | null = null;
        if (badgesRes && badgesRes.ok) {
          const badgesData = (await badgesRes.json().catch(() => null)) as
            | (CrewCardFaceExtras & { ok?: boolean })
            | null;
          if (badgesData && badgesData.ok !== false && Array.isArray(badgesData.badges)) extras = badgesData;
        }
        if (cancelled) return;
        setCrewCard({
          entry: cardData.entry as CrewDirectoryEntry,
          ownerName: typeof cardData.ownerName === "string" ? cardData.ownerName : null,
        });
        setCrewExtras(extras);
      } catch (err) {
        if (!cancelled) {
          setCrewCard(null);
          setCrewCardError(err instanceof Error ? err.message : "크루 카드를 불러오지 못했습니다.");
        }
      } finally {
        if (!cancelled) setCrewCardLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profileCrewId, memberId, crewCardReloadKey]);

  const featuredKey = profile ? normalizeFeaturedPb(profile.featuredPb) : "full";
  const featuredVal = profile ? featuredPbValue(featuredKey, profile.pbs) : null;
  const pbDetails = profile ? normalizePbDetails(profile.pbDetails) : {};
  const featuredDetail = pbDetailFor(pbDetails, featuredKey);
  const cardCustom = parseCardCustomization(profile?.cardCustomization ?? null);
  const cardTopColor = getTopColor(cardCustom.topColor);
  const cardFrame = cardFrameClass(cardCustom.frame);
  const otherPbs = profile
    ? FEATURED_PB_OPTIONS.filter((o) => o.id !== featuredKey).map((o) => ({
        key: o.id,
        label: o.label,
        value:
          o.id === "5k"
            ? profile.pbs.pb5k
            : o.id === "10k"
              ? profile.pbs.pb10k
              : o.id === "half"
                ? profile.pbs.pbHalf
                : profile.pbs.pbFull,
        detail: pbDetailFor(pbDetails, o.id),
      }))
    : [];

  // 개인 카드 ↔ 크루 카드 슬라이드 — 소속 크루가 없으면 개인 카드 1장 단독 (빈 크루 슬라이드 없음)
  const slideCount = memberCardSlideCount(Boolean(profile?.crew));
  const crewAvailable = slideCount > 1;
  const activeSlide = clampMemberCardSlide(cardSlide, crewAvailable);
  const activeSlideId = activeSlide === 0 ? "personal" : "crew";
  // 크루 카드 슬라이드 — 정식 크루 카드(광장 CrewIntroModal 과 같은 CrewCardFace 비주얼) + 하단 부수 정보
  const crewFace = crewCard ? resolveCrewCardFace({ entry: crewCard.entry, extras: crewExtras }) : null;
  const crewCoverSrc = crewCard?.entry.coverImageUrl ?? profile?.crew?.coverUrl ?? null;
  const flipCrewCardPhoto = () => {
    if (!crewCoverSrc) return;
    setPhotoFlip({ memberId, target: "crew", src: crewCoverSrc, flipped: true });
  };
  const crewSlideInfoRows = (() => {
    if (!profile?.crew) return [];
    const crewRoleLabel = ROLE_LABEL[profile.crewRole] ?? "크루원";
    if (crewCard && crewFace) {
      const source = crewCard.entry;
      const allRegions = [
        { region: source.region, regionCity: source.regionCity ?? null, mainSpot: source.mainSpot ?? null },
        ...(source.extraRegions ?? []),
      ];
      const regionText = allRegions
        .map((r) => regionLabel(r.region, r.regionCity))
        .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
        .join(" / ");
      const spotText = allRegions
        .map((r) => (r.mainSpot ?? "").trim())
        .filter((s, i, arr) => Boolean(s) && arr.indexOf(s) === i)
        .join(" / ");
      const aboutText = (source.description ?? "").trim() || (source.tagline ?? "").trim();
      return buildCrewSlideInfoRows({
        ownerName: crewCard.ownerName,
        crewRoleLabel,
        memberCount: crewFace.showMemberCount ? crewFace.memberCountEff : null,
        regionText: crewFace.showRegion ? regionText : null,
        spotText: crewFace.showPlace ? spotText : null,
        regularRunInfo: crewFace.showRegularRun ? source.regularRunInfo : null,
        aboutText: crewFace.showAbout ? aboutText : null,
      });
    }
    // 크루 카드 데이터를 아직/못 불러왔을 때에도 프로필 응답의 역할·지역은 바로 보여 준다
    const regionParts = [
      profile.crew.regionCity
        ? `${profile.crew.region ?? ""} ${profile.crew.regionCity}`.trim()
        : (profile.crew.region ?? ""),
      ...(profile.crew.extraRegions ?? []).map((r) => (r.regionCity ? `${r.region} ${r.regionCity}`.trim() : r.region)),
    ].filter(Boolean);
    return buildCrewSlideInfoRows({
      crewRoleLabel,
      regionText: regionParts.join(" / "),
      spotText: profile.crew.mainSpot ?? null,
    });
  })();

  function crewInfoList(className: string) {
    if (crewSlideInfoRows.length === 0) return null;
    return (
      <div data-testid="member-profile-crew-info" className={className}>
        {crewSlideInfoRows.map((row) => (
          <div
            key={row.key}
            data-testid={`member-profile-crew-info-${row.key}`}
            className="flex items-start justify-between gap-3 py-2.5 text-[12px]"
          >
            <span className="shrink-0 font-bold text-slate-500">{row.label}</span>
            <span className="min-w-0 text-right font-extrabold break-words whitespace-pre-line text-slate-900">
              {row.value}
            </span>
          </div>
        ))}
      </div>
    );
  }

  function goSlide(target: number) {
    const moved = stepMemberCardSlide(activeSlide, target, crewAvailable);
    if (!moved) return;
    setSlideDir(moved.dir);
    setCardSlide(moved.next);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }

  function onSlidePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!crewAvailable) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    slideDrag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, locked: null, dx: 0 };
  }

  function onSlidePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = slideDrag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      d.locked = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
      if (d.locked === "x") {
        setSlideDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 포인터 캡처 미지원 환경 무시 */
        }
      }
    }
    if (d.locked !== "x") return;
    const offset = memberCardDragOffset(activeSlide, dx, crewAvailable);
    d.dx = offset;
    setSlideDragX(offset);
  }

  function onSlidePointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    const d = slideDrag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    slideDrag.current = null;
    setSlideDragging(false);
    setSlideDragX(0);
    if (d.locked !== "x") return;
    if (Math.abs(d.dx) > 10) {
      slideSuppressClick.current = true;
      window.setTimeout(() => {
        slideSuppressClick.current = false;
      }, 80);
    }
    const moved = resolveMemberCardSwipe(activeSlide, d.dx, crewAvailable);
    if (moved) {
      setSlideDir(moved.dir);
      setCardSlide(moved.next);
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }
  }

  // document.body 로 포털 렌더 — 탭 본문 전환 래퍼(.room-tab-content)처럼 transform/filter가 남아 있는
  // 조상 안에 있으면 fixed 가 뷰포트가 아닌 그 조상 기준으로 잡혀 모달이 잘리던 버그 방지
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${overlayClassName} flex items-center justify-center bg-slate-900/40 p-3 backdrop-blur-sm sm:p-4`}
      onClick={close}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${name} 프로필`}
        data-testid="member-profile-modal"
        className="relative max-h-[90dvh] w-full max-w-lg [perspective:1600px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 모달 카드 전체 3D 플립 — 앞면: MY CARD 헤더 + 프로필 전체 / 뒷면: 누른 사진 1장만 모달 전체에 크게 */}
        <div
          data-testid="member-profile-flip"
          data-flipped={photoFlipped ? "true" : "false"}
          data-flip-target={photoFlipped ? (photoFlipTarget ?? "") : ""}
          className={`relative max-h-[90dvh] transition-transform duration-500 ease-out [transform-style:preserve-3d] ${
            photoFlipped ? "[transform:rotateY(180deg)]" : "[transform:rotateY(0deg)]"
          }`}
        >
          {/* 앞면 — 상단 고정 헤더(탭) + 안쪽 스크롤 슬라이드(개인 카드 ↔ 크루 카드) */}
          <div
            data-testid="member-profile-flip-front"
            inert={photoFlipped}
            aria-hidden={photoFlipped}
            className={`panel flex max-h-[90dvh] flex-col overflow-hidden [-webkit-backface-visibility:hidden] [backface-visibility:hidden] ${
              photoFlipped ? "pointer-events-none" : ""
            }`}
          >
            {error ? (
              <div className="p-5 py-6 text-center">
                <p className="text-[13px] text-red-600">{error}</p>
                <button type="button" className="btn-ghost mt-3" onClick={close}>
                  닫기
                </button>
              </div>
            ) : !profile ? (
              <p className="p-5 py-10 text-center text-[13px] text-slate-500">프로필 불러오는 중…</p>
            ) : (
              <>
                {/* 상단 고정 헤더 — 소속 크루가 있으면 [개인 카드 | 크루 카드] 슬라이드 탭 + 인디케이터 dot, 없으면 MY CARD 라벨 단독 */}
                <div className="shrink-0 px-4 pt-4 pb-2.5 sm:px-5 sm:pt-5" data-testid="member-profile-header">
                  <div className="flex items-center justify-between gap-2">
                    {crewAvailable ? (
                      <div
                        role="tablist"
                        aria-label="개인 카드와 크루 카드 전환"
                        data-testid="member-profile-tabs"
                        onKeyDown={(e) => {
                          if (e.key === "ArrowRight") {
                            e.preventDefault();
                            goSlide(1);
                            document.getElementById("member-profile-tab-crew")?.focus();
                          } else if (e.key === "ArrowLeft") {
                            e.preventDefault();
                            goSlide(0);
                            document.getElementById("member-profile-tab-personal")?.focus();
                          }
                        }}
                        className="grid min-w-0 flex-1 grid-cols-2 gap-1 rounded-2xl border border-sky-100 bg-sky-100/70 p-1"
                      >
                        {MEMBER_CARD_SLIDE_LABELS.map((label, index) => {
                          const selected = activeSlide === index;
                          const tabId = index === 0 ? "personal" : "crew";
                          return (
                            <button
                              key={tabId}
                              type="button"
                              role="tab"
                              id={`member-profile-tab-${tabId}`}
                              aria-selected={selected}
                              aria-controls={`member-profile-panel-${tabId}`}
                              tabIndex={selected ? 0 : -1}
                              data-testid={`member-profile-tab-${tabId}`}
                              onClick={() => goSlide(index)}
                              className={`min-w-0 truncate rounded-xl px-2 py-2 text-[12px] font-extrabold whitespace-nowrap transition-all ${
                                selected
                                  ? "bg-white text-blue-700 shadow-[0_6px_16px_-12px_rgba(37,99,235,0.65)]"
                                  : "text-slate-500 hover:text-slate-700"
                              }`}
                            >
                              {index === 0 ? "🪪 " : "🛡️ "}
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">MY CARD</span>
                    )}
                    <button
                      type="button"
                      data-testid="member-profile-close"
                      className="shrink-0 rounded-lg px-2 py-1 text-[18px] leading-none text-slate-500 hover:bg-sky-50 hover:text-blue-700"
                      onClick={close}
                      aria-label="닫기"
                    >
                      ×
                    </button>
                  </div>
                  {crewAvailable ? (
                    <div className="mt-2 flex items-center justify-center gap-1.5" data-testid="member-profile-dots">
                      {MEMBER_CARD_SLIDE_LABELS.map((label, index) => {
                        const selected = activeSlide === index;
                        const dotId = index === 0 ? "personal" : "crew";
                        return (
                          <button
                            key={dotId}
                            type="button"
                            aria-label={`${label} 보기`}
                            aria-pressed={selected}
                            data-testid={`member-profile-dot-${dotId}`}
                            onClick={() => goSlide(index)}
                            className={`h-1.5 rounded-full transition-all ${
                              selected ? "w-5 bg-blue-600" : "w-1.5 bg-slate-300 hover:bg-slate-400"
                            }`}
                          />
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {/* 슬라이드 영역 — 세로 스크롤은 이 영역만, 좌우 터치/포인터 스와이프로 개인 카드 ↔ 크루 카드 전환 */}
                <div
                  ref={scrollRef}
                  data-testid="member-profile-scroll"
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-5"
                >
                  <div
                    data-testid="member-profile-viewport"
                    className={`overflow-hidden ${slideDragging ? "cursor-grabbing select-none" : ""}`}
                    style={{ touchAction: "pan-y" }}
                    onPointerDown={onSlidePointerDown}
                    onPointerMove={onSlidePointerMove}
                    onPointerUp={onSlidePointerEnd}
                    onPointerCancel={onSlidePointerEnd}
                    onClickCapture={(e) => {
                      if (slideSuppressClick.current) {
                        e.preventDefault();
                        e.stopPropagation();
                      }
                    }}
                  >
                    <div
                      key={activeSlide}
                      role={crewAvailable ? "tabpanel" : undefined}
                      id={crewAvailable ? `member-profile-panel-${activeSlideId}` : undefined}
                      aria-labelledby={crewAvailable ? `member-profile-tab-${activeSlideId}` : undefined}
                      data-testid={`member-profile-slide-${activeSlideId}`}
                      className="will-change-transform"
                      style={{
                        transform: slideDragX !== 0 ? `translateX(${slideDragX}px)` : undefined,
                        transition: slideDragging ? "none" : "transform 0.2s ease-out",
                        animation:
                          slideDragX === 0 && !slideDragging
                            ? `${slideDir === 1 ? "me-card-in-right" : "me-card-in-left"} 0.24s cubic-bezier(0.22, 1, 0.36, 1) both`
                            : undefined,
                      }}
                    >
                      {activeSlide === 0 ? (
              <div className="space-y-4 px-4 sm:px-5" data-testid="member-profile-personal">

                {/* 회원 프로필 카드 — 카드 배경 사진(coverPhotoUrl)이 있을 때만 은은하게 깐 배경 + 우측 상단 `↻` 아이콘(기존 자리 그대로)
                    · 누르면 모달 카드 전체가 3D 플립하며 이 사진 1장만 크게 보인다
                    · 배경 사진이 없으면 플립 버튼 자체를 숨기고 깔끔한 블루톤 라이트 기본 배경 (프로필 원 사진은 배경·뒷면에 쓰지 않는다) */}
                <div data-testid="member-profile-card-flip-wrap">
                  <div
                    data-testid="member-profile-card"
                    data-card-top-color={cardTopColor.id}
                    data-card-frame={cardCustom.frame}
                    data-card-pb-tone={cardCustom.pbTone}
                    data-card-avatar-frame={cardCustom.avatarFrame}
                    className={`relative overflow-hidden rounded-2xl border border-sky-100 bg-white ${cardFrame}`}
                  >
                    <span
                      data-testid="member-profile-card-top-bar"
                      className="absolute inset-x-0 top-0 z-10 h-1.5"
                      style={{ background: cardTopColor.gradient }}
                      aria-hidden="true"
                    />
                    {profile.coverPhotoUrl ? (
                      <div
                        className="pointer-events-none absolute inset-0 overflow-hidden"
                        aria-hidden="true"
                        data-testid="member-profile-card-cover"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={profile.coverPhotoUrl}
                          alt=""
                          className="h-full w-full scale-110 object-cover object-center opacity-60 blur-[16px] saturate-125"
                        />
                        <div className="my-card-cover-scrim absolute inset-0" />
                      </div>
                    ) : (
                      <div
                        className="pointer-events-none absolute inset-0 overflow-hidden bg-gradient-to-br from-sky-50 via-white to-blue-50"
                        aria-hidden="true"
                        data-testid="member-profile-card-default-bg"
                      >
                        <div className="absolute -right-12 -top-14 h-36 w-36 rounded-full bg-blue-100/70 blur-3xl" />
                      </div>
                    )}
                    <div
                      className={`relative flex min-h-[112px] items-center gap-3 p-3.5 ${
                        profile.coverPhotoUrl ? "pr-[44px]" : "pr-3.5"
                      }`}
                    >
                      <MemberAvatar
                        name={profile.name}
                        avatarUrl={profile.avatarUrl ?? null}
                        size={52}
                        frame={cardCustom.avatarFrame}
                        testId="member-profile-avatar"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[18px] font-extrabold text-slate-900">{profile.name}</span>
                          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                            {ROLE_LABEL[profile.crewRole] ?? "크루원"}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                          {profile.team && (
                            <span
                              className="rounded-full px-2 py-0.5"
                              style={{ background: `${profile.team.color}22`, color: profile.team.color }}
                            >
                              {profile.team.name}
                            </span>
                          )}
                          {profile.garminConnected ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">
                              ⌚ 가민 연동 인증
                            </span>
                          ) : (
                            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-slate-500">직접 입력</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {profile.coverPhotoUrl ? (
                      <button
                        type="button"
                        data-testid="member-profile-flip-button"
                        aria-label="카드 뒤집기"
                        title="뒤집어서 카드 배경 사진 크게 보기"
                        onClick={() =>
                          setPhotoFlip({
                            memberId,
                            target: "member",
                            src: profile.coverPhotoUrl ?? null,
                            flipped: true,
                          })
                        }
                        className="absolute top-1.5 right-1.5 z-20 inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/80 bg-white/85 text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] backdrop-blur-sm transition hover:border-blue-300 hover:bg-white hover:text-blue-700 active:scale-95"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="h-4 w-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2.4}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* ❤️ 좋아요 · 🔔 팔로우 · 조용한 차단 (낙관적 UI) */}
                <div className="rounded-2xl border border-sky-100 bg-white p-3" data-testid="member-profile-social">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="member-profile-like"
                      aria-pressed={liked}
                      disabled={likeBusy}
                      onClick={() => void toggleLike()}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-[12.5px] font-extrabold transition-all active:scale-95 disabled:opacity-60 ${
                        liked
                          ? "border-rose-300 bg-rose-50 text-rose-600"
                          : "border-sky-200 bg-white text-slate-700 hover:border-rose-200 hover:bg-rose-50/60 hover:text-rose-600"
                      }`}
                    >
                      <span aria-hidden="true">{liked ? "❤️" : "🤍"}</span>
                      좋아요
                      <span data-testid="member-profile-like-count" className="tabular-nums">
                        {likeCount}
                      </span>
                    </button>
                    {profile.social?.isSelf ? (
                      <span className="text-[11px] font-semibold text-slate-400">내 카드 · 받은 좋아요 {likeCount}</span>
                    ) : (
                      <button
                        type="button"
                        data-testid="member-profile-subscribe"
                        aria-pressed={subscribed}
                        disabled={subBusy}
                        onClick={() => void toggleSubscribe()}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-[12.5px] font-extrabold transition-all active:scale-95 disabled:opacity-60 ${
                          subscribed
                            ? "border-blue-500 bg-blue-50 text-blue-700"
                            : "border-sky-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-700"
                        }`}
                      >
                        <span aria-hidden="true">{subscribed ? "🔔" : "🔕"}</span>
                        {subscribed ? "팔로잉" : "팔로우"}
                        <span className="tabular-nums text-[11px] font-bold opacity-70">
                          {subscriberCount}
                        </span>
                      </button>
                    )}
                    {!profile.social?.isSelf ? (
                      <button
                        type="button"
                        data-testid="member-profile-block"
                        aria-pressed={blocked}
                        aria-label={blocked ? "차단 해제" : "차단하기"}
                        title={blocked ? "차단 해제" : "차단하기"}
                        disabled={blockBusy}
                        onClick={() => void toggleBlock()}
                        className={`ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-all active:scale-95 disabled:opacity-60 ${
                          blocked
                            ? "border-rose-200 bg-rose-50 text-rose-500 hover:border-rose-300 hover:bg-rose-100 hover:text-rose-600"
                            : "border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-500"
                        }`}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          className="h-4 w-4"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="12" r="9" />
                          <path d="M5.64 5.64l12.72 12.72" />
                        </svg>
                      </button>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-500">
                    {profile.social?.isSelf
                      ? `팔로워 ${subscriberCount}명 · 이 카드를 누르면 다른 크루원이 좋아요를 남길 수 있어요.`
                      : subscribed
                        ? "팔로잉 중인 작성자의 새 글은 헤더 🔔 알림에서 확인할 수 있어요."
                        : "좋아요를 남기거나, 좋은 글을 쓰는 크루원을 팔로우해 새 글 알림을 받아 보세요."}
                  </p>
                  {socialMsg ? (
                    <p
                      data-testid="member-profile-social-msg"
                      className={`mt-1.5 text-[11px] font-bold ${socialMsg.type === "ok" ? "text-emerald-700" : "text-rose-600"}`}
                    >
                      {socialMsg.text}
                    </p>
                  ) : null}
                </div>

                {/* (소속 크루 카드 — 개인 카드 중간에 끼어 있던 인라인 블록은 오른쪽 ‘크루 카드’ 슬라이드로 분리했다) */}

                {profile.bio && (
                  <p className="rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-800">
                    “{profile.bio}”
                  </p>
                )}

                {profile.instagramHandle ? (
                  <a
                    href={`https://www.instagram.com/${profile.instagramHandle}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="member-profile-instagram"
                    className="inline-flex items-center gap-1.5 rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-[12px] font-extrabold text-pink-600 transition-colors hover:bg-pink-100"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="18" rx="5" />
                      <circle cx="12" cy="12" r="4" />
                      <circle cx="17.5" cy="6.5" r="0.9" fill="currentColor" stroke="none" />
                    </svg>
                    @{profile.instagramHandle}
                  </a>
                ) : null}

                {/* 대표 PB 하이라이트 — 누르면 3D 플립으로 달성 대회명·일시 표시 */}
                <PbFlipCard
                  testId="member-profile-featured-pb"
                  label={featuredPbLabel(featuredKey)}
                  value={featuredVal}
                  detail={featuredDetail}
                  heightClass="h-[100px]"
                  tone={cardCustom.pbTone}
                />

                {/* 나머지 PB */}
                <div className="grid grid-cols-3 gap-2">
                  {otherPbs.map((pb) => (
                    <div key={pb.key} data-testid={`member-profile-pb-${pb.key}`} className="panel-soft px-2 py-2.5 text-center">
                      <div className="text-[10px] font-bold text-slate-500">PB {pb.label}</div>
                      <div className="mt-0.5 truncate text-[13px] font-extrabold text-blue-600">
                        {pb.value || "-"}
                      </div>
                      {pb.detail?.race ? (
                        <div className="mt-0.5 truncate text-[9.5px] font-semibold text-slate-400" title={pb.detail.race}>
                          🏁 {pb.detail.race}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>

                {/* 이번 달 / 누적 / 이번 시즌 마일리지 */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="panel-soft px-3 py-2.5 text-center">
                    <div className="text-[10px] font-bold text-slate-500">이번 달</div>
                    <div className="text-[17px] font-extrabold text-blue-600">
                      {formatKm(profile.stats.monthKm)}km
                    </div>
                  </div>
                  <div className="panel-soft px-3 py-2.5 text-center">
                    <div className="text-[10px] font-bold text-slate-500">누적 마일리지</div>
                    <div className="text-[17px] font-extrabold text-slate-900">
                      {formatKm(profile.stats.totalKm)}km
                    </div>
                  </div>
                  <div className="panel-soft px-3 py-2.5 text-center">
                    <div className="text-[10px] font-bold text-slate-500">이번 시즌</div>
                    <div className="text-[17px] font-extrabold text-sky-600">
                      {formatKm(profile.stats.seasonKm)}km
                    </div>
                  </div>
                  <div className="panel-soft px-3 py-2.5 text-center">
                    <div className="text-[10px] font-bold text-slate-500">총 러닝</div>
                    <div className="text-[17px] font-extrabold text-slate-900">
                      {profile.stats.totalRuns}회
                    </div>
                  </div>
                </div>
                {profile.stats.avgPace ? (
                  <p className="text-center text-[11px] font-semibold text-slate-500">
                    평균 페이스 <b className="text-slate-800">{profile.stats.avgPace}</b>
                  </p>
                ) : null}

                {/* 크루원 전용 뱃지 — MY CREW 카드처럼 박스 없이 메탈릭 뱃지 아이콘 + `+N` 원형 카운터만 */}
                {profile.badges && (
                  <div data-testid="member-profile-badges" className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-[11px] font-extrabold text-slate-500">🏅 뱃지</span>
                    <MemberBadgeMiniRow
                      badges={profile.badges}
                      max={3}
                      testId="member-profile-badges-mini"
                      pickedIds={cardCustom.badgeIds}
                      showZero
                    />
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <div className="text-[12px] font-extrabold text-slate-900">최근 러닝 기록</div>
                    {/* 공개/비공개 상태 배지 — 본인 카드에서는 현재 설정이 한눈에 보이고, 비공개일 때는 클릭해서 /account 로 이동 */}
                    {profile.recordsPublic === false ? (
                      profile.social?.isSelf ? (
                        <Link
                          href="/account#records-visibility"
                          data-testid="member-profile-records-visibility-badge"
                          data-records-public="false"
                          title="내 러닝 기록 비공개 설정을 바꾸려면 내 계정 설정으로 이동"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-amber-700 transition-colors hover:border-amber-300 hover:bg-amber-100"
                        >
                          🔒 비공개 · 나만 보임
                          <span className="font-bold text-amber-500">· 설정 →</span>
                        </Link>
                      ) : (
                        <span
                          data-testid="member-profile-records-visibility-badge"
                          data-records-public="false"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-slate-600"
                        >
                          🔒 비공개
                        </span>
                      )
                    ) : profile.social?.isSelf ? (
                      <Link
                        href="/account#records-visibility"
                        data-testid="member-profile-records-visibility-badge"
                        data-records-public="true"
                        title="내 러닝 기록 공개 설정을 바꾸려면 내 계정 설정으로 이동"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10.5px] leading-none font-extrabold text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-100"
                      >
                        🌐 공개 중
                        <span className="font-bold text-blue-400">· 설정 →</span>
                      </Link>
                    ) : null}
                  </div>
                  {profile.recordsPublic === false ? (
                    <p
                      data-testid="member-profile-records-private"
                      className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-4 text-center text-[12px] font-semibold text-slate-500"
                    >
                      🔒 비공개로 설정된 기록입니다.
                    </p>
                  ) : profile.recentLogs.length === 0 ? (
                    <p className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-4 text-center text-[12px] text-slate-500">
                      아직 올라온 기록이 없습니다.
                    </p>
                  ) : (
                    <ul className="divide-y divide-sky-100 rounded-xl border border-sky-100 bg-sky-50 px-3">
                      {profile.recentLogs.map((log) => (
                        <li key={log.id} className="flex items-center gap-2 py-2 text-[12px]">
                          <span className="w-12 shrink-0 font-bold text-slate-700">
                            {formatKstShort(log.activityDate)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-slate-700">
                            {log.activityLabel}
                            {log.durationSeconds ? ` · ${formatDuration(log.durationSeconds)}` : ""}
                            {log.memo ? ` · ${log.memo}` : ""}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              log.source === "garmin"
                                ? "bg-emerald-50 text-emerald-700"
                                : log.source === "suunto"
                                  ? "bg-sky-100 text-sky-700"
                                  : log.source === "coros"
                                    ? "bg-orange-100 text-orange-700"
                                    : log.source === "file_upload"
                                      ? "bg-indigo-50 text-indigo-700"
                                      : "bg-amber-50 text-amber-600"
                            }`}
                          >
                            {log.source === "garmin"
                              ? "⌚ 가민"
                              : log.source === "suunto"
                                ? "⌚ 순토"
                                : log.source === "coros"
                                  ? "⌚ 코로스"
                                  : log.source === "file_upload"
                                    ? "📁 파일"
                                    : "✍️ 직접"}
                          </span>
                          <span className="w-16 shrink-0 text-right font-mono font-bold text-blue-600">
                            +{formatKm2(log.creditedKm)}km
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <p className="text-center text-[10px] text-slate-500">
                  프로필(한 줄 소개·PB·대회 정보·대표 PB)은 본인이 계정 설정(/account)에서 수정할 수 있습니다.
                </p>
              </div>
                      ) : (
                        /* 크루 카드 슬라이드 — 정식 크루 카드(광장 CrewIntroModal 과 똑같은 CrewCardFace 비주얼)
                           + 하단 부수 정보(크루장·역할·멤버 수·활동 지역·활동 장소·정기런·소개) + 크루방/크루 페이지 이동 */
                        <div className="space-y-4" data-testid="member-profile-crew-slide">
                          {profile.crew ? (
                            <>
                              {crewCard && crewFace ? (
                                <div
                                  data-testid="member-profile-crew-card-wrap"
                                  data-crew-has-cover={crewCard.entry.coverImageUrl ? "true" : "false"}
                                  className="overflow-hidden rounded-3xl border border-blue-200 bg-white shadow-[0_18px_44px_-30px_rgba(37,99,235,0.55)] sm:mx-auto sm:max-w-md"
                                >
                                  <CrewCardFace
                                    entry={crewCard.entry}
                                    extras={crewExtras}
                                    model={crewFace}
                                    titleId="member-profile-crew-card-title"
                                    testIdPrefix="member-profile-crew"
                                    onFlip={crewCoverSrc ? flipCrewCardPhoto : undefined}
                                    onCardClick={crewCoverSrc ? flipCrewCardPhoto : undefined}
                                  />
                                  {crewInfoList("divide-y divide-sky-100 bg-white px-4")}
                                </div>
                              ) : crewCardLoading ? (
                                <div
                                  data-testid="member-profile-crew-card-loading"
                                  className="mx-4 flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-10 text-center text-[12.5px] font-bold text-slate-500 sm:mx-auto sm:max-w-md"
                                >
                                  <span
                                    className="h-5 w-5 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600"
                                    aria-hidden="true"
                                  />
                                  크루 카드 불러오는 중…
                                </div>
                              ) : (
                                <>
                                  <div
                                    data-testid="member-profile-crew-card-error"
                                    className="mx-4 rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-5 text-center sm:mx-auto sm:max-w-md"
                                  >
                                    <p className="text-[12.5px] font-bold text-slate-600">
                                      {crewCardError ?? "크루 카드를 불러오지 못했습니다."}
                                    </p>
                                    <button
                                      type="button"
                                      data-testid="member-profile-crew-card-retry"
                                      onClick={() => setCrewCardReloadKey((k) => k + 1)}
                                      className="btn-ghost mt-2.5 !py-1.5 !text-[12px]"
                                    >
                                      다시 시도
                                    </button>
                                  </div>
                                  {crewInfoList("mx-4 divide-y divide-sky-100 rounded-2xl border border-sky-100 bg-white px-3.5 sm:mx-auto sm:max-w-md")}
                                </>
                              )}

                              <div className="flex gap-2 px-4 sm:mx-auto sm:max-w-md sm:px-0">
                                <Link
                                  href={`/crews/${profile.crew.id}/room`}
                                  onClick={close}
                                  prefetch={false}
                                  data-testid="member-profile-crew-room-link"
                                  className="btn-primary flex-1 !py-2.5 !text-[13px]"
                                >
                                  크루방 가기 →
                                </Link>
                                <Link
                                  href={`/crews/${profile.crew.id}`}
                                  onClick={close}
                                  prefetch={false}
                                  data-testid="member-profile-crew-page-link"
                                  className="btn-ghost flex-1 !py-2.5 !text-[13px]"
                                >
                                  크루 페이지 보기 →
                                </Link>
                              </div>
                            </>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* 뒷면 — 누른 사진 1장만 모달 전체에 크게 (사진 탭으로도 앞면 복귀 · 좋아요·PB·마일리지 등 다른 내용은 보이지 않는다) */}
          <div
            data-testid="member-profile-flip-back"
            inert={!photoFlipped}
            aria-hidden={!photoFlipped}
            onClick={closePhotoFlip}
            className={`absolute inset-0 overflow-hidden rounded-[1.25rem] bg-slate-900 [-webkit-backface-visibility:hidden] [backface-visibility:hidden] [transform:rotateY(180deg)] ${
              photoFlipped ? "cursor-pointer" : "pointer-events-none"
            }`}
          >
            {photoFlipSrc ? (
              <>
                <FlipPhotoBack
                  src={photoFlipSrc}
                  alt={
                    photoFlipTarget === "crew"
                      ? `${profile?.crew?.name ?? "크루"} 커버 사진`
                      : `${profile?.name ?? name} 카드 배경 사진`
                  }
                  testId="member-profile-photo-back"
                />
                <button
                  type="button"
                  data-testid="member-profile-flip-back-button"
                  aria-label="앞면으로 돌아가기"
                  title="앞면으로 돌아가기"
                  onClick={(e) => {
                    e.stopPropagation();
                    closePhotoFlip();
                  }}
                  className="absolute top-3 right-3 z-20 inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/30 bg-slate-900/45 text-white shadow-[0_6px_16px_-10px_rgba(15,23,42,0.75)] backdrop-blur-sm transition hover:bg-slate-900/65 active:scale-95"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 12a9 9 0 1 0 2.64-6.36" />
                    <path d="M3 21v-6h6" />
                  </svg>
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 크루원 이름 클릭 → 공개 프로필 카드(모달).
 * 소속 크루 미니 카드 + 대표 PB 하이라이트 + 나머지 PB + 이번 달/누적 마일리지 + 최근 기록.
 * (연락처·주소·생년월일 등 민감정보는 API에서도 내보내지 않는다)
 */
export function MemberNameButton({
  memberId,
  name,
  avatarUrl,
  className = "",
  showAvatar = true,
  avatarSize = 22,
  children,
}: {
  memberId: string;
  name: string;
  avatarUrl?: string | null;
  className?: string;
  showAvatar?: boolean;
  avatarSize?: number;
  /** 커스텀 트리거 (예: 랭킹 행 전체) — 넘기면 기본 아바타·이름·ⓘ 대신 이 내용을 버튼 안에 그린다 */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={
          children !== undefined
            ? `text-left underline-offset-2 hover:underline ${className}`
            : `inline-flex items-center gap-1.5 rounded-md text-left underline-offset-2 hover:underline ${className}`
        }
        title={`${name} 프로필 보기`}
      >
        {children !== undefined ? (
          children
        ) : (
          <>
            {showAvatar ? (
              <MemberAvatar name={name} avatarUrl={avatarUrl ?? null} size={avatarSize} ring={false} />
            ) : null}
            {name}
            <span aria-hidden className="text-[10px] opacity-60">
              ⓘ
            </span>
          </>
        )}
      </button>

      {open && (
        <MemberProfileModal
          memberId={memberId}
          name={name}
          avatarUrl={avatarUrl}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
