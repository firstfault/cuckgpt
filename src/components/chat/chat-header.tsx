"use client";

import { useId, useState } from "react";
import { Menu, NotebookPen, PlaneTakeoff, RefreshCw, Trash2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/cn";
import { actions } from "@/lib/store";
import { ChatSourceKind, LIMITS, type Chat } from "@/lib/schema";

type Props = {
  chat: Chat;
  /** e.g. "as @alt" when several accounts are connected. */
  accountNote?: string;
  syncing: boolean;
  onSync: () => void;
  onToggleAutopilot: () => void;
  onOpenMenu: () => void;
};

export function ChatHeader({ chat, accountNote, syncing, onSync, onToggleAutopilot, onOpenMenu }: Props) {
  const discord = chat.source.kind === ChatSourceKind.Discord ? chat.source : null;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const name = chat.name.trim() || "Untitled";

  function remove() {
    const ok = window.confirm(`Delete the chat with ${name}? This can't be undone.`);
    if (ok) actions.deleteChat(chat.id);
  }

  return (
    <div className="shrink-0 border-b border-line bg-paper">
      <header className="flex h-14 items-center gap-1 px-2 md:px-4">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open chat list"
          className="grid size-11 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink md:hidden"
        >
          <Menu className="size-5" />
        </button>

        {discord && <Avatar src={discord.avatarUrl} size={32} className="ml-1" />}
        <div className="min-w-0 flex-1 px-1">
          <h1 className="truncate font-semibold leading-tight">{name}</h1>
          <p className="truncate text-xs text-muted">
            {discord
              ? `Discord · @${discord.username}${accountNote ? ` · ${accountNote}` : ""}`
              : chat.notes.trim() || "No notes yet. Tell it who she is for better replies."}
          </p>
        </div>

        {discord && (
          <button
            type="button"
            onClick={onToggleAutopilot}
            aria-pressed={chat.autopilot}
            className={cn(
              "flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium",
              chat.autopilot ? "bg-ink text-paper hover:opacity-90" : "text-muted hover:bg-sunken hover:text-ink",
            )}
          >
            <PlaneTakeoff className="size-4" aria-hidden />
            <span className="hidden sm:inline">Autopilot</span>
            <span className="sr-only sm:hidden">Autopilot</span>
          </button>
        )}

        {discord && (
          <button
            type="button"
            onClick={onSync}
            disabled={syncing}
            className="flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:bg-sunken hover:text-ink disabled:cursor-wait"
          >
            <RefreshCw className={cn("size-4", syncing && "animate-spin motion-reduce:animate-none")} aria-hidden />
            <span className="hidden sm:inline">{syncing ? "Syncing…" : "Sync"}</span>
            <span className="sr-only sm:hidden">{syncing ? "Syncing" : "Sync from Discord"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:bg-sunken hover:text-ink aria-expanded:bg-sunken aria-expanded:text-ink"
        >
          <NotebookPen className="size-4" aria-hidden />
          <span className="hidden sm:inline">About her</span>
          <span className="sr-only sm:hidden">About her</span>
        </button>
        <button
          type="button"
          onClick={remove}
          aria-label="Delete chat"
          className="grid size-11 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-danger"
        >
          <Trash2 className="size-4" />
        </button>
      </header>

      {open && (
        <div id={panelId} className="animate-rise border-t border-line bg-surface">
          <div className="mx-auto grid max-w-2xl gap-4 px-4 py-4 sm:grid-cols-[12rem_1fr]">
            <label className="grid content-start gap-1.5 text-sm font-medium">
              Name
              <input
                value={chat.name}
                maxLength={LIMITS.name}
                onChange={(e) => actions.updateChat(chat.id, { name: e.target.value })}
                placeholder="Her name or nickname"
                className="h-11 rounded-lg border border-line bg-paper px-3 font-normal placeholder:text-muted/70"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Notes
              <textarea
                value={chat.notes}
                maxLength={LIMITS.notes}
                rows={3}
                onChange={(e) => actions.updateChat(chat.id, { notes: e.target.value })}
                placeholder="How long you've been together, inside jokes, what she's into, what to avoid…"
                className="resize-y rounded-lg border border-line bg-paper px-3 py-2 font-normal placeholder:text-muted/70"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
