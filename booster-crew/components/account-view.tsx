"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AccountLocalePanel } from "@/components/account-locale-panel";
import { AvatarCropModal } from "@/components/avatar-crop-modal";
import { useI18n } from "@/components/i18n/locale-provider";
import { CrewCompetitionPanel, type CompetitionCrewItem } from "@/components/crew-competition-panel";
import { CrewModal } from "@/components/crew-modal";
import { HChipStrip } from "@/components/h-scroll-chips";
import { compressCoverImage } from "@/components/image-uploader";
import { MemberCard, type MemberCardCrew, type MemberCardVdot } from "@/components/member-card";
import { MemberAvatar } from "@/components/member-avatar";
import {
  ACCOUNT_TAB_KEYS,
  genderDigitLabel,
  isAccountTabKey,
  isValidBirthDate6,
  isValidGenderDigit,
  normalizeAccountTab,
  normalizeInstagramHandle,
  type AccountTabKey,
} from "@/lib/account";
import type { MemberBadgeResult } from "@/lib/badges";
import {
  type CardUnlockStats,
  type MemberCardCustomization,
} from "@/lib/card-custom";
import { formatPhone } from "@/lib/format";
import { formatKoreanDate, isoToKstDateKey } from "@/lib/kst";
import { formatBytesLabel } from "@/lib/media-shared";
import type { MyCardDefaultShoe } from "@/lib/my-card-items";
import {
  FEATURED_PB_OPTIONS,
  featuredPbLabel,
  featuredPbValue,
  normalizeFeaturedPb,
  normalizePbDetails,
  pbDetailFor,
  type FeaturedPbKey,
  type PbDetails,
} from "@/lib/pb";

type Props = {
  member: {
    id: string;
    name: string;
    phone: string;
    crewRole: string;
    platformRole: string;
  };
  info: {
    birthDate6: string;
    genderDigit: string;
    address: string;
    email: string;
  };
  crew: { id: string; name: string; color: string; inviteCode: string };
  profile: {
    bio: string;
    avatarUrl?: string;
    /** MY CARD 배경·뒷면 카드 배경 사진 URL (avatarUrl 과 별개) */
    coverPhotoUrl?: string;
    instagramHandle?: string;
    pb5k: string;
    pb10k: string;
    pbHalf: string;
    pbFull: string;
    featuredPb?: string;
    /** PB 달성 대회 정보 {5k|10k|half|full: {race, date, shoe}} */
    pbDetails?: PbDetails;
  };
  account: { username: string; hasPassword: boolean };
  /** 내 러닝 기록 공개 여부 — true 공개(기본) / false 비공개(다른 크루원 프로필 카드에서 최근 러닝 기록 숨김) */
  recordsPublic?: boolean;
  crewless?: boolean;
  otherMemberCount?: number;
  /** 내 소속 크루(최대 2개) — 대항전 대표 크루 선택 패널 */
  crews?: CompetitionCrewItem[];
  /** 상단 MY CARD 실시간 미리보기용 서버 데이터 (홈 MY CARD 와 동일) */
  card: {
    monthKm: number;
    todayKm: number;
    todayCount: number;
    garminConnected: boolean;
    vdot: MemberCardVdot | null;
    badges: MemberBadgeResult[];
    cardCustomization: MemberCardCustomization;
    cardStats: CardUnlockStats;
    /** MY CARD 표시 항목 — 대표 크루 · 기본 신발(마일리지 박스 안 운동화 아이콘) */
    crew?: MemberCardCrew | null;
    defaultShoe?: MyCardDefaultShoe | null;
    social: { likeCount: number; likedByMe: boolean; subscriberCount: number };
    team: { name: string; color: string } | null;
  };
  /** PB 달성 대회 신었던 신발 입력 제안 — 내 신발장(기본·사용 중인 신발)의 이름 */
  shoeSuggestions?: string[];
  /** ⌚ 가민 연동 바 상태 */
  garmin: {
    connected: boolean;
    connectedAt: string | null;
    garminUserId: string | null;
  };
  /** ⌚ 순토 연동 바 상태 — configured=false 면 '준비 중 · 파트너 승인 후 활성화' 배지만 표시 */
  suunto?: {
    configured: boolean;
    connected: boolean;
    username: string | null;
    connectedAt: string | null;
  };
  /** ⌚ 코로스(COROS Open API) 연동 바 상태 — configured=false 면 '준비 중 · 파트너 승인 후 활성화' 배지만 표시 */
  coros?: {
    configured: boolean;
    connected: boolean;
    connectedAt: string | null;
  };
  /** 🔗 소셜 계정 연결(카카오·구글) — provider 활성 여부 + 내 연결 목록 */
  oauth?: {
    providers: { kakao: boolean; google: boolean };
    links: { provider: "kakao" | "google"; email: string | null; nickname: string | null; createdAt: string }[];
  };
  /** /account?oauth=linked… — 소셜 연결 성공 안내(서버에서 문구로 변환) */
  oauthInitialNotice?: string;
  /** /account?oauth_error=… — 소셜 연결 실패 안내 */
  oauthInitialError?: string;
  /** URL ?tab= 값으로 처음 열 탭 — 없으면 첫 탭(내 프로필) */
  initialTab?: AccountTabKey;
  /** 내 가입 현황 탭 내용 (서버 컴포넌트 page.tsx 에서 주입) */
  joinPanel?: ReactNode;
  /** 차단 회원 관리 탭 내용 (서버 컴포넌트 page.tsx 에서 주입) */
  blockedPanel?: ReactNode;
};

/** 해시 링크(#cover-photo · #records-visibility · #account 등) → 열 탭 매핑 */
const ACCOUNT_HASH_TAB: Record<string, AccountTabKey> = {
  profile: "profile",
  "profile-inner": "profile",
  "cover-photo": "profile",
  "pb-details": "profile",
  "pb-details-section": "profile",
  info: "info",
  "my-info": "info",
  "records-visibility": "info",
  account: "account",
  "account-inner": "account",
  crew: "crew",
  crews: "crew",
  "leave-crew": "crew",
  join: "join",
  "my-join-applications": "join",
  blocked: "blocked",
  "blocked-members-section": "blocked",
};

/**
 * /account — 프로필·기본정보·로그인 계정·PB·대표 PB·크루 나가기 설정 화면
 *  · 최상단: /home 과 동일한 실시간 MY CARD 미리보기 (꾸미기·소개·색상 변경 즉시 반영) — 기본 접힘, 1줄 토글 바를 누르면 펼침/접힘
 *  · 그 아래: 가로 슬라이드 탭 6개 — 내 프로필 · 기본 정보 · 로그인 계정 · 내 크루(크루 나가기 포함) · 내 가입 현황 · 차단 회원 관리
 *  · 탭 전환은 HChipStrip(크루방 상단 탭과 같은 칩 규격·칩 자체 활성 표시)으로 하고, 페이지 이동 없이 즉시 패널을 바꾼다
 *  · ?tab= 값과 해시 링크(#cover-photo 등)를 지원하고, 탭을 누르면 주소의 ?tab= 만 조용히 바꾼다
 */
