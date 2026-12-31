"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";

import { CrewCardFace, resolveCrewCardFace, type CrewCardFaceExtras } from "@/components/crew-card-face";
import { useI18n } from "@/components/i18n/locale-provider";
import { formatMessage } from "@/lib/i18n/messages";
import { MemberCard, type MemberCardVdot } from "@/components/member-card";
import { FlipPhotoBack } from "@/components/flip-photo-back";
import { MemberAvatar } from "@/components/member-avatar";
import type { MemberCardSettings } from "@/components/member-settings-gear";
import type { MemberBadgeResult } from "@/lib/badges";
import { parseCardCustomization, type MemberCardCustomization } from "@/lib/card-custom";
import type { MyCardDefaultShoe } from "@/lib/my-card-items";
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
import {
  featuredPbLabel,
  featuredPbValue,
  normalizeFeaturedPb,
  normalizePbDetails,
  pbDetailFor,
  type PbDetails,
} from "@/lib/pb";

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
  /** MY CARD 꾸미기 설정 — 상단 바 색상·테두리·대표 PB 배너 톤·대표 뱃지 선택·원형 프로필 테두리·D-Day·표시 항목 */
  cardCustomization?: MemberCardCustomization | null;
  /** MY CARD 와 같은 VDOT 요약(가민 러닝 기록 기준) */
  vdot?: MemberCardVdot | null;
  /** MY CARD 마일리지 박스 기본 신발 아이콘 데이터 */
  defaultShoe?: MyCardDefaultShoe | null;
  /** 본인에게만 오는 ⚙ 내 카드 설정 초기값 (다른 회원 카드에는 null) */
  settings?: MemberCardSettings | null;
  stats: {
    seasonName: string | null;
    seasonKm: number;
    monthKm: number;
    todayKm?: number;
    todayCount?: number;
    totalKm: number;
    totalRuns: number;
    avgPace: string | null;
  };
  /** 내 러닝 기록 공개 여부 — 개인 카드(MY CARD)에는 개별 러닝 기록이 표시되지 않는다 */
  recordsPublic?: boolean;
};

