import { describe, expect, it } from "vitest";
import { UserFacingError } from "@/lib/errors";
import { analyzePolicy } from "@/lib/pipeline";
import { samplePolicy } from "./helpers";

describe("pipeline (M1 placeholder)", () => {
  it("opens a real sample PDF and reports its page count", async () => {
    const { pageCount, result } = await analyzePolicy({
      pdf: Buffer.from(samplePolicy("pvt-car-satp-go-digit")),
      filename: "x.pdf",
    });
    expect(pageCount).toBe(4);
    // Placeholder must never claim a rate.
    expect(result.components.OD.ratePercent).toBeNull();
    expect(result.components.TP.ratePercent).toBeNull();
    expect(result.overallState).not.toBe("resolved");
  });

  it("turns a corrupted PDF into a clear user-facing error", async () => {
    const bad = Buffer.from("%PDF-1.7\nthis is not really a pdf\n%%EOF");
    await expect(
      analyzePolicy({ pdf: bad, filename: "bad.pdf" }),
    ).rejects.toBeInstanceOf(UserFacingError);
  });
});
