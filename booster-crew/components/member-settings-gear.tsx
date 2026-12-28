"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CardCustomizer } from "@/components/card-customizer";
import { CrewModal } from "@/components/crew-modal";
import { compressCoverImage, compressSquareImage } from "@/components/image-uploader";
import { MemberAvatar } from "@/components/member-avatar";
import { MemberCard, type MemberCardCrew, type MemberCardVdot } from "@/components/member-card";
import { PHOTO_DELETE_BTN_CLASS, PHOTO_UPLOAD_BTN_CLASS } from "@/components/photo-action-btn";
import { normalizeInstagramHandle } from "@/lib/account";
import type { MemberBadgeResult } from "@/lib/badges";
import {
  parseCardCustomization,
  type CardUnlockStats,
  type MemberCardCustomization,
} from "@/lib/card-custom";
import { formatKoreanDate, isoToKstDateKey } from "@/lib/kst";
import type { MyCardRecentRun } from "@/lib/my-card-items";
import type { PbDetail } from "@/lib/pb";

/** 카드 꾸미기 라이브 미리보기용 MY CARD 데이터 (서버 MemberCard props 중 직렬화 가능한 값) */
export type MemberCardPreviewData = {
  memberId: string;
  name: string;
  avatarUrl: string | null;
  coverPhotoUrl: string | null;
  bio: string | null;
  instagramHandle: string | null;
  roleLabel: string | null;
  team: { name: string; color: string } | null;
  featuredPb: { label: string; value: string | null; detail: PbDetail | null };
  monthKm: number;
  todayKm: number;
  todayCount: number;
  garminConnected: boolean;
  vdot: MemberCardVdot | null;
  social?: { likeCount: number; likedByMe: boolean; subscriberCount: number };
  /** 표시 항목 — 최근 러닝 요약 */
  recentRun?: MyCardRecentRun | null;
  /** 표시 항목 — 대표 크루 (뱃지 줄 맨 앞 엠블럼) */
  crew?: MemberCardCrew | null;
  /** 표시 항목 — 대표 신발 이름 */
  defaultShoeName?: string | null;
};

/** 본인 /home MY CARD ⚙ 내 카드 설정 모달 초기값 */
export type MemberCardSettings = {
  recordsPublic: boolean;
  garmin: { connected: boolean; connectedAt: string | null };
  suunto: { configured: boolean; connected: boolean; username: string | null; connectedAt: string | null };
  coros: { configured: boolean; connected: boolean; connectedAt: string | null };
  cardStats: CardUnlockStats;
  /** MY CARD D-Day 빠른 선택 — 내가 참여 신청한 다가오는 대회 (제목·날짜 YYYY-MM-DD) */
  ddayRaces?: { title: string; dateKey: string }[];
};

type WatchState = { configured: boolean; connected: boolean };

function watchStatusLabel(w: WatchState, name: string): string {
  if (!w.configured) return `${name} 자동 연동 준비 중 · 파트너 승인 후 활성화`;
  return w.connected ? `${name} 연동 중` : `${name} 시계 러닝 자동 반영`;
}

function connectedDate(iso: string | null): string {
  const key = iso ? isoToKstDateKey(iso) : null;
  return key ? ` · 연결 ${formatKoreanDate(key)}` : "";
}

/**
 * MY CARD 우측 상단 `⚙` 내 카드 설정 버튼 (본인 /home MY CARD 전용)
 *  · `↻` 뒤집기 버튼(32×32) 왼쪽에 [인스타(등록 시)] [⚙] [↻] 순서로 나란히 놓인다 (RoomHeroFlip frontActions, gap-2)
 *  · 클릭 시 모달 하나로 커버 사진 · 카드 꾸미기(심플) · 인스타그램 · 공개/비공개 설정 · 시계 연동 설정을 정리한다
 *  · 저장 성공 → 상단 고정 플로팅 토스트(toast-pop, 2.2초, CLS 0) + router.refresh()
 *  · 기존 API 그대로 재사용: /api/me/cover-photo · /api/me/card-style · /api/me/profile · /api/me/records-visibility
 */
