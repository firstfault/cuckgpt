import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODELS } from "@/lib/models";
import { LIMITS, type GifPick, type ReplyRequestSchema, type ReplyResponse } from "@/lib/schema";
import { getAnthropic } from "./anthropic";
import { structuredOutputSchema } from "./output-schema";
import { buildMessages, buildSystem } from "./prompt";

type ReplyRequest = z.infer<typeof ReplyRequestSchema>;

// `best` comes after `replies` so the model writes every option before choosing.
const ModelOutputSchema = z.object({
  replies: z.array(z.object({ bubbles: z.array(z.string()), gif: z.string().nullable() })),
  best: z.number().int(),
  /** Why I'd leave it here without replying, or null to reply. */
  no_reply: z.string().nullable(),
});

const MODEL_OUTPUT_JSON_SCHEMA = structuredOutputSchema(ModelOutputSchema);

const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** Web fetch runs on Anthropic's side; these cap how much it can read per reply. */
const WEB_FETCH_MAX_USES = 2;
const WEB_FETCH_MAX_CONTENT_TOKENS = 4000;
/** A server-tool turn can pause mid-way; resume it at most this many times. */
const MAX_CONTINUATIONS = 2;

/** The JSON answer is the text after the last tool use (or thinking) in the turn. */
function finalText(content: Anthropic.Beta.BetaContentBlock[]): string {
  let start = 0;
  content.forEach((block, i) => {
    if (block.type !== "text") start = i + 1;
  });
  return content
    .slice(start)
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

export enum ReplyFailure {
  Refused = "refused",
  Truncated = "truncated",
  Malformed = "malformed",
}

export class ReplyError extends Error {
  constructor(
    readonly kind: ReplyFailure,
    message: string,
  ) {
    super(message);
  }
}

export async function generateReplies(req: ReplyRequest): Promise<ReplyResponse> {
  const { model, effort, variants } = req.settings;
  const fallback = MODELS[model].supportsFallback;

  const messages = await buildMessages(req);
  const request = {
    model,
    max_tokens: 16000,
    system: buildSystem(req.settings),
    // Always sent, so the cached prefix (tools render first) is the same with or without links.
    tools: [
      {
        type: MODELS[model].webFetchTool,
        name: "web_fetch" as const,
        max_uses: WEB_FETCH_MAX_USES,
        max_content_tokens: WEB_FETCH_MAX_CONTENT_TOKENS,
      },
    ],
    output_config: {
      effort,
      format: { type: "json_schema" as const, schema: MODEL_OUTPUT_JSON_SCHEMA },
    },
    ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
  };

  let response = await getAnthropic().beta.messages.create({ ...request, messages });
  const usage = { ...response.usage };
  for (let i = 0; i < MAX_CONTINUATIONS && response.stop_reason === "pause_turn"; i++) {
    // Send the paused turn back as-is; the API resumes from its trailing tool use.
    response = await getAnthropic().beta.messages.create({
      ...request,
      messages: [...messages, { role: "assistant", content: response.content }],
    });
    usage.input_tokens += response.usage.input_tokens;
    usage.output_tokens += response.usage.output_tokens;
    usage.cache_read_input_tokens = (usage.cache_read_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
    usage.cache_creation_input_tokens =
      (usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
  }

  if (response.stop_reason === "refusal") {
    const details = response.stop_details?.type === "refusal" ? response.stop_details : null;
    console.warn("[reply] refused", {
      model: response.model,
      category: details?.category ?? null,
      explanation: details?.explanation ?? null,
      requestId: response._request_id,
    });
    const why = details?.category ? ` (safety filter: ${details.category})` : "";
    throw new ReplyError(
      ReplyFailure.Refused,
      `The model passed on this one${why}. Try a different direction or edit the last message.`,
    );
  }
  if (response.stop_reason === "max_tokens") {
    throw new ReplyError(ReplyFailure.Truncated, "The reply got cut off. Try again.");
  }

  if (response.stop_reason === "pause_turn") {
    throw new ReplyError(ReplyFailure.Truncated, "Reading the link took too long. Try again.");
  }

  const text = finalText(response.content);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ReplyError(ReplyFailure.Malformed, "Got a garbled answer back. Try again.");
  }
  const parsed = ModelOutputSchema.safeParse(json);
  if (!parsed.success) {
    throw new ReplyError(ReplyFailure.Malformed, "Got a garbled answer back. Try again.");
  }

  // Only GIFs that were offered can be sent; an unknown id is dropped.
  const gifs = new Map(req.gifs.map((g) => [g.id, g]));
  const pickGif = (id: string | null): GifPick | undefined => {
    const gif = id ? gifs.get(id.trim().toLowerCase()) : undefined;
    return gif && { url: gif.url, description: gif.description, previewSrc: gif.previewSrc };
  };

  const kept = parsed.data.replies
    .map((r, index) => ({ index, bubbles: r.bubbles.map((b) => b.trim()).filter(Boolean), gif: pickGif(r.gif) }))
    .filter((r) => r.bubbles.length > 0 || r.gif)
    .slice(0, variants);

  if (!kept.length) {
    throw new ReplyError(ReplyFailure.Malformed, "Came back empty. Try again.");
  }

  const options = kept.map(({ bubbles, gif }) => ({ bubbles, ...(gif ? { gif } : {}) }));
  const bestIndex = Math.max(0, kept.findIndex((r) => r.index === parsed.data.best));

  const noReply = parsed.data.no_reply?.trim().slice(0, LIMITS.noReplyReason);

  const u = usage;
  return {
    options,
    bestIndex,
    ...(noReply ? { noReply } : {}),
    usage: {
      inputTokens: u.input_tokens,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      outputTokens: u.output_tokens,
    },
  };
}
