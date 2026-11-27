import { createHash } from "node:crypto";
import {
  CONVERTER_VERSION,
  type Band,
  type DigitRules,
  type DigitSatpRow,
} from "@/lib/grids/types";
import {
  cellNumber,
  cellText,
  expectText,
  getSheet,
  GridLayoutError,
  loadWorkbook,
} from "@/lib/grids/xlsx";

export const DIGIT_FILE =
  "raters/godigit/march-2026/Large Insurance Brokers Mar'26 - Shared.xlsx";
const RTO_SHEET = "4W  RTO"; // two spaces — as in the workbook
const SATP_SHEET = "4W SATP";
const NB_SHEET = "4W New Business 1+3";

/**
 * Cluster labels on the rate sheet can name two clusters ("Delhi/NCR", "AP TS_Good1/Good2") and differ
 * in case / trailing spaces from the RTO sheet ("AP TS_BAD" vs "AP TS_Bad "). Returns lower-cased names.
 */
export function expandClusterLabel(label: string): string[] {
  const parts = label
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  const first = parts[0] ?? "";
  const prefix = first.includes("_")
    ? first.slice(0, first.lastIndexOf("_") + 1)
    : "";
  return parts.map((p, i) =>
    (i > 0 && prefix && !p.includes("_") ? prefix + p : p).toLowerCase(),
  );
}

/** "Petrol<1000", "CNG 1000-1500", "Diesel>1500", "CNG" → fuel + cc band. null when not recognised. */
export function parseDigitSegment(
  segment: string,
): { fuel: DigitSatpRow["fuel"]; cc: Band } | null {
  const m = segment.trim().match(/^(petrol|diesel|cng)\s*(.*)$/i);
  if (!m) return null;
  const fuel = m[1].toUpperCase() as DigitSatpRow["fuel"];
  const rest = m[2].replace(/\s+/g, "").toLowerCase().replace(/cc$/, "");
  const label = segment.trim();
  let r: RegExpMatchArray | null;
  if (rest === "")
    return {
      fuel,
      cc: {
        label,
        min: null,
        minInclusive: false,
        max: null,
        maxInclusive: false,
      },
    };
  if ((r = rest.match(/^<(\d+)$/)))
    return {
      fuel,
      cc: {
        label,
        min: null,
        minInclusive: false,
        max: +r[1],
        maxInclusive: false,
      },
    };
  if ((r = rest.match(/^>(\d+)$/)))
    return {
      fuel,
      cc: {
        label,
        min: +r[1],
        minInclusive: false,
        max: null,
        maxInclusive: false,
      },
    };
  if ((r = rest.match(/^(\d+)-(\d+)$/)))
    return {
      fuel,
      cc: {
        label,
        min: +r[1],
        minInclusive: true,
        max: +r[2],
        maxInclusive: true,
      },
    };
  return null;
}

