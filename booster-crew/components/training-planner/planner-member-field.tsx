"use client";

import { useEffect, useState } from "react";

import type { PlannerInput } from "@/lib/training-planner";
import type { PlanRequestMemberProfile } from "@/lib/plan-requests";

/**
 * /pace/planner — 「회원 이름」 칸 연관검색 + 기본 정보 자동 채움
 *  · 글자를 치면 승인 회원을 이름 · 소속 크루 · 이메일로 검색해 드롭다운(최대 8명)으로 보여 준다
 *  · 회원을 고르면: 이름 + 현재 기록(PB 기준 종목·기록) + 최근 주간 마일리지 + 나이 + 성별을 자동 입력
 *    (DB에 신체정보 컬럼이 없어 키·체중은 건드리지 않는다 — 신청서 불러오기에서만 채워진다)
 *  · 직접 자유 입력도 그대로 유지 — 고르지 않고 타이핑만 해도 된다
 */
export function PlannerMemberField({
  value,
  onPatch,
}: {
  value: string;
  onPatch: (patch: Partial<PlannerInput>) => void;
}) {
  const [suggestions, setSuggestions] = useState<PlanRequestMemberProfile[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<PlanRequestMemberProfile | null>(null);

  const query = (value ?? "").trim();
  const selectedMatches = Boolean(selected && selected.name === query);

  useEffect(() => {
    if (selected && selected.name === (value ?? "").trim()) return;
    const q = (value ?? "").trim();
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        if (!q) {
          setSuggestions([]);
          setLoading(false);
          return;
        }
        setLoading(true);
        try {
          const res = await fetch(`/api/admin/plan-requests?view=members&q=${encodeURIComponent(q.slice(0, 40))}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            members?: PlanRequestMemberProfile[];
          };
          if (controller.signal.aborted) return;
          setSuggestions(res.ok && data.ok === true && Array.isArray(data.members) ? data.members : []);
        } catch {
          if (!controller.signal.aborted) setSuggestions([]);
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      q ? 180 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value, selected]);

  function selectMember(m: PlanRequestMemberProfile) {
    setSelected(m);
    setOpen(false);
    const patch: Partial<PlannerInput> = { athleteName: m.name };
    if (m.pb) {
      patch.currentDistance = m.pb.distance;
      patch.currentSeconds = m.pb.seconds;
    } else {
      patch.currentDistance = null;
      patch.currentSeconds = null;
    }
    patch.weeklyKm = m.weeklyKm ?? null;
    patch.age = m.age ?? null;
    if (m.gender) patch.gender = m.gender;
    onPatch(patch);
  }

  function handleChange(next: string) {
    if (selected && next.trim() !== selected.name) setSelected(null);
    onPatch({ athleteName: next });
    setOpen(true);
  }

  const showDropdown = open && !selectedMatches && query.length > 0;

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11.5px] font-semibold text-slate-500">
        회원 이름 (선택 · 내보내기 제목용 · 회원 연관검색)
      </span>
      <div
        className="relative"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
        }}
      >
        <input
          type="text"
          role="combobox"
          aria-label="회원 이름"
          aria-expanded={showDropdown && suggestions.length > 0}
          aria-controls="planner-member-suggestions"
          aria-autocomplete="list"
          data-testid="athlete-name"
          placeholder="회원 이름을 치면 연관검색 (직접 입력도 가능)"
          value={value ?? ""}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setOpen(true)}
          autoComplete="off"
          className="h-9 w-full min-w-0 rounded-lg border border-sky-200 bg-white px-2.5 text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
        />
        {showDropdown ? (
          <ul
            id="planner-member-suggestions"
            data-testid="member-suggestions"
            role="listbox"
            aria-label="회원 연관검색"
            className="absolute inset-x-0 top-[calc(100%+4px)] z-40 max-h-72 overflow-y-auto rounded-xl border border-sky-200 bg-white py-1 shadow-[0_16px_40px_-18px_rgba(15,23,42,0.35)]"
          >
            {suggestions.length === 0 ? (
              <li className="px-3 py-2.5 text-[11.5px] font-semibold text-slate-400">
                {loading ? "회원 검색 중…" : "검색 결과가 없어요 — 직접 입력해도 됩니다."}
              </li>
            ) : (
              suggestions.map((m) => (
                <li key={m.id} role="option" aria-selected={selected?.id === m.id}>
                  <button
                    type="button"
                    data-testid={`member-suggestion-${m.id}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectMember(m)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-sky-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1">
                        <span className="text-[13px] font-extrabold text-slate-900">{m.name}</span>
                        {m.crews.length > 0 ? (
                          m.crews.map((c) => (
                            <span
                              key={c}
                              className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9.5px] leading-none font-bold text-sky-700"
                            >
                              {c}
                            </span>
                          ))
                        ) : (
                          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] leading-none font-bold text-slate-500">
                            무소속
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] font-semibold text-slate-400">
                        {[
                          m.pb ? `현재 기록 ${m.pb.label}` : null,
                          m.weeklyKm != null ? `주간 ${m.weeklyKm}km` : null,
                          m.email,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "기본 정보 없음"}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-sky-600">불러오기</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        ) : null}
      </div>
      {selectedMatches && selected ? (
        <div
          data-testid="member-autofill-info"
          className="flex flex-wrap items-center gap-1 text-[10.5px] leading-none font-bold text-slate-500"
        >
          <span className="text-emerald-700">✓ 자동 채움</span>
          {selected.crews.length > 0 ? (
            selected.crews.map((c) => (
              <span
                key={c}
                data-testid="member-crew-badge"
                className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-sky-700"
              >
                {c}
              </span>
            ))
          ) : (
            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] leading-none font-bold text-slate-500">
              무소속
            </span>
          )}
          {selected.pb ? <span className="text-slate-600">현재 기록 {selected.pb.label}</span> : null}
          {selected.weeklyKm != null ? <span className="text-slate-600">주간 {selected.weeklyKm}km</span> : null}
          {selected.age != null ? <span className="text-slate-600">{selected.age}세</span> : null}
        </div>
      ) : (
        <p className="text-[10.5px] font-semibold text-slate-400">
          회원을 고르면 현재 기록(PB)·주간 마일리지·나이·성별을 자동으로 채워요.
        </p>
      )}
    </div>
  );
}
