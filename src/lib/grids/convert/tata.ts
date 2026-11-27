import { createHash } from "node:crypto";
import {
  CONVERTER_VERSION,
  type TataRow,
  type TataRules,
} from "@/lib/grids/types";
import {
  cellNumber,
  cellText,
  colLetter,
  expectText,
  getSheet,
  GridLayoutError,
  loadWorkbook,
} from "@/lib/grids/xlsx";

export const TATA_FILE =
  "raters/tata-aig/march-2026/Tata AIG Standard Grid_Communication_Mar'26_F_v2_0212.xlsx";
const SHEET = "Pvtcar";
const GUIDE = "General Guidelines";

const BUSINESS = ["Brand New", "Renewal", "Rollover"] as const;
const FUELS = ["Diesel", "CNG", "Electric", "Other Than Diesel"] as const;
const SECTIONS = ["Package", "SAOD", "SATP"] as const;
const YNA = ["Yes", "No", "All"] as const;

function oneOf<T extends string>(
  file: string,
  addr: string,
  v: string | null,
  allowed: readonly T[],
): T {
  const hit = allowed.find(
    (a) => a.toLowerCase() === (v ?? "").trim().toLowerCase(),
  );
  if (!hit)
    throw new GridLayoutError(
      file,
      `${SHEET}!${addr}: "${v}" is not one of ${allowed.join(" / ")}`,
    );
  return hit;
}

/**
 * Reads every row of the private-car grid — including the SAOD/SATP rows hidden by the saved
 * autofilter (view state, not exclusions). Columns A–E (a stale "#REF!" list) are ignored.
 */
export async function convertTata(bytes: Uint8Array): Promise<TataRules> {
  const wb = await loadWorkbook(bytes);
  const ws = getSheet(wb, TATA_FILE, SHEET);
  const guide = getSheet(wb, TATA_FILE, GUIDE);

  const validityText = expectText(ws, TATA_FILE, "F1", "applicable from");
  const basisText = expectText(ws, TATA_FILE, "F2", "on OD Premium");
  const header: Record<string, string> = {
    G5: "Type",
    H5: "Business Type",
    I5: "Fuel Type",
    J5: "Section Text",
    K5: "NCB",
    L5: "Add On",
  };
  for (const [addr, text] of Object.entries(header))
    expectText(ws, TATA_FILE, addr, text);
  const payout = expectText(guide, TATA_FILE, "C7", "SATP on Net Premium");
  const rtoCluster = expectText(
    guide,
    TATA_FILE,
    "C10",
    "RTO Cluster identification",
  );

  // Cluster columns: from M (13) rightwards until the first empty header cell.
  const clusters: TataRules["clusters"] = [];
  for (let c = 13; c < 200; c++) {
    const name = cellText(ws, `${colLetter(c)}5`);
    if (!name) break;
    clusters.push({ name: name.trim(), col: colLetter(c) });
  }
  if (clusters.length < 40)
    throw new GridLayoutError(
      TATA_FILE,
      `expected ~55 cluster columns from M5, found ${clusters.length}`,
    );

  const rows: TataRow[] = [];
  for (let r = 6; r <= ws.rowCount; r++) {
    const type = cellText(ws, `G${r}`);
    if (!type) continue;
    const values = clusters.map(({ col }) => {
      const v = cellNumber(ws, `${col}${r}`);
      return v == null ? null : Math.round(v * 100000) / 100000;
    });
    rows.push({
      row: r,
      type: type.trim(),
      business: oneOf(TATA_FILE, `H${r}`, cellText(ws, `H${r}`), BUSINESS),
      fuel: oneOf(TATA_FILE, `I${r}`, cellText(ws, `I${r}`), FUELS),
      section: oneOf(TATA_FILE, `J${r}`, cellText(ws, `J${r}`), SECTIONS),
      ncb: oneOf(TATA_FILE, `K${r}`, cellText(ws, `K${r}`), YNA),
      addOn: oneOf(TATA_FILE, `L${r}`, cellText(ws, `L${r}`), YNA),
      values,
      hidden: Boolean(ws.getRow(r).hidden),
    });
  }
  if (rows.length < 500)
    throw new GridLayoutError(
      TATA_FILE,
      `expected ~560 rate rows, found ${rows.length}`,
    );

  const autofilter = (ws as unknown as { autoFilter?: unknown }).autoFilter;
  return {
    insurerId: "TATA_AIG",
    insurerName: "Tata AIG General Insurance",
    converterVersion: CONVERTER_VERSION,
    source: {
      file: TATA_FILE,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
    scope: {
      policyTypes: ["COMPREHENSIVE", "SAOD", "SATP"],
      vehicleClasses: ["PRIVATE_CAR"],
      notes:
        "Private car: Package, SAOD and SATP rows by Type × Business Type × Fuel × NCB × Add On, one rate per RTO cluster column.",
    },
    validity: {
      text: validityText,
      from: "2025-11-01",
      to: null,
      ref: { sheet: SHEET, cell: "F1" },
    },
    sheet: SHEET,
    basis: { text: basisText, ref: { sheet: SHEET, cell: "F2" } },
    guidelines: {
      payout: { text: payout, ref: { sheet: GUIDE, cell: "C7" } },
      rtoCluster: { text: rtoCluster, ref: { sheet: GUIDE, cell: "C10" } },
    },
    autofilter:
      typeof autofilter === "string"
        ? autofilter
        : autofilter
          ? JSON.stringify(autofilter)
          : null,
    clusters,
    rows,
  };
}
