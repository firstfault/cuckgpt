import "server-only";
import { z } from "zod";
import {
  RawMessageSchema,
  compareSnowflakes,
  toImportedMessage,
  toPin,
  type DiscordDm,
  type DiscordProfile,
  type ImportedMessage,
  type RawMessage,
} from "@/lib/discord";
import { LIMITS, type Pin } from "@/lib/schema";
import type { LoadedImage } from "./images";

const EXTENSION: Record<LoadedImage["mediaType"], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
};

const API = "https://discord.com/api/v10";
const CDN = "https://cdn.discordapp.com";
const PAGE_SIZE = 100;
const MAX_RATE_LIMIT_WAIT_MS = 5000;

enum ChannelType {
  DirectMessage = 1,
}

/* ---------- External payload schemas (only the fields we use) ---------- */

const RawUser = z.object({
  id: z.string(),
  username: z.string(),
  global_name: z.string().nullish(),
  avatar: z.string().nullish(),
});
type RawUser = z.infer<typeof RawUser>;

const RawChannel = z.object({
  id: z.string(),
  type: z.number(),
  last_message_id: z.string().nullish(),
  recipients: z.array(RawUser).default([]),
});

const RateLimitBody = z.object({ retry_after: z.number() });

const PinsPage = z.object({
  items: z.array(z.object({ pinned_at: z.string(), message: RawMessageSchema })),
  has_more: z.boolean(),
});
const PINS_PAGE_SIZE = 50;

/* ---------- Errors ---------- */

export enum DiscordFailure {
  Unauthorized = "unauthorized",
  Forbidden = "forbidden",
  NotFound = "not_found",
  RateLimited = "rate_limited",
  Upstream = "upstream",
}

export class DiscordError extends Error {
  constructor(
    readonly kind: DiscordFailure,
    message: string,
  ) {
    super(message);
  }
}

/* ---------- Mapping ---------- */

function avatarUrl(user: RawUser): string {
  if (user.avatar) return `${CDN}/avatars/${user.id}/${user.avatar}.png?size=64`;
  const index = Number((BigInt(user.id) >> BigInt(22)) % BigInt(6));
  return `${CDN}/embed/avatars/${index}.png`;
}

function toProfile(user: RawUser): DiscordProfile {
  return {
    id: user.id,
    username: user.username,
    displayName: user.global_name || user.username,
    avatarUrl: avatarUrl(user),
  };
}

const bySnowflake = (a: { id: string }, b: { id: string }) => compareSnowflakes(a.id, b.id);

/* ---------- Client ---------- */

type RequestInit = { method?: "GET" | "POST"; body?: unknown; form?: FormData };

export class DiscordClient {
  constructor(private readonly token: string) {}

  private async request(path: string, init: RequestInit = {}, retried = false): Promise<unknown> {
    const json = init.body !== undefined;
    const res = await fetch(`${API}${path}`, {
      method: init.method ?? "GET",
      // A FormData body sets its own multipart Content-Type (with boundary).
      headers: { Authorization: this.token, ...(json ? { "Content-Type": "application/json" } : {}) },
      body: init.form ?? (json ? JSON.stringify(init.body) : undefined),
      cache: "no-store",
    });

    if (res.status === 429 && !retried) {
      const body = RateLimitBody.safeParse(await res.json().catch(() => null));
      const waitMs = body.success ? body.data.retry_after * 1000 : 1000;
      if (waitMs <= MAX_RATE_LIMIT_WAIT_MS) {
        await new Promise((r) => setTimeout(r, waitMs));
        return this.request(path, init, true);
      }
    }
    if (res.status === 429) {
      throw new DiscordError(DiscordFailure.RateLimited, "Discord is rate limiting you. Wait a minute.");
    }
    if (res.status === 401) {
      throw new DiscordError(DiscordFailure.Unauthorized, "Discord rejected the token.");
    }
    if (res.status === 403) {
      throw new DiscordError(DiscordFailure.Forbidden, "Discord won't let you message this person.");
    }
    if (res.status === 404) {
      throw new DiscordError(DiscordFailure.NotFound, "That conversation no longer exists.");
    }
    if (!res.ok) {
      throw new DiscordError(DiscordFailure.Upstream, `Discord returned ${res.status}.`);
    }
    return res.status === 204 ? null : res.json();
  }

