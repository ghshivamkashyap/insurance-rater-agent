import { describe, expect, it } from "vitest";
import {
  daysBetween,
  normalizeFuel,
  normalizePolicyType,
  normalizeVehicleClass,
  parseAmount,
  parseCc,
  parseDate,
  parsePercent,
  parseRegistration,
  parseYear,
} from "@/lib/extract/parse";
import { matchInsurer } from "@/lib/reference/insurers";

describe("parseRegistration", () => {
  it.each([
    ["HR-26-FB-8239", "HR", "HR26", null],
    ["UP78FZ1372", "UP", "UP78", null],
    ["UP16CS5830", "UP", "UP16", null],
    ["DL 9C AB 2893", "DL", "DL09", "DL9C"],
    ["MH 01 AB 1234", "MH", "MH01", null],
    ["ka-5-mn-77", "KA", "KA05", null],
  ])("%s → state %s, RTO %s", (text, state, rto, series) => {
    const r = parseRegistration(text);
    expect(r?.stateCode).toBe(state);
    expect(r?.rtoCode).toBe(rto);
    expect(r?.rtoCodeSeries).toBe(series);
  });

  it("recognises Bharat-series numbers as having no state", () => {
    const r = parseRegistration("22 BH 1234 AA");
    expect(r?.bharatSeries).toBe(true);
    expect(r?.rtoCode).toBeNull();
  });

  it.each(["NEW", "", "APPLIED FOR", "12345"])("rejects %j", (t) => {
    expect(parseRegistration(t)).toBeNull();
  });
});

describe("parseDate (Indian formats → ISO)", () => {
  it.each([
    ["29/03/2026", "2026-03-29"],
    ["From 29/03/2026 To 28/03/2027", "2026-03-29"],
    ["25-Mar-2026", "2026-03-25"],
    ["22-Dec-25", "2025-12-22"],
    ["29 Mar, 2026 00:01 hrs", "2026-03-29"],
    ["01/04/2026 (00:00 Hrs)", "2026-04-01"],
    ["2026-03-25", "2026-03-25"],
    ["From 00:00 Hrs on 23-Dec-2025 to Midnight of 22-Dec-2026", "2025-12-23"],
    ["12 Dec 2025 06:00", "2025-12-12"],
  ])("%s → %s", (text, iso) => expect(parseDate(text)).toBe(iso));

  it("treats placeholder and impossible dates as unknown", () => {
    expect(parseDate("0001-01-01")).toBeNull();
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("NA")).toBeNull();
    expect(parseDate(null)).toBeNull();
  });

  it("daysBetween", () => {
    expect(daysBetween("2024-08-30", "2026-04-01")).toBe(579);
    expect(daysBetween("2026-03-28", "2026-03-29")).toBe(1);
  });
});

describe("numbers", () => {
  it.each([
    ["₹ 8,053", 8053],
    ["Rs. 3,416.00", 3416],
    ["-350.01", 350.01],
    ["4089.88", 4089.88],
    ["NA", null],
  ])("parseAmount(%j) = %j", (t, n) => expect(parseAmount(t)).toBe(n));

  it.each([
    ["35%", 35],
    ["25 %", 25],
    ["Less: No Claim Bonus (35%)", 35],
    ["150%", null],
  ])("parsePercent(%j) = %j", (t, n) => expect(parsePercent(t)).toBe(n));

  it.each([
    ["1086 CC", 1086],
    ["1,493", 1493],
    ["999", 999],
    ["30 KW", null],
  ])("parseCc(%j) = %j", (t, n) => expect(parseCc(t)).toBe(n));

  it.each([
    ["2023", 2023],
    ["OCT-2020", 2020],
    ["02/11/2011", 2011],
    ["0001-01-01", null],
    ["2099", null],
  ])("parseYear(%j) = %j", (t, n) => expect(parseYear(t, 2027)).toBe(n));
});

describe("classification", () => {
  it.each([
    ["PRIVATE CAR COMPREHENSIVE POLICY", "COMPREHENSIVE"],
    ["Reliance Private Car Package Policy", "COMPREHENSIVE"],
    ["Digit Private Car Liability Only Policy", "SATP"],
    ["Auto Secure - Liability Only Policy", "SATP"],
    ["Private Car Stand-alone Own Damage Policy", "SAOD"],
    ["Motor Policy", null],
  ])("policy type %j → %s", (t, v) => expect(normalizePolicyType(t)).toBe(v));

  it.each([
    ["Petrol", "PETROL"],
    ["DIESEL", "DIESEL"],
    ["CNG", "CNG"],
    ["Petrol + CNG", "CNG"],
    ["Electric", "ELECTRIC"],
    ["Petrol Hybrid", "HYBRID"],
    ["Unknown", null],
  ])("fuel %j → %s", (t, v) => expect(normalizeFuel(t)).toBe(v));

  it("vehicle class from any hint", () => {
    expect(normalizeVehicleClass("Private Car")).toBe("PRIVATE_CAR");
    expect(
      normalizeVehicleClass(
        null,
        "Auto Secure - Liability Only Policy",
        "HATCH BACK",
      ),
    ).toBe("PRIVATE_CAR");
    expect(normalizeVehicleClass("Two Wheeler")).toBe("TWO_WHEELER");
    expect(normalizeVehicleClass(null, null, null)).toBeNull();
  });
});

describe("matchInsurer (OCR-tolerant)", () => {
  it.each([
    ["HDFC ERGO General Insurance Company Limited", "HDFC_ERGO"],
    ["TATA AIG GENERAL INSURANCE CO.LTD.", "TATA_AIG"],
    ["TATA AlG GENERAL INSURANCE", "TATA_AIG"],
    ["Go Digit General Insurance Ltd.", "GO_DIGIT"],
    ["Reliance General Insurance Company Ltd.", "RELIANCE"],
    ["IndusInd General Insurance", "RELIANCE"],
    ["ICICI Lombard General Insurance", "ICICI_LOMBARD"],
    ["Some Unknown Insurer Ltd", null],
  ])("%s → %s", (t, id) => expect(matchInsurer(t)?.id ?? null).toBe(id));
});
