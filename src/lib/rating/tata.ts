import type { CellRef, TataRow, TataRules } from "@/lib/grids/types";
import { inferFuel } from "@/lib/reference/fuel-by-model";
import {
  decide,
  factCite,
  fractionToPercent,
  note,
  notApplicable,
  outsideValidity,
  pct,
  usable,
  xlsx,
  zeroIsNoPayout,
  type Applicability,
  type Draft,
  type Leg,
  type Option,
  type Penalty,
  type RatingInput,
  type ResolverOutput,
  type UnknownDim,
} from "@/lib/rating/common";

/** Lapse longer than this means the policy is not a continuous renewal/rollover (assumption A13, IMT GR 27). */
export const CONTINUITY_MAX_GAP_DAYS = 90;

/**
 * State → Tata AIG cluster columns. The workbook has no RTO → cluster table ("RTO Cluster
 * identification – … RTO mapped on policy"), so this is a judgement table (docs/ASSUMPTIONS.md A21):
 * named city clusters are matched against the RTO location; otherwise the state's remaining
 * cluster(s) apply. Several "rest" clusters (UP1/UP2/UP3, …) mean the cluster is uncertain — the
 * resolver only resolves when they all give the same rate. "ROE" is read as "Rest of East".
 */
const STATE_CLUSTERS: Record<
  string,
  { cities?: Record<string, string[]>; rest: string[] }
> = {
  Delhi: { rest: ["DELHI"] },
  Haryana: { rest: ["HARYANA"] },
  Bihar: { rest: ["BIHAR"] },
  Chhattisgarh: { rest: ["Chhattisgarh"] },
  Chandigarh: { rest: ["CHANDIGARH"] },
  Goa: { rest: ["GOA"] },
  "Himachal Pradesh": { rest: ["Himachal Pradesh"] },
  "Jammu and Kashmir": { rest: ["Jammu & Kashmir"] },
  Jharkhand: { rest: ["JHARKHAND"] },
  Kerala: { rest: ["KERALA"] },
  Uttarakhand: { rest: ["UTTARAKHAND"] },
  "Andhra Pradesh": {
    cities: {
      VIJAYWADA: ["vijayawada", "vijaywada"],
      VISHAKAPATNAM: ["visakhapatnam", "vishakapatnam", "vizag"],
    },
    rest: ["Andra Pradesh"],
  },
  Telangana: {
    cities: { HYDERABAD: ["hyderabad", "secunderabad"] },
    rest: ["Telengana"],
  },
  Gujarat: {
    cities: {
      AHMEDABAD: ["ahmedabad"],
      RAJKOT: ["rajkot"],
      SURAT: ["surat"],
      Vadodara: ["vadodara", "baroda"],
    },
    rest: ["ROGJ"],
  },
  Maharashtra: {
    cities: {
      MUMBAI: ["mumbai", "thane"],
      NAGPUR: ["nagpur"],
      PUNE: ["pune", "pimpri", "chinchwad"],
    },
    rest: ["ROM1", "ROM2", "ROM3", "ROM4"],
  },
  "Tamil Nadu": {
    cities: { CHENNAI: ["chennai"], COIMBATORE: ["coimbatore"] },
    rest: ["ROTN"],
  },
  "West Bengal": {
    cities: { KOLKATA: ["kolkata", "howrah"] },
    rest: ["ROWB", "ROWB2"],
  },
  Odisha: {
    cities: { BHUBANESHWAR: ["bhubaneswar", "bhubaneshwar"] },
    rest: ["ROOD"],
  },
  Karnataka: {
    cities: { BANGALORE: ["bangalore", "bengaluru"] },
    rest: ["KA1", "KA2"],
  },
  "Madhya Pradesh": {
    cities: { INDORE: ["indore"] },
    rest: ["MP1", "MP2", "MP3"],
  },
  Punjab: { rest: ["PB1", "PB2"] },
  Rajasthan: {
    cities: { JAIPUR: ["jaipur"] },
    rest: ["RJ1", "RJ2", "RJ3", "RJ4", "RJ5"],
  },
  "Uttar Pradesh": { rest: ["UP1", "UP2", "UP3"] },
  Assam: { rest: ["ROE"] },
  "Arunachal Pradesh": { rest: ["ROE"] },
  Manipur: { rest: ["ROE"] },
  Meghalaya: { rest: ["ROE"] },
  Mizoram: { rest: ["ROE"] },
  Nagaland: { rest: ["ROE"] },
  Sikkim: { rest: ["ROE"] },
  Tripura: { rest: ["ROE"] },
};

