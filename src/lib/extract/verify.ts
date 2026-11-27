import type { PageText } from "@/lib/extract/pages";

/**
 * Deterministic quote verification: does the quote the model cited actually appear in the page text
 * (PDF text layer or OCR)? OCR text is noisy, so both sides are folded the same way (case, spacing,
 * punctuation, ₹/Rs, l/I/1 and 0/O confusions) before comparing. Verification never changes a value.
 */
export interface QuoteCheck {
  verified: boolean;
  /** Where the quote was found. */
  page: number | null;
  method: "text_layer" | "ocr" | null;
  /** 1 = exact (after folding); otherwise the share of quote words found on the page. */
  score: number;
  note?: string;
}

const FUZZY_MIN = 0.8;

function foldChars(s: string): string {
  return s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/₹|\brs\.?/g, "rs")
    .replace(/[|!l1]/g, "i")
    .replace(/0/g, "o");
}

const fold = (s: string) => foldChars(s).replace(/[^a-z0-9]/g, "");
const tokens = (s: string) =>
  foldChars(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

export function verifyQuote(
  quote: string | null | undefined,
  value: string | null | undefined,
  citedPage: number | null | undefined,
  pages: PageText[],
): QuoteCheck {
  if (!quote || !quote.trim())
    return {
      verified: false,
      page: null,
      method: null,
      score: 0,
      note: "no quote given",
    };
  const withText = pages.filter((p) => p.source !== "none" && p.text.trim());
  if (withText.length === 0) {
    return {
      verified: false,
      page: null,
      method: null,
      score: 0,
      note: "no page text to check against (scanned PDF, OCR unavailable)",
    };
  }

  const q = fold(quote);
  const qTokens = tokens(quote);
  const vTokens = value ? tokens(value) : [];
  // Cited page first, then the rest (the model sometimes cites a neighbouring page).
  const ordered = [...withText].sort((a, b) =>
    a.page === citedPage ? -1 : b.page === citedPage ? 1 : a.page - b.page,
  );

  let best: QuoteCheck = {
    verified: false,
    page: null,
    method: null,
    score: 0,
  };
  for (const p of ordered) {
    const method = p.source as "text_layer" | "ocr";
    if (q && fold(p.text).includes(q)) {
      best = { verified: true, page: p.page, method, score: 1 };
      break;
    }
    const pageTokens = new Set(tokens(p.text));
    const score = qTokens.length
      ? qTokens.filter((t) => pageTokens.has(t)).length / qTokens.length
      : 0;
    const valueOk = vTokens.every((t) => pageTokens.has(t));
    if (score > best.score)
      best = {
        verified: score >= FUZZY_MIN && valueOk,
        page: p.page,
        method,
        score,
      };
    if (best.verified) break;
  }

  if (best.verified && citedPage && best.page !== citedPage) {
    best.note = `found on page ${best.page}, not on the cited page ${citedPage}`;
  } else if (!best.verified) {
    const citedHasText = withText.some((p) => p.page === citedPage);
    best.note = citedHasText
      ? "quote not found in the page text"
      : `no text available for the cited page ${citedPage ?? "?"} (OCR not run or failed)`;
  } else if (best.score < 1) {
    best.note = `approximate match (${Math.round(best.score * 100)}% of words) — OCR text`;
  }
  return { ...best, score: Math.round(best.score * 100) / 100 };
}
