"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { compressCoverImage } from "@/components/image-uploader";

/**
 * 크루방 히어로 카드 우측 상단의 작은 [커버 사진] 버튼 — 크루장·운영진 전용
 * · 단체사진 업로드/교체 → 브라우저에서 1600px WebP/JPEG 압축 → POST /api/crew/cover
 * · 삭제 → DELETE /api/crew/cover
 * · 성공 시 router.refresh() 로 히어로 카드 배경을 바로 갱신
 */
export function RoomCoverEditor({
  crewId,
  hasCover,
  testIdPrefix = "room",
  label,
}: {
  crewId: string;
  hasCover: boolean;
  testIdPrefix?: string;
  /** 버튼에 보여 줄 문구 (기본: 📷 커버 사진) */
  label?: string;
}) {
  const router = useRouter();
  const { m } = useI18n();
  const rc = m.roomCover;
  const labelText = label ?? rc.defaultLabel;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"upload" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError(rc.errImageType);
      return;
    }
    setBusy("upload");
    try {
      const { blob } = await compressCoverImage(file);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      const form = new FormData();
      form.append("file", new File([blob], `cover.${ext}`, { type: blob.type }));
      const res = await fetch(`/api/crew/cover?crewId=${encodeURIComponent(crewId)}`, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : rc.errSave);
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : rc.errSave);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setError(null);
    setBusy("delete");
    try {
      const res = await fetch(`/api/crew/cover?crewId=${encodeURIComponent(crewId)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : rc.errDelete);
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : rc.errDelete);
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className="relative inline-flex shrink-0" data-testid={`${testIdPrefix}-cover-editor`} data-crew-id={crewId}>
      <button
        type="button"
        data-testid={`${testIdPrefix}-cover-edit-toggle`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy != null}
        onClick={() => {
          setError(null);
          setOpen((v) => !v);
        }}
        className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white/85 px-2 py-1 text-[10.5px] leading-none font-bold whitespace-nowrap text-slate-600 backdrop-blur-sm transition-colors hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
      >
        {busy ? rc.savingCover : labelText}
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-label={rc.menuCloseAria}
            tabIndex={-1}
            className="fixed inset-0 z-20 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            aria-label={rc.menuAria}
            data-testid={`${testIdPrefix}-cover-menu`}
            className="absolute top-full right-0 z-30 mt-1.5 w-44 overflow-hidden rounded-xl border border-sky-100 bg-white p-1.5 shadow-[0_18px_38px_-16px_rgba(15,23,42,0.35)]"
          >
            <button
              type="button"
              role="menuitem"
              data-testid={`${testIdPrefix}-cover-upload`}
              disabled={busy != null}
              onClick={() => inputRef.current?.click()}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-slate-700 transition-colors hover:bg-sky-50 hover:text-blue-700 disabled:opacity-40"
            >
              {hasCover ? rc.replace : rc.upload}
            </button>
            {hasCover ? (
              <button
                type="button"
                role="menuitem"
                data-testid={`${testIdPrefix}-cover-delete`}
                disabled={busy != null}
                onClick={() => void remove()}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] font-extrabold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-40"
              >
                {rc.delete}
              </button>
            ) : null}
            <p className="mt-0.5 px-2.5 pt-1 pb-1 text-[10px] leading-relaxed text-slate-400">
              {rc.hint}
            </p>
            {error ? (
              <p role="alert" className="px-2.5 pb-1 text-[10.5px] leading-snug font-bold text-rose-600">
                {error}
              </p>
            ) : null}
          </div>
        </>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        data-testid={`${testIdPrefix}-cover-file`}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
    </span>
  );
}
