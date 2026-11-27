import { readFileSync } from "node:fs";
import path from "node:path";
import { convertDigit } from "@/lib/grids/convert/digit";
import { convertHdfc } from "@/lib/grids/convert/hdfc";
import { convertReliance } from "@/lib/grids/convert/reliance";
import { convertTata } from "@/lib/grids/convert/tata";
import type { RuleFileBase } from "@/lib/grids/types";

/** One converter per original grid file. Output file names are `rules/<name>.json`. */
export const CONVERTERS: {
  name: string;
  convert: (bytes: Uint8Array) => Promise<RuleFileBase>;
  file: string;
}[] = [
  {
    name: "hdfc-ergo",
    convert: convertHdfc,
    file: "raters/hdfc-ergo/feb-2025/Pvt Car New Grid Eff 1st Feb'25 (HDFC ergo) 1.pdf",
  },
  {
    name: "go-digit",
    convert: convertDigit,
    file: "raters/godigit/march-2026/Large Insurance Brokers Mar'26 - Shared.xlsx",
  },
  {
    name: "reliance",
    convert: convertReliance,
    file: "raters/reliance-indusind/feb-2026/Reliance Broking Premier  FEB 26 Grid.xlsx",
  },
  {
    name: "tata-aig",
    convert: convertTata,
    file: "raters/tata-aig/march-2026/Tata AIG Standard Grid_Communication_Mar'26_F_v2_0212.xlsx",
  },
];

/** Converts every grid and checks each source file's SHA-256 against data/reference/MANIFEST.json. */
export async function convertAll(
  referenceDir: string,
): Promise<Record<string, RuleFileBase>> {
  const manifest = JSON.parse(
    readFileSync(path.join(referenceDir, "MANIFEST.json"), "utf8"),
  ) as {
    files: { path: string; sha256: string }[];
  };
  const out: Record<string, RuleFileBase> = {};
  for (const c of CONVERTERS) {
    const bytes = new Uint8Array(readFileSync(path.join(referenceDir, c.file)));
    const rules = await c.convert(bytes);
    const expected = manifest.files.find((f) => f.path === c.file)?.sha256;
    if (!expected) throw new Error(`${c.file} is not listed in MANIFEST.json`);
    if (rules.source.sha256 !== expected) {
      throw new Error(
        `${c.file}: SHA-256 ${rules.source.sha256} does not match MANIFEST.json (${expected})`,
      );
    }
    out[c.name] = rules;
  }
  return out;
}
