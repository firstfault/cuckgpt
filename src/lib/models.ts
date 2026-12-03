import { z } from "zod";

export const ModelId = z.enum([
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
]);
export type ModelId = z.infer<typeof ModelId>;

export const Effort = z.enum(["low", "medium", "high"]);
export type Effort = z.infer<typeof Effort>;

type ModelSpec = {
  label: string;
  blurb: string;
  /** Server-side refusal fallback ("fallbacks": "default") is only offered on some models. */
  supportsFallback: boolean;
  /** Newest web fetch tool the model supports (the 2026 version adds result filtering). */
  webFetchTool: "web_fetch_20260209" | "web_fetch_20250910";
};

export const MODELS: Record<ModelId, ModelSpec> = {
  "claude-opus-5-5": {
    label: "Opus 5.5",
    blurb: "Best reads on tone and subtext.",
    supportsFallback: true,
    webFetchTool: "web_fetch_20260209",
  },
  "claude-sonnet-5-5": {
    label: "Sonnet 5.5",
    blurb: "Fast and sharp. Half the price of Opus.",
    supportsFallback: true,
    webFetchTool: "web_fetch_20260209",
  },
  "claude-haiku-5-5": {
    label: "Haiku 5.5",
    blurb: "Near-instant and cheapest.",
    supportsFallback: false,
    webFetchTool: "web_fetch_20250910",
  },
};

export const EFFORT_LABELS: Record<Effort, string> = {
  low: "Quick",
  medium: "Balanced",
  high: "Overthink it",
};
