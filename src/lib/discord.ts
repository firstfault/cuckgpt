import { z } from "zod";
import {
  ChatEventKind,
  ChatEventSchema,
  ImageRefSchema,
  LIMITS,
  LinkPreviewSchema,
  PinSchema,
  ReactionSchema,
  ReplyRefSchema,
  Speaker,
  type CallEvent,
  type ImageRef,
  type LinkPreview,
  type Pin,
  type Reaction,
  type ReplyRef,
} from "./schema";
import { isGifEmbed } from "./gifs";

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
  edited: z.boolean().optional(),
  reactions: z.array(ReactionSchema).default([]),
  event: ChatEventSchema.optional(),
});
export type ImportedMessage = z.infer<typeof ImportedMessageSchema>;

export const DiscordHistorySchema = z.object({ messages: z.array(ImportedMessageSchema) });

export const DiscordPinsSchema = z.object({ pins: z.array(PinSchema) });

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

/** The Discord message types that show up in a DM and mean something here. Others are skipped. */
enum MessageType {
  Default = 0,
  Call = 3,
  ChannelPinnedMessage = 6,
  Reply = 19,
}

export const RawAttachmentSchema = z.object({
  filename: z.string(),
  url: z.string().optional(),
  content_type: z.string().nullish(),
  width: z.number().nullish(),
  height: z.number().nullish(),
  /** Set on voice messages. */
  duration_secs: z.number().nullish(),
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

export const RawPollSchema = z.object({
  question: z.object({ text: z.string().nullish() }),
  answers: z.array(z.object({ poll_media: z.object({ text: z.string().nullish() }) })).default([]),
});

export const RawCallSchema = z.object({
  participants: z.array(z.string()).default([]),
  ended_timestamp: z.string().nullish(),
});

export const RawEmojiSchema = z.object({ id: z.string().nullish(), name: z.string().nullish() });

const RawReactionSchema = z.object({
  count: z.number(),
  /** Normal and super (burst) reactions; each of us can have one of each per emoji. */
  count_details: z.object({ normal: z.number(), burst: z.number() }).nullish(),
  me: z.boolean().default(false),
  me_burst: z.boolean().default(false),
  emoji: RawEmojiSchema,
});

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
      if (isGifEmbed(e.type, e.url)) link.gif = true;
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
  poll: RawPollSchema.nullish(),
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
  call: RawCallSchema.nullish(),
  reactions: z.array(RawReactionSchema).nullish(),
  edited_timestamp: z.string().nullish(),
});
export type RawMessage = z.infer<typeof RawMessageSchema>;

type MessageBody = Pick<RawMessage, "content" | "attachments" | "sticker_items" | "embeds" | "poll">;

