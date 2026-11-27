import { getEnv } from "@/lib/env";
import { UserFacingError } from "@/lib/errors";
import {
  extractPolicyFacts,
  type ExtractDeps,
  type ExtractionSummary,
} from "@/lib/extract";
import { GeminiExtractor } from "@/lib/extract/gemini";
import type { NormalizedFacts } from "@/lib/extract/normalize";
import { ocrAvailable, ocrPdfPages } from "@/lib/ocr";
import { rate, RULES_VERSION } from "@/lib/rating";
import type { AnalysisResult, TraceStep } from "@/lib/types";

/**
 * PDF → AnalysisResult:
 *   1. extraction (LLM reads the policy; deterministic verification + normalisation) — src/lib/extract
 *   2. rating (pure, deterministic grid lookup for OD and TP) — src/lib/rating
 */
export const PIPELINE_STAGE = "m3-rating";
export { RULES_VERSION };

export interface AnalyzeInput {
  pdf: Buffer;
  filename: string;
}

export interface AnalyzeOutput {
  result: AnalysisResult;
  pageCount: number;
  extraction: ExtractionSummary;
  /** Kept on the run so reviewer answers can re-rate it later without calling the LLM again. */
  normalized: NormalizedFacts;
}

export async function analyzePolicy(
  { pdf }: AnalyzeInput,
  deps?: ExtractDeps,
): Promise<AnalyzeOutput> {
  const ex = await extractPolicyFacts(pdf, deps ?? (await defaultDeps()));
  const r = rate({ n: ex.normalized, facts: ex.facts });
  const trace: TraceStep[] = [...ex.steps, ...r.steps].map((d, i) => ({
    n: i + 1,
    ...d,
  }));

  return {
    pageCount: ex.pageCount,
    extraction: ex.summary,
    normalized: ex.normalized,
    result: {
      overallState: r.overallState,
      insurerGrid: r.insurerGrid,
      facts: ex.facts,
      components: r.components,
      trace,
      explanation: r.explanation,
      warnings: [...ex.warnings, ...r.warnings],
      confidence: r.confidence,
      clarifications: r.clarifications,
      clarify: r.clarify,
    },
  };
}

/** Production dependencies from the environment: Gemini with fallbacks; OCR when the tools are installed. */
async function defaultDeps(): Promise<ExtractDeps> {
  const env = getEnv();
  if (!env.GEMINI_API_KEY) {
    throw new UserFacingError(
      "AI extraction is not configured on this server (GEMINI_API_KEY is missing).",
    );
  }
  const models = [
    env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
    ...env.GEMINI_FALLBACK_MODELS,
  ].filter((m, i, all) => all.indexOf(m) === i);
  const tools = await ocrAvailable();
  return {
    llm: new GeminiExtractor({
      apiKey: env.GEMINI_API_KEY,
      models,
      thinkingLevel: env.GEMINI_THINKING_LEVEL,
    }),
    ocr:
      tools.tesseract && tools.pdftoppm
        ? (buf, pages) => ocrPdfPages(buf, pages)
        : null,
  };
}
