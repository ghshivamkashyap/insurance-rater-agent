import { CircleHelp, CircleMinus } from "lucide-react";
import { CitationItem, citationText } from "@/components/citation";
import { ConfidenceMeter } from "@/components/confidence-meter";
import { STATE_META, StateBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ComponentResult } from "@/lib/types";

const TITLE = { OD: "Own Damage", TP: "Third Party" } as const;

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[0.6875rem] font-medium tracking-wider text-muted-foreground uppercase">
      {children}
    </p>
  );
}

/** OD or TP result: applicability, state, rate, exact grid cell, reason, alternatives and question. */
export function ComponentCard({
  c,
  policyId,
}: {
  c: ComponentResult;
  policyId: string | null;
}) {
  const na = c.applicability === "not_applicable";
  const m = STATE_META[c.state];

  return (
    <article
      className={cn(
        "relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-card",
        // state-coloured hairline along the top edge
        "before:absolute before:inset-x-0 before:top-0 before:h-0.5",
        na
          ? "before:bg-border"
          : c.state === "resolved"
            ? "before:bg-success"
            : c.state === "ambiguous"
              ? "before:bg-warning"
              : "before:bg-muted-foreground/30",
      )}
    >
      <header className="flex items-center justify-between gap-3 px-5 pt-5">
        <div className="flex items-center gap-2.5">
          <span className="grid h-6 min-w-9 place-items-center rounded-md border bg-subtle px-1.5 font-mono text-xs font-semibold">
            {c.component}
          </span>
          <h3 className="text-[0.9375rem] font-semibold tracking-tight">
            {TITLE[c.component]}
          </h3>
        </div>
        {na ? (
          <Badge variant="outline">
            <CircleMinus aria-hidden />
            Not applicable
          </Badge>
        ) : (
          <StateBadge state={c.state} />
        )}
      </header>

      <div className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-5">
        <div className="flex items-baseline gap-2">
          {na ? (
            <span className="text-4xl font-semibold tracking-tight text-muted-foreground/50">
              n/a
            </span>
          ) : c.ratePercent != null ? (
            <span className="text-4xl font-semibold tracking-tight tabular-nums">
              {c.ratePercent}
              <span className="ml-0.5 text-2xl text-muted-foreground">%</span>
            </span>
          ) : (
            <span
              className={cn("text-2xl font-semibold tracking-tight", m.text)}
            >
              No rate
            </span>
          )}
          {c.basis && c.ratePercent != null && (
            <span className="text-[0.8125rem] text-muted-foreground">
              on {c.basis}
            </span>
          )}
        </div>

        {c.reason && (
          <p
            className={cn(
              "text-[0.8125rem] leading-relaxed text-pretty",
              c.state === "resolved" && !na
                ? "text-foreground/90"
                : "text-muted-foreground",
            )}
          >
            {c.reason}
          </p>
        )}

        {c.rateCitation && (
          <div className="space-y-1.5">
            <SectionLabel>Rate cell</SectionLabel>
            <CitationItem c={c.rateCitation} policyId={policyId} />
          </div>
        )}

        {c.candidates && c.candidates.length > 0 && (
          <div className="space-y-1.5">
            <SectionLabel>
              {c.state === "resolved"
                ? "Alternative if the inferred fact is wrong"
                : "Possible rates"}
            </SectionLabel>
            <ul className="divide-y overflow-hidden rounded-lg border">
              {c.candidates.map((k, i) => (
                <li
                  key={i}
                  className="flex items-start gap-3 bg-subtle px-3 py-2"
                >
                  <span className="w-12 shrink-0 font-mono text-sm font-semibold tabular-nums">
                    {k.ratePercent}%
                  </span>
                  <span className="min-w-0 text-xs text-muted-foreground">
                    {k.label && (
                      <span className="block text-foreground/80">
                        {k.label}
                      </span>
                    )}
                    <span className="block truncate font-mono text-[0.7rem]">
                      {citationText(k.citation)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {c.question && (
          <div className="flex gap-2.5 rounded-lg border border-warning-border bg-warning-soft px-3 py-2.5 text-[0.8125rem]">
            <CircleHelp
              className="mt-0.5 size-4 shrink-0 text-warning"
              aria-hidden
            />
            <p>
              <span className="font-medium">To resolve: </span>
              <span className="text-foreground/80">{c.question}</span>
            </p>
          </div>
        )}

        {c.state === "resolved" && !na && (
          <ConfidenceMeter score={c.confidence} className="mt-auto pt-1" />
        )}
      </div>
    </article>
  );
}
