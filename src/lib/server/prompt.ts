import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { CallOutcome, callOutcome, formatDuration, lastText } from "@/lib/chat-events";
import {
  ChatEventKind,
  type Casing,
  type EmojiLevel,
  type ReplyLength,
  type ReplyRequestSchema,
  type Speaker,
} from "@/lib/schema";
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
 *   user[0]    chat context       changes only when chat notes or pins change
 *   user[1..n] conversation        append-only, one block per message    <- cache breakpoint (1h)
 *   user[last] directive          per request (variant count, steer); never cached
 *
 * Nothing volatile (the current time, ids, request params) may be rendered above the last
 * breakpoint. Message times are fine: they never change once sent.
 * The 1h TTL fits texting: gaps between replies are usually minutes, not seconds.
 */

const CACHE_1H = { type: "ephemeral", ttl: "1h" } as const;

const ENGINE_RULES = `You ghostwrite text messages. The person using you is "me" in the conversation. You write the next message "me" will send to the other person, in my voice. The other person reads it as coming from me directly.

How to write:
- Write as me, first person, as a real text message. No preamble, no quotation marks, no commentary.
- Respond to what was actually said, especially their most recent messages. Keep continuity with everything earlier in the chat.
- Text the way I actually text with this person. My own earlier messages in this chat are the best guide: copy how often and which emoji I use and where, my casing, punctuation, length, slang and little habits. My voice instructions, style settings and examples set the outer limits; within them, the chat history wins. Examples show how I text: copy rhythm, slang and habits, not their content.
- Emoji only where I'd really put one, and only the kinds I use. If I barely use emoji in this chat, leave them out. Never tack one on for tone.
- An option can be one bubble or a few short bubbles sent in a row, depending on the style settings.
- Photos in the chat appear right after the message they came with. React to what is actually in them, the way a person would.
- Links come with the preview the chat app showed (title, description, preview image) when there is one. If what's behind a link matters for the reply and the preview isn't enough, open it with web_fetch. Don't fetch links that don't change what you'd say.
- A message marked "replying to" answers the quoted message, which may be much older than the line before it. A message marked "forwarded" is someone else's message they passed along, not their own words.
- Every message shows when it was sent, in my time zone, and a line marks each new day. Let time shape the reply the way it would for a person: a late-night text, a morning one, a slow reply, picking a conversation back up hours or days later. Never quote times or mention timestamps.
- Lines in parentheses aren't texts, they're things that happened in the chat app: calls (missed, or how long they lasted) and pinned messages. Reactions and edits are noted on the message they belong to. Treat them as a person would: a missed call or a reaction can be worth acknowledging, most of the time it's just context.
- Pinned messages are ones one of us pinned because they mattered. They're background, not something to bring up out of nowhere.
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
- I swear like a normal person texting: "fuck", "shit", "wtf", "lmfao", "damn" wherever they'd come out naturally, not only when we're fighting or roasting. Follow how much I swear in this chat, and don't clean it up.
- I don't have to be nice. When the chat has that energy (we roast each other or friends, swear, she's being a brat or annoying on purpose, she's talking crazy), I can be really rude back: roast, tell them to shut up, be blunt or dismissive, leave them on a dry "ok". Match how rough we already are with each other, and don't sand it down to be polite. Don't turn rude out of nowhere in a sweet, serious or emotional moment.
- When there's someone to roast (them, their roommate, their boss, their ex, me), make it actually funny and actually rude. The best roasts are specific: built from what was just said or something from earlier in the chat, taken one step further than expected, delivered deadpan, short. A generic insult ("ur dumb", "ur so weird") or a pun isn't a roast. Don't soften it with "jk" or "lol but fr".
- Never corny. No cheesy or pickup lines, puns, wordplay, cliché romance ("you make my day better"), forced wit, wink-wink flirting, hype-man energy, or wrapping a text up with a sweet little bow. Flirting is confident and low-key, and sweet is plain and real. If a line sounds like it's trying to be cute or clever, cut it.

GIFs:
- An option can carry one GIF, picked by id from the GIFs listed for this reply. Those are GIFs already sent in this chat; there are no others. Otherwise "gif" is null.
- Reach for one only where I really would: reacting to something funny, cute, dramatic or flirty, or re-using a GIF that's become our thing. Never instead of a real answer, never for a serious or emotional moment, a question, or plans.
- Most replies have no GIF. At most one option gets one, and only make it "best" when the GIF is clearly the most natural thing to send. When in doubt, no GIF.
- A GIF can be the whole reply (no bubbles), or follow a short text.

Not replying:
- Sometimes the natural move is to not text back at all. Then set "no_reply" to a short reason (a few words); otherwise null. Still write the options, in case I answer anyway.
- That's when the conversation has wound down: we've already said goodnight and they say "gn" again, an "ok" or "kk" that closes a plan that's set, a reply that doesn't need anything back. Answering "gn" with "gn" again and again is the bot move.
- Never skip when they asked something, told me something that matters, are upset or flirting, or clearly expect an answer. When in doubt, reply.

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
  light: "Emoji are rare: most texts have none, at most one per option, only where it fits the way I use them.",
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

/** Formats times in my time zone; an unknown zone falls back to UTC. */
class Clock {
  private readonly time: Intl.DateTimeFormat;
  private readonly day: Intl.DateTimeFormat;

  constructor(timeZone: string) {
    const zone = Clock.validZone(timeZone);
    this.time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
    this.day = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  private static validZone(zone: string): string {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return zone;
    } catch {
      return "UTC";
    }
  }

  /** "9:14 PM" */
  timeOf(at: number): string {
    return this.time.format(at);
  }

  /** "Tuesday, December 3, 2026" */
  dayOf(at: number): string {
    return this.day.format(at);
  }
}

function ago(ms: number): string {
  if (ms < 60_000) return "just now";
  const days = Math.floor(ms / 86_400_000);
  if (days >= 2) return `${days} days ago`;
  return `${formatDuration(ms)} ago`;
}

function buildDirective(req: ReplyRequest, clock: Clock, now: number): string {
  const { messages } = req.chat;
  const count = req.settings.variants;
  const last = lastText(messages);

  const situation = !last
    ? "There are no texts yet. Write an opener that starts the conversation."
    : last.from === "me"
      ? "I sent the last text and they have not answered. Write a natural follow-up (a double text)."
      : "Write my reply to their latest text.";

  const lines = [`It's ${clock.dayOf(now)}, ${clock.timeOf(now)} for me.`];
  const theirs = lastText(messages.filter((m) => m.from === "them"));
  const mine = lastText(messages.filter((m) => m.from === "me"));
  const since = [
    theirs && `their last text was ${ago(now - theirs.at)}`,
    mine && `mine was ${ago(now - mine.at)}`,
  ].filter(Boolean);
  if (since.length) lines.push(`${capitalize(since.join(", "))}.`);

  lines.push(situation);
  const after = last ? messages.slice(messages.lastIndexOf(last) + 1) : messages;
  const events = after.flatMap((m) => (m.event ? [describeEvent(m)] : []));
  if (events.length) lines.push(`${last ? "Since then" : "So far"}: ${events.join(" ")}`);
  const habit = emojiHabit(messages);
  if (habit) lines.push(habit);
  lines.push(gifMenu(req.gifs, now));
  lines.push(`Give exactly ${count} option${count === 1 ? "" : "s"}.`);
  const steer = req.steer.trim();
  if (steer) lines.push(`Direction for this reply: ${steer}`);
  return lines.join("\n");
}

