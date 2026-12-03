"use client";

import { useSyncExternalStore } from "react";
import { z } from "zod";
import {
  DiscordProfileSchema,
  applyReactionChange,
  type DiscordDm,
  type ImportedMessage,
  type ReactionChange,
} from "./discord";
import {
  ChatSchema,
  ChatSourceKind,
  LIMITS,
  SettingsSchema,
  type CallEvent,
  type Chat,
  type ImageRef,
  type LinkPreview,
  type Message,
  type Pin,
  type Settings,
  type Speaker,
} from "./schema";

/**
 * Device-local persistence. Everything lives in localStorage so the app deploys
 * anywhere with no database; only generation and Discord calls go through the server.
 */

const STORAGE_KEY = "cuckgpt:v1";

const DiscordConnectionSchema = z.object({
  token: z.string(),
  me: DiscordProfileSchema,
});
export type DiscordConnection = z.infer<typeof DiscordConnectionSchema>;

const AppStateSchema = z.object({
  settings: SettingsSchema,
  chats: z.array(ChatSchema),
  activeChatId: z.string().nullable(),
  /** Kept apart from `settings` so tokens are never sent with reply requests. */
  discordAccounts: z.array(DiscordConnectionSchema).default([]),
});
export type AppState = z.infer<typeof AppStateSchema>;

export function newId(): string {
  return crypto.randomUUID();
}

function createChat(): Chat {
  return {
    id: newId(),
    name: "Her",
    notes: "",
    messages: [],
    createdAt: Date.now(),
    source: { kind: ChatSourceKind.Manual },
    unread: 0,
    autopilot: false,
    pins: [],
  };
}

function initialState(): AppState {
  const chat = createChat();
  return {
    settings: SettingsSchema.parse({}),
    chats: [chat],
    activeChatId: chat.id,
    discordAccounts: [],
  };
}

/**
 * Once a chat goes over the size limit, the oldest messages fall off a whole chunk at a time,
 * so the cached start of the conversation stays put for the next `messageTrimChunk` messages.
 */
function capped(messages: Message[]): Message[] {
  if (messages.length <= LIMITS.messages) return messages;
  return messages.slice(-(LIMITS.messages - LIMITS.messageTrimChunk));
}

function fromImported(m: ImportedMessage): Message {
  return {
    id: newId(),
    from: m.from,
    text: m.text,
    images: m.images,
    links: m.links,
    reactions: m.reactions,
    at: m.at,
    externalId: m.externalId,
    ...(m.replyTo ? { replyTo: m.replyTo } : {}),
    ...(m.forwarded ? { forwarded: true } : {}),
    ...(m.edited ? { edited: true } : {}),
    ...(m.event ? { event: m.event } : {}),
  };
}

/** Her texts count as unread; calls, pins and my own messages don't. */
function unreadIn(messages: Pick<Message, "from" | "event">[]): number {
  return messages.filter((m) => m.from === "them" && !m.event).length;
}

const RecordSchema = z.record(z.string(), z.unknown());

/**
 * Saves from before multiple accounts had one `discord` connection. Turn it into the first
 * entry of `discordAccounts` and point its Discord chats at it.
 */
function migrateSingleAccount(raw: unknown): unknown {
  const stored = RecordSchema.safeParse(raw);
  if (!stored.success || !("discord" in stored.data)) return raw;
  const { discord, ...rest } = stored.data;
  const legacy = DiscordConnectionSchema.safeParse(discord);
  if (!legacy.success) return rest;

  const accountId = legacy.data.me.id;
  const chats = Array.isArray(rest.chats)
    ? rest.chats.map((c) => {
        const chat = RecordSchema.safeParse(c);
        const source = RecordSchema.safeParse(chat.success ? chat.data.source : null);
        if (!chat.success || !source.success || source.data.kind !== ChatSourceKind.Discord) return c;
        return source.data.accountId ? c : { ...chat.data, source: { ...source.data, accountId } };
      })
    : rest.chats;
  return { ...rest, chats, discordAccounts: [legacy.data] };
}

