import {
  FIELD_LABELS,
  FIELD_NAMES,
  type ExtractionField,
} from "@/lib/extract/fields";
import {
  daysBetween,
  normalizeFuel,
  normalizePolicyType,
  normalizeVehicleClass,
  parseAmount,
  parseCc,
  parseDate,
  parsePercent,
  parseRegistration,
  parseYear,
  type Fuel,
  type PolicyType,
  type VehicleClass,
} from "@/lib/extract/parse";
import type { RawExtraction, RawField } from "@/lib/extract/schema";
import type { QuoteCheck } from "@/lib/extract/verify";
import { foldName, matchInsurer } from "@/lib/reference/insurers";
import { STATE_BY_CODE } from "@/lib/reference/states";
import type { Citation, Fact, TraceStep } from "@/lib/types";

/** Typed facts the rating engine (M3) works from. null = not known. */
export interface NormalizedFacts {
  insurerId: string | null;
  insurerHasGrid: boolean;
  previousInsurerId: string | null;
  policyType: PolicyType | null;
  vehicleClass: VehicleClass | null;
  make: string | null;
  model: string | null;
  variant: string | null;
  fuel: Fuel | null;
  cc: number | null;
  manufactureYear: number | null;
  registrationDate: string | null;
  registrationYear: number | null;
  registrationNumber: string | null;
  rtoCode: string | null;
  rtoCodeSeries: string | null;
  stateCode: string | null;
  state: string | null;
  rtoLocation: string | null;
  ncbPercent: number | null;
  previousNcbPercent: number | null;
  policyStartDate: string | null;
  policyEndDate: string | null;
  issueDate: string | null;
  previousPolicyStartDate: string | null;
  previousPolicyEndDate: string | null;
  previousPolicyType: PolicyType | null;
  odPremium: number | null;
  tpPremium: number | null;
  netPremium: number | null;
  gst: number | null;
  totalPremium: number | null;
  paOwnerDriverOpted: boolean | null;
  addOnCovers: string[];
  businessType: "NEW" | "RENEWAL" | "ROLLOVER" | null;
  coverGapDays: number | null;
  vehicleAgeYears: number | null;
}

export type TraceDraft = Omit<TraceStep, "n">;

export interface NormalizeOutput {
  normalized: NormalizedFacts;
  facts: Record<string, Fact>;
  steps: TraceDraft[];
  warnings: string[];
}

