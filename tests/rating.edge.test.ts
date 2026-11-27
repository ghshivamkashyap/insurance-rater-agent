import { describe, expect, it } from "vitest";
import { normalizeFacts } from "@/lib/extract/normalize";
import type { RawExtraction, RawField } from "@/lib/extract/schema";
import { rate } from "@/lib/rating";
import { parseDigitNote } from "@/lib/rating/digit";
import { expectedAsRaw, type SampleName } from "./helpers";

/**
 * Resolver edge cases. Each starts from a sample's hand-transcribed facts and changes what the
 * policy "prints", so the facts go through the same normalisation as a real extraction.
 */
const field = (value: string | null, page = 1, quote?: string): RawField =>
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
        page,
        quote: quote ?? value,
        confidence: 0.95,
        status: "found",
        note: null,
      };

function rated(
  sample: SampleName,
  patch: Partial<Record<keyof RawExtraction, string | null | RawField>>,
) {
  const raw = expectedAsRaw(sample);
  for (const [k, v] of Object.entries(patch)) {
    (raw as Record<string, RawField>)[k] =
      v != null && typeof v === "object" ? v : field(v as string | null);
  }
  const { normalized, facts } = normalizeFacts(raw, {});
  return rate({ n: normalized, facts });
}

const HDFC = "pvt-car-comprehensive-hdfc-ergo" as const;
const DIGIT = "pvt-car-satp-go-digit" as const;
const RELIANCE = "pvt-car-comprehensive-reliance" as const;
const TATA = "pvt-car-satp-tata-aig" as const;

describe("routing and applicability", () => {
  it("unknown insurer → unsupported (no grid), never a guessed rate", () => {
    const r = rated(HDFC, { insurer: "Some Unknown General Insurance Ltd" });
    expect(r.overallState).toBe("unsupported");
    expect(r.components.OD.reason).toMatch(/No commission grid is supplied/);
  });

  it("recognised insurer without a grid (ICICI Lombard) → unsupported, naming it", () => {
    const r = rated(HDFC, {
      insurer: "ICICI Lombard General Insurance Co. Ltd.",
    });
    expect(r.components.OD).toMatchObject({ state: "unsupported" });
    expect(r.components.OD.reason).toMatch(/ICICI Lombard/);
  });

  it("a document that is not a motor policy → unsupported with a clear reason (not a question)", () => {
    const r = rated(
      HDFC,
      Object.fromEntries(
        Object.keys(expectedAsRaw(HDFC)).map((k) => [k, null]),
      ) as Record<keyof RawExtraction, null>,
    );
    expect(r.overallState).toBe("unsupported");
    expect(r.components.OD.reason).toMatch(
      /does not look like a motor insurance policy/,
    );
    expect(r.clarify).toEqual([]);
  });

  it("insurer not readable → ambiguous with a question", () => {
    const r = rated(HDFC, { insurer: null });
    expect(r.overallState).toBe("ambiguous");
    expect(r.clarifications).toContain("Which insurer issued this policy?");
  });

  it("policy type unreadable → ambiguous", () => {
    const r = rated(HDFC, { policyType: "Motor Insurance Policy" });
    expect(r.overallState).toBe("ambiguous");
    expect(r.components.OD.question).toMatch(/comprehensive/);
  });

  it("stand-alone TP → OD is 'not applicable', never 0%", () => {
    const r = rated(DIGIT, {});
    expect(r.components.OD).toMatchObject({
      applicability: "not_applicable",
      ratePercent: null,
      confidence: 0,
    });
  });

  it("two-wheeler policy → out of the private-car grids' scope", () => {
    const r = rated(DIGIT, {
      vehicleClass: "Two Wheeler",
      policyType: "Two Wheeler Liability Only Policy",
    });
    expect(r.components.TP.state).toBe("unsupported");
    expect(r.components.TP.reason).toMatch(/private cars only/);
  });
});

