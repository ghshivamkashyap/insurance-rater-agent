import { getEnv } from "@/lib/env";
import { UserFacingError } from "@/lib/errors";
import {
  extractPolicyFacts,
  type ExtractDeps,
  type ExtractionSummary,
} from "@/lib/extract";
import { GeminiExtractor } from "@/lib/extract/gemini";
import { describePolicyType } from "@/lib/extract/normalize";
import type { PolicyType } from "@/lib/extract/parse";
import { ocrAvailable, ocrPdfPages } from "@/lib/ocr";
import type { AnalysisResult, ComponentResult, TraceStep } from "@/lib/types";

/**
 * PDF → AnalysisResult. M2: facts are extracted, verified and normalised; the grid lookup (M3) is not
 * implemented yet, so OD/TP show applicability but no rate.
 */
export const PIPELINE_STAGE = "m2-extraction";
export const RULES_VERSION = null;

export interface AnalyzeInput {
  pdf: Buffer;
  filename: string;
}

export interface AnalyzeOutput {
  result: AnalysisResult;
  pageCount: number;
  extraction: ExtractionSummary;
}

export async function analyzePolicy(
  { pdf }: AnalyzeInput,
  deps?: ExtractDeps,
): Promise<AnalyzeOutput> {
  const ex = await extractPolicyFacts(pdf, deps ?? (await defaultDeps()));

  const components = {
    OD: pending("OD", applicability("OD", ex.normalized.policyType)),
    TP: pending("TP", applicability("TP", ex.normalized.policyType)),
  };
  const drafts = [
    ...ex.steps,
    {
      kind: "stop" as const,
      description: ex.normalized.policyType
        ? `Policy is ${describePolicyType(ex.normalized.policyType)}. The commission-grid lookup is not implemented yet, so no rate is returned.`
        : "The policy type could not be determined, and the commission-grid lookup is not implemented yet.",
      citations: [],
    },
  ];
  const trace: TraceStep[] = drafts.map((d, i) => ({ n: i + 1, ...d }));

  return {
    pageCount: ex.pageCount,
    extraction: ex.summary,
    result: {
      overallState: "unsupported",
      insurerGrid: null,
      facts: ex.facts,
      components,
      trace,
      explanation: `Extracted ${ex.summary.quotesChecked} facts from the policy with ${ex.summary.model}; ${ex.summary.quotesVerified} of their quotes were confirmed in the page text. Rate lookup is not implemented yet.`,
      warnings: [
        "Facts only — the commission-grid lookup is not implemented yet.",
        ...ex.warnings,
      ],
    },
  };
}

function applicability(
  c: "OD" | "TP",
  t: PolicyType | null,
): ComponentResult["applicability"] {
  if (!t) return "unknown";
  if (t === "SATP") return c === "OD" ? "not_applicable" : "applicable";
  if (t === "SAOD") return c === "TP" ? "not_applicable" : "applicable";
  return "applicable";
}

function pending(
  component: "OD" | "TP",
  app: ComponentResult["applicability"],
): ComponentResult {
  return {
    component,
    applicability: app,
    state: "unsupported",
    ratePercent: null,
    rateCitation: null,
    reason:
      app === "not_applicable"
        ? component === "OD"
          ? "Not applicable: stand-alone third-party policy (no own-damage cover)."
          : "Not applicable: stand-alone own-damage policy (no third-party cover)."
        : "The commission-grid lookup is not implemented yet.",
    confidence: 0,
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
