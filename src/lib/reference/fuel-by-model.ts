import type { Fuel } from "@/lib/extract/parse";

/**
 * Fuel inference for policies that do not print the fuel type (decision Q2, docs/ASSUMPTIONS.md A5).
 * Used ONLY when the fuel changes the rate. The result is always labelled "inferred", lowers the
 * confidence, and the alternative rate is shown. Kept deliberately small: only models sold in India
 * with a single factory fuel. Extend with care and cite the basis.
 */
const SINGLE_FUEL_MODELS: {
  make: string;
  model: string;
  fuel: Fuel;
  basis: string;
}[] = [
  {
    make: "RENAULT",
    model: "KWID",
    fuel: "PETROL",
    basis:
      "the Renault Kwid has only been sold in India with petrol engines (0.8 L / 1.0 L)",
  },
  {
    make: "MAHINDRA",
    model: "BOLERO NEO",
    fuel: "DIESEL",
    basis:
      "the Mahindra Bolero Neo is sold only with the 1.5 L mHawk diesel engine",
  },
  {
    make: "MAHINDRA",
    model: "BOLERO",
    fuel: "DIESEL",
    basis: "the Mahindra Bolero is sold only with diesel engines",
  },
  {
    make: "TATA",
    model: "NEXON EV",
    fuel: "ELECTRIC",
    basis: "the Tata Nexon EV is battery-electric",
  },
  {
    make: "TATA",
    model: "TIAGO EV",
    fuel: "ELECTRIC",
    basis: "the Tata Tiago EV is battery-electric",
  },
  {
    make: "TATA",
    model: "PUNCH EV",
    fuel: "ELECTRIC",
    basis: "the Tata Punch EV is battery-electric",
  },
  {
    make: "MG",
    model: "COMET",
    fuel: "ELECTRIC",
    basis: "the MG Comet is battery-electric",
  },
  {
    make: "MG",
    model: "ZS EV",
    fuel: "ELECTRIC",
    basis: "the MG ZS EV is battery-electric",
  },
  {
    make: "MAHINDRA",
    model: "XUV400",
    fuel: "ELECTRIC",
    basis: "the Mahindra XUV400 is battery-electric",
  },
  {
    make: "BYD",
    model: "ATTO 3",
    fuel: "ELECTRIC",
    basis: "the BYD Atto 3 is battery-electric",
  },
];

/** Fuel words printed inside the model or variant text (e.g. "LXI CNG", "1.5 CRDi"). */
const VARIANT_TOKENS: { re: RegExp; fuel: Fuel; label: string }[] = [
  { re: /\bCNG\b/i, fuel: "CNG", label: "CNG" },
  {
    re: /\b(CRDI|DIESEL|TDI|DCI|D-?4D|MHAWK|DDIS|MULTIJET)\b/i,
    fuel: "DIESEL",
    label: "a diesel engine code",
  },
  { re: /\b(EV|ELECTRIC)\b/i, fuel: "ELECTRIC", label: "EV / electric" },
];

const norm = (s: string | null | undefined) =>
  (s ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function inferFuel(
  make: string | null,
  model: string | null,
  variant: string | null,
): { fuel: Fuel; basis: string } | null {
  const text = `${norm(model)} ${norm(variant)}`.trim();
  for (const t of VARIANT_TOKENS) {
    if (t.re.test(text))
      return {
        fuel: t.fuel,
        basis: `the model/variant printed on the policy ("${text}") contains ${t.label}`,
      };
  }
  const mk = norm(make);
  const md = norm(model);
  const hit = [...SINGLE_FUEL_MODELS]
    .sort((a, b) => b.model.length - a.model.length)
    .find(
      (m) =>
        mk.includes(m.make) &&
        (` ${md} `.includes(` ${m.model} `) || md.startsWith(m.model)),
    );
  return hit ? { fuel: hit.fuel, basis: hit.basis } : null;
}
