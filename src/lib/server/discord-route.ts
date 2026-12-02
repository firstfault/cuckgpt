import "server-only";
import { z } from "zod";
import { DISCORD_TOKEN_HEADER } from "@/lib/discord";
import { DiscordClient, DiscordError, DiscordFailure } from "./discord";

export const Snowflake = z.string().regex(/^\d{1,20}$/);

export function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

const FAILURE_STATUS: Record<DiscordFailure, number> = {
  [DiscordFailure.Unauthorized]: 401,
  [DiscordFailure.Forbidden]: 403,
  [DiscordFailure.NotFound]: 404,
  [DiscordFailure.RateLimited]: 429,
  [DiscordFailure.Upstream]: 502,
};

/** Wraps a /api/discord/* handler: pulls the caller's token and maps failures to JSON errors. */
export async function withDiscord(
  request: Request,
  handler: (client: DiscordClient) => Promise<unknown>,
): Promise<Response> {
  const token = request.headers.get(DISCORD_TOKEN_HEADER)?.trim();
  if (!token) {
    return Response.json({ error: "Connect Discord in settings first." }, { status: 401 });
  }
  try {
    return Response.json(await handler(new DiscordClient(token)));
  } catch (err) {
    if (err instanceof DiscordError) {
      return Response.json({ error: err.message }, { status: FAILURE_STATUS[err.kind] });
    }
    console.error("[discord] unexpected", err);
    return Response.json({ error: "Couldn't reach Discord." }, { status: 502 });
  }
}
