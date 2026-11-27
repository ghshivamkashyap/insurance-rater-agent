import type { ReliancePcRow, RelianceRules } from "@/lib/grids/types";
import { inferFuel } from "@/lib/reference/fuel-by-model";
import {
  decide,
  factCite,
  isUncertain,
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
import type { Citation } from "@/lib/types";

const TYRE_OR_RTI = /tyre|return\s*to\s*invoice|\brti\b/i;

export function resolveReliance(
  input: RatingInput,
  app: Applicability,
  rules: RelianceRules,
): ResolverOutput {
  const steps: Draft[] = [];
  const warnings: string[] = [];
  const penalties: Penalty[] = [];
  const { n } = input;
  const used = [
    "insurer",
    "policyType",
    "previousInsurer",
    "registrationNumber",
  ];
  const pc = rules.sheets.pc;
  const out = (OD: Leg, TP: Leg, extra: string[] = []) => ({
    OD,
    TP,
    steps,
    warnings,
    penalties,
    usedFacts: { OD: [...used, ...extra], TP: used },
  });
  const both = (leg: Leg) =>
    out(app.OD ? leg : notApplicable("OD"), app.TP ? leg : notApplicable("TP"));

  steps.push({
    kind: "route",
    description: `Reliance private-car sheet "${pc}" — "${rules.title.text}".`,
    citations: [xlsx(rules, rules.title.ref, rules.title.text)],
  });

  // ---- "Old Business" grid: renewal / rollover only
  if (n.businessType === "NEW") {
    return both({
      state: "unsupported",
      reason: `The Reliance private-car grid covers old business only ("${rules.title.text}"); this is new business.`,
      citations: [xlsx(rules, rules.title.ref, rules.title.text)],
    });
  }
  if (n.businessType == null) {
    return both({
      state: "ambiguous",
      reason: `The Reliance grid covers old business only ("${rules.title.text}"), and the policy does not show whether it is new business or a renewal/rollover.`,
      citations: [xlsx(rules, rules.title.ref, rules.title.text)],
      candidates: [],
      question:
        "Is this policy new business, or a renewal/rollover of an existing policy?",
      clarify: ["businessType"],
    });
  }
  steps.push({
    kind: "match",
    description: `Business type ${n.businessType.toLowerCase()} → old business, covered by this grid.`,
    citations: [xlsx(rules, rules.title.ref, rules.title.text)],
  });

  const expired = outsideValidity(rules, n.policyStartDate);
  if (expired) {
    warnings.push(
      `Grid period: ${expired}; the file is named "FEB 26". Only one Reliance grid is supplied, so it is used anyway.`,
    );
    penalties.push({
      factor: 0.9,
      reason: "policy date outside the grid's stated month",
    });
  }

  // ---- RTO → Region_City → PC row
  const keys = [
    ...new Set(
      [n.rtoCode, n.rtoCodeSeries].filter((k): k is string => Boolean(k)),
    ),
  ];
  if (keys.length === 0) {
    return both({
      state: "ambiguous",
      reason: "The RTO code is not known (no readable registration number).",
      citations: factCite(input, "registrationNumber"),
      candidates: [],
      question: "What is the vehicle's registration number (RTO code)?",
    });
  }
  const hits = keys
    .map((k) => ({ key: k, e: rules.mappings.rto[k] }))
    .filter((h) => h.e);
  if (hits.length === 0) {
    return both({
      state: "unsupported",
      reason: `RTO ${keys.join(" / ")} is not in the Reliance "${rules.sheets.rto}".`,
      citations: [xlsx(rules, { sheet: rules.sheets.rto, cell: "B:B" })],
    });
  }
  const rows = new Map<number, ReliancePcRow>();
  const mapCites: Citation[] = [];
  for (const h of hits) {
    const map = rules.mappings.regionToPcRow[h.e.regionCity.toLowerCase()];
    const rtoCite = xlsx(
      rules,
      { sheet: rules.sheets.rto, cell: `A${h.e.row}:E${h.e.row}` },
      `${h.key} | ${h.e.regionCity} | ${h.e.zone}`,
    );
    mapCites.push(rtoCite);
    if (!map || map.pcRow == null) {
      return both({
        state: "unsupported",
        reason: `RTO ${h.key} is in region "${h.e.regionCity}", which no row of the private-car grid covers (${map?.basis ?? "no mapping"}).`,
        citations: [rtoCite, xlsx(rules, { sheet: pc, cell: "B3:B17" })],
      });
    }
    const row = rules.pcRows.find((r) => r.row === map.pcRow)!;
    rows.set(row.row, row);
    steps.push({
      kind: "map",
      description: `RTO ${h.key} → region "${h.e.regionCity}" (${h.e.zone}) in the RTO List → private-car row ${row.row} "${row.label}" (${map.basis}).`,
      citations: [
        rtoCite,
        xlsx(
          rules,
          { sheet: pc, cell: `A${row.row}:B${row.row}` },
          `${row.zone} / ${row.label}`,
        ),
        ...factCite(input, "registrationNumber"),
      ],
    });
  }
  if (rows.size > 1) {
    return both({
      state: "ambiguous",
      reason: `The registration maps to more than one region row (${[...rows.values()].map((r) => r.label).join(", ")}).`,
      citations: mapCites,
      candidates: [],
      question: "Which RTO is the vehicle registered at?",
    });
  }
  const row = [...rows.values()][0];

  // ---- model → segment (informational: private-car rates are not split by segment)
  const modelHit =
    n.make && n.model
      ? (rules.mappings.models[
          `${n.make.toUpperCase()}|${n.model.toUpperCase()}`
        ] ??
        rules.mappings.models[
          `${n.make.toUpperCase()}|${n.model.toUpperCase().split(/\s+/)[0]}`
        ])
      : undefined;
  if (modelHit) {
    steps.push({
      kind: "map",
      description: `Model: ${modelHit.make} ${modelHit.model} → segment "${modelHit.segment}". The private-car rates are not split by segment, so this identifies the model but does not change the rate.`,
      citations: [
        xlsx(
          rules,
          {
            sheet: rules.sheets.models,
            cell: `A${modelHit.row}:C${modelHit.row}`,
          },
          `${modelHit.make} | ${modelHit.model} | ${modelHit.segment}`,
        ),
      ],
    });
  }

  const ex = rules.exceptions;
  const odOnly = xlsx(rules, ex.odOnly.ref, ex.odOnly.text);

  // ---- TP
  let TP: Leg;
  if (!app.TP) TP = notApplicable("TP");
  else if (n.policyType === "SATP") {
    TP =
      zeroIsNoPayout({
        state: "resolved",
        ratePercent: row.stp,
        citation: xlsx(
          rules,
          { sheet: pc, cell: `${rules.columns.stp}${row.row}` },
          row.stp,
        ),
        summary: `STP column, row "${row.label}"`,
      }) ?? notApplicable("TP");
  } else {
    TP = {
      state: "resolved",
      ratePercent: 0,
      citation: odOnly,
      summary: `T&C ${ex.odOnly.ref.cell}: "${ex.odOnly.text}" — the TP part of a package policy earns no payout`,
    };
    steps.push({
      kind: "exception",
      description: `TP: 0% — the grid's terms say "${ex.odOnly.text}" (payout on OD premium only).`,
      citations: [odOnly],
    });
  }
  if (!app.OD) return out(notApplicable("OD"), TP);

  // ---- OD: base column, then the T&C adjustments read from the cells
  const extra = ["fuelType", "cubicCapacity", "addOnCovers", "paOwnerDriver"];
  const fuel = usable(input, "fuel", "fuelType");
  const columnFor = (f: string) =>
    f === "DIESEL" || f === "ELECTRIC"
      ? "diesel"
      : f === "HYBRID"
        ? null
        : "petrol";
  const columns: ("petrol" | "diesel" | "saod")[] =
    n.policyType === "SAOD"
      ? ["saod"]
      : fuel == null
        ? ["petrol", "diesel"]
        : columnFor(fuel)
          ? [columnFor(fuel)!]
          : ["petrol", "diesel"];
  if (n.policyType !== "SAOD" && fuel) {
    steps.push({
      kind: "map",
      description: `Fuel ${fuel.toLowerCase()} → column "${columns.length === 1 ? rules.columns.header[columns[0] === "petrol" ? "C2" : "D2"] : "Petrol/Bifuel or Diesel/EV (hybrid is not named)"}".`,
      citations: factCite(input, "fuelType"),
    });
  }

  const cc = usable(input, "cc", "cubicCapacity");
  const ccCases: ("small" | "normal")[] =
    cc == null
      ? ["small", "normal"]
      : [cc < ex.smallCc.ccBelow ? "small" : "normal"];
  const bundle = n.addOnCovers.some((a) => TYRE_OR_RTI.test(a));
  const cpa = isUncertain(input, "paOwnerDriver") ? null : n.paOwnerDriverOpted;
  const cpaCases: ("yes" | "no")[] =
    cpa == null ? ["yes", "no"] : [cpa ? "yes" : "no"];

  const options: Option[] = [];
  for (const col of columns) {
    const letter = rules.columns[col];
    const base = row[col];
    for (const c of ccCases) {
      for (const p of cpaCases) {
        let rate = base;
        const parts = [`${pct(base)} (${letter}${row.row})`];
        if (c === "small") {
          rate += ex.smallCc.deltaPoints;
          parts.push(
            `${ex.smallCc.deltaPoints} for < ${ex.smallCc.ccBelow} cc (${ex.smallCc.ref.cell})`,
          );
        }
        if (bundle) {
          rate += ex.addOnBundle.deltaPoints;
          parts.push(
            `+${ex.addOnBundle.deltaPoints} tyre/RTI add-on (${ex.addOnBundle.ref.cell})`,
          );
        }
        if (p === "no") {
          rate += ex.cpa.deltaPoints;
          parts.push(`${ex.cpa.deltaPoints} no CPA (${ex.cpa.ref.cell})`);
        }
        options.push({
          ratePercent: Math.max(0, Math.round(rate * 1000) / 1000),
          citation: xlsx(
            rules,
            { sheet: pc, cell: `${letter}${row.row}` },
            base,
          ),
          label: parts.join(" "),
          dims: {
            fuel: columns.length > 1 ? col : "known",
            cc: ccCases.length > 1 ? c : "known",
            cpa: cpaCases.length > 1 ? p : "known",
            column: col,
          },
        });
      }
    }
  }

  const inferred = fuel == null ? inferFuel(n.make, n.model, n.variant) : null;
  const unknown: UnknownDim[] = [
    {
      dim: "fuel",
      answer: "fuel",
      name: "the fuel type",
      question: "Is the vehicle petrol/bi-fuel or diesel/EV?",
      inferred:
        inferred && columnFor(inferred.fuel)
          ? { value: columnFor(inferred.fuel)!, basis: inferred.basis }
          : undefined,
    },
    {
      dim: "cc",
      answer: "cc",
      name: "the engine capacity",
      question: "What is the engine capacity (cc)?",
    },
    {
      dim: "cpa",
      answer: "paOwnerDriver",
      name: "whether owner-driver PA (CPA) cover is included",
      question:
        "Does the policy include compulsory PA cover for the owner-driver?",
    },
  ];
  let OD = decide(options, unknown, {
    steps,
    penalties,
    component: "OD",
    basis: "OD premium",
    summary: (o) => `Reliance "${pc}" row "${row.label}": ${o.label}`,
  });
  OD = zeroIsNoPayout(OD);

  if (OD?.state === "resolved") {
    const chosen =
      options.find(
        (o) =>
          o.ratePercent === OD!.ratePercent &&
          (OD as { citation: Citation }).citation === o.citation,
      ) ?? options.find((o) => o.ratePercent === OD!.ratePercent)!;
    const cite = (ref: { sheet: string; cell: string }, text: string) =>
      xlsx(rules, ref, text);
    steps.push({
      kind: "match",
      description: `Base rate: column ${rules.columns.header[chosen.dims.column === "petrol" ? "C2" : chosen.dims.column === "diesel" ? "D2" : "E2"]}, row "${row.label}" → ${pct(row[chosen.dims.column as "petrol" | "diesel" | "saod"])}.`,
      citations: [chosen.citation],
    });
    steps.push(
      chosen.dims.cc === "small" || (cc != null && cc < ex.smallCc.ccBelow)
        ? {
            kind: "exception",
            description: `Engine ${cc ?? "?"} cc < ${ex.smallCc.ccBelow} cc → "${ex.smallCc.text}": ${ex.smallCc.deltaPoints} percentage points (read as points, assumption A6).`,
            citations: [
              cite(ex.smallCc.ref, ex.smallCc.text),
              ...factCite(input, "cubicCapacity"),
            ],
          }
        : {
            kind: "exception",
            description: `Engine ${cc} cc is not below ${ex.smallCc.ccBelow} cc → "${ex.smallCc.text}" does not apply.`,
            citations: [cite(ex.smallCc.ref, ex.smallCc.text)],
          },
    );
    steps.push({
      kind: "exception",
      description: bundle
        ? `A tyre / return-to-invoice add-on is included → "${ex.addOnBundle.text}": +${ex.addOnBundle.deltaPoints}.`
        : `No tyre or return-to-invoice add-on → the +${ex.addOnBundle.deltaPoints} add-on bonus does not apply.`,
      citations: [
        cite(ex.addOnBundle.ref, ex.addOnBundle.text),
        ...factCite(input, "addOnCovers"),
      ],
    });
    steps.push({
      kind: "exception",
      description:
        chosen.dims.cpa === "no" || cpa === false
          ? `No owner-driver PA (CPA) cover → "${ex.cpa.text}": ${ex.cpa.deltaPoints}.`
          : `Owner-driver PA (CPA) cover is included → no CPA deduction.`,
      citations: [
        cite(ex.cpa.ref, ex.cpa.text),
        ...factCite(input, "paOwnerDriver"),
      ],
    });
    steps.push({
      kind: "exception",
      description: `Not applicable here: "${ex.standaloneZd.text}" (not a stand-alone zero-dep policy) and "${ex.extendedWarranty.text}" (not an extended-warranty product).`,
      citations: [
        cite(ex.standaloneZd.ref, ex.standaloneZd.text),
        cite(ex.extendedWarranty.ref, ex.extendedWarranty.text),
      ],
    });
    steps.push({
      kind: "result",
      description: `OD rate: ${pct(OD.ratePercent)} = ${chosen.label}.`,
      citations: [OD.citation],
    });
  }
  return out(
    OD ?? {
      state: "unsupported",
      reason: "No rate cell applies.",
      citations: [note(rules, { sheet: pc }, "no matching cell")],
    },
    TP,
    extra,
  );
}
