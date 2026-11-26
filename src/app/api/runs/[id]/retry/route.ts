import { getRepository } from "@/lib/db";
import { jsonError, parseId } from "@/lib/http";
import { getWorker } from "@/lib/worker";

/** POST /api/runs/:id/retry — analyse the same stored PDF again as a new run (the old run is kept). */
export async function POST(
  _req: Request,
  ctx: RouteContext<"/api/runs/[id]/retry">,
) {
  const id = parseId((await ctx.params).id);
  if (!id) return jsonError(404, "Run not found.");
  const repo = await getRepository();
  const run = await repo.getRun(id);
  if (!run) return jsonError(404, "Run not found.");
  if (run.status === "queued" || run.status === "processing")
    return jsonError(409, "This run is still in progress.");
  const policy = await repo.getPolicy(run.policyId);
  if (!policy)
    return jsonError(410, "The PDF for this run is no longer stored.");
  const next = await repo.createRun(policy);
  getWorker().kick();
  return Response.json({ runId: next._id.toHexString() }, { status: 202 });
}
