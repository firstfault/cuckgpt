import type { NextRequest } from "next/server";
import { Snowflake, badRequest, withDiscord } from "@/lib/server/discord-route";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/discord/dms/[channelId]/typing">) {
  const { channelId } = await ctx.params;
  if (!Snowflake.safeParse(channelId).success) return badRequest("Invalid channel id.");

  return withDiscord(request, async (discord) => {
    await discord.startTyping(channelId);
    return { ok: true };
  });
}
