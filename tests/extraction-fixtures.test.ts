import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractPolicyFacts } from "@/lib/extract";
import { normalizeFacts, type NormalizedFacts } from "@/lib/extract/normalize";
import { parseRawExtraction } from "@/lib/extract/schema";
import {
  expectedAsRaw,
  fakeLlm,
  fixtureOcr,
  REPO_ROOT,
  samplePolicy,
  type SampleName,
} from "./helpers";

/**
 * Replays REAL Gemini replies recorded by `npm run extract:samples` (tests/fixtures/extraction) through
 * the pipeline — no network — and checks every fact the brokerage lookup depends on against the
 * hand-transcribed facts. Catches prompt/normalisation changes that break real-world extractions.
 */
const KEY_FACTS: (keyof NormalizedFacts)[] = [
  "insurerId",
  "policyType",
  "rtoCode",
  "state",
  "fuel",
  "cc",
  "ncbPercent",
  "odPremium",
  "businessType",
  "coverGapDays",
  "vehicleAgeYears",
];

const SAMPLES: SampleName[] = [
  "pvt-car-comprehensive-hdfc-ergo",
  "pvt-car-satp-go-digit",
  "pvt-car-comprehensive-reliance",
  "pvt-car-satp-tata-aig",
];

function recorded(name: SampleName) {
  const file = path.join(
    REPO_ROOT,
    "tests",
    "fixtures",
    "extraction",
    `${name}.json`,
  );
  if (!existsSync(file)) return null;
  const j = JSON.parse(readFileSync(file, "utf8"));
  return {
    model: j.model as string,
    promptVersion: j.promptVersion as string,
    raw: parseRawExtraction(JSON.stringify(j.raw)),
  };
}

describe.each(SAMPLES)("recorded Gemini extraction: %s", (name) => {
  const rec = recorded(name);

  it.runIf(rec)("has every brokerage-relevant fact right", async () => {
    const out = await extractPolicyFacts(Buffer.from(samplePolicy(name)), {
      llm: fakeLlm(rec!.raw, rec!.model),
      ocr: fixtureOcr(name),
    });
    const expected = normalizeFacts(expectedAsRaw(name), {}).normalized;
    for (const k of KEY_FACTS)
      expect({ [k]: out.normalized[k] }).toEqual({ [k]: expected[k] });
  });
});

describe("deterministic guards on real model mistakes", () => {
  it("ignores a PA owner-driver value quoted from a different line (HDFC: compulsory deductible)", () => {
    const rec = recorded("pvt-car-comprehensive-hdfc-ergo");
    if (!rec) return;
    const raw = structuredClone(rec.raw);
    raw.paOwnerDriver = {
      value: "1,000",
      page: 1,
      quote: "Compulsory Deductible (IMT-22) 1,000",
      confidence: 0.5,
      status: "uncertain",
      note: null,
    };
    const { normalized, facts } = normalizeFacts(raw, {});
    expect(normalized.paOwnerDriverOpted).toBeNull();
    expect(facts.paOwnerDriver.note).toMatch(/not about owner-driver PA/);
  });

  it("flags an OD premium quoted from the basic (pre-NCB) line as uncertain (Reliance)", () => {
    const raw = expectedAsRaw("pvt-car-comprehensive-reliance");
    raw.odPremium = {
      value: "5,064.16",
      page: 2,
      quote: "Total Basic Own Damage Premium 5,064.16",
      confidence: 1,
      status: "found",
      note: null,
    };
    const { facts, warnings } = normalizeFacts(raw, {});
    expect(facts.odPremium.status).toBe("uncertain");
    expect(warnings.join(" ")).toMatch(/basic/);
  });

  it("clears a value the model itself marked not_found", () => {
    const raw = JSON.parse(
      JSON.stringify(expectedAsRaw("pvt-car-satp-go-digit")),
    );
    raw.fuelType = {
      value: "--",
      page: 1,
      quote: "x",
      confidence: 0.5,
      status: "not_found",
    };
    expect(parseRawExtraction(JSON.stringify(raw)).fuelType).toMatchObject({
      value: null,
      page: null,
      quote: null,
    });
  });
});
