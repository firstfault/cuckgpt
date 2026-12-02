"use client";

import { useEffect, useRef, useState } from "react";
import { messageImages, messageText, toImportedMessage } from "@/lib/discord";
import { discordApi } from "@/lib/discord-client";
import { ChatSourceKind, type Chat, type ImageRef } from "@/lib/schema";
import { actions, findDiscordChat, readState, type DiscordConnection } from "@/lib/store";
import { useDiscordLive, type LiveStatus } from "./use-discord-live";

/** Discord shows "typing…" for ~10s per TYPING_START. */
const TYPING_TTL_MS = 10_000;

/** Time "spent typing" a suggested bubble before it goes out, so a multi-bubble reply reads naturally. */
function typingDelay(text: string): number {
  return Math.min(Math.max(700 + text.length * 45, 900), 4500);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One Discord message to send: text, photos (as `data:` URLs), or both. */
export type OutgoingMessage = { text: string; images: ImageRef[] };

export type SendResult = { unsent: OutgoingMessage[]; error: string | null };

export function textMessages(bubbles: string[]): OutgoingMessage[] {
  return bubbles.map((text) => ({ text, images: [] }));
}

export type LiveChatEvents = {
  /** A new message from her landed in an imported chat. */
  onIncoming: (chatId: string) => void;
  /** A message from you arrived that this app didn't send (e.g. from your phone). */
  onMineElsewhere: (chatId: string) => void;
  onTyping: (chatId: string) => void;
};

type Options = LiveChatEvents & { connection: DiscordConnection | null };

export function useDiscordChat({ connection, ...events }: Options) {
  const [pending, setPending] = useState<{ chatId: string; messages: OutgoingMessage[] } | null>(null);
  const [typingChannels, setTypingChannels] = useState<ReadonlySet<string>>(new Set());
  const [syncingChatId, setSyncingChatId] = useState<string | null>(null);
  const typingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const eventsRef = useRef<LiveChatEvents>(events);

  useEffect(() => {
    eventsRef.current = events;
  });

  useEffect(() => {
    const timers = typingTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  function setTyping(channelId: string, typing: boolean) {
    const timers = typingTimers.current;
    clearTimeout(timers.get(channelId));
    timers.delete(channelId);
    if (typing) timers.set(channelId, setTimeout(() => setTyping(channelId, false), TYPING_TTL_MS));
    setTypingChannels((prev) => {
      if (prev.has(channelId) === typing) return prev;
      const next = new Set(prev);
      if (typing) next.add(channelId);
      else next.delete(channelId);
      return next;
    });
  }

  /**
   * Pulls anything newer than what the chat has and reacts to it like live messages
   * (so autopilot answers texts that arrived while the connection was down).
   * Returns how many messages were added.
   */
  async function sync(chat: Chat): Promise<number> {
    const token = readState().discord?.token;
    if (!token || chat.source.kind !== ChatSourceKind.Discord) return 0;
    setSyncingChatId(chat.id);
    try {
      const incoming = await discordApi.history(token, chat.source.channelId, latestExternalId(chat));
      const viewing = !document.hidden && readState().activeChatId === chat.id;
      const added = actions.appendImported(chat.id, incoming, { countUnread: !viewing });
      // Only the newest message matters: if it's hers, she's waiting on a reply.
      const newest = added.at(-1);
      if (newest?.from === "them") eventsRef.current.onIncoming(chat.id);
      else if (newest?.from === "me") eventsRef.current.onMineElsewhere(chat.id);
      return added.length;
    } finally {
      setSyncingChatId(null);
    }
  }

  async function catchUpAll() {
    for (const chat of readState().chats) {
      if (chat.source.kind !== ChatSourceKind.Discord) continue;
      await sync(chat).catch(() => {
        // A chat that fails to catch up stays as is; live events still arrive.
      });
    }
  }

  const live: LiveStatus = useDiscordLive(connection?.token ?? null, {
    onReady: () => void catchUpAll(),

    onMessageCreate: (channelId, raw) => {
      const s = readState();
      if (!s.discord) return;
      const message = toImportedMessage(raw, s.discord.me.id);
      if (!message) return;

      const active = s.chats.find((c) => c.id === s.activeChatId);
      const viewing =
        !document.hidden &&
        active?.source.kind === ChatSourceKind.Discord &&
        active.source.channelId === channelId;

      const result = actions.applyLiveMessage(channelId, message, { countUnread: !viewing });
      // Not added means this app already had it, e.g. the echo of something it just sent.
      if (!result?.added) return;
      if (message.from === "me") {
        eventsRef.current.onMineElsewhere(result.chatId);
        return;
      }
      setTyping(channelId, false);
      eventsRef.current.onIncoming(result.chatId);
    },

    onMessageUpdate: (patch) => {
      // Partial updates (e.g. link embeds resolving) carry no content: nothing to change.
      if (patch.content === undefined) return;
      const body = {
        content: patch.content,
        attachments: patch.attachments ?? [],
        sticker_items: patch.sticker_items ?? [],
      };
      actions.editLiveMessage(patch.channel_id, patch.id, {
        text: messageText(body),
        images: patch.attachments ? messageImages(body) : undefined,
      });
    },

    onMessageDelete: (channelId, messageId) => actions.deleteLiveMessage(channelId, messageId),

    onTypingStart: (channelId, userId) => {
      const s = readState();
      const chat = findDiscordChat(s.chats, channelId);
      if (userId === s.discord?.me.id || !chat) return;
      setTyping(channelId, true);
      eventsRef.current.onTyping(chat.id);
    },
  });

  /**
   * Sends messages one by one. With `simulateTyping`, shows "typing…" and waits a beat
   * before each, like a person sending a few texts in a row.
   */
  async function send(
    chat: Chat,
    messages: OutgoingMessage[],
    opts: { simulateTyping: boolean },
  ): Promise<SendResult> {
    const token = readState().discord?.token;
    if (!token || chat.source.kind !== ChatSourceKind.Discord) {
      return { unsent: messages, error: "Connect Discord in settings first." };
    }
    const { channelId } = chat.source;
    setPending({ chatId: chat.id, messages });

    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      try {
        if (opts.simulateTyping) {
          await discordApi.startTyping(token, channelId).catch(() => {});
          await sleep(typingDelay(message.text));
        }
        const sent = await discordApi.send(token, channelId, {
          content: message.text,
          images: message.images.map((image) => image.src),
        });
        actions.applyLiveMessage(channelId, sent, { countUnread: false });
        setPending((p) => (p ? { ...p, messages: p.messages.slice(1) } : p));
      } catch (err) {
        setPending(null);
        return { unsent: messages.slice(i), error: err instanceof Error ? err.message : "Couldn't send." };
      }
    }
    setPending(null);
    return { unsent: [], error: null };
  }

  return {
    live,
    send,
    sync,
    syncingChatId,
    pendingFor: (chatId: string) => (pending?.chatId === chatId ? pending.messages : []),
    isSending: (chatId: string) => pending?.chatId === chatId,
    isTyping: (chat: Chat) =>
      chat.source.kind === ChatSourceKind.Discord && typingChannels.has(chat.source.channelId),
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
