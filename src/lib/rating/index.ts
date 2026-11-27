import digitJson from "../../../rules/go-digit.json";
import hdfcJson from "../../../rules/hdfc-ergo.json";
import relianceJson from "../../../rules/reliance.json";
import tataJson from "../../../rules/tata-aig.json";
import type {
  DigitRules,
  HdfcRules,
  RelianceRules,
  RuleFileBase,
  TataRules,
} from "@/lib/grids/types";
import { FIELD_LABELS } from "@/lib/extract/fields";
import { INSURERS } from "@/lib/reference/insurers";
import {
  notApplicable,
  pct,
  type Applicability,
  type Draft,
  type Leg,
  type Penalty,
  type RatingInput,
  type ResolverOutput,
} from "@/lib/rating/common";
import { resolveDigit } from "@/lib/rating/digit";
import { resolveHdfc } from "@/lib/rating/hdfc";
import { resolveReliance } from "@/lib/rating/reliance";
import { resolveTata } from "@/lib/rating/tata";
import type { AnalysisResult, ComponentResult, ResultState } from "@/lib/types";

/** Bumped when resolver logic or rule files change; stored on every run (`run.meta.rulesVersion`). */
export const RULES_VERSION = "2026-11-27.1";

interface Grid {
  ruleFile: string;
  rules: RuleFileBase;
  resolve: (input: RatingInput, app: Applicability) => ResolverOutput;
}

const HDFC = hdfcJson as unknown as HdfcRules;
const DIGIT = digitJson as unknown as DigitRules;
const RELIANCE = relianceJson as unknown as RelianceRules;
const TATA = tataJson as unknown as TataRules;

/** Insurer id → its converted grid and resolver. Adding an insurer = a rule file + a resolver here. */
const GRIDS: Record<string, Grid> = {
  HDFC_ERGO: {
    ruleFile: "rules/hdfc-ergo.json",
    rules: HDFC,
    resolve: (i, a) => resolveHdfc(i, a, HDFC),
  },
  GO_DIGIT: {
    ruleFile: "rules/go-digit.json",
    rules: DIGIT,
    resolve: (i, a) => resolveDigit(i, a, DIGIT),
  },
  RELIANCE: {
    ruleFile: "rules/reliance.json",
    rules: RELIANCE,
    resolve: (i, a) => resolveReliance(i, a, RELIANCE),
  },
  TATA_AIG: {
    ruleFile: "rules/tata-aig.json",
    rules: TATA,
    resolve: (i, a) => resolveTata(i, a, TATA),
  },
};

export interface RatingOutcome {
  components: { OD: ComponentResult; TP: ComponentResult };
  overallState: ResultState;
  steps: Draft[];
  warnings: string[];
  insurerGrid: AnalysisResult["insurerGrid"];
  confidence: NonNullable<AnalysisResult["confidence"]>;
  clarifications: string[];
  clarify: string[];
  explanation: string;
}

/**
 * Facts → OD and TP commission. Pure and deterministic: no LLM, no I/O (rule files are bundled).
 * Order: route to the insurer's grid → applicability from the policy type → scope (vehicle class)
 * → the insurer's resolver (mappings, declines, exceptions, rate cell) → state, confidence, explanation.
 */
