import { readFileSync } from "node:fs";
import path from "node:path";

export const REPO_ROOT = path.resolve(__dirname, "..");
export const REFERENCE_DIR = path.join(REPO_ROOT, "data", "reference");

export function samplePolicy(
  name:
    | "pvt-car-comprehensive-hdfc-ergo"
    | "pvt-car-satp-go-digit"
    | "pvt-car-comprehensive-reliance"
    | "pvt-car-satp-tata-aig",
): Uint8Array {
  return new Uint8Array(
    readFileSync(path.join(REFERENCE_DIR, "sample-policies", `${name}.pdf`)),
  );
}
