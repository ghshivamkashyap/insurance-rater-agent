/**
 * Live extraction check: runs the real Gemini extraction on the four sample policies, records the raw
 * replies in tests/fixtures/extraction/<sample>.json and compares the normalised facts with the
 * hand-transcribed expected facts.
 *
 *   npx tsx scripts/extract-samples.ts [--model gemini-3.5-flash-lite] [--fallback gemini-3.5-flash,gemini-3.8-flash]
 *                                      [--thinking LOW|MINIMAL|MEDIUM|HIGH|default] [--only digit,tata] [--no-save]
 *
 * Reads GEMINI_API_KEY from .env.local. Sends the (synthetic, de-identified) sample PDFs to Google.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { extractPolicyFacts } from "@/lib/extract";
import {
  GeminiExtractor,
  ServiceBusyError,
  type LlmAttempt,
} from "@/lib/extract/gemini";
import { normalizeFacts, type NormalizedFacts } from "@/lib/extract/normalize";
import { PROMPT_VERSION } from "@/lib/extract/prompt";
import { expectedAsRaw, samplePolicy, type SampleName } from "../tests/helpers";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^\w+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
if (!env.GEMINI_API_KEY)
  throw new Error("GEMINI_API_KEY missing in .env.local");

const model = arg("model") || env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const fallback = (
  arg("fallback") ||
  env.GEMINI_FALLBACK_MODELS ||
  "gemini-3.8-flash"
)
  .split(",")
  .filter(Boolean);
const thinking = (arg("thinking") ?? "LOW") as "LOW";
const only = arg("only")?.split(",");
const save = !process.argv.includes("--no-save");

const SAMPLES: SampleName[] = [
  "pvt-car-comprehensive-hdfc-ergo",
  "pvt-car-satp-go-digit",
  "pvt-car-comprehensive-reliance",
  "pvt-car-satp-tata-aig",
];
/** Facts compared; the first group decides the brokerage lookup. */
const KEY_FACTS: (keyof NormalizedFacts)[] = [
  "insurerId",
  "policyType",
  "rtoCode",
  "state",
  "fuel",
  "cc",
  "ncbPercent",
  "odPremium",
  "businessType",
  "coverGapDays",
  "vehicleAgeYears",
];
const OTHER_FACTS: (keyof NormalizedFacts)[] = [
  "previousInsurerId",
  "vehicleClass",
  "make",
  "model",
  "variant",
  "manufactureYear",
  "registrationYear",
  "previousNcbPercent",
  "policyStartDate",
  "policyEndDate",
  "previousPolicyEndDate",
  "previousPolicyType",
  "tpPremium",
  "netPremium",
  "gst",
  "totalPremium",
  "paOwnerDriverOpted",
];

const same = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string"
    ? a.toLowerCase().replace(/\s+/g, " ").trim() ===
      b.toLowerCase().replace(/\s+/g, " ").trim()
    : JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const rows: string[] = [];
  for (const s of SAMPLES.filter(
    (x) => !only || only.some((o) => x.includes(o)),
  )) {
    const llm = new GeminiExtractor({
      apiKey: env.GEMINI_API_KEY,
      models: [model, ...fallback],
      thinkingLevel: thinking,
    });
    const t0 = Date.now();
    process.stdout.write(`${s} … `);
    try {
      const out = await extractPolicyFacts(Buffer.from(samplePolicy(s)), {
        llm,
        ocr: null,
      });
      const secs = ((Date.now() - t0) / 1000).toFixed(0);
      const expected = normalizeFacts(expectedAsRaw(s), {}).normalized;
      const diff = (keys: (keyof NormalizedFacts)[]) =>
        keys
          .filter((k) => !same(out.normalized[k], expected[k]))
          .map(
            (k) =>
              `${k}: got ${JSON.stringify(out.normalized[k])}, expected ${JSON.stringify(expected[k])}`,
          );
      const keyDiff = diff(KEY_FACTS);
      const otherDiff = diff(OTHER_FACTS);
      console.log(
        `${out.summary.model} ${secs}s — key facts ${KEY_FACTS.length - keyDiff.length}/${KEY_FACTS.length}, other ${OTHER_FACTS.length - otherDiff.length}/${OTHER_FACTS.length}`,
      );
      for (const d of [
        ...keyDiff.map((d) => `  ✗ KEY ${d}`),
        ...otherDiff.map((d) => `  · ${d}`),
      ])
        console.log(d);
      rows.push(
        `| ${s} | ${out.summary.model} | ${secs}s | ${out.summary.attempts.length} | ${KEY_FACTS.length - keyDiff.length}/${KEY_FACTS.length} | ${OTHER_FACTS.length - otherDiff.length}/${OTHER_FACTS.length} |`,
      );
      if (save) {
        const dir = path.join("tests", "fixtures", "extraction");
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          path.join(dir, `${s}.json`),
          JSON.stringify(
            {
              recordedAt: new Date().toISOString(),
              model: out.summary.model,
              thinkingLevel: thinking,
              promptVersion: PROMPT_VERSION,
              durationMs: Date.now() - t0,
              attempts: out.summary.attempts,
              raw: out.raw,
            },
            null,
            2,
          ) + "\n",
        );
      }
    } catch (err) {
      const secs = ((Date.now() - t0) / 1000).toFixed(0);
      const busy = err instanceof ServiceBusyError;
      console.log(
        `${busy ? "BUSY" : "ERROR"} after ${secs}s: ${(err as Error).message}`,
      );
      for (const a of (err as { attempts?: LlmAttempt[] }).attempts ?? [])
        console.log(
          `  ${a.model} #${a.attempt} ${a.outcome} ${a.status ?? ""} ${(a.ms / 1000).toFixed(0)}s ${a.message ?? ""}`,
        );
      rows.push(
        `| ${s} | — | ${secs}s | — | ${busy ? "service busy" : "error"} | |`,
      );
    }
  }
  console.log(
    `\n| Sample | Model | Time | Calls | Key facts | Other facts |\n|---|---|---|---|---|---|\n${rows.join("\n")}`,
  );
}

void main();
