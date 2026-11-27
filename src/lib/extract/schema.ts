import { Type, type Schema } from "@google/genai";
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
  Object.fromEntries(FIELD_NAMES.map((f) => [f, RawFieldSchema])) as Record<
    ExtractionField,
    typeof RawFieldSchema
  >,
);

export type RawExtraction = z.infer<typeof RawExtractionSchema>;

/**
 * Response schema sent to Gemini as `responseSchema`, in Gemini's own (OpenAPI-subset) format with
 * `nullable: true`. Not generated from zod on purpose: zod's JSON Schema output expresses nullable
 * fields as `anyOf`, which across 29 fields exceeds what `gemini-3.5-flash-lite` will serve
 * ("schema produces a constraint that has too many states"). The zod schema above stays the
 * validator for whatever comes back.
 */
const FIELD_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    value: { type: Type.STRING, nullable: true },
    page: { type: Type.INTEGER, nullable: true },
    quote: { type: Type.STRING, nullable: true },
    confidence: { type: Type.NUMBER },
    status: { type: Type.STRING, enum: ["found", "not_found", "uncertain"] },
    note: { type: Type.STRING, nullable: true },
  },
  required: ["value", "page", "quote", "confidence", "status"],
};

export const GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: Object.fromEntries(
    FIELD_NAMES.map((f) => [f, FIELD_RESPONSE_SCHEMA]),
  ),
  required: [...FIELD_NAMES],
};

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
    if (field.value == null && field.status === "found")
      field.status = "not_found";
    // A field the model itself reports as not found must not carry a value (e.g. "--" with status not_found).
    if (field.status === "not_found") {
      field.value = null;
      field.page = null;
      field.quote = null;
    }
  }
  return parsed;
}
