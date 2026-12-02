import type { NextRequest } from "next/server";
import { SendMessageRequestSchema } from "@/lib/discord";
import { Snowflake, badRequest, withDiscord } from "@/lib/server/discord-route";
import { parseImageDataUrl, type LoadedImage } from "@/lib/server/images";

type Ctx = RouteContext<"/api/discord/dms/[channelId]/messages">;

/** History. `?after=<id>` returns only newer messages. */
export async function GET(request: NextRequest, ctx: Ctx) {
  const { channelId } = await ctx.params;
  const after = request.nextUrl.searchParams.get("after");

  if (!Snowflake.safeParse(channelId).success || (after !== null && !Snowflake.safeParse(after).success)) {
    return badRequest("Invalid channel or message id.");
  }

  return withDiscord(request, async (discord) => ({
    messages: await discord.history(channelId, { after: after ?? undefined }),
  }));
}

/** Sends one message as the connected account. */
export async function POST(request: NextRequest, ctx: Ctx) {
  const { channelId } = await ctx.params;
  if (!Snowflake.safeParse(channelId).success) return badRequest("Invalid channel id.");

  const body = SendMessageRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return badRequest("Message must have text (up to 2000 characters) or a photo.");

  const images = body.data.images.map(parseImageDataUrl).filter((i): i is LoadedImage => i !== null);
  if (images.length !== body.data.images.length) {
    return badRequest("Photos must be JPEG, PNG, GIF or WebP under 3.75 MB.");
  }

  return withDiscord(request, async (discord) => ({
    message: await discord.sendMessage(channelId, body.data.content, images),
  }));
}
