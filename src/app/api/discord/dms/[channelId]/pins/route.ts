import type { NextRequest } from "next/server";
import { Snowflake, badRequest, withDiscord } from "@/lib/server/discord-route";

/** The DM's pinned messages, most recently pinned first. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/discord/dms/[channelId]/pins">) {
  const { channelId } = await ctx.params;
  if (!Snowflake.safeParse(channelId).success) return badRequest("Invalid channel id.");

  return withDiscord(request, async (discord) => ({ pins: await discord.pins(channelId) }));
}
