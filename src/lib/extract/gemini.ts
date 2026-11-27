import { ApiError, GoogleGenAI, ThinkingLevel, type Part } from "@google/genai";
import { UserFacingError } from "@/lib/errors";
import {
  GEMINI_RESPONSE_SCHEMA,
  parseRawExtraction,
  type RawExtraction,
} from "@/lib/extract/schema";

/** One call to the model, kept in the run's metadata so failures are explainable. */
export interface LlmAttempt {
  model: string;
  attempt: number;
  /** quota = the model's request quota is used up (e.g. free tier: 20 requests/day/model) — retrying won't help. */
  outcome: "ok" | "busy" | "timeout" | "invalid_reply" | "rejected" | "quota";
  status?: number;
  message?: string;
  ms: number;
}

export interface LlmResult {
  provider: string;
  model: string;
  raw: RawExtraction;
  attempts: LlmAttempt[];
  usage?: {
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

/** Extraction provider boundary — swap Gemini for another provider (or a PII-masking proxy) here. */
export interface LlmExtractor {
  readonly provider: string;
  extract(pdf: Buffer, prompt: string): Promise<LlmResult>;
}

/** Extraction failed for a non-transient reason; keeps every attempt for the run's metadata. */
export class ExtractionFailedError extends UserFacingError {
  constructor(
    message: string,
    readonly attempts: LlmAttempt[],
  ) {
    super(message);
    this.name = "ExtractionFailedError";
  }
}

/** Every model was overloaded / unavailable: the run should be retried later, not failed. */
export class ServiceBusyError extends Error {
  constructor(
    message: string,
    readonly attempts: LlmAttempt[],
  ) {
    super(message);
    this.name = "ServiceBusyError";
  }
}

export interface GeminiOptions {
  apiKey: string;
  /** Tried in order; later models are fallbacks when earlier ones are overloaded or reject the request. */
  models: string[];
  /** For Gemini 3.x models; "default" leaves the model's own setting. */
  thinkingLevel?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH" | "default";
  attemptsPerModel?: number;
  attemptTimeoutMs?: number;
  /** Stop starting new attempts after this long. */
  deadlineMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Test seam: replaces the network call to `models.generateContent`. */
  generate?: GenerateFn;
}

export type GenerateFn = (req: {
  model: string;
  parts: Part[];
  config: Record<string, unknown>;
}) => Promise<{
  text?: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}>;

/** Above this size the PDF is uploaded with the Files API instead of being sent inline (inline limit ≈ 20 MB base64). */
const INLINE_MAX_BYTES = 14 * 1024 * 1024;

export class GeminiExtractor implements LlmExtractor {
  readonly provider = "gemini";
  private readonly ai: GoogleGenAI;
  private readonly o: Required<Omit<GeminiOptions, "apiKey" | "generate">>;
  private readonly generate: GenerateFn;

  constructor(opts: GeminiOptions) {
    this.o = {
      models: opts.models,
      thinkingLevel: opts.thinkingLevel ?? "LOW",
      attemptsPerModel: opts.attemptsPerModel ?? 3,
      attemptTimeoutMs: opts.attemptTimeoutMs ?? 180_000,
      deadlineMs: opts.deadlineMs ?? 5 * 60_000,
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
    // SDK-level retries off: retries and model fallback are handled (and logged) below.
    this.ai = new GoogleGenAI({
      apiKey: opts.apiKey,
      httpOptions: {
        timeout: this.o.attemptTimeoutMs,
        retryOptions: { attempts: 1 },
      },
    });
    this.generate =
      opts.generate ??
      (({ model, parts, config }) =>
        this.ai.models.generateContent({
          model,
          contents: [{ role: "user", parts }],
          config,
        }));
  }

  async extract(pdf: Buffer, prompt: string): Promise<LlmResult> {
    const started = Date.now();
    const attempts: LlmAttempt[] = [];
    let uploadedName: string | null = null;

    try {
      let pdfPart: Part;
      if (pdf.byteLength <= INLINE_MAX_BYTES) {
        pdfPart = {
          inlineData: {
            mimeType: "application/pdf",
            data: pdf.toString("base64"),
          },
        };
      } else {
        const file = await this.uploadPdf(pdf);
        uploadedName = file.name;
        pdfPart = {
          fileData: { fileUri: file.uri, mimeType: "application/pdf" },
        };
      }

      for (const model of this.o.models) {
        let invalidReplies = 0;
        for (let attempt = 1; attempt <= this.o.attemptsPerModel; attempt++) {
          if (Date.now() - started > this.o.deadlineMs) break;
          const t0 = Date.now();
          try {
            const res = await this.generate({
              model,
              parts: [pdfPart, { text: prompt }],
              config: {
                temperature: 0,
                responseMimeType: "application/json",
                responseSchema: GEMINI_RESPONSE_SCHEMA,
                ...this.thinkingFor(model),
              },
            });
            try {
              const raw = parseRawExtraction(res.text ?? "");
              attempts.push({
                model,
                attempt,
                outcome: "ok",
                ms: Date.now() - t0,
              });
              const u = res.usageMetadata;
              return {
                provider: this.provider,
                model,
                raw,
                attempts,
                usage: u
                  ? {
                      promptTokens: u.promptTokenCount,
                      outputTokens: u.candidatesTokenCount,
                      totalTokens: u.totalTokenCount,
                    }
                  : undefined,
              };
            } catch (parseErr) {
              attempts.push({
                model,
                attempt,
                outcome: "invalid_reply",
                message: String((parseErr as Error).message).slice(0, 300),
                ms: Date.now() - t0,
              });
              if (++invalidReplies >= 2) break; // retry once, then try the next model
              continue;
            }
          } catch (err) {
            const a = classify(err);
            attempts.push({ model, attempt, ...a, ms: Date.now() - t0 });
            // 400/403/404 or an exhausted quota: retrying the same model will not help — try the next one.
            if (a.outcome === "rejected" || a.outcome === "quota") break;
            if (attempt < this.o.attemptsPerModel)
              await this.o.sleep(backoffMs(attempt));
          }
        }
        if (Date.now() - started > this.o.deadlineMs) break;
      }
    } finally {
      if (uploadedName)
        await this.ai.files
          .delete({ name: uploadedName })
          .catch(() => undefined);
    }

    const transient = attempts.some(
      (a) => a.outcome === "busy" || a.outcome === "timeout",
    );
    if (transient) {
      throw new ServiceBusyError(
        "The AI extraction service (Gemini) is overloaded or not responding.",
        attempts,
      );
    }
    if (attempts.every((a) => a.outcome === "quota")) {
      throw new ExtractionFailedError(
        "The Gemini API quota is used up for every configured model (the free tier allows about 20 requests per model per day). Enable billing on the Google AI project or try again after the daily reset.",
        attempts,
      );
    }
    if (attempts.every((a) => a.outcome === "invalid_reply")) {
      throw new ExtractionFailedError(
        'The AI extraction returned unreadable results for this document. Use "Re-run" to try again.',
        attempts,
      );
    }
    const last = attempts.at(-1);
    throw new ExtractionFailedError(
      `The AI extraction service rejected the request${last?.status ? ` (HTTP ${last.status})` : ""}. Check the Gemini API key and model settings.`,
      attempts,
    );
  }

  private thinkingFor(model: string) {
    if (this.o.thinkingLevel === "default" || !/^gemini-3/.test(model))
      return {};
    return {
      thinkingConfig: { thinkingLevel: ThinkingLevel[this.o.thinkingLevel] },
    };
  }

  /** Files API upload for large PDFs; waits until Google has processed the file. Deleted after the call. */
  private async uploadPdf(pdf: Buffer): Promise<{ name: string; uri: string }> {
    let file = await this.ai.files.upload({
      file: new Blob([new Uint8Array(pdf)], { type: "application/pdf" }),
      config: { mimeType: "application/pdf" },
    });
    for (let i = 0; i < 30 && file.state === "PROCESSING" && file.name; i++) {
      await this.o.sleep(2_000);
      file = await this.ai.files.get({ name: file.name });
    }
    if (!file.name || !file.uri || file.state === "FAILED") {
      throw new UserFacingError(
        "The PDF could not be uploaded to the AI extraction service.",
      );
    }
    return { name: file.name, uri: file.uri };
  }
}

function classify(
  err: unknown,
): Pick<LlmAttempt, "outcome" | "status" | "message"> {
  const message = String((err as Error)?.message ?? err).slice(0, 300);
  if (err instanceof ApiError) {
    const status = err.status;
    // 429 is either a short rate limit (retry) or an exhausted quota such as the free tier's per-day limit (don't).
    if (
      status === 429 &&
      /quota|PerDay|RESOURCE_EXHAUSTED.*free_tier/i.test(err.message)
    ) {
      return { outcome: "quota", status, message };
    }
    if (status === 429 || status === 408 || status >= 500)
      return { outcome: "busy", status, message };
    return { outcome: "rejected", status, message };
  }
  const name = (err as { name?: string })?.name ?? "";
  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    /timed? ?out|aborted/i.test(message)
  ) {
    return { outcome: "timeout", message };
  }
  // Network failures (DNS, reset, refused) are transient; anything else (e.g. SDK argument validation) is not.
  if (
    /fetch failed|network|socket|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE/i.test(
      `${message} ${String((err as { cause?: unknown })?.cause ?? "")}`,
    )
  ) {
    return { outcome: "busy", message };
  }
  return { outcome: "rejected", message };
}

/** 10 s, 25 s, … with jitter. */
function backoffMs(attempt: number): number {
  const base = attempt === 1 ? 10_000 : 25_000;
  return base + Math.floor(Math.random() * 3_000);
}