export function AccountView({
  member,
  info,
  crew,
  profile,
  account,
  recordsPublic: initialRecordsPublic = true,
  crewless = false,
  otherMemberCount = 0,
  crews = [],
  card,
  shoeSuggestions = [],
  garmin,
  suunto = { configured: false, connected: false, username: null, connectedAt: null },
  coros = { configured: false, connected: false, connectedAt: null },
  oauth = { providers: { kakao: false, google: false }, links: [] },
  oauthInitialNotice = "",
  oauthInitialError = "",
  initialTab = "profile",
  joinPanel,
  blockedPanel,
}: Props) {
  const router = useRouter();
  const { m } = useI18n();
  const tabLabels: Record<AccountTabKey, string> = {
    profile: m.account.tabProfile,
    info: m.account.tabInfo,
    account: m.account.tabAccount,
    crew: m.account.tabCrew,
    join: m.account.tabJoin,
    blocked: m.account.tabBlocked,
  };

  // 내 프로필
  const [bio, setBio] = useState(profile.bio ?? "");
  const [instagramHandle, setInstagramHandle] = useState(profile.instagramHandle ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatarUrl || null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  // 카드 배경 사진 (MY CARD 배경·뒷면) — 프로필 원 사진과 별도
  const [coverPhotoUrl, setCoverPhotoUrl] = useState<string | null>(profile.coverPhotoUrl || null);
  const [coverBusy, setCoverBusy] = useState<"upload" | "delete" | null>(null);
  const [coverMsg, setCoverMsg] = useState<string | null>(null);
  const [coverErr, setCoverErr] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [pb5k, setPb5k] = useState(profile.pb5k ?? "");
  const [pb10k, setPb10k] = useState(profile.pb10k ?? "");
  const [pbHalf, setPbHalf] = useState(profile.pbHalf ?? "");
  const [pbFull, setPbFull] = useState(profile.pbFull ?? "");
  const [featuredPb, setFeaturedPb] = useState<FeaturedPbKey>(normalizeFeaturedPb(profile.featuredPb));
  const [pbDetails, setPbDetails] = useState<PbDetails>(() => normalizePbDetails(profile.pbDetails));
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  // 상단 MY CARD 미리보기 — 기본 접힘(1줄 토글 바만 보이고 클릭 시 펼침/접힘)
  const [cardOpen, setCardOpen] = useState(false);

  // 하단 가로 슬라이드 탭 6개 — 내 프로필 · 기본 정보 · 로그인 계정 · 내 크루 · 내 가입 현황 · 차단 회원 관리
  const [tab, setTab] = useState<AccountTabKey>(initialTab);
  // 해시 링크로 들어왔을 때 탭 전환이 화면에 반영된 뒤 스크롤할 대상 { 해시, 시도 번호 }
  const [pendingHash, setPendingHash] = useState<{ id: string; seq: number } | null>(null);
  const hashSeqRef = useRef(0);

  /** 탭 선택 — 상태를 즉시 바꾸고 주소의 ?tab= 만 조용히 맞춘다(서버 재요청·화면 깜빡임 없음) */
  function selectTab(next: AccountTabKey) {
    setTab(next);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("tab") !== next || url.hash) {
        url.searchParams.set("tab", next);
        url.hash = "";
        window.history.replaceState(null, "", `${url.pathname}?${url.searchParams.toString()}`);
      }
    } catch {
      /* 주소를 못 바꿔도 이번 화면에서는 탭이 바로 바뀐다 */
    }
  }

  // #records-visibility · #cover-photo · #profile · #account 같은 해시 링크로 들어오면 해당 탭을 열고 그 위치로 스크롤한다
  useEffect(() => {
    function applyHash() {
      const h = window.location.hash.replace(/^#/, "");
      if (!h) return;
      // 요소가 들어 있는 패널을 먼저 찾고(숨겨진 패널도 DOM 에 있음), 없으면 해시 매핑을 따른다
      const el = document.getElementById(h);
      const panelAttr = el?.closest<HTMLElement>("[data-account-panel]")?.dataset.accountPanel;
      const target = isAccountTabKey(panelAttr) ? panelAttr : ACCOUNT_HASH_TAB[h];
      if (!target) return;
      setTab(target);
      hashSeqRef.current += 1;
      setPendingHash({ id: h, seq: hashSeqRef.current });
    }
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);

  // 탭 패널이 보이게 된 다음 프레임에 해시 대상으로 부드럽게 스크롤
  useEffect(() => {
    if (!pendingHash) return;
    const { id: h, seq } = pendingHash;
    const raf = window.requestAnimationFrame(() => {
      const el = document.getElementById(h);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      if (hashSeqRef.current === seq) setPendingHash(null);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pendingHash, tab]);

  // 로그인 계정
  const [accUsername, setAccUsername] = useState(account.username);
  const [accPassword, setAccPassword] = useState("");
  const [accPassword2, setAccPassword2] = useState("");
  const [accCurrent, setAccCurrent] = useState("");
  const [accHasPassword, setAccHasPassword] = useState(account.hasPassword);
  const [accBusy, setAccBusy] = useState(false);
  const [accMsg, setAccMsg] = useState<string | null>(null);
  const [accErr, setAccErr] = useState<string | null>(null);

  // 🔗 소셜 계정 연결(카카오·구글) — 연결됨/연결하기/해제
  const [oauthLinks, setOauthLinks] = useState(oauth.links);
  const [oauthBusy, setOauthBusy] = useState<"kakao" | "google" | null>(null);
  const [oauthMsg, setOauthMsg] = useState<string | null>(oauthInitialNotice || null);
  const [oauthErr, setOauthErr] = useState<string | null>(oauthInitialError || null);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const oauthLinksKey = oauth.links.map((l) => l.provider).sort().join(",");
  const [oauthLinksSyncKey, setOauthLinksSyncKey] = useState(oauthLinksKey);
  if (oauthLinksSyncKey !== oauthLinksKey) {
    setOauthLinksSyncKey(oauthLinksKey);
    setOauthLinks(oauth.links);
  }
  function oauthLabel(provider: "kakao" | "google"): string {
    return provider === "kakao" ? "카카오" : "구글";
  }
  function onConnectOAuth(provider: "kakao" | "google") {
    setOauthErr(null);
    setOauthNotice(null);
    if (!oauth.providers[provider]) {
      setOauthNotice(`${oauthLabel(provider)} 키 연결 준비 중이에요. 키가 연결되면 여기서 바로 소셜 계정을 연결할 수 있어요.`);
      return;
    }
    window.location.assign(`/api/auth/oauth/${provider}/start?mode=link&next=${encodeURIComponent("/account?tab=account")}`);
  }
  async function onUnlinkOAuth(provider: "kakao" | "google") {
    if (oauthBusy) return;
    setOauthErr(null);
    setOauthNotice(null);
    setOauthMsg(null);
    setOauthBusy(provider);
    try {
      const res = await fetch(`/api/auth/oauth/${provider}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "소셜 계정 연결을 해제하지 못했어요.");
      }
      setOauthLinks((prev) => prev.filter((link) => link.provider !== provider));
      setOauthMsg(`${oauthLabel(provider)} 계정 연결을 해제했어요.`);
      router.refresh();
    } catch (err) {
      setOauthErr(err instanceof Error ? err.message : "소셜 계정 연결을 해제하지 못했어요.");
    } finally {
      setOauthBusy(null);
    }
  }

  // 내 기본 정보 (본인만 볼 수 있음) — 생년월일·성별·주소·이메일
  const [infoBirth6, setInfoBirth6] = useState(info.birthDate6);
  const [infoGender, setInfoGender] = useState(info.genderDigit);
  const [infoAddress, setInfoAddress] = useState(info.address);
  const [infoEmail, setInfoEmail] = useState(info.email);
  const [infoBusy, setInfoBusy] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [infoErr, setInfoErr] = useState<string | null>(null);
  const genderRef = useRef<HTMLInputElement>(null);

  // 내 러닝 기록 공개 / 비공개 (원클릭 · 낙관적 즉시 반영, 실패 시 롤백)
  const [recordsPublic, setRecordsPublic] = useState(initialRecordsPublic);
  const [recordsVisBusy, setRecordsVisBusy] = useState(false);
  const [recordsVisMsg, setRecordsVisMsg] = useState<string | null>(null);
  const [recordsVisErr, setRecordsVisErr] = useState<string | null>(null);

  // ⚙ 내 카드 설정 모달 저장 → router.refresh() 로 서버 props 가 갱신되면 아래 입력·MY CARD 미리보기도 따라간다
  // (effect 대신 렌더 중 파생 상태 보정)
  const nextProfileSync = {
    instagramHandle: profile.instagramHandle ?? "",
    avatarUrl: profile.avatarUrl || null,
    coverPhotoUrl: profile.coverPhotoUrl || null,
    recordsPublic: initialRecordsPublic,
  };
  const [profileSync, setProfileSync] = useState(nextProfileSync);
  if (
    profileSync.instagramHandle !== nextProfileSync.instagramHandle ||
    profileSync.avatarUrl !== nextProfileSync.avatarUrl ||
    profileSync.coverPhotoUrl !== nextProfileSync.coverPhotoUrl ||
    profileSync.recordsPublic !== nextProfileSync.recordsPublic
  ) {
    const prev = profileSync;
    setProfileSync(nextProfileSync);
    if (prev.instagramHandle !== nextProfileSync.instagramHandle) setInstagramHandle(nextProfileSync.instagramHandle);
    if (prev.avatarUrl !== nextProfileSync.avatarUrl) setAvatarUrl(nextProfileSync.avatarUrl);
    if (prev.coverPhotoUrl !== nextProfileSync.coverPhotoUrl) setCoverPhotoUrl(nextProfileSync.coverPhotoUrl);
    if (prev.recordsPublic !== nextProfileSync.recordsPublic) setRecordsPublic(nextProfileSync.recordsPublic);
  }

  // 성공 알림은 레이아웃을 밀지 않는 상단 고정 플로팅 토스트로 잠깐(2.2초)만 띄운다
  const [toast, setToast] = useState<{ text: string; seq: number } | null>(null);
  const toastSeqRef = useRef(0);
  const successMsg = infoMsg ?? recordsVisMsg ?? coverMsg ?? profileMsg ?? accMsg ?? oauthMsg ?? null;
  useEffect(() => {
    if (!successMsg) return;
    toastSeqRef.current += 1;
    setToast({ text: successMsg, seq: toastSeqRef.current });
    const timer = window.setTimeout(() => {
      setToast(null);
      setInfoMsg(null);
      setRecordsVisMsg(null);
      setCoverMsg(null);
      setProfileMsg(null);
      setAccMsg(null);
      setOauthMsg(null);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [successMsg]);

  async function onSetRecordsPublic(next: boolean) {
    if (recordsVisBusy || next === recordsPublic) return;
    const prev = recordsPublic;
    setRecordsPublic(next);
    setRecordsVisErr(null);
    setRecordsVisMsg(null);
    setRecordsVisBusy(true);
    try {
      const res = await fetch("/api/me/records-visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordsPublic: next }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true || typeof data.recordsPublic !== "boolean") {
        throw new Error(typeof data.error === "string" ? data.error : "공개 설정을 저장하지 못했습니다.");
      }
      setRecordsPublic(data.recordsPublic);
      setRecordsVisMsg(
        data.recordsPublic
          ? "러닝 기록을 공개로 설정했습니다. 다른 크루원의 프로필 카드에 최근 러닝 기록이 표시됩니다."
          : "러닝 기록을 비공개로 설정했습니다. 다른 크루원의 프로필 카드에서 최근 러닝 기록이 숨겨집니다.",
      );
      router.refresh();
    } catch (err) {
      setRecordsPublic(prev);
      setRecordsVisErr(err instanceof Error ? err.message : "공개 설정을 저장하지 못했습니다.");
    } finally {
      setRecordsVisBusy(false);
    }
  }

  // 크루 나가기
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveErr, setLeaveErr] = useState<string | null>(null);

  async function onSaveAvatar(nextAvatarUrl: string | null) {
    setAvatarBusy(true);
    setProfileErr(null);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/me/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: nextAvatarUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "프로필 사진을 저장하지 못했습니다.");
      }
      setAvatarUrl(nextAvatarUrl);
      setProfileMsg(
        nextAvatarUrl
          ? "프로필 사진을 저장했습니다. 홈 마이 카드·공개 프로필·멤버 목록에 바로 반영됩니다."
          : "프로필 사진을 삭제했습니다.",
      );
      router.refresh();
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function onUploadCoverPhoto(file: File) {
    setCoverErr(null);
    setCoverMsg(null);
    if (!file.type.startsWith("image/")) {
      setCoverErr("이미지 파일(jpg·png·webp)만 올릴 수 있어요.");
      return;
    }
    setCoverBusy("upload");
    try {
      const { blob, size } = await compressCoverImage(file);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      const form = new FormData();
      form.append("file", new File([blob], `card-cover.${ext}`, { type: blob.type }));
      const res = await fetch("/api/me/cover-photo", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true || typeof data.url !== "string") {
        throw new Error(typeof data.error === "string" ? data.error : "카드 배경 사진을 저장하지 못했습니다.");
      }
      setCoverPhotoUrl(data.url);
      setCoverMsg(
        `카드 배경 사진을 저장했습니다. (${formatBytesLabel(size)} 자동 압축) 홈 MY CARD 앞면 배경과 뒤집었을 때 뒷면에 바로 반영됩니다.`,
      );
      router.refresh();
    } catch (err) {
      setCoverErr(err instanceof Error ? err.message : "카드 배경 사진을 저장하지 못했습니다.");
    } finally {
      setCoverBusy(null);
    }
  }

  async function onDeleteCoverPhoto() {
    setCoverErr(null);
    setCoverMsg(null);
    setCoverBusy("delete");
    try {
      const res = await fetch("/api/me/cover-photo", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "카드 배경 사진을 삭제하지 못했습니다.");
      }
      setCoverPhotoUrl(null);
      setCoverMsg("카드 배경 사진을 삭제했습니다. 홈 MY CARD는 깔끔한 기본 배경으로 돌아갑니다.");
      router.refresh();
    } catch (err) {
      setCoverErr(err instanceof Error ? err.message : "카드 배경 사진을 삭제하지 못했습니다.");
    } finally {
      setCoverBusy(null);
    }
  }

  function updatePbDetail(key: FeaturedPbKey, field: "race" | "date" | "shoe", value: string) {
    setPbDetails((prev) => {
      const current = prev[key] ?? { race: null, date: null, shoe: null };
      return { ...prev, [key]: { ...current, [field]: value } };
    });
  }

  async function onSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileBusy(true);
    setProfileErr(null);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/me/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bio, instagramHandle, pb5k, pb10k, pbHalf, pbFull, featuredPb, pbDetails }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "프로필을 저장하지 못했습니다.");
      }
      setInstagramHandle(normalizeInstagramHandle(instagramHandle));
      setPbDetails((prev) => normalizePbDetails(prev));
      setProfileMsg("프로필과 대표 PB를 저장했습니다. 내 카드·공개 프로필에 바로 반영됩니다.");
      router.refresh();
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function onSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    setAccErr(null);
    setAccMsg(null);
    if (accPassword.length < 6) {
      setAccErr("비밀번호는 6자 이상 입력해 주세요.");
      return;
    }
    if (accPassword !== accPassword2) {
      setAccErr("비밀번호와 비밀번호 확인이 서로 달라요.");
      return;
    }
    setAccBusy(true);
    try {
      const res = await fetch("/api/auth/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: accUsername,
          password: accPassword,
          currentPassword: accCurrent,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "로그인 계정을 저장하지 못했습니다.");
      }
      setAccMsg(
        accHasPassword
          ? "로그인 계정을 변경했습니다."
          : "아이디·비밀번호를 등록했습니다. 이제 아이디로 로그인할 수 있어요.",
      );
      setAccHasPassword(true);
      setAccPassword("");
      setAccPassword2("");
      setAccCurrent("");
      router.refresh();
    } catch (err) {
      setAccErr(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setAccBusy(false);
    }
  }

  async function onSaveInfo(e: React.FormEvent) {
    e.preventDefault();
    setInfoErr(null);
    setInfoMsg(null);
    if (!isValidBirthDate6(infoBirth6)) {
      setInfoErr("생년월일 앞 6자리(예: 900101)를 정확히 입력해 주세요.");
      return;
    }
    if (!isValidGenderDigit(infoGender)) {
      setInfoErr("생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요.");
      return;
    }
    if (infoEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(infoEmail.trim())) {
      setInfoErr("이메일 형식을 확인해 주세요.");
      return;
    }
    setInfoBusy(true);
    try {
      const res = await fetch("/api/me/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          birthDate6: infoBirth6,
          genderDigit: infoGender,
          address: infoAddress,
          email: infoEmail,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "내 정보를 저장하지 못했습니다.");
      }
      setInfoMsg("내 정보를 저장했습니다.");
      router.refresh();
    } catch (err) {
      setInfoErr(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setInfoBusy(false);
    }
  }

  async function confirmLeaveCrew() {
    setLeaveBusy(true);
    setLeaveErr(null);
    try {
      const res = await fetch("/api/crew/leave", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "크루를 나가지 못했습니다.");
      }
      setLeaveOpen(false);
      router.push("/home");
      router.refresh();
    } catch (err) {
      setLeaveErr(err instanceof Error ? err.message : "크루를 나가지 못했습니다.");
      setLeaveBusy(false);
    }
  }

  // ── 실시간 MY CARD 미리보기 값 (저장 전 입력·선택 상태 즉시 반영) ──
  const roleLabel = member.crewRole === "owner" ? "크루장" : member.crewRole === "manager" ? "운영진" : null;
  const liveFeaturedKey = normalizeFeaturedPb(featuredPb);
  const liveFeaturedValue = featuredPbValue(liveFeaturedKey, { pb5k, pb10k, pbHalf, pbFull });
  const liveFeaturedDetail = pbDetailFor(normalizePbDetails(pbDetails), liveFeaturedKey);
  const liveInstagram = normalizeInstagramHandle(instagramHandle) || null;

  // MY CARD 렌더러 — /account 상단 실시간 미리보기 + ✨ 카드 꾸미기 상단 미리보기(공용)
  const renderMyCard = (testIdPrefix: string, previewMode = false) => (
    <MemberCard
      testIdPrefix={testIdPrefix}
      previewMode={previewMode}
      memberId={member.id}
      name={member.name}
      avatarUrl={avatarUrl}
      coverPhotoUrl={coverPhotoUrl}
      bio={bio}
      instagramHandle={liveInstagram}
      roleLabel={roleLabel}
      team={card.team}
      featuredPb={{
        label: featuredPbLabel(liveFeaturedKey),
        value: liveFeaturedValue,
        detail: liveFeaturedDetail,
      }}
      monthKm={card.monthKm}
      todayKm={card.todayKm}
      todayCount={card.todayCount}
      garminConnected={garmin.connected}
      vdot={card.vdot}
      badges={card.badges}
      cardCustomization={card.cardCustomization}
      social={card.social}
      crew={card.crew ?? null}
      defaultShoe={card.defaultShoe ?? null}
      coverUploadHref="#cover-photo"
      nameHref="/ranking"
      mileageHref={previewMode ? null : "/me?tab=logs&focus=1"}
      settings={
        previewMode
          ? undefined
          : {
              recordsPublic,
              garmin: { connected: garmin.connected, connectedAt: garmin.connectedAt },
              suunto,
              coros,
              cardStats: card.cardStats,
            }
      }
    />
  );

  return (
    <div className="space-y-4" data-testid="account-view">
      {toast && (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            key={toast.seq}
            data-testid="account-toast"
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast.text}
          </div>
        </div>
      )}
      {/* 🌐 언어 · 국가 설정 — 한국(KR)=한국어 · 글로벌(SG·MY·PH)=English (모든 탭에서 항상 노출) */}
      <AccountLocalePanel />
      {/* 1) 최상단 — /home 과 동일한 실시간 MY CARD 미리보기 (기본 접힘 · 1줄 토글 바 클릭 시 펼침/접힘) */}
      <section data-testid="account-card-section" className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h1 className="text-[15px] font-extrabold tracking-tight text-slate-900">{m.account.heading}</h1>
          <Link
            href="/me"
            data-testid="account-me-link"
            className="shrink-0 text-[11.5px] font-extrabold text-blue-600 hover:underline"
          >
            {m.account.meLink}
          </Link>
        </div>
        <button
          type="button"
          data-testid="account-my-card-toggle"
          aria-expanded={cardOpen}
          aria-controls="account-my-card-panel"
          aria-label={cardOpen ? m.account.cardToggleAriaCollapse : m.account.cardToggleAriaExpand}
          onClick={() => setCardOpen((v) => !v)}
          className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white px-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-blue-300 hover:bg-sky-50/70"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-[12.5px] font-extrabold tracking-tight text-slate-900">{m.account.cardPreview}</span>
            <span className="hidden truncate text-[11px] font-semibold text-slate-400 sm:inline">
              {m.account.cardHint}
            </span>
          </span>
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-sky-100 bg-sky-50/80 px-2.5 text-[11px] font-extrabold text-blue-700">
            {cardOpen ? m.account.collapse : m.account.expand}
            <svg
              viewBox="0 0 24 24"
              className={`h-3 w-3 transition-transform duration-200 ${cardOpen ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </button>
        {cardOpen && (
          <div id="account-my-card-panel" data-testid="account-my-card-panel" data-open="true">
            {renderMyCard("account-my-card")}
          </div>
        )}
      </section>


      {/* 하단 메뉴 — 가로 슬라이드 탭 6개: 내 프로필 · 기본 정보 · 로그인 계정 · 내 크루(크루 나가기 포함) · 내 가입 현황 · 차단 회원 관리 */}
      <div className="relative" data-testid="account-tabs-wrap">
        <HChipStrip
          items={ACCOUNT_TAB_KEYS.map((key) => ({
            key,
            label: tabLabels[key],
            active: tab === key,
            testId: `account-tab-${key}`,
          }))}
          ariaLabel={m.account.tabsAria}
          testId="account-tabs"
          compact
          rememberScrollKey="account-tabs"
          centerActiveOnMount
          onItemSelect={(key) => selectTab(normalizeAccountTab(key))}
        />
      </div>

      {/* 탭 1) 내 프로필 — 사진·카드 배경·한 줄 소개·인스타·PB·대표 PB */}
      <div
        data-account-panel="profile"
        data-testid="account-panel-profile"
        className={tab === "profile" ? "animate-pop" : "hidden"}
      >
        <section id="profile" data-testid="account-section-profile" className="panel scroll-mt-20 p-4 sm:p-5">
          <section id="profile-inner" className="scroll-mt-20">
            <h2 className="text-[14px] font-extrabold text-slate-900">
              🙋 내 프로필{" "}
              <span className="text-[11px] font-semibold text-slate-500">
                — 크루원이 내 이름을 누르면 이 카드가 보입니다
              </span>
            </h2>
            <form onSubmit={onSaveProfile} className="mt-3 space-y-3">
              <div
                className="flex flex-wrap items-center gap-4 rounded-xl border border-sky-100 bg-sky-50/60 p-3.5"
                data-testid="account-avatar-section"
              >
                <MemberAvatar
                  name={member.name}
                  avatarUrl={avatarUrl}
                  size={76}
                  frame={card.cardCustomization.avatarFrame}
                  testId="account-avatar-preview"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-extrabold text-slate-900">📸 프로필 사진</div>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
                    홈 마이 카드 · 공개 프로필 카드 · 멤버 목록 · 게시판 작성자에 표시됩니다. 원형 틀에서 드래그·줌으로
                    크롭하면 256×256 JPEG로 저장돼요.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      data-testid="account-avatar-file"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        if (file) setAvatarFile(file);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="btn-ghost !py-1.5 !text-[12px]"
                      disabled={avatarBusy}
                      data-testid="account-avatar-upload"
                      onClick={() => avatarInputRef.current?.click()}
                    >
                      {avatarBusy ? "저장 중…" : avatarUrl ? "📷 프로필 사진 변경" : "📷 프로필 사진 등록"}
                    </button>
                    {avatarUrl ? (
                      <button
                        type="button"
                        className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-[12px] font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                        disabled={avatarBusy}
                        data-testid="account-avatar-remove"
                        onClick={() => void onSaveAvatar(null)}
                      >
                        🗑️ 사진 삭제
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* 카드 배경 사진 (MY CARD 배경·뒷면) — 프로필 원 사진과 별개로 업로드/교체/삭제 */}
              <div
                id="cover-photo"
                data-testid="account-cover-photo-section"
                className="scroll-mt-20 rounded-xl border border-sky-100 bg-sky-50/60 p-3.5"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div
                    data-testid="account-cover-photo-preview"
                    className="relative aspect-[3/4] w-[108px] shrink-0 overflow-hidden rounded-xl border border-sky-200 bg-gradient-to-br from-sky-100 via-white to-blue-50"
                  >
                    {coverPhotoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coverPhotoUrl}
                        alt="카드 배경 사진 미리보기"
                        data-testid="account-cover-photo-img"
                        className="h-full w-full object-cover object-center"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-[10.5px] font-bold text-slate-400">
                        <span className="text-[20px] leading-none" aria-hidden="true">
                          🖼️
                        </span>
                        미등록
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-extrabold text-slate-900">
                      🖼️ 카드 배경 사진{" "}
                      <span className="text-[11px] font-semibold text-slate-500">(MY CARD 배경 · 뒷면)</span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500">
                      홈 MY CARD 앞면에 은은하게 깔리고, 카드를 뒤집으면 사진이 가득 크게 보여요. 프로필 원 사진과 별도로
                      관리되며, 세로 사진을 권장합니다(최대 1600px 자동 압축 · JPG/PNG/WebP).
                    </p>
                    <input
                      ref={coverInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      data-testid="account-cover-photo-file"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.target.value = "";
                        if (file) void onUploadCoverPhoto(file);
                      }}
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn-ghost !py-1.5 !text-[12px]"
                        disabled={coverBusy != null}
                        data-testid="account-cover-photo-upload"
                        onClick={() => coverInputRef.current?.click()}
                      >
                        {coverBusy === "upload"
                          ? "저장 중…"
                          : coverPhotoUrl
                            ? "📷 카드 배경 사진 변경"
                            : "📷 카드 배경 사진 업로드"}
                      </button>
                      {coverPhotoUrl ? (
                        <button
                          type="button"
                          className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-[12px] font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                          disabled={coverBusy != null}
                          data-testid="account-cover-photo-remove"
                          onClick={() => void onDeleteCoverPhoto()}
                        >
                          {coverBusy === "delete" ? "삭제 중…" : "🗑️ 카드 배경 사진 삭제"}
                        </button>
                      ) : null}
                    </div>
                    {coverErr ? (
                      <p
                        data-testid="account-cover-photo-error"
                        className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] font-semibold text-red-600"
                      >
                        {coverErr}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
              <div>
                <label htmlFor="prof-bio" className="mb-1 block text-[12px] font-bold text-slate-700">
                  한 줄 소개
                </label>
                <input
                  id="prof-bio"
                  data-testid="account-bio"
                  className="field"
                  maxLength={200}
                  placeholder="예) 한강 10K 매일 뛰어요!"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-slate-400">입력하는 즉시 위 MY CARD에 미리 보입니다.</p>
              </div>
              <div>
                <label htmlFor="prof-instagram" className="mb-1 block text-[12px] font-bold text-slate-700">
                  인스타그램 (선택/공개)
                </label>
                <div className="flex items-center overflow-hidden rounded-xl border border-[#cfe2fb] bg-white transition-colors focus-within:border-blue-500 focus-within:ring-[3px] focus-within:ring-blue-500/15">
                  <span className="flex shrink-0 items-center justify-center self-stretch border-r border-sky-100 bg-sky-50 px-3.5 text-[15px] font-extrabold text-blue-600">
                    @
                  </span>
                  <input
                    id="prof-instagram"
                    className="w-full bg-transparent px-3 py-2.5 text-[0.925rem] text-slate-900 outline-none placeholder:text-slate-400"
                    maxLength={80}
                    placeholder="아이디만 입력 (예: running_id)"
                    value={instagramHandle}
                    onChange={(e) => setInstagramHandle(e.target.value)}
                    data-testid="account-instagram"
                  />
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  앞의 @는 자동으로 붙습니다. 아이디만 입력하면 홈 마이 카드·공개 프로필 카드에 @아이디로 표시됩니다. 비워
                  두면 표시되지 않습니다.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="prof-pb5k" className="mb-1 block text-[12px] font-bold text-slate-700">
                    PB 5K
                  </label>
                  <input id="prof-pb5k" data-testid="account-pb5k" className="field" maxLength={20} placeholder="예) 19:30" value={pb5k} onChange={(e) => setPb5k(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="prof-pb10k" className="mb-1 block text-[12px] font-bold text-slate-700">
                    PB 10K
                  </label>
                  <input id="prof-pb10k" data-testid="account-pb10k" className="field" maxLength={20} placeholder="예) 41:20" value={pb10k} onChange={(e) => setPb10k(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="prof-pbhalf" className="mb-1 block text-[12px] font-bold text-slate-700">
                    PB 하프
                  </label>
                  <input id="prof-pbhalf" data-testid="account-pbhalf" className="field" maxLength={20} placeholder="예) 1:32:10" value={pbHalf} onChange={(e) => setPbHalf(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="prof-pbfull" className="mb-1 block text-[12px] font-bold text-slate-700">
                    PB 풀코스
                  </label>
                  <input id="prof-pbfull" data-testid="account-pbfull" className="field" maxLength={20} placeholder="예) 3:15:00" value={pbFull} onChange={(e) => setPbFull(e.target.value)} />
                </div>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[12px] font-extrabold text-slate-800">🏅 대표 PB 선택</span>
                  <span className="text-[10.5px] text-slate-500">내 홈 카드·공개 프로필 상단에 크게 표시됩니다</span>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5" role="group" aria-label="대표 PB 선택">
                  {FEATURED_PB_OPTIONS.map((opt) => {
                    const active = featuredPb === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`featured-pb-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => setFeaturedPb(opt.id)}
                        className={`rounded-xl border px-2 py-2 text-[12px] font-extrabold transition-colors ${
                          active
                            ? "border-blue-500 bg-blue-600 text-white shadow-sm"
                            : "border-sky-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="rounded-xl border border-sky-100 bg-sky-50/50 px-3.5 py-3" data-testid="pb-details-section">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[12px] font-extrabold text-slate-800">🏁 PB 달성 대회 정보 <span className="font-normal text-slate-400">(선택)</span></span>
                  <span className="text-[10.5px] text-slate-500">대표 PB 카드를 누르면 뒤집히며 대회명·날짜·신었던 신발이 표시됩니다</span>
                </div>
                <div className="mt-2.5 space-y-2">
                  {FEATURED_PB_OPTIONS.map((opt) => (
                    <div key={opt.id} className="rounded-lg border border-sky-100 bg-white/70 p-2">
                      <div className="grid gap-1.5 sm:grid-cols-[72px_minmax(0,1fr)_150px] sm:items-center sm:gap-2">
                        <span className="text-[11.5px] font-extrabold text-slate-600">PB {opt.label}</span>
                        <input
                          className="field min-w-0 w-full !py-2"
                          maxLength={80}
                          placeholder="달성 대회명 (예: 2026 서울 국제마라톤)"
                          value={pbDetails[opt.id]?.race ?? ""}
                          onChange={(e) => updatePbDetail(opt.id, "race", e.target.value)}
                          data-testid={`pb-detail-race-${opt.id}`}
                          aria-label={`PB ${opt.label} 달성 대회명`}
                        />
                        <input
                          type="date"
                          className="field min-w-0 w-full !py-2"
                          value={pbDetails[opt.id]?.date ?? ""}
                          onChange={(e) => updatePbDetail(opt.id, "date", e.target.value)}
                          data-testid={`pb-detail-date-${opt.id}`}
                          aria-label={`PB ${opt.label} 달성 일시`}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5 sm:pl-[80px]">
                        <label
                          htmlFor={`pb-detail-shoe-${opt.id}`}
                          className="shrink-0 text-[10.5px] font-extrabold whitespace-nowrap text-slate-500"
                        >
                          👟 신었던 신발
                        </label>
                        <input
                          id={`pb-detail-shoe-${opt.id}`}
                          className="field min-w-0 flex-1 !py-1.5 !text-[12px]"
                          maxLength={60}
                          list="pb-shoe-suggestions"
                          placeholder="예: Nike Vaporfly 3 (선택)"
                          value={pbDetails[opt.id]?.shoe ?? ""}
                          onChange={(e) => updatePbDetail(opt.id, "shoe", e.target.value)}
                          data-testid={`pb-detail-shoe-${opt.id}`}
                          aria-label={`PB ${opt.label} 신었던 신발`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {shoeSuggestions.length > 0 ? (
                  <datalist id="pb-shoe-suggestions">
                    {shoeSuggestions.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                ) : null}
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  대회명·날짜·신발을 모두 비워 두면 “달성 대회 정보 미입력”으로 표시됩니다. 공식기록 랭킹에 해당 종목 기록을 등록해 두었다면 자동으로 참고해 채워집니다. 신었던 신발은 내 신발장 이름이 입력 제안으로 뜨고, 자유롭게 직접 써도 됩니다.
                </p>
              </div>
              {profileErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">
                  {profileErr}
                </div>
              )}
              <div className="flex justify-end">
                <button type="submit" data-testid="account-profile-save" className="btn-primary !py-2 !text-[13px]" disabled={profileBusy}>
                  {profileBusy ? "저장 중…" : "프로필 저장"}
                </button>
              </div>
            </form>
          </section>
        </section>
      </div>

      {/* 탭 2) 기본 정보 — 생년월일·성별·주소·이메일 + 내 러닝 기록 공개 설정 */}
      <div
        data-account-panel="info"
        data-testid="account-panel-info"
        className={tab === "info" ? "animate-pop" : "hidden"}
      >
        <section id="info" data-testid="account-section-info" className="panel scroll-mt-20 p-4 sm:p-5">
          <section id="my-info" className="scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-extrabold text-slate-900">🪪 내 기본 정보</h2>
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                🔒 본인에게만 보여요
              </span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
              생년월일·성별·주소·이메일은 본인만 확인할 수 있고, 다른 크루원의 프로필 카드에는 공개되지 않습니다. 주소는 경품
              이벤트·대회 안내에, 이메일은 비밀번호 찾기 안내에 활용됩니다.
            </p>
            <form onSubmit={onSaveInfo} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="info-birth6" className="mb-1 block text-[12px] font-bold text-slate-700">
                    생년월일 <span className="font-normal text-slate-400">(앞 6자리 - 뒷자리 1자리 성별)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="info-birth6"
                      className="field max-w-[150px] font-mono tracking-[0.18em]"
                      placeholder="900101"
                      inputMode="numeric"
                      maxLength={6}
                      value={infoBirth6}
                      onChange={(e) => {
                        const next = e.target.value.replace(/[^0-9]/g, "").slice(0, 6);
                        setInfoBirth6(next);
                        if (next.length === 6) genderRef.current?.focus();
                      }}
                      required
                    />
                    <span className="text-[18px] font-extrabold text-slate-400">-</span>
                    <input
                      ref={genderRef}
                      id="info-gender"
                      className="field w-[54px] max-w-[54px] text-center font-mono"
                      style={{ width: 54, maxWidth: 54 }}
                      placeholder="1"
                      inputMode="numeric"
                      maxLength={1}
                      value={infoGender}
                      onChange={(e) => setInfoGender(e.target.value.replace(/[^0-9]/g, "").slice(0, 1))}
                      aria-label="주민등록번호 뒷자리 1자리 (성별)"
                      required
                    />
                    <span className="text-[11.5px] text-slate-400">
                      {genderDigitLabel(infoGender)} (1·3 남성 · 2·4 여성)
                    </span>
                  </div>
                </div>
                <div>
                  <label htmlFor="info-email" className="mb-1 block text-[12px] font-bold text-slate-700">
                    이메일 <span className="font-normal text-slate-400">(선택 · 비밀번호 찾기용)</span>
                  </label>
                  <input
                    id="info-email"
                    type="email"
                    className="field"
                    placeholder="예) runner@example.com"
                    value={infoEmail}
                    onChange={(e) => setInfoEmail(e.target.value)}
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="info-address" className="mb-1 block text-[12px] font-bold text-slate-700">
                    주소 <span className="font-normal text-slate-400">(선택)</span>
                  </label>
                  <input
                    id="info-address"
                    className="field"
                    placeholder="예) 서울특별시 송파구 올림픽로 123"
                    value={infoAddress}
                    onChange={(e) => setInfoAddress(e.target.value)}
                    autoComplete="street-address"
                    maxLength={200}
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[12px] font-bold text-slate-700">연락처</span>
                  <div className="field cursor-default bg-slate-50 font-mono text-slate-700">{formatPhone(member.phone) || "-"}</div>
                </div>
              </div>
              {infoErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">{infoErr}</div>
              )}
              <div className="flex justify-end">
                <button type="submit" className="btn-primary !py-2 !text-[13px]" disabled={infoBusy}>
                  {infoBusy ? "저장 중…" : "내 정보 저장"}
                </button>
              </div>
            </form>

            {/* 내 러닝 기록 공개 설정 — 원클릭 토글 */}
            <section
              id="records-visibility"
              className="mt-4 rounded-2xl border border-sky-100 bg-sky-50/50 p-4 scroll-mt-20"
              data-testid="account-records-visibility"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[14px] font-extrabold text-slate-900">🔒 내 러닝 기록 공개 설정</h2>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
                    비공개로 바꾸면 다른 크루원이 내 프로필 카드를 열었을 때{" "}
                    <b className="text-slate-700">최근 러닝 기록</b>이 보이지 않아요. 내 <b className="text-slate-700">/me</b>{" "}
                    화면·마일리지 합계·PB는 그대로 보입니다.
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="내 러닝 기록 공개 설정"
                  data-testid="account-records-visibility-toggle"
                  className="inline-flex shrink-0 items-center self-start rounded-full border border-sky-200 bg-white p-0.5 sm:self-auto"
                >
                  <button
                    type="button"
                    data-testid="account-records-visibility-public"
                    aria-pressed={recordsPublic}
                    disabled={recordsVisBusy}
                    onClick={() => void onSetRecordsPublic(true)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-extrabold transition-colors ${
                      recordsPublic ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:text-blue-700"
                    }`}
                  >
                    🌐 공개
                  </button>
                  <button
                    type="button"
                    data-testid="account-records-visibility-private"
                    aria-pressed={!recordsPublic}
                    disabled={recordsVisBusy}
                    onClick={() => void onSetRecordsPublic(false)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-extrabold transition-colors ${
                      !recordsPublic ? "bg-slate-700 text-white shadow-sm" : "text-slate-500 hover:text-blue-700"
                    }`}
                  >
                    🔒 비공개
                  </button>
                </div>
              </div>
              <p
                data-testid="account-records-visibility-status"
                className={`mt-2 text-[11.5px] font-semibold ${recordsPublic ? "text-slate-400" : "text-slate-600"}`}
              >
                {recordsPublic
                  ? "🌐 공개 중 — 다른 크루원의 프로필 카드에 최근 러닝 기록이 보입니다."
                  : "🔒 비공개 — 다른 크루원의 프로필 카드에서 최근 러닝 기록이 숨겨집니다."}
              </p>
              {recordsVisErr && (
                <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">
                  {recordsVisErr}
                </div>
              )}
            </section>
          </section>
        </section>
      </div>

      {/* 탭 3) 로그인 계정 — 레거시 회원도 여기서 아이디·비밀번호를 등록한다 */}
      <div
        data-account-panel="account"
        data-testid="account-panel-account"
        className={tab === "account" ? "animate-pop" : "hidden"}
      >
        <section id="account" data-testid="account-section-account" className="panel scroll-mt-20 p-4 sm:p-5">
          <section id="account-inner" className="scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-extrabold text-slate-900">🔐 로그인 계정</h2>
              {accHasPassword ? (
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700">
                  아이디 로그인 사용 중
                </span>
              ) : (
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
                  아이디·비밀번호 미등록
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
              {accHasPassword
                ? "아이디와 비밀번호를 바꾸려면 현재 비밀번호를 확인한 뒤 새 비밀번호를 입력해 주세요."
                : "아직 아이디·비밀번호가 등록되지 않았어요. 아이디와 비밀번호를 한 번 등록해 두면 다음부터 아이디로 간편하게 로그인할 수 있습니다."}
            </p>
            <form onSubmit={onSaveAccount} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="acc-username" className="mb-1 block text-[12px] font-bold text-slate-700">
                    아이디 (이메일 가능)
                  </label>
                  <input
                    id="acc-username"
                    className="field"
                    placeholder="영문·숫자 4자 이상"
                    value={accUsername}
                    onChange={(e) => setAccUsername(e.target.value)}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="acc-password" className="mb-1 block text-[12px] font-bold text-slate-700">
                    {accHasPassword ? "새 비밀번호" : "비밀번호"}
                  </label>
                  <input
                    id="acc-password"
                    type="password"
                    className="field"
                    placeholder="6자 이상"
                    value={accPassword}
                    onChange={(e) => setAccPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="acc-password2" className="mb-1 block text-[12px] font-bold text-slate-700">
                    비밀번호 확인
                  </label>
                  <input
                    id="acc-password2"
                    type="password"
                    className="field"
                    placeholder="다시 입력"
                    value={accPassword2}
                    onChange={(e) => setAccPassword2(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </div>
              </div>
              {accHasPassword && (
                <div className="sm:max-w-xs">
                  <label htmlFor="acc-current" className="mb-1 block text-[12px] font-bold text-slate-700">
                    현재 비밀번호
                  </label>
                  <input
                    id="acc-current"
                    type="password"
                    className="field"
                    placeholder="현재 비밀번호"
                    value={accCurrent}
                    onChange={(e) => setAccCurrent(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </div>
              )}
              {accErr && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">{accErr}</div>
              )}
              <div className="flex justify-end">
                <button type="submit" className="btn-primary !py-2 !text-[13px]" disabled={accBusy}>
                  {accBusy ? "저장 중…" : accHasPassword ? "계정 변경" : "아이디·비밀번호 등록"}
                </button>
              </div>
            </form>
          </section>

          {/* 🔗 소셜 계정 연결(카카오 · 구글) — 연결됨/연결하기/해제 */}
          <div className="mt-4 border-t border-sky-100 pt-4" data-testid="account-oauth-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-extrabold text-slate-900">🔗 소셜 계정 연결</h3>
              <span className="text-[11px] font-semibold text-slate-400">카카오 · 구글로 바로 로그인</span>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
              연결해 두면 다음부터 로그인 화면에서 카카오·구글 버튼 한 번으로 바로 들어올 수 있어요.
            </p>
            <div className="mt-2.5 space-y-2">
              {(["kakao", "google"] as const).map((provider) => {
                const linked = oauthLinks.find((link) => link.provider === provider) ?? null;
                const configured = oauth.providers[provider];
                const label = oauthLabel(provider);
                return (
                  <div
                    key={provider}
                    data-testid={`account-oauth-row-${provider}`}
                    data-linked={linked ? "true" : "false"}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                      linked ? "border-sky-200 bg-sky-50" : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-black ${
                          provider === "kakao"
                            ? "bg-[#FEE500] text-[#191919]"
                            : "border border-slate-200 bg-white text-blue-600"
                        }`}
                      >
                        {provider === "kakao" ? "K" : "G"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-extrabold text-slate-900">
                          <span>{label}</span>
                          {linked ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              연결됨
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-500">
                              {configured ? "연결 안 됨" : "준비 중"}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {linked
                            ? `${linked.email ? `${linked.email} · ` : ""}연결 ${formatKoreanDate(isoToKstDateKey(linked.createdAt))}`
                            : configured
                              ? `${label} 계정을 연결할 수 있어요.`
                              : `${label} 키 연결 준비 중이에요.`}
                        </div>
                      </div>
                    </div>
                    {linked ? (
                      <button
                        type="button"
                        data-testid={`account-oauth-unlink-${provider}`}
                        onClick={() => void onUnlinkOAuth(provider)}
                        disabled={oauthBusy !== null}
                        className="btn-danger shrink-0 !px-3 !py-1.5 !text-[12px]"
                      >
                        {oauthBusy === provider ? "해제 중…" : "연결 해제"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid={`account-oauth-connect-${provider}`}
                        onClick={() => onConnectOAuth(provider)}
                        className="btn-ghost shrink-0 !px-3 !py-1.5 !text-[12px]"
                      >
                        연결하기
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {oauthNotice ? (
              <p
                data-testid="account-oauth-notice"
                role="status"
                className="mt-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11.5px] leading-snug font-semibold text-slate-700"
              >
                {oauthNotice}
              </p>
            ) : null}
            {oauthErr ? (
              <p
                data-testid="account-oauth-error"
                role="alert"
                className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] leading-snug font-semibold text-red-600"
              >
                {oauthErr}
              </p>
            ) : null}
            <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
              마지막 로그인 수단인 소셜 계정은 해제할 수 없어요. 먼저 아이디·비밀번호를 등록하거나 다른 소셜 계정을 연결해 주세요.
            </p>
          </div>
        </section>
      </div>

      {/* 탭 4) 내 크루 — 대항전 대표 크루 설정(최대 2개 크루) + 크루 나가기 */}
      <div
        data-account-panel="crew"
        data-testid="account-panel-crew"
        className={tab === "crew" ? "animate-pop space-y-4" : "hidden"}
      >
        <CrewCompetitionPanel crews={crews ?? []} max={2} />
        {!crewless && (
          <section
            id="leave-crew"
            className="panel flex scroll-mt-20 flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
            data-testid="leave-crew-section"
          >
            <div>
              <h2 className="text-[14px] font-extrabold text-slate-900">🚪 크루 나가기</h2>
              <p className="mt-0.5 text-[12px] text-slate-500">
                크루를 나가면 무소속 회원이 되어 광장·홈에서 다른 크루를 찾아 가입 신청할 수 있어요.
              </p>
            </div>
            <button
              type="button"
              data-testid="leave-crew-btn"
              onClick={() => {
                setLeaveErr(null);
                setLeaveOpen(true);
              }}
              className="shrink-0 rounded-xl border border-rose-200 bg-white px-4 py-2 text-[12.5px] font-bold text-rose-600 transition hover:bg-rose-50"
            >
              크루 나가기
            </button>
          </section>
        )}
      </div>

      {/* 탭 5) 내 가입 현황 */}
      <div
        data-account-panel="join"
        data-testid="account-panel-join"
        className={tab === "join" ? "animate-pop" : "hidden"}
      >
        {joinPanel}
      </div>

      {/* 탭 6) 차단 회원 관리 */}
      <div
        data-account-panel="blocked"
        data-testid="account-panel-blocked"
        className={tab === "blocked" ? "animate-pop" : "hidden"}
      >
        {blockedPanel}
      </div>

      <AvatarCropModal
        file={avatarFile}
        open={avatarFile != null}
        pending={avatarBusy}
        title="🙋 내 프로필 사진 편집"
        description="원형 틀 안에서 사진을 드래그해 위치를 맞추고, 슬라이더로 크기를 조절하세요. 아래 [적용 및 저장]을 누르면 256×256 JPEG로 저장됩니다."
        onClose={() => setAvatarFile(null)}
        onApply={(dataUrl) => {
          setAvatarFile(null);
          void onSaveAvatar(dataUrl);
        }}
      />

      <CrewModal
        open={leaveOpen}
        onOpenChange={(open) => {
          if (!leaveBusy) setLeaveOpen(open);
        }}
        maxWidthClass="max-w-md"
        title="🚪 정말 크루를 나가시겠어요?"
        description={`${crew.name}에서 나가면 크루방·훈련표·대회 일정을 볼 수 없게 됩니다.`}
      >
        <div className="space-y-3" data-testid="leave-crew-modal">
          {member.crewRole === "owner" ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-amber-800">
              {otherMemberCount > 0
                ? "먼저 다른 크루원에게 크루장을 위임한 뒤 나갈 수 있습니다."
                : "혼자 남은 크루장입니다. 나가면 이 크루의 데이터가 정리됩니다."}
            </p>
          ) : null}
          {leaveErr ? (
            <p
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12.5px] font-semibold text-rose-600"
              data-testid="leave-crew-error"
            >
              {leaveErr}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-testid="leave-crew-cancel"
              disabled={leaveBusy}
              onClick={() => setLeaveOpen(false)}
              className="btn-ghost !py-2 !text-[12.5px]"
            >
              취소
            </button>
            <button
              type="button"
              data-testid="leave-crew-confirm"
              disabled={leaveBusy}
              onClick={() => void confirmLeaveCrew()}
              className="rounded-xl bg-rose-500 px-4 py-2 text-[12.5px] font-extrabold text-white transition hover:bg-rose-600 disabled:opacity-50"
            >
              {leaveBusy ? "나가는 중…" : "크루 나가기"}
            </button>
          </div>
        </div>
      </CrewModal>
    </div>
  );
}
