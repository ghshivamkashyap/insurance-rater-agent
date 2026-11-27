import { createHash } from "node:crypto";
import {
  CONVERTER_VERSION,
  type ReliancePcRow,
  type RelianceRules,
} from "@/lib/grids/types";
import {
  cellNumber,
  cellText,
  expectText,
  getSheet,
  GridLayoutError,
  loadWorkbook,
} from "@/lib/grids/xlsx";

export const RELIANCE_FILE =
  "raters/reliance-indusind/feb-2026/Reliance Broking Premier  FEB 26 Grid.xlsx";
const PC = "PRIVATE CAR COMP, SAOD & STP";
const RTO = "RTO List";
const MODELS = "Make Model wise segment";
const ENABLER = "Enabler, PO Guidelines & T&C";

/**
 * RTO List "Region_City" (col C) → row of the private-car sheet. The PC sheet's "RTO region" labels
 * (B3:B17) do not match the 74 Region_City values 1:1, so this is an explicit judgement table
 * (docs/ASSUMPTIONS.md A7): a region maps to the row whose label names it, its state, or its
 * "rest of" group. Regions no row names stay null → unsupported. A new Region_City in the
 * workbook makes the converter fail until it is added here.
 */
const REGION_TO_PC_ROW: Record<string, [number | null, string]> = {
  mumbai: [3, "row 3 names Mumbai"],
  pune: [3, "row 3 names Pune"],
  goa: [3, "row 3 names Goa"],
  rom: [4, "ROM = Rest of Maharashtra (row 4)"],
  nagpur: [4, "Maharashtra city other than Mumbai/Pune → Rest Of Maharashtra"],
  nashik: [4, "Maharashtra city other than Mumbai/Pune → Rest Of Maharashtra"],
  ahmednagar: [
    4,
    "Maharashtra city other than Mumbai/Pune → Rest Of Maharashtra",
  ],
  solapur: [4, "Maharashtra city other than Mumbai/Pune → Rest Of Maharashtra"],
  kolhapur: [
    4,
    "Maharashtra city other than Mumbai/Pune → Rest Of Maharashtra",
  ],
  aurangabad: [
    4,
    "Maharashtra city other than Mumbai/Pune → Rest Of Maharashtra",
  ],
  gandhidham: [5, "Gujarat city → row 5 'Gujrat'"],
  agartala: [14, "Tripura (North East) → row 14"],
  guwahati: [14, "Assam (North East) → row 14"],
  "guj 1": [5, "Gujarat region → row 5 'Gujrat'"],
  ahmedabad: [5, "Gujarat city → row 5 'Gujrat'"],
  vadodara: [5, "Gujarat city → row 5 'Gujrat'"],
  surat: [5, "Gujarat city → row 5 'Gujrat'"],
  rajkot: [5, "Gujarat city → row 5 'Gujrat'"],
  jamnagar: [5, "Gujarat city → row 5 'Gujrat'"],
  vapi: [5, "Gujarat city → row 5 'Gujrat'"],
  "madhya pradesh": [6, "row 6 names Madhya Pradesh"],
  bangalore: [7, "row 7 names Bangalore ('Banglore')"],
  hyderabad: [7, "row 7 names Hyderabad"],
  karnataka: [8, "rest of Karnataka → row 8 'rest of KA,TS,AP'"],
  mysore: [8, "Karnataka city other than Bangalore → row 8"],
  mangalore: [8, "Karnataka city other than Bangalore → row 8"],
  telangana: [8, "rest of Telangana → row 8"],
  "andhra pradesh": [8, "rest of Andhra Pradesh → row 8"],
  kerala: [9, "row 9 names Kerala"],
  cochin: [9, "Kerala city → row 9"],
  calicut: [9, "Kerala city → row 9"],
  thiruvananthapuram: [9, "Kerala city → row 9"],
  tamilnadu: [10, "row 10 names TamilNadu"],
  chennai: [10, "Tamil Nadu city → row 10"],
  coimbatore: [10, "Tamil Nadu city → row 10"],
  erode: [10, "Tamil Nadu city → row 10"],
  madurai: [10, "Tamil Nadu city → row 10"],
  delhi: [
    11,
    "row 11 names Delhi (the RTO List also places NCR RTOs such as UP16/HR26 in 'Delhi')",
  ],
  punjab: [12, "row 12 names Punjab"],
  ludhiana: [12, "Punjab city → row 12"],
  amritsar: [12, "Punjab city → row 12"],
  "hp and jammu": [12, "row 12 names HP and JK"],
  shimla: [12, "Himachal Pradesh city → row 12"],
  jammu: [12, "Jammu & Kashmir → row 12"],
  srinagar: [12, "Jammu & Kashmir → row 12"],
  up1: [13, "Uttar Pradesh region → row 13 'UP, Haryana , Rajasthan'"],
  up2: [13, "Uttar Pradesh region → row 13"],
  lucknow: [13, "Uttar Pradesh city → row 13"],
  varanasi: [13, "Uttar Pradesh city → row 13"],
  haryana: [13, "row 13 names Haryana"],
  rajasthan: [13, "row 13 names Rajasthan"],
  jaipur: [
    13,
    "Rajasthan city → row 13 (the RTO List says WEST zone, but the PC sheet groups Rajasthan under NORTH)",
  ],
  "north east": [14, "row 14 names NE"],
  aizwal: [14, "Mizoram (North East) → row 14"],
  odisha: [14, "row 14 names Odisha"],
  cuttack: [14, "Odisha city → row 14"],
  bhubaneshwar: [14, "Odisha city → row 14"],
  rourkela: [14, "Odisha city → row 14"],
  chhattisgarh: [14, "row 14 names Chhattisgarh"],
  bihar: [15, "row 15 names Bihar"],
  patna: [15, "Bihar city → row 15"],
  jharkhand: [15, "row 15 names Jharkhand"],
  ranchi: [15, "Jharkhand city → row 15"],
  jamshedpur: [15, "Jharkhand city → row 15"],
  kolkata: [16, "row 16 names Kolkata"],
  "west bengal": [17, "row 17 names West Bengal"],
  siliguri: [17, "West Bengal city other than Kolkata → row 17"],
  uttarakhand: [null, "no private-car row names Uttarakhand"],
  dehradun: [null, "Uttarakhand — no private-car row names it"],
  chandigarh: [null, "no private-car row names Chandigarh"],
  pondicherry: [null, "no private-car row names Puducherry"],
  ladakh: [null, "no private-car row names Ladakh (row 12 names JK only)"],
};

