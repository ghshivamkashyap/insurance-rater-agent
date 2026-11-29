"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  ChevronRight,
  CornerDownRight,
  FileText,
  Inbox,
  Search,
  SearchX,
  TriangleAlert,
} from "lucide-react";
import {
  RunStatusBadge,
  STATE_META,
  StateBadge,
} from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fetchJson } from "@/lib/fetcher";
import { fullDateTime, relativeTime } from "@/lib/format";
import type { RunSummaryDTO } from "@/lib/storage/dto";
import { cn } from "@/lib/utils";

type Component = RunSummaryDTO["od"];
type Filter =
  "all" | "resolved" | "ambiguous" | "unsupported" | "active" | "failed";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "resolved", label: "Resolved" },
  { key: "ambiguous", label: "Ambiguous" },
  { key: "unsupported", label: "Unsupported" },
  { key: "active", label: "In progress" },
  { key: "failed", label: "Failed" },
];

function matches(r: RunSummaryDTO, f: Filter): boolean {
  switch (f) {
    case "all":
      return true;
    case "active":
      return r.status === "queued" || r.status === "processing";
    case "failed":
      return r.status === "failed";
    default:
      return r.status === "done" && r.overallState === f;
  }
}

/** OD / TP cell: state dot + rate, "n/a" when the component does not apply. */
function ComponentCell({ c }: { c: Component }) {
  if (!c) return <span className="text-muted-foreground/60">—</span>;
  if (c.applicability === "not_applicable")
    return (
      <span className="text-xs text-muted-foreground" title="Not applicable">
        n/a
      </span>
    );
  const m = STATE_META[c.state];
  return (
    <span className="inline-flex items-center gap-1.5" title={m.meaning}>
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          c.state === "resolved" && "bg-success",
          c.state === "ambiguous" && "bg-warning",
          c.state === "unsupported" && "bg-muted-foreground/40",
        )}
      />
      {c.ratePercent != null ? (
        <span className="font-mono text-[0.8125rem] font-medium tabular-nums">
          {c.ratePercent}%
        </span>
      ) : (
        <span className={cn("text-xs", m.text)}>{m.label}</span>
      )}
    </span>
  );
}

/** Result column: the overall state when finished, otherwise the run status. */
function ResultCell({ r }: { r: RunSummaryDTO }) {
  if (r.status === "done" && r.overallState)
    return <StateBadge state={r.overallState} />;
  return <RunStatusBadge status={r.status} />;
}

function SkeletonRows() {
  return (
    <div className="divide-y">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-3.5">
          <Skeleton className="size-8 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-48 max-w-full" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="hidden h-5 w-16 rounded-full md:block" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: typeof Inbox;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-xl border bg-subtle text-muted-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        <p className="max-w-sm text-[0.8125rem] text-muted-foreground">
          {body}
        </p>
      </div>
      {action}
    </div>
  );
}

