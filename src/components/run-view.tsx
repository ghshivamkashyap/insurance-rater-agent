"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import {
  ArrowLeft,
  Braces,
  ChevronRight,
  Clock,
  CornerDownRight,
  Database,
  ExternalLink,
  FileText,
  Hourglass,
  ListTree,
  LoaderCircle,
  RotateCw,
  TableProperties,
  TriangleAlert,
} from "lucide-react";
import { ClarifyForm } from "@/components/clarify-form";
import { ComponentCard } from "@/components/component-card";
import { ConfidenceMeter } from "@/components/confidence-meter";
import { DecisionTrace } from "@/components/decision-trace";
import { FactsTable } from "@/components/facts-table";
import {
  RunStatusBadge,
  STATE_META,
  StateBadge,
} from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchJson } from "@/lib/fetcher";
import {
  formatBytes,
  formatDuration,
  fullDateTime,
  relativeTime,
} from "@/lib/format";
import { ANSWER_LABELS, type AnswerKey } from "@/lib/rating/answers";
import type { RunDTO } from "@/lib/storage/dto";
import type { AnalysisResult } from "@/lib/types";
import { cn } from "@/lib/utils";

interface RunResponse {
  run: RunDTO;
  policy: {
    id: string;
    filename: string;
    pageCount: number | null;
    sizeBytes: number;
  } | null;
}

function Breadcrumb({ filename }: { filename?: string }) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground"
    >
      <Link
        href="/#history"
        className="inline-flex items-center gap-1 rounded transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        History
      </Link>
      {filename && (
        <>
          <ChevronRight className="size-3.5 opacity-50" aria-hidden />
          <span className="truncate text-foreground/80">{filename}</span>
        </>
      )}
    </nav>
  );
}

export function RunSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading run">
      <Skeleton className="h-4 w-40" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-11 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-72 max-w-full" />
          <Skeleton className="h-4 w-48" />
        </div>
      </div>
      <Skeleton className="h-36 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}

