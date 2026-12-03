"use client";

import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { discordApi } from "@/lib/discord-client";
import { actions, type DiscordConnection } from "@/lib/store";

type Status = { busy: boolean; error: string | null; note: string | null };

export function DiscordSettings({ accounts }: { accounts: DiscordConnection[] }) {
  const [token, setToken] = useState("");
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState<Status>({ busy: false, error: null, note: null });
  const showForm = adding || accounts.length === 0;

  async function connect(e: FormEvent) {
    e.preventDefault();
    const value = token.trim();
    if (!value) return;
    setStatus({ busy: true, error: null, note: null });
    try {
      const me = await discordApi.me(value);
      const existing = accounts.some((a) => a.me.id === me.id);
      actions.connectDiscord({ token: value, me });
      setToken("");
      setAdding(false);
      setStatus({ busy: false, error: null, note: existing ? `Updated the token for @${me.username}.` : null });
    } catch (err) {
      setStatus({ busy: false, error: err instanceof Error ? err.message : "Couldn't connect.", note: null });
    }
  }

  function disconnect(account: DiscordConnection) {
    const ok = window.confirm(
      `Disconnect @${account.me.username}? Its chats stay, but they can't send or receive until you add it again.`,
    );
    if (ok) actions.disconnectDiscord(account.me.id);
  }

  return (
    <div className="grid gap-3">
      {accounts.length > 0 && (
        <ul className="grid gap-2" aria-label="Connected Discord accounts">
          {accounts.map((account) => (
            <li
              key={account.me.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3"
            >
              <Avatar src={account.me.avatarUrl} size={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{account.me.displayName}</p>
                <p className="truncate text-xs text-muted">@{account.me.username}</p>
              </div>
              <button
                type="button"
                onClick={() => disconnect(account)}
                className="h-10 rounded-lg border border-line px-3 text-sm font-medium hover:bg-sunken"
              >
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}

      {status.note && (
        <p role="status" className="text-sm text-muted">
          {status.note}
        </p>
      )}

      {showForm ? (
        <form onSubmit={connect} className="grid gap-3">
          {accounts.length === 0 && (
            <p className="rounded-lg bg-sunken px-3 py-2.5 text-xs leading-relaxed text-muted">
              This logs in with your personal account token. Discord doesn&apos;t allow automating user
              accounts and bans accounts that do, and sending messages is the riskiest part. Running this
              on your own computer is safer than a hosted deploy. Tokens stay in this browser and are only
              passed through to Discord.
            </p>
          )}
          <label className="grid gap-1.5 text-sm font-medium">
            {accounts.length === 0 ? "Account token" : "Another account's token"}
            <input
              type="password"
              value={token}
              autoComplete="off"
              spellCheck={false}
              autoFocus={adding}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste a token"
              className="h-11 w-full rounded-lg border border-line bg-surface px-3 font-mono text-sm font-normal placeholder:font-sans placeholder:text-muted/70"
            />
          </label>
          {status.error && (
            <p role="alert" className="text-sm text-danger">
              {status.error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={status.busy || !token.trim()}
              className="h-11 w-fit rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50"
            >
              {status.busy ? "Checking…" : accounts.length === 0 ? "Connect Discord" : "Add account"}
            </button>
            {accounts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAdding(false);
                  setToken("");
                  setStatus({ busy: false, error: null, note: null });
                }}
                className="h-11 rounded-lg px-3 text-sm font-medium text-muted hover:bg-sunken hover:text-ink"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setAdding(true);
            setStatus({ busy: false, error: null, note: null });
          }}
          className="flex h-11 w-fit items-center gap-2 rounded-lg border border-line px-3 text-sm font-medium hover:bg-sunken"
        >
          <Plus className="size-4" aria-hidden />
          Add another account
        </button>
      )}
    </div>
  );
}
