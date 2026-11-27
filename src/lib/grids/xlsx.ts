import ExcelJS from "exceljs";

/** Thrown when a grid file no longer has the layout a converter relies on — fail loudly, never guess. */
export class GridLayoutError extends Error {
  constructor(file: string, detail: string) {
    super(`${file}: unexpected grid layout — ${detail}`);
    this.name = "GridLayoutError";
  }
}

export async function loadWorkbook(
  bytes: Uint8Array,
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  return wb;
}

/** A cell's displayed value as a primitive: cached formula results, rich text joined, errors → null. */
export function cellValue(
  ws: ExcelJS.Worksheet,
  addr: string,
): string | number | null {
  const v = ws.getCell(addr).value as unknown;
  return primitive(v);
}

function primitive(v: unknown): string | number | null {
  if (v == null) return null;
  if (typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return primitive(o.result);
    if ("richText" in o && Array.isArray(o.richText))
      return (o.richText as { text: string }[]).map((t) => t.text).join("");
    if ("text" in o) return primitive(o.text);
    if ("error" in o) return null;
  }
  return null;
}

export function cellText(ws: ExcelJS.Worksheet, addr: string): string | null {
  const v = cellValue(ws, addr);
  if (v == null) return null;
  const s = String(v);
  return s.trim() === "" ? null : s;
}

export function cellNumber(ws: ExcelJS.Worksheet, addr: string): number | null {
  const v = cellValue(ws, addr);
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)))
    return Number(v);
  return null;
}

export function getSheet(
  wb: ExcelJS.Workbook,
  file: string,
  name: string,
): ExcelJS.Worksheet {
  const ws = wb.getWorksheet(name);
  if (!ws)
    throw new GridLayoutError(
      file,
      `sheet "${name}" not found (sheets: ${wb.worksheets.map((w) => `"${w.name}"`).join(", ")})`,
    );
  return ws;
}

/** Asserts a header/label cell contains the expected text (case- and whitespace-insensitive). */
export function expectText(
  ws: ExcelJS.Worksheet,
  file: string,
  addr: string,
  expected: string,
): string {
  const actual = cellText(ws, addr) ?? "";
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  if (!norm(actual).includes(norm(expected))) {
    throw new GridLayoutError(
      file,
      `${ws.name}!${addr} should contain "${expected}" but is "${actual}"`,
    );
  }
  return actual;
}

/** 1 → A, 13 → M, 67 → BO. */
export function colLetter(n: number): string {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
