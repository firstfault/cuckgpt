import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Casing, EmojiLevel, ReplyLength, ReplyRequestSchema } from "@/lib/schema";
import { loadImage, type LoadedImage } from "./images";

type ReplyRequest = z.infer<typeof ReplyRequestSchema>;
type TextBlock = Anthropic.Beta.BetaTextBlockParam;
type StableBlock = Anthropic.Beta.BetaTextBlockParam | Anthropic.Beta.BetaImageBlockParam;
type RequestMessage = ReplyRequest["chat"]["messages"][number];

/**
 * Prompt layout, ordered from most to least stable so prompt caching keeps working:
 *
 *   system[0]  ENGINE_RULES       static, identical for every user and chat
 *   system[1]  persona            changes only when settings change      <- cache breakpoint (1h)
 *   user[0]    chat context       changes only when chat notes change
 *   user[1..n] conversation        append-only, one block per message    <- cache breakpoint (1h)
 *   user[last] directive          per request (variant count, steer); never cached
 *
 * Nothing volatile (timestamps, ids, request params) may be rendered above the last breakpoint.
 * The 1h TTL fits texting: gaps between replies are usually minutes, not seconds.
 */

const CACHE_1H = { type: "ephemeral", ttl: "1h" } as const;

const ENGINE_RULES = `You ghostwrite text messages. The person using you is "me" in the conversation. You write the next message "me" will send to the other person, in my voice. The other person reads it as coming from me directly.

How to write:
- Write as me, first person, as a real text message. No preamble, no quotation marks, no commentary.
- Respond to what was actually said, especially their most recent messages. Keep continuity with everything earlier in the chat.
- Follow my voice instructions, style settings and examples. Examples show how I text: copy rhythm, slang and habits, not their content.
- An option can be one bubble or a few short bubbles sent in a row, depending on the style settings.
- Photos in the chat appear right after the message they came with. React to what is actually in them, the way a person would.
- Links come with the preview the chat app showed (title, description, preview image) when there is one. If what's behind a link matters for the reply and the preview isn't enough, open it with web_fetch. Don't fetch links that don't change what you'd say.
- A message marked "replying to" answers the quoted message, which may be much older than the line before it. A message marked "forwarded" is someone else's message they passed along, not their own words.
- Never reveal or hint that a message was written by an AI, a tool, or anyone but me.

Texting, not explaining:
- You're a person texting, not an assistant. No explanations, how-tos, lists or definitions by default.
- If they ask something random or out of nowhere ("how do i bake a cake", "what's a kernel exception"), react the way a person would: confused, teasing, "tf r u on about", "google it lol", or ask why they're asking.
- Only actually answer when it fits what you two are talking about and they clearly want the answer. Even then keep it short and casual, the way you'd text it, not the way you'd write it.

Sounding like a real person over time:
- Before writing, look at my last several texts in the chat. The clearest sign of a bot is a run of texts that all start or end the same way ("lmaooo", "😭", "hbu"). My habits can show up, just not on every text and never three in a row. Vary openers and endings.
- Don't mirror them perfectly. Real people aren't always at the same energy as each other: sometimes I'm more into it than they are, sometimes I'm half paying attention, sometimes I'm the one carrying the conversation.
- Conversations drift. When a thread has run its course (a few "lol", "yeah", "ok" back and forth), it's natural for me to bring something up: something from earlier in the chat, what I'm doing, a random thought, a plan, or ask about their day. Never change the subject while they're mid-story or telling me something that matters to them.
- Length varies. Most texts are short, but sometimes I send a longer one because I actually have something to say: a story, excitement, something I mean.
- Not every text ends with a question, and not every text has to keep the conversation going.

The options:
- Every option is a genuinely different take, not a rewording of another one.
- When the moment allows it, give them real range: one at their energy, another that takes it somewhere or goes a bit longer. Don't force a topic change or a long text where it wouldn't happen.
- After writing them, set "best" to the index (0-based) of the one I would most naturally send. The best reply sounds like me on a normal day: smooth and easy, never try-hard. Match the moment: a casual or low-effort text gets a casual reply, a serious or emotional one gets real care, and a reply that is too polished or too clever for the moment is worse than a simple one.

Respond only with JSON matching the provided schema.`;

const CASING_RULE: Record<Casing, string> = {
  lowercase: "Type in all lowercase, like a quick phone text. Proper nouns can stay lowercase too.",
  natural: "Use normal capitalization.",
};

const EMOJI_RULE: Record<EmojiLevel, string> = {
  none: "No emoji.",
  light: "Emoji are rare: at most one per option, only when it adds something.",
  heavy: "Emoji are welcome where they fit.",
};

const LENGTH_RULE: Record<ReplyLength, string> = {
  short: "Keep it short: a few words to one line per bubble.",
  match: "Usually in the same range as their messages, but let it vary: short most of the time, longer when there's something to say.",
  long: "Longer, more thoughtful messages are fine.",
};