const TATA_FUEL: Record<string, TataRow["fuel"][]> = {
  DIESEL: ["Diesel"],
  CNG: ["CNG"],
  ELECTRIC: ["Electric"],
  PETROL: ["Other Than Diesel"],
  HYBRID: ["Other Than Diesel"],
  LPG: ["CNG", "Other Than Diesel"],
};
const BUSINESS: Record<string, TataRow["business"]> = {
  NEW: "Brand New",
  RENEWAL: "Renewal",
  ROLLOVER: "Rollover",
};

function clusterCandidates(
  input: RatingInput,
  rules: TataRules,
): { names: string[]; why: string } {
  const loc = input.n.rtoLocation ?? "";
  const names = rules.clusters.map((c) => c.name);
  // 1. a cluster named in the RTO location (e.g. "DELHI", "MUMBAI")
  const direct = names.filter((name) =>
    new RegExp(
      `(^|[^a-z])${name.toLowerCase().replace(/[^a-z0-9& ]/g, "")}([^a-z]|$)`,
      "i",
    ).test(loc),
  );
  if (direct.length > 0)
    return {
      names: direct,
      why: `RTO location "${loc}" names cluster ${direct.map((d) => `"${d}"`).join(", ")}`,
    };
  // 2. via the state of registration
  const st = input.n.state ? STATE_CLUSTERS[input.n.state] : undefined;
  if (!st)
    return {
      names: [],
      why: input.n.state
        ? `no cluster column covers ${input.n.state}`
        : "the state of registration is unknown",
    };
  const l = loc.toLowerCase().replace(/[^a-z]/g, "");
  const city = Object.entries(st.cities ?? {}).find(([, aliases]) =>
    aliases.some((a) => l.includes(a.replace(/[^a-z]/g, ""))),
  );
  if (city)
    return {
      names: [city[0]],
      why: `RTO location "${loc}" → city cluster "${city[0]}"`,
    };
  return {
    names: st.rest.filter((r) => names.includes(r)),
    why: `${input.n.state}${loc ? ` (RTO location "${loc}" is not a named city cluster)` : ""} → ${st.rest.length > 1 ? "one of " : ""}${st.rest.map((r) => `"${r}"`).join(", ")}`,
  };
}