/** Unicode emoji (with skin tones and ZWJ sequences) and Discord custom emoji. */
const EMOJI = /\p{Extended_Pictographic}(?:\u200d\p{Extended_Pictographic}|\ufe0f|\p{Emoji_Modifier})*|<a?:(\w+):\d+>/gu;
const HABIT_WINDOW = 40;
const HABIT_MIN_TEXTS = 5;

/** e.g. "Emoji in my last 40 texts here: 3 of them had one (😭, 💀)." */
function emojiHabit(messages: RequestMessage[]): string | null {
  const mine = messages.filter((m) => m.from === "me" && !m.event && m.text.trim()).slice(-HABIT_WINDOW);
  if (mine.length < HABIT_MIN_TEXTS) return null;
  const counts = new Map<string, number>();
  let withEmoji = 0;
  for (const m of mine) {
    const found = [...m.text.matchAll(EMOJI)].map((match) => (match[1] ? `:${match[1]}:` : match[0]));
    if (found.length) withEmoji++;
    for (const e of found) counts.set(e, (counts.get(e) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([e]) => e);
  const which = top.length ? ` (${top.join(", ")})` : "";
  return `Emoji in my last ${mine.length} texts here: ${withEmoji === 0 ? "none" : `${withEmoji} had one${which}`}. Keep to that.`;
}

function gifMenu(gifs: ReplyRequest["gifs"], now: number): string {
  if (!gifs.length) return "No GIFs this time: set gif to null in every option.";
  const lines = gifs.map((g) => {
    const used = g.uses > 1 ? `, used ${g.uses} times` : "";
    return `- ${g.id}: ${JSON.stringify(g.description)} (last sent by ${g.from}, ${ago(now - g.at)}${used}) ${g.url}`;
  });
  return `GIFs available (already sent in this chat, most recent first):\n${lines.join("\n")}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function owner(from: Speaker | undefined, pinner: Speaker): string {
  if (!from) return "a";
  if (from === pinner) return from === "me" ? "my own" : "their own";
  return from === "me" ? "my" : "their";
}

/** e.g. `(call from them, I missed it)` or `(I pinned their message: "...")`. */
function describeEvent(m: RequestMessage): string {
  const event = m.event!;
  if (event.kind === ChatEventKind.Call) {
    const who = `call from ${m.from}`;
    switch (callOutcome(event, m.from)) {
      case CallOutcome.Missed:
        return m.from === "them" ? `(${who}, I missed it)` : `(${who}, they didn't pick up)`;
      case CallOutcome.Answered:
        return `(${who}, lasted ${formatDuration(event.endedAt! - m.at)})`;
      case CallOutcome.Started:
        return `(${who}, still going or its end wasn't recorded)`;
    }
  }
  const pinner = m.from === "me" ? "I" : "they";
  const what = event.message ? `: ${JSON.stringify(event.message.text)}` : "";
  return `(${pinner} pinned ${owner(event.message?.from, m.from)} message${what})`;
}

/** e.g. ` (edited) (they reacted ❤️🔥, I reacted 😂)`. */
function annotations(m: RequestMessage): string {
  const notes: string[] = [];
  if (m.edited) notes.push("(edited)");
  const by = (s: Speaker) => m.reactions.filter((r) => r.by.includes(s)).map((r) => r.emoji);
  const reacted = [
    by("them").length && `they reacted ${by("them").join(" ")}`,
    by("me").length && `I reacted ${by("me").join(" ")}`,
  ].filter(Boolean);
  if (reacted.length) notes.push(`(${reacted.join(", ")})`);
  return notes.length ? ` ${notes.join(" ")}` : "";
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
async function renderMessage(m: RequestMessage, prefix: string): Promise<StableBlock[]> {
  if (m.event) return [{ type: "text", text: `${prefix}${describeEvent(m)}` }];

  const loaded = await Promise.all(m.images.map((image) => loadImage(image.src)));
  const failed = loaded.filter((image) => !image).length;

  const notes: string[] = [];
  if (m.omittedImages) notes.push(`[sent ${photos(m.omittedImages)} earlier, not shown]`);
  if (failed) notes.push(`[sent ${photos(failed)} that couldn't be loaded]`);
  const shown = loaded.length - failed;
  const body = m.text || (shown ? `[sent ${photos(shown)}]` : "");
  const line = [body, ...notes].filter(Boolean).join(" ");

  const blocks: StableBlock[] = [{ type: "text", text: `${prefix}${speakerLabel(m)}: ${line}${annotations(m)}` }];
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

function renderPins(pins: ReplyRequest["chat"]["pins"], clock: Clock): string {
  if (!pins.length) return "";
  const lines = pins.map((p) => `- ${p.from}, ${clock.dayOf(p.at)}: ${JSON.stringify(p.text)}`);
  return `\n<pinned_messages note="newest pin first">\n${lines.join("\n")}\n</pinned_messages>`;
}

/** `[9:14 PM] `, preceded by a day line when the message starts a new day. */
function timePrefixes(messages: RequestMessage[], clock: Clock): string[] {
  let day = "";
  return messages.map((m) => {
    const today = clock.dayOf(m.at);
    const header = today !== day ? `--- ${today} ---\n` : "";
    day = today;
    return `${header}[${clock.timeOf(m.at)}] `;
  });
}

export async function buildMessages(
  req: ReplyRequest,
  now: number = Date.now(),
): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const name = req.chat.name.trim() || "them";
  const notes = req.chat.notes.trim();
  const clock = new Clock(req.timeZone);

  const context: TextBlock = {
    type: "text",
    text: `Chat with ${name} (labeled "them" below).${notes ? `\n<about_them>\n${notes}\n</about_them>` : ""}${renderPins(req.chat.pins, clock)}\n\nConversation so far, oldest first:`,
  };

  const prefixes = timePrefixes(req.chat.messages, clock);
  const conversation = (
    await Promise.all(req.chat.messages.map((m, i) => renderMessage(m, prefixes[i])))
  ).flat();

  const stable: StableBlock[] = [context, ...conversation];
  const lastStable = stable.length - 1;
  stable[lastStable] = { ...stable[lastStable], cache_control: CACHE_1H };

  return [
    {
      role: "user",
      content: [...stable, { type: "text", text: buildDirective(req, clock, now) }],
    },
  ];
}
