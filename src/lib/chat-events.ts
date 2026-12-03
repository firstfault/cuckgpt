import { ChatEventKind, LIMITS, type CallEvent, type Chat, type Message, type Pin, type Speaker } from "./schema";

/** How a call went, from the chat's point of view. */
export enum CallOutcome {
  /** No end seen yet: still going, or it ended while the app wasn't listening. */
  Started = "started",
  /** Ended without the other person ever joining. */
  Missed = "missed",
  Answered = "answered",
}

export function otherSpeaker(s: Speaker): Speaker {
  return s === "me" ? "them" : "me";
}

export function callOutcome(call: CallEvent, caller: Speaker): CallOutcome {
  if (call.endedAt === undefined) return CallOutcome.Started;
  return call.joined.includes(otherSpeaker(caller)) ? CallOutcome.Answered : CallOutcome.Missed;
}

/** e.g. "45 sec", "12 min", "1 hr 5 min". */
export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 1) return `${Math.max(1, Math.round(ms / 1000))} sec`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

/** The newest actual text (not a call, pin etc.), if any. */
export function lastText<M extends Pick<Message, "event">>(messages: M[]): M | undefined {
  return messages.findLast((m) => !m.event);
}

/**
 * Whether a message says who's waiting on whom: any text, or me calling her (I'm on it).
 * Her calls and anyone's pins don't ask for, or count as, a reply.
 */
export function isTurn(m: Pick<Message, "from" | "event">): boolean {
  return !m.event || (m.from === "me" && m.event.kind === ChatEventKind.Call);
}

export function lastTurn<M extends Pick<Message, "from" | "event">>(messages: M[]): M | undefined {
  return messages.findLast(isTurn);
}

/** What a pin event pinned: from the chat when it's still there, else from the pin list. */
export function pinnedMessage(chat: Chat, externalId: string | undefined): Pick<Pin, "from" | "text"> | undefined {
  if (!externalId) return undefined;
  const inChat = chat.messages.find((m) => m.externalId === externalId);
  if (inChat && !inChat.event) {
    const text = inChat.text || (inChat.images.length ? "[photo]" : "");
    const max = LIMITS.replyPreview;
    return { from: inChat.from, text: text.length > max ? `${text.slice(0, max - 1)}…` : text };
  }
  return chat.pins.find((p) => p.externalId === externalId);
}
