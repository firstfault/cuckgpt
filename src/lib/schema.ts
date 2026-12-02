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

export const MessageSchema = z.object({
  id: z.string(),
  from: Speaker,
  /** May be empty when the message is only images. */
  text: z.string().max(LIMITS.messageText),
  images: z.array(ImageRefSchema).max(LIMITS.imagesPerMessage).default([]),
  at: z.number(),
  /** Id of the message on the platform it was imported from, used to dedupe syncs. */
  externalId: z.string().optional(),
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
});
export type Chat = z.infer<typeof ChatSchema>;

/* ---------- /api/reply contract ---------- */

export const ReplyRequestSchema = z.object({
  settings: SettingsSchema,
  chat: z.object({
    name: z.string().max(LIMITS.name),
    notes: z.string().max(LIMITS.notes),
    messages: z
      .array(
        MessageSchema.pick({ from: true, text: true }).extend({
          images: z.array(ImageRefSchema.pick({ src: true })).max(LIMITS.imagesPerMessage).default([]),
          /** Older photos not sent to the model, mentioned as text instead. */
          omittedImages: z.number().int().min(0).max(LIMITS.imagesPerMessage).default(0),
        }),
      )
      .max(LIMITS.messages),
  }),
  steer: z.string().max(LIMITS.steer).default(""),
});
export type ReplyRequest = z.input<typeof ReplyRequestSchema>;

export const ReplyOptionSchema = z.object({
  bubbles: z.array(z.string().min(1)).min(1),
});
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
    usage: UsageSchema,
  })
  .refine((r) => r.bestIndex < r.options.length, { message: "bestIndex out of range" });
export type ReplyResponse = z.infer<typeof ReplyResponseSchema>;

export const ErrorResponseSchema = z.object({ error: z.string() });
