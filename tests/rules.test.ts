import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { convertAll } from "@/lib/grids/convert";
import {
  expandClusterLabel,
  parseDigitSegment,
} from "@/lib/grids/convert/digit";
import { parseSlabLabel } from "@/lib/grids/convert/hdfc";
import { convertReliance } from "@/lib/grids/convert/reliance";
import type {
  DigitRules,
  HdfcRules,
  RelianceRules,
  RuleFileBase,
  TataRules,
} from "@/lib/grids/types";
import { GridLayoutError } from "@/lib/grids/xlsx";
import { REFERENCE_DIR, REPO_ROOT } from "./helpers";

/**
 * The committed rules/*.json must be exactly what the converter produces from the original grid
 * files today (no hand edits, no drift), and each source file must match MANIFEST.json.
 */
let fresh: Record<string, RuleFileBase>;
const committed = (name: string) =>
  JSON.parse(
    readFileSync(path.join(REPO_ROOT, "rules", `${name}.json`), "utf8"),
  );

beforeAll(async () => {
  fresh = await convertAll(REFERENCE_DIR); // throws if a SHA-256 does not match the manifest
}, 120_000);

describe("rules/*.json", () => {
  it.each(["hdfc-ergo", "go-digit", "reliance", "tata-aig"])(
    "%s is reproducible from the original grid (no drift)",
    (name) => {
      expect(JSON.parse(JSON.stringify(fresh[name]))).toEqual(committed(name));
    },
  );

  it("HDFC: 2 zones × 5 slabs × 6 columns, zone map and footnotes", () => {
    const h = fresh["hdfc-ergo"] as HdfcRules;
    expect(h.rates).toHaveLength(60);
    const z2 = h.rates.filter(
      (r) => r.zone === 2 && r.slab.label === "<10k" && r.section === "PACKAGE",
    );
    expect(z2.map((r) => [r.fuel, r.ncb, r.percent])).toEqual([
      ["PETROL", "ANY", 15],
      ["NON_PETROL", "NCB", 15],
      ["NON_PETROL", "NO_NCB", 10],
    ]);
    const zone = (state: string, label: string) =>
      h.mappings.zones.find((z) => z.state === state && z.label === label)
        ?.zone;
    expect(zone("Haryana", "Haryana")).toBe(2);
    expect(zone("NCR", "NCR")).toBe(2);
    expect(zone("Delhi", "Delhi")).toBe(1);
    expect(zone("KARNATAKA", "BANGALORE")).toBe(1);
    expect(zone("KARNATAKA", "Rest of Karnataka")).toBe(2);
    expect(h.exceptions.map((e) => e.id)).toEqual([
      "slab-basis",
      "non-petrol",
      "new-business-ncb",
      "ev-hybrid-petrol",
    ]);
  });

  it("Go Digit: RTO → cluster and the SATP row for the sample", () => {
    const d = fresh["go-digit"] as DigitRules;
    expect(d.mappings.rto.UP78).toMatchObject({ tp: "UP_Bad", row: 1609 });
    expect(d.rates.satp.find((r) => r.row === 293)).toMatchObject({
      clusters: ["up_bad"],
      segment: "Petrol>1000",
      fraction: 0.295,
    });
  });

  it("Reliance: rows, RTO List trap (UP16 → Delhi), T&C numbers read from the cells", () => {
    const r = fresh.reliance as RelianceRules;
    expect(r.pcRows).toHaveLength(15);
    expect(r.pcRows.find((x) => x.row === 11)).toMatchObject({
      label: "Delhi",
      petrol: 22.5,
      diesel: 10,
      saod: 20,
      stp: 0,
    });
    expect(r.mappings.rto.UP16).toMatchObject({
      regionCity: "Delhi",
      row: 1253,
    });
    expect(r.mappings.regionToPcRow.delhi.pcRow).toBe(11);
    expect(r.mappings.regionToPcRow.chandigarh.pcRow).toBeNull();
    expect(r.exceptions.smallCc).toMatchObject({
      ccBelow: 1000,
      deltaPoints: -5,
    });
    expect(r.exceptions.addOnBundle.deltaPoints).toBe(2.5);
    expect(r.exceptions.cpa.deltaPoints).toBe(-1);
    expect(r.validity).toMatchObject({ from: "2026-01-01", to: "2026-01-31" });
  });

  it("Tata AIG: includes the rows hidden by the saved filter", () => {
    const t = fresh["tata-aig"] as TataRules;
    expect(t.clusters).toHaveLength(55);
    expect(t.rows).toHaveLength(560);
    expect(t.rows.filter((r) => r.hidden)).toHaveLength(308);
    const v = t.clusters.findIndex((c) => c.name === "DELHI");
    expect(t.clusters[v].col).toBe("V");
    expect(t.rows.find((r) => r.row === 511)).toMatchObject({
      type: "Compact",
      business: "Renewal",
      fuel: "CNG",
      section: "SATP",
      hidden: true,
    });
    expect(t.rows.find((r) => r.row === 511)!.values[v]).toBe(0.38);
  });

  it("fails loudly when a file does not have the expected layout", async () => {
    const digitBytes = new Uint8Array(
      readFileSync(
        path.join(
          REFERENCE_DIR,
          "raters/godigit/march-2026/Large Insurance Brokers Mar'26 - Shared.xlsx",
        ),
      ),
    );
    await expect(convertReliance(digitBytes)).rejects.toBeInstanceOf(
      GridLayoutError,
    );
  });
});

describe("label parsers", () => {
  it.each([
    ["<10k", { min: null, max: 10000, maxInclusive: false }],
    [
      ">10-50k",
      { min: 10000, minInclusive: false, max: 50000, maxInclusive: true },
    ],
    [">50k-1L", { min: 50000, max: 100000 }],
    [">2L", { min: 200000, max: null }],
  ])("HDFC slab %s", (label, expected) =>
    expect(parseSlabLabel(label)).toMatchObject(expected),
  );

  it.each([
    ["Delhi/NCR", ["delhi", "ncr"]],
    ["AP TS_Good1/Good2", ["ap ts_good1", "ap ts_good2"]],
    ["AP TS_Good1 ", ["ap ts_good1"]],
    ["JH_Bad/JH_Good", ["jh_bad", "jh_good"]],
  ])("Digit cluster label %j", (label, expected) =>
    expect(expandClusterLabel(label)).toEqual(expected),
  );

  it.each([
    ["Petrol<1000", "PETROL", { max: 1000, maxInclusive: false }],
    [
      "Petrol 1000-1500",
      "PETROL",
      { min: 1000, minInclusive: true, max: 1500, maxInclusive: true },
    ],
    ["CNG >1500", "CNG", { min: 1500, minInclusive: false }],
    ["Diesel", "DIESEL", { min: null, max: null }],
  ])("Digit segment %s", (seg, fuel, cc) => {
    const p = parseDigitSegment(seg)!;
    expect(p.fuel).toBe(fuel);
    expect(p.cc).toMatchObject(cc);
  });
});
