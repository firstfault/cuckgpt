"use client";

import { useEffect, useRef, useState } from "react";
import { ChairMark } from "@/components/chair-mark";
import { requestReplies } from "@/lib/generate";
import { actions, chatAccount, readState, useAppState } from "@/lib/store";
import { ChatSourceKind, type Chat, type ReplyOption } from "@/lib/schema";
import { AutopilotBar } from "./autopilot-bar";
import { ChatHeader } from "./chat-header";
import { Composer, type ComposerMode } from "./composer";
import { DiscordImportDialog } from "./discord-import-dialog";
import { MessageList } from "./message-list";
import { Sidebar } from "./sidebar";
import { SuggestionTray } from "./suggestion-tray";
import { IDLE_TRAY, TrayStatus, type Tray } from "./tray";
import { useAutopilot } from "./use-autopilot";
import { OFFLINE } from "./use-discord-live";
import { optionMessages, optionText, useDiscordChat, type OutgoingMessage } from "./use-discord-chat";

/** Wait for her to finish a burst of texts before auto-cooking. */
const AUTO_COOK_DEBOUNCE_MS = 1500;
const BASE_TITLE = "CuckGPT";

export function ChatApp() {
  const app = useAppState();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tray, setTray] = useState<Tray>(IDLE_TRAY);
  const [steer, setSteer] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const autoCookTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cookRef = useRef<() => void>(() => {});
  const menuReturnFocus = useRef<HTMLElement | null>(null);

  // The live-chat events below call into `autopilot`, which is declared after this hook;
  // they only run on later events, by which point it exists.
  const discord = useDiscordChat({
    accounts: app?.discordAccounts ?? [],
    onIncoming: (chatId) => {
      const s = readState();
      if (s.chats.find((c) => c.id === chatId)?.autopilot) {
        autopilot.onTheirMessage(chatId);
        return;
      }
      if (!s.settings.autoCook || chatId !== s.activeChatId || document.hidden) return;
      if (autoCookTimer.current) clearTimeout(autoCookTimer.current);
      autoCookTimer.current = setTimeout(() => cookRef.current(), AUTO_COOK_DEBOUNCE_MS);
    },
    onMineElsewhere: (chatId) => autopilot.onMyMessage(chatId),
    onTyping: (chatId) => autopilot.onTheyTyping(chatId),
  });

  const autopilot = useAutopilot({
    send: (target, messages) => discord.send(target, messages, { simulateTyping: true }),
    notify: setToast,
  });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      menuReturnFocus.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    const onVisible = () => {
      const { activeChatId } = readState();
      if (!document.hidden && activeChatId) actions.markRead(activeChatId);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const totalUnread = app?.chats.reduce((n, c) => n + c.unread, 0) ?? 0;
  useEffect(() => {
    document.title = totalUnread ? `(${totalUnread}) ${BASE_TITLE}` : BASE_TITLE;
  }, [totalUnread]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (autoCookTimer.current) clearTimeout(autoCookTimer.current);
    },
    [],
  );

  useEffect(() => {
    cookRef.current = cook;
  });

  if (!app) {
    return (
      <div className="grid h-full place-items-center">
        <ChairMark className="size-10 text-line" />
      </div>
    );
  }

  const chat = app.chats.find((c) => c.id === app.activeChatId) ?? app.chats[0];
  const account = chatAccount(app, chat);
  // Which of your accounts this chat is on, when that isn't obvious.
  const accountNote =
    chat.source.kind !== ChatSourceKind.Discord
      ? undefined
      : !account
        ? "account not connected"
        : app.discordAccounts.length > 1
          ? `as @${account.me.username}`
          : undefined;
  const isDiscord = chat.source.kind === ChatSourceKind.Discord;
  const visibleTray = tray.status !== TrayStatus.Idle && tray.chatId === chat.id ? tray : IDLE_TRAY;
  const cooking = visibleTray.status === TrayStatus.Loading;
  const setDraft = (chatId: string, text: string) => setDrafts((d) => ({ ...d, [chatId]: text }));

  function openMenu() {
    menuReturnFocus.current = document.activeElement as HTMLElement | null;
    setMenuOpen(true);
  }

  function closeMenu() {
    setMenuOpen(false);
    menuReturnFocus.current?.focus();
  }

  async function cook() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Read straight from the store so a message added in this same tick is included.
    const { settings, chats, activeChatId } = readState();
    const target = chats.find((c) => c.id === activeChatId);
    if (!target) return;

    setTray({ status: TrayStatus.Loading, chatId: target.id });
    try {
      const res = await requestReplies(settings, target, steer, controller.signal);
      setTray({
        status: TrayStatus.Ready,
        chatId: target.id,
        options: res.options,
        bestIndex: res.bestIndex,
        noReply: res.noReply,
        usage: res.usage,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err instanceof Error ? err.message : "Something went wrong.";
      setTray({ status: TrayStatus.Error, chatId: target.id, message });
    }
  }

  async function sendLive(target: Chat, messages: OutgoingMessage[], simulateTyping: boolean) {
    // Replying yourself takes over from any autopilot reply in progress.
    autopilot.onMyMessage(target.id);
    const result = await discord.send(target, messages, { simulateTyping });
    if (result.stopped) {
      if (result.unsent.length) {
        setDraft(target.id, result.unsent.map((m) => m.text).filter(Boolean).join("\n"));
        const n = result.unsent.length;
        setToast(`Stopped. ${n} message${n === 1 ? "" : "s"} not sent; the text is back in the box.`);
      }
      return;
    }
    if (result.error) {
      // Put unsent text back to retry; unsent photos need re-attaching.
      setDraft(target.id, result.unsent.map((m) => m.text).filter(Boolean).join("\n"));
      const lostPhotos = result.unsent.some((m) => m.images.length > 0);
      setToast(`Not sent: ${result.error}${lostPhotos ? " Re-attach the photo to retry." : ""}`);
    }
  }

  async function pickOption(option: ReplyOption) {
    setTray(IDLE_TRAY);
    setSteer("");
    if (isDiscord) {
      await sendLive(chat, optionMessages(option), true);
      return;
    }
    for (const message of optionMessages(option)) actions.addMessage(chat.id, "me", message.text);
    try {
      await navigator.clipboard.writeText(optionText(option));
      setToast("Copied. Paste it in your real chat.");
    } catch {
      setToast("Added to the chat. Copying failed, so grab it manually.");
    }
  }

  function editOption(option: ReplyOption) {
    setTray(IDLE_TRAY);
    setDraft(chat.id, optionText(option));
  }

  async function syncActive() {
    try {
      const added = await discord.sync(chat);
      setToast(added ? `${added} new message${added === 1 ? "" : "s"} from Discord.` : "Already up to date.");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Sync failed.");
    }
  }

  function toggleAutopilot() {
    if (chat.autopilot) {
      autopilot.disable(chat.id);
      return;
    }
    const name = chat.name.trim() || "her";
    const ok = window.confirm(
      `Autopilot will reply to ${name} as you on Discord without asking first. ` +
        "Each reply shows a countdown so you can skip it. Turn it on?",
    );
    if (!ok) return;
    setTray(IDLE_TRAY);
    autopilot.enable(chat.id);
  }

  function selectChat(id: string) {
    actions.selectChat(id);
    setSteer("");
    setMenuOpen(false);
  }

  function newChat() {
    actions.newChat();
    setSteer("");
    setMenuOpen(false);
  }

  const composerMode: ComposerMode =
    chat.source.kind === ChatSourceKind.Discord
      ? {
          kind: ChatSourceKind.Discord,
          username: chat.source.username,
          sending: discord.isSending(chat.id),
          onSend: (text, images) => void sendLive(chat, [{ text, images }], false),
        }
      : {
          kind: ChatSourceKind.Manual,
          contactName: chat.name.trim() || "Her",
          onAdd: (from, text, images) => {
            if (!actions.addMessage(chat.id, from, text, images)) {
              setToast("Storage is full: this message won't survive a reload. Delete old chats or photos.");
            }
          },
        };

  const sidebarProps = {
    chats: app.chats,
    activeId: chat.id,
    onSelect: selectChat,
    onNew: newChat,
    onImport: () => {
      setMenuOpen(false);
      setImportOpen(true);
    },
    accounts: app.discordAccounts.map((a) => ({
      id: a.me.id,
      username: a.me.username,
      live: discord.live[a.me.id] ?? OFFLINE,
    })),
  };

  return (
    <div className="flex h-dvh">
      <div className="hidden md:block">
        <Sidebar {...sidebarProps} />
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Chats">
          <button
            type="button"
            aria-label="Close chat list"
            tabIndex={-1}
            onClick={closeMenu}
            className="absolute inset-0 bg-black/40"
          />
          <div className="animate-rise relative h-full w-72 max-w-[85vw] shadow-xl">
            <Sidebar {...sidebarProps} onClose={closeMenu} />
          </div>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          key={`header-${chat.id}`}
          chat={chat}
          accountNote={accountNote}
          syncing={discord.syncingChatId === chat.id}
          onSync={syncActive}
          onToggleAutopilot={toggleAutopilot}
          onOpenMenu={openMenu}
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          <MessageList
            chat={chat}
            pending={discord.pendingFor(chat.id)}
            onStopSending={() => discord.stopSending(chat.id)}
            typing={discord.isTyping(chat)}
          />
        </div>

        <SuggestionTray
          tray={visibleTray}
          skeletonCount={app.settings.variants}
          onUse={pickOption}
          onEdit={isDiscord ? editOption : undefined}
          onReroll={cook}
          onDismiss={() => setTray(IDLE_TRAY)}
        />

        {chat.autopilot && (
          <AutopilotBar
            name={chat.name.trim() || "her"}
            run={autopilot.runs[chat.id]}
            onSendNow={() => autopilot.sendNow(chat.id)}
            onSkip={() => autopilot.skip(chat.id)}
            onRetry={() => autopilot.retry(chat.id)}
            onStop={() => discord.stopSending(chat.id)}
            onTurnOff={() => autopilot.disable(chat.id)}
          />
        )}

        <Composer
          key={`composer-${chat.id}`}
          mode={composerMode}
          text={drafts[chat.id] ?? ""}
          onTextChange={(text) => setDraft(chat.id, text)}
          cooking={cooking}
          steer={steer}
          onSteerChange={setSteer}
          onCook={cook}
        />
      </main>

      <DiscordImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        accounts={app.discordAccounts}
        chats={app.chats}
      />

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-28 z-50 flex justify-center px-4">
        {toast && (
          <p className="animate-rise rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-lg">
            {toast}
          </p>
        )}
      </div>
    </div>
  );
}
