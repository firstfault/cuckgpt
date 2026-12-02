import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODELS } from "@/lib/models";
import type { ReplyRequestSchema, ReplyResponse } from "@/lib/schema";
import { getAnthropic } from "./anthropic";
import { structuredOutputSchema } from "./output-schema";
import { buildMessages, buildSystem } from "./prompt";

type ReplyRequest = z.infer<typeof ReplyRequestSchema>;

// `best` comes after `replies` so the model writes every option before choosing.
const ModelOutputSchema = z.object({
  replies: z.array(z.object({ bubbles: z.array(z.string()) })),
  best: z.number().int(),
});

const MODEL_OUTPUT_JSON_SCHEMA = structuredOutputSchema(ModelOutputSchema);

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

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

  const response = await getAnthropic().beta.messages.create({
    model,
    max_tokens: 16000,
    system: buildSystem(req.settings),
    messages: await buildMessages(req),
    output_config: {
      effort,
      format: { type: "json_schema", schema: MODEL_OUTPUT_JSON_SCHEMA },
    },
    ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
  });

  if (response.stop_reason === "refusal") {
    throw new ReplyError(
      ReplyFailure.Refused,
      "The model passed on this one. Try a different direction or edit the last message.",
    );
  }
  if (response.stop_reason === "max_tokens") {
    throw new ReplyError(ReplyFailure.Truncated, "The reply got cut off. Try again.");
  }

  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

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

  const kept = parsed.data.replies
    .map((r, index) => ({ index, bubbles: r.bubbles.map((b) => b.trim()).filter(Boolean) }))
    .filter((r) => r.bubbles.length > 0)
    .slice(0, variants);

  if (!kept.length) {
    throw new ReplyError(ReplyFailure.Malformed, "Came back empty. Try again.");
  }

  const options = kept.map(({ bubbles }) => ({ bubbles }));
  const bestIndex = Math.max(0, kept.findIndex((r) => r.index === parsed.data.best));

  const u = response.usage;
  return {
    options,
    bestIndex,
    usage: {
      inputTokens: u.input_tokens,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      outputTokens: u.output_tokens,
    },
  };
}
