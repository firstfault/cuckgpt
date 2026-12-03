"use client";

import { useEffect, useRef, useState } from "react";
import type { RawMessage } from "@/lib/discord";
import { DiscordGateway, GatewayStatus, type MessagePatch, type ReactionEvent } from "@/lib/discord-gateway";

const LOCK_PREFIX = "cuckgpt:discord-gateway";

export type LiveAccount = { id: string; token: string };

/** Gateway events, tagged with the connected account they arrived on. */
export type LiveHandlers = {
  /** A brand-new session (not a resume): events may have been missed, so catch up. */
  onReady: (accountId: string) => void;
  onMessageCreate: (accountId: string, channelId: string, message: RawMessage) => void;
  onMessageUpdate: (accountId: string, patch: MessagePatch) => void;
  onMessageDelete: (accountId: string, channelId: string, messageId: string) => void;
  onTypingStart: (accountId: string, channelId: string, userId: string) => void;
  onReaction: (accountId: string, event: ReactionEvent) => void;
  onPinsUpdate: (accountId: string, channelId: string) => void;
};

export type LiveStatus = { status: GatewayStatus; detail: string | null };

export const OFFLINE: LiveStatus = { status: GatewayStatus.Offline, detail: null };

/**
 * One live Discord connection per connected account. Each account has its own lock, so in a
 * browser with several tabs open, exactly one tab holds each account's connection; the others
 * wait and take over if that tab closes.
 */
export function useDiscordLive(accounts: LiveAccount[], handlers: LiveHandlers): Record<string, LiveStatus> {
  const [statuses, setStatuses] = useState<Record<string, LiveStatus>>({});
  const handlersRef = useRef(handlers);
  const accountsRef = useRef(accounts);

  useEffect(() => {
    handlersRef.current = handlers;
    accountsRef.current = accounts;
  });

  // Reconnect only when the set of accounts or one of their tokens changes.
  const key = accounts
    .map((a) => `${a.id}:${a.token}`)
    .sort()
    .join("|");

  useEffect(() => {
    if (!key) return;
    const setStatus = (id: string, live: LiveStatus) => setStatuses((prev) => ({ ...prev, [id]: live }));
    const stops = accountsRef.current.map((account) => connect(account, handlersRef, setStatus));
    return () => {
      stops.forEach((stop) => stop());
      setStatuses({});
    };
  }, [key]);

  return Object.fromEntries(accounts.map((a) => [a.id, statuses[a.id] ?? OFFLINE]));
}

/** Holds one account's connection (once its lock is ours) until the returned stop is called. */
function connect(
  account: LiveAccount,
  handlersRef: { current: LiveHandlers },
  setStatus: (id: string, live: LiveStatus) => void,
): () => void {
  const abort = new AbortController();
  const lockName = `${LOCK_PREFIX}:${account.id}`;
  const h = () => handlersRef.current;

  const run = () =>
    new Promise<void>((resolve) => {
      if (abort.signal.aborted) return resolve();
      const gateway = new DiscordGateway(account.token, {
        onStatus: (status, detail) => setStatus(account.id, { status, detail }),
        onReady: () => h().onReady(account.id),
        onMessageCreate: (c, m) => h().onMessageCreate(account.id, c, m),
        onMessageUpdate: (p) => h().onMessageUpdate(account.id, p),
        onMessageDelete: (c, id) => h().onMessageDelete(account.id, c, id),
        onTypingStart: (c, u) => h().onTypingStart(account.id, c, u),
        onReaction: (e) => h().onReaction(account.id, e),
        onPinsUpdate: (c) => h().onPinsUpdate(account.id, c),
      });
      gateway.start();
      abort.signal.addEventListener(
        "abort",
        () => {
          gateway.stop();
          resolve();
        },
        { once: true },
      );
    });

  async function acquire() {
    if (!("locks" in navigator)) return run();
    const ran = await navigator.locks.request(lockName, { ifAvailable: true }, async (lock) => {
      if (!lock) return false;
      await run();
      return true;
    });
    if (ran || abort.signal.aborted) return;
    setStatus(account.id, { status: GatewayStatus.OtherTab, detail: null });
    await navigator.locks.request(lockName, { signal: abort.signal }, run);
  }

  acquire().catch(() => {
    // AbortError when stopped while waiting for the lock.
  });
  return () => abort.abort();
}
