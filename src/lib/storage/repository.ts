import { createHash } from "node:crypto";
import {
  GridFSBucket,
  MongoServerError,
  ObjectId,
  type Collection,
  type Db,
} from "mongodb";
import type { AnalysisResult, RunStatus } from "@/lib/types";

/**
 * Storage boundary. Everything the app must remember across refreshes, sign-outs, restarts and
 * redeploys lives in MongoDB Atlas:
 *   - `policies`          one document per distinct uploaded PDF (deduplicated by SHA-256)
 *   - GridFS bucket `pdfs` the original PDF bytes (`pdfs.files` + `pdfs.chunks`)
 *   - `runs`              one document per analysis of a policy (status, result, timings)
 *   - `rate_limits`       per-IP upload counters (TTL-expired)
 * Nothing is kept on the server's disk or in the browser.
 */

export const PDF_BUCKET = "pdfs";
/** A run interrupted this many times (server restarts mid-run) is failed instead of requeued. */
export const MAX_INTERRUPTIONS = 3;

export interface PolicyDoc {
  _id: ObjectId;
  filename: string;
  sha256: string;
  sizeBytes: number;
  pageCount: number | null;
  gridfsId: ObjectId;
  uploadedAt: Date;
}

export interface RunMeta {
  stage: string | null;
  model: string | null;
  promptVersion: string | null;
  rulesVersion: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  durationMs: number | null;
  /** Extraction details (model attempts, OCR pages, quote verification counts). */
  extraction?: unknown;
}

export interface RunDoc {
  _id: ObjectId;
  policyId: ObjectId;
  /** Denormalised from the policy so the history list needs no join. */
  filename: string;
  status: RunStatus;
  /** For failed runs: why. For queued runs waiting on `retryAt`: why they are waiting. */
  error: string | null;
  /** Times a worker has claimed this run. */
  attempts: number;
  /** Times a server restart interrupted this run while processing. */
  interruptions: number;
  /** Automatic retries scheduled because the AI service was busy. */
  autoRetries: number;
  /** A queued run is not picked up before this time (automatic retry back-off). */
  retryAt: Date | null;
  /** Set when this run re-rates an earlier run with reviewer answers. */
  parentRunId?: ObjectId | null;
  answers?: Record<string, unknown> | null;
  /** Normalised facts the rating used — lets reviewer answers re-rate the run without the LLM. */
  normalized?: unknown;
  result: AnalysisResult | null;
  meta: RunMeta;
  createdAt: Date;
  updatedAt: Date;
}

interface RateLimitDoc {
  _id: string;
  count: number;
  expiresAt: Date;
}

const emptyMeta = (): RunMeta => ({
  stage: null,
  model: null,
  promptVersion: null,
  rulesVersion: null,
  startedAt: null,
  finishedAt: null,
  durationMs: null,
});

export class Repository {
  readonly policies: Collection<PolicyDoc>;
  readonly runs: Collection<RunDoc>;
  readonly rateLimits: Collection<RateLimitDoc>;
  readonly bucket: GridFSBucket;

  constructor(readonly db: Db) {
    this.policies = db.collection<PolicyDoc>("policies");
    this.runs = db.collection<RunDoc>("runs");
    this.rateLimits = db.collection<RateLimitDoc>("rate_limits");
    this.bucket = new GridFSBucket(db, { bucketName: PDF_BUCKET });
  }

