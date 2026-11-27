import { describe, expect, it } from "vitest";
import type { PageText } from "@/lib/extract/pages";
import { verifyQuote } from "@/lib/extract/verify";

const pages: PageText[] = [
  {
    page: 1,
    source: "ocr",
    text: "Less: No Claim Bonus (35%) 852 | LL for Employees of Insured\nTATA AlG GENERAL INSURANCE CO.LTD.",
  },
  {
    page: 2,
    source: "text_layer",
    text: "Previous  Policy Expiry Date   24-Mar-2026\nBasic Third-Party Liability 3416.00",
  },
  { page: 3, source: "none", text: "" },
];

describe("verifyQuote", () => {
  it("matches exactly after folding case and whitespace", () => {
    const c = verifyQuote(
      "previous policy expiry date 24-mar-2026",
      "24-Mar-2026",
      2,
      pages,
    );
    expect(c).toMatchObject({
      verified: true,
      page: 2,
      method: "text_layer",
      score: 1,
    });
  });

  it("tolerates OCR confusions (l/I/1, 0/O)", () => {
    const c = verifyQuote(
      "TATA AIG GENERAL INSURANCE CO.LTD.",
      "TATA AIG GENERAL INSURANCE CO.LTD.",
      1,
      pages,
    );
    expect(c).toMatchObject({ verified: true, method: "ocr" });
  });

  it("accepts an approximate match when most words and the whole value are present", () => {
    // "Employes" is misspelt (as OCR often does) so the exact match fails; 8 of 9 words still match.
    const c = verifyQuote(
      "Less: No Claim Bonus (35%) 852 LL for Employes",
      "35%",
      1,
      pages,
    );
    expect(c.verified).toBe(true);
    expect(c.score).toBeGreaterThanOrEqual(0.8);
    expect(c.note).toMatch(/approximate/);
  });

  it("rejects a quote whose value is not on the page", () => {
    const c = verifyQuote("Less: No Claim Bonus (45%)", "45%", 1, pages);
    expect(c.verified).toBe(false);
  });

  it("finds a quote on another page and says so", () => {
    const c = verifyQuote(
      "Basic Third-Party Liability 3416.00",
      "3416.00",
      1,
      pages,
    );
    expect(c).toMatchObject({ verified: true, page: 2 });
    expect(c.note).toMatch(/not on the cited page 1/);
  });

  it("explains when the cited page has no text (scanned, not OCR'd)", () => {
    const c = verifyQuote(
      "Registration No. UP78FZ1372",
      "UP78FZ1372",
      3,
      pages,
    );
    expect(c.verified).toBe(false);
    expect(c.note).toMatch(/no text available for the cited page 3/);
  });

  it("cannot verify anything without page text", () => {
    const c = verifyQuote("anything", "x", 1, [
      { page: 1, source: "none", text: "" },
    ]);
    expect(c).toMatchObject({ verified: false, method: null });
    expect(c.note).toMatch(/OCR unavailable/);
  });
});
