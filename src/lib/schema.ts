import { z } from "zod";
import { Effort, ModelId } from "./models";

export const Speaker = z.enum(["them", "me"]);
export type Speaker = z.infer<typeof Speaker>;

export const Casing = z.enum(["lowercase", "natural"]);
export type Casing = z.infer<typeof Casing>;

export const EmojiLevel = z.enum(["none", "light", "heavy"]);
export type EmojiLevel = z.infer<typeof EmojiLevel>;

export const ReplyLength = z.enum(["short", "match", "long"]);
export type ReplyLength = z.infer<typeof ReplyLength>;

export const LIMITS = {
  name: 60,
  notes: 4000,
  voicePrompt: 20000,
  exampleText: 2000,
  examples: 50,
  messageText: 4000,
  /** Length kept of the message a reply quotes. */
  replyPreview: 300,
  linksPerMessage: 4,
  reactionsPerMessage: 20,
  emoji: 64,
  /** Discord's pin limit per channel. */
  pins: 250,
  /** Pinned messages shown to the model (newest first). */
  promptPins: 50,
  timeZone: 64,
  noReplyReason: 200,
  /** GIFs offered to the model, most recently used first. */
  gifLibrary: 15,
  /** No GIF is offered while one of my last this-many texts had one. */
  gifCooldownTexts: 12,
  /** ...or while my last GIF is more recent than this. */
  gifCooldownMinutes: 30,
  linkTitle: 200,
  linkDescription: 500,
  imagesPerMessage: 10,
  /** Only the newest this-many photos in a chat are shown to the model; older ones become text. */
  promptImages: 8,
  /** The photo window moves this many photos at a time (see `messages`/`messageTrimChunk`). */
  promptImageStep: 4,
  /** Longest edge of images added by hand, after downscaling in the browser. */
  imageMaxEdge: 1280,
  /** Discord's per-message limit for accounts without Nitro. */
  discordMessage: 2000,
  messages: 500,
  /**
   * When a chat outgrows `messages`, this many of the oldest go at once. Prompt caching
   * matches from the start of the conversation, so trimming one at a time would change the
   * start (and re-bill the whole history) on every new message.
   */
  messageTrimChunk: 100,
  steer: 300,
  autopilotSettleSeconds: 300,
  autopilotDelaySeconds: 3600,
  variantsMin: 1,
  variantsMax: 5,
} as const;

export const ExampleSchema = z.object({
  id: z.string(),
  them: z.string().max(LIMITS.exampleText),
  me: z.string().max(LIMITS.exampleText),
});
export type Example = z.infer<typeof ExampleSchema>;

/**
 * Autopilot timing, all in seconds. min/max may be saved in either order mid-edit;
 * consumers read them through `delayRange`, so a bad pair never invalidates stored settings.
 */
export const AutopilotTimingSchema = z.object({
  /** Off: start writing as soon as her text arrives, even if she's still typing. */
  waitForHer: z.boolean().default(true),
  /** Quiet time after her last text (or typing) before autopilot starts writing. */
  settleSeconds: z.number().int().min(1).max(LIMITS.autopilotSettleSeconds),
  /** Off: send the picked reply as soon as it's written, with no countdown. */
  delayBeforeSending: z.boolean().default(true),
  /** A random wait in this range runs between writing the reply and sending it. */
  minDelaySeconds: z.number().int().min(0).max(LIMITS.autopilotDelaySeconds),
  maxDelaySeconds: z.number().int().min(0).max(LIMITS.autopilotDelaySeconds),
});
export type AutopilotTiming = z.infer<typeof AutopilotTimingSchema>;

export function delayRange(t: AutopilotTiming): readonly [number, number] {
  return [Math.min(t.minDelaySeconds, t.maxDelaySeconds), Math.max(t.minDelaySeconds, t.maxDelaySeconds)];
}

