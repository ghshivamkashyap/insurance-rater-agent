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

export function CitationList({
  citations,
  policyId,
}: {
  citations: Citation[];
  policyId?: string | null;
}) {
  if (citations.length === 0) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
      {citations.map((c, i) => (
        <li key={i} className="break-words">
          {c.kind === "policy" && policyId ? (
            <a
              className="underline-offset-4 hover:underline"
              href={`/api/files/${policyId}#page=${c.page}`}
              target="_blank"
              rel="noreferrer"
            >
              {citationText(c)}
            </a>
          ) : (
            <>
              <span className="font-mono">{citationText(c)}</span>
              {citationFile(c) && (
                <span className="opacity-70"> — {citationFile(c)}</span>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
