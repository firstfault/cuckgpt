"use client";

import { cn } from "@/lib/cn";

type Option<T extends string | number> = { value: T; label: string };

type Props<T extends string | number> = {
  label: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onChange: (value: T) => void;
  size?: "sm" | "md";
};

export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  size = "md",
}: Props<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex w-fit max-w-full flex-wrap rounded-lg border border-line bg-sunken p-0.5"
    >
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-md px-3 text-sm transition-colors",
              size === "sm" ? "h-8" : "h-10",
              checked
                ? "bg-surface font-semibold text-ink shadow-sm"
                : "text-muted hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