export const SettingsSchema = z.object({
  model: ModelId.default("claude-opus-5-5"),
  effort: Effort.default("low"),
  myName: z.string().max(LIMITS.name).default(""),
  voicePrompt: z.string().max(LIMITS.voicePrompt).default(""),
  casing: Casing.default("lowercase"),
  emoji: EmojiLevel.default("light"),
  length: ReplyLength.default("match"),
  multiBubble: z.boolean().default(true),
  /** Generate suggestions automatically when she messages in a live chat. */
  autoCook: z.boolean().default(true),
  autopilot: AutopilotTimingSchema.default({
    waitForHer: true,
    settleSeconds: 4,
    delayBeforeSending: true,
    minDelaySeconds: 15,
    maxDelaySeconds: 75,
  }),
  variants: z.number().int().min(LIMITS.variantsMin).max(LIMITS.variantsMax).default(3),
  examples: z.array(ExampleSchema).max(LIMITS.examples).default([]),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const ImageRefSchema = z.object({
  /** Discord CDN URL for synced images; a `data:` URL for images added by hand. */
  src: z.string(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  name: z.string().optional(),
});
export type ImageRef = z.infer<typeof ImageRefSchema>;

/** The message a reply quotes, as it looked when the reply arrived. */
export const ReplyRefSchema = z.object({
  externalId: z.string(),
  /** Missing when the quoted message was deleted. */
  from: Speaker.optional(),
  text: z.string().max(LIMITS.replyPreview),
});
export type ReplyRef = z.infer<typeof ReplyRefSchema>;

/** A link in a message, with the preview Discord unfurled for it. */
export const LinkPreviewSchema = z.object({
  url: z.string(),
  title: z.string().max(LIMITS.linkTitle).optional(),
  description: z.string().max(LIMITS.linkDescription).optional(),
  /** e.g. "YouTube", "Tenor", or the account a tweet is from. */
  site: z.string().max(LIMITS.linkTitle).optional(),
  image: ImageRefSchema.optional(),
  /** A GIF (Tenor, Giphy...), which replies may send again. */
  gif: z.boolean().optional(),
});
export type LinkPreview = z.infer<typeof LinkPreviewSchema>;

export enum ChatEventKind {
  Call = "call",
  Pin = "pin",
}

/** A voice or video call; the caller is the message's `from`. */
export const CallEventSchema = z.object({
  kind: z.literal(ChatEventKind.Call),
  /** Missing while the call is going on, or if its end was never seen. */
  endedAt: z.number().optional(),
  /** Who was in the call at some point. */
  joined: z.array(Speaker),
});
export type CallEvent = z.infer<typeof CallEventSchema>;

/** Someone (the message's `from`) pinned a message. */
export const PinEventSchema = z.object({
  kind: z.literal(ChatEventKind.Pin),
  /** Discord id of the pinned message. */
  messageId: z.string().optional(),
});

/** Something that happened in the chat that isn't a text. */
export const ChatEventSchema = z.discriminatedUnion("kind", [CallEventSchema, PinEventSchema]);
export type ChatEvent = z.infer<typeof ChatEventSchema>;

export const ReactionSchema = z.object({
  /** A unicode emoji, or `:name:` for a custom one. */
  emoji: z.string().max(LIMITS.emoji),
  by: z.array(Speaker),
});
export type Reaction = z.infer<typeof ReactionSchema>;

/** A pinned message, kept even when it's older than the messages in the chat. */
export const PinSchema = z.object({
  externalId: z.string(),
  from: Speaker,
  text: z.string().max(LIMITS.replyPreview),
  at: z.number(),
});
export type Pin = z.infer<typeof PinSchema>;

export const MessageSchema = z.object({
  id: z.string(),
  from: Speaker,
  /** May be empty when the message is only images. */
  text: z.string().max(LIMITS.messageText),
  images: z.array(ImageRefSchema).max(LIMITS.imagesPerMessage).default([]),
  links: z.array(LinkPreviewSchema).max(LIMITS.linksPerMessage).default([]),
  at: z.number(),
  /** Id of the message on the platform it was imported from, used to dedupe syncs. */
  externalId: z.string().optional(),
  replyTo: ReplyRefSchema.optional(),
  /** Text and images came from someone else's message, forwarded into this chat. */
  forwarded: z.boolean().optional(),
  edited: z.boolean().optional(),
  reactions: z.array(ReactionSchema).max(LIMITS.reactionsPerMessage).default([]),
  /** Set on a call, pin etc. instead of a text; `text`/`images` are then empty. */
  event: ChatEventSchema.optional(),
});
export type Message = z.infer<typeof MessageSchema>;

export enum ChatSourceKind {
  Manual = "manual",
  Discord = "discord",
}

export const ChatSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal(ChatSourceKind.Manual) }),
  z.object({
    kind: z.literal(ChatSourceKind.Discord),
    /**
     * Discord user id of the connected account this DM belongs to. Only missing on chats
     * saved before multiple accounts existed; those belong to the first account.
     */
    accountId: z.string().optional(),
    channelId: z.string(),
    userId: z.string(),
    username: z.string(),
    avatarUrl: z.string(),
  }),
]);
export type ChatSource = z.infer<typeof ChatSourceSchema>;

