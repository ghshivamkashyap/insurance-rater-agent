/**
 * Shapes of the converted rule files in `rules/*.json`. Every rule file is produced by
 * `scripts/convert-grids.ts` from an original grid in `data/reference/raters/` and keeps the same
 * top-level keys (insurerId, source, scope, validity, mappings, rates, exceptions); the inside of
 * mappings/rates is grid-specific. Every number carries the cell (XLSX) or page + row (PDF) it came from.
 */

export const CONVERTER_VERSION = "1";

export interface RuleSource {
  /** Path relative to data/reference/, e.g. "raters/hdfc-ergo/feb-2025/…pdf". */
  file: string;
  sha256: string;
}

export interface CellRef {
  sheet: string;
  cell: string;
}

export interface RuleFileBase {
  insurerId: string;
  insurerName: string;
  converterVersion: string;
  source: RuleSource;
  scope: {
    policyTypes: ("COMPREHENSIVE" | "SATP" | "SAOD")[];
    vehicleClasses: "PRIVATE_CAR"[];
    notes: string;
  };
  /** What the grid says about when it applies. from/to are ISO dates when stated or implied. */
  validity: {
    text: string;
    from: string | null;
    to: string | null;
    ref: CellRef | { page: number; row: string };
  };
}

/** A premium or cc band with explicit boundary behaviour. */
export interface Band {
  label: string;
  min: number | null;
  minInclusive: boolean;
  max: number | null;
  maxInclusive: boolean;
}

// ------------------------------------------------------------------ HDFC ERGO (PDF)

export interface HdfcZoneEntry {
  /** State as printed in the "State Name" column. */
  state: string;
  /** Label as printed in the Zone-1 / Zone-2 column (state name, "Rest of …", or a city/district). */
  label: string;
  kind: "state" | "rest" | "place";
  zone: 1 | 2;
  page: number;
}

export interface HdfcRate {
  zone: 1 | 2;
  slab: Band;
  section: "PACKAGE" | "SAOD";
  fuel: "PETROL" | "NON_PETROL";
  /** ANY = the "NCB & N-NCB" column. */
  ncb: "ANY" | "NCB" | "NO_NCB";
  percent: number;
  page: number;
  row: string;
  column: string;
  printed: string;
}

export interface HdfcRules extends RuleFileBase {
  mappings: { zones: HdfcZoneEntry[] };
  rates: HdfcRate[];
  exceptions: { id: string; text: string; page: number }[];
}

// ------------------------------------------------------------------ Go Digit (XLSX)

export interface DigitRtoEntry {
  tp: string;
  pkg: string;
  saod: string;
  plr: string;
  row: number;
}

export interface DigitSatpRow {
  row: number;
  clusterLabel: string;
  /** Lower-cased, trimmed cluster names this row applies to (compound labels expanded). */
  clusters: string[];
  segment: string;
  fuel: "PETROL" | "DIESEL" | "CNG";
  cc: Band;
  age: "ALL" | "LT10" | "GT10";
  ageLabel: string;
  fraction: number;
  note: string | null;
}

export interface DigitRules extends RuleFileBase {
  sheets: { rto: string; satp: string; newBusiness: string; all: string[] };
  mappings: { rto: Record<string, DigitRtoEntry> };
  rates: { satp: DigitSatpRow[] };
  exceptions: { id: string; text: string; ref: CellRef }[];
}

// ------------------------------------------------------------------ Reliance (XLSX)

export interface ReliancePcRow {
  row: number;
  zone: string;
  label: string;
  petrol: number;
  diesel: number;
  saod: number;
  stp: number;
}

export interface RelianceRules extends RuleFileBase {
  sheets: { pc: string; rto: string; models: string; enabler: string };
  title: { text: string; ref: CellRef };
  columns: {
    petrol: string;
    diesel: string;
    saod: string;
    stp: string;
    header: Record<string, string>;
  };
  pcRows: ReliancePcRow[];
  mappings: {
    rto: Record<
      string,
      { regionCity: string; marketType: string; zone: string; row: number }
    >;
    /** Region_City (RTO List col C) → PC sheet row. Judgement table (see docs/ASSUMPTIONS.md A7). */
    regionToPcRow: Record<string, { pcRow: number | null; basis: string }>;
    models: Record<
      string,
      { make: string; model: string; segment: string; row: number }
    >;
  };
  exceptions: {
    odOnly: { text: string; ref: CellRef };
    smallCc: {
      text: string;
      ref: CellRef;
      ccBelow: number;
      deltaPoints: number;
    };
    standaloneZd: { text: string; ref: CellRef };
    extendedWarranty: { text: string; ref: CellRef };
    addOnBundle: { text: string; ref: CellRef; deltaPoints: number };
    cpa: { text: string; ref: CellRef; deltaPoints: number };
  };
}

// ------------------------------------------------------------------ Tata AIG (XLSX)

export interface TataRow {
  row: number;
  type: string;
  business: "Brand New" | "Renewal" | "Rollover";
  fuel: "Diesel" | "CNG" | "Electric" | "Other Than Diesel";
  section: "Package" | "SAOD" | "SATP";
  ncb: "Yes" | "No" | "All";
  addOn: "Yes" | "No" | "All";
  /** One fraction per cluster column, same order as `clusters`. */
  values: (number | null)[];
  hidden: boolean;
}

export interface TataRules extends RuleFileBase {
  sheet: string;
  basis: { text: string; ref: CellRef };
  guidelines: {
    payout: { text: string; ref: CellRef };
    rtoCluster: { text: string; ref: CellRef };
  };
  autofilter: string | null;
  clusters: { name: string; col: string }[];
  rows: TataRow[];
}
