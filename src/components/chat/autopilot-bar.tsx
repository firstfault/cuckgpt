"use client";

import { useEffect, useState } from "react";
import { PlaneTakeoff } from "lucide-react";
import { cn } from "@/lib/cn";
import { AutopilotPhase, type AutopilotRun } from "./use-autopilot";
import { GifThumb } from "./link-previews";

type Props = {
  name: string;
  run: AutopilotRun | undefined;
  onSendNow: () => void;
  onSkip: () => void;
  onRetry: () => void;
  onStop: () => void;
  onTurnOff: () => void;
};

/** Remount per target time (via `key`) so the first render already has a fresh clock. */
function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.ceil((at - now) / 1000));
  return <>{`Sending in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</>;
}

const ghostButton =
  "h-9 shrink-0 rounded-lg px-3 text-sm font-medium text-muted hover:bg-sunken hover:text-ink";

export function AutopilotBar({ name, run, onSendNow, onSkip, onRetry, onStop, onTurnOff }: Props) {
  const status = !run
    ? `On. Replies to ${name} automatically.`
    : run.phase === AutopilotPhase.Waiting
      ? `Waiting for ${name} to finish…`
      : run.phase === AutopilotPhase.Writing
        ? "Writing a reply…"
        : run.phase === AutopilotPhase.Scheduled
          ? <Countdown key={run.sendAt} at={run.sendAt} />
          : run.phase === AutopilotPhase.Failed
            ? run.message
            : run.phase === AutopilotPhase.LeftIt
              ? `Not replying: ${run.reason}`
              : "Sending…";

  const failed = run?.phase === AutopilotPhase.Failed;
  const preview =
    run?.phase === AutopilotPhase.Scheduled || run?.phase === AutopilotPhase.Sending ? run.option : null;

  return (
    <section aria-label="Autopilot" className="mx-auto w-full max-w-2xl px-4 pb-2">
      <div className="rounded-xl border border-line bg-surface px-3 py-2">
        <div className="flex items-center gap-2">
          <PlaneTakeoff className="size-4 shrink-0 text-accent" aria-hidden />
          <p
            className={cn("min-w-0 flex-1 text-sm", failed ? "line-clamp-2" : "truncate")}
            role={failed ? "alert" : "status"}
          >
            <span className="font-semibold">Autopilot</span>{" "}
            <span className={failed ? "text-danger" : "text-muted"}>{status}</span>
          </p>
          {failed && (
            <button type="button" onClick={onRetry} className={ghostButton}>
              Retry
            </button>
          )}
          {run?.phase === AutopilotPhase.Sending ? (
            <button
              type="button"
              onClick={onStop}
              className="h-9 shrink-0 rounded-lg bg-ink px-3 text-sm font-semibold text-paper hover:opacity-90"
            >
              Stop
            </button>
          ) : run?.phase === AutopilotPhase.Scheduled ? (
            <>
              <button type="button" onClick={onSkip} className={ghostButton}>
                Skip
              </button>
              <button
                type="button"
                onClick={onSendNow}
                className="h-9 shrink-0 rounded-lg bg-ink px-3 text-sm font-semibold text-paper hover:opacity-90"
              >
                Send now
              </button>
            </>
          ) : run?.phase === AutopilotPhase.LeftIt ? (
            <>
              <button type="button" onClick={onSkip} className={ghostButton}>
                OK
              </button>
              <button type="button" onClick={onSendNow} className={ghostButton}>
                Reply anyway
              </button>
            </>
          ) : (
            <button type="button" onClick={onTurnOff} className={ghostButton}>
              Turn off
            </button>
          )}
        </div>
        {preview && (
          <div className="flex flex-col items-end gap-1 pt-2">
            {preview.bubbles.map((bubble, i) => (
              <span
                key={i}
                className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-mine px-3 py-1.5 text-sm leading-snug text-mine-ink opacity-70"
              >
                {bubble}
              </span>
            ))}
            {preview.gif && <GifThumb gif={preview.gif} dimmed />}
          </div>
        )}
      </div>
    </section>
  );
}
