import { describe, expect, it } from "vitest";
import { UserFacingError } from "@/lib/errors";
import { analyzePolicy } from "@/lib/pipeline";
import { expectedAsRaw, fakeLlm, fixtureOcr, samplePolicy } from "./helpers";

describe("pipeline (extraction → rating)", () => {
  it("returns facts, a numbered trace, applicability, the rate and confidence", async () => {
    const { pageCount, result, extraction } = await analyzePolicy(
      {
        pdf: Buffer.from(samplePolicy("pvt-car-satp-go-digit")),
        filename: "x.pdf",
      },
      {
        llm: fakeLlm(expectedAsRaw("pvt-car-satp-go-digit")),
        ocr: fixtureOcr("pvt-car-satp-go-digit"),
      },
    );
    expect(pageCount).toBe(4);
    expect(extraction.model).toBe("fake-model");
    expect(result.facts.rtoCode.value).toBe("UP78");
    // Stand-alone TP: OD is "not applicable", never 0.
    expect(result.components.OD).toMatchObject({
      applicability: "not_applicable",
      ratePercent: null,
    });
    expect(result.components.TP).toMatchObject({
      applicability: "applicable",
      state: "resolved",
      ratePercent: 29.5,
    });
    expect(result.overallState).toBe("resolved");
    expect(result.confidence?.level).toMatch(/high|medium|low/);
    expect(result.explanation).toMatch(/TP: 29.5%/);
    expect(result.trace.map((s) => s.n)).toEqual(
      result.trace.map((_, i) => i + 1),
    );
  });

  it("turns a corrupted PDF into a clear user-facing error before calling the LLM", async () => {
    const llm = fakeLlm(expectedAsRaw("pvt-car-satp-go-digit"));
    const bad = Buffer.from("%PDF-1.7\nthis is not really a pdf\n%%EOF");
    await expect(
      analyzePolicy({ pdf: bad, filename: "bad.pdf" }, { llm, ocr: null }),
    ).rejects.toBeInstanceOf(UserFacingError);
    expect(llm.calls).toBe(0);
  });
});
