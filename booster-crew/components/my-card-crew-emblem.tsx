"use client";

import { useState, type MouseEvent } from "react";

import { CrewIntroModal, type CrewDirectoryViewer } from "@/components/crew-directory";
import type { MemberCardCrew } from "@/components/member-card";
import type { CrewDirectoryEntry } from "@/lib/crew-directory";

type CrewCardModalData = {
  entry: CrewDirectoryEntry;
  seasonName: string | null;
  seasonCrewCount: number;
  windowDays: number;
};

/**
 * MY CARD 뱃지 줄 맨 앞 — 대표 크루 엠블럼 버튼 (크루명 텍스트 없이 원형 엠블럼만).
 *  · 크루 대표 사진(crews.avatar_url)을 깔끔한 원형 프레임(object-cover)으로 보여 준다(잘림 최소화).
 *  · 사진이 없는 크루는 같은 크기의 블루톤 이니셜 엠블럼으로 폴백한다.
 *  · 탭하면 공개 API(`/api/crews/[id]/card`)로 정식 크루 카드 데이터를 불러와 광장과 같은
 *    크루 정보 모달(CrewIntroModal · CrewCardFace)을 연다.
 *  · ⚙ 카드 꾸미기 실시간 미리보기(previewMode)에서는 실수 클릭 방지를 위해 모달을 열지 않는다.
 *  · 카드 안의 다른 링크·뒤집기 클릭과 충돌하지 않게 stopPropagation/preventDefault 로 막는다.
 */
export function MyCardCrewEmblem({
  crew,
  size,
  testId,
  previewMode = false,
  overlayClassName,
}: {
  crew: MemberCardCrew;
  size: number;
  testId: string;
  previewMode?: boolean;
  /** 크루 정보 모달(CrewIntroModal) z-index — 프로필 모달 위에서 열 때 "z-[130]" 등으로 덮어쓴다 */
  overlayClassName?: string;
}) {
  const [modal, setModal] = useState<CrewCardModalData | null>(null);
  const [loading, setLoading] = useState(false);

  const name = crew.name.trim();
  const initials = name.replace(/\s+/g, "").slice(0, 2) || "C";
  const avatarUrl = crew.avatarUrl?.trim() || null;
  const crewId = crew.id?.trim() || "";

  async function openCrewInfo(event: MouseEvent<HTMLButtonElement>) {
    // 카드 안의 다른 링크·뒤집기 클릭으로 이벤트가 새지 않게 막는다
    event.preventDefault();
    event.stopPropagation();
    if (previewMode || !crewId || loading || modal) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/crews/${encodeURIComponent(crewId)}/card`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as
        | (CrewCardModalData & { ok?: boolean; error?: string })
        | null;
      if (!res.ok || !data || data.ok !== true || !data.entry) return;
      setModal({
        entry: data.entry,
        seasonName: typeof data.seasonName === "string" ? data.seasonName : null,
        seasonCrewCount: typeof data.seasonCrewCount === "number" ? data.seasonCrewCount : 0,
        windowDays: typeof data.windowDays === "number" ? data.windowDays : 28,
      });
    } catch {
      // 네트워크 오류 — 모달만 열지 않는다 (카드에는 영향 없음)
    } finally {
      setLoading(false);
    }
  }

  // 내 대표 크루의 공개 크루 정보 모달 — 로그인 본인·이미 소속된 크루이므로 가입 신청 박스는 자동 숨김
  const viewer: CrewDirectoryViewer | undefined = crewId ? { loggedIn: true, myCrewId: crewId } : undefined;

  return (
    <>
      <button
        type="button"
        data-testid={testId}
        data-crew-name={name}
        data-has-image={avatarUrl ? "true" : "false"}
        aria-label={`대표 크루 · ${name} 정보 보기`}
        aria-haspopup="dialog"
        aria-busy={loading || undefined}
        title={`대표 크루 · ${name} 정보 보기`}
        tabIndex={previewMode ? -1 : 0}
        onClick={(e) => void openCrewInfo(e)}
        className="relative inline-flex aspect-square shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-white bg-gradient-to-br from-sky-400 to-blue-600 p-0 align-top shadow-[0_4px_10px_-4px_rgba(37,99,235,0.55)] ring-1 ring-sky-200 transition-transform hover:scale-[1.04] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 active:scale-95"
        style={{ width: size, height: size, minWidth: size, minHeight: size }}
      >
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt=""
            draggable={false}
            className="block h-full w-full object-cover object-center"
          />
        ) : (
          <span
            aria-hidden="true"
            className="select-none font-extrabold tracking-tight text-white"
            style={{ fontSize: Math.max(11, Math.round(size * 0.34)) }}
          >
            {initials}
          </span>
        )}
      </button>
      {modal ? (
        <CrewIntroModal
          entry={modal.entry}
          seasonName={modal.seasonName}
          seasonCrewCount={modal.seasonCrewCount}
          windowDays={modal.windowDays}
          viewer={viewer}
          overlayClassName={overlayClassName}
          onClose={() => setModal(null)}
        />
      ) : null}
    </>
  );
}
