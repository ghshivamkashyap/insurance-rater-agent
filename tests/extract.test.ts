import { describe, expect, it } from "vitest";
import { extractPolicyFacts } from "@/lib/extract";
import {
  expectedAsRaw,
  fakeLlm,
  fixtureOcr,
  samplePolicy,
  type SampleName,
} from "./helpers";

/**
 * Extraction pipeline on the four real sample PDFs, with the LLM replaced by the hand-transcribed
 * facts (a "perfect" extraction) and OCR served from committed tesseract fixtures. Checks that the
 * deterministic part — page handling, OCR of cited pages, quote verification, normalisation and
 * derived facts — produces the values worked out in docs/expected-answers.md.
 */
async function run(name: SampleName) {
  const ocr = fixtureOcr(name);
  const out = await extractPolicyFacts(Buffer.from(samplePolicy(name)), {
    llm: fakeLlm(expectedAsRaw(name)),
    ocr,
  });
  return { ...out, ocr };
}

describe("extraction pipeline on the four samples", () => {
  it("HDFC ERGO comprehensive", async () => {
    const {
      normalized: n,
      facts,
      summary,
      ocr,
    } = await run("pvt-car-comprehensive-hdfc-ergo");
    expect(n).toMatchObject({
      insurerId: "HDFC_ERGO",
      insurerHasGrid: true,
      previousInsurerId: "TATA_AIG",
      policyType: "COMPREHENSIVE",
      vehicleClass: "PRIVATE_CAR",
      rtoCode: "HR26",
      state: "Haryana",
      fuel: null,
      cc: 1493,
      manufactureYear: 2023,
      ncbPercent: 35,
      previousNcbPercent: 25,
      odPremium: 8053,
      tpPremium: 3416,
      netPremium: 11869,
      totalPremium: 14005,
      policyStartDate: "2026-03-29",
      previousPolicyEndDate: "2026-03-28",
      businessType: "ROLLOVER",
      coverGapDays: 0,
      vehicleAgeYears: 3,
    });
    expect(n.addOnCovers).toContain("Zero Depreciation");
    // Only the cited (scanned) pages are OCR'd, not all 9.
    expect(ocr.requested.sort()).toEqual([1]);
    expect(summary.ocrPages).toEqual([1]);
    expect(facts.ncbPercent.citation).toMatchObject({
      kind: "policy",
      page: 1,
      quoteVerified: true,
      verifiedBy: "ocr",
    });
    expect(facts.fuelType).toMatchObject({ value: null, status: "not_found" });
    expect(facts.businessType).toMatchObject({
      value: "ROLLOVER",
      source: "derived",
    });
  });

  it("Go Digit stand-alone TP (faint registration, invalid manufacture year)", async () => {
    const {
      normalized: n,
      facts,
      warnings,
    } = await run("pvt-car-satp-go-digit");
    expect(n).toMatchObject({
      insurerId: "GO_DIGIT",
      policyType: "SATP",
      rtoCode: "UP78",
      state: "Uttar Pradesh",
      fuel: "PETROL",
      cc: 1086,
      manufactureYear: null,
      registrationYear: 2019,
      tpPremium: 3416,
      netPremium: 3466,
      totalPremium: 4089.88,
      paOwnerDriverOpted: false,
      businessType: "RENEWAL",
      coverGapDays: 0,
      vehicleAgeYears: 7,
    });
    expect(facts.manufactureYear.status).toBe("uncertain");
    expect(warnings.join(" ")).toMatch(/"0001-01-01".*not a valid year/);
    // The registration is printed in faint grey: OCR cannot read it, so the quote stays unverified.
    expect(facts.registrationNumber.citation).toMatchObject({
      quoteVerified: false,
    });
    expect(facts.registrationNumber.note).toMatch(/quote not verified/);
  });

  it("Reliance comprehensive (fuel not printed, Noida RTO)", async () => {
    const { normalized: n } = await run("pvt-car-comprehensive-reliance");
    expect(n).toMatchObject({
      insurerId: "RELIANCE",
      previousInsurerId: "RELIANCE",
      policyType: "COMPREHENSIVE",
      rtoCode: "UP16",
      state: "Uttar Pradesh",
      fuel: null,
      cc: 999,
      manufactureYear: 2020,
      ncbPercent: 25,
      previousNcbPercent: 20,
      odPremium: 4714,
      tpPremium: 2094,
      totalPremium: 8535,
      paOwnerDriverOpted: true,
      businessType: "RENEWAL",
      policyStartDate: "2025-12-23",
      previousPolicyEndDate: "2025-12-22",
      coverGapDays: 0,
    });
    expect(n.addOnCovers).toHaveLength(7);
  });

  it("Tata AIG stand-alone TP (578-day lapse)", async () => {
    const {
      normalized: n,
      warnings,
      steps,
    } = await run("pvt-car-satp-tata-aig");
    expect(n).toMatchObject({
      insurerId: "TATA_AIG",
      previousInsurerId: "TATA_AIG",
      policyType: "SATP",
      vehicleClass: "PRIVATE_CAR",
      rtoCode: "DL09",
      rtoCodeSeries: "DL9C",
      state: "Delhi",
      fuel: "CNG",
      cc: 998,
      manufactureYear: 2011,
      previousPolicyType: "COMPREHENSIVE",
      netPremium: 2154,
      businessType: "RENEWAL",
      policyStartDate: "2026-04-01",
      previousPolicyEndDate: "2024-08-30",
      coverGapDays: 578,
      vehicleAgeYears: 15,
    });
    expect(warnings.join(" ")).toMatch(/lapsed for 578 day/);
    expect(steps.map((s) => s.description).join("\n")).toMatch(
      /578 day\(s\) without cover/,
    );
  });

  it("verifies most quotes against OCR text and records the extraction summary", async () => {
    const { summary } = await run("pvt-car-comprehensive-hdfc-ergo");
    expect(summary.model).toBe("fake-model");
    expect(summary.quotesChecked).toBeGreaterThan(15);
    expect(summary.quotesVerified / summary.quotesChecked).toBeGreaterThan(0.6);
  });

  it("works without OCR: facts still extracted, quotes flagged unverified with a warning", async () => {
    const out = await extractPolicyFacts(
      Buffer.from(samplePolicy("pvt-car-satp-tata-aig")),
      {
        llm: fakeLlm(expectedAsRaw("pvt-car-satp-tata-aig")),
        ocr: null,
      },
    );
    expect(out.normalized.coverGapDays).toBe(578);
    expect(out.summary.quotesVerified).toBe(0);
    expect(out.warnings.join(" ")).toMatch(/OCR is not available/);
  });
});
