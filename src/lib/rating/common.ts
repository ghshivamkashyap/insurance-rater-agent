import type { NormalizedFacts } from "@/lib/extract/normalize";
import type { Band, CellRef, RuleFileBase } from "@/lib/grids/types";
import type { AnswerKey, Choices } from "@/lib/rating/answers";
import type { Citation, Fact, TraceStep } from "@/lib/types";

/**
 * Shared building blocks for the per-insurer resolvers. Everything here is pure: same facts + same
 * rule file → same result, no LLM, no I/O.
 */

export type Draft = Omit<TraceStep, "n">;

export interface RatingInput {
  n: NormalizedFacts;
  facts: Record<string, Fact>;
  /** Grid-specific choices supplied by a reviewer (see answers.ts). */
  choices?: Choices;
}

export interface Candidate {
  ratePercent: number;
  citation: Citation;
  label: string;
}

/** A resolver's decision for one component (OD or TP). */
export type Leg =
  | {
      state: "resolved";
      ratePercent: number;
      citation: Citation;
      summary: string;
      basis?: string;
      /** Alternatives when an inferred fact decided between different rates. */
      alternatives?: Candidate[];
    }
  | {
      state: "unsupported";
      reason: string;
      citations: Citation[];
      candidates?: Candidate[];
      question?: string;
      clarify?: AnswerKey[];
    }
  | {
      state: "ambiguous";
      reason: string;
      citations: Citation[];
      candidates: Candidate[];
      question: string;
      /** Answers that would let the lookup finish. */
      clarify?: AnswerKey[];
    }
  | { state: "not_applicable"; reason: string };

export interface Penalty {
  factor: number;
  reason: string;
  component?: "OD" | "TP";
}

export interface ResolverOutput {
  OD: Leg;
  TP: Leg;
  steps: Draft[];
  warnings: string[];
  penalties: Penalty[];
  /** Fact keys each component's lookup depended on (confidence = their minimum). */
  usedFacts: { OD: string[]; TP: string[] };
}

export interface Applicability {
  OD: boolean;
  TP: boolean;
}

// ---------------------------------------------------------------- citations

export function xlsx(
  rules: RuleFileBase,
  ref: CellRef,
  value?: string | number,
): Citation {
  return {
    kind: "grid_xlsx",
    file: rules.source.file,
    sheet: ref.sheet,
    cell: ref.cell,
    ...(value !== undefined ? { value: String(value) } : {}),
  };
}

export function pdfRow(
  rules: RuleFileBase,
  page: number,
  row: string,
  column?: string,
  value?: string,
): Citation {
  return {
    kind: "grid_pdf",
    file: rules.source.file,
    page,
    row,
    ...(column ? { column } : {}),
    ...(value ? { value } : {}),
  };
}

export function note(
  rules: RuleFileBase,
  where: Partial<CellRef> & { page?: number },
  text: string,
): Citation {
  return { kind: "rule_note", file: rules.source.file, ...where, text };
}

/** The policy citation of a fact, if it has one. */
export function factCite(input: RatingInput, key: string): Citation[] {
  const c = input.facts[key]?.citation;
  return c ? [c] : [];
}

// ---------------------------------------------------------------- facts

/**
 * A fact's value only when it can be relied on: present and not "uncertain". Missing and uncertain
 * facts both return null — the resolvers then either show that the fact does not matter or stop.
 */
export function usable<K extends keyof NormalizedFacts>(
  input: RatingInput,
  key: K,
  factKey: string,
): NormalizedFacts[K] | null {
  const v = input.n[key];
  if (v == null) return null;
  if (input.facts[factKey]?.status === "uncertain") return null;
  return v;
}

export const isUncertain = (input: RatingInput, factKey: string) =>
  input.facts[factKey]?.status === "uncertain";

// ---------------------------------------------------------------- numbers

export function inBand(v: number, b: Band): boolean {
  if (b.min != null && (b.minInclusive ? v < b.min : v <= b.min)) return false;
  if (b.max != null && (b.maxInclusive ? v > b.max : v >= b.max)) return false;
  return true;
}

export const pct = (n: number) => `${Number(n.toFixed(3))}%`;
export const fractionToPercent = (f: number) =>
  Math.round(f * 100 * 1000) / 1000;
export const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function distinctRates<T extends { ratePercent: number }>(
  xs: T[],
): number[] {
  return [...new Set(xs.map((x) => x.ratePercent))].sort((a, b) => a - b);
}

/** Applies to a policy start date: is it inside the grid's stated window? */
export function outsideValidity(
  rules: RuleFileBase,
  start: string | null,
): string | null {
  if (!start) return null;
  const { from, to } = rules.validity;
  if (from && start < from)
    return `the policy starts ${start}, before the grid's validity (${rules.validity.text})`;
  if (to && start > to)
    return `the policy starts ${start}, after the grid's stated period (${rules.validity.text})`;
  return null;
}

// ---------------------------------------------------------------- deciding between possibilities

