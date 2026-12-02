import "server-only";
import { z } from "zod";

/**
 * JSON Schema keywords zod can emit that Claude structured outputs reject.
 * (`z.number().int()` alone emits the safe-integer range as minimum/maximum.)
 * Value ranges stay enforced by the zod schema when the response is parsed.
 */
const UNSUPPORTED_KEYWORDS = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
] as const;

/** Converts a zod schema into a JSON Schema accepted by `output_config.format`. */
export function structuredOutputSchema(schema: z.ZodType): Record<string, unknown> {
  const json: Record<string, unknown> = z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      for (const key of UNSUPPORTED_KEYWORDS) delete jsonSchema[key];
    },
  });
  delete json.$schema;
  return json;
}
