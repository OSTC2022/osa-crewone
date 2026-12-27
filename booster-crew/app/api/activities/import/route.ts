import { createHash } from "crypto";

import { jsonError, jsonOk, requireSession } from "@/lib/api";
import {
  MAX_ACTIVITY_FILES_PER_UPLOAD,
  MAX_ACTIVITY_FILE_BYTES,
  parseActivityFile,
} from "@/lib/activity-file-parser";
import {
  importActivityFilesForMember,
  summarizeImportResults,
  validateClientParsedActivity,
  type ActivityImportEntry,
  type ActivityImportFileResult,
} from "@/lib/activity-import";
import { enforceRateLimit } from "@/lib/rate-limit";
import { getDb, isDbConfigured } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/activities/import — .FIT / .GPX 파일로 러닝 기록 올리기 (로그인 본인 계정 전용 · 0원)
 *
 *  · multipart/form-data (files: File[]) — 서버에서 파일을 직접 파싱한다. (기본 경로)
 *  · application/json { files: [{ fileName, fileHash, activity }] } — Vercel 요청 본문 한도(약 4.5MB)를 넘는
 *    큰 파일은 브라우저가 같은 파서로 먼저 파싱해 검증된 요약만 보낸다. 서버가 값 범위를 다시 검증한다.
 *  · 파일당 최대 10MB · 1회 최대 20개 · 확장자(.fit/.gpx)만 허용
 *  · 결과: { summary: { total, success, duplicate, failed }, results: [{ fileName, status, reason?, ... }] }
 */

type PendingItem = {
  fileName: string;
  entry: ActivityImportEntry | null;
  error: string | null;
};

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function safeFileName(name: unknown, fallback: string): string {
  const text = String(name ?? "").trim().replace(/[\\/]/g, "_");
  return (text || fallback).slice(0, 160);
}

type FileLike = { name?: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> };

function fileLike(value: unknown): value is FileLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { arrayBuffer?: unknown }).arrayBuffer === "function" &&
    typeof (value as { size?: unknown }).size === "number"
  );
}

function hashFallback(fileName: string, activity: { startTimeUtc: string; distanceKm: number; durationSeconds: number }): string {
  return createHash("sha256")
    .update(`${fileName}|${activity.startTimeUtc}|${activity.distanceKm}|${activity.durationSeconds}`)
    .digest("hex");
}

async function handleMultipart(request: Request): Promise<{ items: PendingItem[] } | { error: string }> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { error: "업로드 요청 형식이 올바르지 않습니다." };
  }
  const rawFiles: unknown[] = [...form.getAll("files"), ...form.getAll("file")];
  const files: FileLike[] = rawFiles.filter(fileLike);
  if (files.length === 0) return { error: "업로드할 파일을 선택해 주세요." };
  if (files.length > MAX_ACTIVITY_FILES_PER_UPLOAD) {
    return { error: `한 번에 최대 ${MAX_ACTIVITY_FILES_PER_UPLOAD}개까지 업로드할 수 있습니다.` };
  }

  const items: PendingItem[] = [];
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const fileName = safeFileName(file.name, `activity-${i + 1}`);
    if (file.size <= 0) {
      items.push({ fileName, entry: null, error: "빈 파일입니다." });
      continue;
    }
    if (file.size > MAX_ACTIVITY_FILE_BYTES) {
      items.push({
        fileName,
        entry: null,
        error: `파일 크기가 ${Math.round(MAX_ACTIVITY_FILE_BYTES / (1024 * 1024))}MB를 넘습니다.`,
      });
      continue;
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      items.push({ fileName, entry: null, error: "파일을 읽지 못했습니다." });
      continue;
    }
    const parsed = parseActivityFile({ fileName, bytes });
    if (!parsed.ok) {
      items.push({ fileName, entry: null, error: parsed.error });
      continue;
    }
    items.push({
      fileName,
      entry: { fileName, fileHash: sha256Hex(bytes), activity: parsed.activity },
      error: null,
    });
  }
  return { items };
}

async function handleJson(request: Request): Promise<{ items: PendingItem[] } | { error: string }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { error: "요청 형식이 올바르지 않습니다." };
  }
  const rawFiles =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as { files?: unknown }).files
      : null;
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) return { error: "업로드할 파일을 선택해 주세요." };
  if (rawFiles.length > MAX_ACTIVITY_FILES_PER_UPLOAD) {
    return { error: `한 번에 최대 ${MAX_ACTIVITY_FILES_PER_UPLOAD}개까지 업로드할 수 있습니다.` };
  }
  const items: PendingItem[] = [];
  for (let i = 0; i < rawFiles.length; i += 1) {
    const item = rawFiles[i];
    const rawObj = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const fileName = safeFileName(rawObj.fileName, `activity-${i + 1}`);
    const validated = validateClientParsedActivity(rawObj.activity ?? rawObj);
    if (!validated.ok) {
      items.push({ fileName, entry: null, error: validated.error });
      continue;
    }
    const activity = validated.activity;
    const declaredHash = typeof rawObj.fileHash === "string" && /^[a-f0-9]{64}$/i.test(rawObj.fileHash)
      ? rawObj.fileHash.toLowerCase()
      : hashFallback(activity.fileName, activity);
    items.push({
      fileName,
      entry: { fileName, fileHash: declaredHash, activity },
      error: null,
    });
  }
  return { items };
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, "activity:import");
  if (limited) return limited;

  const auth = await requireSession();
  if (auth.error) return auth.error;
  if (!isDbConfigured()) return jsonError("서버 설정이 완료되지 않았습니다.", 500);

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  const handled = contentType.startsWith("application/json")
    ? await handleJson(request)
    : await handleMultipart(request);
  if ("error" in handled) return jsonError(handled.error, 400);

  const { items } = handled;
  const entries = items.map((it) => it.entry).filter((e): e is ActivityImportEntry => e !== null);
  const db = getDb();
  const outcome = entries.length > 0
    ? await importActivityFilesForMember({ db, memberId: auth.session.member.id, entries })
    : { summary: { total: 0, success: 0, duplicate: 0, failed: 0 }, results: [] };

  // 원래 순서대로 파싱 실패 결과와 저장 결과를 합친다.
  const results: ActivityImportFileResult[] = [];
  let cursor = 0;
  for (const it of items) {
    if (it.entry === null) {
      results.push({ fileName: it.fileName, status: "failed", reason: it.error ?? "파일을 읽지 못했습니다." });
    } else {
      const saved = outcome.results[cursor] ?? { fileName: it.fileName, status: "failed", reason: "저장 결과를 받지 못했습니다." };
      results.push(saved);
      cursor += 1;
    }
  }
  const summary = summarizeImportResults(results);
  return jsonOk({ summary, results });
}
