export function ChairMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden className={className}>
      <path d="M9 7a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v8H9z" />
      <rect x="2.5" y="11" width="5" height="13" rx="2.5" />
      <rect x="24.5" y="11" width="5" height="13" rx="2.5" />
      <rect x="9" y="16.5" width="14" height="6" rx="2" />
      <rect x="3" y="25" width="26" height="2.5" rx="1.25" />
      <rect x="5" y="28" width="2.5" height="3" rx="1" />
      <rect x="24.5" y="28" width="2.5" height="3" rx="1" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <ChairMark className="size-6 text-accent" />
      <span className="text-lg font-bold tracking-tight">CuckGPT</span>
    </span>
  );
}
