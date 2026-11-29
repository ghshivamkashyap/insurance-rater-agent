"use client";

import { useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Sigma,
  UserRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FIELD_LABELS } from "@/lib/extract/fields";
import { cn } from "@/lib/utils";
import type { Fact } from "@/lib/types";

/** Sections and display order: within each section, the facts that drive brokerage come first. */
const GROUPS: { title: string; keys: string[] }[] = [
  {
    title: "Policy",
    keys: [
      "insurer",
      "policyType",
      "businessType",
      "previousInsurer",
      "ncbPercent",
      "previousNcbPercent",
      "policyStartDate",
      "policyEndDate",
      "previousPolicyStartDate",
      "previousPolicyEndDate",
      "coverGapDays",
      "previousPolicyType",
      "issueDate",
    ],
  },
  {
    title: "Vehicle & registration",
    keys: [
      "registrationNumber",
      "rtoCode",
      "rtoCodeSeries",
      "state",
      "rtoLocation",
      "vehicleClass",
      "vehicleMake",
      "vehicleModel",
      "variant",
      "bodyType",
      "fuelType",
      "cubicCapacity",
      "manufactureYear",
      "registrationDate",
      "vehicleAgeYears",
    ],
  },
  {
    title: "Premium",
    keys: [
      "odPremium",
      "tpPremium",
      "netPremium",
      "gst",
      "totalPremium",
      "paOwnerDriver",
      "addOnCovers",
    ],
  },
];

