/**
 * Pure parsers: printed text → typed values. No I/O, no LLM. Each returns null when the text cannot be
 * read with confidence — callers record that as "uncertain" instead of guessing.
 */

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/** "₹ 8,053.00", "Rs. 3,416", "-350.01" → 8053 / 3416 / 350.01 (sign dropped: amounts are magnitudes). */
export function parseAmount(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Math.abs(Number(m[0]));
  return Number.isFinite(n) ? n : null;
}

/** "35%", "25 %", "(20)" → 35 / 25 / 20; only 0–100 is accepted. */
export function parsePercent(text: string | null | undefined): number | null {
  const n = parseAmount(text);
  return n != null && n >= 0 && n <= 100 ? n : null;
}

/** "1086 CC", "1,493", "998" → integer cc. Electric ratings ("30 KW") are not cc → null. */
export function parseCc(text: string | null | undefined): number | null {
  if (!text || /\bk\s*w\b/i.test(text)) return null;
  const n = parseAmount(text);
  return n != null && n >= 50 && n <= 10_000 ? Math.round(n) : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Two-digit years ("22-Dec-25") are 20yy; four-digit years are taken as printed ("0001" stays year 1). */
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCFullYear(y); // Date.UTC maps years 0–99 to 1900–1999; force the real year
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  )
    return null;
  return `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`;
};

/**
 * Indian policy dates → ISO yyyy-mm-dd. Accepts dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, dd-Mon-yyyy,
 * dd-Mon-yy, "29 Mar, 2026 00:01 hrs", "Mar 29, 2026", yyyy-mm-dd. Day-first for numeric dates (Indian
 * convention). Years before 1950 are treated as placeholders (e.g. "0001-01-01") → null.
 */
export function parseDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const s = text.trim();
  let m: RegExpMatchArray | null;
  let out: string | null = null;
  if ((m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)))
    out = iso(year(m[1]), +m[2], +m[3]);
  else if ((m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/)))
    out = iso(year(m[3]), +m[2], +m[1]);
  else if (
    (m = s.match(/\b(\d{1,2})[\s-]*([A-Za-z]{3,9})[\s,.-]*(\d{4}|\d{2})\b/))
  ) {
    const mon = MONTHS[m[2].toLowerCase().slice(0, 3)];
    if (mon) out = iso(year(m[3]), mon, +m[1]);
  } else if ((m = s.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/))) {
    const mon = MONTHS[m[1].toLowerCase().slice(0, 3)];
    if (mon) out = iso(year(m[3]), mon, +m[2]);
  }
  if (out && Number(out.slice(0, 4)) < 1950) return null;
  return out;
}

/** "2023", "OCT-2020", "02/11/2011" → year; placeholders like "0001-01-01" or future years → null. */
export function parseYear(
  text: string | null | undefined,
  maxYear = new Date().getUTCFullYear() + 1,
): number | null {
  if (!text) return null;
  const all = [...text.matchAll(/\b(\d{4})\b/g)].map((m) => Number(m[1]));
  const y = all.find((n) => n >= 1950 && n <= maxYear);
  return y ?? null;
}

/** Whole days from `a` to `b` (ISO dates), b − a. */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );
}

export interface Registration {
  /** Upper-case, no separators: "HR26FB8239". */
  compact: string;
  stateCode: string | null;
  /** District number as printed (no padding): "26", "9". */
  district: string | null;
  series: string | null;
  /** RTO code used by grids: state + 2-digit district, e.g. "HR26", "DL09". */
  rtoCode: string | null;
  /** Delhi-style code with the vehicle-category letter, e.g. "DL9C" (null when not applicable). */
  rtoCodeSeries: string | null;
  bharatSeries: boolean;
}

/**
 * "HR-26-FB-8239" → HR / 26 / HR26; "DL 9C AB 2893" → DL / 9 / DL09 (+ "DL9C");
 * "22BH1234AA" (Bharat series) → no state. Returns null when the text is not a registration number.
 */
export function parseRegistration(
  text: string | null | undefined,
): Registration | null {
  if (!text) return null;
  const compact = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const bh = compact.match(/^(\d{2})BH(\d{4})([A-Z]{1,2})$/);
  if (bh) {
    return {
      compact,
      stateCode: null,
      district: null,
      series: null,
      rtoCode: null,
      rtoCodeSeries: null,
      bharatSeries: true,
    };
  }
  const m = compact.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/);
  if (!m) return null;
  const [, stateCode, district, series] = m;
  const rtoCode = `${stateCode}${district.padStart(2, "0")}`;
  const rtoCodeSeries =
    stateCode === "DL" && series ? `DL${Number(district)}${series[0]}` : null;
  return {
    compact,
    stateCode,
    district,
    series: series || null,
    rtoCode,
    rtoCodeSeries,
    bharatSeries: false,
  };
}

export type PolicyType = "COMPREHENSIVE" | "SATP" | "SAOD";

/** Policy title → type. Order matters: "liability only" and "stand-alone OD" before generic words. */
export function normalizePolicyType(
  text: string | null | undefined,
): PolicyType | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (
    /liability\s*only|third[\s-]*party\s*only|stand[\s-]*alone\s*(tp|third)|\bsatp\b|\bact\s*only|\btp\s*only/.test(
      t,
    )
  )
    return "SATP";
  if (
    /stand[\s-]*alone\s*(od|own)|\bsaod\b|own\s*damage\s*only|\bod\s*only/.test(
      t,
    )
  )
    return "SAOD";
  if (/comprehensive|package|bundled|\bcomp\b/.test(t)) return "COMPREHENSIVE";
  return null;
}

export type Fuel = "PETROL" | "DIESEL" | "CNG" | "LPG" | "ELECTRIC" | "HYBRID";

/** Printed fuel → canonical. Bi-fuel petrol+CNG counts as CNG (grids rate it as CNG). */
export function normalizeFuel(text: string | null | undefined): Fuel | null {
  if (!text) return null;
  const t = text.toLowerCase().trim();
  if (/hybrid/.test(t)) return "HYBRID";
  if (/electric|battery|\bev\b|\bbev\b/.test(t)) return "ELECTRIC";
  if (/cng/.test(t)) return "CNG";
  if (/lpg/.test(t)) return "LPG";
  if (/diesel/.test(t) || t === "d") return "DIESEL";
  if (/petrol|gasoline/.test(t) || t === "p") return "PETROL";
  return null;
}

export type VehicleClass = "PRIVATE_CAR" | "TWO_WHEELER" | "COMMERCIAL";

/** From any printed hint (class field, policy title, body type), most specific first. */
export function normalizeVehicleClass(
  ...texts: (string | null | undefined)[]
): VehicleClass | null {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (!t) return null;
  if (/two[\s-]*wheeler|motor\s*cycle|scooter|\b2w\b|\btw\b/.test(t))
    return "TWO_WHEELER";
  if (
    /goods\s*carrying|passenger\s*carrying|commercial|taxi|\bgcv\b|\bpcv\b|\bmisc/.test(
      t,
    )
  )
    return "COMMERCIAL";
  if (
    /private\s*car|pvt\.?\s*car|hatch\s*back|sedan|\bsuv\b|\bmuv\b|\bmpv\b|saloon|coupe/.test(
      t,
    )
  )
    return "PRIVATE_CAR";
  return null;
}
