import type { HdfcRate, HdfcRules, HdfcZoneEntry } from "@/lib/grids/types";
import { inferFuel } from "@/lib/reference/fuel-by-model";
import {
  decide,
  factCite,
  fold,
  inBand,
  inr,
  isUncertain,
  note,
  notApplicable,
  outsideValidity,
  pct,
  pdfRow,
  usable,
  type Applicability,
  type Draft,
  type Leg,
  type Option,
  type Penalty,
  type RatingInput,
  type ResolverOutput,
  type UnknownDim,
} from "@/lib/rating/common";

/** States the zone map names differently, or covers only through a place under another state. */
const STATE_CODE_ALIASES: Record<
  string,
  { state?: string; places?: string[] }
> = {
  JK: { state: "J&K" },
  DD: { places: ["DADRA & NAGAR HAVELI", "DAMAN"] },
  DN: { places: ["DADRA & NAGAR HAVELI", "DAMAN"] },
  AN: { places: ["ANDAMANS"] },
};

/** Alternative spellings of the places named in the zone map, as they may appear in an RTO location. */
const PLACE_ALIASES: Record<string, string[]> = {
  bangalore: ["bangalore", "bengaluru"],
  kamrup: ["kamrup", "guwahati"],
  nagaon: ["nagaon"],
  ahmedabad: ["ahmedabad"],
  vadodara: ["vadodara", "baroda"],
  daman: ["daman"],
  dadranagarhaveli: ["dadra", "silvassa"],
  andamans: ["andaman", "portblair"],
};

/** Districts/cities of the National Capital Region outside Delhi (the zone map has an "NCR" row). */
const NCR_PLACES = [
  "gurgaon",
  "gurugram",
  "faridabad",
  "noida",
  "gautambuddhnagar",
  "gautambudhnagar",
  "greaternoida",
  "ghaziabad",
  "sonipat",
  "sonepat",
  "rohtak",
  "jhajjar",
  "bahadurgarh",
  "panipat",
  "palwal",
  "nuh",
  "mewat",
  "rewari",
  "meerut",
  "bulandshahr",
  "baghpat",
  "hapur",
  "shamli",
  "muzaffarnagar",
  "alwar",
  "bharatpur",
];

interface ZoneChoice {
  zone: 1 | 2;
  entry: HdfcZoneEntry;
  why: string;
}

/** Zone candidates for the policy's state / RTO location. Empty → the zone map does not cover it. */
function zoneCandidates(
  input: RatingInput,
  rules: HdfcRules,
): { choices: ZoneChoice[]; reason: string } {
  const { stateCode, state } = input.n;
  const loc = fold(input.n.rtoLocation ?? "");
  const entries = rules.mappings.zones;
  const alias = stateCode ? STATE_CODE_ALIASES[stateCode] : undefined;

  if (alias?.places) {
    const hits = entries.filter((e) =>
      alias.places!.some((p) => fold(p) === fold(e.label)),
    );
    return {
      choices: hits.map((e) => ({
        zone: e.zone,
        entry: e,
        why: `${state} is listed as "${e.label}" under ${e.state}`,
      })),
      reason: "",
    };
  }
  const stateName = alias?.state ?? state;
  if (!stateName)
    return {
      choices: [],
      reason: "the state could not be determined from the registration number",
    };
  const forState = entries.filter((e) => fold(e.state) === fold(stateName));
  if (forState.length === 0)
    return {
      choices: [],
      reason: `${stateName} is not listed in the zone map`,
    };

  const places = forState.filter((e) => e.kind === "place");
  const general = forState.filter((e) => e.kind !== "place");
  let choices: ZoneChoice[];
  if (places.length === 0) {
    choices = general.map((e) => ({
      zone: e.zone,
      entry: e,
      why: `${stateName} → "${e.label}"`,
    }));
  } else {
    const matched = places.filter((p) =>
      (PLACE_ALIASES[fold(p.label)] ?? [fold(p.label)]).some((a) =>
        loc.includes(a),
      ),
    );
    if (matched.length > 0)
      choices = matched.map((e) => ({
        zone: e.zone,
        entry: e,
        why: `RTO location "${input.n.rtoLocation}" is ${e.label}`,
      }));
    else if (loc)
      choices = general.map((e) => ({
        zone: e.zone,
        entry: e,
        why: `RTO location "${input.n.rtoLocation}" is not one of ${places.map((p) => p.label).join(", ")} → "${e.label}"`,
      }));
    else
      choices = forState.map((e) => ({
        zone: e.zone,
        entry: e,
        why: `RTO location unknown; ${stateName} has "${e.label}"`,
      }));
  }

  // NCR: the map also has an "NCR" row; a location in NCR must agree with it.
  if (loc && NCR_PLACES.some((p) => loc.includes(p))) {
    const ncr = entries.filter((e) => fold(e.state) === "ncr");
    choices.push(
      ...ncr.map((e) => ({
        zone: e.zone,
        entry: e,
        why: `RTO location "${input.n.rtoLocation}" is in the NCR`,
      })),
    );
  }
  return { choices, reason: "" };
}

