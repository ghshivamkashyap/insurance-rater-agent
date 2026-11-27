import { ApiError } from "@google/genai";
import { describe, expect, it } from "vitest";
import {
  GeminiExtractor,
  ServiceBusyError,
  type GenerateFn,
} from "@/lib/extract/gemini";
import { parseRawExtraction } from "@/lib/extract/schema";
import { expectedAsRaw } from "./helpers";

const goodReply = JSON.stringify(expectedAsRaw("pvt-car-satp-go-digit"));
const pdf = Buffer.from("%PDF-1.7 tiny");

/** A scripted transport: each call consumes the next step (an error to throw or a reply text). */
function scripted(steps: (Error | string)[]) {
  const calls: string[] = [];
  const generate: GenerateFn = async ({ model }) => {
    calls.push(model);
    const s = steps.shift();
    if (s === undefined) throw new Error("no more scripted steps");
    if (s instanceof Error) throw s;
    return { text: s };
  };
  return { generate, calls };
}

const busy = () =>
  new ApiError({
    message: "This model is currently experiencing high demand",
    status: 503,
  });
const noSleep = async () => undefined;

function extractor(generate: GenerateFn, models = ["model-a", "model-b"]) {
  return new GeminiExtractor({
    apiKey: "test",
    models,
    attemptsPerModel: 3,
    generate,
    sleep: noSleep,
  });
}

describe("GeminiExtractor retries and fallback", () => {
  it("retries a busy model and succeeds", async () => {
    const t = scripted([busy(), goodReply]);
    const r = await extractor(t.generate).extract(pdf, "prompt");
    expect(r.model).toBe("model-a");
    expect(r.attempts.map((a) => a.outcome)).toEqual(["busy", "ok"]);
    expect(r.raw.registrationNumber.value).toBe("UP78FZ1372");
  });

  it("falls back to the next model when the first stays busy", async () => {
    const t = scripted([busy(), busy(), busy(), goodReply]);
    const r = await extractor(t.generate).extract(pdf, "prompt");
    expect(r.model).toBe("model-b");
    expect(t.calls).toEqual(["model-a", "model-a", "model-a", "model-b"]);
  });

  it("skips a model that rejects the request (e.g. 404 unknown model) without retrying it", async () => {
    const t = scripted([
      new ApiError({ message: "model not found", status: 404 }),
      goodReply,
    ]);
    const r = await extractor(t.generate).extract(pdf, "prompt");
    expect(t.calls).toEqual(["model-a", "model-b"]);
    expect(r.attempts[0]).toMatchObject({ outcome: "rejected", status: 404 });
  });

  it("retries an unreadable reply once, then moves on", async () => {
    const t = scripted(["not json", '{"insurer": 1}', goodReply]);
    const r = await extractor(t.generate).extract(pdf, "prompt");
    expect(t.calls).toEqual(["model-a", "model-a", "model-b"]);
    expect(r.attempts.map((a) => a.outcome)).toEqual([
      "invalid_reply",
      "invalid_reply",
      "ok",
    ]);
  });

  it("does not retry a model whose daily quota is used up, and says so when every model is out of quota", async () => {
    const quota = () =>
      new ApiError({
        message:
          '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED","details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}',
        status: 429,
      });
    const t = scripted([quota(), quota()]);
    const err = await extractor(t.generate)
      .extract(pdf, "prompt")
      .catch((e) => e);
    expect(t.calls).toEqual(["model-a", "model-b"]); // one call each, no retries
    expect(err).not.toBeInstanceOf(ServiceBusyError);
    expect((err as Error).message).toMatch(/quota is used up/);
  });

  it("treats a local SDK/argument error as a rejection, not as 'busy'", async () => {
    const t = scripted([
      new Error("model is required and must be a string"),
      goodReply,
    ]);
    const r = await extractor(t.generate).extract(pdf, "prompt");
    expect(r.attempts[0].outcome).toBe("rejected");
    expect(t.calls).toEqual(["model-a", "model-b"]);
  });

  it("raises ServiceBusyError (retry later, not a failure) when every model is busy", async () => {
    const t = scripted(Array.from({ length: 6 }, busy));
    const err = await extractor(t.generate)
      .extract(pdf, "prompt")
      .catch((e) => e);
    expect(err).toBeInstanceOf(ServiceBusyError);
    expect((err as ServiceBusyError).attempts).toHaveLength(6);
  });

  it("sends the JSON schema, temperature 0 and a low thinking level for Gemini 3 models", async () => {
    let seen: Record<string, unknown> = {};
    const generate: GenerateFn = async ({ config }) => {
      seen = config;
      return { text: goodReply };
    };
    await new GeminiExtractor({
      apiKey: "k",
      models: ["gemini-3.5-flash"],
      generate,
      sleep: noSleep,
    }).extract(pdf, "p");
    expect(seen.temperature).toBe(0);
    expect(seen.responseMimeType).toBe("application/json");
    expect(seen.responseSchema).toBeTruthy();
    expect(seen.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
  });
});

describe("parseRawExtraction", () => {
  it("accepts a fenced JSON reply", () => {
    expect(
      parseRawExtraction("```json\n" + goodReply + "\n```").insurer.value,
    ).toBe("Go Digit General Insurance Ltd.");
  });

  it("downgrades 'found' with an empty value to not_found", () => {
    const raw = JSON.parse(goodReply);
    raw.fuelType = {
      value: "  ",
      page: 1,
      quote: null,
      confidence: 0.5,
      status: "found",
    };
    expect(parseRawExtraction(JSON.stringify(raw)).fuelType).toMatchObject({
      value: null,
      status: "not_found",
    });
  });

  it("rejects a reply missing fields", () => {
    expect(() => parseRawExtraction('{"insurer": {"value": "x"}}')).toThrow();
  });
});