export async function convertDigit(bytes: Uint8Array): Promise<DigitRules> {
  const wb = await loadWorkbook(bytes);
  const rto = getSheet(wb, DIGIT_FILE, RTO_SHEET);
  const satp = getSheet(wb, DIGIT_FILE, SATP_SHEET);
  getSheet(wb, DIGIT_FILE, NB_SHEET);

  // ---- RTO → clusters (header row 2)
  expectText(rto, DIGIT_FILE, "B2", "RTO Code");
  expectText(rto, DIGIT_FILE, "C2", "4WTP");
  expectText(rto, DIGIT_FILE, "D2", "4W Package");
  expectText(rto, DIGIT_FILE, "E2", "4WSAOD");
  expectText(rto, DIGIT_FILE, "F2", "PLR");
  const rtoMap: DigitRules["mappings"]["rto"] = {};
  for (let r = 3; r <= rto.rowCount; r++) {
    const code = cellText(rto, `B${r}`)
      ?.replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase();
    if (!code) continue;
    if (rtoMap[code])
      throw new GridLayoutError(
        DIGIT_FILE,
        `duplicate RTO code ${code} at ${RTO_SHEET}!B${r}`,
      );
    rtoMap[code] = {
      tp: (cellText(rto, `C${r}`) ?? "").trim(),
      pkg: (cellText(rto, `D${r}`) ?? "").trim(),
      saod: (cellText(rto, `E${r}`) ?? "").trim(),
      plr: (cellText(rto, `F${r}`) ?? "").trim(),
      row: r,
    };
  }
  if (Object.keys(rtoMap).length < 1000)
    throw new GridLayoutError(
      DIGIT_FILE,
      `only ${Object.keys(rtoMap).length} RTO rows found`,
    );

  // ---- stand-alone TP rates (header row 2: Cluster | Segment | Age | Max CD2 | Note)
  expectText(satp, DIGIT_FILE, "B2", "Cluster");
  expectText(satp, DIGIT_FILE, "C2", "Segment");
  expectText(satp, DIGIT_FILE, "D2", "Age");
  expectText(satp, DIGIT_FILE, "E2", "Max CD2");
  expectText(satp, DIGIT_FILE, "F2", "Note");
  const rows: DigitSatpRow[] = [];
  for (let r = 3; r <= satp.rowCount; r++) {
    const clusterLabel = cellText(satp, `B${r}`);
    if (!clusterLabel) continue;
    const segment = cellText(satp, `C${r}`) ?? "";
    const seg = parseDigitSegment(segment);
    if (!seg)
      throw new GridLayoutError(
        DIGIT_FILE,
        `${SATP_SHEET}!C${r}: unrecognised segment "${segment}"`,
      );
    const ageLabel = (cellText(satp, `D${r}`) ?? "").trim();
    const age =
      ageLabel.toLowerCase() === "all"
        ? "ALL"
        : ageLabel === "<10"
          ? "LT10"
          : ageLabel === ">10"
            ? "GT10"
            : null;
    if (!age)
      throw new GridLayoutError(
        DIGIT_FILE,
        `${SATP_SHEET}!D${r}: unrecognised age "${ageLabel}"`,
      );
    const fraction = cellNumber(satp, `E${r}`);
    if (fraction == null || fraction < 0 || fraction > 1) {
      throw new GridLayoutError(
        DIGIT_FILE,
        `${SATP_SHEET}!E${r}: expected a fraction, got ${cellText(satp, `E${r}`)}`,
      );
    }
    rows.push({
      row: r,
      clusterLabel,
      clusters: expandClusterLabel(clusterLabel),
      segment,
      fuel: seg.fuel,
      cc: seg.cc,
      age,
      ageLabel,
      fraction: Math.round(fraction * 100000) / 100000,
      note: cellText(satp, `F${r}`)?.trim() ?? null,
    });
  }

  return {
    insurerId: "GO_DIGIT",
    insurerName: "Go Digit General Insurance",
    converterVersion: CONVERTER_VERSION,
    source: {
      file: DIGIT_FILE,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
    scope: {
      policyTypes: ["SATP"],
      vehicleClasses: ["PRIVATE_CAR"],
      notes:
        "Private car: stand-alone TP rates (sheet '4W SATP') for all business types. The workbook has no private-car package or SAOD rate sheet for renewal/rollover business; '4W New Business 1+3' does not state which premium its rate applies to.",
    },
    validity: {
      text: "Large Insurance Brokers Mar'26 (file name; no dates inside the workbook)",
      from: null,
      to: null,
      ref: { sheet: SATP_SHEET, cell: "B2" },
    },
    sheets: {
      rto: RTO_SHEET,
      satp: SATP_SHEET,
      newBusiness: NB_SHEET,
      all: wb.worksheets.map((w) => w.name),
    },
    mappings: { rto: rtoMap },
    rates: { satp: rows },
    exceptions: rows
      .filter((r) => r.note)
      .map((r) => ({
        id: `note-${r.row}`,
        text: r.note!,
        ref: { sheet: SATP_SHEET, cell: `F${r.row}` },
      })),
  };
}