describe("HDFC ERGO", () => {
  it("Delhi registration → Zone 1 → 17.5%", () => {
    const r = rated(HDFC, {
      registrationNumber: "DL-3C-AB-1234",
      rtoLocation: "DELHI",
    });
    expect(r.components.OD).toMatchObject({
      state: "resolved",
      ratePercent: 17.5,
    });
  });

  it("Karnataka: Bangalore → Zone 1, elsewhere → Zone 2, unknown city → ambiguous", () => {
    expect(
      rated(HDFC, {
        registrationNumber: "KA-01-AB-1234",
        rtoLocation: "Bengaluru Central",
      }).components.OD.ratePercent,
    ).toBe(17.5);
    expect(
      rated(HDFC, {
        registrationNumber: "KA-09-AB-1234",
        rtoLocation: "Mysore",
      }).components.OD.ratePercent,
    ).toBe(15);
    const r = rated(HDFC, {
      registrationNumber: "KA-09-AB-1234",
      rtoLocation: null,
    });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.candidates?.map((c) => c.ratePercent)).toEqual([
      15, 17.5,
    ]);
  });

  it("state missing from the zone map (Ladakh) → unsupported", () => {
    const r = rated(HDFC, {
      registrationNumber: "LA-01-AB-1234",
      rtoLocation: "Leh",
    });
    expect(r.components.OD.state).toBe("unsupported");
    expect(r.components.OD.reason).toMatch(/not listed in the zone map/);
  });

  it("OD premium exactly on an undefined slab boundary (₹10,000) → ambiguous", () => {
    const r = rated(HDFC, { odPremium: "10,000" });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.reason).toMatch(/boundary/);
  });

  it("uncertain OD premium (quoted from the basic-OD line) → ambiguous, not a guessed slab", () => {
    const r = rated(HDFC, {
      odPremium: field("2433", 1, "Basic Own Damage 2433"),
    });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.question).toMatch(/net own-damage premium/);
  });

  it("SAOD: fuel matters (15% petrol vs 11% non-petrol) → inferred from the model (Bolero Neo → diesel)", () => {
    const r = rated(HDFC, {
      policyType: "Private Car Stand-alone Own Damage Policy",
    });
    expect(r.components.TP.applicability).toBe("not_applicable");
    expect(r.components.OD).toMatchObject({
      state: "resolved",
      ratePercent: 11,
    });
    expect(r.components.OD.candidates?.map((c) => c.ratePercent)).toEqual([15]);
  });

  it("SAOD with a model that is not in the fuel table → ambiguous with both rates", () => {
    const r = rated(HDFC, {
      policyType: "Private Car Stand-alone Own Damage Policy",
      vehicleModel: "XUV700",
      vehicleMake: "MAHINDRA",
    });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.candidates?.map((c) => c.ratePercent)).toEqual([
      11, 15,
    ]);
  });
});

describe("Go Digit (stand-alone TP)", () => {
  it("RTO in the All_India_Decline cluster → unsupported (0%, declined)", () => {
    const r = rated(DIGIT, { registrationNumber: "CG05AB1234" });
    expect(r.components.TP.state).toBe("unsupported");
    expect(r.components.TP.reason).toMatch(/All_India_Decline|0%/);
  });

  it("decline note: HR_Bad petrol 1000–1500 cc under 10 years → declined; older vehicle → 5%", () => {
    const young = rated(DIGIT, {
      registrationNumber: "HR04AB1234",
      cubicCapacity: "1197",
      manufactureYear: "2020",
    });
    expect(young.components.TP.state).toBe("unsupported");
    expect(young.components.TP.reason).toMatch(
      /1000-1500CC and <10 age is declined/,
    );
    const old = rated(DIGIT, {
      registrationNumber: "HR04AB1234",
      cubicCapacity: "1197",
      manufactureYear: "2012",
    });
    expect(old.components.TP).toMatchObject({
      state: "resolved",
      ratePercent: 5,
    });
  });

  it('"Few RTOs … declined" note that covers the vehicle → ambiguous (the RTOs are not listed)', () => {
    const r = rated(DIGIT, {
      registrationNumber: "DL01AB1234",
      cubicCapacity: "796",
      manufactureYear: "2021",
    });
    expect(r.components.TP.state).toBe("ambiguous");
    expect(r.components.TP.question).toMatch(
      /one of the RTOs Go Digit declines/,
    );
  });

  it("engine exactly 1000 cc (between <1000 and >1000) → ambiguous", () => {
    const r = rated(DIGIT, { cubicCapacity: "1000" });
    expect(r.components.TP.state).toBe("ambiguous");
    expect(r.components.TP.reason).toMatch(
      /1000 cc sits exactly on a band boundary/,
    );
  });

  it("electric vehicle → unsupported (no EV segment)", () => {
    expect(rated(DIGIT, { fuelType: "Electric" }).components.TP.state).toBe(
      "unsupported",
    );
  });

  it("comprehensive renewal → unsupported (no private-car package grid in the workbook)", () => {
    const r = rated(DIGIT, { policyType: "Digit Private Car Package Policy" });
    expect(r.components.OD.state).toBe("unsupported");
    expect(r.components.OD.reason).toMatch(/no private-car package/);
  });

  it("parses the decline notes it relies on", () => {
    expect(parseDigitNote("1000-1500CC and <10 age is declined")).toMatchObject(
      { someRtos: false, cc: { min: 1000, max: 1500 }, age: "LT10" },
    );
    expect(
      parseDigitNote("More than 1500CC and 10+age is declined"),
    ).toMatchObject({ cc: { min: 1500, minExclusive: true }, age: "GE10" });
    expect(parseDigitNote("Few RTOs for all age are declined")).toMatchObject({
      someRtos: true,
    });
    expect(parseDigitNote("Payout on net premium")).toBeNull();
  });
});

