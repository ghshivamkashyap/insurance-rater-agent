import {
  Check,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  Clock,
  LoaderCircle,
  X,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ResultState, RunStatus } from "@/lib/types";

type Variant = "success" | "warning" | "neutral" | "info" | "danger";

const RUN_META: Record<
  RunStatus,
  { label: string; variant: Variant; icon: LucideIcon; spin?: boolean }
> = {
  queued: { label: "Queued", variant: "neutral", icon: Clock },
  processing: {
    label: "Processing",
    variant: "info",
    icon: LoaderCircle,
    spin: true,
  },
  done: { label: "Done", variant: "success", icon: Check },
  failed: { label: "Failed", variant: "danger", icon: X },
};

/** Visual language for the three result states, shared by badges, cards and the summary. */
export const STATE_META: Record<
  ResultState,
  {
    label: string;
    variant: Variant;
    icon: LucideIcon;
    /** text colour class */
    text: string;
    /** soft background class */
    soft: string;
    /** border class */
    border: string;
    /** one-line meaning for tooltips and summaries */
    meaning: string;
  }
> = {
  resolved: {
    label: "Resolved",
    variant: "success",
    icon: CircleCheck,
    text: "text-success",
    soft: "bg-success-soft",
    border: "border-success-border",
    meaning: "A rate was found in the grid, with its exact cell.",
  },
  ambiguous: {
    label: "Ambiguous",
    variant: "warning",
    icon: CircleHelp,
    text: "text-warning",
    soft: "bg-warning-soft",
    border: "border-warning-border",
    meaning: "A missing or uncertain fact changes the rate.",
  },
  unsupported: {
    label: "Unsupported",
    variant: "neutral",
    icon: CircleSlash,
    text: "text-muted-foreground",
    soft: "bg-neutral-soft",
    border: "border-border",
    meaning: "The supplied grid has no rate for this case.",
  },
};

export function RunStatusBadge({
  status,
  className,
}: {
  status: RunStatus;
  className?: string;
}) {
  const m = RUN_META[status];
  const Icon = m.icon;
  return (
    <Badge variant={m.variant} className={className}>
      <Icon className={cn(m.spin && "animate-spin")} aria-hidden />
      {m.label}
    </Badge>
  );
}

export function StateBadge({
  state,
  className,
}: {
  state: ResultState;
  className?: string;
}) {
  const m = STATE_META[state];
  const Icon = m.icon;
  return (
    <Badge variant={m.variant} className={className} title={m.meaning}>
      <Icon aria-hidden />
      {m.label}
    </Badge>
  );
}