export function resolveHdfc(
  input: RatingInput,
  app: Applicability,
  rules: HdfcRules,
): ResolverOutput {
  const steps: Draft[] = [];
  const warnings: string[] = [];
  const penalties: Penalty[] = [];
  const { n } = input;
  const used = ["insurer", "policyType"];

  const tableHeader = (zone: number) =>
    pdfRow(rules, 1, `Zone ${zone} rate table header`, "Package / SAOD");
  const tp: Leg = app.TP
    ? {
        state: "unsupported",
        reason:
          "The HDFC ERGO grid publishes own-damage rates only (Package and SAOD columns); it has no TP or SATP rate.",
        citations: [tableHeader(1), tableHeader(2)],
      }
    : notApplicable("TP");

  const expired = outsideValidity(rules, n.policyStartDate);
  if (expired) {
    warnings.push(`Grid period: ${expired}.`);
    penalties.push({
      factor: 0.9,
      reason: "policy date outside the grid's stated period",
    });
  }

  if (!app.OD)
    return {
      OD: notApplicable("OD"),
      TP: tp,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: [], TP: used },
    };

  const section = n.policyType === "SAOD" ? "SAOD" : "PACKAGE";
  steps.push({
    kind: "route",
    description: `${n.policyType === "SAOD" ? "Stand-alone OD" : "Comprehensive"} policy → the "${section === "PACKAGE" ? "Package" : "SAOD"}" columns of the HDFC ERGO grid (${rules.validity.text}).`,
    citations: [pdfRow(rules, 1, rules.validity.text)],
  });

  // ---- zone
  const zc = zoneCandidates(input, rules);
  used.push("registrationNumber", "rtoLocation");
  if (zc.choices.length === 0) {
    const leg: Leg = n.state
      ? {
          state: "unsupported",
          reason: `The HDFC ERGO zone map does not cover this location: ${zc.reason}.`,
          citations: [
            pdfRow(rules, 1, "Zone map: Zone | State Name | Zone-1 | Zone-2"),
          ],
        }
      : {
          state: "ambiguous",
          reason: `The zone cannot be determined: ${zc.reason}.`,
          citations: factCite(input, "registrationNumber"),
          candidates: [],
          question: "Which state is the vehicle registered in?",
        };
    return {
      OD: leg,
      TP: tp,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }
  for (const c of zc.choices) {
    steps.push({
      kind: "map",
      description: `Zone map: ${c.why} → Zone ${c.zone}.`,
      citations: [
        pdfRow(
          rules,
          c.entry.page,
          `${c.entry.state} / ${c.entry.label}`,
          `Zone-${c.zone}`,
          c.entry.label,
        ),
      ],
    });
  }
  const zones = [...new Set(zc.choices.map((c) => c.zone))];

  // ---- slab (decision Q3: the policy's net OD premium)
  const slabNote = rules.exceptions.find((e) => e.id === "slab-basis");
  used.push("odPremium");
  const od = usable(input, "odPremium", "odPremium");
  if (od == null) {
    return {
      OD: {
        state: "ambiguous",
        reason: `The premium slab needs the policy's net OD premium, which is ${isUncertain(input, "odPremium") ? "uncertain" : "not found"} on the policy.`,
        citations: [
          ...factCite(input, "odPremium"),
          ...(slabNote
            ? [note(rules, { page: slabNote.page }, slabNote.text)]
            : []),
        ],
        candidates: [],
        question: "What is the policy's net own-damage premium (after NCB)?",
        clarify: ["odPremium"],
      },
      TP: tp,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }
  const slabs = [
    ...new Map(rules.rates.map((r) => [r.slab.label, r.slab])).values(),
  ];
  const slab = slabs.find((s) => inBand(od, s));
  if (!slab) {
    return {
      OD: {
        state: "ambiguous",
        reason: `The OD premium ${inr(od)} falls on a slab boundary the grid does not define (${slabs.map((s) => s.label).join(", ")}).`,
        citations: [
          ...factCite(input, "odPremium"),
          pdfRow(rules, 1, "slab rows", "Category*"),
        ],
        candidates: [],
        question: "Which premium slab does the insurer apply to this policy?",
      },
      TP: tp,
      steps,
      warnings,
      penalties,
      usedFacts: { OD: used, TP: used },
    };
  }
  steps.push({
    kind: "map",
    description: `Premium slab: net OD premium ${inr(od)} → "${slab.label}". The grid's footnote bases slabs on "comprehensive + SAOD GWP … (SATP premium is excluded)"; this is read as the policy's OD premium (assumption Q3/A3).`,
    citations: [
      ...factCite(input, "odPremium"),
      ...(slabNote
        ? [note(rules, { page: slabNote.page }, slabNote.text)]
        : []),
    ],
  });

  // ---- fuel column (footnotes: non-petrol = diesel/CNG/LPG; EV & hybrid → petrol grid)
  used.push("fuelType");
  const fuel = usable(input, "fuel", "fuelType");
  const fuelClass = (f: string) =>
    f === "DIESEL" || f === "CNG" || f === "LPG" ? "NON_PETROL" : "PETROL";
  const fuelNotes = rules.exceptions.filter(
    (e) => e.id === "non-petrol" || e.id === "ev-hybrid-petrol",
  );
  const fuels: ("PETROL" | "NON_PETROL")[] = fuel
    ? [fuelClass(fuel)]
    : ["PETROL", "NON_PETROL"];
  if (fuel) {
    steps.push({
      kind: "map",
      description: `Fuel ${fuel.toLowerCase()} → "${fuelClass(fuel) === "PETROL" ? "Petrol" : "Non - Petrol"}" columns.`,
      citations: [
        ...factCite(input, "fuelType"),
        ...fuelNotes.map((e) => note(rules, { page: e.page }, e.text)),
      ],
    });
  }

  // ---- NCB column (footnote: new business counts as NCB)
  used.push("ncbPercent");
  const ncb = usable(input, "ncbPercent", "ncbPercent");
  const nbNote = rules.exceptions.find((e) => e.id === "new-business-ncb");
  let ncbs: ("NCB" | "NO_NCB")[];
  if (ncb != null) {
    ncbs = [ncb > 0 ? "NCB" : "NO_NCB"];
    steps.push({
      kind: "map",
      description: `NCB ${ncb}% on this policy → "${ncb > 0 ? "NCB" : "N-NCB"}" column (for non-petrol; the petrol column covers both).`,
      citations: factCite(input, "ncbPercent"),
    });
  } else if (n.businessType === "NEW") {
    ncbs = ["NCB"];
    steps.push({
      kind: "exception",
      description: `New business → treated as NCB (grid footnote).`,
      citations: nbNote
        ? [note(rules, { page: nbNote.page }, nbNote.text)]
        : [],
    });
  } else {
    ncbs = ["NCB", "NO_NCB"];
  }

  // ---- every possible cell
  const options: Option[] = [];
  for (const zone of zones) {
    for (const f of fuels) {
      for (const nb of ncbs) {
        const rate = rules.rates.find(
          (r: HdfcRate) =>
            r.zone === zone &&
            r.slab.label === slab.label &&
            r.section === section &&
            r.fuel === f &&
            (f === "PETROL" ? r.ncb === "ANY" : r.ncb === nb),
        );
        if (!rate) continue;
        options.push({
          ratePercent: rate.percent,
          citation: pdfRow(
            rules,
            rate.page,
            rate.row,
            rate.column,
            rate.printed,
          ),
          label: `Zone ${zone} · ${slab.label} · ${rate.column}`,
          // Only facts that are actually unknown vary across options; known ones are constant ("known").
          dims: {
            zone: zones.length > 1 ? String(zone) : "known",
            fuel: fuels.length > 1 ? f : "known",
            ncb: ncbs.length > 1 ? nb : "known",
          },
        });
      }
    }
  }
  const inferred = !fuel ? inferFuel(n.make, n.model, n.variant) : null;
  const unknown: UnknownDim[] = [
    {
      dim: "zone",
      answer: "rtoLocation",
      name: "the zone",
      question: "Which city/district is the vehicle registered in?",
    },
    {
      dim: "fuel",
      answer: "fuel",
      name: "the fuel type",
      question:
        "Is the vehicle petrol (incl. EV/hybrid) or non-petrol (diesel/CNG/LPG)?",
      inferred: inferred
        ? { value: fuelClass(inferred.fuel), basis: inferred.basis }
        : undefined,
    },
    {
      dim: "ncb",
      answer: "ncbPercent",
      name: "the NCB status",
      question: "Does this policy carry a No Claim Bonus?",
    },
  ];
  const leg =
    decide(options, unknown, {
      steps,
      penalties,
      component: "OD",
      basis: "own-damage premium (Package / SAOD grid)",
      summary: (o) => `HDFC ERGO grid, ${o.label}`,
    }) ??
    ({
      state: "unsupported",
      reason: "No rate cell matches this zone, slab and section.",
      citations: [tableHeader(zones[0])],
    } as Leg);

  if (leg.state === "resolved") {
    steps.push({
      kind: "result",
      description: `OD rate: ${pct(leg.ratePercent)} (${leg.summary}).`,
      citations: [leg.citation],
    });
  }
  return {
    OD: leg,
    TP: tp,
    steps,
    warnings,
    penalties,
    usedFacts: { OD: used, TP: used },
  };
}