/**
 * Keeps every valid part of a stored state that failed validation as a whole, so one bad
 * value (e.g. after a settings change between versions) never wipes chats or the connection.
 */
function salvage(raw: unknown): AppState {
  const fresh = initialState();
  const obj = RecordSchema.safeParse(raw);
  if (!obj.success) return fresh;
  const stored = obj.data;

  const storedSettings = RecordSchema.safeParse(stored.settings);
  const settings = { ...fresh.settings };
  if (storedSettings.success) {
    // Per field, so one invalid setting only resets itself.
    for (const [key, field] of Object.entries(SettingsSchema.shape)) {
      const value = field.safeParse(storedSettings.data[key]);
      if (value.success) Object.assign(settings, { [key]: value.data });
    }
  }

  const chats = Array.isArray(stored.chats)
    ? stored.chats.flatMap((c) => {
        const chat = ChatSchema.safeParse(c);
        return chat.success ? [chat.data] : [];
      })
    : [];
  if (!chats.length) chats.push(createChat());

  const active = z.string().safeParse(stored.activeChatId);
  const accounts = Array.isArray(stored.discordAccounts)
    ? stored.discordAccounts.flatMap((a) => {
        const account = DiscordConnectionSchema.safeParse(a);
        return account.success ? [account.data] : [];
      })
    : [];

  return {
    settings,
    chats,
    activeChatId: active.success && chats.some((c) => c.id === active.data) ? active.data : chats[0].id,
    discordAccounts: accounts,
  };
}

function load(): AppState {
  let raw: unknown;
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return initialState();
    raw = JSON.parse(text);
  } catch {
    // unreadable storage or corrupted JSON: nothing to salvage
    return initialState();
  }
  const migrated = migrateSingleAccount(raw);
  const parsed = AppStateSchema.safeParse(migrated);
  return parsed.success ? parsed.data : salvage(migrated);
}

let state: AppState | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function readState(): AppState {
  state ??= load();
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    state = load();
    emit();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Returns null during SSR and the first hydration pass. */
export function useAppState(): AppState | null {
  return useSyncExternalStore(subscribe, readState, () => null);
}

/** Returns false when the state couldn't be saved (storage full or unavailable). */
function commit(next: AppState): boolean {
  state = next;
  let saved = true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Quota exceeded or private mode: keep working in memory.
    saved = false;
  }
  emit();
  return saved;
}

function updateChatById(id: string, fn: (chat: Chat) => Chat): boolean {
  const s = readState();
  return commit({ ...s, chats: s.chats.map((c) => (c.id === id ? fn(c) : c)) });
}

type AccountsState = Pick<AppState, "discordAccounts">;

/** Id of the connected account a Discord chat belongs to (older chats: the first account). */
export function chatAccountId(s: AccountsState, chat: Chat): string | undefined {
  if (chat.source.kind !== ChatSourceKind.Discord) return undefined;
  return chat.source.accountId ?? s.discordAccounts[0]?.me.id;
}

export function chatAccount(s: AccountsState, chat: Chat): DiscordConnection | undefined {
  const id = chatAccountId(s, chat);
  return s.discordAccounts.find((a) => a.me.id === id);
}

/**
 * The chat for a DM as seen from one account. Two connected accounts that DM each other
 * share a channel id, so the account is part of the lookup.
 */
export function findDiscordChat(
  s: Pick<AppState, "chats" | "discordAccounts">,
  accountId: string,
  channelId: string,
): Chat | undefined {
  return s.chats.find(
    (c) =>
      c.source.kind === ChatSourceKind.Discord &&
      c.source.channelId === channelId &&
      chatAccountId(s, c) === accountId,
  );
}

