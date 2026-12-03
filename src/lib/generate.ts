import { pinnedMessage } from "./chat-events";
import { gifLibrary } from "./gifs";
import {
  ChatEventKind,
  ErrorResponseSchema,
  LIMITS,
  type Message,
  ReplyResponseSchema,
  type Chat,
  type ReplyRequest,
  type ReplyResponse,
  type Settings,
} from "./schema";

type RequestMessage = ReplyRequest["chat"]["messages"][number];

export async function requestReplies(
  settings: Settings,
  chat: Chat,
  steer: string,
  signal: AbortSignal,
): Promise<ReplyResponse> {
  const body: ReplyRequest = {
    settings,
    chat: {
      name: chat.name,
      notes: chat.notes,
      messages: withRecentImages(chat.messages, LIMITS.promptImages, LIMITS.promptImageStep).map((m, i) => ({
        ...m,
        ...requestEvent(chat, chat.messages[i]),
      })),
      pins: chat.pins.slice(0, LIMITS.promptPins).map(({ from, text, at }) => ({ from, text, at })),
    },
    gifs: gifLibrary(chat.messages),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    steer,
  };

  const res = await fetch("/api/reply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = ErrorResponseSchema.safeParse(json);
    throw new Error(err.success ? err.data.error : `Request failed (${res.status}).`);
  }
  const parsed = ReplyResponseSchema.safeParse(json);
  if (!parsed.success) throw new Error("Unexpected response from the server.");
  return parsed.data;
}

/** A pin event goes with the text of what was pinned, so the model knows what it was. */
function requestEvent(chat: Chat, m: Message): Pick<RequestMessage, "event"> {
  if (!m.event) return {};
  if (m.event.kind === ChatEventKind.Call) return { event: m.event };
  const message = pinnedMessage(chat, m.event.messageId);
  return { event: { kind: ChatEventKind.Pin, ...(message ? { message } : {}) } };
}

/**
 * Sends only recent photos so requests stay small; older ones go as a count and reach the
 * model as text. The cutoff moves `step` photos at a time rather than one by one, so a new
 * photo doesn't change earlier messages (which would break the cached prompt prefix).
 * Between `limit - step + 1` and `limit` photos are kept.
 */
function withRecentImages(messages: Message[], limit: number, step: number) {
  const total = messages.reduce((n, m) => n + m.images.length + m.links.filter((l) => l.image).length, 0);
  const cutoff = Math.ceil(Math.max(0, total - limit) / step) * step;

  let index = 0;
  return messages.map(({ from, text, at, images, links, replyTo, forwarded, edited, reactions }) => {
    const kept: { src: string }[] = [];
    for (const { src } of images) if (index++ >= cutoff) kept.push({ src });
    return {
      from,
      text,
      at,
      reactions: reactions.map(({ emoji, by }) => ({ emoji, by })),
      ...(edited ? { edited: true } : {}),
      images: kept,
      omittedImages: images.length - kept.length,
      links: links.map(({ url, title, description, site, image }) => ({
        url,
        title,
        description,
        site,
        ...(image && index++ >= cutoff ? { imageSrc: image.src } : {}),
      })),
      ...(replyTo ? { replyTo: { from: replyTo.from, text: replyTo.text } } : {}),
      ...(forwarded ? { forwarded: true } : {}),
    };
  });
}
