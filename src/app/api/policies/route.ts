import { getRepository } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { clientIp, jsonError, safeFilename } from "@/lib/http";
import { toPolicyDTO } from "@/lib/storage/dto";
import { getWorker } from "@/lib/worker";

/** Uploads per client IP per hour — protects the Gemini quota. */
const UPLOADS_PER_HOUR = 30;

/**
 * POST /api/policies — multipart/form-data with a `file` field (one PDF).
 * Stores the PDF in GridFS (deduplicated by SHA-256), queues an analysis run and returns 202
 * immediately; the browser then polls GET /api/runs/:id.
 */
export async function POST(req: Request) {
  const { MAX_UPLOAD_MB } = getEnv();
  const maxBytes = MAX_UPLOAD_MB * 1024 * 1024;

  // Reject obviously oversized bodies before reading them (multipart adds a little overhead).
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes + 64 * 1024)
    return jsonError(413, `The file is larger than ${MAX_UPLOAD_MB} MB.`);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(
      400,
      "Expected a multipart/form-data upload with a 'file' field.",
    );
  }
  const file = form.get("file");
  if (!(file instanceof File))
    return jsonError(400, "No file was uploaded (form field 'file').");
  if (file.size === 0) return jsonError(400, "The uploaded file is empty.");
  if (file.size > maxBytes)
    return jsonError(413, `The file is larger than ${MAX_UPLOAD_MB} MB.`);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") {
    return jsonError(415, "Only PDF files are accepted.");
  }

  const repo = await getRepository();
  if (
    await repo.isRateLimited(
      `upload:${clientIp(req)}`,
      UPLOADS_PER_HOUR,
      60 * 60_000,
    )
  ) {
    return jsonError(
      429,
      "Too many uploads from this address. Please try again later.",
    );
  }

  const { policy, duplicate } = await repo.savePolicy(
    safeFilename(file.name),
    bytes,
  );
  const run = await repo.createRun(policy);
  getWorker().kick();

  return Response.json(
    {
      runId: run._id.toHexString(),
      policyId: policy._id.toHexString(),
      duplicate,
      policy: toPolicyDTO(policy),
    },
    { status: 202 },
  );
}
