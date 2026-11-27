import type { DigitRules, DigitSatpRow } from "@/lib/grids/types";
import { inferFuel } from "@/lib/reference/fuel-by-model";
import {
  decide,
  factCite,
  fractionToPercent,
  inBand,
  isUncertain,
  note,
  notApplicable,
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
} from "@/lib/rating/common";

/** A decline condition read from a row's free-text note (sheet "4W SATP", column F). */
export interface DigitNote {
  text: string;
  /** Only some (unnamed) RTOs are declined → the grid cannot say whether this policy is. */
  someRtos: boolean;
  cc?: { min?: number; max?: number; minExclusive?: boolean };
  age?: "LT10" | "GE10";
}

/**
 * Parses the decline notes used in the sheet, e.g. "1000-1500CC and <10 age is declined",
 * "More than 1500CC and 10+age is declined", "Few RTOs for <10 age are declined",
 * "Few RTOs for all age are declined". Returns null when the note is not understood.
 */
export function parseDigitNote(text: string): DigitNote | null {
  const t = text.toLowerCase();
  if (!/declined/.test(t)) return null;
  const out: DigitNote = { text, someRtos: /\bfew rtos?\b/.test(t) };
  let m: RegExpMatchArray | null;
  if ((m = t.match(/(\d+)\s*-\s*(\d+)\s*cc/)))
    out.cc = { min: +m[1], max: +m[2] };
  else if ((m = t.match(/(?:more than|above|>)\s*(\d+)\s*cc/)))
    out.cc = { min: +m[1], minExclusive: true };
  if (/<\s*10\s*age/.test(t)) out.age = "LT10";
  else if (/10\s*\+\s*age|10\+/.test(t)) out.age = "GE10";
  else if (!/all age/.test(t) && !out.cc) return null;
  return out;
}

/** Does the note's condition cover the policy? "maybe" when a needed fact is unknown. */
function noteApplies(
  nt: DigitNote,
  cc: number | null,
  age: number | null,
): "yes" | "no" | "maybe" {
  const checks: ("yes" | "no" | "maybe")[] = [];
  if (nt.cc) {
    if (cc == null) checks.push("maybe");
    else {
      const lo =
        nt.cc.min == null ||
        (nt.cc.minExclusive ? cc > nt.cc.min : cc >= nt.cc.min);
      const hi = nt.cc.max == null || cc <= nt.cc.max;
      checks.push(lo && hi ? "yes" : "no");
    }
  }
  if (nt.age) {
    if (age == null) checks.push("maybe");
    else checks.push((nt.age === "LT10" ? age < 10 : age >= 10) ? "yes" : "no");
  }
  if (checks.includes("no")) return "no";
  if (checks.includes("maybe")) return "maybe";
  return "yes";
}

function ageMatches(
  row: DigitSatpRow,
  age: number | null,
): boolean | "unknown" {
  if (row.age === "ALL") return true;
  if (age == null) return "unknown";
  return row.age === "LT10" ? age < 10 : age > 10; // exactly 10 is in neither band
}

