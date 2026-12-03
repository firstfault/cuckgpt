"use client";

import { Phone, PhoneMissed, Pin } from "lucide-react";
import { CallOutcome, callOutcome, formatDuration, pinnedMessage } from "@/lib/chat-events";
import { ChatEventKind, type Chat, type Message, type Reaction } from "@/lib/schema";
import { cn } from "@/lib/cn";

/** DOM id of a synced message, so replies, pins and the pin list can jump to it. */
export function anchorId(externalId: string): string {
  return `dm-${externalId}`;
}

export function scrollToMessage(externalId: string) {
  document.getElementById(anchorId(externalId))?.scrollIntoView({ block: "center" });
}

type EventMessage = Message & { event: NonNullable<Message["event"]> };

/** One line describing a call or pin, e.g. "Missed call from Maya" or "You called · 12 min". */
export function eventLabel(m: EventMessage, name: string): string {
  const actor = m.from === "me" ? "You" : name;
  if (m.event.kind === ChatEventKind.Pin) return `${actor} pinned a message`;
  switch (callOutcome(m.event, m.from)) {
    case CallOutcome.Missed:
      return m.from === "them" ? `Missed call from ${name}` : `${name} missed your call`;
    case CallOutcome.Answered:
      return `${actor} called · ${formatDuration(m.event.endedAt! - m.at)}`;
    case CallOutcome.Started:
      return `${actor} started a call`;
  }
}

function EventIcon({ m }: { m: EventMessage }) {
  const className = "size-3.5 shrink-0";
  if (m.event.kind === ChatEventKind.Pin) return <Pin className={className} aria-hidden />;
  if (callOutcome(m.event, m.from) === CallOutcome.Missed) {
    return <PhoneMissed className={cn(className, "text-danger")} aria-hidden />;
  }
  return <Phone className={className} aria-hidden />;
}

/** A call or pin, shown as a centered line between messages. */
export function ChatEventRow({ chat, m, name, time }: { chat: Chat; m: EventMessage; name: string; time: string }) {
  const pinned = m.event.kind === ChatEventKind.Pin ? pinnedMessage(chat, m.event.messageId) : undefined;
  const target = m.event.kind === ChatEventKind.Pin ? m.event.messageId : undefined;
  const inChat = target !== undefined && chat.messages.some((x) => x.externalId === target);

  return (
    <div className="flex flex-col items-center gap-0.5 py-1 text-xs text-muted">
      <p className="flex items-center gap-1.5">
        <EventIcon m={m} />
        <span className="font-medium text-ink">{eventLabel(m, name)}</span>
        <span aria-hidden>·</span>
        <time dateTime={new Date(m.at).toISOString()}>{time}</time>
      </p>
      {pinned && (
        <button
          type="button"
          disabled={!inChat}
          onClick={() => target && scrollToMessage(target)}
          className="max-w-xs truncate rounded px-1 enabled:hover:text-ink disabled:cursor-default"
          aria-label={inChat ? `Pinned: ${pinned.text}. Jump to that message` : `Pinned: ${pinned.text}`}
        >
          “{pinned.text}”
        </button>
      )}
    </div>
  );
}

function reactionLabel(r: Reaction, name: string): string {
  const who = r.by.length > 1 ? `You and ${name}` : r.by[0] === "me" ? "You" : name;
  return `${who} reacted ${r.emoji}`;
}

export function Reactions({ reactions, name }: { reactions: Reaction[]; name: string }) {
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Reactions">
      {reactions.map((r) => (
        <li
          key={r.emoji}
          title={reactionLabel(r, name)}
          aria-label={reactionLabel(r, name)}
          className={cn(
            "flex h-6 items-center gap-1 rounded-full border px-2 text-xs",
            r.by.includes("me") ? "border-mine/40 bg-mine/10" : "border-line bg-surface",
          )}
        >
          <span aria-hidden>{r.emoji}</span>
          {r.by.length > 1 && <span aria-hidden className="text-muted">{r.by.length}</span>}
        </li>
      ))}
    </ul>
  );
}
