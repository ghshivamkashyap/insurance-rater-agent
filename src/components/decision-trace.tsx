import {
  Ban,
  CircleCheck,
  Equal,
  MapPin,
  Route,
  ScanText,
  Shapes,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { CitationList } from "@/components/citation";
import { cn } from "@/lib/utils";
import type { TraceStep } from "@/lib/types";

const KIND: Record<
  TraceStep["kind"],
  { icon: LucideIcon; label: string; tone: string }
> = {
  extract: {
    icon: ScanText,
    label: "Extract",
    tone: "bg-info-soft text-info",
  },
  normalize: {
    icon: Shapes,
    label: "Normalise",
    tone: "bg-neutral-soft text-muted-foreground",
  },
  route: {
    icon: Route,
    label: "Route",
    tone: "bg-brand-soft text-brand",
  },
  map: { icon: MapPin, label: "Map", tone: "bg-brand-soft text-brand" },
  match: { icon: Equal, label: "Match", tone: "bg-brand-soft text-brand" },
  exception: {
    icon: TriangleAlert,
    label: "Exception",
    tone: "bg-warning-soft text-warning",
  },
  stop: { icon: Ban, label: "Stop", tone: "bg-danger-soft text-danger" },
  result: {
    icon: CircleCheck,
    label: "Result",
    tone: "bg-success-soft text-success",
  },
};

/** Numbered timeline of every step from the policy to the result, each with its citations. */
export function DecisionTrace({
  steps,
  policyId,
}: {
  steps: TraceStep[];
  policyId: string | null;
}) {
  return (
    <ol className="relative">
      {steps.map((s, i) => {
        const k = KIND[s.kind] ?? KIND.normalize;
        const last = i === steps.length - 1;
        return (
          <li key={s.n} className="relative flex gap-4 pb-6 last:pb-0">
            {!last && (
              <span
                aria-hidden
                className="absolute top-9 bottom-1 left-[15px] w-px bg-border"
              />
            )}
            <span
              className={cn(
                "relative z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-card",
                k.tone,
              )}
            >
              <k.icon className="size-3.5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-[0.7rem] text-muted-foreground tabular-nums">
                  {String(s.n).padStart(2, "0")}
                </span>
                <span className="text-[0.6875rem] font-medium tracking-wider text-muted-foreground uppercase">
                  {k.label}
                </span>
              </div>
              <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-pretty">
                {s.description}
              </p>
              <CitationList citations={s.citations} policyId={policyId} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
