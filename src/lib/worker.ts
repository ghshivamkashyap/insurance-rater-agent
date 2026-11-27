import { getRepository } from "@/lib/db";
import { describeFailure } from "@/lib/errors";
import { ServiceBusyError } from "@/lib/extract/gemini";
import { analyzePolicy, PIPELINE_STAGE, RULES_VERSION } from "@/lib/pipeline";
import type { Repository, RunDoc } from "@/lib/storage/repository";

/** When the AI service is busy, retry the run automatically after these delays, then give up. */
export const AUTO_RETRY_DELAYS_MIN = [3, 10, 20];

/** A single job may not run longer than this (Gemini on a 15-page scan with retries can take minutes). */
export const JOB_TIMEOUT_MS = 10 * 60_000;
/** `GET /api/runs` fails runs stuck in `processing` for longer than this. Must exceed JOB_TIMEOUT_MS. */
export const STALE_AFTER_MS = 12 * 60_000;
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
      const { result, pageCount, extraction, normalized } = await withTimeout(
        analyzePolicy({ pdf, filename: policy.filename }),
        JOB_TIMEOUT_MS,
      );
      if (policy.pageCount == null)
        await repo.setPageCount(policy._id, pageCount);
      await repo.completeRun(
        run._id,
        result,
        {
          stage: PIPELINE_STAGE,
          model: extraction.model,
          promptVersion: extraction.promptVersion,
          rulesVersion: RULES_VERSION,
          extraction,
        },
        normalized,
      );
      log(
        `run ${id} done: ${result.overallState} (${extraction.model}, ${extraction.quotesVerified}/${extraction.quotesChecked} quotes verified)`,
      );
    } catch (err) {
      if (err instanceof ServiceBusyError) {
        const delayMin = AUTO_RETRY_DELAYS_MIN[run.autoRetries ?? 0];
        const attempts = { attempts: err.attempts };
        if (delayMin != null) {
          const retryAt = new Date(Date.now() + delayMin * 60_000);
          log(
            `run ${id}: AI service busy, retry #${(run.autoRetries ?? 0) + 1} at ${retryAt.toISOString()}`,
          );
          await repo
            .deferRun(
              run._id,
              retryAt,
              `The AI extraction service (Gemini) is busy. Retrying automatically in ${delayMin} minutes.`,
              attempts,
            )
            .catch((e) => log(`could not defer run ${id}: ${e}`));
          return;
        }
        log(
          `run ${id}: AI service still busy after ${AUTO_RETRY_DELAYS_MIN.length} automatic retries`,
        );
        await repo
          .failRun(
            run._id,
            'The AI extraction service (Gemini) stayed busy through several automatic retries. Use "Re-run" later.',
            attempts,
          )
          .catch((e) => log(`could not mark run ${id} failed: ${e}`));
        return;
      }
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
