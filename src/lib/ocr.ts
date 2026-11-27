import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * OCR tooling (poppler `pdftoppm` + `tesseract`) is installed in the Docker image. Locally it may be
 * missing; the pipeline must then still work and flag quotes as unverified. Results are cached.
 */
const cache = new Map<string, Promise<boolean>>();

export function toolAvailable(cmd: "tesseract" | "pdftoppm"): Promise<boolean> {
  let p = cache.get(cmd);
  if (!p) {
    p = new Promise((resolve) => {
      execFile(
        cmd,
        [cmd === "pdftoppm" ? "-v" : "--version"],
        { timeout: 5_000, windowsHide: true },
        (err) => {
          // pdftoppm -v exits 0 on most builds but older ones exit 99; only "not found" means unavailable.
          resolve(!err || (err as NodeJS.ErrnoException).code !== "ENOENT");
        },
      );
    });
    cache.set(cmd, p);
  }
  return p;
}

export async function ocrAvailable(): Promise<{
  tesseract: boolean;
  pdftoppm: boolean;
}> {
  const [tesseract, pdftoppm] = await Promise.all([
    toolAvailable("tesseract"),
    toolAvailable("pdftoppm"),
  ]);
  return { tesseract, pdftoppm };
}

/** OCR selected pages of a PDF; returns page number → text. Injected into the pipeline so tests can fake it. */
export type OcrFn = (
  pdf: Buffer,
  pageNumbers: number[],
) => Promise<Map<number, string>>;

/**
 * Renders each requested page with pdftoppm (greyscale PNG) and reads it with tesseract.
 * Pages are processed one at a time on purpose: the hosting plan has a fraction of a CPU.
 * Temporary files live in an OS temp dir that is always removed.
 */
export async function ocrPdfPages(
  pdf: Buffer,
  pageNumbers: number[],
  { dpi = 200, timeoutMs = 90_000 }: { dpi?: number; timeoutMs?: number } = {},
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (pageNumbers.length === 0) return out;
  const dir = await mkdtemp(path.join(tmpdir(), "rater-ocr-"));
  try {
    await writeFile(path.join(dir, "in.pdf"), pdf);
    for (const p of pageNumbers) {
      const base = `p${p}`;
      await execFileP(
        "pdftoppm",
        [
          "-f",
          String(p),
          "-l",
          String(p),
          "-r",
          String(dpi),
          "-gray",
          "-png",
          "-singlefile",
          "in.pdf",
          base,
        ],
        { cwd: dir, timeout: timeoutMs, windowsHide: true },
      );
      const { stdout } = await execFileP(
        "tesseract",
        [`${base}.png`, "stdout", "-l", "eng"],
        {
          cwd: dir,
          timeout: timeoutMs,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        },
      );
      out.set(p, stdout);
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
