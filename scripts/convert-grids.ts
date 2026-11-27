/**
 * Converts the original commission grids (data/reference/raters/) into rules/<insurer>.json.
 *   npm run convert-grids
 * Deterministic: re-running on unchanged grids reproduces the committed files byte for byte
 * (checked by tests/rules.test.ts). Fails loudly when a grid's layout changes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { convertAll } from "@/lib/grids/convert";

async function main() {
  const root = process.cwd();
  const rules = await convertAll(path.join(root, "data", "reference"));
  mkdirSync(path.join(root, "rules"), { recursive: true });
  for (const [name, r] of Object.entries(rules)) {
    const file = path.join(root, "rules", `${name}.json`);
    writeFileSync(file, JSON.stringify(r, null, 1) + "\n");
    console.log(
      `rules/${name}.json  ← ${r.source.file}  (sha256 ${r.source.sha256.slice(0, 12)}…)`,
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