export function MemberSettingsGear({
  instagramHandle,
  coverUrl = "",
  recordsPublic,
  garmin,
  suunto,
  coros,
  cardCustomization,
  cardStats,
  badges,
  previewData,
  ddayRaces = [],
  testIdPrefix = "my-card-gear",
}: {
  instagramHandle: string;
  coverUrl: string;
  recordsPublic: boolean;
  garmin: { connected: boolean; connectedAt: string | null };
  suunto: { configured: boolean; connected: boolean; username: string | null; connectedAt: string | null };
  coros: { configured: boolean; connected: boolean; connectedAt: string | null };
  cardCustomization: MemberCardCustomization;
  cardStats: CardUnlockStats;
  badges: MemberBadgeResult[];
  /** 카드 꾸미기 상단 라이브 미리보기용 MY CARD 값 */
  previewData: MemberCardPreviewData;
  /** D-Day 빠른 선택 — 참여 신청한 다가오는 대회 */
  ddayRaces?: { title: string; dateKey: string }[];
  testIdPrefix?: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"cover" | "delete" | "style" | "instagram" | "visibility" | "avatar" | "avatarDelete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [styleErr, setStyleErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; seq: number } | null>(null);

  // 서버 props 를 기본값으로 쓰고, 저장 직후에는 로컬 오버라이드로 카드·모달에 즉시 반영한다
  const [coverOverride, setCoverOverride] = useState<string | null>(null);
  // 원형 프로필 사진 — undefined = 서버 props 사용, null = 삭제됨, string = data URL 즉시 반영
  const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(undefined);
  const [igInput, setIgInput] = useState(instagramHandle);
  const [igSaved, setIgSaved] = useState(instagramHandle);
  const [recordsPublicState, setRecordsPublicState] = useState(recordsPublic);
  const [cardStyle, setCardStyle] = useState<MemberCardCustomization>(cardCustomization);
  // 원형 프로필 테두리 — 잠긴 테두리를 탭하면 미리보기 카드에만 반영된다 (저장 안 됨)
  const [avatarFramePreview, setAvatarFramePreview] = useState<{ id: string; locked: boolean } | null>(null);
  const previewCardCustomization = avatarFramePreview
    ? { ...cardStyle, avatarFrame: avatarFramePreview.id }
    : cardStyle;

  const cover = coverOverride ?? coverUrl;
  const avatar = avatarOverride !== undefined ? avatarOverride : previewData.avatarUrl;

  useEffect(
    () => () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  function showToast(text: string) {
    toastSeqRef.current += 1;
    setToast({ text, seq: toastSeqRef.current });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }

  /** 원형 프로필 사진(심볼) — 정사각 256px JPEG data URL 로 압축 후 /api/me/profile(avatarUrl) 저장 */
  async function uploadAvatar(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("이미지 파일(jpg·png·webp)만 올릴 수 있어요.");
      return;
    }
    setBusy("avatar");
    try {
      const { dataUrl } = await compressSquareImage(file, 256);
      const res = await fetch("/api/me/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "프로필 사진을 저장하지 못했습니다.");
      }
      setAvatarOverride(dataUrl);
      showToast("프로필 사진을 저장했습니다.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "프로필 사진을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function removeAvatar() {
    setError(null);
    setBusy("avatarDelete");
    try {
      const res = await fetch("/api/me/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: "" }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "프로필 사진을 삭제하지 못했습니다.");
      }
      setAvatarOverride(null);
      showToast("프로필 사진을 삭제했습니다.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "프로필 사진을 삭제하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function uploadCover(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("이미지 파일(jpg·png·webp)만 올릴 수 있어요.");
      return;
    }
    setBusy("cover");
    try {
      const { blob } = await compressCoverImage(file);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      const form = new FormData();
      form.append("file", new File([blob], `card-cover.${ext}`, { type: blob.type }));
      const res = await fetch("/api/me/cover-photo", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true || typeof data.url !== "string") {
        throw new Error(typeof data.error === "string" ? data.error : "카드 배경 사진을 저장하지 못했습니다.");
      }
      setCoverOverride(data.url);
      showToast("커버 사진을 저장했습니다.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "카드 배경 사진을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function removeCover() {
    setError(null);
    setBusy("delete");
    try {
      const res = await fetch("/api/me/cover-photo", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "카드 배경 사진을 삭제하지 못했습니다.");
      }
      setCoverOverride("");
      showToast("커버 사진을 삭제했습니다.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "카드 배경 사진을 삭제하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function saveCardStyle() {
    if (avatarFramePreview?.locked) return;
    setStyleErr(null);
    setError(null);
    setBusy("style");
    try {
      const res = await fetch("/api/me/card-style", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cardStyle),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "카드 꾸미기를 저장하지 못했습니다.");
      }
      if (data.cardCustomization) setCardStyle(parseCardCustomization(data.cardCustomization));
      showToast("카드 꾸미기를 저장했습니다.");
      router.refresh();
    } catch (err) {
      setStyleErr(err instanceof Error ? err.message : "카드 꾸미기를 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function saveInstagram() {
    setError(null);
    const raw = igInput.trim();
    const normalized = normalizeInstagramHandle(raw);
    if (raw && !normalized) {
      setError("인스타그램 아이디 또는 주소를 확인해 주세요. (예: running_id · https://instagram.com/running_id)");
      return;
    }
    if (normalized === igSaved) {
      showToast("현재 인스타그램과 같습니다. 바꾸려면 새 아이디를 입력해 주세요.");
      return;
    }
    setBusy("instagram");
    try {
      const res = await fetch("/api/me/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instagramHandle: normalized }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "인스타그램을 저장하지 못했습니다.");
      }
      setIgInput(normalized);
      setIgSaved(normalized);
      showToast(normalized ? `인스타그램 @${normalized}을 연결했습니다.` : "인스타그램 연결을 해제했습니다.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "인스타그램을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function changeRecordsPublic(next: boolean) {
    if (busy || next === recordsPublicState) return;
    setError(null);
    const prev = recordsPublicState;
    setRecordsPublicState(next);
    setBusy("visibility");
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
      setRecordsPublicState(data.recordsPublic);
      showToast(data.recordsPublic ? "러닝 기록을 공개로 설정했습니다." : "러닝 기록을 비공개로 설정했습니다.");
      router.refresh();
    } catch (err) {
      setRecordsPublicState(prev);
      setError(err instanceof Error ? err.message : "공개 설정을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  // 카드가 3D 플립·overflow-hidden 안이라 fixed 모달·토스트가 갇힌다 → body 로 포털 렌더링
  const overlay = (
    <>
      <CrewModal
        open={open}
        onOpenChange={(next) => {
          if (!next && busy) return;
          setOpen(next);
        }}
        title="⚙ 내 카드 설정"
        description="카드 꾸미기 · 원형 프로필 사진 · 원형 테두리 · 커버 배경 사진 · 인스타그램 · 공개 설정 · 시계 연동"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3.5" data-testid={`${testIdPrefix}-modal`}>
          {/* 1) ✨ 카드 꾸미기 — 단일 MY CARD 미리보기 → 포인트 색상 → 원형 프로필 테두리 → 카드 테두리·글로우 → PB 배너 톤 → 대표 뱃지 → 표시 항목 → 꾸미기 저장 */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3.5" data-testid={`${testIdPrefix}-style-section`}>
            <CardCustomizer
              embedded
              value={cardStyle}
              onChange={setCardStyle}
              onSave={() => void saveCardStyle()}
              saving={busy === "style"}
              savedMsg={null}
              errorMsg={styleErr}
              stats={cardStats}
              badges={badges}
              ddayRaces={ddayRaces}
              avatarSample={{ name: previewData.name, avatarUrl: avatar ?? null }}
              onAvatarFramePreviewChange={(frameId, locked) =>
                setAvatarFramePreview((prev) =>
                  prev && prev.id === frameId && prev.locked === locked ? prev : { id: frameId, locked },
                )
              }
              preview={
                <MemberCard
                  testIdPrefix="my-card-gear-preview"
                  previewMode
                  memberId={previewData.memberId}
                  name={previewData.name}
                  avatarUrl={avatar ?? null}
                  coverPhotoUrl={cover ? cover : null}
                  bio={previewData.bio}
                  instagramHandle={igSaved || previewData.instagramHandle}
                  roleLabel={previewData.roleLabel}
                  team={previewData.team}
                  featuredPb={previewData.featuredPb}
                  monthKm={previewData.monthKm}
                  todayKm={previewData.todayKm}
                  todayCount={previewData.todayCount}
                  garminConnected={previewData.garminConnected}
                  vdot={previewData.vdot}
                  badges={badges}
                  cardCustomization={previewCardCustomization}
                  social={previewData.social}
                  recentRun={previewData.recentRun ?? null}
                  crew={previewData.crew ?? null}
                  defaultShoeName={previewData.defaultShoeName ?? null}
                  recordsPublic={recordsPublicState}
                  mileageHref={null}
                />
              }
            />
          </section>

          {/* 1-2) 원형 프로필 사진 — ⚙ 크루 설정의 `원형 크루 심볼` 카드와 동일한 모양: 원형 미리보기 + 제목·설명 + [교체] [🗑️ 삭제] (꾸미기 저장 아래, 커버 배경 사진 위) */}
          <section
            className="rounded-2xl border border-sky-100 bg-white p-3"
            data-testid={`${testIdPrefix}-avatar-section`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2.5">
                <MemberAvatar
                  name={previewData.name}
                  avatarUrl={avatar ?? null}
                  size={36}
                  frame={previewCardCustomization.avatarFrame}
                  testId={`${testIdPrefix}-avatar-preview`}
                />
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-extrabold whitespace-nowrap text-slate-700">🖼️ 원형 프로필 사진</span>
                  <span className="block truncate text-[10px] font-semibold text-slate-400">
                    홈 · 프로필 · 크루원 목록에 표시
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-avatar-upload`}
                  disabled={busy != null}
                  onClick={() => avatarInputRef.current?.click()}
                  className={PHOTO_UPLOAD_BTN_CLASS}
                >
                  {busy === "avatar" ? "저장 중…" : avatar ? "교체" : "업로드"}
                </button>
                {avatar ? (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-avatar-delete`}
                    disabled={busy != null}
                    onClick={() => void removeAvatar()}
                    className={PHOTO_DELETE_BTN_CLASS}
                  >
                    {busy === "avatarDelete" ? "삭제 중…" : "🗑️ 삭제"}
                  </button>
                ) : null}
              </span>
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              data-testid={`${testIdPrefix}-avatar-file`}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadAvatar(file);
              }}
            />
          </section>

          {/* 2) 커버 배경 사진 — 간소화·하단 이동: 작은 썸네일 + [교체][삭제] + 안내 한 줄 (큰 이미지 박스 제거) */}
          <section
            className="rounded-2xl border border-sky-100 bg-white p-3"
            data-testid={`${testIdPrefix}-cover-section`}
          >
            <div className="flex items-center gap-2">
              {cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={cover}
                  alt="카드 배경 사진 미리보기"
                  data-testid={`${testIdPrefix}-cover-preview`}
                  className="h-10 w-14 shrink-0 rounded-lg border border-sky-100 object-cover"
                />
              ) : (
                <div
                  data-testid={`${testIdPrefix}-cover-empty`}
                  className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-sky-50/60 text-[9.5px] font-bold text-slate-400"
                >
                  사진 없음
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-extrabold whitespace-nowrap text-slate-700">📷 커버 배경 사진</div>
                <p className="mt-0.5 text-[10px] leading-snug font-semibold break-keep text-slate-400">
                  앞면에 은은하게 깔리고, 뒤집으면 뒷면에 크게 보여요
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-cover-upload`}
                  disabled={busy != null}
                  onClick={() => inputRef.current?.click()}
                  className={PHOTO_UPLOAD_BTN_CLASS}
                >
                  {busy === "cover" ? "저장 중…" : cover ? "교체" : "업로드"}
                </button>
                {cover ? (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-cover-delete`}
                    disabled={busy != null}
                    onClick={() => void removeCover()}
                    className={PHOTO_DELETE_BTN_CLASS}
                  >
                    {busy === "delete" ? "삭제 중…" : "🗑️ 삭제"}
                  </button>
                ) : null}
              </div>
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                data-testid={`${testIdPrefix}-cover-file`}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void uploadCover(file);
                }}
              />
            </div>
          </section>
          {/* 3) 인스타그램 */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3.5" data-testid={`${testIdPrefix}-instagram-section`}>
            <div className="text-[11.5px] font-extrabold text-slate-700">📸 인스타그램</div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                data-testid={`${testIdPrefix}-instagram-input`}
                aria-label="인스타그램 아이디 또는 주소"
                value={igInput}
                maxLength={120}
                placeholder="아이디 또는 instagram.com 주소 (예: running_id)"
                onChange={(e) => setIgInput(e.target.value)}
                className="field min-w-0 flex-1 !py-2 !text-[13px]"
              />
              <button
                type="button"
                data-testid={`${testIdPrefix}-instagram-save`}
                disabled={busy != null}
                onClick={() => void saveInstagram()}
                className="btn-primary shrink-0 !px-3.5 !py-2 !text-[12.5px] disabled:opacity-50"
              >
                {busy === "instagram" ? "저장 중…" : "저장"}
              </button>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-500">
              등록하면 카드 우측 상단 <b className="text-slate-700">⚙ 왼쪽 옆</b>에 글자 없는 인스타그램 아이콘만 표시됩니다.
              비워 두고 저장하면 표시되지 않습니다.
            </p>
          </section>

          {/* 4) 공개 / 비공개 설정 */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3.5" data-testid={`${testIdPrefix}-visibility-section`}>
            <div className="text-[11.5px] font-extrabold text-slate-700">🔒 내 러닝 기록 공개 / 비공개</div>
            <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-sky-50 p-1" role="group" aria-label="러닝 기록 공개 설정">
              <button
                type="button"
                data-testid={`${testIdPrefix}-visibility-public`}
                aria-pressed={recordsPublicState}
                disabled={busy != null}
                onClick={() => void changeRecordsPublic(true)}
                className={`flex-1 rounded-lg px-3 py-2 text-[12px] font-extrabold transition ${
                  recordsPublicState ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:text-blue-700"
                } disabled:opacity-60`}
              >
                공개
              </button>
              <button
                type="button"
                data-testid={`${testIdPrefix}-visibility-private`}
                aria-pressed={!recordsPublicState}
                disabled={busy != null}
                onClick={() => void changeRecordsPublic(false)}
                className={`flex-1 rounded-lg px-3 py-2 text-[12px] font-extrabold transition ${
                  !recordsPublicState ? "bg-slate-700 text-white shadow-sm" : "text-slate-500 hover:text-blue-700"
                } disabled:opacity-60`}
              >
                비공개
              </button>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-500">
              공개하면 다른 크루원의 프로필 카드에 최근 러닝 기록이 보입니다. 비공개면 숨겨집니다. (내 기록 화면은 그대로 보여요)
            </p>
          </section>

          {/* 5) 시계 연동 설정 */}
          <section className="rounded-2xl border border-sky-100 bg-white p-3.5" data-testid={`${testIdPrefix}-watch-section`}>
            <div className="text-[11.5px] font-extrabold text-slate-700">⌚ 시계 연동 설정</div>
            <div className="mt-2 space-y-2">
              {/* 가민 */}
              <div
                data-testid={`${testIdPrefix}-garmin`}
                data-watch-state={garmin.connected ? "connected" : "disconnected"}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                  garmin.connected ? "border-emerald-200 bg-emerald-50" : "border-sky-100 bg-sky-50/40"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-extrabold text-slate-900">⌚ 가민</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500">
                    {garmin.connected
                      ? `연동 중${connectedDate(garmin.connectedAt)} · 러닝 자동 반영 중`
                      : "가민 커넥트 승인하면 마일리지·VDOT에 자동 반영"}
                  </div>
                </div>
                {garmin.connected ? (
                  <Link
                    href="/me"
                    data-testid={`${testIdPrefix}-garmin-manage`}
                    className="shrink-0 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-700 transition-colors hover:bg-emerald-50"
                  >
                    연동 해제 · 관리 →
                  </Link>
                ) : (
                  <a
                    href="/api/me/garmin/start"
                    data-testid={`${testIdPrefix}-garmin-connect`}
                    className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                  >
                    가민 연동하기
                  </a>
                )}
              </div>
              <p
                data-testid={`${testIdPrefix}-garmin-policy-note`}
                className="-mt-0.5 text-[10px] leading-snug font-medium text-slate-400"
              >
                연동 이후 새로 뛴 러닝부터 자동 반영됩니다. (연동 전 과거 기록은 Garmin 정책상 불러올 수 없어요)
              </p>

              {/* 순토 */}
              <div
                data-testid={`${testIdPrefix}-suunto`}
                data-watch-state={!suunto.configured ? "pending" : suunto.connected ? "connected" : "disconnected"}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                  suunto.configured && suunto.connected ? "border-sky-200 bg-sky-50" : "border-sky-100 bg-sky-50/40"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-extrabold text-slate-900">⌚ 순토</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500">
                    {!suunto.configured
                      ? watchStatusLabel({ configured: false, connected: false }, "순토")
                      : suunto.connected
                        ? `순토 연동 중${suunto.username ? ` · @${suunto.username}` : ""}${connectedDate(suunto.connectedAt)}`
                        : watchStatusLabel({ configured: true, connected: false }, "순토")}
                  </div>
                </div>
                {!suunto.configured ? (
                  <span className="shrink-0 rounded-full bg-sky-50 px-2 py-1 text-[10px] font-extrabold whitespace-nowrap text-sky-700">
                    준비 중
                  </span>
                ) : suunto.connected ? (
                  <Link
                    href="/me"
                    data-testid={`${testIdPrefix}-suunto-manage`}
                    className="shrink-0 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-sky-700 transition-colors hover:bg-sky-50"
                  >
                    연동 해제 · 관리 →
                  </Link>
                ) : (
                  <a
                    href="/api/me/suunto/start?next=/home"
                    data-testid={`${testIdPrefix}-suunto-connect`}
                    className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                  >
                    순토 연동하기
                  </a>
                )}
              </div>

              {/* 코로스 */}
              <div
                data-testid={`${testIdPrefix}-coros`}
                data-watch-state={!coros.configured ? "pending" : coros.connected ? "connected" : "disconnected"}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                  coros.configured && coros.connected ? "border-orange-200 bg-orange-50" : "border-orange-100 bg-sky-50/40"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-extrabold text-slate-900">⌚ 코로스</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug font-semibold text-slate-500">
                    {!coros.configured
                      ? watchStatusLabel({ configured: false, connected: false }, "코로스")
                      : coros.connected
                        ? `코로스 연동 중${connectedDate(coros.connectedAt)}`
                        : watchStatusLabel({ configured: true, connected: false }, "코로스")}
                  </div>
                </div>
                {!coros.configured ? (
                  <span className="shrink-0 rounded-full bg-orange-50 px-2 py-1 text-[10px] font-extrabold whitespace-nowrap text-orange-700">
                    준비 중
                  </span>
                ) : coros.connected ? (
                  <Link
                    href="/me"
                    data-testid={`${testIdPrefix}-coros-manage`}
                    className="shrink-0 rounded-lg border border-orange-200 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-orange-700 transition-colors hover:bg-orange-50"
                  >
                    연동 해제 · 관리 →
                  </Link>
                ) : (
                  <a
                    href="/api/me/coros/start?next=/home"
                    data-testid={`${testIdPrefix}-coros-connect`}
                    className="btn-primary shrink-0 !px-3 !py-1.5 !text-[11.5px]"
                  >
                    코로스 연동하기
                  </a>
                )}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10.5px] leading-relaxed text-slate-500">
                기록·해제는 내 기록 화면에서, 나머지 프로필 정보는 프로필 설정에서 관리할 수 있어요.
              </p>
              <span className="flex shrink-0 items-center gap-2 text-[11px] font-extrabold">
                <Link href="/me" data-testid={`${testIdPrefix}-me-link`} className="text-blue-700 hover:underline">
                  내 기록·페이스 →
                </Link>
                <Link href="/account" data-testid={`${testIdPrefix}-account-link`} className="text-blue-700 hover:underline">
                  프로필 설정 →
                </Link>
              </span>
            </div>
          </section>

          {error ? (
            <p
              role="alert"
              data-testid={`${testIdPrefix}-error`}
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-[12px] font-semibold text-red-600"
            >
              {error}
            </p>
          ) : null}
        </div>
      </CrewModal>

      {toast ? (
        <div
          className="pointer-events-none fixed inset-x-0 top-20 z-[60] flex justify-center px-4"
          role="status"
          aria-live="polite"
        >
          <div
            key={toast.seq}
            data-testid={`${testIdPrefix}-toast`}
            className="toast-pop max-w-[min(92vw,440px)] rounded-2xl border border-emerald-200 bg-white/95 px-4 py-2.5 text-center text-[13px] font-extrabold text-emerald-700 shadow-[0_12px_32px_-10px_rgba(16,185,129,0.45),0_4px_10px_rgba(15,23,42,0.06)] backdrop-blur"
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <button
        type="button"
        data-testid={`${testIdPrefix}-button`}
        aria-label="내 카드 설정 — 카드 꾸미기 · 원형 프로필 사진 · 원형 테두리 · 커버 배경 사진 · 인스타그램 · 공개 설정 · 시계 연동"
        aria-haspopup="dialog"
        title="내 카드 설정 — 카드 꾸미기 · 원형 프로필 사진 · 원형 테두리 · 커버 배경 사진 · 인스타그램 · 공개 설정 · 시계 연동"
        onClick={() => {
          setError(null);
          setStyleErr(null);
          setAvatarOverride(undefined);
          setAvatarFramePreview(null);
          setOpen(true);
        }}
        className="inline-flex h-8 w-8 shrink-0 aspect-square items-center justify-center rounded-full border border-white/80 bg-white/85 text-slate-600 shadow-[0_6px_16px_-10px_rgba(15,23,42,0.55)] backdrop-blur-sm transition hover:border-blue-300 hover:bg-white hover:text-blue-700 active:scale-95"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.1}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
      {typeof document !== "undefined" ? createPortal(overlay, document.body) : null}
    </>
  );
}
