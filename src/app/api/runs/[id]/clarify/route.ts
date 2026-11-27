import { getRepository } from "@/lib/db";
import type { NormalizedFacts } from "@/lib/extract/normalize";
import { jsonError, parseId } from "@/lib/http";
import { rate, RULES_VERSION } from "@/lib/rating";
import { AnswersSchema, applyAnswers } from "@/lib/rating/answers";
import type { AnalysisResult, TraceStep } from "@/lib/types";

/**
 * POST /api/runs/:id/clarify  { answers: { fuel?: "PETROL", tataType?: "Compact", … } }
 * Re-rates a finished run with reviewer answers (recorded as source "user"). Deterministic — the LLM
 * is not called again — so the new run is stored already done and its id returned (201).
 */
export async function POST(
  req: Request,
  ctx: RouteContext<"/api/runs/[id]/clarify">,
) {
  const id = parseId((await ctx.params).id);
  if (!id) return jsonError(404, "Run not found.");
  const repo = await getRepository();
  const parent = await repo.getRun(id);
  if (!parent) return jsonError(404, "Run not found.");
  if (parent.status !== "done" || !parent.result || !parent.normalized) {
    return jsonError(409, "This run has no extracted facts to re-rate.");
  }

  const body = (await req.json().catch(() => null)) as {
    answers?: unknown;
  } | null;
  const parsed = AnswersSchema.safeParse(body?.answers ?? {});
  if (!parsed.success) {
    return jsonError(400, "Invalid answers.", {
      issues: parsed.error.issues.map(
        (i) => `${i.path.join(".")}: ${i.message}`,
      ),
    });
  }
  if (Object.keys(parsed.data).length === 0)
    return jsonError(400, "No answers given.");

  // Answers accumulate along a chain of re-rated runs; the stored facts already include earlier ones.
  const answers = { ...(parent.answers ?? {}), ...parsed.data };
  const { n, facts, choices, applied } = applyAnswers(
    parent.normalized as NormalizedFacts,
    parent.result.facts,
    answers,
  );
  const r = rate({ n, facts, choices });

  // Keep the original extraction steps (everything before rating started), then the answers, then the new rating.
  const firstRating = parent.result.trace.findIndex((t) => t.kind === "route");
  const extractionSteps = parent.result.trace.slice(
    0,
    firstRating === -1 ? parent.result.trace.length : firstRating,
  );
  const drafts: Omit<TraceStep, "n">[] = [
    ...extractionSteps.map(
      ({ kind, description, input, output, citations }) => ({
        kind,
        description,
        input,
        output,
        citations,
      }),
    ),
    {
      kind: "normalize",
      description: `Reviewer answers (re-rating run ${parent._id.toHexString()}): ${applied.join("; ")}.`,
      citations: [],
    },
    ...r.steps,
  ];

  const result: AnalysisResult = {
    overallState: r.overallState,
    insurerGrid: r.insurerGrid,
    facts,
    components: r.components,
    trace: drafts.map((d, i) => ({ n: i + 1, ...d })),
    explanation: r.explanation,
    warnings: [
      `Re-rated with reviewer answers: ${applied.join("; ")}.`,
      ...r.warnings,
    ],
    confidence: r.confidence,
    clarifications: r.clarifications,
    clarify: r.clarify,
  };
  const run = await repo.createAnsweredRun(parent, answers, result, n, {
    stage: "reviewer-answers",
    model: parent.meta.model,
    promptVersion: parent.meta.promptVersion,
    rulesVersion: RULES_VERSION,
  });
  return Response.json({ runId: run._id.toHexString() }, { status: 201 });
}