  private async get<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const parsed = schema.safeParse(await this.request(path, init));
    if (!parsed.success) {
      throw new DiscordError(DiscordFailure.Upstream, "Discord sent something unexpected.");
    }
    return parsed.data;
  }

  async me(): Promise<DiscordProfile> {
    return toProfile(await this.get("/users/@me", RawUser));
  }

  async directMessages(): Promise<DiscordDm[]> {
    const channels = await this.get("/users/@me/channels", z.array(RawChannel));
    return channels
      .filter((c) => c.type === ChannelType.DirectMessage && c.recipients.length === 1)
      .map((c) => ({
        channelId: c.id,
        user: toProfile(c.recipients[0]),
        lastMessageId: c.last_message_id ?? null,
      }))
      .sort((a, b) => compareSnowflakes(b.lastMessageId ?? "0", a.lastMessageId ?? "0"));
  }

  /**
   * With `after`, returns everything newer than that message (oldest first).
   * Without it, returns the most recent history. Both are capped at the chat size limit.
   */
  async history(channelId: string, opts: { after?: string } = {}): Promise<ImportedMessage[]> {
    const [me, raw] = await Promise.all([
      this.get("/users/@me", RawUser),
      opts.after ? this.pageForward(channelId, opts.after) : this.pageBackward(channelId),
    ]);

    return raw
      .sort(bySnowflake)
      .map((m) => toImportedMessage(m, me.id))
      .filter((m): m is ImportedMessage => m !== null)
      .slice(-LIMITS.messages);
  }

  /** Pinned messages, most recently pinned first. */
  async pins(channelId: string): Promise<Pin[]> {
    const [me, raw] = await Promise.all([this.get("/users/@me", RawUser), this.pinnedMessages(channelId)]);
    return raw.slice(0, LIMITS.pins).map((m) => toPin(m, me.id));
  }

  private async pinnedMessages(channelId: string): Promise<RawMessage[]> {
    const out: RawMessage[] = [];
    let before: string | undefined;
    while (out.length < LIMITS.pins) {
      const query = new URLSearchParams({ limit: String(PINS_PAGE_SIZE) });
      if (before) query.set("before", before);
      const page = await this.get(`/channels/${channelId}/messages/pins?${query}`, PinsPage);
      out.push(...page.items.map((item) => item.message));
      if (!page.has_more || !page.items.length) break;
      before = page.items[page.items.length - 1].pinned_at;
    }
    return out;
  }

  /** Sends text and/or images (already decoded) as one message. */
  async sendMessage(channelId: string, content: string, images: LoadedImage[] = []): Promise<ImportedMessage> {
    const path = `/channels/${channelId}/messages`;
    let init: RequestInit;
    if (images.length) {
      const form = new FormData();
      const files = images.map((image, i) => ({ id: i, filename: `photo-${i + 1}.${EXTENSION[image.mediaType]}` }));
      form.set("payload_json", JSON.stringify({ content, attachments: files }));
      images.forEach((image, i) => {
        form.set(`files[${i}]`, new Blob([image.bytes], { type: image.mediaType }), files[i].filename);
      });
      init = { method: "POST", form };
    } else {
      init = { method: "POST", body: { content } };
    }
    const raw = await this.get(path, RawMessageSchema, init);
    const message = toImportedMessage(raw, raw.author.id);
    if (!message) throw new DiscordError(DiscordFailure.Upstream, "Discord sent something unexpected.");
    return message;
  }

  /** Shows "typing…" to the other person for ~10 seconds or until a message is sent. */
  async startTyping(channelId: string): Promise<void> {
    await this.request(`/channels/${channelId}/typing`, { method: "POST" });
  }

  private async pageBackward(channelId: string): Promise<RawMessage[]> {
    const out: RawMessage[] = [];
    let before: string | undefined;
    while (out.length < LIMITS.messages) {
      const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (before) query.set("before", before);
      const page = await this.get(`/channels/${channelId}/messages?${query}`, z.array(RawMessageSchema));
      out.push(...page);
      if (page.length < PAGE_SIZE) break;
      before = page.reduce((oldest, m) => (bySnowflake(m, oldest) < 0 ? m : oldest)).id;
    }
    return out;
  }

  private async pageForward(channelId: string, after: string): Promise<RawMessage[]> {
    const out: RawMessage[] = [];
    let cursor = after;
    while (out.length < LIMITS.messages) {
      const query = new URLSearchParams({ limit: String(PAGE_SIZE), after: cursor });
      const page = await this.get(`/channels/${channelId}/messages?${query}`, z.array(RawMessageSchema));
      out.push(...page);
      if (page.length < PAGE_SIZE) break;
      cursor = page.reduce((newest, m) => (bySnowflake(m, newest) > 0 ? m : newest)).id;
    }
    return out;
  }
}