export const actions = {
  updateSettings(patch: Partial<Settings>) {
    const s = readState();
    commit({ ...s, settings: { ...s.settings, ...patch } });
  },

  newChat(): string {
    const s = readState();
    const chat = createChat();
    commit({ ...s, chats: [chat, ...s.chats], activeChatId: chat.id });
    return chat.id;
  },

  selectChat(id: string) {
    const s = readState();
    commit({
      ...s,
      activeChatId: id,
      chats: s.chats.map((c) => (c.id === id && c.unread ? { ...c, unread: 0 } : c)),
    });
  },

  setAutopilot(chatId: string, on: boolean) {
    updateChatById(chatId, (c) => ({ ...c, autopilot: on && c.source.kind === ChatSourceKind.Discord }));
  },

  markRead(chatId: string) {
    updateChatById(chatId, (c) => (c.unread ? { ...c, unread: 0 } : c));
  },

  deleteChat(id: string) {
    const s = readState();
    const chats = s.chats.filter((c) => c.id !== id);
    if (!chats.length) chats.push(createChat());
    const activeChatId = s.activeChatId === id ? chats[0].id : s.activeChatId;
    commit({ ...s, chats, activeChatId });
  },

  updateChat(id: string, patch: Partial<Pick<Chat, "name" | "notes">>) {
    updateChatById(id, (c) => ({ ...c, ...patch }));
  },

  /** Returns false if it couldn't be saved to storage (it still shows until reload). */
  addMessage(chatId: string, from: Speaker, text: string, images: ImageRef[] = []): boolean {
    const message: Message = { id: newId(), from, text, images, links: [], reactions: [], at: Date.now() };
    return updateChatById(chatId, (c) => ({ ...c, messages: capped([...c.messages, message]) }));
  },

  deleteMessage(chatId: string, messageId: string) {
    updateChatById(chatId, (c) => ({
      ...c,
      messages: c.messages.filter((m) => m.id !== messageId),
    }));
  },

  clearChats() {
    const s = readState();
    const chat = createChat();
    commit({ ...s, chats: [chat], activeChatId: chat.id });
  },

  /** Adds an account, or refreshes the token of one that's already connected. */
  connectDiscord(connection: DiscordConnection) {
    const s = readState();
    const exists = s.discordAccounts.some((a) => a.me.id === connection.me.id);
    const discordAccounts = exists
      ? s.discordAccounts.map((a) => (a.me.id === connection.me.id ? connection : a))
      : [...s.discordAccounts, connection];
    commit({ ...s, discordAccounts });
  },

  /** Removes an account. Its chats stay (read-only) with autopilot turned off. */
  disconnectDiscord(accountId: string) {
    const s = readState();
    const chats = s.chats.map((c) => (c.autopilot && chatAccountId(s, c) === accountId ? { ...c, autopilot: false } : c));
    // Pin older chats to their account first, so removing it doesn't hand them to another one.
    const pinned = chats.map((c) =>
      c.source.kind === ChatSourceKind.Discord && !c.source.accountId
        ? { ...c, source: { ...c.source, accountId: chatAccountId(s, c) } }
        : c,
    );
    commit({ ...s, chats: pinned, discordAccounts: s.discordAccounts.filter((a) => a.me.id !== accountId) });
  },

  /** Creates a chat from a Discord DM and makes it active. */
  importDiscordChat(accountId: string, dm: DiscordDm, history: ImportedMessage[], pins: Pin[]): string {
    const s = readState();
    const chat: Chat = {
      id: newId(),
      name: dm.user.displayName.slice(0, LIMITS.name),
      notes: "",
      // Start below the limit so the first new messages don't immediately trim a chunk.
      messages: history.slice(-(LIMITS.messages - LIMITS.messageTrimChunk)).map(fromImported),
      createdAt: Date.now(),
      unread: 0,
      autopilot: false,
      pins: pins.slice(0, LIMITS.pins),
      source: {
        kind: ChatSourceKind.Discord,
        accountId,
        channelId: dm.channelId,
        userId: dm.user.id,
        username: dm.user.username,
        avatarUrl: dm.user.avatarUrl,
      },
    };
    commit({ ...s, chats: [chat, ...s.chats], activeChatId: chat.id });
    return chat.id;
  },

  /**
   * Applies one live message to the chat linked to `channelId`. Returns the chat id and
   * whether it was new, or null when no imported chat matches the channel.
   */
  applyLiveMessage(
    accountId: string,
    channelId: string,
    message: ImportedMessage,
    opts: { countUnread: boolean },
  ): { chatId: string; added: boolean } | null {
    const chat = findDiscordChat(readState(), accountId, channelId);
    if (!chat) return null;
    if (chat.messages.some((m) => m.externalId === message.externalId)) {
      return { chatId: chat.id, added: false };
    }
    updateChatById(chat.id, (c) => ({
      ...c,
      messages: capped([...c.messages, fromImported(message)]),
      unread: opts.countUnread ? c.unread + unreadIn([message]) : c.unread,
    }));
    return { chatId: chat.id, added: true };
  },

  /** Applies an edit from Discord. Fields left out (e.g. a preview-only update) stay as they were. */
  editLiveMessage(
    accountId: string,
    channelId: string,
    externalId: string,
    patch: { text?: string; images?: ImageRef[]; links?: LinkPreview[]; edited?: boolean; call?: CallEvent },
  ) {
    const chat = findDiscordChat(readState(), accountId, channelId);
    if (!chat) return;
    updateChatById(chat.id, (c) => ({
      ...c,
      messages: c.messages.map((m) => {
        if (m.externalId !== externalId) return m;
        if (m.event) {
          // Only a call changes after the fact (when it ends).
          return patch.call && m.event.kind === patch.call.kind ? { ...m, event: patch.call } : m;
        }
        const next = {
          ...m,
          text: patch.text ?? m.text,
          images: patch.images ?? m.images,
          links: patch.links ?? m.links,
          ...(patch.edited ? { edited: true } : {}),
        };
        return next.text || next.images.length ? next : m;
      }),
    }));
  },

  updateReactions(accountId: string, channelId: string, externalId: string, change: ReactionChange) {
    const chat = findDiscordChat(readState(), accountId, channelId);
    if (!chat?.messages.some((m) => m.externalId === externalId)) return;
    updateChatById(chat.id, (c) => ({
      ...c,
      messages: c.messages.map((m) =>
        m.externalId === externalId ? { ...m, reactions: applyReactionChange(m.reactions, change) } : m,
      ),
    }));
  },

  setPins(chatId: string, pins: Pin[]) {
    updateChatById(chatId, (c) => ({ ...c, pins: pins.slice(0, LIMITS.pins) }));
  },

  deleteLiveMessage(accountId: string, channelId: string, externalId: string) {
    const chat = findDiscordChat(readState(), accountId, channelId);
    if (!chat) return;
    updateChatById(chat.id, (c) => ({
      ...c,
      messages: c.messages.filter((m) => m.externalId !== externalId),
    }));
  },

  /** Appends synced messages, skipping any already present. Returns the ones that were new. */
  appendImported(
    chatId: string,
    incoming: ImportedMessage[],
    opts: { countUnread: boolean } = { countUnread: false },
  ): ImportedMessage[] {
    let added: ImportedMessage[] = [];
    updateChatById(chatId, (c) => {
      const known = new Set(c.messages.map((m) => m.externalId).filter(Boolean));
      added = incoming.filter((m) => !known.has(m.externalId));
      if (!added.length) return c;
      const fromHer = opts.countUnread ? unreadIn(added) : 0;
      return { ...c, messages: capped([...c.messages, ...added.map(fromImported)]), unread: c.unread + fromHer };
    });
    return added;
  },
};
