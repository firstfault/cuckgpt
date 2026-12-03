"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { ChairMark, Wordmark } from "@/components/chair-mark";
import { SecondsInput } from "@/components/ui/seconds-input";
import { Segmented } from "@/components/ui/segmented";
import { DiscordSettings } from "./discord-settings";
import { cn } from "@/lib/cn";
import { EFFORT_LABELS, Effort, MODELS, ModelId } from "@/lib/models";
import { actions, newId, useAppState } from "@/lib/store";
import {
  Casing,
  EmojiLevel,
  LIMITS,
  ReplyLength,
  type AutopilotTiming,
  type Example,
  type Settings,
} from "@/lib/schema";

const CASING_LABELS: Record<Casing, string> = { lowercase: "all lowercase", natural: "Normal caps" };
const EMOJI_LABELS: Record<EmojiLevel, string> = { none: "None", light: "Rare", heavy: "Plenty" };
const LENGTH_LABELS: Record<ReplyLength, string> = { short: "Short", match: "Match hers", long: "Longer" };
/** One-tap fills for the reply delay range (seconds). */
const DELAY_PRESETS = [
  { label: "Quick", minDelaySeconds: 3, maxDelaySeconds: 12 },
  { label: "Natural", minDelaySeconds: 15, maxDelaySeconds: 75 },
  { label: "Slow", minDelaySeconds: 60, maxDelaySeconds: 240 },
] as const;

function optionsFrom<T extends string>(values: readonly T[], labels: Record<T, string>) {
  return values.map((value) => ({ value, label: labels[value] }));
}

const VARIANT_OPTIONS = Array.from({ length: LIMITS.variantsMax }, (_, i) => ({
  value: i + 1,
  label: String(i + 1),
}));

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-5 border-t border-line py-8 first:border-t-0 first:pt-2 md:grid-cols-[14rem_1fr] md:gap-10">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      <div className="grid min-w-0 gap-6">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

const inputClass =
  "w-full rounded-lg border border-line bg-surface px-3 text-[15px] placeholder:text-muted/70 focus-visible:border-ink/40";

