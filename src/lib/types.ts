/**
 * The analysis output contract (CLAUDE.md §7). Shared by the pipeline, the API and the UI.
 * M1 only produces a stub result; extraction (M2) and rating (M3) fill it in for real.
 */

export type Citation =
  | {
      kind: "policy";
      page: number;
      quote: string;
      quoteVerified: boolean;
      verifiedBy?: "text_layer" | "ocr";
    }
  | {
      kind: "grid_xlsx";
      file: string;
      sheet: string;
      cell: string;
      value?: string;
    }
  | {
      kind: "grid_pdf";
      file: string;
      page: number;
      row: string;
      column?: string;
      value?: string;
    }
  | {
      kind: "rule_note";
      file: string;
      sheet?: string;
      page?: number;
      cell?: string;
      text: string;
    };

export type FactStatus = "found" | "not_found" | "uncertain";

/**
 * extracted = read from the policy (has a policy citation); derived = computed deterministically from
 * other facts (see `derivedFrom`); user = supplied by a reviewer.
 */
export type FactSource = "extracted" | "derived" | "user";

export interface Fact<T = unknown> {
  /** Normalised value (e.g. "HR26", 35, "2026-03-29"). */
  value: T | null;
  /** Text as printed on the policy (extracted facts) or a readable description (derived facts). */
  raw: string | null;
  status: FactStatus;
  confidence: number;
  citation: Citation | null;
  source: FactSource;
  derivedFrom?: string[];
  note?: string;
}

export type ResultState = "resolved" | "unsupported" | "ambiguous";

export interface ComponentResult {
  component: "OD" | "TP";
  applicability: "applicable" | "not_applicable" | "unknown";
  state: ResultState;
  /** null unless resolved */
  ratePercent: number | null;
  rateCitation: Citation | null;
  /** required when not resolved; for resolved results a short summary of how the rate was found */
  reason: string | null;
  /** Possible rates when ambiguous, or the alternatives considered when an inferred fact was used. */
  candidates?: { ratePercent: number; citation: Citation; label?: string }[];
  /** 0 unless resolved (see confidence rule in README). */
  confidence: number;
  /** Which premium the rate applies to, when the grid says (e.g. "OD premium", "net premium"). */
  basis?: string;
  /** A question that would let the lookup finish (ambiguous / refused results). */
  question?: string;
  /** Answer keys (see src/lib/rating/answers.ts) a reviewer can supply to re-rate. */
  clarify?: string[];
}

export interface TraceStep {
  n: number;
  kind:
    | "extract"
    | "normalize"
    | "route"
    | "map"
    | "match"
    | "exception"
    | "stop"
    | "result";
  description: string;
  input?: unknown;
  output?: unknown;
  citations: Citation[];
}

export interface AnalysisResult {
  overallState: ResultState;
  insurerGrid: {
    insurerId: string;
    ruleFile: string;
    sourceFile: string;
    sha256: string;
  } | null;
  facts: Record<string, Fact>;
  components: { OD: ComponentResult; TP: ComponentResult };
  trace: TraceStep[];
  explanation: string;
  warnings: string[];
  /** Confidence in the overall decision (resolved rate or refusal), with the reasons it is not higher. */
  confidence?: {
    level: "high" | "medium" | "low";
    score: number;
    reasons: string[];
  };
  /** Questions that would resolve an ambiguous / refused component. */
  clarifications?: string[];
  /** Answer keys a reviewer can supply to re-rate this run. */
  clarify?: string[];
}

export type RunStatus = "queued" | "processing" | "done" | "failed";
