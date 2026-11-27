import { z } from "zod";
import { FIELD_NAMES, type ExtractionField } from "@/lib/extract/fields";

/** One extracted field, exactly as the LLM must return it. */
export const RawFieldSchema = z.object({
  value: z.string().nullable(),
  page: z.number().int().positive().nullable(),
  quote: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  status: z.enum(["found", "not_found", "uncertain"]),
  note: z.string().nullable().optional(),
});

export type RawField = z.infer<typeof RawFieldSchema>;

export const RawExtractionSchema = z.object(
  Object.fromEntries(FIELD_NAMES.map((f) => [f, RawFieldSchema])) as Record<ExtractionField, typeof RawFieldSchema>,
);

export type RawExtraction = z.infer<typeof RawExtractionSchema>;

/** JSON Schema sent to Gemini as `responseJsonSchema` (generated from the zod schema — one source of truth). */
export const RAW_EXTRACTION_JSON_SCHEMA = z.toJSONSchema(RawExtractionSchema, { target: "draft-7" });

/**
 * Parses the model's text reply. Tolerates a ```json fence; normalises "found" fields without a value
 * to not_found. Throws a ZodError / SyntaxError when the reply does not match the contract.
 */
export function parseRawExtraction(text: string): RawExtraction {
  const json = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const parsed = RawExtractionSchema.parse(JSON.parse(json));
  for (const f of FIELD_NAMES) {
    const field = parsed[f];
    if (field.value != null && field.value.trim() === "") field.value = null;
    if (field.value == null && field.status === "found") field.status = "not_found";
  }
  return parsed;
}
