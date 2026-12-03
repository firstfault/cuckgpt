import {
  ErrorResponseSchema,
  LIMITS,
  type Message,
  ReplyResponseSchema,
  type Chat,
  type ReplyRequest,
  type ReplyResponse,
  type Settings,
} from "./schema";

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
      messages: withRecentImages(chat.messages, LIMITS.promptImages, LIMITS.promptImageStep),
    },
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
  return messages.map(({ from, text, images, links, replyTo, forwarded }) => {
    const kept: { src: string }[] = [];
    for (const { src } of images) if (index++ >= cutoff) kept.push({ src });
    return {
      from,
      text,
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
