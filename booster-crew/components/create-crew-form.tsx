"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/components/i18n/locale-provider";
import { CREW_CODE_RULE_TEXT, normalizeCrewCodeInput } from "@/lib/crew-code";

/**
 * 새 크루 개설 폼 — 크루 이름 + 선택 입력 크루 코드(영문·숫자 6~8자, 비우면 자동 발급).
 * 기존 /api/crew/create 를 그대로 호출한다 (최대 2개 크루 제한은 서버에서 판정).
 * 개설 성공 시 새 크루를 활성 크루로 전환한 뒤 /crew?created=1 로 이동한다.
 */
export function CreateCrewForm({
  onSuccess,
  onCancel,
}: {
  onSuccess?: () => void;
  onCancel?: () => void;
} = {}) {
  const router = useRouter();
  const { locale, m } = useI18n();
  const cm = m.crewManage;
  const [crewName, setCrewName] = useState("");
  const [crewCode, setCrewCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createCrew(e: React.FormEvent) {
    e.preventDefault();
    if (crewName.trim().length < 2) {
      setError(cm.errNameTooShort);
      return;
    }
    const normalizedCode = normalizeCrewCodeInput(crewCode);
    if (normalizedCode && (normalizedCode.length < 6 || normalizedCode.length > 8)) {
      setError(locale === "en" ? cm.errCodeRule : CREW_CODE_RULE_TEXT);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/crew/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: crewName.trim(), crewCode: normalizedCode }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : cm.errCreateFailed);
      }
      // 새 크루를 보고 있는 크루(활성 크루)로 전환 — 2번째 크루를 개설해도 바로 새 크루 관리 화면으로 이어진다
      const newCrew = (data.crew ?? null) as { id?: string } | null;
      if (newCrew?.id) {
        await fetch("/api/crew/switch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ crewId: newCrew.id }),
        }).catch(() => undefined);
      }
      onSuccess?.();
      router.push("/crew?created=1");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : cm.errCreateFailed);
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={createCrew} className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            data-testid="new-crew-name"
            className="field"
            placeholder={cm.namePh}
            value={crewName}
            onChange={(e) => setCrewName(e.target.value)}
            maxLength={30}
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            data-testid="new-crew-code"
            className="field font-mono tracking-[0.16em] uppercase sm:max-w-[300px]"
            placeholder={cm.codePh}
            value={crewCode}
            onChange={(e) => setCrewCode(normalizeCrewCodeInput(e.target.value))}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-label={cm.codeAria}
          />
          <button type="submit" data-testid="new-crew-create-btn" disabled={busy} className="btn-primary shrink-0 !py-2.5 !text-[12.5px]">
            {busy ? cm.creating : cm.create}
          </button>
          {onCancel ? (
            <button type="button" onClick={onCancel} className="btn-ghost shrink-0 !py-2.5 !text-[12.5px]">
              {m.common.cancel}
            </button>
          ) : null}
        </div>
      </form>
      <p className="mt-1.5 text-[11px] text-slate-400">
        {cm.codeHint}
      </p>
      {error ? (
        <p className="mt-2 text-[12px] font-semibold text-rose-600" data-testid="create-crew-error">
          {error}
        </p>
      ) : null}
    </>
  );
}
