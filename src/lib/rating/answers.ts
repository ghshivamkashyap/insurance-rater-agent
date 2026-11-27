import { z } from "zod";
import type { NormalizedFacts } from "@/lib/extract/normalize";
import type { Fact } from "@/lib/types";

/**
 * Reviewer answers to the questions an ambiguous / refused result asks. Each answer overrides one
 * fact (recorded with source "user") or makes one grid-specific choice, then the run is re-rated —
 * deterministically, without calling the LLM again.
 */
export const TATA_TYPES = [
  "Compact",
  "Mini",
  "Mid Size",
  "MPV SUV",
  "High End",
  "Ultra High End",
  "Quadricycle",
] as const;

export const AnswersSchema = z
  .object({
    fuel: z.enum(["PETROL", "DIESEL", "CNG", "LPG", "ELECTRIC", "HYBRID"]),
    cc: z.coerce.number().int().min(50).max(10_000),
    odPremium: z.coerce.number().positive(),
    ncbPercent: z.coerce.number().min(0).max(65),
    paOwnerDriver: z.enum(["yes", "no"]),
    rtoLocation: z.string().trim().min(2).max(100),
    manufactureYear: z.coerce.number().int().min(1950).max(2100),
    policyType: z.enum(["COMPREHENSIVE", "SATP", "SAOD"]),
    vehicleClass: z.enum(["PRIVATE_CAR", "TWO_WHEELER", "COMMERCIAL"]),
    businessType: z.enum(["NEW", "RENEWAL", "ROLLOVER"]),
    tataType: z.enum(TATA_TYPES),
    treatLapseAsContinuous: z.preprocess(
      (v) => v === true || v === "true" || v === "yes",
      z.boolean(),
    ),
  })
  .partial()
  .strict();

export type Answers = z.infer<typeof AnswersSchema>;
export type AnswerKey = keyof Answers;

/** Labels for the UI and the trace. */
export const ANSWER_LABELS: Record<AnswerKey, string> = {
  fuel: "Fuel type",
  cc: "Engine capacity (cc)",
  odPremium: "Net OD premium (₹, after NCB)",
  ncbPercent: "NCB % on this policy",
  paOwnerDriver: "Owner-driver PA (CPA) cover included?",
  rtoLocation: "RTO location (city / district)",
  manufactureYear: "Year of manufacture",
  policyType: "Policy type",
  vehicleClass: "Vehicle class",
  businessType: "Business type",
  tataType: "Tata AIG vehicle type",
  treatLapseAsContinuous:
    "Rate the lapsed policy as a continuous renewal/rollover",
};

/** Grid-specific choices the resolvers honour (not facts printed on a policy). */
export interface Choices {
  tataType?: string;
  treatLapseAsContinuous?: boolean;
}

const FACT_KEY: Partial<Record<AnswerKey, string>> = {
  fuel: "fuelType",
  cc: "cubicCapacity",
  odPremium: "odPremium",
  ncbPercent: "ncbPercent",
  paOwnerDriver: "paOwnerDriver",
  rtoLocation: "rtoLocation",
  manufactureYear: "manufactureYear",
  policyType: "policyType",
  vehicleClass: "vehicleClass",
  businessType: "businessType",
};

/** Returns new facts with the answers applied (inputs are not mutated). */
export function applyAnswers(
  n: NormalizedFacts,
  facts: Record<string, Fact>,
  answers: Answers,
): {
  n: NormalizedFacts;
  facts: Record<string, Fact>;
  choices: Choices;
  applied: string[];
} {
  const next: NormalizedFacts = { ...n };
  const nextFacts: Record<string, Fact> = { ...facts };
  const applied: string[] = [];
  const userFact = (key: string, value: unknown, shown: string) => {
    nextFacts[key] = {
      value,
      raw: shown,
      status: "found",
      confidence: 1,
      citation: null,
      source: "user",
      note: `supplied by a reviewer${facts[key]?.raw ? ` (policy printed "${facts[key].raw}")` : ""}`,
    };
  };

  for (const [k, v] of Object.entries(answers) as [AnswerKey, unknown][]) {
    if (v === undefined || k === "tataType" || k === "treatLapseAsContinuous")
      continue;
    const key = FACT_KEY[k]!;
    switch (k) {
      case "fuel":
        next.fuel = v as NormalizedFacts["fuel"];
        break;
      case "cc":
        next.cc = v as number;
        break;
      case "odPremium":
        next.odPremium = v as number;
        break;
      case "ncbPercent":
        next.ncbPercent = v as number;
        break;
      case "paOwnerDriver":
        next.paOwnerDriverOpted = v === "yes";
        break;
      case "rtoLocation":
        next.rtoLocation = v as string;
        break;
      case "manufactureYear":
        next.manufactureYear = v as number;
        if (next.policyStartDate) {
          next.vehicleAgeYears =
            Number(next.policyStartDate.slice(0, 4)) - (v as number);
          userFact(
            "vehicleAgeYears",
            next.vehicleAgeYears,
            `${next.vehicleAgeYears} (from the answered manufacture year)`,
          );
        }
        break;
      case "policyType":
        next.policyType = v as NormalizedFacts["policyType"];
        break;
      case "vehicleClass":
        next.vehicleClass = v as NormalizedFacts["vehicleClass"];
        break;
      case "businessType":
        next.businessType = v as NormalizedFacts["businessType"];
        break;
    }
    userFact(key, k === "paOwnerDriver" ? v === "yes" : v, String(v));
    applied.push(`${ANSWER_LABELS[k]}: ${String(v)}`);
  }

  const choices: Choices = {};
  if (answers.tataType) {
    choices.tataType = answers.tataType;
    applied.push(`${ANSWER_LABELS.tataType}: ${answers.tataType}`);
  }
  if (answers.treatLapseAsContinuous) {
    choices.treatLapseAsContinuous = true;
    applied.push(ANSWER_LABELS.treatLapseAsContinuous);
  }
  return { n: next, facts: nextFacts, choices, applied };
}