/** Overall verdict, plain-language explanation, confidence and the grid used. */
function SummaryCard({ result }: { result: AnalysisResult }) {
  const m = STATE_META[result.overallState];
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-card">
      <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,1fr)_16rem] md:p-6">
        <div className="flex gap-4">
          <span
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-xl border",
              m.soft,
              m.border,
              m.text,
            )}
          >
            <m.icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-1.5">
            <p className="text-[0.6875rem] font-medium tracking-wider text-muted-foreground uppercase">
              Overall result
            </p>
            <h2 className={cn("text-xl font-semibold tracking-tight", m.text)}>
              {m.label}
            </h2>
            <p className="text-[0.875rem] leading-relaxed text-pretty text-foreground/85">
              {result.explanation}
            </p>
          </div>
        </div>
        {result.confidence && (
          <div className="space-y-3 rounded-lg border bg-subtle p-4 md:self-start">
            <ConfidenceMeter
              score={result.confidence.score}
              level={result.confidence.level}
            />
            {result.confidence.reasons.length > 0 && (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {result.confidence.reasons.map((r) => (
                  <li key={r} className="flex gap-1.5">
                    <span
                      aria-hidden
                      className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/50"
                    />
                    <span className="text-pretty">{r}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {result.insurerGrid && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t bg-subtle px-5 py-2.5 text-xs text-muted-foreground md:px-6">
          <Database className="size-3.5" aria-hidden />
          <span>Grid</span>
          <span className="font-medium text-foreground">
            {result.insurerGrid.sourceFile}
          </span>
          <ChevronRight className="size-3 opacity-50" aria-hidden />
          <span className="font-mono">{result.insurerGrid.ruleFile}</span>
          <span
            className="font-mono opacity-70"
            title={`SHA-256 ${result.insurerGrid.sha256}`}
          >
            SHA-256 {result.insurerGrid.sha256.slice(0, 12)}…
          </span>
        </div>
      )}
    </section>
  );
}

/** Warnings, and open questions when no clarify form is shown (the form header already lists them). */
function AttentionCard({ result }: { result: AnalysisResult }) {
  const hasForm = (result.clarify?.length ?? 0) > 0;
  const questions = hasForm ? [] : (result.clarifications ?? []);
  if (questions.length === 0 && result.warnings.length === 0) return null;
  return (
    <section className="grid gap-4 md:grid-cols-2">
      {questions.length > 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-5">
          <h3 className="mb-2 text-sm font-semibold">
            Questions that would settle this
          </h3>
          <ul className="space-y-1.5 text-[0.8125rem] text-foreground/80">
            {questions.map((q) => (
              <li key={q} className="flex gap-2">
                <span
                  aria-hidden
                  className="mt-2 size-1 shrink-0 rounded-full bg-warning"
                />
                <span className="text-pretty">{q}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.warnings.length > 0 && (
        <div
          className={cn(
            "rounded-xl border bg-card p-5 shadow-xs",
            questions.length === 0 && "md:col-span-2",
          )}
        >
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <TriangleAlert className="size-4 text-warning" aria-hidden />
            Warnings
          </h3>
          <ul className="space-y-1.5 text-[0.8125rem] text-muted-foreground">
            {result.warnings.map((w) => (
              <li key={w} className="flex gap-2">
                <span
                  aria-hidden
                  className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/50"
                />
                <span className="text-pretty">{w}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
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
      <div className="space-y-6">
        <Breadcrumb />
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Could not load this run</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!data) return <RunSkeleton />;

  const { run, policy } = data;
  const active = run.status === "queued" || run.status === "processing";
  const result = run.result;
  const policyId = policy?.id ?? null;
  const factCount = result ? Object.keys(result.facts).length : 0;

  return (
    <div className="animate-fade-up space-y-6">
      <Breadcrumb filename={run.filename} />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-4">
          <span className="hidden size-11 shrink-0 place-items-center rounded-xl border bg-card text-muted-foreground shadow-xs sm:grid">
            <FileText className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-2">
            <h1 className="text-xl font-semibold tracking-tight break-all sm:text-2xl">
              {run.filename}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] text-muted-foreground">
              <RunStatusBadge status={run.status} />
              {result && <StateBadge state={result.overallState} />}
              <span
                className="inline-flex items-center gap-1"
                title={fullDateTime(run.createdAt)}
              >
                <Clock className="size-3.5" aria-hidden />
                {relativeTime(run.createdAt)}
              </span>
              {policy?.pageCount != null && (
                <span>{policy.pageCount} pages</span>
              )}
              {policy && <span>{formatBytes(policy.sizeBytes)}</span>}
              {run.meta.durationMs != null && run.meta.durationMs > 0 && (
                <span>analysed in {formatDuration(run.meta.durationMs)}</span>
              )}
              {run.meta.model && (
                <span className="font-mono text-xs">{run.meta.model}</span>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {policy && (
            <a
              href={`/api/files/${policy.id}`}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ExternalLink aria-hidden />
              Open PDF
            </a>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={downloadJson}
            disabled={!result}
          >
            <Braces aria-hidden />
            Download JSON
          </Button>
          <Button size="sm" onClick={retry} disabled={active || retrying}>
            <RotateCw className={cn(retrying && "animate-spin")} aria-hidden />
            {retrying ? "Starting…" : "Re-run"}
          </Button>
        </div>
      </div>

      {retryError && (
        <Alert variant="destructive" className="animate-fade-up">
          <TriangleAlert />
          <AlertTitle>Could not start a new run</AlertTitle>
          <AlertDescription>{retryError}</AlertDescription>
        </Alert>
      )}

      {active && (
        <section
          aria-live="polite"
          className="relative overflow-hidden rounded-xl border bg-card p-5 shadow-card"
        >
          <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-brand-soft">
            <div className="h-full w-2/5 animate-indeterminate rounded-full bg-brand" />
          </div>
          <div className="flex gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
              {run.status === "queued" ? (
                <Hourglass className="size-5" aria-hidden />
              ) : (
                <LoaderCircle className="size-5 animate-spin" aria-hidden />
              )}
            </span>
            <div className="space-y-1">
              <h2 className="font-semibold tracking-tight">
                {run.status === "queued" && run.retryAt
                  ? `Waiting to retry at ${new Date(run.retryAt).toLocaleTimeString()}…`
                  : run.status === "queued"
                    ? "Waiting in the queue…"
                    : "Analysing the policy…"}
              </h2>
              <p className="text-[0.8125rem] text-pretty text-muted-foreground">
                {run.status === "queued" && run.retryAt && run.error
                  ? `${run.error} `
                  : null}
                Reading a scanned policy can take a few minutes. You can leave
                this page: the result is saved and will appear in the history.
              </p>
              <p className="pt-1 text-xs text-muted-foreground">
                Started {relativeTime(run.createdAt)} · checking every 2 s
              </p>
            </div>
          </div>
        </section>
      )}

      {run.status === "failed" && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Analysis failed</AlertTitle>
          <AlertDescription>{run.error ?? "Unknown error."}</AlertDescription>
          <Button
            variant="outline"
            size="sm"
            onClick={retry}
            disabled={retrying}
            className="col-start-2 mt-2 w-fit"
          >
            <RotateCw className={cn(retrying && "animate-spin")} aria-hidden />
            Try again
          </Button>
        </Alert>
      )}

      {run.parentRunId && (
        <Alert variant="brand">
          <CornerDownRight />
          <AlertTitle>Re-rated with reviewer answers</AlertTitle>
          <AlertDescription>
            <span className="mt-1 flex flex-wrap gap-1.5">
              {Object.entries(run.answers ?? {}).map(([k, v]) => (
                <span
                  key={k}
                  className="inline-flex items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-xs"
                >
                  <span className="text-muted-foreground">
                    {ANSWER_LABELS[k as AnswerKey] ?? k}:
                  </span>
                  <span className="font-medium text-foreground">
                    {String(v)}
                  </span>
                </span>
              ))}
            </span>
            <Link
              href={`/runs/${run.parentRunId}`}
              className="mt-2 inline-block"
            >
              Open the original run
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {result && (
        <>
          <SummaryCard result={result} />

          <div className="grid gap-4 md:grid-cols-2">
            <ComponentCard c={result.components.OD} policyId={policyId} />
            <ComponentCard c={result.components.TP} policyId={policyId} />
          </div>

          {result.clarify && result.clarify.length > 0 && (
            <ClarifyForm
              runId={run.id}
              keys={result.clarify}
              questions={result.clarifications ?? []}
            />
          )}

          <AttentionCard result={result} />

          <Tabs defaultValue="trace" className="pt-2">
            <TabsList>
              <TabsTrigger value="trace">
                <ListTree aria-hidden />
                Decision trace
                <span className="rounded bg-muted px-1.5 font-mono text-[0.6875rem] tabular-nums">
                  {result.trace.length}
                </span>
              </TabsTrigger>
              {factCount > 0 && (
                <TabsTrigger value="facts">
                  <TableProperties aria-hidden />
                  Policy facts
                  <span className="rounded bg-muted px-1.5 font-mono text-[0.6875rem] tabular-nums">
                    {factCount}
                  </span>
                </TabsTrigger>
              )}
            </TabsList>
            <TabsContent value="trace">
              <div className="rounded-xl border bg-card p-5 shadow-card md:p-6">
                <p className="mb-5 text-[0.8125rem] text-muted-foreground">
                  Every step from the policy to the result, in order, with the
                  evidence for each.
                </p>
                <DecisionTrace steps={result.trace} policyId={policyId} />
              </div>
            </TabsContent>
            {factCount > 0 && (
              <TabsContent value="facts">
                <p className="mb-3 text-[0.8125rem] text-muted-foreground">
                  What was read from the policy (with page and quote) and what
                  was derived from it.
                </p>
                <FactsTable facts={result.facts} policyId={policyId} />
              </TabsContent>
            )}
          </Tabs>
        </>
      )}
    </div>
  );
}
