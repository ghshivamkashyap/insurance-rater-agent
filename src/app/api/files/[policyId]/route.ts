import { Readable } from "node:stream";
import { connection } from "next/server";
import { getRepository } from "@/lib/db";
import { jsonError, parseId } from "@/lib/http";

/** GET /api/files/:policyId — streams the stored PDF from GridFS (inline, so `#page=N` links work). */
export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/files/[policyId]">,
) {
  await connection();
  const id = parseId((await ctx.params).policyId);
  if (!id) return jsonError(404, "File not found.");
  const repo = await getRepository();
  const policy = await repo.getPolicy(id);
  if (!policy) return jsonError(404, "File not found.");

  const body = Readable.toWeb(
    repo.openPdfStream(policy),
  ) as ReadableStream<Uint8Array>;
  const asciiName = policy.filename.replace(/[^\x20-\x7e]/g, "_");
  return new Response(body, {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(policy.sizeBytes),
      "content-disposition": `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(policy.filename)}`,
      "cache-control": "private, max-age=86400, immutable",
    },
  });
}
