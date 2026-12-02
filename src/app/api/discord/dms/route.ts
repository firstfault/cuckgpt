import { withDiscord } from "@/lib/server/discord-route";

export async function GET(request: Request) {
  return withDiscord(request, async (discord) => ({ dms: await discord.directMessages() }));
}
