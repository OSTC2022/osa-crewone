"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { CrewOneWordmark } from "@/components/crewone-logo";

type LookupCrew = {
  crew: { id: string; name: string; tagline: string | null; color: string; acceptingMembers?: boolean };
  teams: { id: string; name: string; color: string }[];
};

function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

/**
 * /auth/oauth/complete — 카카오·구글 신규 가입 10초 초간단 온보딩 (Ice Blue 톤)
 *  · 서버 페이지가 crew_oauth_pending 쿠키(서명 · 15분)를 검증한 뒤에만 렌더된다.
 *  · 이름(필수 · 소셜 닉네임 프리필) + 소속 크루(선택 · 크루 코드 / 건너뛰기) → POST /api/auth/oauth/complete
 */
export function OAuthCompleteView({
  provider,
  initialName,
  email,
  next,
}: {
  provider: "kakao" | "google";
  initialName: string;
  email: string | null;
  next: string;
}) {
  const router = useRouter();
  const isKakao = provider === "kakao";
  const providerLabel = isKakao ? "카카오" : "구글";

  const [name, setName] = useState(initialName);
  const [crewCode, setCrewCode] = useState("");
  const [lookup, setLookup] = useState<LookupCrew | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  // 이름 누락 시 네이티브 툴팁 대신 스크롤·포커스·인라인 안내
  const [nameError, setNameError] = useState<string | null>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);

  async function lookupCrew() {
    const code = normalizeCode(crewCode);
    if (!code) {
      setError("크루 코드를 입력해 주세요.");
      return;
    }
    setError(null);
    setLookup(null);
    setLookupBusy(true);
    try {
      const res = await fetch(`/api/crews/lookup?code=${encodeURIComponent(code)}`);
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "크루 코드를 확인해 주세요.");
      }
      setLookup({ crew: data.crew as LookupCrew["crew"], teams: data.teams as LookupCrew["teams"] });
      setCrewCode(code);
      setTeamId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "크루 코드를 확인해 주세요.");
    } finally {
      setLookupBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      const message = name.trim() ? "이름을 2자 이상 입력해 주세요." : "이름을 입력해 주세요.";
      setNameError(message);
      window.requestAnimationFrame(() => {
        const el = document.getElementById("oauth-complete-name");
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.focus({ preventScroll: true });
      });
      return;
    }
    setNameError(null);
    const code = normalizeCode(crewCode);
    if (code && lookup && lookup.crew.acceptingMembers === false) {
      setError("현재 신규 크루원을 모집하지 않는 크루입니다.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/oauth/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          crewCode: code || undefined,
          teamId: teamId || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || data.ok !== true) {
        if (data.code === "pending_expired") setExpired(true);
        throw new Error(typeof data.error === "string" ? data.error : "가입을 마치지 못했어요.");
      }
      const redirect = typeof data.redirect === "string" && data.redirect.startsWith("/") ? data.redirect : next || "/home";
      router.push(redirect);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "가입을 마치지 못했어요.");
      setBusy(false);
      window.requestAnimationFrame(() => {
        const banner = errorBannerRef.current;
        if (!banner) return;
        banner.scrollIntoView({ behavior: "smooth", block: "center" });
        banner.focus({ preventScroll: true });
      });
    }
  }

  return (
    <div className="panel relative overflow-hidden p-5 sm:p-7" data-testid="oauth-complete-view" data-provider={provider}>
      <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-sky-100 blur-3xl" />
      <div className="relative flex flex-col items-center text-center">
        <CrewOneWordmark className="h-16" />
        <span
          className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-extrabold ${
            isKakao
              ? "bg-[#FEE500] text-[#191919]"
              : "border border-slate-200 bg-white text-slate-700"
          }`}
        >
          <span className={`inline-block h-2 w-2 rounded-full ${isKakao ? "bg-[#191919]" : "bg-blue-500"}`} />
          {providerLabel} 계정으로 가입
        </span>
        <h1 className="mt-2 text-xl font-extrabold text-slate-900 sm:text-2xl">거의 다 왔어요!</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-500">
          이름만 확인하면 <b className="text-slate-700">{providerLabel} 가입</b>이 끝나요. 소속 크루는 나중에 정해도 돼요.
        </p>
        {email ? (
          <p className="mt-1.5 rounded-full bg-sky-50 px-3 py-1 text-[11.5px] font-semibold text-slate-600">
            {email}
          </p>
        ) : (
          <p className="mt-1.5 rounded-full bg-sky-50 px-3 py-1 text-[11.5px] font-semibold text-slate-600">
            이메일 없이도 가입할 수 있어요
          </p>
        )}
      </div>

      {error ? (
        <div
          ref={errorBannerRef}
          data-testid="oauth-complete-error"
          role="alert"
          tabIndex={-1}
          className="relative mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-600 focus:outline-none"
        >
          {error}
          {expired ? (
            <span className="mt-2 block">
              <Link href="/login" className="font-extrabold text-blue-600 underline">
                로그인 화면으로 돌아가기 →
              </Link>
            </span>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={onSubmit} noValidate className="relative mt-5 space-y-4" data-testid="oauth-complete-form">
        <div>
          <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="oauth-complete-name">
            이름 <span className="font-normal text-rose-500">(필수 · 크루원에 표시돼요)</span>
          </label>
          <input
            id="oauth-complete-name"
            data-testid="oauth-complete-name"
            className={`field${nameError ? " field-error" : ""}`}
            placeholder="예) 홍길동"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(null);
            }}
            autoComplete="name"
            maxLength={40}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "oauth-complete-name-error" : undefined}
            required
          />
          {nameError ? (
            <p
              id="oauth-complete-name-error"
              data-testid="oauth-complete-name-error"
              className="mt-1.5 flex items-start gap-1 text-[11.5px] leading-snug font-semibold text-rose-600"
            >
              <span aria-hidden="true">⚠</span>
              <span>{nameError}</span>
            </p>
          ) : null}
          <p className="mt-1 text-[11px] text-slate-400">
            {initialName ? `${providerLabel} 프로필 이름을 채워 뒀어요. 원하는 이름으로 바꿔도 됩니다.` : "크루원 카드·랭킹에 표시되는 이름이에요."}
          </p>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-sky-100 bg-sky-50/60 p-3.5">
          <div>
            <label className="mb-1.5 block text-[12px] font-bold text-slate-700" htmlFor="oauth-complete-crew-code">
              소속 크루 <span className="font-normal text-slate-400">(선택 · 크루 코드가 있으면 입력)</span>
            </label>
            <div className="flex gap-2">
              <input
                id="oauth-complete-crew-code"
                data-testid="oauth-complete-crew-code"
                className="field font-mono uppercase tracking-[0.14em]"
                placeholder="크루 코드"
                value={crewCode}
                onChange={(e) => {
                  setCrewCode(normalizeCode(e.target.value));
                  setLookup(null);
                }}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                id="oauth-complete-lookup"
                data-testid="oauth-complete-lookup"
                className="btn-ghost shrink-0"
                onClick={() => void lookupCrew()}
                disabled={lookupBusy || !crewCode.trim()}
              >
                {lookupBusy ? "확인 중…" : "크루 확인"}
              </button>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              비워 두면 <b className="text-slate-600">크루 없이</b> 바로 시작해요. 가입 후 홈·광장에서 크루를 찾거나 새 크루를 개설할 수 있어요.
            </p>
          </div>

          {lookup ? (
            <div className="rounded-xl border border-sky-100 bg-white p-3" data-testid="oauth-complete-lookup-result">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: lookup.crew.color }} />
                <span className="text-[13.5px] font-extrabold text-slate-900">{lookup.crew.name}</span>
                {lookup.crew.acceptingMembers === false ? (
                  <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-600 ring-1 ring-slate-200">
                    모집 마감
                  </span>
                ) : null}
                {lookup.crew.tagline ? (
                  <span className="min-w-0 truncate text-[11.5px] text-slate-500">· {lookup.crew.tagline}</span>
                ) : null}
              </div>
              {lookup.crew.acceptingMembers === false ? (
                <p className="mt-2 text-[11.5px] font-semibold text-rose-600">현재 신규 크루원을 모집하지 않는 크루입니다.</p>
              ) : (
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  크루 코드로 가입 신청하면 크루장·운영진의 승인 후 정식 크루원이 됩니다.
                </p>
              )}
              {lookup.teams.length > 0 ? (
                <div className="mt-2.5">
                  <label className="mb-1 block text-[11.5px] font-bold text-slate-600" htmlFor="oauth-complete-team">
                    팀 선택 (나중에 크루장이 바꿀 수 있어요)
                  </label>
                  <select
                    id="oauth-complete-team"
                    data-testid="oauth-complete-team"
                    className="field"
                    value={teamId}
                    onChange={(e) => setTeamId(e.target.value)}
                  >
                    <option value="">미배정</option>
                    {lookup.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <button
          id="oauth-complete-submit"
          data-testid="oauth-complete-submit"
          type="submit"
          className="btn-primary w-full"
          disabled={busy || (Boolean(lookup) && lookup?.crew.acceptingMembers === false)}
        >
          {busy ? "가입 완료 중…" : crewCode.trim() ? "가입 완료하고 크루 가입 신청하기" : "가입 완료하고 크루원 시작하기"}
        </button>
        <p className="text-center text-[11px] leading-relaxed text-slate-500">
          가입하면{" "}
          <Link href="/terms" target="_blank" className="font-bold text-blue-700 underline underline-offset-2">
            이용약관
          </Link>{" "}
          및{" "}
          <Link href="/privacy" target="_blank" className="font-bold text-blue-700 underline underline-offset-2">
            개인정보처리방침
          </Link>
          에 동의하는 것으로 봅니다. 아이디·비밀번호는 나중에 [계정 설정]에서 추가할 수 있어요.
        </p>
      </form>
    </div>
  );
}
