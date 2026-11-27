import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { ocrAvailable } from "@/lib/ocr";

/**
 * GET /api/health — used by Render's health check and the README. 200 when MongoDB answers,
 * 503 otherwise. Never includes secrets.
 */
export async function GET() {
  await connection();
  let mongo = false;
  let mongoError: string | null = null;
  try {
    await (await getDb()).command({ ping: 1 });
    mongo = true;
  } catch (err) {
    mongoError = (err as Error).name;
  }
  const env = (() => {
    try {
      return getEnv();
    } catch {
      return null;
    }
  })();
  const body = {
    ok: mongo,
    mongo,
    ...(mongoError ? { mongoError } : {}),
    ocr: await ocrAvailable(),
    llm: {
      configured: Boolean(env?.GEMINI_API_KEY),
      model: env?.GEMINI_MODEL ?? null,
    },
    maxUploadMb: env?.MAX_UPLOAD_MB ?? null,
    // Render sets RENDER_GIT_COMMIT on every deploy — shows which commit is live.
    commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? null,
  };
  return Response.json(body, {
    status: mongo ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
