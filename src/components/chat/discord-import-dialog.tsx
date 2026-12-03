"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/cn";
import type { DiscordDm } from "@/lib/discord";
import { discordApi } from "@/lib/discord-client";
import type { Chat } from "@/lib/schema";
import { actions, findDiscordChat, type DiscordConnection } from "@/lib/store";

type Props = {
  open: boolean;
  onClose: () => void;
  accounts: DiscordConnection[];
  chats: Chat[];
};

type DmList =
  | { status: "loading" }
  | { status: "ready"; dms: DiscordDm[] }
  | { status: "error"; message: string };

export function DiscordImportDialog({ open, onClose, accounts, chats }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const account = accounts.find((a) => a.me.id === pickedId) ?? accounts[0];

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="discord-import-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between border-b border-line py-2 pl-4 pr-2">
        <h2 id="discord-import-title" className="font-semibold">
          Import from Discord
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-11 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink"
        >
          <X className="size-5" />
        </button>
      </div>
      {open && accounts.length > 1 && account && (
        <div className="px-3 pt-3">
          <Segmented
            label="Import from which account"
            size="sm"
            value={account.me.id}
            onChange={setPickedId}
            options={accounts.map((a) => ({ value: a.me.id, label: `@${a.me.username}` }))}
          />
        </div>
      )}
      {open &&
        (account ? (
          <DmPicker key={account.me.id} account={account} accounts={accounts} chats={chats} onDone={onClose} />
        ) : (
          <div className="px-4 py-6 text-sm">
            <p className="text-muted">Connect your Discord account first, then pick who to import.</p>
            <Link
              href="/settings"
              className="mt-4 inline-flex h-11 items-center rounded-lg bg-ink px-4 font-semibold text-paper"
            >
              Open settings
            </Link>
          </div>
        ))}
    </dialog>
  );
}

function DmPicker({
  account,
  accounts,
  chats,
  onDone,
}: {
  account: DiscordConnection;
  accounts: DiscordConnection[];
  chats: Chat[];
  onDone: () => void;
}) {
  const accountId = account.me.id;
  const state = { chats, discordAccounts: accounts };
  const [list, setList] = useState<DmList>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    discordApi
      .dms(account.token, controller.signal)
      .then((dms) => setList({ status: "ready", dms }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setList({ status: "error", message: err instanceof Error ? err.message : "Couldn't load DMs." });
      });
    return () => controller.abort();
  }, [account.token]);

  async function pick(dm: DiscordDm) {
    const existing = findDiscordChat(state, accountId, dm.channelId);
    if (existing) {
      actions.selectChat(existing.id);
      onDone();
      return;
    }
    setImporting(dm.channelId);
    setImportError(null);
    try {
      const [history, pins] = await Promise.all([
        discordApi.history(account.token, dm.channelId),
        // Pins are extra context; the chat still imports without them.
        discordApi.pins(account.token, dm.channelId).catch(() => []),
      ]);
      actions.importDiscordChat(accountId, dm, history, pins);
      onDone();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setImporting(null);
    }
  }

  const q = query.trim().toLowerCase();
  const dms =
    list.status === "ready"
      ? list.dms.filter(
          (dm) => !q || dm.user.displayName.toLowerCase().includes(q) || dm.user.username.toLowerCase().includes(q),
        )
      : [];

  return (
    <div className="grid gap-3 p-3">
      <label className="relative block">
        <span className="sr-only">Search DMs</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name"
          className="h-11 w-full rounded-lg border border-line bg-paper pl-9 pr-3 text-[15px] placeholder:text-muted/70"
        />
      </label>

      {importError && (
        <p role="alert" className="px-1 text-sm text-danger">
          {importError}
        </p>
      )}

      <div className="max-h-[min(60vh,28rem)] overflow-y-auto" aria-busy={list.status === "loading"}>
        {list.status === "loading" && (
          <ul className="grid gap-1" aria-label="Loading DMs">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 px-2 py-2">
                <span className="size-9 animate-pulse rounded-full bg-sunken" />
                <span className="h-3 w-32 animate-pulse rounded bg-sunken" />
              </li>
            ))}
          </ul>
        )}

        {list.status === "error" && (
          <p role="alert" className="px-2 py-6 text-center text-sm text-danger">
            {list.message}
          </p>
        )}

        {list.status === "ready" && dms.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted">
            {q ? `No DMs match “${query.trim()}”.` : "No direct messages on this account yet."}
          </p>
        )}

        {list.status === "ready" && dms.length > 0 && (
          <ul className="grid gap-0.5">
            {dms.map((dm) => {
              const imported = Boolean(findDiscordChat(state, accountId, dm.channelId));
              const busy = importing === dm.channelId;
              return (
                <li key={dm.channelId}>
                  <button
                    type="button"
                    disabled={importing !== null}
                    onClick={() => pick(dm)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-sunken disabled:cursor-wait",
                      importing !== null && !busy && "opacity-50",
                    )}
                  >
                    <Avatar src={dm.user.avatarUrl} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{dm.user.displayName}</span>
                      <span className="block truncate text-xs text-muted">@{dm.user.username}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted">
                      {busy ? "Importing…" : imported ? "Open" : "Import"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
