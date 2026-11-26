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

export interface Fact<T = unknown> {
  value: T | null;
  raw: string | null;
  status: FactStatus;
  confidence: number;
  citation: Citation | null;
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
  /** required when not resolved */
  reason: string | null;
  candidates?: { ratePercent: number; citation: Citation }[];
  confidence: number;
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
}

export type RunStatus = "queued" | "processing" | "done" | "failed";
