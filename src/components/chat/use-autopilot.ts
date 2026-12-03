"use client";

import { useEffect, useRef, useState } from "react";
import { requestReplies } from "@/lib/generate";
import { delayRange, type Chat, type ReplyOption } from "@/lib/schema";
import { lastTurn } from "@/lib/chat-events";
import { actions, readState } from "@/lib/store";
import { optionMessages, type OutgoingMessage, type SendResult } from "./use-discord-chat";

/**
 * Autopilot: when she texts in a chat with autopilot on, wait for her to finish,
 * write replies, take the model's best pick, wait a human-looking gap, then send it.
 * Every step can be cut short: she texts again (start over), you reply yourself (stand down),
 * or you skip / send now from the status bar.
 */

export enum AutopilotPhase {
  /** Her burst of texts may not be over yet. */
  Waiting = "waiting",
  Writing = "writing",
  /** Reply chosen; counting down to a natural-looking send time. */
  Scheduled = "scheduled",
  Sending = "sending",
  /** Writing or sending failed; stays visible until retried or she texts again. */
  Failed = "failed",
  /** The model judged it's better not to answer; stays until she texts again. */
  LeftIt = "left_it",
}

export type AutopilotRun =
  | { phase: AutopilotPhase.Waiting }
  | { phase: AutopilotPhase.Writing }
  | { phase: AutopilotPhase.Scheduled; option: ReplyOption; sendAt: number }
  | { phase: AutopilotPhase.Sending; option: ReplyOption }
  | { phase: AutopilotPhase.Failed; message: string }
  | { phase: AutopilotPhase.LeftIt; reason: string; option: ReplyOption };

/**
 * Discord re-sends TYPING_START about every 10s while she types, so waiting less than this
 * while she's typing would start a reply mid-sentence.
 */
const MIN_SETTLE_WHILE_TYPING_MS = 11_000;
const MAX_SENDS_PER_HOUR = 20;
const HOUR_MS = 3_600_000;

function timing() {
  return readState().settings.autopilot;
}

function settleMs(): number {
  const t = timing();
  return t.waitForHer ? t.settleSeconds * 1000 : 0;
}

type Options = {
  send: (chat: Chat, messages: OutgoingMessage[]) => Promise<SendResult>;
  notify: (message: string) => void;
};

function findChat(chatId: string): Chat | undefined {
  return readState().chats.find((c) => c.id === chatId);
}

function randomDelayMs(): number {
  const t = timing();
  if (!t.delayBeforeSending) return 0;
  const [min, max] = delayRange(t);
  return (min + Math.random() * (max - min)) * 1000;
}