/** Run history from the server (Atlas). Survives refresh, restarts and redeploys. */
export function HistoryTable() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const { data, error, isLoading } = useSWR<{ runs: RunSummaryDTO[] }>(
    "/api/runs?limit=100",
    fetchJson,
    {
      // Poll quickly while something is still running, slowly otherwise.
      refreshInterval: (d) =>
        d?.runs.some((r) => r.status === "queued" || r.status === "processing")
          ? 3000
          : 30000,
    },
  );

  const runs = useMemo(() => data?.runs ?? [], [data]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map((f) => [
          f.key,
          runs.filter((r) => matches(r, f.key)).length,
        ]),
      ) as Record<Filter, number>,
    [runs],
  );
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter(
      (r) =>
        matches(r, filter) &&
        (!q ||
          r.filename.toLowerCase().includes(q) ||
          (r.insurer ?? "").toLowerCase().includes(q) ||
          (r.policyType ?? "").toLowerCase().includes(q)),
    );
  }, [runs, filter, query]);

  return (
    <section id="history" className="scroll-mt-20 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">History</h2>
          <p className="text-[0.8125rem] text-muted-foreground">
            Every upload and analysis, stored in MongoDB Atlas.
          </p>
        </div>
        <div className="relative sm:w-72">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search file, insurer, policy type"
            aria-label="Search history"
            className="pl-9"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-card">
        <div
          role="toolbar"
          aria-label="Filter by result"
          className="flex gap-1 overflow-x-auto border-b bg-subtle px-3 py-2 [scrollbar-width:none]"
        >
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-medium transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
                  active
                    ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {f.label}
                <span
                  className={cn(
                    "rounded px-1 font-mono text-[0.6875rem] tabular-nums",
                    active
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {data ? counts[f.key] : "·"}
                </span>
              </button>
            );
          })}
        </div>

        {error && (
          <EmptyState
            icon={TriangleAlert}
            title="Could not load history"
            body={error.message}
          />
        )}
        {isLoading && <SkeletonRows />}
        {data && runs.length === 0 && (
          <EmptyState
            icon={Inbox}
            title="No analyses yet"
            body="Upload a motor policy PDF above. Its result will appear here and stay available after refresh or redeploy."
          />
        )}
        {data && runs.length > 0 && visible.length === 0 && (
          <EmptyState
            icon={SearchX}
            title="No matching runs"
            body="Try a different search or filter."
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        )}
        {visible.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Policy</TableHead>
                <TableHead className="hidden lg:table-cell">Insurer</TableHead>
                <TableHead className="hidden xl:table-cell">Type</TableHead>
                <TableHead className="hidden md:table-cell">OD</TableHead>
                <TableHead className="hidden md:table-cell">TP</TableHead>
                <TableHead>Result</TableHead>
                <TableHead className="hidden text-right sm:table-cell">
                  Uploaded
                </TableHead>
                <TableHead className="w-8" aria-label="Open" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => (
                <TableRow
                  key={r.id}
                  className="group cursor-pointer"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a")) return;
                    router.push(`/runs/${r.id}`);
                  }}
                >
                  <TableCell className="max-w-0 min-w-56 whitespace-normal md:max-w-72">
                    <div className="flex items-center gap-3">
                      <span className="hidden size-8 shrink-0 place-items-center rounded-lg border bg-subtle text-muted-foreground sm:grid">
                        <FileText className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <Link
                          href={`/runs/${r.id}`}
                          className="block truncate font-medium outline-none hover:underline focus-visible:underline"
                          title={r.filename}
                        >
                          {r.filename}
                        </Link>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          {r.parentRunId && (
                            <span className="inline-flex items-center gap-1 text-brand">
                              <CornerDownRight className="size-3" aria-hidden />
                              re-rated with answers
                            </span>
                          )}
                          <span className="truncate lg:hidden">
                            {r.insurer ?? ""}
                          </span>
                          <span className="sm:hidden">
                            {relativeTime(r.createdAt)}
                          </span>
                        </div>
                        {/* OD / TP inline on small screens */}
                        <div className="mt-1 flex gap-4 text-xs md:hidden">
                          <span className="flex items-center gap-1.5">
                            <span className="text-muted-foreground">OD</span>
                            <ComponentCell c={r.od} />
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="text-muted-foreground">TP</span>
                            <ComponentCell c={r.tp} />
                          </span>
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden max-w-48 truncate lg:table-cell">
                    {r.insurer ?? (
                      <span className="text-muted-foreground/60">—</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground xl:table-cell">
                    {r.policyType ?? <span className="opacity-60">—</span>}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <ComponentCell c={r.od} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <ComponentCell c={r.tp} />
                  </TableCell>
                  <TableCell>
                    <ResultCell r={r} />
                  </TableCell>
                  <TableCell
                    className="hidden text-right text-[0.8125rem] text-muted-foreground tabular-nums sm:table-cell"
                    title={fullDateTime(r.createdAt)}
                  >
                    {relativeTime(r.createdAt)}
                  </TableCell>
                  <TableCell className="w-8 pl-0">
                    <ChevronRight
                      aria-hidden
                      className="size-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {data && runs.length > 0 && (
          <div className="border-t bg-subtle px-5 py-2.5 text-xs text-muted-foreground">
            Showing {visible.length} of {runs.length} most recent runs
          </div>
        )}
      </div>
    </section>
  );
}
