"use client";

import { useState, type FormEvent } from "react";
import { Avatar } from "@/components/ui/avatar";
import { discordApi } from "@/lib/discord-client";
import { actions, type DiscordConnection } from "@/lib/store";

export function DiscordSettings({ connection }: { connection: DiscordConnection | null }) {
  const [token, setToken] = useState("");
  const [status, setStatus] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  async function connect(e: FormEvent) {
    e.preventDefault();
    const value = token.trim();
    if (!value) return;
    setStatus({ busy: true, error: null });
    try {
      const me = await discordApi.me(value);
      actions.connectDiscord({ token: value, me });
      setToken("");
      setStatus({ busy: false, error: null });
    } catch (err) {
      setStatus({ busy: false, error: err instanceof Error ? err.message : "Couldn't connect." });
    }
  }

  if (connection) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3">
        <Avatar src={connection.me.avatarUrl} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{connection.me.displayName}</p>
          <p className="truncate text-xs text-muted">Connected as @{connection.me.username}</p>
        </div>
        <button
          type="button"
          onClick={() => actions.disconnectDiscord()}
          className="h-10 rounded-lg border border-line px-3 text-sm font-medium hover:bg-sunken"
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={connect} className="grid gap-3">
      <p className="rounded-lg bg-sunken px-3 py-2.5 text-xs leading-relaxed text-muted">
        This logs in with your personal account token. Discord doesn&apos;t allow automating user
        accounts and bans accounts that do, and sending messages is the riskiest part. Running this on
        your own computer is safer than a hosted deploy. The token stays in this browser and is only
        passed through to Discord.
      </p>
      <label className="grid gap-1.5 text-sm font-medium">
        Account token
        <input
          type="password"
          value={token}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste your token"
          className="h-11 w-full rounded-lg border border-line bg-surface px-3 font-mono text-sm font-normal placeholder:font-sans placeholder:text-muted/70"
        />
      </label>
      {status.error && (
        <p role="alert" className="text-sm text-danger">
          {status.error}
        </p>
      )}
      <button
        type="submit"
        disabled={status.busy || !token.trim()}
        className="h-11 w-fit rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50"
      >
        {status.busy ? "Checking…" : "Connect Discord"}
      </button>
    </form>
  );
}
