"use client";

import { useEffect, useRef, useState } from "react";
import { DiscordGateway, GatewayStatus, type GatewayHandlers } from "@/lib/discord-gateway";

const LOCK_NAME = "cuckgpt:discord-gateway";

type LiveHandlers = Omit<GatewayHandlers, "onStatus">;

export type LiveStatus = { status: GatewayStatus; detail: string | null };

const OFFLINE: LiveStatus = { status: GatewayStatus.Offline, detail: null };

/**
 * Keeps one live Discord connection per browser: the first tab to grab the lock connects,
 * others wait and take over if that tab closes.
 */
export function useDiscordLive(token: string | null, handlers: LiveHandlers): LiveStatus {
  const [live, setLive] = useState<LiveStatus>(OFFLINE);
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    if (!token) return;
    const abort = new AbortController();

    const run = () =>
      new Promise<void>((resolve) => {
        if (abort.signal.aborted) return resolve();
        const gateway = new DiscordGateway(token, {
          onStatus: (status, detail) => setLive({ status, detail }),
          onReady: () => handlersRef.current.onReady(),
          onMessageCreate: (c, m) => handlersRef.current.onMessageCreate(c, m),
          onMessageUpdate: (p) => handlersRef.current.onMessageUpdate(p),
          onMessageDelete: (c, id) => handlersRef.current.onMessageDelete(c, id),
          onTypingStart: (c, u) => handlersRef.current.onTypingStart(c, u),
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
      const ran = await navigator.locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) return false;
        await run();
        return true;
      });
      if (ran || abort.signal.aborted) return;
      setLive({ status: GatewayStatus.OtherTab, detail: null });
      await navigator.locks.request(LOCK_NAME, { signal: abort.signal }, run);
    }

    acquire().catch(() => {
      // AbortError when the component unmounts while waiting for the lock.
    });
    return () => {
      abort.abort();
      setLive(OFFLINE);
    };
  }, [token]);

  return token ? live : OFFLINE;
}
