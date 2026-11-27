import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseRawExtraction, type RawExtraction } from "@/lib/extract/schema";
import { analyzePolicy } from "@/lib/pipeline";
import {
  expectedAsRaw,
  fakeLlm,
  fixtureOcr,
  REPO_ROOT,
  samplePolicy,
  type SampleName,
} from "./helpers";

/**
 * Golden tests: the four sample policies, end to end (real PDF → extraction with a recorded or
 * hand-transcribed reply → verification against OCR fixtures → normalisation → rating). Expected
 * values come from docs/expected-answers.md, where each one is cited to the grid.
 */
const recorded = (s: SampleName): RawExtraction =>
  parseRawExtraction(
    JSON.stringify(
      JSON.parse(
        readFileSync(
          path.join(REPO_ROOT, "tests/fixtures/extraction", `${s}.json`),
          "utf8",
        ),
      ).raw,
    ),
  );

const SOURCES = [
  ["hand-transcribed facts", expectedAsRaw],
  ["recorded Gemini reply", recorded],
] as const;

async function analyse(s: SampleName, raw: RawExtraction) {
  const { result } = await analyzePolicy(
    { pdf: Buffer.from(samplePolicy(s)), filename: `${s}.pdf` },
    { llm: fakeLlm(raw), ocr: fixtureOcr(s) },
  );
  return result;
}

describe.each(SOURCES)("golden samples (%s)", (_label, source) => {
  it("HDFC ERGO comprehensive → OD 15% (Zone 2 · <10k · Package), TP not published, overall resolved", async () => {
    const r = await analyse(
      "pvt-car-comprehensive-hdfc-ergo",
      source("pvt-car-comprehensive-hdfc-ergo"),
    );
    expect(r.overallState).toBe("resolved");
    expect(r.components.OD).toMatchObject({
      state: "resolved",
      ratePercent: 15,
      applicability: "applicable",
    });
    expect(r.components.OD.rateCitation).toMatchObject({
      kind: "grid_pdf",
      page: 1,
      row: "Zone 2 · <10k",
    });
    expect(r.components.TP).toMatchObject({
      state: "unsupported",
      ratePercent: null,
    });
    expect(r.components.TP.reason).toMatch(/no TP or SATP rate/);
    expect(r.insurerGrid).toMatchObject({
      insurerId: "HDFC_ERGO",
      ruleFile: "rules/hdfc-ergo.json",
    });
    expect(r.warnings.join(" ")).toMatch(/TP is unsupported/);
    const trace = r.trace.map((t) => t.description).join("\n");
    expect(trace).toMatch(/Haryana.*Zone 2/);
    expect(trace).toMatch(
      /fuel type is not known, but every possibility gives the same rate \(15%\)/,
    );
  });

  it("Go Digit stand-alone TP → TP 29.5% (4W SATP!E293), OD not applicable", async () => {
    const r = await analyse(
      "pvt-car-satp-go-digit",
      source("pvt-car-satp-go-digit"),
    );
    expect(r.overallState).toBe("resolved");
    expect(r.components.OD).toMatchObject({
      applicability: "not_applicable",
      ratePercent: null,
    });
    expect(r.components.TP).toMatchObject({
      state: "resolved",
      ratePercent: 29.5,
    });
    expect(r.components.TP.rateCitation).toMatchObject({
      kind: "grid_xlsx",
      sheet: "4W SATP",
      cell: "E293",
    });
    expect(
      r.trace.some((t) =>
        t.citations.some(
          (c) =>
            c.kind === "grid_xlsx" &&
            c.sheet === "4W  RTO" &&
            c.cell === "B1609:C1609",
        ),
      ),
    ).toBe(true);
  });

  it("Reliance comprehensive → OD 17.5% (C11 22.5 − 5 for < 1000 cc), TP 0% (OD-premium payout), fuel inferred", async () => {
    const r = await analyse(
      "pvt-car-comprehensive-reliance",
      source("pvt-car-comprehensive-reliance"),
    );
    expect(r.overallState).toBe("resolved");
    expect(r.components.OD).toMatchObject({
      state: "resolved",
      ratePercent: 17.5,
    });
    expect(r.components.OD.rateCitation).toMatchObject({
      sheet: "PRIVATE CAR COMP, SAOD & STP",
      cell: "C11",
    });
    expect(r.components.OD.candidates?.map((c) => c.ratePercent)).toEqual([5]); // diesel alternative
    expect(r.components.TP).toMatchObject({
      state: "resolved",
      ratePercent: 0,
    });
    expect(r.components.TP.rateCitation).toMatchObject({ cell: "H2" });
    expect(r.confidence?.level).toBe("medium");
    expect(r.confidence?.reasons.join(" ")).toMatch(/fuel type inferred/);
    const trace = r.trace.map((t) => t.description).join("\n");
    expect(trace).toMatch(/UP16 → region "Delhi"/);
    expect(trace).toMatch(/999 cc < 1000 cc/);
    expect(trace).toMatch(/inferred as petrol because the Renault Kwid/);
  });

  it("Tata AIG stand-alone TP → unsupported: 578-day lapse, nearest row V511 = 38% shown but not used", async () => {
    const r = await analyse(
      "pvt-car-satp-tata-aig",
      source("pvt-car-satp-tata-aig"),
    );
    expect(r.overallState).toBe("unsupported");
    expect(r.components.OD.applicability).toBe("not_applicable");
    expect(r.components.TP).toMatchObject({
      state: "unsupported",
      ratePercent: null,
    });
    expect(r.components.TP.reason).toMatch(/578 days without cover/);
    expect(r.components.TP.candidates?.[0]).toMatchObject({
      ratePercent: 38,
      citation: { cell: "V511" },
    });
    expect(r.clarifications?.[0]).toMatch(/treat this lapsed policy/);
  });
});

it("is deterministic: the same facts always give the same result", async () => {
  const a = await analyse(
    "pvt-car-comprehensive-reliance",
    expectedAsRaw("pvt-car-comprehensive-reliance"),
  );
  const b = await analyse(
    "pvt-car-comprehensive-reliance",
    expectedAsRaw("pvt-car-comprehensive-reliance"),
  );
  expect(a).toEqual(b);
});