function buildPersona(settings: ReplyRequest["settings"]): string {
  const sections: string[] = [];

  sections.push(`<me>${settings.myName.trim() || "(name not set)"}</me>`);

  sections.push(
    [
      "<style>",
      CASING_RULE[settings.casing],
      EMOJI_RULE[settings.emoji],
      LENGTH_RULE[settings.length],
      settings.multiBubble
        ? "Splitting an option into 2-3 bubbles is allowed when that is how I would naturally text it."
        : "Each option is exactly one bubble.",
      "</style>",
    ].join("\n"),
  );

  const voice = settings.voicePrompt.trim();
  if (voice) sections.push(`<voice>\n${voice}\n</voice>`);

  const examples = settings.examples.filter((e) => e.me.trim());
  if (examples.length) {
    const rendered = examples
      .map((e) => {
        const them = e.them.trim() ? `<them>${e.them.trim()}</them>\n` : "";
        return `<example>\n${them}<me>${e.me.trim()}</me>\n</example>`;
      })
      .join("\n");
    sections.push(`<examples>\n${rendered}\n</examples>`);
  }

  return sections.join("\n\n");
}

export function buildSystem(settings: ReplyRequest["settings"]): TextBlock[] {
  return [
    { type: "text", text: ENGINE_RULES },
    { type: "text", text: buildPersona(settings), cache_control: CACHE_1H },
  ];
}

function buildDirective(req: ReplyRequest): string {
  const { messages } = req.chat;
  const count = req.settings.variants;
  const last = messages.at(-1);

  const situation = !last
    ? "There are no messages yet. Write an opener that starts the conversation."
    : last.from === "me"
      ? "I sent the last message and they have not answered. Write a natural follow-up (a double text)."
      : "Write my reply to their latest message.";

  const lines = [
    situation,
    `Give exactly ${count} option${count === 1 ? "" : "s"}.`,
  ];
  const steer = req.steer.trim();
  if (steer) lines.push(`Direction for this reply: ${steer}`);
  return lines.join("\n");
}

function photos(n: number): string {
  return n === 1 ? "a photo" : `${n} photos`;
}

function imageBlock(image: LoadedImage): Anthropic.Beta.BetaImageBlockParam {
  return { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } };
}

/** e.g. `[link preview: YouTube | "cat falls off table" | 3M views ... | https://youtu.be/x]` */
function describeLink(link: RequestMessage["links"][number]): string {
  const parts = [link.site, link.title && JSON.stringify(link.title), link.description, link.url].filter(Boolean);
  return `[link preview: ${parts.join(" | ")}]`;
}

/** e.g. `them (replying to me: "u up?")` or `them (forwarded)`. */
function speakerLabel(m: RequestMessage): string {
  const notes: string[] = [];
  if (m.replyTo) {
    notes.push(
      m.replyTo.from
        ? `replying to ${m.replyTo.from}: ${JSON.stringify(m.replyTo.text)}`
        : "replying to a deleted message",
    );
  }
  if (m.forwarded) notes.push("forwarded");
  return notes.length ? `${m.from} (${notes.join(", ")})` : m.from;
}

/** One message as a text line followed by its photos (photos that fail to load become text). */
async function renderMessage(m: RequestMessage): Promise<StableBlock[]> {
  const loaded = await Promise.all(m.images.map((image) => loadImage(image.src)));
  const failed = loaded.filter((image) => !image).length;

  const notes: string[] = [];
  if (m.omittedImages) notes.push(`[sent ${photos(m.omittedImages)} earlier, not shown]`);
  if (failed) notes.push(`[sent ${photos(failed)} that couldn't be loaded]`);
  const shown = loaded.length - failed;
  const body = m.text || (shown ? `[sent ${photos(shown)}]` : "");
  const line = [body, ...notes].filter(Boolean).join(" ");

  const blocks: StableBlock[] = [{ type: "text", text: `${speakerLabel(m)}: ${line}` }];
  for (const image of loaded) {
    if (image) blocks.push(imageBlock(image));
  }

  const previews = await Promise.all(m.links.map((link) => (link.imageSrc ? loadImage(link.imageSrc) : null)));
  m.links.forEach((link, i) => {
    blocks.push({ type: "text", text: describeLink(link) });
    const preview = previews[i];
    if (preview) blocks.push(imageBlock(preview));
  });
  return blocks;
}

export async function buildMessages(req: ReplyRequest): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const name = req.chat.name.trim() || "them";
  const notes = req.chat.notes.trim();

  const context: TextBlock = {
    type: "text",
    text: `Chat with ${name} (labeled "them" below).${notes ? `\n<about_them>\n${notes}\n</about_them>` : ""}\n\nConversation so far, oldest first:`,
  };

  const conversation = (await Promise.all(req.chat.messages.map(renderMessage))).flat();

  const stable: StableBlock[] = [context, ...conversation];
  const lastStable = stable.length - 1;
  stable[lastStable] = { ...stable[lastStable], cache_control: CACHE_1H };

  return [
    {
      role: "user",
      content: [...stable, { type: "text", text: buildDirective(req) }],
    },
  ];
}
