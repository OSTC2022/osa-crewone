"use client";

import { useId, useState } from "react";

import { normalizeMapLinkInput, parseSmartTrainingTimes } from "@/lib/training-input";

type TimeMessages = { format: string; range: string };
type MapMessages = { protocol: string; format: string };

/**
 * 스마트 시간 입력 — 숫자만 쳐도 blur/Enter 때 HH:MM 으로 바뀐다.
 *   "1730" → "17:30" · "930" → "09:30" · "19" → "19:00"
 *   범위(00:00~23:59) 밖·형식 오류는 입력칸 아래 인라인 안내.
 */
export function SmartTimeInput({
  id,
  value,
  onChange,
  className = "field text-[13px]",
  placeholder,
  ariaLabel,
  testId,
  messages,
  maxLength = 30,
  disabled = false,
  onEnter,
}: {
  id?: string;
  value: string | null;
  onChange: (next: string | null) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  messages: TimeMessages;
  maxLength?: number;
  disabled?: boolean;
  onEnter?: () => void;
}) {
  const autoId = useId();
  const inputId = id ?? `smart-time-${autoId}`;
  const [text, setText] = useState(value ?? "");
  const [prevValue, setPrevValue] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);

  const incoming = value ?? "";
  if (incoming !== prevValue) {
    setPrevValue(incoming);
    setText(incoming);
    setError(null);
  }

  function handleChange(next: string) {
    setText(next);
    setError(null);
    setPrevValue(next);
    onChange(next.trim() ? next : null);
  }

  function commit() {
    const parsed = parseSmartTrainingTimes(text);
    if (!parsed.ok) {
      setError(parsed.code === "range" ? messages.range : messages.format);
      return false;
    }
    const next = parsed.value ?? "";
    setError(null);
    setText(next);
    setPrevValue(next);
    if (next !== incoming) onChange(next.trim() ? next : null);
    return true;
  }

  return (
    <div className="min-w-0">
      <input
        id={inputId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-invalid={error ? "true" : undefined}
        className={className}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (commit()) onEnter?.();
          }
        }}
      />
      {error ? (
        <p
          role="alert"
          data-testid={testId ? `${testId}-error` : undefined}
          className="mt-1 text-[10.5px] font-bold leading-snug text-rose-600"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * 지도/주소 링크 입력 — blur/Enter 때 https:// 주소를 검증·정규화한다.
 *   · 네이버·카카오·구글 지도 링크 포함 https 주소 허용, 스킴 없는 도메인은 https:// 를 붙임
 *   · javascript: 등 다른 스킴·깨진 주소는 인라인 안내
 *   · 예전처럼 장소 검색어도 그대로 허용
 */
export function MapLinkInput({
  id,
  value,
  onChange,
  className = "field text-[13px]",
  placeholder,
  ariaLabel,
  testId,
  messages,
  maxLength = 500,
  disabled = false,
  onEnter,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
  testId?: string;
  messages: MapMessages;
  maxLength?: number;
  disabled?: boolean;
  onEnter?: () => void;
}) {
  const autoId = useId();
  const inputId = id ?? `map-link-${autoId}`;
  const [text, setText] = useState(value ?? "");
  const [prevValue, setPrevValue] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);

  const incoming = value ?? "";
  if (incoming !== prevValue) {
    setPrevValue(incoming);
    setText(incoming);
    setError(null);
  }

  function handleChange(next: string) {
    setText(next);
    setError(null);
    setPrevValue(next);
    onChange(next);
  }

  function commit() {
    const checked = normalizeMapLinkInput(text);
    if (!checked.ok) {
      setError(checked.code === "protocol" ? messages.protocol : messages.format);
      return false;
    }
    setError(null);
    setText(checked.value);
    setPrevValue(checked.value);
    if (checked.value !== incoming) onChange(checked.value);
    return true;
  }

  return (
    <div className="min-w-0">
      <input
        id={inputId}
        type="url"
        inputMode="url"
        autoComplete="off"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-invalid={error ? "true" : undefined}
        className={className}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (commit()) onEnter?.();
          }
        }}
      />
      {error ? (
        <p
          role="alert"
          data-testid={testId ? `${testId}-error` : undefined}
          className="mt-1 text-[10.5px] font-bold leading-snug text-rose-600"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
