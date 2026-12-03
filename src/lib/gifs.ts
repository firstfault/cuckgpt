import { LIMITS, type LinkPreview, type Message, type Speaker } from "./schema";

/**
 * GIFs a reply may send. There's no GIF search: a reply can only re-send a GIF that was already
 * used in the chat, the way people re-use "their" GIFs, and only when none was sent recently.
 */

/** A GIF already used in the chat. `id` is how the model refers to it. */
export type GifCandidate = {
  id: string;
  url: string;
  description: string;
  /** Who sent it most recently. */
  from: Speaker;
  at: number;
  uses: number;
  previewSrc?: string;
};

const TENOR = "tenor.com";
const GIPHY = "giphy.com";
/** Discord's own file links expire, so a GIF uploaded as a file can't be re-sent by link. */
const DISCORD_HOSTS = ["discordapp.com", "discordapp.net", "discord.com"];

/** Only web links: anything else can't be re-sent (and isn't a valid GIF to offer). */
function parseUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
  } catch {
    return null;
  }
}

function onHost(url: URL, host: string): boolean {
  return url.hostname === host || url.hostname.endsWith(`.${host}`);
}

export function isGifUrl(url: string): boolean {
  const parsed = parseUrl(url);
  if (!parsed || DISCORD_HOSTS.some((host) => onHost(parsed, host))) return false;
  return onHost(parsed, TENOR) || onHost(parsed, GIPHY) || parsed.pathname.toLowerCase().endsWith(".gif");
}

/** Discord unfurls Tenor/Giphy links as `gifv` embeds. */
export function isGifEmbed(embedType: string | undefined, url: string | undefined): boolean {
  return embedType === "gifv" || (url !== undefined && isGifUrl(url));
}

/** Words from the URL slug, e.g. tenor.com/view/cat-vibing-gif-123 → "cat vibing". */
export function gifDescription(link: Pick<LinkPreview, "url" | "title" | "site">): string {
  const url = parseUrl(link.url);
  const slug = url?.pathname.split("/").filter(Boolean).at(-1) ?? "";
  let words = "";
  if (url && slug && !slug.includes(".")) {
    if (onHost(url, TENOR)) words = slug.replace(/-gif-\d+$/i, ""); // cat-vibing-gif-123
    // funny-cat-AbCdEf1234; a bare id has no words.
    if (onHost(url, GIPHY)) words = slug.includes("-") ? slug.replace(/-[A-Za-z0-9]+$/, "") : "";
    words = words.replace(/-/g, " ").trim();
  }
  return (words || link.title || link.site || "a gif").slice(0, LIMITS.linkTitle);
}

/** A URL in text, without trailing punctuation ("look https://tenor.com/view/x-gif-1)"). */
const TEXT_URL = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/** GIFs in a message: unfurled GIF links, plus bare GIF links not unfurled yet (just sent). */
export function messageGifs(m: Pick<Message, "text" | "links" | "event">): LinkPreview[] {
  if (m.event) return [];
  const found = m.links.filter((l) => l.gif && parseUrl(l.url) !== null);
  const known = new Set(found.map((l) => l.url));
  for (const url of m.text.match(TEXT_URL) ?? []) {
    if (!known.has(url) && isGifUrl(url)) {
      found.push({ url, gif: true });
      known.add(url);
    }
  }
  return found;
}

/**
 * True when I sent a GIF recently (within my last few texts, or the last half hour):
 * then none is offered at all.
 */
export function gifCooldown(messages: Message[], now: number = Date.now()): boolean {
  const mine = messages.filter((m) => m.from === "me" && !m.event);
  const lastGif = mine.findLast((m) => messageGifs(m).length > 0);
  if (!lastGif) return false;
  const textsSince = mine.length - 1 - mine.lastIndexOf(lastGif);
  return textsSince < LIMITS.gifCooldownTexts || now - lastGif.at < LIMITS.gifCooldownMinutes * 60_000;
}

/** GIFs used in the chat, most recently used first, or none while the cooldown is on. */
export function gifLibrary(messages: Message[]): GifCandidate[] {
  if (gifCooldown(messages)) return [];
  const byUrl = new Map<string, Omit<GifCandidate, "id">>();
  for (const m of messages) {
    for (const link of messageGifs(m)) {
      const seen = byUrl.get(link.url);
      byUrl.set(link.url, {
        url: link.url,
        description: gifDescription(link),
        from: m.from,
        at: m.at,
        uses: (seen?.uses ?? 0) + 1,
        previewSrc: link.image?.src ?? seen?.previewSrc,
      });
    }
  }
  return [...byUrl.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, LIMITS.gifLibrary)
    .map((gif, i) => ({ id: `g${i + 1}`, ...gif }));
}
