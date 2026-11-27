import { FIELD_NAMES, type ExtractionField } from "@/lib/extract/fields";
import type { LlmAttempt, LlmExtractor } from "@/lib/extract/gemini";
import {
  normalizeFacts,
  type NormalizedFacts,
  type TraceDraft,
} from "@/lib/extract/normalize";
import { addOcrText, readTextLayer, type PageText } from "@/lib/extract/pages";
import { buildPrompt, PROMPT_VERSION } from "@/lib/extract/prompt";
import type { RawExtraction } from "@/lib/extract/schema";
import { verifyQuote, type QuoteCheck } from "@/lib/extract/verify";
import type { OcrFn } from "@/lib/ocr";
import type { Fact } from "@/lib/types";

export interface ExtractDeps {
  llm: LlmExtractor;
  /** null when OCR tools are not installed: quotes on scanned pages then stay unverified. */
  ocr: OcrFn | null;
}

export interface ExtractionSummary {
  provider: string;
  model: string;
  promptVersion: string;
  attempts: LlmAttempt[];
  usage?: {
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  pageCount: number;
  textLayerPages: number[];
  ocrPages: number[];
  ocrError: string | null;
  quotesChecked: number;
  quotesVerified: number;
}

export interface ExtractionOutcome {
  pageCount: number;
  raw: RawExtraction;
  checks: Partial<Record<ExtractionField, QuoteCheck>>;
  facts: Record<string, Fact>;
  normalized: NormalizedFacts;
  steps: TraceDraft[];
  warnings: string[];
  summary: ExtractionSummary;
}

/**
 * PDF → page text → LLM extraction (value + page + quote per field) → OCR of the cited scanned pages →
 * deterministic quote verification → normalisation. Only the LLM call is non-deterministic.
 */
export async function extractPolicyFacts(
  pdf: Buffer,
  deps: ExtractDeps,
): Promise<ExtractionOutcome> {
  const { pageCount, pages } = await readTextLayer(pdf);
  const llm = await deps.llm.extract(pdf, buildPrompt(pages));

  // Pages the model cites; page numbers outside the document are ignored (and stay unverified).
  const cited = FIELD_NAMES.map((f) => llm.raw[f])
    .filter(
      (r) =>
        r.value != null && r.quote && r.page != null && r.page <= pageCount,
    )
    .map((r) => r.page as number);
  const ocr = await addOcrText(pdf, pages, cited, deps.ocr);

  const checks = checkQuotes(llm.raw, ocr.pages, pageCount);
  const { facts, normalized, steps, warnings } = normalizeFacts(
    llm.raw,
    checks,
  );

  const checked = Object.values(checks).filter(Boolean) as QuoteCheck[];
  if (ocr.ocrError)
    warnings.push(
      `OCR failed, so quotes on scanned pages could not be verified (${ocr.ocrError}).`,
    );
  else if (!deps.ocr && pages.some((p) => p.source === "none")) {
    warnings.push(
      "OCR is not available on this server, so quotes on scanned pages could not be verified.",
    );
  }

  return {
    pageCount,
    raw: llm.raw,
    checks,
    facts,
    normalized,
    steps,
    warnings,
    summary: {
      provider: llm.provider,
      model: llm.model,
      promptVersion: PROMPT_VERSION,
      attempts: llm.attempts,
      usage: llm.usage,
      pageCount,
      textLayerPages: pages
        .filter((p) => p.source === "text_layer")
        .map((p) => p.page),
      ocrPages: ocr.ocrPages,
      ocrError: ocr.ocrError,
      quotesChecked: checked.length,
      quotesVerified: checked.filter((c) => c.verified).length,
    },
  };
}

function checkQuotes(raw: RawExtraction, pages: PageText[], pageCount: number) {
  const checks: Partial<Record<ExtractionField, QuoteCheck>> = {};
  for (const f of FIELD_NAMES) {
    const r = raw[f];
    if (r.value == null) continue;
    if (r.page != null && r.page > pageCount) {
      checks[f] = {
        verified: false,
        page: null,
        method: null,
        score: 0,
        note: `cited page ${r.page} does not exist (PDF has ${pageCount} pages)`,
      };
      continue;
    }
    checks[f] = verifyQuote(r.quote, r.value, r.page, pages);
  }
  return checks;
}
