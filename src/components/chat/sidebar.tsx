"use client";

import Link from "next/link";
import { Download, PlaneTakeoff, Plus, SlidersHorizontal, X } from "lucide-react";
import { Wordmark } from "@/components/chair-mark";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/cn";
import { GatewayStatus } from "@/lib/discord-gateway";
import type { LiveStatus } from "./use-discord-live";
import { ChatSourceKind, type Chat } from "@/lib/schema";

const LIVE_LABEL: Record<GatewayStatus, string> = {
  [GatewayStatus.Live]: "Discord live",
  [GatewayStatus.Connecting]: "Connecting to Discord…",
  [GatewayStatus.OtherTab]: "Discord live in another tab",
  [GatewayStatus.Offline]: "Discord offline",
  [GatewayStatus.AuthFailed]: "Discord token stopped working",
};

type Props = {
  chats: Chat[];
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onImport: () => void;
  onClose?: () => void;
  /** Null when no Discord account is connected. */
  live: LiveStatus | null;
};

function preview(chat: Chat): string {
  const last = chat.messages.at(-1);
  if (!last) return "No messages yet";
  const body = last.text || (last.images.length > 1 ? `${last.images.length} photos` : "Photo");
  return last.from === "me" ? `You: ${body}` : body;
}

export function Sidebar({ chats, activeId, onSelect, onNew, onImport, onClose, live }: Props) {
  const liveStatus = live?.status ?? null;
  return (
    <nav aria-label="Chats" className="flex h-full w-72 flex-col border-r border-line bg-surface">
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Wordmark />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat list"
            className="grid size-11 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink"
          >
            <X className="size-5" />
          </button>
        )}
      </div>

      <div className="grid gap-1.5 px-3">
        <button
          type="button"
          onClick={onNew}
          className="flex h-11 w-full items-center gap-2 rounded-lg border border-line px-3 text-sm font-medium hover:bg-sunken"
        >
          <Plus className="size-4" aria-hidden />
          New chat
        </button>
        <button
          type="button"
          onClick={onImport}
          className="flex h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted hover:bg-sunken hover:text-ink"
        >
          <Download className="size-4" aria-hidden />
          Import from Discord
        </button>
      </div>

      <p className="px-4 pt-5 pb-1.5 text-xs font-medium text-muted">Chats</p>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {chats.map((chat) => {
          const active = chat.id === activeId;
          return (
            <li key={chat.id}>
              <button
                type="button"
                onClick={() => onSelect(chat.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left",
                  active ? "bg-sunken" : "hover:bg-sunken/60",
                )}
              >
                {chat.source.kind === ChatSourceKind.Discord && (
                  <Avatar src={chat.source.avatarUrl} size={28} />
                )}
                <span className="min-w-0 flex-1">
                  <span className={cn("flex items-center gap-1.5 text-sm", active && "font-semibold")}>
                    <span className="truncate">{chat.name.trim() || "Untitled"}</span>
                    {chat.autopilot && (
                      <PlaneTakeoff className="size-3.5 shrink-0 text-accent" aria-label="Autopilot on" />
                    )}
                  </span>
                  <span
                    className={cn("block truncate text-xs", chat.unread ? "font-medium text-ink" : "text-muted")}
                  >
                    {preview(chat)}
                  </span>
                </span>
                {chat.unread > 0 && (
                  <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-ink px-1.5 text-[11px] font-semibold text-paper">
                    {chat.unread}
                    <span className="sr-only"> unread</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-line p-3">
        {liveStatus && (
          <p className="flex items-center gap-2 px-3 pb-2 text-xs text-muted" role="status">
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                liveStatus === GatewayStatus.Live || liveStatus === GatewayStatus.OtherTab
                  ? "bg-[#2f9e5b]"
                  : liveStatus === GatewayStatus.AuthFailed
                    ? "bg-danger"
                    : "bg-line",
              )}
            />
            <span className="min-w-0">
              {LIVE_LABEL[liveStatus]}
              {live?.detail && liveStatus !== GatewayStatus.Live && (
                <span className="block text-[11px] text-muted/90">Last drop: {live.detail}</span>
              )}
            </span>
          </p>
        )}
        <Link
          href="/settings"
          className="flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-sunken"
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Voice &amp; settings
        </Link>
      </div>
    </nav>
  );
}
