"use client";

import { Fragment, useEffect, useRef } from "react";
import { X } from "lucide-react";
import { ChairMark } from "@/components/chair-mark";
import { cn } from "@/lib/cn";
import { actions } from "@/lib/store";
import type { Chat } from "@/lib/schema";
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
  typing?: boolean;
};

export function MessageList({ chat, pending = [], typing = false }: Props) {
  const endRef = useRef<HTMLLIElement>(null);
  const name = chat.name.trim() || "her";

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
        const newRun = !newDay && prev.from !== m.from;
        return (
          <Fragment key={m.id}>
            {newDay && (
              <li className={cn("py-2 text-center text-xs font-medium text-muted", i > 0 && "mt-3")}>
                {dayLabel(m.at)}
              </li>
            )}
            <li
              title={timeFormat.format(m.at)}
              className={cn("group flex items-center gap-1.5", mine && "flex-row-reverse", newRun && "mt-3")}
            >
              <div className={cn("flex max-w-[78%] flex-col gap-1", mine ? "items-end" : "items-start")}>
                <span className="sr-only">{mine ? "You:" : `${name}:`}</span>
                {m.images.length > 0 && <MessageImages images={m.images} />}
                {m.text && (
                  <p
                    className={cn(
                      "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-snug",
                      mine ? "rounded-br-md bg-mine text-mine-ink" : "rounded-bl-md border border-line bg-surface",
                    )}
                  >
                    {m.text}
                  </p>
                )}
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
          {i === pending.length - 1 && <span className="pt-0.5 text-xs text-muted">Sending…</span>}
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