export function useAutopilot({ send, notify }: Options) {
  const [runs, setRuns] = useState<Readonly<Record<string, AutopilotRun>>>({});
  const runsRef = useRef<Record<string, AutopilotRun>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const aborts = useRef(new Map<string, AbortController>());
  const sendLog = useRef(new Map<string, number[]>());
  /** She texted while a reply was mid-send: answer again once it's out. */
  const rerun = useRef(new Set<string>());
  const deps = useRef({ send, notify });

  useEffect(() => {
    deps.current = { send, notify };
  });

  useEffect(() => {
    const t = timers.current;
    const a = aborts.current;
    return () => {
      t.forEach(clearTimeout);
      a.forEach((c) => c.abort());
    };
  }, []);

  function setRun(chatId: string, run: AutopilotRun | null) {
    const next = { ...runsRef.current };
    if (run) next[chatId] = run;
    else delete next[chatId];
    runsRef.current = next;
    setRuns(next);
  }

  function stopWork(chatId: string) {
    clearTimeout(timers.current.get(chatId));
    timers.current.delete(chatId);
    aborts.current.get(chatId)?.abort();
    aborts.current.delete(chatId);
  }

  function cancel(chatId: string) {
    stopWork(chatId);
    rerun.current.delete(chatId);
    setRun(chatId, null);
  }

  function fail(chatId: string, message: string) {
    stopWork(chatId);
    rerun.current.delete(chatId);
    setRun(chatId, { phase: AutopilotPhase.Failed, message });
    deps.current.notify(`Autopilot: ${message}`);
  }

  function after(chatId: string, ms: number, fn: () => void) {
    clearTimeout(timers.current.get(chatId));
    timers.current.set(chatId, setTimeout(fn, ms));
  }

  function waitForHer(chatId: string, ms: number) {
    stopWork(chatId);
    setRun(chatId, { phase: AutopilotPhase.Waiting });
    after(chatId, ms, () => void write(chatId));
  }

  function recentSends(chatId: string): number[] {
    const cutoff = Date.now() - HOUR_MS;
    const recent = (sendLog.current.get(chatId) ?? []).filter((t) => t > cutoff);
    sendLog.current.set(chatId, recent);
    return recent;
  }

  async function write(chatId: string) {
    const chat = findChat(chatId);
    if (!chat?.autopilot) return cancel(chatId);
    const name = chat.name.trim() || "her";

    if (recentSends(chatId).length >= MAX_SENDS_PER_HOUR) {
      actions.setAutopilot(chatId, false);
      cancel(chatId);
      deps.current.notify(`Autopilot paused for ${name}: ${MAX_SENDS_PER_HOUR} replies in the last hour.`);
      return;
    }

    const controller = new AbortController();
    aborts.current.set(chatId, controller);
    setRun(chatId, { phase: AutopilotPhase.Writing });

    let option: ReplyOption;
    try {
      const res = await requestReplies(readState().settings, chat, "", controller.signal);
      option = res.options[res.bestIndex];
      if (res.noReply) {
        // Nothing to send; the best option stays at hand in case you answer anyway.
        aborts.current.delete(chatId);
        setRun(chatId, { phase: AutopilotPhase.LeftIt, reason: res.noReply, option });
        return;
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      fail(chatId, `Couldn't write a reply to ${name}: ${err instanceof Error ? err.message : "unknown error"}`);
      return;
    }
    aborts.current.delete(chatId);

    const delay = randomDelayMs();
    if (delay <= 0) return fire(chatId, option);
    setRun(chatId, { phase: AutopilotPhase.Scheduled, option, sendAt: Date.now() + delay });
    after(chatId, delay, () => void fire(chatId, option));
  }

  async function fire(chatId: string, option: ReplyOption) {
    stopWork(chatId);
    const chat = findChat(chatId);
    if (!chat?.autopilot) return cancel(chatId);

    setRun(chatId, { phase: AutopilotPhase.Sending, option });
    sendLog.current.set(chatId, [...recentSends(chatId), Date.now()]);
    const result = await deps.current.send(chat, optionMessages(option));
    setRun(chatId, null);

    if (result.stopped) {
      rerun.current.delete(chatId);
      return;
    }
    if (result.error) {
      rerun.current.delete(chatId);
      fail(chatId, `Couldn't send: ${result.error}`);
      return;
    }
    if (rerun.current.delete(chatId)) waitForHer(chatId, settleMs());
  }

  return {
    runs,

    /** She sent a message in this chat. */
    onTheirMessage(chatId: string) {
      if (!findChat(chatId)?.autopilot) return;
      if (runsRef.current[chatId]?.phase === AutopilotPhase.Sending) {
        rerun.current.add(chatId);
        return;
      }
      waitForHer(chatId, settleMs());
    },

    /** She's typing: whatever was planned may be out of date, so wait for her. */
    onTheyTyping(chatId: string) {
      const run = runsRef.current[chatId];
      // After leaving it, only an actual text from her starts a new reply.
      if (!run || run.phase === AutopilotPhase.Sending || run.phase === AutopilotPhase.LeftIt) return;
      if (!timing().waitForHer) return;
      waitForHer(chatId, Math.max(settleMs(), MIN_SETTLE_WHILE_TYPING_MS));
    },

    /** You replied yourself (here or on another device): stand down for this turn. */
    onMyMessage(chatId: string) {
      const run = runsRef.current[chatId];
      if (run && run.phase !== AutopilotPhase.Sending) cancel(chatId);
    },

    /** Send the scheduled reply now, or answer after all when autopilot left it. */
    sendNow(chatId: string) {
      const run = runsRef.current[chatId];
      if (run?.phase === AutopilotPhase.Scheduled || run?.phase === AutopilotPhase.LeftIt) {
        void fire(chatId, run.option);
      }
    },

    skip: cancel,

    /** Try the failed reply again right away. */
    retry(chatId: string) {
      if (runsRef.current[chatId]?.phase === AutopilotPhase.Failed) void write(chatId);
    },

    enable(chatId: string) {
      actions.setAutopilot(chatId, true);
      // If she's already waiting on a reply, answer it.
      const chat = findChat(chatId);
      if (chat && lastTurn(chat.messages)?.from === "them") waitForHer(chatId, settleMs());
    },

    disable(chatId: string) {
      actions.setAutopilot(chatId, false);
      cancel(chatId);
    },
  };
}
