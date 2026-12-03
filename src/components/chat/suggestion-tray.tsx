"use client";

import { Pencil, RotateCcw, Send, X } from "lucide-react";
import type { ReplyOption, Usage } from "@/lib/schema";
import { GifThumb } from "./link-previews";
import { TrayStatus, type Tray } from "./tray";

type Props = {
  tray: Tray;
  skeletonCount: number;
  onUse: (option: ReplyOption) => void;
  /** When set (live chats), options send for real and can be edited before sending. */
  onEdit?: (option: ReplyOption) => void;
  onReroll: () => void;
  onDismiss: () => void;
};

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function usageLine(u: Usage): string {
  const fresh = u.inputTokens + u.cacheWriteTokens;
  return u.cacheReadTokens > 0
    ? `${compact.format(u.cacheReadTokens)} tokens from cache, ${compact.format(fresh)} new`
    : `${compact.format(fresh)} tokens, cache warming up`;
}

function TopPick() {
  return <span className="mr-auto text-xs font-semibold text-accent">Top pick</span>;
}

function Bubbles({ option }: { option: ReplyOption }) {
  return (
    <>
      {option.bubbles.map((bubble, j) => (
        <span
          key={j}
          className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-mine px-3.5 py-2 text-[15px] leading-snug text-mine-ink"
        >
          {bubble}
        </span>
      ))}
      {option.gif && <GifThumb gif={option.gif} />}
    </>
  );
}

export function SuggestionTray({ tray, skeletonCount, onUse, onEdit, onReroll, onDismiss }: Props) {
  if (tray.status === TrayStatus.Idle) return null;

  return (
    <section aria-label="Suggested replies" aria-busy={tray.status === TrayStatus.Loading} className="mx-auto w-full max-w-2xl px-4 pb-3">
      <div className="flex items-center gap-2 pb-2">
        <h2 className="text-sm font-semibold">
          {tray.status === TrayStatus.Loading && "Cooking…"}
          {tray.status === TrayStatus.Ready && (onEdit ? "Pick one to send" : "Tap one to use it")}
          {tray.status === TrayStatus.Error && "That didn't work"}
        </h2>
        {tray.status === TrayStatus.Ready && (
          <span className="hidden truncate text-xs text-muted sm:inline">{usageLine(tray.usage)}</span>
        )}
        <div className="ml-auto flex items-center">
          {tray.status !== TrayStatus.Loading && (
            <button
              type="button"
              onClick={onReroll}
              className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted hover:bg-sunken hover:text-ink"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              {tray.status === TrayStatus.Error ? "Retry" : "Reroll"}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss suggestions"
            className="grid size-9 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {tray.status === TrayStatus.Loading && (
        <ul className="grid gap-2">
          {Array.from({ length: skeletonCount }, (_, i) => (
            <li key={i} className="h-14 animate-pulse rounded-xl border border-line bg-surface" />
          ))}
        </ul>
      )}

      {tray.status === TrayStatus.Error && (
        <p role="alert" className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-danger">
          {tray.message}
        </p>
      )}

      {tray.status === TrayStatus.Ready && tray.noReply && (
        <p className="mb-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm">
          <span className="font-semibold">Best move: don&apos;t reply.</span>{" "}
          <span className="text-muted">{tray.noReply}</span>
        </p>
      )}

      {tray.status === TrayStatus.Ready && (
        <ul className="grid max-h-[40vh] gap-2 overflow-y-auto">
          {tray.options.map((option, i) => (
            <li key={i} className="animate-rise" style={{ animationDelay: `${i * 40}ms` }}>
              {onEdit ? (
                <div className="flex flex-col items-end gap-1 rounded-xl border border-line bg-surface p-2.5">
                  {i === tray.bestIndex && <TopPick />}
                  <Bubbles option={option} />
                  <div className="flex gap-1 pt-1">
                    <button
                      type="button"
                      onClick={() => onEdit(option)}
                      className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-muted hover:bg-sunken hover:text-ink"
                    >
                      <Pencil className="size-3.5" aria-hidden />
                      Edit first
                    </button>
                    <button
                      type="button"
                      onClick={() => onUse(option)}
                      className="flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-sm font-semibold text-paper hover:opacity-90"
                    >
                      <Send className="size-3.5" aria-hidden />
                      Send
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onUse(option)}
                  className="group flex w-full flex-col items-end gap-1 rounded-xl border border-line bg-surface p-2.5 text-left transition-colors hover:border-ink/40"
                >
                  {i === tray.bestIndex && <TopPick />}
                  <Bubbles option={option} />
                  <span className="text-xs text-muted group-hover:text-ink group-focus-visible:text-ink">
                    Copy &amp; add to chat
                  </span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
