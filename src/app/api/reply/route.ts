import Anthropic from "@anthropic-ai/sdk";
import { ReplyRequestSchema } from "@/lib/schema";
import { generateReplies, ReplyError, ReplyFailure } from "@/lib/server/reply";

const FAILURE_STATUS: Record<ReplyFailure, number> = {
  [ReplyFailure.Refused]: 422,
  [ReplyFailure.Truncated]: 502,
  [ReplyFailure.Malformed]: 502,
};

function fail(status: number, error: string) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Request body must be JSON.");
  }

  const parsed = ReplyRequestSchema.safeParse(body);
  if (!parsed.success) {
    return fail(400, "Request didn't match the expected shape.");
  }

  try {
    return Response.json(await generateReplies(parsed.data));
  } catch (err) {
    if (err instanceof ReplyError) return fail(FAILURE_STATUS[err.kind], err.message);
    if (err instanceof Anthropic.AuthenticationError) {
      return fail(500, "Missing or invalid ANTHROPIC_API_KEY on the server.");
    }
    if (err instanceof Anthropic.RateLimitError) {
      return fail(429, "Rate limited. Give it a few seconds.");
    }
    if (err instanceof Anthropic.BadRequestError) {
      console.error("[reply] bad request", err.message);
      return fail(400, "The model rejected the request. Check your settings.");
    }
    if (err instanceof Anthropic.APIError) {
      console.error("[reply] api error", err.status, err.message);
      return fail(502, "The model is having a moment. Try again.");
    }
    if (err instanceof Anthropic.AnthropicError) {
      // Client-side SDK failure before any request was sent, e.g. no credentials configured.
      console.error("[reply] client config", err.message);
      return fail(500, "Claude isn't configured on the server. Set ANTHROPIC_API_KEY in .env.local.");
    }
    console.error("[reply] unexpected", err);
    return fail(500, "Something broke on our side.");
  }
}
