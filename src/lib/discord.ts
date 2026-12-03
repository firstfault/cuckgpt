import { z } from "zod";
import {
  ImageRefSchema,
  LIMITS,
  LinkPreviewSchema,
  ReplyRefSchema,
  Speaker,
  type ImageRef,
  type LinkPreview,
  type ReplyRef,
} from "./schema";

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
  links: z.array(LinkPreviewSchema).default([]),
  at: z.number(),
  replyTo: ReplyRefSchema.optional(),
  forwarded: z.boolean().optional(),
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

const RawEmbedMedia = z.object({
  url: z.string().optional(),
  /** Discord's own copy of the image; the server may only load images from Discord hosts. */
  proxy_url: z.string().optional(),
  width: z.number().nullish(),
  height: z.number().nullish(),
});

/** Discord's unfurled preview of a link (or a bot's rich embed). */
export const RawEmbedSchema = z.object({
  type: z.string().optional(),
  url: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  provider: z.object({ name: z.string().optional() }).nullish(),
  author: z.object({ name: z.string().optional() }).nullish(),
  image: RawEmbedMedia.nullish(),
  thumbnail: RawEmbedMedia.nullish(),
});
type RawEmbed = z.infer<typeof RawEmbedSchema>;

function clip(text: string | undefined, max: number): string | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function messageLinks(m: { embeds: RawEmbed[] }): LinkPreview[] {
  return m.embeds
    .filter((e) => e.url || e.title)
    .slice(0, LIMITS.linksPerMessage)
    .map((e) => {
      const media = e.image ?? e.thumbnail;
      const src = media?.proxy_url ?? media?.url;
      const link: LinkPreview = { url: e.url ?? "" };
      const title = clip(e.title, LIMITS.linkTitle);
      const description = clip(e.description, LIMITS.linkDescription);
      const site = clip(e.provider?.name ?? e.author?.name, LIMITS.linkTitle);
      if (title) link.title = title;
      if (description) link.description = description;
      if (site) link.site = site;
      if (src) {
        link.image = {
          src,
          ...(media?.width ? { width: media.width } : {}),
          ...(media?.height ? { height: media.height } : {}),
        };
      }
      return link;
    });
}

/** Discord `message_reference.type`: a reply quotes a message, a forward copies one in. */
enum MessageReferenceType {
  Default = 0,
  Forward = 1,
}

const RawBodyFields = {
  content: z.string().default(""),
  attachments: z.array(RawAttachmentSchema).default([]),
  sticker_items: z.array(RawStickerSchema).default([]),
  embeds: z.array(RawEmbedSchema).default([]),
};

export const RawMessageSchema = z.object({
  id: z.string(),
  type: z.number(),
  timestamp: z.string(),
  author: z.object({ id: z.string() }),
  ...RawBodyFields,
  message_reference: z
    .object({ type: z.number().optional(), message_id: z.string().optional() })
    .nullish(),
  /** The quoted message of a reply; null when it was deleted. */
  referenced_message: z
    .object({ id: z.string(), author: z.object({ id: z.string() }), ...RawBodyFields })
    .nullish(),
  /** A forward's copied content (no author: it's a snapshot of someone else's message). */
  message_snapshots: z.array(z.object({ message: z.object(RawBodyFields) })).nullish(),
});
export type RawMessage = z.infer<typeof RawMessageSchema>;

type MessageBody = Pick<RawMessage, "content" | "attachments" | "sticker_items" | "embeds">;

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

function preview(body: MessageBody): string {
  const text = messageText(body) || (messageImages(body).length ? "[photo]" : "");
  return text.length > LIMITS.replyPreview ? `${text.slice(0, LIMITS.replyPreview - 1)}…` : text;
}

function replyRef(raw: RawMessage, meId: string): ReplyRef | undefined {
  const ref = raw.message_reference;
  const isReply = ref?.message_id && (ref.type ?? MessageReferenceType.Default) === MessageReferenceType.Default;
  if (!isReply) return undefined;
  const quoted = raw.referenced_message;
  if (!quoted) return { externalId: ref.message_id!, text: "[deleted message]" };
  return { externalId: quoted.id, from: quoted.author.id === meId ? "me" : "them", text: preview(quoted) };
}

/** A forward's own body is empty; what was forwarded lives in its snapshot. */
function forwardedBody(raw: RawMessage): MessageBody | undefined {
  if (raw.message_reference?.type !== MessageReferenceType.Forward) return undefined;
  return raw.message_snapshots?.[0]?.message;
}

/** Maps a raw Discord message to a chat message, or null if it isn't something a person wrote. */
export function toImportedMessage(raw: RawMessage, meId: string): ImportedMessage | null {
  if (!CONVERSATIONAL_MESSAGE_TYPES.has(raw.type)) return null;
  const forwarded = forwardedBody(raw);
  const body: MessageBody = forwarded
    ? {
        content: [raw.content, forwarded.content].filter((c) => c.trim()).join("\n"),
        attachments: [...raw.attachments, ...forwarded.attachments],
        sticker_items: [...raw.sticker_items, ...forwarded.sticker_items],
        embeds: [...raw.embeds, ...forwarded.embeds],
      }
    : raw;
  const text = messageText(body);
  const images = messageImages(body);
  if (!text && !images.length) return null;

  const replyTo = replyRef(raw, meId);
  return {
    externalId: raw.id,
    from: raw.author.id === meId ? "me" : "them",
    text,
    images,
    links: messageLinks(body),
    at: Date.parse(raw.timestamp),
    ...(replyTo ? { replyTo } : {}),
    ...(forwarded ? { forwarded: true } : {}),
  };
}

export function compareSnowflakes(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
