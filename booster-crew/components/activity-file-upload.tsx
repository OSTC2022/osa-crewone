"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import {
  MAX_ACTIVITY_FILES_PER_UPLOAD,
  MAX_ACTIVITY_FILE_BYTES,
  parseActivityFile,
} from "@/lib/activity-file-parser";
import { formatMessage } from "@/lib/i18n/messages";

export type ActivityFileUploadResult = {
  fileName: string;
  status: "success" | "duplicate" | "failed";
  reason?: string;
  activityDate?: string;
  distanceKm?: number;
  durationSeconds?: number;
  activityType?: string;
};

type ActivityFileUploadSummary = { total: number; success: number; duplicate: number; failed: number };

/**
 * 📁 파일로 기록 올리기 (.FIT / .GPX) — /me 러닝 기록 카드 상단 · 시계 연동 설정 공용
 *
 *  · 가민·애플워치·코로스·스트라바에서 내려받은 .fit/.gpx 파일을 올리면 연동 전 과거 기록도 바로 반영된다.
 *  · 작은 파일(≤3.5MB)은 서버가 multipart 로 직접 파싱하고, Vercel 요청 본문 한도(약 4.5MB)를 넘는
 *    큰 파일은 브라우저에서 같은 파서로 먼저 파싱해 검증된 요약만 JSON 으로 보낸다. (둘 다 파일당 10MB 허용)
 *  · 결과: 성공 N건 · 중복 제외 M건 · 실패 K건 + 파일별 사유(한글). 성공이 있으면 목록 자동 새로고침.
 */

const MULTIPART_SAFE_BYTES = 3_500_000;

