"use client";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FIELD_LABELS } from "@/lib/extract/fields";
import { cn } from "@/lib/utils";
import type { Fact } from "@/lib/types";

/** Display order: the facts that drive brokerage first. */
const ORDER = [
  "insurer",
  "policyType",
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
  "ncbPercent",
  "previousNcbPercent",
  "previousInsurer",
  "businessType",
  "policyStartDate",
  "policyEndDate",
  "previousPolicyStartDate",
  "previousPolicyEndDate",
  "coverGapDays",
  "previousPolicyType",
  "issueDate",
  "odPremium",
  "tpPremium",
  "netPremium",
  "gst",
  "totalPremium",
  "paOwnerDriver",
  "addOnCovers",
];

function show(v: unknown): string {
  if (v == null) return "—";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

export function FactsTable({
  facts,
  policyId,
}: {
  facts: Record<string, Fact>;
  policyId: string | null;
}) {
  const keys = [
    ...ORDER.filter((k) => k in facts),
    ...Object.keys(facts).filter((k) => !ORDER.includes(k)),
  ];
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Fact</TableHead>
            <TableHead>As printed</TableHead>
            <TableHead>Value used</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Quote</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {keys.map((k) => {
            const f = facts[k];
            const c = f.citation?.kind === "policy" ? f.citation : null;
            return (
              <TableRow
                key={k}
                className={cn(
                  f.status === "not_found" && "text-muted-foreground",
                )}
              >
                <TableCell className="font-medium whitespace-nowrap">
                  {FIELD_LABELS[k] ?? k}
                </TableCell>
                <TableCell className="max-w-56 whitespace-normal">
                  {f.source === "extracted" ? (f.raw ?? "—") : "—"}
                </TableCell>
                <TableCell className="max-w-56 whitespace-normal">
                  <span className="font-mono text-xs">{show(f.value)}</span>
                  {f.status === "uncertain" && (
                    <Badge className="ml-2 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                      uncertain
                    </Badge>
                  )}
                  {f.note && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {f.note}
                    </p>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {f.source === "derived" ? (
                    <span className="text-xs text-muted-foreground">
                      derived from{" "}
                      {f.derivedFrom
                        ?.map((d) => FIELD_LABELS[d] ?? d)
                        .join(", ")}
                    </span>
                  ) : c && policyId ? (
                    <a
                      className="text-sm underline-offset-4 hover:underline"
                      href={`/api/files/${policyId}#page=${c.page}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      page {c.page}
                    </a>
                  ) : f.status === "not_found" ? (
                    <span className="text-xs">not printed</span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="max-w-80 whitespace-normal text-xs">
                  {c ? (
                    <span className="flex items-start gap-1.5">
                      <span
                        title={
                          c.quoteVerified
                            ? `verified in the ${c.verifiedBy === "ocr" ? "OCR" : "PDF"} text`
                            : "not verified against the page text"
                        }
                        className={
                          c.quoteVerified
                            ? "text-emerald-600"
                            : "text-amber-600"
                        }
                      >
                        {c.quoteVerified ? "✓" : "?"}
                      </span>
                      <q>{c.quote}</q>
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <p className="mt-2 text-xs text-muted-foreground">
        ✓ quote found in the page text (PDF text layer or OCR) · ? not verified
        (e.g. scanned page without OCR, or faint print)
      </p>
    </div>
  );
}
