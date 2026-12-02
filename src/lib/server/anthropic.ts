import "server-only";
import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | undefined;

export function getAnthropic(): Anthropic {
  client ??= new Anthropic();
  return client;
}