describe("Reliance", () => {
  it("engine ≥ 1000 cc → no small-car reduction (22.5%)", () => {
    expect(
      rated(RELIANCE, { cubicCapacity: "1199" }).components.OD.ratePercent,
    ).toBe(22.5);
  });

  it("tyre / RTI add-on → +2.5 (22.5 − 5 + 2.5 = 20%)", () => {
    expect(
      rated(RELIANCE, { addOnCovers: "Nil Depreciation, Tyre Protector" })
        .components.OD.ratePercent,
    ).toBe(20);
  });

  it("no owner-driver PA cover → −1 (16.5%)", () => {
    const r = rated(RELIANCE, {
      paOwnerDriver: field("NA", 2, "Compulsory PA cover to Owner Driver NA"),
    });
    expect(r.components.OD.ratePercent).toBe(16.5);
  });

  it("CPA unknown and it changes the rate → ambiguous", () => {
    const r = rated(RELIANCE, { paOwnerDriver: null });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.question).toMatch(/PA cover/);
  });

  it("fuel not printed and model not in the fuel table → ambiguous between petrol and diesel", () => {
    const r = rated(RELIANCE, {
      vehicleMake: "MARUTI",
      vehicleModel: "SWIFT",
      variant: "VXI",
    });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.candidates?.map((c) => c.ratePercent)).toEqual([
      5, 17.5,
    ]);
  });

  it("no previous-policy details → ambiguous (new business cannot be told apart from a renewal)", () => {
    const r = rated(RELIANCE, {
      previousInsurer: null,
      previousPolicyEndDate: null,
      previousPolicyType: null,
    });
    expect(r.overallState).toBe("ambiguous");
    expect(r.components.OD.question).toMatch(
      /new business, or a renewal\/rollover/,
    );
  });

  it("new business → unsupported (the grid is for old business only)", () => {
    const { normalized, facts } = normalizeFacts(expectedAsRaw(RELIANCE), {});
    const r = rate({ n: { ...normalized, businessType: "NEW" }, facts });
    expect(r.overallState).toBe("unsupported");
    expect(r.components.OD.reason).toMatch(/old business only/);
  });

  it("Chandigarh RTO → unsupported (no private-car row covers it)", () => {
    const r = rated(RELIANCE, { registrationNumber: "CH01AB1234" });
    expect(r.components.OD.state).toBe("unsupported");
    expect(r.components.OD.reason).toMatch(/Chandigarh/);
  });

  it("stand-alone TP → STP column is 0 → unsupported (no payout)", () => {
    const r = rated(RELIANCE, {
      policyType: "Reliance Private Car Liability Only Policy",
    });
    expect(r.components.OD.applicability).toBe("not_applicable");
    expect(r.components.TP.state).toBe("unsupported");
  });
});

describe("Tata AIG", () => {
  it("continuous renewal (no lapse) → 38% (V511), vehicle type does not matter", () => {
    const r = rated(TATA, { previousPolicyEndDate: "31/03/2026" });
    expect(r.components.TP).toMatchObject({
      state: "resolved",
      ratePercent: 38,
    });
    expect(r.components.TP.rateCitation).toMatchObject({ cell: "V511" });
    expect(r.components.TP.basis).toBe("net premium");
  });

  it("short gap (30 days) still counts as continuous", () => {
    expect(
      rated(TATA, { previousPolicyEndDate: "01/03/2026" }).components.TP
        .ratePercent,
    ).toBe(38);
  });

  it("package policy where the vehicle type changes the rate (Bihar) → ambiguous asking for the type", () => {
    const r = rated(TATA, {
      policyType: "Auto Secure - Private Car Package Policy",
      registrationNumber: "BR 01 AB 1234",
      rtoLocation: "PATNA",
      fuelType: "Petrol",
      ncbPercent: "20%",
      previousPolicyEndDate: "31/03/2026",
      addOnCovers: null,
    });
    expect(r.components.OD.state).toBe("ambiguous");
    expect(r.components.OD.candidates?.map((c) => c.ratePercent)).toEqual([
      20, 30,
    ]);
    expect(r.components.OD.question).toMatch(/Tata AIG vehicle type/);
    expect(r.components.TP).toMatchObject({
      state: "resolved",
      ratePercent: 0,
    }); // package payout on OD only
  });

  it("state without a cluster column (Ladakh) → unsupported", () => {
    const r = rated(TATA, {
      registrationNumber: "LA 01 AB 1234",
      rtoLocation: "LEH",
      previousPolicyEndDate: "31/03/2026",
    });
    expect(r.components.TP.state).toBe("unsupported");
    expect(r.components.TP.reason).toMatch(/No Tata AIG cluster/);
  });
});