export function rate(input: RatingInput): RatingOutcome {
  const { n, facts } = input;
  const steps: Draft[] = [];
  const t = n.policyType;
  const app: Applicability = {
    OD: t === "COMPREHENSIVE" || t === "SAOD",
    TP: t === "COMPREHENSIVE" || t === "SATP",
  };

  const finish = (
    r: Omit<ResolverOutput, "steps"> & { steps?: Draft[] },
    grid: Grid | null,
  ) =>
    assemble(input, app, { ...r, steps: [...steps, ...(r.steps ?? [])] }, grid);
  const both = (leg: Leg, extraSteps: Draft[] = []) =>
    finish(
      {
        OD: t && !app.OD ? notApplicable("OD") : leg,
        TP: t && !app.TP ? notApplicable("TP") : leg,
        steps: extraSteps,
        warnings: [],
        penalties: [],
        usedFacts: {
          OD: ["insurer", "policyType"],
          TP: ["insurer", "policyType"],
        },
      },
      null,
    );

  // 0. is this a motor policy at all? (no insurer, no policy type and no registration number found)
  if (
    !facts.insurer?.raw &&
    !t &&
    !n.registrationNumber &&
    !facts.policyType?.raw
  ) {
    const leg: Leg = {
      state: "unsupported",
      reason:
        "This document does not look like a motor insurance policy: no insurer, policy type or vehicle registration number was found in it.",
      citations: [],
    };
    steps.push({ kind: "stop", description: leg.reason, citations: [] });
    return both(leg);
  }

  // 1. route
  const grid = n.insurerId ? GRIDS[n.insurerId] : undefined;
  if (!grid) {
    const printed = facts.insurer?.raw;
    const name = INSURERS.find((i) => i.id === n.insurerId)?.name ?? printed;
    if (!printed) {
      return both({
        state: "ambiguous",
        reason: "The insurer could not be read from the policy.",
        citations: [],
        candidates: [],
        question: "Which insurer issued this policy?",
      });
    }
    const leg: Leg = {
      state: "unsupported",
      reason: `No commission grid is supplied for ${name}${n.insurerId ? "" : " (insurer not recognised)"}. Grids are available for ${Object.values(
        GRIDS,
      )
        .map((g) => g.rules.insurerName)
        .join(", ")}.`,
      citations: facts.insurer?.citation ? [facts.insurer.citation] : [],
    };
    steps.push({
      kind: "route",
      description: leg.reason,
      citations: leg.citations,
    });
    return both(leg);
  }
  steps.push({
    kind: "route",
    description: `Insurer ${grid.rules.insurerName} → ${grid.ruleFile}, converted from ${grid.rules.source.file} (SHA-256 ${grid.rules.source.sha256.slice(0, 12)}…).`,
    citations: facts.insurer?.citation ? [facts.insurer.citation] : [],
  });

  // 2. applicability
  if (!t) {
    return both({
      state: "ambiguous",
      reason:
        "The policy type (comprehensive, stand-alone TP or stand-alone OD) could not be determined.",
      citations: facts.policyType?.citation ? [facts.policyType.citation] : [],
      candidates: [],
      question:
        "Is this a comprehensive (package), stand-alone TP or stand-alone OD policy?",
      clarify: ["policyType"],
    });
  }
  steps.push({
    kind: "route",
    description: `Applicability: OD ${app.OD ? "applies" : "not applicable"}, TP ${app.TP ? "applies" : "not applicable"} (${t === "COMPREHENSIVE" ? "comprehensive policy" : t === "SATP" ? "stand-alone TP policy" : "stand-alone OD policy"}).`,
    citations: facts.policyType?.citation ? [facts.policyType.citation] : [],
  });

  // 3. scope: every supplied grid section used here is for private cars
  const penalties: Penalty[] = [];
  const warnings: string[] = [];
  if (n.vehicleClass && n.vehicleClass !== "PRIVATE_CAR") {
    const leg: Leg = {
      state: "unsupported",
      reason: `The ${grid.rules.insurerName} grid used here covers private cars only (${grid.rules.scope.notes}); this policy is for a ${n.vehicleClass.toLowerCase().replace("_", " ")}.`,
      citations: facts.vehicleClass?.citation
        ? [facts.vehicleClass.citation]
        : [],
    };
    return both(leg);
  }
  if (!n.vehicleClass) {
    warnings.push(
      "The vehicle class is not stated on the policy; it was rated as a private car.",
    );
    penalties.push({
      factor: 0.9,
      reason: "vehicle class not stated (rated as a private car)",
    });
  }

  // 4. the insurer's own lookup
  const r = grid.resolve(input, app);
  return finish(
    {
      ...r,
      warnings: [...warnings, ...r.warnings],
      penalties: [...penalties, ...r.penalties],
    },
    grid,
  );
}

