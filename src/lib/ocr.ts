import { execFile } from "node:child_process";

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
