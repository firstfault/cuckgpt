"use client";

import { ChairMark } from "@/components/chair-mark";

/** Shown instead of a blank page when rendering throws. Chats are untouched in storage. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);

  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <ChairMark className="mx-auto size-12 text-line" />
        <h1 className="mt-4 font-semibold">Something broke while drawing the page</h1>
        <p className="mt-1 text-sm text-muted">Your chats and settings are still saved.</p>
        <p className="mt-3 break-words rounded-lg bg-sunken px-3 py-2 font-mono text-xs text-muted">{message}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button
            type="button"
            onClick={retry}
            className="h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-paper hover:opacity-90"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-10 rounded-lg border border-line px-4 text-sm font-medium hover:bg-sunken"
          >
            Reload
          </button>
        </div>
      </div>
    </main>
  );
}
