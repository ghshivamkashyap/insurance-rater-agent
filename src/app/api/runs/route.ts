import { connection } from "next/server";
import { getRepository } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { toRunSummary } from "@/lib/storage/dto";
import { STALE_AFTER_MS } from "@/lib/worker";

/** GET /api/runs?limit=50&before=<ISO date> — run history, newest first. */
export async function GET(req: Request) {
  await connection(); // request-time only: reads the database
  const url = new URL(req.url);
  const limit = Math.min(
    Math.max(Number(url.searchParams.get("limit") ?? 50) || 50, 1),
    200,
  );
  const beforeParam = url.searchParams.get("before");
  const before = beforeParam ? new Date(beforeParam) : undefined;
  if (before && Number.isNaN(before.getTime()))
    return jsonError(400, "Invalid 'before' cursor.");

  const repo = await getRepository();
  await repo.failStale(STALE_AFTER_MS);
  const runs = await repo.listRuns({ limit, before });
  return Response.json({
    runs: runs.map(toRunSummary),
    nextBefore:
      runs.length === limit
        ? runs[runs.length - 1].createdAt.toISOString()
        : null,
  });
}
