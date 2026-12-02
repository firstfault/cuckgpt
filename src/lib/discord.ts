import { z } from "zod";
import { ImageRefSchema, LIMITS, Speaker, type ImageRef } from "./schema";

/**
 * Discord types shared by the browser and the server: the /api/discord/* contract,
 * and the raw-message mapping used by both REST history and the live gateway.
 */

export const DISCORD_TOKEN_HEADER = "x-discord-token";

export const DiscordProfileSchema = z.object({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.string(),
});
export type DiscordProfile = z.infer<typeof DiscordProfileSchema>;

export const DiscordDmSchema = z.object({
  channelId: z.string(),
  user: DiscordProfileSchema,
  lastMessageId: z.string().nullable(),
});
export type DiscordDm = z.infer<typeof DiscordDmSchema>;

export const DiscordDmListSchema = z.object({ dms: z.array(DiscordDmSchema) });

export const ImportedMessageSchema = z.object({
  externalId: z.string(),
  from: Speaker,
  text: z.string(),
  images: z.array(ImageRefSchema),
  at: z.number(),
});
export type ImportedMessage = z.infer<typeof ImportedMessageSchema>;

export const DiscordHistorySchema = z.object({ messages: z.array(ImportedMessageSchema) });

export const DiscordMeSchema = z.object({ me: DiscordProfileSchema });

/** Images to upload are sent as data URLs (already downscaled in the browser). */
export const SendMessageRequestSchema = z
  .object({
    content: z.string().trim().max(LIMITS.discordMessage),
    images: z.array(z.string().startsWith("data:image/")).max(LIMITS.imagesPerMessage).default([]),
  })
  .refine((m) => m.content.length > 0 || m.images.length > 0, { message: "Message is empty." });

export const SentMessageSchema = z.object({ message: ImportedMessageSchema });

/* ---------- Raw Discord message payloads ---------- */

/** Message types that carry something a person wrote. Calls, pins, joins etc. are skipped. */
const CONVERSATIONAL_MESSAGE_TYPES = new Set([0, 19]); // DEFAULT, REPLY

export const RawAttachmentSchema = z.object({
  filename: z.string(),
  url: z.string().optional(),
  content_type: z.string().nullish(),
  width: z.number().nullish(),
  height: z.number().nullish(),
});
type RawAttachment = z.infer<typeof RawAttachmentSchema>;

/** Image formats Claude can read; anything else stays a text placeholder. */
export const VISION_MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
export type VisionMediaType = (typeof VISION_MEDIA_TYPES)[number];

export function isVisionMediaType(type: string | null | undefined): type is VisionMediaType {
  const base = (type ?? "").split(";")[0].trim();
  return (VISION_MEDIA_TYPES as readonly string[]).includes(base);
}

function isViewableImage(a: RawAttachment): a is RawAttachment & { url: string } {
  return Boolean(a.url) && isVisionMediaType(a.content_type);
}

export const RawStickerSchema = z.object({ name: z.string() });

export const RawMessageSchema = z.object({
  id: z.string(),
  type: z.number(),
  content: z.string(),
  timestamp: z.string(),
  author: z.object({ id: z.string() }),
  attachments: z.array(RawAttachmentSchema).default([]),
  sticker_items: z.array(RawStickerSchema).default([]),
});
export type RawMessage = z.infer<typeof RawMessageSchema>;

type MessageBody = Pick<RawMessage, "content" | "attachments" | "sticker_items">;

/** Text of a message; viewable image attachments are excluded (see `messageImages`). */
export function messageText(m: MessageBody): string {
  const parts = [m.content.trim()];
  for (const a of m.attachments) if (!isViewableImage(a)) parts.push(`[attachment: ${a.filename}]`);
  for (const s of m.sticker_items) parts.push(`[sticker: ${s.name}]`);
  return parts.filter(Boolean).join("\n").slice(0, LIMITS.messageText);
}

export function messageImages(m: Pick<RawMessage, "attachments">): ImageRef[] {
  return m.attachments
    .filter(isViewableImage)
    .slice(0, LIMITS.imagesPerMessage)
    .map((a) => ({
      src: a.url,
      name: a.filename,
      ...(a.width ? { width: a.width } : {}),
      ...(a.height ? { height: a.height } : {}),
    }));
}

/** Maps a raw Discord message to a chat message, or null if it isn't something a person wrote. */
export function toImportedMessage(raw: RawMessage, meId: string): ImportedMessage | null {
  if (!CONVERSATIONAL_MESSAGE_TYPES.has(raw.type)) return null;
  const text = messageText(raw);
  const images = messageImages(raw);
  if (!text && !images.length) return null;
  return {
    externalId: raw.id,
    from: raw.author.id === meId ? "me" : "them",
    text,
    images,
    at: Date.parse(raw.timestamp),
  };
}

export function compareSnowflakes(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