/** Turns the raw (as-printed) extraction into typed facts, derived facts, trace steps and warnings. Pure. */
export function normalizeFacts(
  raw: RawExtraction,
  checks: Partial<Record<ExtractionField, QuoteCheck>>,
): NormalizeOutput {
  const facts: Record<string, Fact> = {};
  const steps: TraceDraft[] = [];
  const warnings: string[] = [];

  const citation = (f: ExtractionField): Citation | null => {
    const r = raw[f];
    if (r.page == null || !r.quote) return null;
    const c = checks[f];
    return {
      kind: "policy",
      page: c?.verified && c.page ? c.page : r.page,
      quote: r.quote,
      quoteVerified: Boolean(c?.verified),
      ...(c?.verified && c.method ? { verifiedBy: c.method } : {}),
    };
  };

  /** Records an extracted fact. `value` undefined = could not be parsed from the printed text. */
  function put<T>(
    f: ExtractionField,
    value: T | null | undefined,
    opts: { note?: string; statusIfUnparsed?: "uncertain" } = {},
  ) {
    const r: RawField = raw[f];
    const unparsed =
      r.value != null &&
      (value === null || value === undefined) &&
      opts.statusIfUnparsed === "uncertain";
    const c = checks[f];
    const checkNote =
      r.value == null || !c
        ? undefined
        : c.verified
          ? c.note
          : `quote not verified: ${c.note ?? "not found"}`;
    const notes = [r.note, opts.note, checkNote].filter(Boolean).join("; ");
    facts[f] = {
      value: (value ?? null) as unknown,
      raw: r.value,
      status: unparsed ? "uncertain" : r.status,
      confidence: r.confidence,
      citation: citation(f),
      source: "extracted",
      ...(notes ? { note: notes } : {}),
    };
    return (value ?? null) as T | null;
  }

  function derive<T>(
    key: string,
    value: T | null,
    raw: string,
    from: string[],
    confidence: number,
    note?: string,
  ) {
    facts[key] = {
      value: value as unknown,
      raw,
      status: value == null ? "not_found" : "found",
      confidence,
      citation: null,
      source: "derived",
      derivedFrom: from,
      ...(note ? { note } : {}),
    };
  }

  const cites = (...fields: ExtractionField[]) =>
    fields.map(citation).filter((c): c is Citation => c != null);
  const conf = (...fields: ExtractionField[]) =>
    Math.min(...fields.map((f) => raw[f].confidence));
  const step = (
    kind: TraceDraft["kind"],
    description: string,
    citations: Citation[] = [],
    extra: Partial<TraceDraft> = {},
  ) => steps.push({ kind, description, citations, ...extra });

  // ---- extraction summary
  const found = FIELD_NAMES.filter((f) => raw[f].value != null);
  const verified = found.filter((f) => checks[f]?.verified);
  step(
    "extract",
    `Read ${found.length} of ${FIELD_NAMES.length} fields from the policy; ${verified.length} of their quotes were confirmed in the page text.`,
  );

  // ---- insurers
  const insurerRef = matchInsurer(raw.insurer.value);
  put("insurer", insurerRef?.id ?? null, {
    note: insurerRef
      ? undefined
      : raw.insurer.value
        ? "insurer not recognised"
        : undefined,
  });
  if (raw.insurer.value) {
    step(
      "normalize",
      insurerRef
        ? `Insurer "${raw.insurer.value}" → ${insurerRef.name} (${insurerRef.id})${insurerRef.hasGrid ? "" : " — no commission grid supplied for this insurer"}.`
        : `Insurer "${raw.insurer.value}" is not in the insurer list.`,
      cites("insurer"),
    );
  }
  const prevRef = matchInsurer(raw.previousInsurer.value);
  put("previousInsurer", prevRef?.id ?? null, {
    note:
      !prevRef && raw.previousInsurer.value
        ? "insurer not recognised"
        : undefined,
  });

  // ---- policy type / class / vehicle
  const policyType = put(
    "policyType",
    normalizePolicyType(raw.policyType.value),
    { statusIfUnparsed: "uncertain" },
  );
  if (raw.policyType.value) {
    step(
      "normalize",
      policyType
        ? `Policy type "${raw.policyType.value}" → ${describePolicyType(policyType)}.`
        : `Policy type "${raw.policyType.value}" could not be classified as comprehensive, stand-alone TP or stand-alone OD.`,
      cites("policyType"),
    );
  }
  const vehicleClass = normalizeVehicleClass(
    raw.vehicleClass.value,
    raw.policyType.value,
    raw.bodyType.value,
  );
  put("vehicleClass", vehicleClass);
  put("vehicleMake", raw.vehicleMake.value?.trim() ?? null);
  put("vehicleModel", raw.vehicleModel.value?.trim() ?? null);
  put("variant", raw.variant.value?.trim() ?? null);
  put("bodyType", raw.bodyType.value?.trim() ?? null);

  const fuel = put("fuelType", normalizeFuel(raw.fuelType.value), {
    statusIfUnparsed: "uncertain",
  });
  if (!raw.fuelType.value)
    warnings.push("The fuel type is not printed on the policy.");
  const cc = put("cubicCapacity", parseCc(raw.cubicCapacity.value), {
    statusIfUnparsed: "uncertain",
  });

  const mfgYear = put("manufactureYear", parseYear(raw.manufactureYear.value), {
    statusIfUnparsed: "uncertain",
    note:
      raw.manufactureYear.value && parseYear(raw.manufactureYear.value) == null
        ? `"${raw.manufactureYear.value}" is not a valid year`
        : undefined,
  });
  if (raw.manufactureYear.value && mfgYear == null) {
    warnings.push(
      `The manufacture year is printed as "${raw.manufactureYear.value}", which is not a valid year.`,
    );
  }
  const regDate = parseDate(raw.registrationDate.value);
  const regYear = regDate
    ? Number(regDate.slice(0, 4))
    : parseYear(raw.registrationDate.value);
  put(
    "registrationDate",
    regDate ?? (regYear != null ? String(regYear) : null),
    { statusIfUnparsed: "uncertain" },
  );

  // ---- registration → RTO → state
  const reg = parseRegistration(raw.registrationNumber.value);
  put("registrationNumber", reg?.compact ?? null, {
    statusIfUnparsed: "uncertain",
  });
  const state = reg?.stateCode ? (STATE_BY_CODE[reg.stateCode] ?? null) : null;
  derive(
    "rtoCode",
    reg?.rtoCode ?? null,
    reg?.rtoCode
      ? `${reg.stateCode} + district ${reg.district}`
      : "not derivable",
    ["registrationNumber"],
    conf("registrationNumber"),
  );
  if (reg?.rtoCodeSeries) {
    derive(
      "rtoCodeSeries",
      reg.rtoCodeSeries,
      "Delhi code with vehicle-category letter",
      ["registrationNumber"],
      conf("registrationNumber"),
    );
  }
  derive(
    "state",
    state,
    reg?.stateCode ? `state code ${reg.stateCode}` : "not derivable",
    ["registrationNumber"],
    conf("registrationNumber"),
  );
  if (raw.registrationNumber.value) {
    step(
      "normalize",
      reg?.bharatSeries
        ? `Registration "${raw.registrationNumber.value}" is a Bharat (BH) series number — it has no state/RTO, so the RTO location must be used.`
        : reg?.rtoCode
          ? `Registration "${raw.registrationNumber.value}" → RTO code ${reg.rtoCode}${reg.rtoCodeSeries ? ` (also written ${reg.rtoCodeSeries})` : ""}; state code ${reg.stateCode} = ${state ?? "unknown state"}.`
          : `Registration "${raw.registrationNumber.value}" is not in a recognised format.`,
      cites("registrationNumber"),
      { output: { rtoCode: reg?.rtoCode ?? null, state } },
    );
  }
  put("rtoLocation", raw.rtoLocation.value?.trim() ?? null);
  if (state && raw.rtoLocation.value) {
    const loc = raw.rtoLocation.value.toLowerCase();
    const other = Object.values(STATE_BY_CODE).find(
      (s) => s !== state && loc.includes(s.toLowerCase()),
    );
    if (other && !loc.includes(state.toLowerCase())) {
      warnings.push(
        `The RTO location "${raw.rtoLocation.value}" names ${other}, but the registration number is from ${state}.`,
      );
    }
  }

  // ---- NCB, dates, premiums
  const ncb = put("ncbPercent", parsePercent(raw.ncbPercent.value), {
    statusIfUnparsed: "uncertain",
  });
  const prevNcb = put(
    "previousNcbPercent",
    parsePercent(raw.previousNcbPercent.value),
    { statusIfUnparsed: "uncertain" },
  );
  if (
    ncb != null &&
    prevNcb != null &&
    ncb === prevNcb &&
    ncb > 0 &&
    ncb < 50
  ) {
    warnings.push(
      `This policy's NCB (${ncb}%) equals the previous policy's NCB — NCB normally steps up after a claim-free year; check which value belongs to this policy.`,
    );
    facts.ncbPercent.status = "uncertain";
  }
  const start = put("policyStartDate", parseDate(raw.policyStartDate.value), {
    statusIfUnparsed: "uncertain",
  });
  put("policyEndDate", parseDate(raw.policyEndDate.value), {
    statusIfUnparsed: "uncertain",
  });
  put("issueDate", parseDate(raw.issueDate.value), {
    statusIfUnparsed: "uncertain",
  });
  put("previousPolicyStartDate", parseDate(raw.previousPolicyStartDate.value), {
    statusIfUnparsed: "uncertain",
  });
  const prevEnd = put(
    "previousPolicyEndDate",
    parseDate(raw.previousPolicyEndDate.value),
    { statusIfUnparsed: "uncertain" },
  );
  const prevType = put(
    "previousPolicyType",
    normalizePolicyType(raw.previousPolicyType.value),
  );
  const od = put("odPremium", parseAmount(raw.odPremium.value), {
    statusIfUnparsed: "uncertain",
  });
  // Safety net: the model sometimes picks the basic OD line (before the NCB deduction). Premium slabs
  // depend on this figure, so a quote that names the basic premium makes the fact uncertain.
  if (od != null && /\bbasic\b/i.test(raw.odPremium.quote ?? "")) {
    facts.odPremium.status = "uncertain";
    facts.odPremium.note = [
      facts.odPremium.note,
      "the quoted line is the basic OD premium, not the net OD premium after NCB",
    ]
      .filter(Boolean)
      .join("; ");
    warnings.push(
      `The OD premium read (${od}) comes from a "basic" premium line, not the net OD premium after NCB — check it.`,
    );
  }
  const tp = put("tpPremium", parseAmount(raw.tpPremium.value), {
    statusIfUnparsed: "uncertain",
  });
  const net = put("netPremium", parseAmount(raw.netPremium.value), {
    statusIfUnparsed: "uncertain",
  });
  const gst = put("gst", parseAmount(raw.gst.value), {
    statusIfUnparsed: "uncertain",
  });
  const total = put("totalPremium", parseAmount(raw.totalPremium.value), {
    statusIfUnparsed: "uncertain",
  });
  // Owner-driver PA (CPA) — some grids penalise its absence. Only trust a value whose quote is actually
  // about PA cover; models sometimes pick a neighbouring line (e.g. the compulsory deductible).
  const paText = raw.paOwnerDriver.value?.trim() ?? null;
  const paQuoteOk = /\bc?pa\b|personal\s*accident|owner[\s-]*driver/i.test(
    raw.paOwnerDriver.quote ?? "",
  );
  const paOpted =
    paText == null || (raw.paOwnerDriver.quote && !paQuoteOk)
      ? null
      : parseAmount(paText) != null && parseAmount(paText)! > 0;
  put("paOwnerDriver", paOpted, {
    note:
      paText != null && raw.paOwnerDriver.quote && !paQuoteOk
        ? "ignored: the quoted line is not about owner-driver PA cover"
        : undefined,
  });
  if (paText != null && raw.paOwnerDriver.quote && !paQuoteOk)
    facts.paOwnerDriver.status = "uncertain";
  const addOns = (raw.addOnCovers.value ?? "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  put("addOnCovers", addOns);

  // ---- derived: business type (challenge rule: same insurer as current and previous → renewal)
  let businessType: NormalizedFacts["businessType"] = null;
  if (raw.insurer.value && raw.previousInsurer.value) {
    const same =
      insurerRef && prevRef
        ? insurerRef.id === prevRef.id
        : foldName(raw.insurer.value) === foldName(raw.previousInsurer.value);
    businessType = same ? "RENEWAL" : "ROLLOVER";
    derive(
      "businessType",
      businessType,
      same
        ? "same insurer as the previous policy"
        : "different insurer from the previous policy",
      ["insurer", "previousInsurer"],
      conf("insurer", "previousInsurer"),
    );
    step(
      "normalize",
      `Previous insurer "${raw.previousInsurer.value}" ${same ? "is the same as" : "differs from"} the current insurer → business type ${businessType.toLowerCase()} (same insurer = renewal; different insurer = rollover).`,
      cites("insurer", "previousInsurer"),
    );
  } else {
    derive(
      "businessType",
      null,
      "no previous insurer printed",
      ["insurer", "previousInsurer"],
      0,
      "cannot tell new business from a renewal/rollover without previous-policy details",
    );
  }

  // ---- derived: continuity of cover
  let gap: number | null = null;
  if (start && prevEnd) {
    gap = Math.max(0, daysBetween(prevEnd, start) - 1);
    derive(
      "coverGapDays",
      gap,
      `previous cover ended ${prevEnd}, this cover starts ${start}`,
      ["previousPolicyEndDate", "policyStartDate"],
      conf("previousPolicyEndDate", "policyStartDate"),
    );
    step(
      "normalize",
      gap === 0
        ? `Previous cover ended ${prevEnd} and this cover starts ${start} → continuous cover (no gap).`
        : `Previous cover ended ${prevEnd} and this cover starts ${start} → ${gap} day(s) without cover.`,
      cites("previousPolicyEndDate", "policyStartDate"),
    );
    if (gap > 0)
      warnings.push(
        `Cover lapsed for ${gap} day(s) between the previous policy and this one.`,
      );
  } else {
    derive(
      "coverGapDays",
      null,
      "previous-policy end or this policy's start date missing",
      ["previousPolicyEndDate", "policyStartDate"],
      0,
    );
  }

  // ---- derived: vehicle age at policy start
  let age: number | null = null;
  let ageBasis = "";
  if (start) {
    if (mfgYear != null) {
      age = Number(start.slice(0, 4)) - mfgYear;
      ageBasis = `policy start year ${start.slice(0, 4)} − manufacture year ${mfgYear}`;
    } else if (regYear != null) {
      age = Number(start.slice(0, 4)) - regYear;
      ageBasis = `policy start year ${start.slice(0, 4)} − registration year ${regYear} (manufacture year unusable)`;
    }
  }
  derive(
    "vehicleAgeYears",
    age,
    ageBasis || "not derivable",
    mfgYear != null
      ? ["manufactureYear", "policyStartDate"]
      : ["registrationDate", "policyStartDate"],
    age == null ? 0 : conf("policyStartDate"),
  );
  if (age != null)
    step("normalize", `Vehicle age ≈ ${age} year(s) (${ageBasis}).`);

  const normalized: NormalizedFacts = {
    insurerId: insurerRef?.id ?? null,
    insurerHasGrid: Boolean(insurerRef?.hasGrid),
    previousInsurerId: prevRef?.id ?? null,
    policyType,
    vehicleClass,
    make: raw.vehicleMake.value?.trim() ?? null,
    model: raw.vehicleModel.value?.trim() ?? null,
    variant: raw.variant.value?.trim() ?? null,
    fuel,
    cc,
    manufactureYear: mfgYear,
    registrationDate: regDate,
    registrationYear: regYear,
    registrationNumber: reg?.compact ?? null,
    rtoCode: reg?.rtoCode ?? null,
    rtoCodeSeries: reg?.rtoCodeSeries ?? null,
    stateCode: reg?.stateCode ?? null,
    state,
    rtoLocation: raw.rtoLocation.value?.trim() ?? null,
    ncbPercent: ncb,
    previousNcbPercent: prevNcb,
    policyStartDate: start,
    policyEndDate: (facts.policyEndDate.value as string | null) ?? null,
    issueDate: (facts.issueDate.value as string | null) ?? null,
    previousPolicyStartDate:
      (facts.previousPolicyStartDate.value as string | null) ?? null,
    previousPolicyEndDate: prevEnd,
    previousPolicyType: prevType,
    odPremium: od,
    tpPremium: tp,
    netPremium: net,
    gst,
    totalPremium: total,
    paOwnerDriverOpted: paOpted,
    addOnCovers: addOns,
    businessType,
    coverGapDays: gap,
    vehicleAgeYears: age,
  };

  return { normalized, facts, steps, warnings };
}

export function describePolicyType(t: PolicyType): string {
  return t === "COMPREHENSIVE"
    ? "comprehensive / package (OD + TP)"
    : t === "SATP"
      ? "stand-alone third-party (TP only — OD not applicable)"
      : "stand-alone own-damage (OD only — TP not applicable)";
}

export { FIELD_LABELS };
