import { EXTRACTION_FIELDS } from "@/lib/extract/fields";
import type { PageText } from "@/lib/extract/pages";

/** Bump when the prompt or field list changes; stored on every run (`run.meta.promptVersion`). */
export const PROMPT_VERSION = "2026-11-27.1";

export function buildPrompt(pages: PageText[]): string {
  const withText = pages.filter((p) => p.text.trim().length > 0);
  const pageBlock =
    withText.length > 0
      ? `\n\nThe PDF's own text layer, page by page (use it to copy exact quotes):\n${withText
          .map((p) => `=== PAGE ${p.page} ===\n${p.text}`)
          .join("\n")}`
      : "";

  return `You extract facts from an Indian motor insurance policy PDF. Pages may be scanned images.

Rules:
- Extract ONLY what is printed in the document. Do not compute, guess, infer or look anything up.
  Never infer the fuel type from the model or variant name. Never calculate a commission or rate.
- For every field return:
  value: the text exactly as printed (keep units/symbols; null if absent),
  page: the 1-based PDF page number where you read it,
  quote: a short verbatim snippet (max 120 characters) copied from that page that contains the value,
  confidence: 0 to 1,
  status: "found" | "not_found" | "uncertain",
  note: optional, e.g. why it is uncertain.
- If a field is not printed anywhere: status "not_found", value null, page null, quote null.
- If the document shows different values for the same field: status "uncertain", value = the value from the main
  policy schedule, and explain the conflict in note.
- Distinguish THIS policy from the PREVIOUS policy: previous-policy details (previous insurer, previous NCB,
  previous expiry) must never be used for the current-policy fields.

Fields:
${Object.entries(EXTRACTION_FIELDS)
  .map(([k, d]) => `- ${k}: ${d}`)
  .join("\n")}${pageBlock}`;
}
