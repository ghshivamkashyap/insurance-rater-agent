import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  ScrollText,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Citation } from "@/lib/types";

/** Short human-readable form of a citation, e.g. "4W SATP!E293", "p1 · Zone 2 · <10k", "policy p2". */
export function citationText(c: Citation): string {
  switch (c.kind) {
    case "grid_xlsx":
      return `${c.sheet}!${c.cell}${c.value ? ` = ${c.value}` : ""}`;
    case "grid_pdf":
      return `p${c.page} · ${c.row}${c.column ? ` · ${c.column}` : ""}${c.value ? ` = ${c.value}` : ""}`;
    case "rule_note":
      return `${c.sheet ? `${c.sheet}${c.cell ? `!${c.cell}` : ""}` : c.page ? `p${c.page}` : "note"}: "${c.text}"`;
    case "policy":
      return `policy p${c.page}${c.quoteVerified ? " ✓" : ""}: "${c.quote}"`;
  }
}

/** File name of the grid a citation points to (policy citations have none). */
export function citationFile(c: Citation): string | null {
  return c.kind === "policy" ? null : (c.file.split("/").pop() ?? c.file);
}

const KIND: Record<Citation["kind"], { icon: LucideIcon; label: string }> = {
  grid_xlsx: { icon: FileSpreadsheet, label: "Grid cell" },
  grid_pdf: { icon: FileText, label: "Grid PDF" },
  rule_note: { icon: StickyNote, label: "Grid note" },
  policy: { icon: ScrollText, label: "Policy" },
};

/** Where the citation points, without the quoted note text. */
function location(c: Citation): string {
  switch (c.kind) {
    case "grid_xlsx":
      return `${c.sheet}!${c.cell}`;
    case "grid_pdf":
      return `p${c.page} · ${c.row}${c.column ? ` · ${c.column}` : ""}`;
    case "rule_note":
      return c.sheet
        ? `${c.sheet}${c.cell ? `!${c.cell}` : ""}`
        : c.page
          ? `p${c.page}`
          : "note";
    case "policy":
      return `Page ${c.page}`;
  }
}

/** One citation as a compact evidence row: icon, location, value or quote, source file. */
export function CitationItem({
  c,
  policyId,
}: {
  c: Citation;
  policyId?: string | null;
}) {
  const { icon: Icon, label } = KIND[c.kind];
  const file = citationFile(c);
  const href =
    c.kind === "policy" && policyId
      ? `/api/files/${policyId}#page=${c.page}`
      : null;
  const body = (
    <>
      <Icon
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="sr-only">{label}: </span>
          <span className="font-mono text-[0.75rem] font-medium text-foreground">
            {location(c)}
          </span>
          {(c.kind === "grid_xlsx" || c.kind === "grid_pdf") && c.value && (
            <span className="rounded bg-brand-soft px-1.5 font-mono text-[0.7rem] font-medium text-brand">
              {c.value}
            </span>
          )}
          {c.kind === "policy" && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[0.7rem] font-medium",
                c.quoteVerified ? "text-success" : "text-warning",
              )}
            >
              {c.quoteVerified ? (
                <CircleCheck className="size-3" aria-hidden />
              ) : (
                <CircleAlert className="size-3" aria-hidden />
              )}
              {c.quoteVerified
                ? `verified (${c.verifiedBy === "ocr" ? "OCR" : "text layer"})`
                : "not verified"}
            </span>
          )}
          {file && (
            <span className="truncate text-[0.7rem] text-muted-foreground">
              {file}
            </span>
          )}
          {href && (
            <ExternalLink
              aria-hidden
              className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover/cite:opacity-100"
            />
          )}
        </span>
        {c.kind === "rule_note" && (
          <span className="block text-[0.75rem] break-words text-muted-foreground">
            “{c.text}”
          </span>
        )}
        {c.kind === "policy" && (
          <span className="block text-[0.75rem] break-words text-muted-foreground">
            “{c.quote}”
          </span>
        )}
      </span>
    </>
  );
  const cls =
    "group/cite flex items-start gap-2 rounded-lg border bg-subtle px-2.5 py-2 text-left transition-colors";
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(cls, "hover:border-input hover:bg-accent")}
      title="Open the policy at this page"
    >
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function CitationList({
  citations,
  policyId,
  className,
}: {
  citations: Citation[];
  policyId?: string | null;
  className?: string;
}) {
  if (citations.length === 0) return null;
  return (
    <ul className={cn("mt-2 space-y-1.5", className)}>
      {citations.map((c, i) => (
        <li key={i}>
          <CitationItem c={c} policyId={policyId} />
        </li>
      ))}
    </ul>
  );
}
