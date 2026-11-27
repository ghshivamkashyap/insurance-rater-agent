import { describe, expect, it } from "vitest";
import { normalizeFacts } from "@/lib/extract/normalize";
import type { RawExtraction, RawField } from "@/lib/extract/schema";
import { rate } from "@/lib/rating";
import {
  AnswersSchema,
  applyAnswers,
  type Answers,
} from "@/lib/rating/answers";
import { expectedAsRaw, type SampleName } from "./helpers";

/**
 * Reviewer answers: an ambiguous or refused result names the answers that would settle it; applying
 * them re-rates deterministically, with the answered facts recorded as source "user".
 */
const field = (value: string | null): RawField =>
  value == null
    ? {
        value: null,
        page: null,
        quote: null,
        confidence: 0.9,
        status: "not_found",
        note: null,
      }
    : {
        value,
        page: 1,
        quote: value,
        confidence: 0.95,
        status: "found",
        note: null,
      };

function base(
  sample: SampleName,
  patch: Partial<Record<keyof RawExtraction, string | null>> = {},
) {
  const raw = expectedAsRaw(sample);
  for (const [k, v] of Object.entries(patch))
    (raw as Record<string, RawField>)[k] = field(v ?? null);
  return normalizeFacts(raw, {});
}

function reRate(b: ReturnType<typeof base>, answers: Answers) {
  const { n, facts, choices } = applyAnswers(b.normalized, b.facts, answers);
  return { r: rate({ n, facts, choices }), facts };
}

describe("reviewer answers", () => {
  it("Tata lapse: asks whether to treat it as continuous; answering yes gives 38% with a penalty", () => {
    const b = base("pvt-car-satp-tata-aig");
    const before = rate({ n: b.normalized, facts: b.facts });
    expect(before.components.TP.state).toBe("unsupported");
    expect(before.clarify).toEqual(["treatLapseAsContinuous"]);

    const { r } = reRate(b, { treatLapseAsContinuous: true });
    expect(r.components.TP).toMatchObject({
      state: "resolved",
      ratePercent: 38,
    });
    expect(r.confidence.reasons.join(" ")).toMatch(/reviewer/);
    expect(r.steps.map((s) => s.description).join("\n")).toMatch(
      /reviewer confirmed/,
    );
  });

  it("Reliance with an unknown model: asks for the fuel; answering petrol gives 17.5% (fuel recorded as user)", () => {
    const b = base("pvt-car-comprehensive-reliance", {
      vehicleMake: "MARUTI",
      vehicleModel: "SWIFT",
      variant: "VXI",
    });
    const before = rate({ n: b.normalized, facts: b.facts });
    expect(before.components.OD.state).toBe("ambiguous");
    expect(before.clarify).toContain("fuel");

    const { r, facts } = reRate(b, { fuel: "PETROL" });
    expect(r.components.OD).toMatchObject({
      state: "resolved",
      ratePercent: 17.5,
    });
    expect(r.components.OD.candidates).toBeUndefined(); // answered, not inferred
    expect(facts.fuelType).toMatchObject({
      value: "PETROL",
      source: "user",
      status: "found",
    });
    expect(reRate(b, { fuel: "DIESEL" }).r.components.OD.ratePercent).toBe(5);
  });

  it("Tata package where the vehicle type matters: choosing the type resolves it", () => {
    const b = base("pvt-car-satp-tata-aig", {
      policyType: "Auto Secure - Private Car Package Policy",
      registrationNumber: "BR 01 AB 1234",
      rtoLocation: "PATNA",
      fuelType: "Petrol",
      ncbPercent: "20%",
      previousPolicyEndDate: "31/03/2026",
      addOnCovers: null,
    });
    expect(rate({ n: b.normalized, facts: b.facts }).clarify).toContain(
      "tataType",
    );
    expect(
      reRate(b, { tataType: "High End" }).r.components.OD.ratePercent,
    ).toBe(20);
    expect(reRate(b, { tataType: "Compact" }).r.components.OD.ratePercent).toBe(
      30,
    );
  });

  it("manufacture year answer also updates the derived vehicle age", () => {
    const b = base("pvt-car-satp-go-digit");
    const { n } = applyAnswers(b.normalized, b.facts, {
      manufactureYear: 2016,
    });
    expect(n.vehicleAgeYears).toBe(10);
  });

  it("validates answers", () => {
    expect(
      AnswersSchema.safeParse({ fuel: "PETROL", cc: "1197" }).data,
    ).toEqual({ fuel: "PETROL", cc: 1197 });
    expect(AnswersSchema.safeParse({ fuel: "WATER" }).success).toBe(false);
    expect(AnswersSchema.safeParse({ tataType: "Sports" }).success).toBe(false);
    expect(AnswersSchema.safeParse({ unknownKey: 1 }).success).toBe(false);
  });
});
