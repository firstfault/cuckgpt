"use client";

import { Fragment, useEffect, useMemo, useRef } from "react";
import { CornerUpLeft, Forward, Pin, X } from "lucide-react";
import { ChairMark } from "@/components/chair-mark";
import { cn } from "@/lib/cn";
import { actions } from "@/lib/store";
import type { Chat, ReplyRef } from "@/lib/schema";
import { ChatEventRow, Reactions, anchorId, scrollToMessage } from "./chat-event";
import { LinkPreviews, Linkified } from "./link-previews";
import { MessageImages } from "./message-images";
import type { OutgoingMessage } from "./use-discord-chat";

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function dayKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(at: number): string {
  const today = dayKey(Date.now());
  const yesterday = dayKey(Date.now() - 86_400_000);
  const key = dayKey(at);
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return dayFormat.format(at);
}

type Props = {
  chat: Chat;
  /** Messages on their way to Discord, shown dimmed until confirmed. */
  pending?: OutgoingMessage[];
  onStopSending?: () => void;
  typing?: boolean;
};

/** The quoted message a reply answers; jumps to it when it's still in the chat. */
function ReplyQuote({ reply, name, inChat }: { reply: ReplyRef; name: string; inChat: boolean }) {
  const who = reply.from === "me" ? "You" : reply.from === "them" ? name : null;
  const label = who ? `Replying to ${who}: ${reply.text}` : "Replying to a deleted message";
  return (
    <button
      type="button"
      disabled={!inChat}
      onClick={() => scrollToMessage(reply.externalId)}
      aria-label={inChat ? `${label}. Jump to that message` : label}
      className="flex max-w-full items-center gap-1.5 rounded-lg border-l-2 border-line py-0.5 pl-2 pr-1 text-left text-xs text-muted enabled:hover:text-ink disabled:cursor-default"
    >
      <CornerUpLeft className="size-3 shrink-0" aria-hidden />
      <span className="truncate">
        {who ? (
          <>
            <span className="font-medium">{who}</span> {reply.text}
          </>
        ) : (
          "Deleted message"
        )}
      </span>
    </button>
  );
}

export function MessageList({ chat, pending = [], onStopSending, typing = false }: Props) {
  const endRef = useRef<HTMLLIElement>(null);
  const name = chat.name.trim() || "her";
  const externalIds = useMemo(
    () => new Set(chat.messages.flatMap((m) => (m.externalId ? [m.externalId] : []))),
    [chat.messages],
  );
  const pinnedIds = useMemo(() => new Set(chat.pins.map((p) => p.externalId)), [chat.pins]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [chat.id, chat.messages.length, pending.length, typing]);

  if (!chat.messages.length && !pending.length && !typing) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="max-w-xs">
          <ChairMark className="mx-auto size-14 text-line" />
          <p className="mt-4 font-semibold">Take a seat.</p>
          <p className="mt-1 text-sm text-muted">
            Paste her latest message below and it writes your reply. Or hit Cook with nothing
            typed to get an opener.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ol className="mx-auto flex max-w-2xl flex-col gap-1 px-4 py-6" aria-label={`Chat with ${name}`}>
      {chat.messages.map((m, i) => {
        const mine = m.from === "me";
        const prev = chat.messages[i - 1];
        const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
        const newRun = !newDay && (prev.from !== m.from || Boolean(prev.event));
        const dayLine = newDay && (
          <li className={cn("py-2 text-center text-xs font-medium text-muted", i > 0 && "mt-3")}>
            {dayLabel(m.at)}
          </li>
        );
        if (m.event) {
          return (
            <Fragment key={m.id}>
              {dayLine}
              <li id={m.externalId ? anchorId(m.externalId) : undefined} className="my-2">
                <ChatEventRow chat={chat} m={{ ...m, event: m.event }} name={name} time={timeFormat.format(m.at)} />
              </li>
            </Fragment>
          );
        }
        const pinned = m.externalId !== undefined && pinnedIds.has(m.externalId);
        return (
          <Fragment key={m.id}>
            {dayLine}
            <li
              id={m.externalId ? anchorId(m.externalId) : undefined}
              title={timeFormat.format(m.at)}
              className={cn("group flex items-center gap-1.5", mine && "flex-row-reverse", newRun && "mt-3")}
            >
              <div className={cn("flex max-w-[78%] flex-col gap-1", mine ? "items-end" : "items-start")}>
                <span className="sr-only">{mine ? "You:" : `${name}:`}</span>
                {pinned && (
                  <span className="flex items-center gap-1 text-xs text-muted">
                    <Pin className="size-3" aria-hidden />
                    Pinned
                  </span>
                )}
                {m.forwarded && (
                  <span className="flex items-center gap-1 text-xs italic text-muted">
                    <Forward className="size-3" aria-hidden />
                    Forwarded
                  </span>
                )}
                {m.replyTo && (
                  <ReplyQuote reply={m.replyTo} name={name} inChat={externalIds.has(m.replyTo.externalId)} />
                )}
                {m.images.length > 0 && <MessageImages images={m.images} />}
                {m.text && (
                  <p
                    className={cn(
                      "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-snug",
                      mine ? "rounded-br-md bg-mine text-mine-ink" : "rounded-bl-md border border-line bg-surface",
                    )}
                  >
                    <Linkified text={m.text} />
                    {m.edited && <span className="ml-1.5 align-baseline text-[11px] opacity-70">(edited)</span>}
                  </p>
                )}
                {m.links.length > 0 && <LinkPreviews links={m.links} />}
                {m.reactions.length > 0 && <Reactions reactions={m.reactions} name={name} />}
              </div>
              {!m.externalId && (
                <button
                  type="button"
                  onClick={() => actions.deleteMessage(chat.id, m.id)}
                  aria-label="Delete message"
                  className="grid size-8 place-items-center rounded-full text-muted opacity-0 transition-opacity hover:bg-sunken hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          </Fragment>
        );
      })}
      {pending.map((message, i) => (
        <li key={`pending-${i}`} className={cn("flex flex-col items-end gap-1", i === 0 && "mt-3")}>
          {message.images.length > 0 && <MessageImages images={message.images} dimmed />}
          {message.text && (
            <p className="max-w-[78%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-mine px-3.5 py-2 text-[15px] leading-snug text-mine-ink opacity-50">
              {message.text}
            </p>
          )}
          {i === pending.length - 1 && (
            <span className="flex items-center gap-2 pt-0.5 text-xs text-muted">
              Sending…
              {onStopSending && (
                <button
                  type="button"
                  onClick={onStopSending}
                  className="h-7 rounded-md border border-line px-2 font-medium text-ink hover:bg-sunken"
                >
                  Stop
                </button>
              )}
            </span>
          )}
        </li>
      ))}
      {typing && (
        <li className="mt-3 text-sm text-muted" aria-live="polite">
          {name} is typing…
        </li>
      )}
      <li ref={endRef} aria-hidden className="h-0" />
    </ol>
  );
}