export const ChatSchema = z.object({
  id: z.string(),
  name: z.string().max(LIMITS.name),
  notes: z.string().max(LIMITS.notes),
  messages: z.array(MessageSchema).max(LIMITS.messages),
  createdAt: z.number(),
  source: ChatSourceSchema.default({ kind: ChatSourceKind.Manual }),
  unread: z.number().int().min(0).default(0),
  /** Live chats only: reply automatically with the best option. */
  autopilot: z.boolean().default(false),
  /** Pinned messages, newest pin first. */
  pins: z.array(PinSchema).max(LIMITS.pins).default([]),
});
export type Chat = z.infer<typeof ChatSchema>;

/* ---------- /api/reply contract ---------- */

const GifRequestSchema = z.object({
  id: z.string().max(8),
  url: z.url(),
  description: z.string().max(LIMITS.linkTitle),
  from: Speaker,
  at: z.number(),
  uses: z.number().int().min(1),
  previewSrc: z.string().optional(),
});

/** A GIF attached to a reply option; it's sent as its link, after the option's texts. */
export const GifPickSchema = GifRequestSchema.pick({ url: true, description: true, previewSrc: true });
export type GifPick = z.infer<typeof GifPickSchema>;

export const ReplyRequestSchema = z.object({
  settings: SettingsSchema,
  chat: z.object({
    name: z.string().max(LIMITS.name),
    notes: z.string().max(LIMITS.notes),
    messages: z
      .array(
        MessageSchema.pick({ from: true, text: true, at: true, forwarded: true, edited: true }).extend({
          reactions: z.array(ReactionSchema).max(LIMITS.reactionsPerMessage).default([]),
          event: z
            .discriminatedUnion("kind", [
              CallEventSchema,
              PinEventSchema.pick({ kind: true }).extend({
                /** The pinned message, when it's known. */
                message: PinSchema.pick({ from: true, text: true }).optional(),
              }),
            ])
            .optional(),
          replyTo: ReplyRefSchema.pick({ from: true, text: true }).optional(),
          links: z
            .array(
              LinkPreviewSchema.pick({ url: true, title: true, description: true, site: true }).extend({
                /** Preview image, only for recent messages (shares the photo budget). */
                imageSrc: z.string().optional(),
              }),
            )
            .max(LIMITS.linksPerMessage)
            .default([]),
          images: z.array(ImageRefSchema.pick({ src: true })).max(LIMITS.imagesPerMessage).default([]),
          /** Older photos not sent to the model, mentioned as text instead. */
          omittedImages: z.number().int().min(0).max(LIMITS.imagesPerMessage).default(0),
        }),
      )
      .max(LIMITS.messages),
    pins: z.array(PinSchema.pick({ from: true, text: true, at: true })).max(LIMITS.promptPins).default([]),
  }),
  /** GIFs a reply may re-send (empty while the cooldown is on). */
  gifs: z.array(GifRequestSchema).max(LIMITS.gifLibrary).default([]),
  /** IANA zone the times are shown in, e.g. "Europe/London". */
  timeZone: z.string().max(LIMITS.timeZone).default("UTC"),
  steer: z.string().max(LIMITS.steer).default(""),
});
export type ReplyRequest = z.input<typeof ReplyRequestSchema>;

export const ReplyOptionSchema = z
  .object({
    /** Empty only when the reply is just a GIF. */
    bubbles: z.array(z.string().min(1)),
    gif: GifPickSchema.optional(),
  })
  .refine((o) => o.bubbles.length > 0 || o.gif !== undefined, { message: "Empty reply option" });
export type ReplyOption = z.infer<typeof ReplyOptionSchema>;

export const UsageSchema = z.object({
  inputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  outputTokens: z.number(),
});
export type Usage = z.infer<typeof UsageSchema>;

export const ReplyResponseSchema = z
  .object({
    options: z.array(ReplyOptionSchema).min(1),
    /** The option the model judged most natural to send. */
    bestIndex: z.number().int().min(0),
    /** Set when the most natural move is not to reply at all: why (options are still written). */
    noReply: z.string().max(LIMITS.noReplyReason).optional(),
    usage: UsageSchema,
  })
  .refine((r) => r.bestIndex < r.options.length, { message: "bestIndex out of range" });
export type ReplyResponse = z.infer<typeof ReplyResponseSchema>;

export const ErrorResponseSchema = z.object({ error: z.string() });
