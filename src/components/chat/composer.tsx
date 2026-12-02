"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { ImagePlus, X } from "lucide-react";
import Image from "next/image";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/cn";
import { toImageRef } from "@/lib/image-file";
import { ChatSourceKind, LIMITS, type ImageRef, type Speaker } from "@/lib/schema";

const VIBES = ["flirty", "apologize", "make plans", "hype her up", "keep it dry", "change the subject"];

/** Manual chats log both sides by hand; Discord chats send for real and receive live. */
export type ComposerMode =
  | {
      kind: ChatSourceKind.Manual;
      contactName: string;
      onAdd: (from: Speaker, text: string, images: ImageRef[]) => void;
    }
  | {
      kind: ChatSourceKind.Discord;
      username: string;
      sending: boolean;
      onSend: (text: string, images: ImageRef[]) => void;
    };

type Props = {
  mode: ComposerMode;
  text: string;
  onTextChange: (text: string) => void;
  cooking: boolean;
  steer: string;
  onSteerChange: (steer: string) => void;
  onCook: () => void;
};

type Action = { label: string; disabled: boolean; run: (text: string, images: ImageRef[]) => void };

export function Composer({ mode, text, onTextChange, cooking, steer, onSteerChange, onCook }: Props) {
  const [from, setFrom] = useState<Speaker>("them");
  const [images, setImages] = useState<ImageRef[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hasContent = text.trim().length > 0 || images.length > 0;

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  async function addFiles(files: File[]) {
    const room = LIMITS.imagesPerMessage - images.length;
    const picked = files.filter((f) => f.type.startsWith("image/"));
    if (!picked.length) return;
    setImageError(picked.length > room ? `Up to ${LIMITS.imagesPerMessage} photos per message.` : null);
    try {
      const refs = await Promise.all(picked.slice(0, Math.max(0, room)).map(toImageRef));
      setImages((prev) => [...prev, ...refs].slice(0, LIMITS.imagesPerMessage));
    } catch (err) {
      setImageError(err instanceof Error ? err.message : "Couldn't add that image.");
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
  }

  const cook: Action = { label: cooking ? "Cooking…" : "Cook reply", disabled: cooking, run: onCook };

  function resolveAction(): Action {
    if (!hasContent) return cook;
    if (mode.kind === ChatSourceKind.Discord) {
      return { label: mode.sending ? "Sending…" : "Send", disabled: mode.sending, run: mode.onSend };
    }
    if (from === "me") return { label: "Add", disabled: false, run: (t, imgs) => mode.onAdd("me", t, imgs) };
    return {
      label: cooking ? "Cooking…" : "Add + cook",
      disabled: cooking,
      run: (t, imgs) => {
        mode.onAdd("them", t, imgs);
        onCook();
      },
    };
  }
  const action = resolveAction();

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (action.disabled) return;
    const value = text.trim();
    const attached = images;
    if (value) onTextChange("");
    setImages([]);
    setImageError(null);
    action.run(value, attached);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  const discord = mode.kind === ChatSourceKind.Discord;
  const placeholder = discord
    ? `Message @${mode.username}`
    : from === "them"
      ? "Paste her latest message…"
      : "Something you already sent…";

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-2xl px-4 pb-4">
      <div className="rounded-2xl border border-line bg-surface p-2 transition-colors focus-within:border-ink/60">
        {mode.kind === ChatSourceKind.Manual && (
          <div className="flex items-center gap-2 px-1 pb-2">
            <span className="text-xs font-medium text-muted" aria-hidden>
              From
            </span>
            <Segmented
              label="Who sent this message"
              size="sm"
              value={from}
              onChange={setFrom}
              options={[
                { value: "them", label: mode.contactName },
                { value: "me", label: "Me" },
              ]}
            />
          </div>
        )}

        {images.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-1 pb-2" aria-label="Attached photos">
            {images.map((image, i) => (
              <li key={i} className="relative">
                <Image
                  src={image.src}
                  alt={image.name ?? `Photo ${i + 1}`}
                  width={64}
                  height={64}
                  unoptimized
                  className="size-16 rounded-lg object-cover"
                />
                <button
                  type="button"
                  onClick={() => setImages((prev) => prev.filter((_, j) => j !== i))}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-ink text-paper"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {imageError && (
          <p role="alert" className="px-2 pb-1 text-xs text-danger">
            {imageError}
          </p>
        )}

        <textarea
          onPaste={onPaste}
          ref={textRef}
          value={text}
          rows={1}
          maxLength={discord ? LIMITS.discordMessage : LIMITS.messageText}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label={discord ? "Message to send on Discord" : from === "them" ? "Message from her" : "Message you sent"}
          placeholder={placeholder}
          className="block w-full resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-muted/70 focus-visible:outline-none"
        />

        <div className="flex items-center gap-2 pt-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach photos"
            className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink"
          >
            <ImagePlus className="size-5" />
          </button>
          <input
            value={steer}
            maxLength={LIMITS.steer}
            onChange={(e) => onSteerChange(e.target.value)}
            aria-label="Direction for the reply (optional)"
            placeholder="Direction (optional)"
            className="h-10 min-w-0 flex-1 rounded-lg bg-sunken px-3 text-sm outline-none placeholder:text-muted/80 focus-visible:outline-2 focus-visible:outline-ink"
          />
          <button
            type="submit"
            disabled={action.disabled}
            className="h-10 shrink-0 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {action.label}
          </button>
        </div>
      </div>

      <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Quick directions">
        {VIBES.map((vibe) => {
          const active = steer === vibe;
          return (
            <button
              key={vibe}
              type="button"
              aria-pressed={active}
              onClick={() => {
                onSteerChange(active ? "" : vibe);
                textRef.current?.focus();
              }}
              className={cn(
                "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition-colors",
                active
                  ? "border-ink bg-ink text-paper"
                  : "border-line text-muted hover:border-ink/40 hover:text-ink",
              )}
            >
              {vibe}
            </button>
          );
        })}
      </div>
    </form>
  );
}