function show(v: unknown): string {
  if (v == null) return "—";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

function Source({ f, policyId }: { f: Fact; policyId: string | null }) {
  const c = f.citation?.kind === "policy" ? f.citation : null;
  if (f.source === "derived")
    return (
      <span className="inline-flex items-start gap-1.5 text-xs text-muted-foreground">
        <Sigma className="mt-0.5 size-3 shrink-0" aria-hidden />
        <span>
          derived from{" "}
          {f.derivedFrom?.map((d) => FIELD_LABELS[d] ?? d).join(", ")}
        </span>
      </span>
    );
  if (f.source === "user")
    return (
      <Badge variant="brand">
        <UserRound aria-hidden />
        reviewer answer
      </Badge>
    );
  if (c && policyId)
    return (
      <a
        href={`/api/files/${policyId}#page=${c.page}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-6 items-center gap-1 rounded-md border bg-card px-2 text-xs font-medium shadow-xs transition-colors hover:bg-accent"
        title="Open the policy at this page"
      >
        Page {c.page}
        <ExternalLink className="size-3 text-muted-foreground" aria-hidden />
      </a>
    );
  if (f.status === "not_found")
    return <span className="text-xs text-muted-foreground">not printed</span>;
  return <span className="text-muted-foreground/60">—</span>;
}

function Quote({ f }: { f: Fact }) {
  const c = f.citation?.kind === "policy" ? f.citation : null;
  if (!c) return <span className="text-muted-foreground/60">—</span>;
  const tip = c.quoteVerified
    ? `Quote found in the ${c.verifiedBy === "ocr" ? "OCR" : "PDF"} text of page ${c.page}`
    : "Not verified against the page text";
  return (
    <span className="flex items-start gap-2">
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              tabIndex={0}
              aria-label={tip}
              className={cn(
                "mt-px shrink-0 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
                c.quoteVerified ? "text-success" : "text-warning",
              )}
            />
          }
        >
          {c.quoteVerified ? (
            <CircleCheck className="size-3.5" aria-hidden />
          ) : (
            <CircleAlert className="size-3.5" aria-hidden />
          )}
        </TooltipTrigger>
        <TooltipContent>{tip}</TooltipContent>
      </Tooltip>
      <q className="text-xs leading-relaxed break-words text-muted-foreground">
        {c.quote}
      </q>
    </span>
  );
}

function FactRow({
  k,
  f,
  policyId,
}: {
  k: string;
  f: Fact;
  policyId: string | null;
}) {
  const value = show(f.value);
  const printed = f.source === "extracted" ? f.raw : null;
  return (
    <div
      className={cn(
        "grid gap-x-4 gap-y-1.5 px-5 py-3 transition-colors hover:bg-subtle lg:grid-cols-[11rem_minmax(0,1fr)_8rem_minmax(0,1.25fr)] lg:items-start",
        f.status === "not_found" && "opacity-60",
      )}
    >
      <div className="text-[0.8125rem] font-medium">{FIELD_LABELS[k] ?? k}</div>
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[0.8125rem] break-all">{value}</span>
          {f.status === "uncertain" && (
            <Badge variant="warning">uncertain</Badge>
          )}
        </div>
        {printed && printed !== value && (
          <p className="text-xs break-words text-muted-foreground">
            printed as “{printed}”
          </p>
        )}
        {f.note && (
          <p className="text-xs text-pretty text-muted-foreground">{f.note}</p>
        )}
      </div>
      <div>
        <Source f={f} policyId={policyId} />
      </div>
      <div className="min-w-0">
        <Quote f={f} />
      </div>
    </div>
  );
}

/** Policy facts grouped by section: value used, as printed, source page and verified quote. */
export function FactsTable({
  facts,
  policyId,
}: {
  facts: Record<string, Fact>;
  policyId: string | null;
}) {
  const [hideMissing, setHideMissing] = useState(false);
  const grouped = new Set(GROUPS.flatMap((g) => g.keys));
  const groups = [
    ...GROUPS.map((g) => ({
      title: g.title,
      keys: g.keys.filter((k) => k in facts),
    })),
    {
      title: "Other",
      keys: Object.keys(facts).filter((k) => !grouped.has(k)),
    },
  ]
    .map((g) => ({
      ...g,
      keys: hideMissing
        ? g.keys.filter((k) => facts[k].status !== "not_found")
        : g.keys,
    }))
    .filter((g) => g.keys.length > 0);

  const all = Object.values(facts);
  const quoted = all.filter((f) => f.citation?.kind === "policy");
  const verified = quoted.filter(
    (f) => f.citation?.kind === "policy" && f.citation.quoteVerified,
  ).length;
  const missing = all.filter((f) => f.status === "not_found").length;

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-card">
      <div className="flex flex-col gap-3 border-b bg-subtle px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            <span className="font-medium text-foreground">{all.length}</span>{" "}
            facts
          </span>
          <span className="inline-flex items-center gap-1">
            <CircleCheck className="size-3 text-success" aria-hidden />
            <span className="font-medium text-foreground">
              {verified}
            </span> of {quoted.length} quotes verified
          </span>
          {missing > 0 && (
            <span>
              <span className="font-medium text-foreground">{missing}</span> not
              printed
            </span>
          )}
        </div>
        {missing > 0 && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground select-none hover:text-foreground">
            <input
              type="checkbox"
              checked={hideMissing}
              onChange={(e) => setHideMissing(e.target.checked)}
              className="size-3.5 cursor-pointer rounded accent-[var(--brand)]"
            />
            Hide facts not printed
          </label>
        )}
      </div>

      <div className="hidden grid-cols-[11rem_minmax(0,1fr)_8rem_minmax(0,1.25fr)] gap-x-4 border-b px-5 py-2 text-[0.6875rem] font-medium tracking-wider text-muted-foreground uppercase lg:grid">
        <span>Fact</span>
        <span>Value used</span>
        <span>Source</span>
        <span>Quote</span>
      </div>

      {groups.map((g) => (
        <section key={g.title} className="not-last-of-type:border-b">
          <h4 className="border-b bg-subtle/60 px-5 py-1.5 text-xs font-semibold text-muted-foreground">
            {g.title}
          </h4>
          <div className="divide-y">
            {g.keys.map((k) => (
              <FactRow key={k} k={k} f={facts[k]} policyId={policyId} />
            ))}
          </div>
        </section>
      ))}

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-subtle px-5 py-2.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <CircleCheck className="size-3 text-success" aria-hidden />
          quote found in the page text (PDF text layer or OCR)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <CircleAlert className="size-3 text-warning" aria-hidden />
          not verified (e.g. scanned page without OCR, or faint print)
        </span>
      </p>
    </div>
  );
}