  async ensureIndexes(): Promise<void> {
    await Promise.all([
      this.policies.createIndex({ sha256: 1 }, { unique: true }),
      this.runs.createIndex({ createdAt: -1 }),
      this.runs.createIndex({ policyId: 1 }),
      this.runs.createIndex({ status: 1, createdAt: 1 }),
      this.rateLimits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  }

  // ---------------------------------------------------------------- policies + PDF bytes

  /** Stores the PDF once per distinct content; re-uploading the same file returns the existing policy. */
  async savePolicy(
    filename: string,
    bytes: Uint8Array,
  ): Promise<{ policy: PolicyDoc; duplicate: boolean }> {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existing = await this.policies.findOne({ sha256 });
    if (existing) return { policy: existing, duplicate: true };

    const gridfsId = await this.uploadPdf(filename, sha256, bytes);
    const policy: PolicyDoc = {
      _id: new ObjectId(),
      filename,
      sha256,
      sizeBytes: bytes.byteLength,
      pageCount: null,
      gridfsId,
      uploadedAt: new Date(),
    };
    try {
      await this.policies.insertOne(policy);
      return { policy, duplicate: false };
    } catch (err) {
      // Two identical uploads raced: keep the winner, drop our orphaned bytes.
      if (err instanceof MongoServerError && err.code === 11000) {
        await this.bucket.delete(gridfsId).catch(() => undefined);
        const winner = await this.policies.findOne({ sha256 });
        if (winner) return { policy: winner, duplicate: true };
      }
      throw err;
    }
  }

  private uploadPdf(
    filename: string,
    sha256: string,
    bytes: Uint8Array,
  ): Promise<ObjectId> {
    return new Promise((resolve, reject) => {
      const upload = this.bucket.openUploadStream(filename, {
        metadata: { sha256, filename, contentType: "application/pdf" },
      });
      upload.once("finish", () => resolve(upload.id));
      upload.once("error", reject);
      upload.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    });
  }

  getPolicy(id: ObjectId): Promise<PolicyDoc | null> {
    return this.policies.findOne({ _id: id });
  }

  async readPdf(policy: PolicyDoc): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of this.bucket.openDownloadStream(policy.gridfsId))
      chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  openPdfStream(policy: PolicyDoc) {
    return this.bucket.openDownloadStream(policy.gridfsId);
  }

  async setPageCount(policyId: ObjectId, pageCount: number): Promise<void> {
    await this.policies.updateOne({ _id: policyId }, { $set: { pageCount } });
  }

  // ---------------------------------------------------------------- runs

  async createRun(policy: PolicyDoc): Promise<RunDoc> {
    const now = new Date();
    const run: RunDoc = {
      _id: new ObjectId(),
      policyId: policy._id,
      filename: policy.filename,
      status: "queued",
      error: null,
      attempts: 0,
      interruptions: 0,
      autoRetries: 0,
      retryAt: null,
      result: null,
      meta: emptyMeta(),
      createdAt: now,
      updatedAt: now,
    };
    await this.runs.insertOne(run);
    return run;
  }

  getRun(id: ObjectId): Promise<RunDoc | null> {
    return this.runs.findOne({ _id: id });
  }

  /**
   * Stores a run that re-rates `parent` with reviewer answers. Re-rating is deterministic and takes
   * milliseconds, so the run is saved already done (it never goes through the queue).
   */
  async createAnsweredRun(
    parent: RunDoc,
    answers: Record<string, unknown>,
    result: AnalysisResult,
    normalized: unknown,
    meta: Partial<RunMeta>,
  ): Promise<RunDoc> {
    const now = new Date();
    const run: RunDoc = {
      _id: new ObjectId(),
      policyId: parent.policyId,
      filename: parent.filename,
      status: "done",
      error: null,
      attempts: 0,
      interruptions: 0,
      autoRetries: 0,
      retryAt: null,
      parentRunId: parent._id,
      answers,
      normalized,
      result,
      meta: {
        ...emptyMeta(),
        ...meta,
        startedAt: now,
        finishedAt: now,
        durationMs: 0,
      },
      createdAt: now,
      updatedAt: now,
    };
    await this.runs.insertOne(run);
    return run;
  }

  /** Newest first. `before` is a cursor: the `createdAt` of the last row of the previous page. */
  listRuns({
    limit,
    before,
  }: {
    limit: number;
    before?: Date;
  }): Promise<RunDoc[]> {
    return this.runs
      .find(before ? { createdAt: { $lt: before } } : {}, {
        projection: { "result.trace": 0, normalized: 0 },
      })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .toArray();
  }

  /**
   * Atomically takes the oldest queued run that is due (no `retryAt`, or `retryAt` in the past) and
   * marks it processing — safe with several workers.
   */
  claimNextQueued(): Promise<RunDoc | null> {
    const now = new Date();
    return this.runs.findOneAndUpdate(
      {
        status: "queued",
        $or: [
          { retryAt: null },
          { retryAt: { $exists: false } },
          { retryAt: { $lte: now } },
        ],
      },
      {
        $set: {
          status: "processing",
          "meta.startedAt": now,
          retryAt: null,
          updatedAt: now,
        },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: "after" },
    );
  }

  /**
   * Puts a processing run back in the queue to be retried at `retryAt` (the AI service was busy).
   * `reason` is shown to the user while the run waits.
   */
  async deferRun(
    id: ObjectId,
    retryAt: Date,
    reason: string,
    extraction?: unknown,
  ): Promise<void> {
    const now = new Date();
    await this.runs.updateOne(
      { _id: id },
      {
        $set: {
          status: "queued",
          retryAt,
          error: reason,
          "meta.startedAt": null,
          ...(extraction !== undefined
            ? { "meta.extraction": extraction }
            : {}),
          updatedAt: now,
        },
        $inc: { autoRetries: 1 },
      },
    );
  }

  async completeRun(
    id: ObjectId,
    result: AnalysisResult,
    meta: Partial<RunMeta>,
    normalized?: unknown,
  ): Promise<void> {
    const now = new Date();
    const run = await this.runs.findOne(
      { _id: id },
      { projection: { "meta.startedAt": 1 } },
    );
    const startedAt = run?.meta.startedAt ?? null;
    await this.runs.updateOne(
      { _id: id },
      {
        $set: {
          status: "done",
          error: null,
          result,
          ...(normalized !== undefined ? { normalized } : {}),
          ...Object.fromEntries(
            Object.entries(meta).map(([k, v]) => [`meta.${k}`, v]),
          ),
          "meta.finishedAt": now,
          "meta.durationMs": startedAt
            ? now.getTime() - startedAt.getTime()
            : null,
          updatedAt: now,
        },
      },
    );
  }

  async failRun(
    id: ObjectId,
    error: string,
    extraction?: unknown,
  ): Promise<void> {
    const now = new Date();
    await this.runs.updateOne(
      { _id: id },
      {
        $set: {
          status: "failed",
          error,
          retryAt: null,
          "meta.finishedAt": now,
          ...(extraction !== undefined
            ? { "meta.extraction": extraction }
            : {}),
          updatedAt: now,
        },
      },
    );
  }

  /**
   * Called once when the server boots: runs left in `processing` were interrupted by a crash,
   * restart or redeploy (this app runs a single instance). Put them back in the queue, unless they
   * have already been interrupted too often.
   */
  async requeueInterrupted(): Promise<{ requeued: number; failed: number }> {
    const now = new Date();
    const failed = await this.runs.updateMany(
      { status: "processing", interruptions: { $gte: MAX_INTERRUPTIONS - 1 } },
      {
        $set: {
          status: "failed",
          error: `Analysis was interrupted ${MAX_INTERRUPTIONS} times (server restarts). Use "Re-run" to try again.`,
          updatedAt: now,
        },
        $inc: { interruptions: 1 },
      },
    );
    const requeued = await this.runs.updateMany(
      { status: "processing" },
      {
        $set: { status: "queued", retryAt: null, updatedAt: now },
        $inc: { interruptions: 1 },
      },
    );
    return { requeued: requeued.modifiedCount, failed: failed.modifiedCount };
  }

  /** Marks runs stuck in `processing` for longer than `olderThanMs` as failed so the UI never spins forever. */
  async failStale(olderThanMs: number): Promise<number> {
    const now = new Date();
    const res = await this.runs.updateMany(
      {
        status: "processing",
        "meta.startedAt": { $lt: new Date(now.getTime() - olderThanMs) },
      },
      {
        $set: {
          status: "failed",
          error: 'Analysis timed out. Use "Re-run" to try again.',
          "meta.finishedAt": now,
          updatedAt: now,
        },
      },
    );
    return res.modifiedCount;
  }

  // ---------------------------------------------------------------- rate limiting

  /** Fixed-window counter. Returns true when `key` has exceeded `limit` hits in the current window. */
  async isRateLimited(
    key: string,
    limit: number,
    windowMs: number,
  ): Promise<boolean> {
    const window = Math.floor(Date.now() / windowMs);
    const doc = await this.rateLimits.findOneAndUpdate(
      { _id: `${key}:${window}` },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date((window + 1) * windowMs) },
      },
      { upsert: true, returnDocument: "after" },
    );
    return (doc?.count ?? 0) > limit;
  }
}
