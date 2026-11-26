import { getDocumentProxy } from "unpdf";
import { UserFacingError } from "@/lib/errors";
import type { AnalysisResult, ComponentResult } from "@/lib/types";

/**
 * PDF → AnalysisResult. M1 placeholder: it proves the PDF is stored, readable and processed in the
 * background, and returns an explicit "not implemented yet" result. M2 adds extraction, M3 rating.
 */
export const PIPELINE_INFO = {
  stage: "m1-placeholder",
  model: null,
  promptVersion: null,
  rulesVersion: null,
} as const;

export interface AnalyzeInput {
  pdf: Buffer;
  filename: string;
}

export async function analyzePolicy({
  pdf,
}: AnalyzeInput): Promise<{ result: AnalysisResult; pageCount: number }> {
  const pageCount = await countPages(pdf);

  const notYet = (component: "OD" | "TP"): ComponentResult => ({
    component,
    applicability: "unknown",
    state: "unsupported",
    ratePercent: null,
    rateCitation: null,
    reason: "The rating engine is not implemented yet (placeholder result).",
    confidence: 0,
  });

  return {
    pageCount,
    result: {
      overallState: "unsupported",
      insurerGrid: null,
      facts: {},
      components: { OD: notYet("OD"), TP: notYet("TP") },
      trace: [
        {
          n: 1,
          kind: "extract",
          description: `Stored the PDF and opened it: ${pageCount} page(s).`,
          citations: [],
        },
        {
          n: 2,
          kind: "stop",
          description:
            "Fact extraction and grid lookup are not implemented yet, so no rate is returned.",
          citations: [],
        },
      ],
      explanation:
        "Placeholder result: the upload, storage and background processing work; the analysis engine is still being built.",
      warnings: [
        "Placeholder result — the analysis engine is not implemented yet.",
      ],
    },
  };
}

/** Opens the PDF with pdf.js; turns unreadable / encrypted / empty files into clear user-facing errors. */
async function countPages(pdf: Buffer): Promise<number> {
  let doc: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    doc = await getDocumentProxy(new Uint8Array(pdf));
    if (doc.numPages < 1) throw new UserFacingError("The PDF has no pages.");
    return doc.numPages;
  } catch (err) {
    if (err instanceof UserFacingError) throw err;
    const name = (err as { name?: string })?.name ?? "";
    if (name === "PasswordException")
      throw new UserFacingError(
        "The PDF is password-protected. Upload an unlocked copy.",
      );
    throw new UserFacingError(
      "The file could not be read as a PDF (it may be corrupted).",
    );
  } finally {
    // pdf.js: release worker/memory via the loading task (PDFDocumentProxy has no destroy() in this version).
    await doc?.loadingTask.destroy().catch(() => undefined);
  }
}
