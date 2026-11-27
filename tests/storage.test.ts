import { createHash } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_INTERRUPTIONS, Repository } from "@/lib/storage/repository";
import type { AnalysisResult } from "@/lib/types";
import { samplePolicy } from "./helpers";

/**
 * Storage boundary tests against a real (in-memory) MongoDB: what is saved can be read back by a
 * brand-new client — the same guarantee that makes history survive refreshes, restarts and redeploys.
 */

let mongod: MongoMemoryServer;
let client: MongoClient;
let dbCounter = 0;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  client = await MongoClient.connect(mongod.getUri());
});

afterAll(async () => {
  await client?.close();
  await mongod?.stop();
});

/** Each test gets its own empty database. */
async function freshRepo(): Promise<Repository> {
  const repo = new Repository(client.db(`storage_test_${++dbCounter}`));
  await repo.ensureIndexes();
  return repo;
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

const fakeResult = (): AnalysisResult => ({
  overallState: "resolved",
  insurerGrid: null,
  facts: {
    insurer: {
      value: "Go Digit",
      raw: "Go Digit General Insurance Ltd.",
      status: "found",
      confidence: 1,
      citation: null,
      source: "extracted",
    },
  },
  components: {
    OD: {
      component: "OD",
      applicability: "not_applicable",
      state: "unsupported",
      ratePercent: null,
      rateCitation: null,
      reason: "SATP",
      confidence: 0,
    },
    TP: {
      component: "TP",
      applicability: "applicable",
      state: "resolved",
      ratePercent: 29.5,
      rateCitation: null,
      reason: null,
      confidence: 0.9,
    },
  },
  trace: [{ n: 1, kind: "result", description: "test", citations: [] }],
  explanation: "test",
  warnings: [],
});

describe("policies + GridFS", () => {
  it("stores the PDF bytes in GridFS and a fresh client reads back identical bytes", async () => {
    const repo = await freshRepo();
    const pdf = samplePolicy("pvt-car-satp-go-digit");
    const { policy, duplicate } = await repo.savePolicy("go-digit.pdf", pdf);
    expect(duplicate).toBe(false);
    expect(policy.sha256).toBe(sha(pdf));
    expect(policy.sizeBytes).toBe(pdf.byteLength);

    // Simulate a restart/redeploy: a completely new connection sees the same data.
    const other = await MongoClient.connect(mongod.getUri());
    try {
      const repo2 = new Repository(other.db(repo.db.databaseName));
      const reloaded = await repo2.getPolicy(policy._id);
      expect(reloaded?.filename).toBe("go-digit.pdf");
      const bytes = await repo2.readPdf(reloaded!);
      expect(sha(bytes)).toBe(sha(pdf));
    } finally {
      await other.close();
    }
  });

  it("deduplicates identical uploads by SHA-256 (one policy, one GridFS file)", async () => {
    const repo = await freshRepo();
    const pdf = samplePolicy("pvt-car-satp-go-digit");
    const a = await repo.savePolicy("first.pdf", pdf);
    const b = await repo.savePolicy("second-name.pdf", pdf);
    expect(b.duplicate).toBe(true);
    expect(b.policy._id.equals(a.policy._id)).toBe(true);
    expect(await repo.bucket.find({}).toArray()).toHaveLength(1);
  });

  it("keeps a single policy when identical uploads race", async () => {
    const repo = await freshRepo();
    const pdf = samplePolicy("pvt-car-satp-go-digit");
    const results = await Promise.all(
      [1, 2, 3].map((i) => repo.savePolicy(`race-${i}.pdf`, pdf)),
    );
    const ids = new Set(results.map((r) => r.policy._id.toHexString()));
    expect(ids.size).toBe(1);
    expect(await repo.policies.countDocuments()).toBe(1);
    expect(await repo.bucket.find({}).toArray()).toHaveLength(1); // losers' bytes removed
  });

  it("stores different files separately", async () => {
    const repo = await freshRepo();
    await repo.savePolicy("a.pdf", samplePolicy("pvt-car-satp-go-digit"));
    await repo.savePolicy("b.pdf", samplePolicy("pvt-car-satp-tata-aig"));
    expect(await repo.policies.countDocuments()).toBe(2);
  });
});

describe("runs", () => {
  it("queues a run, claims it atomically and stores the result", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const run = await repo.createRun(policy);
    expect(run.status).toBe("queued");

    const claimed = await repo.claimNextQueued();
    expect(claimed?._id.equals(run._id)).toBe(true);
    expect(claimed?.status).toBe("processing");
    expect(claimed?.attempts).toBe(1);
    expect(await repo.claimNextQueued()).toBeNull();

    await repo.completeRun(run._id, fakeResult(), {
      stage: "test",
      model: "m",
    });
    const done = await repo.getRun(run._id);
    expect(done?.status).toBe("done");
    expect(done?.result?.components.TP.ratePercent).toBe(29.5);
    expect(done?.meta.stage).toBe("test");
    expect(done?.meta.durationMs).toBeGreaterThanOrEqual(0);
    expect(done?.meta.finishedAt).toBeInstanceOf(Date);
  });

  it("never hands the same run to two concurrent workers, and claims oldest first", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const created = [];
    for (let i = 0; i < 5; i++) created.push(await repo.createRun(policy));
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => repo.claimNextQueued()),
    );
    const got = claims.filter(Boolean).map((r) => r!._id.toHexString());
    expect(got).toHaveLength(5);
    expect(new Set(got).size).toBe(5);

    const repo2 = await freshRepo();
    const { policy: p2 } = await repo2.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const first = await repo2.createRun(p2);
    await repo2.createRun(p2);
    expect((await repo2.claimNextQueued())?._id.equals(first._id)).toBe(true);
  });

  it("records failures with a message", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const run = await repo.createRun(policy);
    await repo.claimNextQueued();
    await repo.failRun(run._id, "The PDF is password-protected.");
    const failed = await repo.getRun(run._id);
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toBe("The PDF is password-protected.");
  });

  it("requeues runs interrupted by a restart, but gives up after MAX_INTERRUPTIONS", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const a = await repo.createRun(policy);
    const b = await repo.createRun(policy);
    await repo.claimNextQueued();
    await repo.claimNextQueued();
    // b has already been interrupted MAX_INTERRUPTIONS - 1 times; this restart is the last straw.
    await repo.runs.updateOne(
      { _id: b._id },
      { $set: { interruptions: MAX_INTERRUPTIONS - 1 } },
    );

    const res = await repo.requeueInterrupted();
    expect(res).toEqual({ requeued: 1, failed: 1 });
    const ra = await repo.getRun(a._id);
    expect(ra?.status).toBe("queued");
    expect(ra?.interruptions).toBe(1);
    expect((await repo.getRun(b._id))?.status).toBe("failed");
  });

  it("defers a run (AI service busy) and only hands it out again once retryAt has passed", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const run = await repo.createRun(policy);
    await repo.claimNextQueued();
    await repo.deferRun(run._id, new Date(Date.now() + 60_000), "busy", {
      attempts: [],
    });

    const waiting = await repo.getRun(run._id);
    expect(waiting?.status).toBe("queued");
    expect(waiting?.autoRetries).toBe(1);
    expect(waiting?.error).toBe("busy");
    expect(await repo.claimNextQueued()).toBeNull(); // not due yet

    await repo.runs.updateOne(
      { _id: run._id },
      { $set: { retryAt: new Date(Date.now() - 1_000) } },
    );
    const again = await repo.claimNextQueued();
    expect(again?._id.equals(run._id)).toBe(true);
    expect(again?.retryAt).toBeNull();
    expect(again?.attempts).toBe(2);
  });

  it("fails runs stuck in processing past the stale threshold only", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const old = await repo.createRun(policy);
    const recent = await repo.createRun(policy);
    await repo.claimNextQueued();
    await repo.claimNextQueued();
    await repo.runs.updateOne(
      { _id: old._id },
      { $set: { "meta.startedAt": new Date(Date.now() - 20 * 60_000) } },
    );

    expect(await repo.failStale(10 * 60_000)).toBe(1);
    expect((await repo.getRun(old._id))?.status).toBe("failed");
    expect((await repo.getRun(recent._id))?.status).toBe("processing");
  });

  it("lists history newest first with a working cursor", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const ids: ObjectId[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await repo.createRun(policy);
      await repo.runs.updateOne(
        { _id: r._id },
        { $set: { createdAt: new Date(2026, 0, 1, 0, i) } },
      );
      ids.push(r._id);
    }
    const page1 = await repo.listRuns({ limit: 3 });
    expect(page1.map((r) => r._id.toHexString())).toEqual(
      [ids[4], ids[3], ids[2]].map((i) => i.toHexString()),
    );
    const page2 = await repo.listRuns({ limit: 3, before: page1[2].createdAt });
    expect(page2.map((r) => r._id.toHexString())).toEqual(
      [ids[1], ids[0]].map((i) => i.toHexString()),
    );
  });
});

