"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { CitationList } from "@/components/citation";
import { ClarifyForm } from "@/components/clarify-form";
import { ANSWER_LABELS, type AnswerKey } from "@/lib/rating/answers";
import { FactsTable } from "@/components/facts-table";
import { RunStatusBadge, StateBadge } from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { fetchJson } from "@/lib/fetcher";
import type { RunDTO } from "@/lib/storage/dto";
import type { ComponentResult } from "@/lib/types";

interface RunResponse {
  run: RunDTO;
  policy: {
    id: string;
    filename: string;
    pageCount: number | null;
    sizeBytes: number;
  } | null;
}

function ComponentCard({
  c,
  policyId,
}: {
  c: ComponentResult;
  policyId: string | null;
}) {
  const na = c.applicability === "not_applicable";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between">
          <span>
            {c.component === "OD" ? "Own Damage (OD)" : "Third Party (TP)"}
          </span>
          {na ? (
            <span className="text-sm font-normal text-muted-foreground">
              not applicable
            </span>
          ) : (
            <StateBadge state={c.state} />
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-3xl font-semibold tabular-nums">
          {na ? "n/a" : c.ratePercent != null ? `${c.ratePercent}%` : "—"}
          {c.basis && c.ratePercent != null && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              on {c.basis}
            </span>
          )}
        </p>
        {c.reason && (
          <p className={c.state === "resolved" ? "" : "text-muted-foreground"}>
            {c.reason}
          </p>
        )}
        {c.rateCitation && (
          <div>
            <p className="text-xs font-medium">Rate cell</p>
            <CitationList citations={[c.rateCitation]} policyId={policyId} />
          </div>
        )}
        {c.candidates && c.candidates.length > 0 && (
          <div>
            <p className="text-xs font-medium">
              {c.state === "resolved"
                ? "Alternative if the inferred fact is wrong"
                : "Possible rates"}
            </p>
            <ul className="mt-1 space-y-0.5 text-xs">
              {c.candidates.map((k, i) => (
                <li key={i}>
                  <span className="font-medium tabular-nums">
                    {k.ratePercent}%
                  </span>
                  {k.label && (
                    <span className="text-muted-foreground"> — {k.label}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.question && (
          <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <span className="font-medium">To resolve: </span>
            {c.question}
          </p>
        )}
        {c.state === "resolved" && (
          <p className="text-xs text-muted-foreground">
            confidence {c.confidence}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/** One analysis run: polls until done/failed, then shows the result. */
export function RunView({ id }: { id: string }) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const { data, error } = useSWR<RunResponse>(`/api/runs/${id}`, fetchJson, {
    refreshInterval: (d) =>
      !d || d.run.status === "queued" || d.run.status === "processing"
        ? 2000
        : 0,
  });

  async function retry() {
    setRetrying(true);
    setRetryError(null);
    const res = await fetch(`/api/runs/${id}/retry`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    setRetrying(false);
    if (res.ok && body.runId) router.push(`/runs/${body.runId}`);
    else setRetryError(body.error ?? `Re-run failed (HTTP ${res.status}).`);
  }

  function downloadJson() {
    if (!data) return;
    const blob = new Blob(
      [JSON.stringify({ run: data.run, policy: data.policy }, null, 2)],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${data.run.filename.replace(/\.pdf$/i, "")}.result.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load this run</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <p className="text-muted-foreground">Loading…</p>;

  const { run, policy } = data;
  const active = run.status === "queued" || run.status === "processing";
  const result = run.result;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold break-all">{run.filename}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <RunStatusBadge status={run.status} />
            {result && <StateBadge state={result.overallState} />}
            <span>uploaded {new Date(run.createdAt).toLocaleString()}</span>
            {policy?.pageCount != null && (
              <span>· {policy.pageCount} pages</span>
            )}
            {run.meta.durationMs != null && (
              <span>
                · analysed in {(run.meta.durationMs / 1000).toFixed(1)} s
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {policy && (
            <a
              href={`/api/files/${policy.id}`}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Open PDF
            </a>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={downloadJson}
            disabled={!result}
          >
            Download JSON
          </Button>
          <Button size="sm" onClick={retry} disabled={active || retrying}>
            {retrying ? "Starting…" : "Re-run"}
          </Button>
        </div>
      </div>

      {retryError && (
        <Alert variant="destructive">
          <AlertDescription>{retryError}</AlertDescription>
        </Alert>
      )}

      {active && (
        <Alert>
          <AlertTitle>
            {run.status === "queued" && run.retryAt
              ? `Waiting to retry at ${new Date(run.retryAt).toLocaleTimeString()}…`
              : run.status === "queued"
                ? "Waiting in the queue…"
                : "Analysing the policy…"}
          </AlertTitle>
          <AlertDescription>
            {run.status === "queued" && run.retryAt && run.error
              ? `${run.error} `
              : null}
            Reading a scanned policy can take a few minutes. You can leave this
            page — the result is saved and will appear in the history.
          </AlertDescription>
        </Alert>
      )}

      {run.status === "failed" && (
        <Alert variant="destructive">
          <AlertTitle>Analysis failed</AlertTitle>
          <AlertDescription>{run.error ?? "Unknown error."}</AlertDescription>
        </Alert>
      )}

      {run.parentRunId && (
        <Alert>
          <AlertTitle>Re-rated with reviewer answers</AlertTitle>
          <AlertDescription>
            {Object.entries(run.answers ?? {})
              .map(
                ([k, v]) =>
                  `${ANSWER_LABELS[k as AnswerKey] ?? k}: ${String(v)}`,
              )
              .join(" · ")}{" "}
            —{" "}
            <Link
              href={`/runs/${run.parentRunId}`}
              className="underline underline-offset-4"
            >
              open the original run
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {result && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <ComponentCard
              c={result.components.OD}
              policyId={policy?.id ?? null}
            />
            <ComponentCard
              c={result.components.TP}
              policyId={policy?.id ?? null}
            />
          </div>

          {result.clarify && result.clarify.length > 0 && (
            <ClarifyForm
              runId={run.id}
              keys={result.clarify}
              questions={result.clarifications ?? []}
            />
          )}

          <Card>
            <CardHeader>
              <CardTitle>Explanation</CardTitle>
              {result.insurerGrid && (
                <CardDescription>
                  Grid: {result.insurerGrid.sourceFile} →{" "}
                  {result.insurerGrid.ruleFile} (SHA-256{" "}
                  {result.insurerGrid.sha256.slice(0, 12)}…)
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>{result.explanation}</p>
              {result.confidence && (
                <div>
                  <p className="font-medium">
                    Confidence: {result.confidence.level} (
                    {result.confidence.score})
                  </p>
                  <ul className="list-disc pl-5 text-xs text-muted-foreground">
                    {result.confidence.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.clarifications && result.clarifications.length > 0 && (
                <div className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  <p className="font-medium">
                    Questions that would settle this
                  </p>
                  <ul className="list-disc pl-5">
                    {result.clarifications.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.warnings.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-amber-700 dark:text-amber-300">
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {Object.keys(result.facts).length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Policy facts</CardTitle>
                <CardDescription>
                  What was read from the policy (with page and quote) and what
                  was derived from it.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <FactsTable
                  facts={result.facts}
                  policyId={policy?.id ?? null}
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Decision trace</CardTitle>
              <CardDescription>
                Every step from the policy to the result, in order.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2 text-sm">
                {result.trace.map((s) => (
                  <li key={s.n} className="flex gap-3">
                    <span className="w-6 shrink-0 text-right font-mono text-muted-foreground">
                      {s.n}.
                    </span>
                    <span>
                      <span className="mr-2 rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                        {s.kind}
                      </span>
                      {s.description}
                      <CitationList
                        citations={s.citations}
                        policyId={policy?.id ?? null}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </>
      )}

      <p className="text-sm">
        <Link href="/" className="text-muted-foreground hover:underline">
          ← Back to upload and history
        </Link>
      </p>
    </div>
  );
}
