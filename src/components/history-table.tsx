"use client";

import Link from "next/link";
import useSWR from "swr";
import { RunStatusBadge, StateBadge } from "@/components/status-badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fetchJson } from "@/lib/fetcher";
import type { RunSummaryDTO } from "@/lib/storage/dto";

type Component = RunSummaryDTO["od"];

function ComponentCell({ c }: { c: Component }) {
  if (!c) return <span className="text-muted-foreground">—</span>;
  if (c.applicability === "not_applicable")
    return <span className="text-muted-foreground">n/a</span>;
  return (
    <span className="flex items-center gap-1.5">
      <StateBadge state={c.state} />
      {c.ratePercent != null && (
        <span className="font-medium tabular-nums">{c.ratePercent}%</span>
      )}
    </span>
  );
}

/** Run history from the server (Atlas) — survives refresh, restarts and redeploys. */
export function HistoryTable() {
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>History</CardTitle>
        <CardDescription>
          Every upload and analysis, stored in MongoDB Atlas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <p className="text-sm text-destructive">
            Could not load history: {error.message}
          </p>
        )}
        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {data && data.runs.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No runs yet — upload a policy above.
          </p>
        )}
        {data && data.runs.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>File</TableHead>
                  <TableHead>Insurer</TableHead>
                  <TableHead>Policy type</TableHead>
                  <TableHead>OD</TableHead>
                  <TableHead>TP</TableHead>
                  <TableHead>Overall</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Uploaded</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-64 truncate font-medium">
                      <Link href={`/runs/${r.id}`} className="hover:underline">
                        {r.filename}
                      </Link>
                      {r.parentRunId && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          ↳ re-rated with answers
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {r.insurer ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {r.policyType ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <ComponentCell c={r.od} />
                    </TableCell>
                    <TableCell>
                      <ComponentCell c={r.tp} />
                    </TableCell>
                    <TableCell>
                      {r.overallState ? (
                        <StateBadge state={r.overallState} />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <RunStatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {new Date(r.createdAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
