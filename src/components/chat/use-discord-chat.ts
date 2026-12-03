"use client";

import { useEffect, useRef, useState } from "react";
import {
  ReactionChangeKind,
  callEvent,
  emojiLabel,
  messageImages,
  messageLinks,
  messageText,
  toImportedMessage,
  type ReactionChange,
} from "@/lib/discord";
import { discordApi } from "@/lib/discord-client";
import { ReactionEventKind, type ReactionEvent } from "@/lib/discord-gateway";
import { isTurn, lastTurn } from "@/lib/chat-events";
import { ChatSourceKind, type Chat, type ImageRef, type ReplyOption } from "@/lib/schema";
import {
  actions,
  chatAccount,
  chatAccountId,
  findDiscordChat,
  readState,
  type DiscordConnection,
} from "@/lib/store";
import { useDiscordLive, type LiveStatus } from "./use-discord-live";

/** Discord shows "typing…" for ~10s per TYPING_START. */
const TYPING_TTL_MS = 10_000;

/** Time "spent typing" a suggested bubble before it goes out, so a multi-bubble reply reads naturally. */
function typingDelay(text: string): number {
  return Math.min(Math.max(700 + text.length * 45, 900), 4500);
}

/** The moment it takes to tap a GIF from favorites. */
function gifDelay(): number {
  return 500 + Math.random() * 1500;
}

class SendStopped extends Error {}

/** Waits `ms`, or rejects with `SendStopped` as soon as the send is stopped. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new SendStopped());
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new SendStopped());
      },
      { once: true },
    );
  });
}

/**
 * One Discord message to send: text, photos (as `data:` URLs), or both. `gif` marks a GIF link,
 * which goes out without "typing…" (it's picked, not typed).
 */
export type OutgoingMessage = { text: string; images: ImageRef[]; gif?: boolean };

/** `stopped`: you hit Stop; `unsent` holds what never went out. */
export type SendResult = { unsent: OutgoingMessage[]; error: string | null; stopped: boolean };

export function textMessages(bubbles: string[]): OutgoingMessage[] {
  return bubbles.map((text) => ({ text, images: [] }));
}

/** A reply option's texts, then its GIF as a link (Discord turns it back into the GIF). */
export function optionMessages(option: ReplyOption): OutgoingMessage[] {
  const texts = textMessages(option.bubbles);
  return option.gif ? [...texts, { text: option.gif.url, images: [], gif: true }] : texts;
}

/** The option as plain text, e.g. for the clipboard or the message box. */
export function optionText(option: ReplyOption): string {
  return optionMessages(option)
    .map((m) => m.text)
    .join("\n");
}

export type LiveChatEvents = {
  /** A new message from her landed in an imported chat. */
  onIncoming: (chatId: string) => void;
  /** A message from you arrived that this app didn't send (e.g. from your phone). */
  onMineElsewhere: (chatId: string) => void;
  onTyping: (chatId: string) => void;
};

type Options = LiveChatEvents & { accounts: DiscordConnection[] };

const NOT_CONNECTED = "This chat's Discord account isn't connected. Add it in settings.";

function reactionChange(accountId: string, e: ReactionEvent): ReactionChange | null {
  const emoji = e.emoji ? emojiLabel(e.emoji) : null;
  const by = e.user_id === accountId ? "me" : "them";
  switch (e.kind) {
    case ReactionEventKind.Add:
      return emoji ? { kind: ReactionChangeKind.Add, emoji, by } : null;
    case ReactionEventKind.Remove:
      return emoji ? { kind: ReactionChangeKind.Remove, emoji, by } : null;
    case ReactionEventKind.RemoveAll:
      return { kind: ReactionChangeKind.Clear };
    case ReactionEventKind.RemoveEmoji:
      return emoji ? { kind: ReactionChangeKind.Clear, emoji } : null;
  }
}

