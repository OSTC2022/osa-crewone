"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { BackButton } from "@/components/back-button";
import { useI18n } from "@/components/i18n/locale-provider";
import { ImageUploader } from "@/components/image-uploader";
import { ROOM_CATEGORIES, ROOM_CATEGORIES_EN, categoryBadgeClass, isMeetupCategory, isRoomCategory } from "@/lib/room";

type Initial = {
  category?: string;
  title?: string;
  content?: string;
  pinned?: boolean;
  images?: string[];
  meetupAt?: string;
  meetupPlace?: string;
  meetupPace?: string;
  meetupCapacity?: string;
  courseKm?: string;
};

export function PostForm({
  mode,
  crewId,
  crewName,
  crewColor,
  postId,
  canNotice,
  initialCategory,
  initial,
}: {
  mode: "create" | "edit";
  crewId: string;
  crewName: string;
  crewColor: string;
  postId?: string;
  canNotice: boolean;
  initialCategory?: string;
  initial?: Initial;
}) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const pf = m.postForm;
  const base = `/crews/${crewId}/room`;
  const categoryList = locale === "en" ? ROOM_CATEGORIES_EN : ROOM_CATEGORIES;
  const categories = categoryList.filter((c) => c.id !== "notice" || canNotice);

  const [category, setCategory] = useState<string>(
    initial?.category ?? (initialCategory && isRoomCategory(initialCategory) ? initialCategory : "training"),
  );
  const isMeetup = isMeetupCategory(category);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
  const [meetupAt, setMeetupAt] = useState(initial?.meetupAt ?? "");
  const [meetupPlace, setMeetupPlace] = useState(initial?.meetupPlace ?? "");
  const [meetupPace, setMeetupPace] = useState(initial?.meetupPace ?? "");
  const [meetupCapacity, setMeetupCapacity] = useState(initial?.meetupCapacity ?? "");
  const [courseKm, setCourseKm] = useState(initial?.courseKm ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = {
        crewId,
        category,
        title,
        content,
        images,
        pinned: category === "notice" ? pinned || true : pinned,
        meetupAt: isMeetup ? meetupAt : undefined,
        meetupPlace: isMeetup ? meetupPlace : undefined,
        meetupPace: isMeetup ? meetupPace : undefined,
        meetupCapacity: isMeetup ? meetupCapacity : undefined,
        courseKm: category === "course" ? courseKm : undefined,
      };
      const res = await fetch(mode === "edit" ? `/api/room/posts/${postId}` : "/api/room/posts", {
        method: mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : pf.errSave);
      }
      const post = data.post as { id: string };
      router.push(`${base}/${post.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : pf.errGeneric);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        <BackButton fallbackHref={base} testId="post-form-back" />
        <span className="rounded-full px-2.5 py-1" style={{ background: `${crewColor}22`, color: crewColor }}>
          {mode === "edit" ? pf.editBadge : pf.newBadge}
        </span>
      </div>

      <form onSubmit={onSubmit} className="panel space-y-4 p-5 sm:p-6">
        <div>
          <span className="mb-2 block text-[12px] font-bold text-slate-700">{pf.boardLabel}</span>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setCategory(c.id);
                  if (c.id === "notice") setPinned(true);
                }}
                className={`rounded-xl border px-3 py-2 text-[12px] font-bold whitespace-nowrap transition-colors ${
                  category === c.id
                    ? `border-blue-500 bg-blue-50 text-blue-700`
                    : `border-sky-100 bg-sky-50 text-slate-700 hover:border-sky-300 ${categoryBadgeClass(c.id)}`
                }`}
              >
                {c.icon} {c.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {categoryList.find((c) => c.id === category)?.desc}
          </p>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="post-title">
            {pf.titleLabel}
          </label>
          <input
            id="post-title"
            className="field"
            placeholder={
              category === "notice"
                ? pf.phTitleNotice
                : category === "regular"
                  ? pf.phTitleRegular
                  : category === "flash"
                    ? pf.phTitleFlash
                    : category === "course"
                      ? pf.phTitleCourse
                      : category === "race"
                        ? pf.phTitleRace
                        : category === "qna"
                          ? pf.phTitleQna
                          : category === "training"
                            ? pf.phTitleTraining
                            : pf.phTitleDefault
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            required
          />
        </div>

        {isMeetup && (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="text-[12px] font-extrabold text-emerald-700">
              {category === "flash" ? pf.meetupFlash : pf.meetupRegular}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700" htmlFor="meetup-at">
                  {pf.meetupAt}
                </label>
                <input
                  id="meetup-at"
                  type="datetime-local"
                  className="field"
                  value={meetupAt}
                  onChange={(e) => setMeetupAt(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700" htmlFor="meetup-capacity">
                  {pf.capacityLabel}
                </label>
                <input
                  id="meetup-capacity"
                  type="number"
                  min="1"
                  max="500"
                  className="field"
                  placeholder={pf.capacityPh}
                  value={meetupCapacity}
                  onChange={(e) => setMeetupCapacity(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700" htmlFor="meetup-place">
                  {pf.placeLabel}
                </label>
                <input
                  id="meetup-place"
                  className="field"
                  placeholder={pf.placePh}
                  value={meetupPlace}
                  onChange={(e) => setMeetupPlace(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-700" htmlFor="meetup-pace">
                  {pf.paceLabel}
                </label>
                <input
                  id="meetup-pace"
                  className="field"
                  placeholder={pf.pacePh}
                  value={meetupPace}
                  onChange={(e) => setMeetupPace(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {category === "course" && (
          <div>
            <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="course-km">
              {pf.courseKmLabel}
            </label>
            <input
              id="course-km"
              type="number"
              step="0.1"
              min="0.1"
              className="field !w-40"
              placeholder={pf.courseKmPh}
              value={courseKm}
              onChange={(e) => setCourseKm(e.target.value)}
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-[12px] font-bold text-slate-700" htmlFor="post-content">
            {pf.contentLabel}
          </label>
          <textarea
            id="post-content"
            className="field min-h-40"
            placeholder={pf.contentPh}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={5000}
          />
        </div>

        <div className="rounded-xl border border-sky-100 bg-sky-50/40 p-3">
          <ImageUploader value={images} onChange={setImages} />
        </div>

        {canNotice && (
          <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-blue-600"
              checked={category === "notice" ? true : pinned}
              disabled={category === "notice"}
              onChange={(e) => setPinned(e.target.checked)}
            />
            {pf.pinLabel}
          </label>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-600">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Link href={mode === "edit" && postId ? `${base}/${postId}` : base} className="btn-ghost">
            {pf.cancel}
          </Link>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? pf.saving : mode === "edit" ? pf.saveEdit : pf.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
