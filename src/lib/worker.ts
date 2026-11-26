import { getRepository } from "@/lib/db";
import { describeFailure } from "@/lib/errors";
import { analyzePolicy, PIPELINE_INFO } from "@/lib/pipeline";
import type { Repository, RunDoc } from "@/lib/storage/repository";

/** A single job may not run longer than this (Gemini on a 15-page scan with retries can take minutes). */
export const JOB_TIMEOUT_MS = 8 * 60_000;
/** `GET /api/runs` fails runs stuck in `processing` for longer than this. Must exceed JOB_TIMEOUT_MS. */
export const STALE_AFTER_MS = 10 * 60_000;
/** Safety-net poll in case a "kick" was missed. */
const POLL_MS = 15_000;

const log = (msg: string) =>
  console.log(`[worker] ${new Date().toISOString()} ${msg}`);

/**
 * In-process background worker. Upload requests insert a `queued` run and call `kick()`; the worker
 * claims runs one at a time (atomically, in Mongo) and processes them. State lives in Mongo, so a
 * restart or redeploy loses nothing: on boot, interrupted runs are put back in the queue.
 */
class Worker {
  private started = false;
  private loop: Promise<void> | null = null;
  private wanted = false;

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    try {
      const repo = await getRepository();
      const { requeued, failed } = await repo.requeueInterrupted();
      if (requeued || failed)
        log(`boot: requeued ${requeued} interrupted run(s), failed ${failed}`);
    } catch (err) {
      log(
        `boot: could not reach MongoDB yet (${(err as Error).message}); will retry on the next poll`,
      );
    }
    setInterval(() => this.kick(), POLL_MS).unref();
    this.kick();
  }

  /** Ask the worker to look for queued runs. Cheap and idempotent. */
  kick(): void {
    this.wanted = true;
    if (!this.loop) {
      this.loop = this.runLoop().finally(() => {
        this.loop = null;
      });
    }
  }

  private async runLoop(): Promise<void> {
    while (this.wanted) {
      this.wanted = false;
      try {
        const repo = await getRepository();
        for (
          let run = await repo.claimNextQueued();
          run;
          run = await repo.claimNextQueued()
        ) {
          await this.process(repo, run);
        }
      } catch (err) {
        log(`queue error: ${(err as Error).message}`);
      }
    }
  }

  private async process(repo: Repository, run: RunDoc): Promise<void> {
    const id = run._id.toHexString();
    log(`run ${id} start (attempt ${run.attempts}) ${run.filename}`);
    try {
      const policy = await repo.getPolicy(run.policyId);
      if (!policy)
        throw new Error(`policy ${run.policyId.toHexString()} not found`);
      const pdf = await repo.readPdf(policy);
      const { result, pageCount } = await withTimeout(
        analyzePolicy({ pdf, filename: policy.filename }),
        JOB_TIMEOUT_MS,
      );
      if (policy.pageCount == null)
        await repo.setPageCount(policy._id, pageCount);
      await repo.completeRun(run._id, result, PIPELINE_INFO);
      log(`run ${id} done: ${result.overallState}`);
    } catch (err) {
      log(`run ${id} failed: ${(err as Error).stack ?? err}`);
      await repo
        .failRun(run._id, describeFailure(err))
        .catch((e) => log(`could not mark run ${id} failed: ${e}`));
    }
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`analysis timed out after ${ms / 1000}s`)),
      ms,
    );
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

const g = globalThis as typeof globalThis & { __raterWorker?: Worker };

/** Process-wide singleton (shared between the instrumentation bundle and route handlers). */
export function getWorker(): Worker {
  g.__raterWorker ??= new Worker();
  return g.__raterWorker;
}