export function resolveTata(
  input: RatingInput,
  app: Applicability,
  rules: TataRules,
): ResolverOutput {
  const steps: Draft[] = [];
  const warnings: string[] = [];
  const penalties: Penalty[] = [];
  const { n } = input;
  const used = [
    "insurer",
    "policyType",
    "rtoLocation",
    "registrationNumber",
    "fuelType",
  ];
  const sheet = rules.sheet;
  const basisCite = xlsx(rules, rules.basis.ref, rules.basis.text);
  const out = (OD: Leg, TP: Leg) => ({
    OD,
    TP,
    steps,
    warnings,
    penalties,
    usedFacts: { OD: used, TP: used },
  });

  const section: TataRow["section"] =
    n.policyType === "SATP"
      ? "SATP"
      : n.policyType === "SAOD"
        ? "SAOD"
        : "Package";
  const component: "OD" | "TP" = section === "SATP" ? "TP" : "OD";
  const basis = section === "SATP" ? "net premium" : "OD premium";
  steps.push({
    kind: "route",
    description: `Tata AIG sheet "${sheet}" (${rules.validity.text}); section "${section}" — "${rules.basis.text}". All rows are read, including those hidden by the sheet's saved filter.`,
    citations: [
      xlsx(rules, rules.validity.ref as CellRef, rules.validity.text),
      basisCite,
    ],
  });

  // TP part of a package policy: the grid pays on OD premium only.
  const tpOfPackage: Leg = {
    state: "resolved",
    ratePercent: 0,
    citation: basisCite,
    summary: `"${rules.basis.text}" — the TP part of a package policy earns no payout`,
  };
  const other: Leg =
    section === "Package"
      ? app.TP
        ? tpOfPackage
        : notApplicable("TP")
      : notApplicable(component === "OD" ? "TP" : "OD");
  if (section === "Package" && app.TP)
    steps.push({
      kind: "exception",
      description: `TP: 0% — "${rules.basis.text}" (package payout is on the OD premium only).`,
      citations: [basisCite],
    });

  const expired = outsideValidity(rules, n.policyStartDate);
  if (expired) {
    warnings.push(`Grid period: ${expired}.`);
    penalties.push({
      factor: 0.9,
      reason: "policy date outside the grid's stated period",
    });
  }

  // ---- cluster
  const cc = clusterCandidates(input, rules);
  const guide = xlsx(
    rules,
    rules.guidelines.rtoCluster.ref,
    rules.guidelines.rtoCluster.text,
  );
  if (cc.names.length === 0) {
    const leg: Leg = {
      state: "unsupported",
      reason: `No Tata AIG cluster column covers this location: ${cc.why}.`,
      citations: [
        guide,
        xlsx(rules, { sheet, cell: `M5:${rules.clusters.at(-1)!.col}5` }),
      ],
    };
    return out(
      component === "OD" ? leg : other,
      component === "TP" ? leg : other,
    );
  }
  const cols = cc.names.map((name) =>
    rules.clusters.find((c) => c.name === name)!,
  );
  steps.push({
    kind: "map",
    description: `Cluster: ${cc.why} → column${cols.length > 1 ? "s" : ""} ${cols.map((c) => `${c.col} "${c.name}"`).join(", ")}.`,
    citations: [
      guide,
      ...cols.map((c) => xlsx(rules, { sheet, cell: `${c.col}5` }, c.name)),
      ...factCite(input, "rtoLocation"),
    ],
  });
  if (cc.names.includes("ROE"))
    penalties.push({
      factor: 0.85,
      reason:
        'cluster "ROE" read as "Rest of East" (not defined in the workbook)',
      component,
    });

  // ---- business type, with the continuity check
  used.push("previousInsurer", "previousPolicyEndDate", "policyStartDate");
  const businesses: TataRow["business"][] = n.businessType
    ? [BUSINESS[n.businessType]]
    : ["Brand New", "Renewal", "Rollover"];
  const gapTooLong =
    n.businessType &&
    n.businessType !== "NEW" &&
    n.coverGapDays != null &&
    n.coverGapDays > CONTINUITY_MAX_GAP_DAYS;
  const lapsed = gapTooLong && !input.choices?.treatLapseAsContinuous;
  if (gapTooLong && !lapsed) {
    steps.push({
      kind: "exception",
      description: `Previous cover ended ${n.coverGapDays} days before this policy, but a reviewer confirmed it should be rated as a continuous ${(n.businessType ?? "").toLowerCase()}.`,
      citations: factCite(input, "previousPolicyEndDate"),
    });
    penalties.push({
      factor: 0.9,
      reason: "lapsed policy rated as continuous on a reviewer's answer",
      component,
    });
  }
  if (n.businessType && n.businessType !== "NEW" && n.coverGapDays == null) {
    warnings.push(
      "The previous policy's end date is not known, so continuity of cover could not be checked.",
    );
    penalties.push({
      factor: 0.9,
      reason:
        "continuity of cover not checked (previous policy end date unknown)",
      component,
    });
  }

  // ---- fuel / NCB / add-on
  const fuel = usable(input, "fuel", "fuelType");
  const fuels: TataRow["fuel"][] = fuel
    ? TATA_FUEL[fuel]
    : ["Diesel", "CNG", "Electric", "Other Than Diesel"];
  if (fuel)
    steps.push({
      kind: "map",
      description: `Fuel ${fuel.toLowerCase()} → "${fuels.join('" or "')}" rows.`,
      citations: factCite(input, "fuelType"),
    });
  let ncbs: ("Yes" | "No")[] = ["Yes", "No"];
  let addOns: ("Yes" | "No")[] = ["Yes", "No"];
  if (section !== "SATP") {
    used.push("ncbPercent", "addOnCovers");
    const ncb = usable(input, "ncbPercent", "ncbPercent");
    if (ncb != null) ncbs = [ncb > 0 ? "Yes" : "No"];
    addOns = [n.addOnCovers.length > 0 ? "Yes" : "No"];
    steps.push({
      kind: "map",
      description: `NCB ${ncb == null ? "unknown" : `${ncb}%`} → NCB "${ncbs.join('" or "')}"; add-on covers ${n.addOnCovers.length > 0 ? `(${n.addOnCovers.join(", ")})` : "none read from the policy"} → Add On "${addOns[0]}".`,
      citations: [
        ...factCite(input, "ncbPercent"),
        ...factCite(input, "addOnCovers"),
      ],
    });
  }

  const optionsFor = (bs: TataRow["business"][]): Option[] => {
    const opts: Option[] = [];
    for (const row of rules.rows) {
      if (input.choices?.tataType && row.type !== input.choices.tataType)
        continue;
      if (
        row.section !== section ||
        !bs.includes(row.business) ||
        !fuels.includes(row.fuel)
      )
        continue;
      if (row.ncb !== "All" && !ncbs.includes(row.ncb)) continue;
      if (row.addOn !== "All" && !addOns.includes(row.addOn)) continue;
      for (const col of cols) {
        const v = row.values[rules.clusters.indexOf(col)];
        if (v == null) continue;
        opts.push({
          ratePercent: fractionToPercent(v),
          citation: xlsx(rules, { sheet, cell: `${col.col}${row.row}` }, v),
          label: `${row.type} · ${row.business} · ${row.fuel} · ${row.section}${row.ncb !== "All" ? ` · NCB ${row.ncb}` : ""}${row.addOn !== "All" ? ` · Add On ${row.addOn}` : ""} · ${col.name}`,
          dims: {
            cluster: cols.length > 1 ? col.name : "known",
            type: row.type,
            business: bs.length > 1 ? row.business : "known",
            fuel: fuels.length > 1 ? row.fuel : "known",
            ncb: ncbs.length > 1 ? row.ncb : "known",
          },
        });
      }
    }
    return opts;
  };

  if (lapsed) {
    const nearest = optionsFor(businesses);
    // first row per distinct rate (sheet order), e.g. V511 rather than the last identical row
    const uniq = nearest.filter(
      (o, i) => nearest.findIndex((x) => x.ratePercent === o.ratePercent) === i,
    );
    const reason =
      `The previous ${n.previousPolicyType ? n.previousPolicyType.toLowerCase() + " " : ""}policy ended ${n.previousPolicyEndDate} and this cover starts ${n.policyStartDate}: ` +
      `${n.coverGapDays} days without cover. The grid's business types are Brand New, Renewal and Rollover only, with no rule for lapsed (break-in) business, ` +
      `so placing this policy in the "${businesses[0]}" rows would be an assumption the grid does not support (gap > ${CONTINUITY_MAX_GAP_DAYS} days, assumption A13).` +
      (uniq.length
        ? ` For reference, the nearest "${businesses[0]}" row gives ${uniq.map((o) => `${pct(o.ratePercent)} (${o.citation.kind === "grid_xlsx" ? o.citation.cell : ""})`).join(" / ")}, not used.`
        : "");
    steps.push({
      kind: "stop",
      description: reason,
      citations: [
        ...factCite(input, "previousPolicyEndDate"),
        ...factCite(input, "policyStartDate"),
        xlsx(rules, { sheet, cell: "H5" }, "Business Type"),
        ...uniq.slice(0, 3).map((o) => o.citation),
      ],
    });
    const leg: Leg = {
      state: "unsupported",
      reason,
      citations: [
        ...factCite(input, "previousPolicyEndDate"),
        ...uniq.slice(0, 3).map((o) => o.citation),
      ],
      candidates: uniq.map((o) => ({
        ratePercent: o.ratePercent,
        citation: o.citation,
        label: o.label,
      })),
      question: `Does Tata AIG treat this lapsed policy (${n.coverGapDays} days without cover) as a ${businesses[0]}? If so, the "${businesses[0]}" row would apply.`,
      clarify: ["treatLapseAsContinuous"],
    };
    return out(
      component === "OD" ? leg : other,
      component === "TP" ? leg : other,
    );
  }
  if (n.businessType)
    steps.push({
      kind: "map",
      description: `Business type ${n.businessType.toLowerCase()} → "${businesses[0]}" rows${n.coverGapDays == null ? "" : gapTooLong ? ` (${n.coverGapDays}-day gap, rated as continuous on a reviewer's answer)` : n.coverGapDays === 0 ? " (continuous cover)" : ` (continuous: ${n.coverGapDays}-day gap is within ${CONTINUITY_MAX_GAP_DAYS} days)`}.`,
      citations: factCite(input, "previousInsurer"),
    });

  // ---- every row × cluster that could apply; Type is unknown (no model → Type table in the workbook)
  const inferred = fuel == null ? inferFuel(n.make, n.model, n.variant) : null;
  const unknown: UnknownDim[] = [
    {
      dim: "cluster",
      name: "the RTO cluster",
      question: `Which Tata AIG cluster is the RTO mapped to (${cc.names.join(" / ")})?`,
    },
    {
      dim: "type",
      answer: "tataType",
      name: "the Tata AIG vehicle type",
      question:
        "Which Tata AIG vehicle type is this (Compact, Mini, Mid Size, MPV SUV, High End, Ultra High End, Quadricycle)?",
    },
    {
      dim: "business",
      answer: "businessType",
      name: "the business type",
      question: "Is this a brand-new vehicle, a renewal or a rollover?",
    },
    {
      dim: "fuel",
      answer: "fuel",
      name: "the fuel type",
      question: "What fuel does the vehicle use?",
      inferred: inferred
        ? { value: TATA_FUEL[inferred.fuel][0], basis: inferred.basis }
        : undefined,
    },
    {
      dim: "ncb",
      answer: "ncbPercent",
      name: "the NCB status",
      question: "Does this policy carry a No Claim Bonus?",
    },
  ];
  let leg = decide(optionsFor(businesses), unknown, {
    steps,
    penalties,
    component,
    basis,
    summary: (o) => `Tata AIG "${sheet}" ${o.label}`,
  });
  leg = zeroIsNoPayout(leg) ?? {
    state: "unsupported",
    reason: `No "${sheet}" row matches ${section} · ${businesses.join("/")} · ${fuels.join("/")}.`,
    citations: [
      note(
        rules,
        { sheet, cell: "G5:L5" },
        "Type | Business Type | Fuel Type | Section Text | NCB | Add On",
      ),
    ],
  };
  if (leg.state === "resolved") {
    const rows = optionsFor(businesses).filter(
      (o) => o.ratePercent === leg!.ratePercent,
    );
    steps.push({
      kind: "match",
      description: `Rate cell ${leg.citation.kind === "grid_xlsx" ? leg.citation.cell : ""}: ${pct(leg.ratePercent)}${rows.length > 1 ? ` (same value in all ${rows.length} rows that could apply)` : ""}.`,
      citations: [leg.citation],
    });
    steps.push({
      kind: "result",
      description: `${component} rate: ${pct(leg.ratePercent)} on ${basis}.`,
      citations: [leg.citation, basisCite],
    });
  }
  return out(
    component === "OD" ? leg : other,
    component === "TP" ? leg : other,
  );
}