function assemble(
  input: RatingInput,
  app: Applicability,
  r: ResolverOutput,
  grid: Grid | null,
): RatingOutcome {
  const { facts } = input;
  const decision: Record<"OD" | "TP", { score: number; reasons: string[] }> = {
    OD: { score: 1, reasons: [] },
    TP: { score: 1, reasons: [] },
  };

  for (const c of ["OD", "TP"] as const) {
    const used = [...new Set(r.usedFacts[c])]
      .map((k) => ({ k, f: facts[k] }))
      .filter((x) => x.f && x.f.value != null);
    let score = used.length ? Math.min(...used.map((x) => x.f.confidence)) : 1;
    const reasons: string[] = [];
    const weakest = used.reduce<(typeof used)[number] | null>(
      (w, x) => (!w || x.f.confidence < w.f.confidence ? x : w),
      null,
    );
    if (weakest && weakest.f.confidence < 0.9)
      reasons.push(
        `lowest extraction confidence ${weakest.f.confidence} (${FIELD_LABELS[weakest.k] ?? weakest.k})`,
      );
    const unverified = used.filter(
      (x) =>
        x.f.source === "extracted" &&
        x.f.citation?.kind === "policy" &&
        !x.f.citation.quoteVerified,
    );
    if (unverified.length) {
      score *= 0.7;
      reasons.push(
        `${unverified.length} quote(s) not verified against the page text (${unverified.map((x) => FIELD_LABELS[x.k] ?? x.k).join(", ")})`,
      );
    }
    for (const p of r.penalties.filter(
      (p) => !p.component || p.component === c,
    )) {
      score *= p.factor;
      reasons.push(p.reason);
    }
    decision[c] = { score: Math.round(score * 100) / 100, reasons };
  }

  const toComponent = (c: "OD" | "TP", leg: Leg): ComponentResult => {
    const base = {
      component: c,
      candidates: undefined as ComponentResult["candidates"],
    };
    switch (leg.state) {
      case "not_applicable":
        return {
          ...base,
          applicability: "not_applicable",
          state: "unsupported",
          ratePercent: null,
          rateCitation: null,
          reason: leg.reason,
          confidence: 0,
        };
      case "resolved":
        return {
          ...base,
          applicability: "applicable",
          state: "resolved",
          ratePercent: leg.ratePercent,
          rateCitation: leg.citation,
          reason: leg.summary,
          confidence: decision[c].score,
          ...(leg.basis ? { basis: leg.basis } : {}),
          ...(leg.alternatives?.length ? { candidates: leg.alternatives } : {}),
        };
      default:
        return {
          ...base,
          applicability: app[c] ? "applicable" : "unknown",
          state: leg.state,
          ratePercent: null,
          rateCitation: null,
          reason: leg.reason,
          confidence: 0,
          ...(leg.candidates?.length ? { candidates: leg.candidates } : {}),
          ...(leg.question ? { question: leg.question } : {}),
          ...(leg.clarify?.length ? { clarify: leg.clarify } : {}),
        };
    }
  };
  const components = {
    OD: toComponent("OD", r.OD),
    TP: toComponent("TP", r.TP),
  };

  // Overall state (decision Q1): ambiguous if any applicable component is ambiguous; otherwise resolved
  // if at least one applicable component is resolved; otherwise unsupported.
  const applicable = (["OD", "TP"] as const).filter(
    (c) => components[c].applicability !== "not_applicable",
  );
  const states = applicable.map((c) => components[c].state);
  const overallState: ResultState = states.includes("ambiguous")
    ? "ambiguous"
    : states.includes("resolved")
      ? "resolved"
      : "unsupported";

  const warnings = [...r.warnings];
  if (overallState === "resolved") {
    for (const c of applicable)
      if (components[c].state !== "resolved")
        warnings.push(
          `${c} is ${components[c].state}: ${components[c].reason}`,
        );
  }
  const scored = applicable.map((c) => decision[c]);
  const score = scored.length ? Math.min(...scored.map((d) => d.score)) : 0;
  // Explain the weakest applicable component (it sets the overall score).
  const weakest = scored.reduce<(typeof scored)[number] | null>(
    (w, x) => (!w || x.score < w.score ? x : w),
    null,
  );
  const reasons = weakest?.reasons ?? [];
  const confidence = {
    level: (score >= 0.8 ? "high" : score >= 0.5 ? "medium" : "low") as
      "high" | "medium" | "low",
    score,
    reasons: reasons.length
      ? reasons
      : ["all facts read with high confidence and verified quotes"],
  };

  const clarifications = [
    ...new Set(
      applicable
        .map((c) => components[c].question)
        .filter((q): q is string => Boolean(q)),
    ),
  ];
  const describe = (c: "OD" | "TP") => {
    const x = components[c];
    if (x.applicability === "not_applicable") return `${c}: not applicable.`;
    if (x.state === "resolved")
      return `${c}: ${pct(x.ratePercent!)}${x.basis ? ` (on ${x.basis})` : ""} — ${x.reason}.${x.candidates?.length ? ` Alternatives if the inferred fact is wrong: ${x.candidates.map((a) => `${pct(a.ratePercent)} (${a.label})`).join("; ")}.` : ""}`;
    return `${c}: ${x.state} — ${x.reason}`;
  };
  const explanation = [
    describe("OD"),
    describe("TP"),
    `Overall: ${overallState}; confidence ${confidence.level} (${confidence.score}).`,
  ].join(" ");

  return {
    components,
    overallState,
    steps: r.steps,
    warnings,
    insurerGrid: grid
      ? {
          insurerId: grid.rules.insurerId,
          ruleFile: grid.ruleFile,
          sourceFile: grid.rules.source.file,
          sha256: grid.rules.source.sha256,
        }
      : null,
    confidence,
    clarifications,
    clarify: [
      ...new Set(applicable.flatMap((c) => components[c].clarify ?? [])),
    ],
    explanation,
  };
}
