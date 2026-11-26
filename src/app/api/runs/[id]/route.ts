import { connection } from "next/server";
import { getRepository } from "@/lib/db";
import { jsonError, parseId } from "@/lib/http";
import { toPolicyDTO, toRunDTO } from "@/lib/storage/dto";

/** GET /api/runs/:id — status and full result of one run. */
export async function GET(_req: Request, ctx: RouteContext<"/api/runs/[id]">) {
  await connection();
  const id = parseId((await ctx.params).id);
  if (!id) return jsonError(404, "Run not found.");
  const repo = await getRepository();
  const run = await repo.getRun(id);
  if (!run) return jsonError(404, "Run not found.");
  const policy = await repo.getPolicy(run.policyId);
  return Response.json({
    run: toRunDTO(run),
    policy: policy ? toPolicyDTO(policy) : null,
  });
}
