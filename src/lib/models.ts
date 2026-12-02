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
};

export const MODELS: Record<ModelId, ModelSpec> = {
  "claude-opus-5-5": {
    label: "Opus 5.5",
    blurb: "Best reads on tone and subtext.",
    supportsFallback: true,
  },
  "claude-sonnet-5-5": {
    label: "Sonnet 5.5",
    blurb: "Fast and sharp. Half the price of Opus.",
    supportsFallback: true,
  },
  "claude-haiku-5-5": {
    label: "Haiku 5.5",
    blurb: "Near-instant and cheapest.",
    supportsFallback: false,
  },
};

export const EFFORT_LABELS: Record<Effort, string> = {
  low: "Quick",
  medium: "Balanced",
  high: "Overthink it",
};
