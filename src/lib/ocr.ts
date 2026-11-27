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

/** Describes a failed child process: timeout/kill vs exit code, plus the first line of stderr. */
function describeExecError(cmd: string, err: unknown): string {
  const e = err as {
    killed?: boolean;
    signal?: string;
    code?: number | string;
    stderr?: string;
  };
  const why =
    e.killed || e.signal
      ? `timed out / killed (${e.signal ?? "SIGTERM"})`
      : `exit code ${e.code ?? "?"}`;
  const detail = String(e.stderr ?? "")
    .trim()
    .split("\n")[0];
  return `${cmd} ${why}${detail ? `: ${detail}` : ""}`;
}

/**
 * Renders each requested page with pdftoppm (greyscale PNG) and reads it with tesseract.
 * Tuned for a small container (Render free tier ≈ 0.1 CPU, 512 MB): one page at a time,
 * single-threaded tesseract (OpenMP threads only thrash on a fraction of a CPU), 150 dpi,
 * and an overall time budget. Pages are processed in the given order (callers put the most
 * useful first); pages that finish keep their text even if a later page fails or the budget
 * runs out. Throws only when no page could be read. Temporary files are always removed.
 */
export async function ocrPdfPages(
  pdf: Buffer,
  pageNumbers: number[],
  {
    dpi = 150,
    pageTimeoutMs = 120_000,
    budgetMs = 240_000,
  }: { dpi?: number; pageTimeoutMs?: number; budgetMs?: number } = {},
): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (pageNumbers.length === 0) return out;
  const started = Date.now();
  const errors: string[] = [];
  const env = { ...process.env, OMP_THREAD_LIMIT: "1" };
  const dir = await mkdtemp(path.join(tmpdir(), "rater-ocr-"));
  try {
    await writeFile(path.join(dir, "in.pdf"), pdf);
    for (const p of pageNumbers) {
      const left = budgetMs - (Date.now() - started);
      if (left < 15_000) {
        errors.push(`OCR time budget used up before page ${p}`);
        break;
      }
      const timeoutMs = Math.min(pageTimeoutMs, left);
      try {
        out.set(p, await ocrOnePage(dir, p, dpi, timeoutMs, env));
      } catch (err) {
        errors.push(
          `page ${p}: ${err instanceof Error ? err.message : String(err)}`,
        );
        // A timeout means the next page would most likely time out too.
        if (/timed out/.test(String((err as Error).message))) break;
      }
    }
    if (out.size === 0 && errors.length > 0) throw new Error(errors.join("; "));
    if (errors.length > 0) console.warn(`[ocr] partial: ${errors.join("; ")}`);
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function ocrOnePage(
  dir: string,
  p: number,
  dpi: number,
  timeoutMs: number,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const base = `p${p}`;
  try {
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
      { cwd: dir, timeout: timeoutMs, windowsHide: true, env },
    );
  } catch (err) {
    throw new Error(describeExecError("pdftoppm", err));
  }
  try {
    const { stdout } = await execFileP(
      "tesseract",
      [`${base}.png`, "stdout", "-l", "eng", "--oem", "1"],
      {
        cwd: dir,
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        env,
      },
    );
    return stdout;
  } catch (err) {
    throw new Error(describeExecError("tesseract", err));
  }
}