export function useDiscordChat({ accounts, ...events }: Options) {
  const [pending, setPending] = useState<{ chatId: string; messages: OutgoingMessage[] } | null>(null);
  // By chat, not channel: two connected accounts that DM each other share a channel.
  const [typingChats, setTypingChats] = useState<ReadonlySet<string>>(new Set());
  const [syncingChatId, setSyncingChatId] = useState<string | null>(null);
  const typingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const sendAborts = useRef(new Map<string, AbortController>());
  const eventsRef = useRef<LiveChatEvents>(events);

  useEffect(() => {
    eventsRef.current = events;
  });

  useEffect(() => {
    const timers = typingTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  function setTyping(chatId: string, typing: boolean) {
    const timers = typingTimers.current;
    clearTimeout(timers.get(chatId));
    timers.delete(chatId);
    if (typing) timers.set(chatId, setTimeout(() => setTyping(chatId, false), TYPING_TTL_MS));
    setTypingChats((prev) => {
      if (prev.has(chatId) === typing) return prev;
      const next = new Set(prev);
      if (typing) next.add(chatId);
      else next.delete(chatId);
      return next;
    });
  }

  /**
   * Pulls anything newer than what the chat has and reacts to it like live messages
   * (so autopilot answers texts that arrived while the connection was down).
   * Returns how many messages were added.
   */
  async function sync(chat: Chat): Promise<number> {
    const token = chatAccount(readState(), chat)?.token;
    if (!token || chat.source.kind !== ChatSourceKind.Discord) return 0;
    setSyncingChatId(chat.id);
    try {
      const [incoming] = await Promise.all([
        discordApi.history(token, chat.source.channelId, latestExternalId(chat)),
        refreshPins(chat, token),
      ]);
      const viewing = !document.hidden && readState().activeChatId === chat.id;
      const added = actions.appendImported(chat.id, incoming, { countUnread: !viewing });
      // Only the newest turn matters: if it's her text, she's waiting on a reply.
      const newest = lastTurn(added);
      if (newest?.from === "them") eventsRef.current.onIncoming(chat.id);
      else if (newest?.from === "me") eventsRef.current.onMineElsewhere(chat.id);
      return added.length;
    } finally {
      setSyncingChatId(null);
    }
  }

  /** Pins are extra context, so a failed refresh keeps the ones the chat has. */
  async function refreshPins(chat: Chat, token: string) {
    if (chat.source.kind !== ChatSourceKind.Discord) return;
    const pins = await discordApi.pins(token, chat.source.channelId).catch(() => null);
    if (pins) actions.setPins(chat.id, pins);
  }

  async function catchUp(accountId: string) {
    const s = readState();
    for (const chat of s.chats) {
      if (chat.source.kind !== ChatSourceKind.Discord || chatAccountId(s, chat) !== accountId) continue;
      await sync(chat).catch(() => {
        // A chat that fails to catch up stays as is; live events still arrive.
      });
    }
  }

  const live: Record<string, LiveStatus> = useDiscordLive(
    accounts.map((a) => ({ id: a.me.id, token: a.token })),
    {
      onReady: (accountId) => void catchUp(accountId),

      onMessageCreate: (accountId, channelId, raw) => {
        const s = readState();
        const message = toImportedMessage(raw, accountId);
        if (!message) return;

        const chat = findDiscordChat(s, accountId, channelId);
        const viewing = !document.hidden && chat !== undefined && chat.id === s.activeChatId;
        const result = actions.applyLiveMessage(accountId, channelId, message, { countUnread: !viewing });
        // Not added means this app already had it, e.g. the echo of something it just sent.
        // Not a turn: her calls and anyone's pins neither need an answer nor answer her.
        if (!result?.added || !isTurn(message)) return;
        if (message.from === "me") {
          eventsRef.current.onMineElsewhere(result.chatId);
          return;
        }
        setTyping(result.chatId, false);
        eventsRef.current.onIncoming(result.chatId);
      },

      onMessageUpdate: (accountId, patch) => {
        // Discord sends link previews as a follow-up edit that often has embeds but no content.
        const hasText = patch.content !== undefined;
        if (!hasText && !patch.embeds && !patch.call) return;
        const body = {
          content: patch.content ?? "",
          attachments: patch.attachments ?? [],
          sticker_items: patch.sticker_items ?? [],
          embeds: patch.embeds ?? [],
          poll: patch.poll,
        };
        actions.editLiveMessage(accountId, patch.channel_id, patch.id, {
          text: hasText ? messageText(body) : undefined,
          images: patch.attachments ? messageImages(body) : undefined,
          links: patch.embeds ? messageLinks(body) : undefined,
          edited: Boolean(patch.edited_timestamp),
          call: patch.call ? callEvent(patch.call, accountId) : undefined,
        });
      },

      onReaction: (accountId, event) => {
        const change = reactionChange(accountId, event);
        if (change) actions.updateReactions(accountId, event.channel_id, event.message_id, change);
      },

      onPinsUpdate: (accountId, channelId) => {
        const s = readState();
        const chat = findDiscordChat(s, accountId, channelId);
        const token = s.discordAccounts.find((a) => a.me.id === accountId)?.token;
        if (chat && token) void refreshPins(chat, token);
      },

      onMessageDelete: (accountId, channelId, messageId) =>
        actions.deleteLiveMessage(accountId, channelId, messageId),

      onTypingStart: (accountId, channelId, userId) => {
        const chat = findDiscordChat(readState(), accountId, channelId);
        if (userId === accountId || !chat) return;
        setTyping(chat.id, true);
        eventsRef.current.onTyping(chat.id);
      },
    },
  );

  /**
   * Sends messages one by one. With `simulateTyping`, shows "typing…" and waits a beat
   * before each, like a person sending a few texts in a row.
   */
  async function send(
    chat: Chat,
    messages: OutgoingMessage[],
    opts: { simulateTyping: boolean },
  ): Promise<SendResult> {
    const account = chatAccount(readState(), chat);
    if (!account || chat.source.kind !== ChatSourceKind.Discord) {
      return { unsent: messages, error: NOT_CONNECTED, stopped: false };
    }
    const { token } = account;
    const accountId = account.me.id;
    const { channelId } = chat.source;
    const controller = new AbortController();
    sendAborts.current.get(chat.id)?.abort();
    sendAborts.current.set(chat.id, controller);
    setPending({ chatId: chat.id, messages });

    const finish = (result: SendResult): SendResult => {
      if (sendAborts.current.get(chat.id) === controller) sendAborts.current.delete(chat.id);
      setPending(null);
      return result;
    };

    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      try {
        // Stop takes effect between bubbles and during the typing pause; a request
        // already on its way to Discord can't be taken back.
        if (controller.signal.aborted) throw new SendStopped();
        if (opts.simulateTyping && message.gif) {
          await pause(gifDelay(), controller.signal);
        } else if (opts.simulateTyping) {
          await discordApi.startTyping(token, channelId).catch(() => {});
          await pause(typingDelay(message.text), controller.signal);
        }
        const sent = await discordApi.send(token, channelId, {
          content: message.text,
          images: message.images.map((image) => image.src),
        });
        actions.applyLiveMessage(accountId, channelId, sent, { countUnread: false });
        setPending((p) => (p ? { ...p, messages: p.messages.slice(1) } : p));
      } catch (err) {
        if (err instanceof SendStopped) return finish({ unsent: messages.slice(i), error: null, stopped: true });
        const error = err instanceof Error ? err.message : "Couldn't send.";
        return finish({ unsent: messages.slice(i), error, stopped: false });
      }
    }
    return finish({ unsent: [], error: null, stopped: false });
  }

  return {
    live,
    send,
    sync,
    syncingChatId,
    pendingFor: (chatId: string) => (pending?.chatId === chatId ? pending.messages : []),
    isSending: (chatId: string) => pending?.chatId === chatId,
    /** Cancels whatever hasn't gone out yet in this chat's current send. */
    stopSending: (chatId: string) => sendAborts.current.get(chatId)?.abort(),
    isTyping: (chat: Chat) => typingChats.has(chat.id),
  };
}

/** Newest Discord message id already in the chat, used as the sync cursor. */
function latestExternalId(chat: Chat): string | undefined {
  let latest: bigint | undefined;
  for (const m of chat.messages) {
    if (!m.externalId) continue;
    const id = BigInt(m.externalId);
    if (latest === undefined || id > latest) latest = id;
  }
  return latest?.toString();
}