export function SettingsForm() {
  const app = useAppState();

  if (!app) {
    return (
      <div className="grid h-dvh place-items-center">
        <ChairMark className="size-10 text-line" />
      </div>
    );
  }

  const s = app.settings;
  const set = (patch: Partial<Settings>) => actions.updateSettings(patch);

  const setExample = (id: string, patch: Partial<Example>) =>
    set({ examples: s.examples.map((e) => (e.id === id ? { ...e, ...patch } : e)) });

  function clearChats() {
    const ok = window.confirm("Delete every chat on this device? Your settings stay. This can't be undone.");
    if (ok) actions.clearChats();
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-3 px-4">
          <Link
            href="/"
            className="flex h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted hover:bg-sunken hover:text-ink"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Chats
          </Link>
          <div className="ml-auto">
            <Wordmark />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 pb-24 pt-8">
        <h1 className="text-3xl font-bold tracking-tight">Voice &amp; settings</h1>
        <p className="mt-1 text-sm text-muted">Saved automatically, only in this browser.</p>

        <div className="mt-8">
          <Section
            title="Your voice"
            description="This is the prompt. Describe how you text and it writes like you."
          >
            <Field label="Your name">
              <input
                value={s.myName}
                maxLength={LIMITS.name}
                onChange={(e) => set({ myName: e.target.value })}
                placeholder="Your name"
                className={cn(inputClass, "h-11 max-w-xs")}
              />
            </Field>
            <Field
              label="How you text"
              hint="Slang, punctuation, pet names, how you flirt, how you argue, things you'd never say."
            >
              <textarea
                value={s.voicePrompt}
                maxLength={LIMITS.voicePrompt}
                rows={10}
                onChange={(e) => set({ voicePrompt: e.target.value })}
                placeholder="Describe your texting style…"
                className={cn(inputClass, "resize-y py-2.5 font-normal leading-relaxed")}
              />
              <p className="text-right text-xs text-muted">
                {s.voicePrompt.length.toLocaleString()} / {LIMITS.voicePrompt.toLocaleString()}
              </p>
            </Field>
          </Section>

          <Section
            title="Examples"
            description="Real exchanges teach your rhythm better than any description. Paste a few of your actual texts."
          >
            {s.examples.length === 0 && (
              <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                No examples yet. Add a message she sent and what you replied.
              </p>
            )}
            <ol className="grid gap-3">
              {s.examples.map((ex, i) => (
                <li key={ex.id} className="rounded-xl border border-line bg-surface p-3">
                  <div className="flex items-center justify-between pb-2">
                    <span className="text-xs font-medium text-muted">Example {i + 1}</span>
                    <button
                      type="button"
                      onClick={() => set({ examples: s.examples.filter((e) => e.id !== ex.id) })}
                      aria-label={`Remove example ${i + 1}`}
                      className="grid size-9 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-danger"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs font-medium text-muted">
                      She said (optional)
                      <textarea
                        value={ex.them}
                        rows={2}
                        maxLength={LIMITS.exampleText}
                        onChange={(e) => setExample(ex.id, { them: e.target.value })}
                        className="resize-y rounded-lg border border-line bg-paper px-3 py-2 text-[15px] font-normal text-ink"
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-medium text-muted">
                      You replied
                      <textarea
                        value={ex.me}
                        rows={2}
                        maxLength={LIMITS.exampleText}
                        onChange={(e) => setExample(ex.id, { me: e.target.value })}
                        className="resize-y rounded-lg border border-line bg-paper px-3 py-2 text-[15px] font-normal text-ink"
                      />
                    </label>
                  </div>
                </li>
              ))}
            </ol>
            <button
              type="button"
              disabled={s.examples.length >= LIMITS.examples}
              onClick={() => set({ examples: [...s.examples, { id: newId(), them: "", me: "" }] })}
              className="flex h-11 w-fit items-center gap-2 rounded-lg border border-line px-3 text-sm font-medium hover:bg-sunken disabled:opacity-50"
            >
              <Plus className="size-4" aria-hidden />
              Add example
            </button>
          </Section>

          <Section title="Style" description="Hard rules applied on top of your voice.">
            <Field label="Capitalization">
              <Segmented
                label="Capitalization"
                value={s.casing}
                onChange={(casing) => set({ casing })}
                options={optionsFrom(Casing.options, CASING_LABELS)}
              />
            </Field>
            <Field label="Emoji">
              <Segmented
                label="Emoji"
                value={s.emoji}
                onChange={(emoji) => set({ emoji })}
                options={optionsFrom(EmojiLevel.options, EMOJI_LABELS)}
              />
            </Field>
            <Field label="Length">
              <Segmented
                label="Length"
                value={s.length}
                onChange={(length) => set({ length })}
                options={optionsFrom(ReplyLength.options, LENGTH_LABELS)}
              />
            </Field>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={s.multiBubble}
                onChange={(e) => set({ multiBubble: e.target.checked })}
                className="mt-0.5 size-5 accent-[var(--ink)]"
              />
              <span>
                <span className="block text-sm font-medium">Split into multiple texts</span>
                <span className="block text-xs text-muted">
                  Lets a reply come as 2-3 short bubbles instead of one block.
                </span>
              </span>
            </label>
          </Section>

          <Section title="Model" description="Which Claude model writes, and how hard it thinks.">
            <Field label="Model">
              <div role="radiogroup" aria-label="Model" className="grid gap-2 sm:grid-cols-3">
                {ModelId.options.map((id) => {
                  const checked = s.model === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() => set({ model: id })}
                      className={cn(
                        "rounded-xl border p-3 text-left transition-colors",
                        checked ? "border-ink bg-surface" : "border-line hover:border-ink/40",
                      )}
                    >
                      <span className="block text-sm font-semibold">{MODELS[id].label}</span>
                      <span className="mt-0.5 block text-xs text-muted">{MODELS[id].blurb}</span>
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="Thinking" hint="More thinking reads subtext better but takes longer.">
              <Segmented
                label="Thinking effort"
                value={s.effort}
                onChange={(effort) => set({ effort })}
                options={optionsFrom(Effort.options, EFFORT_LABELS)}
              />
            </Field>
            <Field label="Options per reply">
              <Segmented
                label="Options per reply"
                value={s.variants}
                onChange={(variants) => set({ variants })}
                options={VARIANT_OPTIONS}
              />
            </Field>
          </Section>

          <Section
            title="Discord"
            description="Chat with her on Discord from here: her messages arrive live and replies send as you."
          >
            <DiscordSettings accounts={app.discordAccounts} />
            {app.discordAccounts.length > 0 && (
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={s.autoCook}
                  onChange={(e) => set({ autoCook: e.target.checked })}
                  className="mt-0.5 size-5 accent-[var(--ink)]"
                />
                <span>
                  <span className="block text-sm font-medium">Cook replies automatically</span>
                  <span className="block text-xs text-muted">
                    When she texts in the chat you have open, suggestions show up on their own. Nothing
                    sends until you pick one.
                  </span>
                </span>
              </label>
            )}
            {app.discordAccounts.length > 0 && (
              <AutopilotTimingFields
                timing={s.autopilot}
                onChange={(patch) => set({ autopilot: { ...s.autopilot, ...patch } })}
              />
            )}
          </Section>

          <Section title="Data" description="Chats, settings and your Discord token stay in this browser. They're only sent to generate a reply or talk to Discord.">
            <button
              type="button"
              onClick={clearChats}
              className="flex h-11 w-fit items-center gap-2 rounded-lg border border-line px-3 text-sm font-medium text-danger hover:bg-sunken"
            >
              <Trash2 className="size-4" aria-hidden />
              Delete all chats
            </button>
          </Section>
        </div>
      </main>
    </div>
  );
}

function AutopilotTimingFields({
  timing,
  onChange,
}: {
  timing: AutopilotTiming;
  onChange: (patch: Partial<AutopilotTiming>) => void;
}) {
  // Keep min <= max as either end is edited, by moving the other end along.
  const setMin = (min: number) =>
    onChange({ minDelaySeconds: min, maxDelaySeconds: Math.max(min, timing.maxDelaySeconds) });
  const setMax = (max: number) =>
    onChange({ maxDelaySeconds: max, minDelaySeconds: Math.min(max, timing.minDelaySeconds) });

  return (
    <div className="grid gap-5 rounded-xl border border-line p-4">
      <p className="text-sm font-semibold">Autopilot timing</p>
      <Toggle
        checked={timing.waitForHer}
        onChange={(waitForHer) => onChange({ waitForHer })}
        label="Wait for her to finish"
        hint={
          timing.waitForHer
            ? "Starts writing once she's been quiet this long. While she's typing it always waits at least 11 sec."
            : "Off: starts writing the moment her text arrives, even mid-burst."
        }
      />
      {timing.waitForHer && (
        <SecondsInput
          label="Wait after her last text, in seconds"
          value={timing.settleSeconds}
          min={1}
          max={LIMITS.autopilotSettleSeconds}
          onChange={(settleSeconds) => onChange({ settleSeconds })}
        />
      )}
      <Toggle
        checked={timing.delayBeforeSending}
        onChange={(delayBeforeSending) => onChange({ delayBeforeSending })}
        label="Delay before sending"
        hint={
          timing.delayBeforeSending
            ? "After picking a reply, waits a random time in this range so it doesn't land instantly. You can skip or send early from the countdown."
            : "Off: sends the picked reply as soon as it's written, with no countdown."
        }
      />
      {timing.delayBeforeSending && (
        <Field label="Reply delay">
          <div className="flex flex-wrap items-center gap-2">
            <SecondsInput
              label="Shortest reply delay, in seconds"
              value={timing.minDelaySeconds}
              min={0}
              max={LIMITS.autopilotDelaySeconds}
              onChange={setMin}
            />
            <span className="text-sm text-muted">to</span>
            <SecondsInput
              label="Longest reply delay, in seconds"
              value={timing.maxDelaySeconds}
              min={0}
              max={LIMITS.autopilotDelaySeconds}
              onChange={setMax}
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Reply delay presets">
            {DELAY_PRESETS.map((p) => {
              const active =
                timing.minDelaySeconds === p.minDelaySeconds && timing.maxDelaySeconds === p.maxDelaySeconds;
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ minDelaySeconds: p.minDelaySeconds, maxDelaySeconds: p.maxDelaySeconds })}
                  className={cn(
                    "h-8 rounded-full border px-3 text-xs font-medium",
                    active ? "border-ink bg-ink text-paper" : "border-line text-muted hover:border-ink/40 hover:text-ink",
                  )}
                >
                  {p.label} · {p.minDelaySeconds}-{p.maxDelaySeconds}s
                </button>
              );
            })}
          </div>
        </Field>
      )}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-5 shrink-0 accent-[var(--ink)]"
      />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}