describe("answered runs", () => {
  it("stores a re-rated run as done, linked to its parent, with answers and facts", async () => {
    const repo = await freshRepo();
    const { policy } = await repo.savePolicy(
      "p.pdf",
      samplePolicy("pvt-car-satp-go-digit"),
    );
    const parent = await repo.createRun(policy);
    await repo.completeRun(
      parent._id,
      fakeResult(),
      { stage: "test" },
      { fuel: "PETROL" },
    );
    const stored = (await repo.getRun(parent._id))!;
    expect(stored.normalized).toEqual({ fuel: "PETROL" });

    const child = await repo.createAnsweredRun(
      stored,
      { fuel: "DIESEL" },
      fakeResult(),
      { fuel: "DIESEL" },
      { stage: "reviewer-answers" },
    );
    const reloaded = await repo.getRun(child._id);
    expect(reloaded).toMatchObject({
      status: "done",
      answers: { fuel: "DIESEL" },
      normalized: { fuel: "DIESEL" },
    });
    expect(reloaded?.parentRunId?.equals(parent._id)).toBe(true);
    expect(await repo.claimNextQueued()).toBeNull(); // never queued
    const list = await repo.listRuns({ limit: 5 });
    expect(list[0]._id.equals(child._id)).toBe(true);
    expect("normalized" in list[0]).toBe(false); // heavy field left out of the history list
  });
});

describe("rate limiting", () => {
  it("allows up to the limit in a window, then blocks", async () => {
    const repo = await freshRepo();
    const hits = [];
    for (let i = 0; i < 4; i++)
      hits.push(await repo.isRateLimited("upload:1.2.3.4", 3, 60_000));
    expect(hits).toEqual([false, false, false, true]);
    expect(await repo.isRateLimited("upload:5.6.7.8", 3, 60_000)).toBe(false);
  });
});
