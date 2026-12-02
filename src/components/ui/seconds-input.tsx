"use client";

import { useState } from "react";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (seconds: number) => void;
};

/**
 * Whole-seconds input. Keeps its own draft text so the field can be cleared or half-typed;
 * only valid in-range numbers are committed, and the draft snaps back on blur.
 */
export function SecondsInput({ label, value, min, max, onChange }: Props) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only">{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isInteger(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => setDraft(null)}
        className="h-11 w-24 rounded-lg border border-line bg-surface px-3 text-[15px] tabular-nums"
      />
      <span className="text-muted">sec</span>
    </label>
  );
}