/** e.g. "0:07", "1:32". */
function clockDuration(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A non-image attachment as text: voice messages, videos and files read differently. */
function describeAttachment(a: RawAttachment): string {
  const type = a.content_type ?? "";
  if (a.duration_secs != null) return `[voice message, ${clockDuration(a.duration_secs)}]`;
  if (type.startsWith("video/")) return `[video: ${a.filename}]`;
  if (type.startsWith("audio/")) return `[audio: ${a.filename}]`;
  return `[file: ${a.filename}]`;
}

function describePoll(poll: z.infer<typeof RawPollSchema>): string {
  const answers = poll.answers.map((a) => a.poll_media.text?.trim()).filter(Boolean);
  const question = poll.question.text?.trim() || "untitled";
  return `[poll: ${JSON.stringify(question)}${answers.length ? `, options: ${answers.join(" / ")}` : ""}]`;
}

/** Text of a message; viewable image attachments are excluded (see `messageImages`). */
export function messageText(m: MessageBody): string {
  const parts = [m.content.trim()];
  for (const a of m.attachments) if (!isViewableImage(a)) parts.push(describeAttachment(a));
  for (const s of m.sticker_items) parts.push(`[sticker: ${s.name}]`);
  if (m.poll) parts.push(describePoll(m.poll));
  return parts.filter(Boolean).join("\n").slice(0, LIMITS.messageText);
}

function speaker(userId: string, meId: string): Speaker {
  return userId === meId ? "me" : "them";
}

export function callEvent(call: z.infer<typeof RawCallSchema> | null | undefined, meId: string): CallEvent {
  const joined = new Set((call?.participants ?? []).map((id) => speaker(id, meId)));
  const ended = call?.ended_timestamp ? Date.parse(call.ended_timestamp) : NaN;
  return {
    kind: ChatEventKind.Call,
    ...(Number.isFinite(ended) ? { endedAt: ended } : {}),
    joined: [...joined],
  };
}

/** A custom emoji has no unicode form, so it's shown by name. */
export function emojiLabel(emoji: z.infer<typeof RawEmojiSchema>): string | null {
  if (!emoji.name) return null;
  return (emoji.id ? `:${emoji.name}:` : emoji.name).slice(0, LIMITS.emoji);
}

/** In a DM, a reaction's count minus mine is hers. */
export function messageReactions(reactions: z.infer<typeof RawReactionSchema>[] | null | undefined): Reaction[] {
  return (reactions ?? []).slice(0, LIMITS.reactionsPerMessage).flatMap((r) => {
    const emoji = emojiLabel(r.emoji);
    if (!emoji) return [];
    const normal = r.count_details?.normal ?? r.count;
    const burst = r.count_details?.burst ?? 0;
    const theirs = normal - (r.me ? 1 : 0) + Math.max(0, burst - (r.me_burst ? 1 : 0));
    const by: Speaker[] = [];
    if (r.me || r.me_burst) by.push("me");
    if (theirs > 0) by.push("them");
    return by.length ? [{ emoji, by }] : [];
  });
}

export enum ReactionChangeKind {
  Add = "add",
  Remove = "remove",
  /** Without `emoji`, every reaction on the message is gone. */
  Clear = "clear",
}

export type ReactionChange =
  | { kind: ReactionChangeKind.Add | ReactionChangeKind.Remove; emoji: string; by: Speaker }
  | { kind: ReactionChangeKind.Clear; emoji?: string };

export function applyReactionChange(reactions: Reaction[], change: ReactionChange): Reaction[] {
  if (change.kind === ReactionChangeKind.Clear) {
    return change.emoji === undefined ? [] : reactions.filter((r) => r.emoji !== change.emoji);
  }
  const existing = reactions.find((r) => r.emoji === change.emoji);
  if (change.kind === ReactionChangeKind.Add) {
    if (!existing) {
      return reactions.length >= LIMITS.reactionsPerMessage
        ? reactions
        : [...reactions, { emoji: change.emoji, by: [change.by] }];
    }
    if (existing.by.includes(change.by)) return reactions;
    return reactions.map((r) => (r === existing ? { ...r, by: [...r.by, change.by] } : r));
  }
  if (!existing) return reactions;
  const by = existing.by.filter((s) => s !== change.by);
  return by.length ? reactions.map((r) => (r === existing ? { ...r, by } : r)) : reactions.filter((r) => r !== existing);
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
  return { externalId: quoted.id, from: speaker(quoted.author.id, meId), text: preview(quoted) };
}

/** A forward's own body is empty; what was forwarded lives in its snapshot. */
function forwardedBody(raw: RawMessage): MessageBody | undefined {
  if (raw.message_reference?.type !== MessageReferenceType.Forward) return undefined;
  return raw.message_snapshots?.[0]?.message;
}

/** Maps a raw Discord message to a chat message or event, or null for anything else. */
export function toImportedMessage(raw: RawMessage, meId: string): ImportedMessage | null {
  switch (raw.type) {
    case MessageType.Default:
    case MessageType.Reply:
      return toTextMessage(raw, meId);
    case MessageType.Call:
      return eventMessage(raw, meId, callEvent(raw.call, meId));
    case MessageType.ChannelPinnedMessage:
      return eventMessage(raw, meId, {
        kind: ChatEventKind.Pin,
        ...(raw.message_reference?.message_id ? { messageId: raw.message_reference.message_id } : {}),
      });
    default:
      return null;
  }
}

function eventMessage(raw: RawMessage, meId: string, event: NonNullable<ImportedMessage["event"]>): ImportedMessage {
  return {
    externalId: raw.id,
    from: speaker(raw.author.id, meId),
    text: "",
    images: [],
    links: [],
    reactions: [],
    at: Date.parse(raw.timestamp),
    event,
  };
}

/** A pinned message as kept in the chat's pin list. */
export function toPin(raw: RawMessage, meId: string): Pin {
  return {
    externalId: raw.id,
    from: speaker(raw.author.id, meId),
    text: preview(forwardedBody(raw) ?? raw) || "[message]",
    at: Date.parse(raw.timestamp),
  };
}

function toTextMessage(raw: RawMessage, meId: string): ImportedMessage | null {
  const forwarded = forwardedBody(raw);
  const body: MessageBody = forwarded
    ? {
        content: [raw.content, forwarded.content].filter((c) => c.trim()).join("\n"),
        attachments: [...raw.attachments, ...forwarded.attachments],
        sticker_items: [...raw.sticker_items, ...forwarded.sticker_items],
        embeds: [...raw.embeds, ...forwarded.embeds],
        poll: raw.poll ?? forwarded.poll,
      }
    : raw;
  const text = messageText(body);
  const images = messageImages(body);
  if (!text && !images.length) return null;

  const replyTo = replyRef(raw, meId);
  return {
    externalId: raw.id,
    from: speaker(raw.author.id, meId),
    text,
    images,
    links: messageLinks(body),
    reactions: messageReactions(raw.reactions),
    at: Date.parse(raw.timestamp),
    ...(replyTo ? { replyTo } : {}),
    ...(forwarded ? { forwarded: true } : {}),
    ...(raw.edited_timestamp ? { edited: true } : {}),
  };
}

export function compareSnowflakes(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