const ROLE_LABEL_KO: Record<string, string> = { owner: "크루장", manager: "운영진", member: "크루원" };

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
  const { m } = useI18n();
  const pm = m.profileModal;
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
        throw new Error(typeof data.error === "string" ? data.error : pm.likeErr);
      }
      setLiked(Boolean(data.liked));
      setLikeCount(Number(data.likeCount ?? 0));
    } catch (err) {
      setLiked(!next);
      setLikeCount(prevCount);
      setSocialMsg({ type: "err", text: err instanceof Error ? err.message : pm.likeErr });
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
        throw new Error(typeof data.error === "string" ? data.error : pm.followErr);
      }
      const nowSubscribed = Boolean(data.subscribed);
      setSubscribed(nowSubscribed);
      setSubscriberCount(Number(data.subscriberCount ?? 0));
      setSocialMsg({
        type: "ok",
        text: nowSubscribed
          ? formatMessage(pm.followOn, { name: profile.name })
          : formatMessage(pm.followOff, { name: profile.name }),
      });
    } catch (err) {
      setSubscribed(!next);
      setSubscriberCount(prevCount);
      setSocialMsg({ type: "err", text: err instanceof Error ? err.message : pm.followErr });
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
        pm.blockConfirm,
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
        throw new Error(typeof data.error === "string" ? data.error : pm.blockErr);
      }
      const nowBlocked = Boolean(data.blocked);
      setBlocked(nowBlocked);
      setSocialMsg({
        type: "ok",
        text: nowBlocked
          ? pm.blockOn
          : pm.blockOff,
      });
      router.refresh();
    } catch (err) {
      setBlocked(prev);
      setSocialMsg({ type: "err", text: err instanceof Error ? err.message : pm.blockErr });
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
          throw new Error(typeof data.error === "string" ? data.error : pm.profileLoadErr);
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
        if (!cancelled) setError(err instanceof Error ? err.message : pm.profileLoadErr);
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
            typeof cardData.error === "string" ? cardData.error : pm.crewCardLoadErr,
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
          setCrewCardError(err instanceof Error ? err.message : pm.crewCardLoadErr);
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
  const profileIsSelf = Boolean(profile?.social?.isSelf);
  const profileRoleLabel = !profile
    ? null
    : profile.crewRole === "owner"
      ? pm.roleOwner
      : profile.crewRole === "manager"
        ? pm.roleManager
        : null;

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
    const crewRoleLabel = { owner: pm.roleOwner, manager: pm.roleManager, member: pm.roleMember }[profile.crewRole] ?? pm.roleMember;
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
        aria-label={formatMessage(pm.profileAria, { name })}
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
                  {pm.close}
                </button>
              </div>
            ) : !profile ? (
              <p className="p-5 py-10 text-center text-[13px] text-slate-500">{pm.loadingProfile}</p>
            ) : (
              <>
                {/* 상단 고정 헤더 — 소속 크루가 있으면 [개인 카드 | 크루 카드] 슬라이드 탭 + 인디케이터 dot, 없으면 MY CARD 라벨 단독 */}
                <div className="shrink-0 px-4 pt-4 pb-2.5 sm:px-5 sm:pt-5" data-testid="member-profile-header">
                  <div className="flex items-center justify-between gap-2">
                    {crewAvailable ? (
                      <div
                        role="tablist"
                        aria-label={pm.switchAria}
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
                      aria-label={pm.close}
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
                            aria-label={formatMessage(pm.viewTab, { label })}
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
                        <div className="space-y-3 px-4 sm:px-5" data-testid="member-profile-personal">
                          {/* 개인 카드 — /home MY CARD 와 같은 컴포넌트(MemberCard)를 그대로 렌더한다.
                              · 꾸미기(포인트 색·테두리·배경 톤·아바타 링·PB 배너 톤·대표 뱃지·D-Day·표시 항목)가 회원 설정 그대로 반영된다
                              · 타인 카드는 viewerMode: ⚙ 설정 등 소유자 전용 버튼과 마일리지·VDOT 화살표/클릭 진입을 숨긴다
                              · 타인 카드도 뒷면 사진(coverPhotoUrl)이 있으면 카드 안 ↻ 로 앞면 ↔ 뒷면(사진)을 뒤집어 볼 수 있다(보기 전용 · 업로드/삭제 없음)
                              · key={profile.id}: 다른 회원으로 바뀌면 카드 뒤집기 상태를 앞면으로 초기화한다 */}
                          <div data-testid="member-profile-card-flip-wrap">
                            <MemberCard
                              key={profile.id}
                              testIdPrefix="member-profile-card"
                              memberId={profile.id}
                              name={profile.name}
                              avatarUrl={profile.avatarUrl ?? null}
                              coverPhotoUrl={profile.coverPhotoUrl ?? null}
                              bio={profile.bio ?? null}
                              instagramHandle={profile.instagramHandle ?? null}
                              roleLabel={profileRoleLabel}
                              team={profile.team ? { name: profile.team.name, color: profile.team.color } : null}
                              featuredPb={{
                                label: featuredPbLabel(featuredKey),
                                value: featuredVal,
                                detail: featuredDetail,
                              }}
                              monthKm={profile.stats.monthKm}
                              todayKm={profile.stats.todayKm ?? 0}
                              todayCount={profile.stats.todayCount ?? 0}
                              garminConnected={profile.garminConnected}
                              vdot={profile.vdot ?? null}
                              badges={profile.badges ?? []}
                              cardCustomization={cardCustom}
                              social={{
                                likeCount,
                                likedByMe: liked,
                                subscriberCount,
                              }}
                              crew={
                                profile.crew
                                  ? {
                                      id: profile.crew.id,
                                      name: profile.crew.name,
                                      color: profile.crew.color,
                                      avatarUrl: profile.crew.avatarUrl ?? null,
                                    }
                                  : null
                              }
                              defaultShoe={profile.defaultShoe ?? null}
                              coverUploadHref="/account#cover-photo"
                              nameHref={profileIsSelf ? "/ranking" : null}
                              mileageHref={profileIsSelf ? "/me?tab=logs&focus=1" : null}
                              vdotHref={profileIsSelf ? "/pace" : null}
                              viewerMode={!profileIsSelf}
                              crewEmblemOverlayClassName="z-[130]"
                              settings={profile.settings ?? undefined}
                              showSocial
                            />
                          </div>

                          {/* ❤️ 좋아요 · 🔔 팔로우 · 조용한 차단 — 카드 바깥(아래) 소셜 바 (낙관적 UI) */}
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
                                {pm.like}
                                <span data-testid="member-profile-like-count" className="tabular-nums">
                                  {likeCount}
                                </span>
                              </button>
                              {profile.social?.isSelf ? (
                                <span className="text-[11px] font-semibold text-slate-400">{formatMessage(pm.myCardLikes, { count: likeCount })}</span>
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
                                  {subscribed ? pm.following : pm.follow}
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
                                  aria-label={blocked ? pm.unblock : pm.block}
                                  title={blocked ? pm.unblock : pm.block}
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
                            {socialMsg ? (
                              <p
                                data-testid="member-profile-social-msg"
                                className={`mt-1.5 text-[11px] font-bold ${socialMsg.type === "ok" ? "text-emerald-700" : "text-rose-600"}`}
                              >
                                {socialMsg.text}
                              </p>
                            ) : null}
                          </div>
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
                                  {pm.loadingCrewCard}
                                </div>
                              ) : (
                                <>
                                  <div
                                    data-testid="member-profile-crew-card-error"
                                    className="mx-4 rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-5 text-center sm:mx-auto sm:max-w-md"
                                  >
                                    <p className="text-[12.5px] font-bold text-slate-600">
                                      {crewCardError ?? pm.crewCardLoadErr}
                                    </p>
                                    <button
                                      type="button"
                                      data-testid="member-profile-crew-card-retry"
                                      onClick={() => setCrewCardReloadKey((k) => k + 1)}
                                      className="btn-ghost mt-2.5 !py-1.5 !text-[12px]"
                                    >
                                      {pm.retry}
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
                                  {pm.goCrewRoom}
                                </Link>
                                <Link
                                  href={`/crews/${profile.crew.id}`}
                                  onClick={close}
                                  prefetch={false}
                                  data-testid="member-profile-crew-page-link"
                                  className="btn-ghost flex-1 !py-2.5 !text-[13px]"
                                >
                                  {pm.viewCrewPage}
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
                      ? formatMessage(pm.crewCoverAlt, { crew: profile?.crew?.name ?? pm.crewFallback })
                      : formatMessage(pm.cardBgAlt, { name: profile?.name ?? name })
                  }
                  testId="member-profile-photo-back"
                />
                <button
                  type="button"
                  data-testid="member-profile-flip-back-button"
                  aria-label={pm.backToFront}
                  title={pm.backToFront}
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
  const { m } = useI18n();
  const pm = m.profileModal;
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
        title={formatMessage(pm.viewProfileTitle, { name })}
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
