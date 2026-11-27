import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { FIELD_NAMES } from "@/lib/extract/fields";
import type { LlmExtractor, LlmResult } from "@/lib/extract/gemini";
import type { RawExtraction, RawField } from "@/lib/extract/schema";
import type { OcrFn } from "@/lib/ocr";

export const REPO_ROOT = path.resolve(__dirname, "..");
export const REFERENCE_DIR = path.join(REPO_ROOT, "data", "reference");
const FIXTURES = path.join(REPO_ROOT, "tests", "fixtures");

export type SampleName =
  | "pvt-car-comprehensive-hdfc-ergo"
  | "pvt-car-satp-go-digit"
  | "pvt-car-comprehensive-reliance"
  | "pvt-car-satp-tata-aig";

export const SAMPLE_FACTS_FILE: Record<SampleName, string> = {
  "pvt-car-comprehensive-hdfc-ergo": "hdfc-ergo",
  "pvt-car-satp-go-digit": "go-digit",
  "pvt-car-comprehensive-reliance": "reliance",
  "pvt-car-satp-tata-aig": "tata-aig",
};

export function samplePolicy(name: SampleName): Uint8Array {
  return new Uint8Array(
    readFileSync(path.join(REFERENCE_DIR, "sample-policies", `${name}.pdf`)),
  );
}

interface ExpectedField {
  value: string | string[] | null;
  page: number | null;
  quote: string | null;
  status: "found" | "not_found" | "uncertain";
  note?: string;
}

/** Hand-transcribed field names that differ from the extraction field names. */
const ALIASES: Record<string, string[]> = {
  registrationDate: ["registrationDate", "registrationYear"],
  addOnCovers: ["addOnList"],
  issueDate: ["issueDate"],
};

/**
 * The hand-transcribed facts (tests/fixtures/expected-facts) in the shape the LLM must return —
 * i.e. what a perfect extraction of the sample looks like.
 */
export function expectedAsRaw(name: SampleName): RawExtraction {
  const j = JSON.parse(
    readFileSync(
      path.join(FIXTURES, "expected-facts", `${SAMPLE_FACTS_FILE[name]}.json`),
      "utf8",
    ),
  );
  const all: Record<string, ExpectedField> = {
    ...j.fields,
    ...j.fields.premium,
  };
  const raw = {} as Record<string, RawField>;
  for (const f of FIELD_NAMES) {
    const e = (ALIASES[f] ?? [f]).map((k) => all[k]).find(Boolean);
    raw[f] =
      e && e.value != null
        ? {
            value: Array.isArray(e.value) ? e.value.join(", ") : e.value,
            page: e.page,
            quote: e.quote,
            confidence: 0.95,
            status: e.status,
            note: e.note ?? null,
          }
        : {
            value: null,
            page: null,
            quote: null,
            confidence: 0.9,
            status: "not_found",
            note: null,
          };
  }
  return raw as RawExtraction;
}

/** A fake LLM that returns a fixed extraction (no network). */
export function fakeLlm(
  raw: RawExtraction,
  model = "fake-model",
): LlmExtractor & { calls: number } {
  return {
    provider: "fake",
    calls: 0,
    async extract(): Promise<LlmResult> {
      this.calls++;
      return {
        provider: "fake",
        model,
        raw,
        attempts: [{ model, attempt: 1, outcome: "ok", ms: 1 }],
      };
    },
  };
}

/** OCR that serves the committed tesseract fixtures (tests/fixtures/ocr) instead of running tesseract. */
export function fixtureOcr(name: SampleName): OcrFn & { requested: number[] } {
  const requested: number[] = [];
  const fn = async (_pdf: Buffer, pages: number[]) => {
    requested.push(...pages);
    const out = new Map<number, string>();
    for (const p of pages) {
      const file = [
        `${name}-${p}.txt`,
        `${name}-${String(p).padStart(2, "0")}.txt`,
      ]
        .map((f) => path.join(FIXTURES, "ocr", f))
        .find((f) => existsSync(f));
      if (file) out.set(p, readFileSync(file, "utf8"));
    }
    return out;
  };
  return Object.assign(fn, { requested });
}
