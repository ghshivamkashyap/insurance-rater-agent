import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ResultState, RunStatus } from "@/lib/types";

const RUN_STYLE: Record<RunStatus, string> = {
  queued: "bg-muted text-muted-foreground",
  processing: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  done: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  failed: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
};

const STATE_STYLE: Record<ResultState, string> = {
  resolved:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  ambiguous:
    "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  unsupported: "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200",
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  return (
    <Badge className={cn("capitalize", RUN_STYLE[status])}>{status}</Badge>
  );
}

export function StateBadge({ state }: { state: ResultState }) {
  return (
    <Badge className={cn("capitalize", STATE_STYLE[state])}>{state}</Badge>
  );
}
