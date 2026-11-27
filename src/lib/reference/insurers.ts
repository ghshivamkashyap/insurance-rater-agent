/**
 * Canonical insurer ids and the name variants seen on policies. Insurers with a commission grid in
 * `data/reference/raters/` are marked `hasGrid`; the others are listed so the app can say
 * "no grid supplied for <recognised insurer>" instead of "unknown insurer".
 */
export interface InsurerRef {
  id: string;
  name: string;
  /** Distinctive name fragments; matched after folding (see foldName). */
  aliases: string[];
  hasGrid: boolean;
}

export const INSURERS: InsurerRef[] = [
  {
    id: "HDFC_ERGO",
    name: "HDFC ERGO General Insurance",
    aliases: ["hdfc ergo"],
    hasGrid: true,
  },
  {
    id: "GO_DIGIT",
    name: "Go Digit General Insurance",
    aliases: ["go digit", "godigit", "digit general"],
    hasGrid: true,
  },
  {
    id: "RELIANCE",
    name: "Reliance General Insurance (IndusInd General Insurance)",
    aliases: ["reliance general", "indusind general"],
    hasGrid: true,
  },
  {
    id: "TATA_AIG",
    name: "Tata AIG General Insurance",
    aliases: ["tata aig"],
    hasGrid: true,
  },
  {
    id: "ICICI_LOMBARD",
    name: "ICICI Lombard General Insurance",
    aliases: ["icici lombard"],
    hasGrid: false,
  },
  {
    id: "BAJAJ_ALLIANZ",
    name: "Bajaj Allianz / Bajaj General Insurance",
    aliases: ["bajaj allianz", "bajaj general"],
    hasGrid: false,
  },
  {
    id: "NEW_INDIA",
    name: "The New India Assurance",
    aliases: ["new india assurance"],
    hasGrid: false,
  },
  {
    id: "UNITED_INDIA",
    name: "United India Insurance",
    aliases: ["united india insurance"],
    hasGrid: false,
  },
  {
    id: "ORIENTAL",
    name: "The Oriental Insurance",
    aliases: ["oriental insurance"],
    hasGrid: false,
  },
  {
    id: "NATIONAL",
    name: "National Insurance Company",
    aliases: ["national insurance"],
    hasGrid: false,
  },
  {
    id: "SBI_GENERAL",
    name: "SBI General Insurance",
    aliases: ["sbi general"],
    hasGrid: false,
  },
  {
    id: "KOTAK",
    name: "Zurich Kotak General Insurance",
    aliases: ["kotak general", "zurich kotak"],
    hasGrid: false,
  },
  {
    id: "ROYAL_SUNDARAM",
    name: "Royal Sundaram General Insurance",
    aliases: ["royal sundaram"],
    hasGrid: false,
  },
  {
    id: "CHOLAMANDALAM",
    name: "Cholamandalam MS General Insurance",
    aliases: ["cholamandalam", "chola ms"],
    hasGrid: false,
  },
  {
    id: "FUTURE_GENERALI",
    name: "Generali Central (Future Generali) Insurance",
    aliases: ["future generali", "generali central"],
    hasGrid: false,
  },
  {
    id: "IFFCO_TOKIO",
    name: "IFFCO Tokio General Insurance",
    aliases: ["iffco tokio"],
    hasGrid: false,
  },
  {
    id: "UNIVERSAL_SOMPO",
    name: "Universal Sompo General Insurance",
    aliases: ["universal sompo"],
    hasGrid: false,
  },
  {
    id: "SHRIRAM",
    name: "Shriram General Insurance",
    aliases: ["shriram general"],
    hasGrid: false,
  },
  {
    id: "LIBERTY",
    name: "Liberty General Insurance",
    aliases: ["liberty general"],
    hasGrid: false,
  },
  {
    id: "MAGMA",
    name: "Magma General Insurance",
    aliases: ["magma hdi", "magma general"],
    hasGrid: false,
  },
  {
    id: "ACKO",
    name: "Acko General Insurance",
    aliases: ["acko"],
    hasGrid: false,
  },
  {
    id: "NAVI",
    name: "Navi General Insurance",
    aliases: ["navi general"],
    hasGrid: false,
  },
  {
    id: "ZUNO",
    name: "Zuno General Insurance",
    aliases: ["zuno", "edelweiss general"],
    hasGrid: false,
  },
  {
    id: "RAHEJA_QBE",
    name: "Raheja QBE General Insurance",
    aliases: ["raheja qbe"],
    hasGrid: false,
  },
];

/**
 * Lowercase, keep letters/digits only, and fold common OCR confusions (l/1/| → i, 0 → o) so that
 * "TATA AlG" and "TATA AIG" compare equal. Apply to both sides of every comparison.
 */
export function foldName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9|]/g, "")
    .replace(/[l1|]/g, "i")
    .replace(/0/g, "o");
}

/** Recognises an insurer from free text (e.g. "TATA AIG GENERAL INSURANCE CO.LTD."). */
export function matchInsurer(
  text: string | null | undefined,
): InsurerRef | null {
  if (!text) return null;
  const folded = foldName(text);
  // Longest alias first so "indusind general" wins over shorter, more generic fragments.
  const candidates = INSURERS.flatMap((ins) =>
    ins.aliases.map((a) => ({ ins, alias: foldName(a) })),
  ).sort((a, b) => b.alias.length - a.alias.length);
  return candidates.find((c) => folded.includes(c.alias))?.ins ?? null;
}
