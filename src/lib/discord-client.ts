import { z } from "zod";
import {
  DISCORD_TOKEN_HEADER,
  DiscordDmListSchema,
  DiscordHistorySchema,
  DiscordMeSchema,
  DiscordPinsSchema,
  SendMessageRequestSchema,
  SentMessageSchema,
  type DiscordDm,
  type DiscordProfile,
  type ImportedMessage,
} from "./discord";
import { ErrorResponseSchema, type Pin } from "./schema";

type CallInit = { signal?: AbortSignal; body?: unknown };

async function call<T>(path: string, token: string, schema: z.ZodType<T>, init: CallInit = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.body !== undefined ? "POST" : "GET",
    headers: {
      [DISCORD_TOKEN_HEADER]: token,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = ErrorResponseSchema.safeParse(json);
    throw new Error(err.success ? err.data.error : `Discord request failed (${res.status}).`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new Error("Unexpected response from the server.");
  return parsed.data;
}

export const discordApi = {
  async me(token: string): Promise<DiscordProfile> {
    return (await call("/api/discord/me", token, DiscordMeSchema)).me;
  },

  async dms(token: string, signal?: AbortSignal): Promise<DiscordDm[]> {
    return (await call("/api/discord/dms", token, DiscordDmListSchema, { signal })).dms;
  },

  async history(token: string, channelId: string, after?: string): Promise<ImportedMessage[]> {
    const query = after ? `?${new URLSearchParams({ after })}` : "";
    return (await call(`${dmPath(channelId)}/messages${query}`, token, DiscordHistorySchema)).messages;
  },

  async pins(token: string, channelId: string): Promise<Pin[]> {
    return (await call(`${dmPath(channelId)}/pins`, token, DiscordPinsSchema)).pins;
  },

  async send(
    token: string,
    channelId: string,
    message: z.input<typeof SendMessageRequestSchema>,
  ): Promise<ImportedMessage> {
    const path = `${dmPath(channelId)}/messages`;
    return (await call(path, token, SentMessageSchema, { body: message })).message;
  },

  async startTyping(token: string, channelId: string): Promise<void> {
    await call(`${dmPath(channelId)}/typing`, token, OkSchema, { body: {} });
  },
};

const OkSchema = z.object({ ok: z.literal(true) });

function dmPath(channelId: string): string {
  return `/api/discord/dms/${encodeURIComponent(channelId)}`;
}