/** One concrete way the lookup could go, given the values the unknown facts might take. */
export interface Option {
  ratePercent: number;
  citation: Citation;
  label: string;
  /** Value of each uncertain dimension in this option, e.g. { fuel: "PETROL" }. */
  dims: Record<string, string>;
}

export interface UnknownDim {
  dim: string;
  /** Plain-language name for the trace, e.g. "the fuel type". */
  name: string;
  question: string;
  /** The reviewer answer that settles this dimension, if there is one. */
  answer?: AnswerKey;
  inferred?: { value: string; basis: string };
}

const uniqueByRate = (opts: Option[]): Candidate[] => {
  const seen = new Map<number, Candidate>();
  for (const o of opts)
    if (!seen.has(o.ratePercent))
      seen.set(o.ratePercent, {
        ratePercent: o.ratePercent,
        citation: o.citation,
        label: o.label,
      });
  return [...seen.values()].sort((a, b) => a.ratePercent - b.ratePercent);
};

/**
 * Chooses a rate from every possibility left open by unknown facts:
 *  - all possibilities give the same rate → resolved; the unknown facts did not matter (said in the trace);
 *  - they differ, but an inferred value (e.g. fuel from the model) narrows them to one rate → resolved,
 *    with a confidence penalty and the alternatives listed;
 *  - otherwise → ambiguous, listing every candidate rate and asking for the missing fact(s).
 * Returns null when there are no possibilities at all (the caller explains why: unsupported).
 */
export function decide(
  options: Option[],
  unknown: UnknownDim[],
  ctx: {
    steps: Draft[];
    penalties: Penalty[];
    component: "OD" | "TP";
    summary: (o: Option) => string;
    basis?: string;
    citations?: Citation[];
  },
): Leg | null {
  if (options.length === 0) return null;
  const rates = distinctRates(options);
  const varying = unknown.filter(
    (u) => new Set(options.map((o) => o.dims[u.dim])).size > 1,
  );

  if (rates.length === 1) {
    for (const u of varying) {
      ctx.steps.push({
        kind: "match",
        description: `${cap(u.name)} is not known, but every possibility gives the same rate (${pct(rates[0])}), so it does not affect the result.`,
        citations: [],
      });
    }
    return {
      state: "resolved",
      ratePercent: rates[0],
      citation: options[0].citation,
      summary: ctx.summary(options[0]),
      basis: ctx.basis,
    };
  }

  // Narrow by inferred values (only for dimensions that actually change the rate).
  let narrowed = options;
  const used: UnknownDim[] = [];
  for (const u of varying) {
    if (!u.inferred) continue;
    const next = narrowed.filter((o) => o.dims[u.dim] === u.inferred!.value);
    if (next.length > 0) {
      narrowed = next;
      used.push(u);
    }
  }
  const narrowedRates = distinctRates(narrowed);
  if (used.length > 0 && narrowedRates.length === 1) {
    for (const u of used) {
      ctx.steps.push({
        kind: "normalize",
        description: `${cap(u.name)} is not printed and changes the rate, so it was inferred as ${u.inferred!.value.toLowerCase()} because ${u.inferred!.basis}. This is an inference, not a printed fact — confidence is lowered and the alternative is listed.`,
        citations: [],
      });
      ctx.penalties.push({
        factor: 0.8,
        reason: `${u.name} inferred (${u.inferred!.value.toLowerCase()}), not printed`,
        component: ctx.component,
      });
    }
    const alternatives = uniqueByRate(
      options.filter((o) => o.ratePercent !== narrowedRates[0]),
    );
    return {
      state: "resolved",
      ratePercent: narrowedRates[0],
      citation: narrowed[0].citation,
      summary: ctx.summary(narrowed[0]),
      basis: ctx.basis,
      alternatives,
    };
  }

  const candidates = uniqueByRate(options);
  const names = varying.map((u) => u.name);
  return {
    state: "ambiguous",
    reason: `The rate depends on ${names.join(" and ")}, which ${names.length > 1 ? "are" : "is"} not known from the policy: possible rates ${candidates.map((c) => `${pct(c.ratePercent)} (${c.label})`).join(", ")}.`,
    citations: [...(ctx.citations ?? []), ...candidates.map((c) => c.citation)],
    candidates,
    question: varying.map((u) => u.question).join(" "),
    clarify: varying
      .map((u) => u.answer)
      .filter((a): a is AnswerKey => Boolean(a)),
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A resolved 0% from a grid cell means "no payout / declined" → unsupported, keeping the cell as evidence. */
export function zeroIsNoPayout(leg: Leg | null): Leg | null {
  if (leg?.state === "resolved" && leg.ratePercent === 0) {
    return {
      state: "unsupported",
      reason: `The grid's rate for this combination is 0% — no payout (declined).`,
      citations: [leg.citation],
    };
  }
  return leg;
}

export const notApplicable = (component: "OD" | "TP"): Leg => ({
  state: "not_applicable",
  reason:
    component === "OD"
      ? "Not applicable: stand-alone third-party policy (no own-damage cover)."
      : "Not applicable: stand-alone own-damage policy (no third-party cover).",
});
