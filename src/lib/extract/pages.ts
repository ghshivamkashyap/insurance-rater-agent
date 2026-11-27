import { extractText, getDocumentProxy } from "unpdf";
import { UserFacingError } from "@/lib/errors";
import type { OcrFn } from "@/lib/ocr";

/** Text of one PDF page and where it came from. */
export interface PageText {
  page: number;
  text: string;
  source: "text_layer" | "ocr" | "none";
}

/** A page with fewer characters than this in its text layer is treated as a scan. */
export const MIN_TEXT_LAYER_CHARS = 40;

/** At most this many scanned pages are OCR'd per policy (the ones cited most often). */
export const MAX_OCR_PAGES = 4;

/**
 * Opens the PDF with pdf.js and reads each page's text layer. Unreadable, encrypted or empty PDFs
 * become clear user-facing errors.
 */
export async function readTextLayer(
  pdf: Buffer,
): Promise<{ pageCount: number; pages: PageText[] }> {
  let doc: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    doc = await getDocumentProxy(new Uint8Array(pdf));
    if (doc.numPages < 1) throw new UserFacingError("The PDF has no pages.");
    const { text } = await extractText(doc, { mergePages: false });
    const pages = text.map((t, i): PageText => {
      const clean = t.replace(/[ \t]+/g, " ").trim();
      return clean.length >= MIN_TEXT_LAYER_CHARS
        ? { page: i + 1, text: clean, source: "text_layer" }
        : { page: i + 1, text: "", source: "none" };
    });
    return { pageCount: doc.numPages, pages };
  } catch (err) {
    if (err instanceof UserFacingError) throw err;
    const name = (err as { name?: string })?.name ?? "";
    if (name === "PasswordException") {
      throw new UserFacingError(
        "The PDF is password-protected. Upload an unlocked copy.",
      );
    }
    throw new UserFacingError(
      "The file could not be read as a PDF (it may be corrupted).",
    );
  } finally {
    // pdf.js: release worker/memory via the loading task (PDFDocumentProxy has no destroy() in this version).
    await doc?.loadingTask.destroy().catch(() => undefined);
  }
}

/**
 * Fills in OCR text for the requested pages that have no text layer. Returns a new array; pages that
 * could not be OCR'd keep source "none". Never throws — OCR is only used to verify quotes.
 */
export async function addOcrText(
  pdf: Buffer,
  pages: PageText[],
  wanted: number[],
  ocr: OcrFn | null,
): Promise<{ pages: PageText[]; ocrPages: number[]; ocrError: string | null }> {
  // Most-cited pages first (they verify the most quotes), capped: OCR is slow on a small server.
  const counts = new Map<number, number>();
  for (const p of wanted) counts.set(p, (counts.get(p) ?? 0) + 1);
  const todo = [...counts.keys()]
    .filter((p) => pages[p - 1]?.source === "none")
    .sort((a, b) => counts.get(b)! - counts.get(a)! || a - b)
    .slice(0, MAX_OCR_PAGES);
  if (!ocr || todo.length === 0) return { pages, ocrPages: [], ocrError: null };
  try {
    const texts = await ocr(pdf, todo);
    const next = pages.map((p) => {
      const t = texts.get(p.page);
      return t && t.trim()
        ? { page: p.page, text: t, source: "ocr" as const }
        : p;
    });
    return { pages: next, ocrPages: [...texts.keys()], ocrError: null };
  } catch (err) {
    return { pages, ocrPages: [], ocrError: (err as Error).message };
  }
}