function parseMonthTitle(text: string): {
  from: string | null;
  to: string | null;
} {
  const m = text.match(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'-]*(\d{2})\b/i,
  );
  if (!m) return { from: null, to: null };
  const month =
    [
      "jan",
      "feb",
      "mar",
      "apr",
      "may",
      "jun",
      "jul",
      "aug",
      "sep",
      "oct",
      "nov",
      "dec",
    ].indexOf(m[1].toLowerCase()) + 1;
  const year = 2000 + Number(m[2]);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${last}` };
}

function needNumber(re: RegExp, text: string, what: string): number {
  const m = text.match(re);
  if (!m)
    throw new GridLayoutError(
      RELIANCE_FILE,
      `could not read ${what} from "${text}"`,
    );
  return Number(m[1]);
}

export async function convertReliance(
  bytes: Uint8Array,
): Promise<RelianceRules> {
  const wb = await loadWorkbook(bytes);
  const pc = getSheet(wb, RELIANCE_FILE, PC);
  const rto = getSheet(wb, RELIANCE_FILE, RTO);
  const models = getSheet(wb, RELIANCE_FILE, MODELS);
  const enabler = getSheet(wb, RELIANCE_FILE, ENABLER);

  const title = expectText(pc, RELIANCE_FILE, "A1", "Old Business Grid");
  const header = {
    A2: expectText(pc, RELIANCE_FILE, "A2", "Zone"),
    B2: expectText(pc, RELIANCE_FILE, "B2", "RTO region"),
    C2: expectText(pc, RELIANCE_FILE, "C2", "Petrol"),
    D2: expectText(pc, RELIANCE_FILE, "D2", "Diesel"),
    E2: expectText(pc, RELIANCE_FILE, "E2", "SA OD"),
    F2: expectText(pc, RELIANCE_FILE, "F2", "STP"),
  };

  const pcRows: ReliancePcRow[] = [];
  let zone = "";
  for (let r = 3; r <= 17; r++) {
    zone = cellText(pc, `A${r}`)?.trim() || zone; // zone cells are merged vertically
    const label = cellText(pc, `B${r}`);
    const nums = ["C", "D", "E", "F"].map((c) => cellNumber(pc, `${c}${r}`));
    if (!label || nums.some((n) => n == null))
      throw new GridLayoutError(
        RELIANCE_FILE,
        `${PC}!A${r}:F${r} is not a complete rate row`,
      );
    const [petrol, diesel, saod, stp] = nums as number[];
    pcRows.push({
      row: r,
      zone,
      label: label.trim(),
      petrol,
      diesel,
      saod,
      stp,
    });
  }

  // ---- RTO List (header row 1)
  expectText(rto, RELIANCE_FILE, "A1", "Region_Code");
  expectText(rto, RELIANCE_FILE, "C1", "Region_City");
  expectText(rto, RELIANCE_FILE, "E1", "Zone");
  const rtoMap: RelianceRules["mappings"]["rto"] = {};
  const regionCities = new Set<string>();
  for (let r = 2; r <= rto.rowCount; r++) {
    const code = cellText(rto, `B${r}`)
      ?.replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase();
    const regionCity = cellText(rto, `C${r}`)?.trim();
    if (!code || !regionCity) continue;
    regionCities.add(regionCity.toLowerCase());
    // First occurrence wins; duplicates are rare and recorded by row for traceability.
    rtoMap[code] ??= {
      regionCity,
      marketType: cellText(rto, `D${r}`)?.trim() ?? "",
      zone: cellText(rto, `E${r}`)?.trim() ?? "",
      row: r,
    };
  }
  const regionToPcRow: RelianceRules["mappings"]["regionToPcRow"] = {};
  for (const rc of [...regionCities].sort()) {
    const entry = REGION_TO_PC_ROW[rc];
    if (!entry)
      throw new GridLayoutError(
        RELIANCE_FILE,
        `Region_City "${rc}" has no entry in REGION_TO_PC_ROW — decide which PC row covers it`,
      );
    regionToPcRow[rc] = { pcRow: entry[0], basis: entry[1] };
  }

  // ---- Make/model → segment
  expectText(models, RELIANCE_FILE, "A1", "MAKE");
  expectText(models, RELIANCE_FILE, "C1", "VEHICLE_SEGMENT");
  const modelMap: RelianceRules["mappings"]["models"] = {};
  for (let r = 2; r <= models.rowCount; r++) {
    const make = cellText(models, `A${r}`)?.trim();
    const model = cellText(models, `B${r}`)?.trim();
    const segment = cellText(models, `C${r}`)?.trim();
    if (!make || !model || !segment) continue;
    modelMap[`${make.toUpperCase()}|${model.toUpperCase()}`] ??= {
      make,
      model,
      segment,
      row: r,
    };
  }

  // ---- Terms & conditions (percentages read from the text, not hard-coded)
  const odOnly = expectText(pc, RELIANCE_FILE, "H2", "OD Premium");
  const smallCc = expectText(pc, RELIANCE_FILE, "H3", "CC");
  const zd = expectText(pc, RELIANCE_FILE, "H4", "ZD");
  const ew = expectText(pc, RELIANCE_FILE, "H5", "EW");
  const bundle = expectText(pc, RELIANCE_FILE, "H6", "Tyre");
  const cpa = expectText(enabler, RELIANCE_FILE, "A47", "CPA");

  return {
    insurerId: "RELIANCE",
    insurerName: "Reliance General Insurance (IndusInd General Insurance)",
    converterVersion: CONVERTER_VERSION,
    source: {
      file: RELIANCE_FILE,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
    scope: {
      policyTypes: ["COMPREHENSIVE", "SAOD", "SATP"],
      vehicleClasses: ["PRIVATE_CAR"],
      notes: `Private car OLD business (renewal/rollover) only — "${title}". Comprehensive by fuel column, SA OD and STP columns.`,
    },
    validity: {
      text: title,
      ...parseMonthTitle(title),
      ref: { sheet: PC, cell: "A1" },
    },
    sheets: { pc: PC, rto: RTO, models: MODELS, enabler: ENABLER },
    title: { text: title, ref: { sheet: PC, cell: "A1" } },
    columns: { petrol: "C", diesel: "D", saod: "E", stp: "F", header },
    pcRows,
    mappings: { rto: rtoMap, regionToPcRow, models: modelMap },
    exceptions: {
      odOnly: { text: odOnly, ref: { sheet: PC, cell: "H2" } },
      smallCc: {
        text: smallCc,
        ref: { sheet: PC, cell: "H3" },
        ccBelow: needNumber(/<\s*(\d+)\s*CC/i, smallCc, "the cc limit"),
        deltaPoints: -needNumber(
          /(\d+(?:\.\d+)?)\s*%\s*lesser/i,
          smallCc,
          "the reduction",
        ),
      },
      standaloneZd: { text: zd, ref: { sheet: PC, cell: "H4" } },
      extendedWarranty: { text: ew, ref: { sheet: PC, cell: "H5" } },
      addOnBundle: {
        text: bundle,
        ref: { sheet: PC, cell: "H6" },
        deltaPoints: needNumber(
          /(\d+(?:\.\d+)?)\s*%\s*Additional/i,
          bundle,
          "the add-on bonus",
        ),
      },
      cpa: {
        text: cpa,
        ref: { sheet: ENABLER, cell: "A47" },
        deltaPoints: -needNumber(
          /Else\s*(\d+(?:\.\d+)?)\s*%/i,
          cpa,
          "the CPA deduction",
        ),
      },
    },
  };
}