export function resolveDigit(
  input: RatingInput,
  app: Applicability,
  rules: DigitRules,
): ResolverOutput {
  const steps: Draft[] = [];
  const warnings: string[] = [];
  const penalties: Penalty[] = [];
  const { n } = input;
  const used = ["insurer", "policyType"];
  const sheetList = note(
    rules,
    { sheet: rules.sheets.satp },
    `Workbook sheets: ${rules.sheets.all.join(", ")}`,
  );

  // Package / SAOD: no private-car grid for renewal/rollover; new business sheet has no premium base.
  const odOrPackage: Leg =
    n.businessType === "NEW"
      ? {
          state: "unsupported",
          reason: `The "${rules.sheets.newBusiness}" sheet gives brand-new-car rates by cluster and make, but does not say which premium (OD, TP or total) they apply to, so no OD/TP rate can be stated.`,
          citations: [
            note(
              rules,
              { sheet: rules.sheets.newBusiness, cell: "B2" },
              "CD2 for New Business 1+3",
            ),
          ],
        }
      : {
          state: "unsupported",
          reason:
            "The Go Digit workbook has no private-car package or stand-alone OD rate sheet for renewal or rollover business (only stand-alone TP and new-business sheets).",
          citations: [sheetList],
        };

  const OD: Leg = app.OD ? odOrPackage : notApplicable("OD");
  if (!app.TP)
    return {
      OD,
      TP: notApplicable("TP"),
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  if (n.policyType !== "SATP")
    return {
      OD,
      TP: odOrPackage,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };

  steps.push({
    kind: "route",
    description: `Stand-alone TP policy → Go Digit sheet "${rules.sheets.satp}" (cluster × segment × age).`,
    citations: [xlsx(rules, { sheet: rules.sheets.satp, cell: "B2:F2" })],
  });

  // ---- RTO → TP cluster
  used.push("registrationNumber");
  const keys = [
    ...new Set(
      [n.rtoCode, n.rtoCodeSeries].filter((k): k is string => Boolean(k)),
    ),
  ];
  if (keys.length === 0) {
    const TP: Leg = {
      state: "ambiguous",
      reason: "The RTO code is not known (no readable registration number).",
      citations: factCite(input, "registrationNumber"),
      candidates: [],
      question: "What is the vehicle's registration number (RTO code)?",
    };
    return {
      OD,
      TP,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }
  const hits = keys
    .map((k) => ({ key: k, e: rules.mappings.rto[k] }))
    .filter((h) => h.e);
  if (hits.length === 0) {
    const TP: Leg = {
      state: "unsupported",
      reason: `RTO ${keys.join(" / ")} is not in the Go Digit RTO list.`,
      citations: [xlsx(rules, { sheet: rules.sheets.rto, cell: "B:B" })],
    };
    return {
      OD,
      TP,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }
  const clusters = [...new Set(hits.map((h) => h.e.tp))];
  for (const h of hits) {
    steps.push({
      kind: "map",
      description: `RTO ${h.key} → TP cluster "${h.e.tp}" (column "4WTP").`,
      citations: [
        xlsx(
          rules,
          { sheet: rules.sheets.rto, cell: `B${h.e.row}:C${h.e.row}` },
          h.e.tp,
        ),
        ...factCite(input, "registrationNumber"),
      ],
    });
  }

  // ---- facts for segment / age
  used.push("fuelType", "cubicCapacity");
  const fuel = usable(input, "fuel", "fuelType");
  const cc = usable(input, "cc", "cubicCapacity");
  const age = n.vehicleAgeYears;
  const fuels: DigitSatpRow["fuel"][] =
    fuel == null
      ? ["PETROL", "DIESEL", "CNG"]
      : fuel === "PETROL" || fuel === "DIESEL" || fuel === "CNG"
        ? [fuel]
        : [];
  if (fuel && fuels.length === 0) {
    const TP: Leg = {
      state: "unsupported",
      reason: `The "${rules.sheets.satp}" sheet has no segment for ${fuel.toLowerCase()} vehicles (only Petrol, Diesel and CNG).`,
      citations: [xlsx(rules, { sheet: rules.sheets.satp, cell: "C:C" })],
    };
    return {
      OD,
      TP,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }

  const options: Option[] = [];
  const matchedRows: DigitSatpRow[] = [];
  let ageNeeded = false;
  for (const cluster of clusters) {
    const rows = rules.rates.satp.filter((r) =>
      r.clusters.includes(cluster.toLowerCase()),
    );
    if (rows.length === 0) continue;
    for (const r of rows) {
      if (!fuels.includes(r.fuel)) continue;
      if (cc != null && !inBand(cc, r.cc)) continue;
      const a = ageMatches(r, age);
      if (a === false) continue;
      if (a === "unknown") ageNeeded = true;
      matchedRows.push(r);
      options.push({
        ratePercent: fractionToPercent(r.fraction),
        citation: xlsx(
          rules,
          { sheet: rules.sheets.satp, cell: `E${r.row}` },
          r.fraction,
        ),
        label: `${r.clusterLabel.trim()} · ${r.segment} · age ${r.ageLabel}`,
        dims: {
          cluster: clusters.length > 1 ? cluster : "known",
          fuel: fuels.length > 1 ? r.fuel : "known",
          cc: cc == null ? r.cc.label : "known",
          age: age == null ? r.ageLabel : "known",
        },
      });
    }
  }
  if (options.length === 0) {
    const clusterRows = rules.rates.satp.filter((r) =>
      clusters.some((c) => r.clusters.includes(c.toLowerCase())),
    );
    // A value exactly on a band edge the grid leaves undefined (1000 cc between "<1000" and ">1000",
    // or age exactly 10 between "<10" and ">10") is ambiguous, not unsupported.
    const edgeRows = clusterRows.filter(
      (r) =>
        fuels.includes(r.fuel) &&
        ((cc != null && (r.cc.min === cc || r.cc.max === cc)) ||
          (age === 10 && r.age !== "ALL")),
    );
    if (edgeRows.length > 0) {
      const TP: Leg = {
        state: "ambiguous",
        reason: `${cc != null && edgeRows.some((r) => r.cc.min === cc || r.cc.max === cc) ? `${cc} cc` : "Vehicle age 10"} sits exactly on a band boundary the grid does not define.`,
        citations: edgeRows.map((r) =>
          xlsx(
            rules,
            { sheet: rules.sheets.satp, cell: `B${r.row}:E${r.row}` },
            `${r.segment} ${r.ageLabel}`,
          ),
        ),
        candidates: edgeRows.map((r) => ({
          ratePercent: fractionToPercent(r.fraction),
          citation: xlsx(
            rules,
            { sheet: rules.sheets.satp, cell: `E${r.row}` },
            r.fraction,
          ),
          label: `${r.segment} · age ${r.ageLabel}`,
        })),
        question: "Which band does Go Digit apply to this vehicle?",
      };
      return {
        OD,
        TP,
        steps,
        warnings,
        penalties,
        usedFacts: { OD: used, TP: used },
      };
    }
    const TP: Leg =
      clusterRows.length === 0
        ? {
            state: "unsupported",
            reason: `Cluster "${clusters.join(" / ")}" has no stand-alone TP rows.`,
            citations: [xlsx(rules, { sheet: rules.sheets.satp, cell: "B:B" })],
          }
        : {
            state: "unsupported",
            reason: `No "${rules.sheets.satp}" row for cluster "${clusters.join(" / ")}" matches ${fuel?.toLowerCase() ?? "this fuel"} ${cc ?? "?"} cc${age != null ? `, age ${age}` : ""} (a value on an undefined band boundary, e.g. exactly 1000 cc or 10 years, also lands here).`,
            citations: clusterRows.map((r) =>
              xlsx(
                rules,
                { sheet: rules.sheets.satp, cell: `B${r.row}:E${r.row}` },
                `${r.segment} ${r.ageLabel}`,
              ),
            ),
          };
    return {
      OD,
      TP,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }
  if (ageNeeded || matchedRows.some((r) => r.age !== "ALL"))
    used.push("manufactureYear", "registrationDate");

  const inferred = fuel == null ? inferFuel(n.make, n.model, n.variant) : null;
  let leg = decide(
    options,
    [
      {
        dim: "cluster",
        name: "the RTO cluster",
        question: "Which RTO is the vehicle registered at?",
      },
      {
        dim: "fuel",
        answer: "fuel",
        name: "the fuel type",
        question: "What fuel does the vehicle use (petrol, diesel or CNG)?",
        inferred: inferred
          ? { value: inferred.fuel, basis: inferred.basis }
          : undefined,
      },
      {
        dim: "cc",
        answer: "cc",
        name: "the engine capacity",
        question: "What is the engine capacity (cc)?",
      },
      {
        dim: "age",
        answer: "manufactureYear",
        name: "the vehicle age",
        question: "How old is the vehicle (year of manufacture)?",
      },
    ],
    {
      steps,
      penalties,
      component: "TP",
      basis: 'TP premium (sheet column "Max CD2"; premium base not stated)',
      summary: (o) => `Go Digit "${rules.sheets.satp}", ${o.label}`,
    },
  );

  // ---- decline notes written beside rows of the same cluster and fuel
  if (leg?.state === "resolved") {
    const resolved = leg; // keep the resolved rate while the notes below may replace `leg`
    const row = matchedRows.find(
      (r) => fractionToPercent(r.fraction) === resolved.ratePercent,
    )!;
    steps.push({
      kind: "match",
      description: `Segment: ${row.fuel.toLowerCase()} ${cc ?? "?"} cc → "${row.segment}"; age band "${row.ageLabel}"${row.age === "ALL" ? " (vehicle age not needed)" : ""} → row ${row.row}.`,
      citations: [
        xlsx(
          rules,
          { sheet: rules.sheets.satp, cell: `B${row.row}:E${row.row}` },
          `${row.clusterLabel.trim()} | ${row.segment} | ${row.ageLabel} | ${row.fraction}`,
        ),
        ...factCite(input, "fuelType"),
        ...factCite(input, "cubicCapacity"),
      ],
    });
    const notes = rules.rates.satp.filter(
      (r) =>
        r.note &&
        r.fuel === row.fuel &&
        r.clusters.some((c) => row.clusters.includes(c)),
    );
    for (const nr of notes) {
      const cite = note(
        rules,
        { sheet: rules.sheets.satp, cell: `F${nr.row}` },
        nr.note!,
      );
      const parsed = parseDigitNote(nr.note!);
      if (!parsed) {
        leg = {
          state: "ambiguous",
          reason: `Row ${nr.row} carries a note the rules cannot interpret: "${nr.note}".`,
          citations: [cite],
          candidates: [
            {
              ratePercent: resolved.ratePercent,
              citation: resolved.citation,
              label: row.segment,
            },
          ],
          question: "Does the note on this cluster exclude this vehicle?",
        };
        break;
      }
      const applies = noteApplies(parsed, cc, age);
      if (applies === "no") {
        steps.push({
          kind: "exception",
          description: `Note on row ${nr.row} ("${nr.note}") does not cover this vehicle.`,
          citations: [cite],
        });
        continue;
      }
      if (parsed.someRtos || applies === "maybe") {
        leg = {
          state: "ambiguous",
          reason: `Note on row ${nr.row}: "${nr.note}". ${parsed.someRtos ? "The declined RTOs are not listed, so the grid cannot say whether this RTO is one of them." : "A fact needed to check the note is unknown."}`,
          citations: [cite],
          candidates: [
            {
              ratePercent: resolved.ratePercent,
              citation: resolved.citation,
              label: row.segment,
            },
          ],
          question: parsed.someRtos
            ? `Is RTO ${keys[0]} one of the RTOs Go Digit declines for this segment?`
            : "What are the vehicle's engine capacity and age?",
        };
        break;
      }
      leg = {
        state: "unsupported",
        reason: `Declined by the note on row ${nr.row}: "${nr.note}".`,
        citations: [cite],
      };
      break;
    }
  }
  leg = zeroIsNoPayout(leg);
  if (
    leg?.state === "unsupported" &&
    /0%/.test(leg.reason) &&
    clusters.some((c) => c.toLowerCase() === "all_india_decline")
  ) {
    leg.reason = `RTO cluster "All_India_Decline": every segment is 0% (declined).`;
  }
  if (
    isUncertain(input, "manufactureYear") &&
    matchedRows.every((r) => r.age === "ALL")
  ) {
    steps.push({
      kind: "match",
      description:
        "The manufacture year is unreadable, but this row applies to all ages, so it does not matter.",
      citations: factCite(input, "manufactureYear"),
    });
  }
  if (leg?.state === "resolved")
    steps.push({
      kind: "result",
      description: `TP rate: ${pct(leg.ratePercent)} (${leg.summary}).`,
      citations: [leg.citation],
    });

  return {
    OD,
    TP: leg!,
    steps,
    warnings,
    penalties,
    usedFacts: { OD: used, TP: used },
  };
}