async function sha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  try {
    if (!globalThis.crypto?.subtle) return null;
    const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

function summarize(results: ActivityFileUploadResult[]): ActivityFileUploadSummary {
  const summary = { total: results.length, success: 0, duplicate: 0, failed: 0 };
  for (const r of results) {
    if (r.status === "success") summary.success += 1;
    else if (r.status === "duplicate") summary.duplicate += 1;
    else summary.failed += 1;
  }
  return summary;
}

function statusLabel(status: ActivityFileUploadResult["status"]): string {
  if (status === "success") return "✓ 성공";
  if (status === "duplicate") return "중복 제외";
  return "실패";
}

export function ActivityFileUpload({
  testId = "activity-import",
  className = "",
  compact = false,
  variant = "bar",
  chipClassName = "",
}: {
  testId?: string;
  className?: string;
  compact?: boolean;
  /**
   * "bar" = 기존 1줄 업로드 바(시계 연동 모달) ·
   * "chip" = 부모 그리드(예: /me 상단 컴팩트 액션 바)의 3등분 버튼 1칸 — 버튼·숨은 파일 입력·상태 영역(col-span-full)을 함께 그린다.
   * "cta" = /me 빈 상태 카드의 보조 버튼(.FIT / .GPX 파일 올리기) — 버튼 클래스는 chipClassName, 진행·결과는 버튼 아래 세로로 펼침.
   */
  variant?: "bar" | "chip" | "cta";
  /** variant="chip" 일 때 부모가 넘기는 버튼 클래스 — 옆의 다른 버튼과 같은 모양을 쓴다 */
  chipClassName?: string;
}) {
  const router = useRouter();
  const { m } = useI18n();
  const qa = m.meQuickActions;
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ActivityFileUploadResult[] | null>(null);
  const [summary, setSummary] = useState<ActivityFileUploadSummary | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function uploadViaJson(files: File[]): Promise<{
    summary: ActivityFileUploadSummary;
    results: ActivityFileUploadResult[];
  }> {
    const local: Array<ActivityFileUploadResult | null> = files.map(() => null);
    const items: Array<{ fileName: string; fileHash?: string; activity: unknown }> = [];
    const itemIndexes: number[] = [];
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      if (file.size <= 0) {
        local[i] = { fileName: file.name, status: "failed", reason: "빈 파일입니다." };
        continue;
      }
      if (file.size > MAX_ACTIVITY_FILE_BYTES) {
        local[i] = {
          fileName: file.name,
          status: "failed",
          reason: `파일 크기가 ${Math.round(MAX_ACTIVITY_FILE_BYTES / (1024 * 1024))}MB를 넘습니다.`,
        };
        continue;
      }
      const buffer = await file.arrayBuffer();
      const parsed = parseActivityFile({ fileName: file.name, bytes: new Uint8Array(buffer) });
      if (!parsed.ok) {
        local[i] = { fileName: file.name, status: "failed", reason: parsed.error };
        continue;
      }
      const fileHash = await sha256Hex(buffer);
      items.push({ fileName: file.name, ...(fileHash ? { fileHash } : {}), activity: parsed.activity });
      itemIndexes.push(i);
    }
    if (items.length === 0) {
      const failed = local.filter((r): r is ActivityFileUploadResult => r !== null);
      return { summary: summarize(failed), results: failed };
    }
    const res = await fetch("/api/activities/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: items }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; error?: string; summary?: ActivityFileUploadSummary; results?: ActivityFileUploadResult[] }
      | null;
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    }
    const serverResults = data.results ?? [];
    itemIndexes.forEach((origIdx, n) => {
      local[origIdx] = serverResults[n] ?? { fileName: files[origIdx].name, status: "failed", reason: "저장 결과를 받지 못했습니다." };
    });
    const merged = local.map(
      (r, i) => r ?? { fileName: files[i].name, status: "failed" as const, reason: "결과를 받지 못했습니다." },
    );
    return { summary: summarize(merged), results: merged };
  }

  async function submitFiles(list: File[]) {
    if (busy) return;
    setRequestError(null);
    setSummary(null);
    setResults(null);
    if (list.length === 0) return;
    if (list.length > MAX_ACTIVITY_FILES_PER_UPLOAD) {
      setRequestError(`한 번에 최대 ${MAX_ACTIVITY_FILES_PER_UPLOAD}개까지 업로드할 수 있습니다.`);
      return;
    }
    setBusy(true);
    try {
      const hasOversize = list.some((f) => f.size > MULTIPART_SAFE_BYTES);
      let outcome: { summary: ActivityFileUploadSummary; results: ActivityFileUploadResult[] };
      if (!hasOversize) {
        const form = new FormData();
        for (const file of list) form.append("files", file, file.name);
        const res = await fetch("/api/activities/import", { method: "POST", body: form });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; error?: string; summary?: ActivityFileUploadSummary; results?: ActivityFileUploadResult[] }
          | null;
        if (!res.ok || !data?.ok) {
          throw new Error(
            res.status === 413
              ? "파일이 너무 커서 서버로 전달되지 않았습니다. 파일을 나눠 다시 올려 주세요."
              : data?.error || "업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.",
          );
        }
        const results = data.results ?? [];
        outcome = { summary: data.summary ?? summarize(results), results };
      } else {
        outcome = await uploadViaJson(list);
      }
      setSummary(outcome.summary);
      setResults(outcome.results);
      if (outcome.summary.success > 0) router.refresh();
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  function onInputChange(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    void submitFiles(files);
  }

  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length > 0) void submitFiles(files);
  }

  const hasStatus = busy || Boolean(requestError) || Boolean(summary && results);
  const busyNode = busy ? (
    <p
      data-testid={`${testId}-busy`}
      className={`text-[11.5px] font-bold text-blue-600 ${variant === "chip" ? "" : "pb-2"}`}
    >
      {variant === "chip" ? qa.uploadBusy : "파일을 읽고 기록을 저장하는 중이에요…"}
    </p>
  ) : null;
  const errorNode = requestError ? (
    <p
      role="alert"
      data-testid={`${testId}-error`}
      className={`rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-bold text-rose-600 ${
        variant === "chip" ? "" : "mb-2"
      }`}
    >
      {requestError}
    </p>
  ) : null;
  const summaryNode =
    summary && results ? (
      <div
        data-testid={`${testId}-summary`}
        data-success={summary.success}
        data-duplicate={summary.duplicate}
        data-failed={summary.failed}
        className={variant === "chip" ? "rounded-xl border border-sky-100 bg-white/80 px-2.5 py-2" : "pb-2.5"}
      >
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-extrabold">
          <span data-testid={`${testId}-summary-text`} className="rounded-full bg-white px-2.5 py-1 text-slate-700 ring-1 ring-sky-100">
            성공 <span className="text-emerald-600">{summary.success}건</span> · 중복 제외{" "}
            <span className="text-amber-600">{summary.duplicate}건</span> · 실패{" "}
            <span className="text-rose-600">{summary.failed}건</span>
          </span>
        </div>
        <ul data-testid={`${testId}-result-list`} className="mt-2 space-y-1">
          {results.map((r, i) => (
            <li
              key={`${r.fileName}-${i}`}
              data-testid={`${testId}-result-${i}`}
              data-status={r.status}
              className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                r.status === "success"
                  ? "border-emerald-100 bg-emerald-50/70"
                  : r.status === "duplicate"
                    ? "border-amber-100 bg-amber-50/70"
                    : "border-rose-100 bg-rose-50/60"
              }`}
            >
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                  r.status === "success"
                    ? "bg-emerald-600 text-white"
                    : r.status === "duplicate"
                      ? "bg-amber-500 text-white"
                      : "bg-rose-600 text-white"
                }`}
              >
                {statusLabel(r.status)}
              </span>
              <span className="min-w-0 max-w-full truncate font-bold text-slate-700">{r.fileName}</span>
              {r.status !== "failed" && r.activityDate && r.distanceKm != null ? (
                <span className="shrink-0 font-mono text-[10.5px] font-bold text-blue-600">
                  {r.activityDate} · {r.distanceKm}km
                </span>
              ) : null}
              {r.reason ? <span className="w-full text-[10.5px] font-semibold text-slate-500">{r.reason}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  if (variant === "cta") {
    /* 빈 상태 카드 보조 버튼 — 탭하면 .fit/.gpx multiple 파일 선택기 바로 열림 · 진행·결과는 버튼 아래에 펼침 */
    return (
      <div data-testid={`${testId}-wrap`} className="w-full text-left">
        <button
          type="button"
          data-testid={`${testId}-button`}
          disabled={busy}
          aria-label={formatMessage(qa.uploadAria, { max: MAX_ACTIVITY_FILES_PER_UPLOAD })}
          title={formatMessage(qa.uploadTitle, { max: MAX_ACTIVITY_FILES_PER_UPLOAD })}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`${chipClassName} ${dragging ? "ring-2 ring-blue-400 ring-offset-1" : ""} disabled:opacity-60`}
        >
          <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
            📁
          </span>
          <span className="truncate">{busy ? qa.uploadBusyShort : qa.uploadLabelFull}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".fit,.gpx"
          multiple
          hidden
          data-testid={`${testId}-input`}
          onChange={onInputChange}
        />
        <div data-testid={testId} className={`min-w-0 ${hasStatus ? "mt-2 space-y-1.5" : "hidden"}`}>
          {busyNode}
          {errorNode}
          {summaryNode}
        </div>
      </div>
    );
  }

  if (variant === "chip") {
    /* 컴팩트 액션 바 1칸 — 부모 그리드의 셋째 칸 버튼. 진행·결과는 그리드 아래 전체 폭(col-span-full)으로 펼침 */
    return (
      <>
        <button
          type="button"
          data-testid={`${testId}-button`}
          disabled={busy}
          aria-label={formatMessage(qa.uploadAria, { max: MAX_ACTIVITY_FILES_PER_UPLOAD })}
          title={formatMessage(qa.uploadTitle, { max: MAX_ACTIVITY_FILES_PER_UPLOAD })}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`${chipClassName} ${dragging ? "ring-2 ring-blue-400 ring-offset-1" : ""} disabled:opacity-60`}
        >
          <span aria-hidden="true" className="shrink-0 text-[13px] leading-none">
            📁
          </span>
          <span className="truncate">{busy ? qa.uploadBusyShort : qa.uploadLabel}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".fit,.gpx"
          multiple
          hidden
          data-testid={`${testId}-input`}
          onChange={onInputChange}
        />
        {/* data-testid 는 기존과 동일하게 유지 — 상태가 없으면 hidden */}
        <div data-testid={testId} className={`col-span-full min-w-0 ${hasStatus ? "mt-2 space-y-1.5" : "hidden"}`}>
          {busyNode}
          {errorNode}
          {summaryNode}
        </div>
      </>
    );
  }

  return (
    <section
      data-testid={testId}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`rounded-xl border transition-colors ${
        dragging ? "border-blue-400 bg-blue-50/70" : "border-sky-200 bg-gradient-to-r from-sky-50/80 via-white to-white"
      } ${compact ? "px-2" : "px-2.5"} ${className}`}
    >
      {/* 평상시엔 1줄 컴팩트 바(약 48px) — 업로드 진행·결과는 파일 선택 뒤에만 아래로 펼침 */}
      <div
        className="flex min-h-[46px] items-center gap-2 py-1.5"
        title="가민·애플워치·코로스·스트라바에서 내려받은 .fit / .gpx 파일을 올리면 연동 전 과거 기록도 바로 반영됩니다."
      >
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-400 text-[13px] text-white shadow-[0_6px_14px_-8px_rgba(37,99,235,0.9)]"
        >
          📁
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <h3 className="truncate text-[12.5px] font-extrabold tracking-tight text-slate-900">
            <span className="text-blue-600">.FIT / .GPX</span> 올리기
          </h3>
          <p className="mt-0.5 truncate text-[10px] font-semibold leading-tight text-slate-500">
            최대 10MB · 한 번에 {MAX_ACTIVITY_FILES_PER_UPLOAD}개까지
            <span className="hidden sm:inline"> · 여러 개 동시 업로드</span>
          </p>
        </div>
        <button
          type="button"
          data-testid={`${testId}-button`}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="btn-primary h-8 shrink-0 whitespace-nowrap !px-3 !py-0 !text-[11.5px] disabled:opacity-60"
        >
          {busy ? "올리는 중…" : "파일 선택"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".fit,.gpx"
          multiple
          hidden
          data-testid={`${testId}-input`}
          onChange={onInputChange}
        />
      </div>
      {busyNode}
      {errorNode}
      {summaryNode}
    </section>
  );
}
