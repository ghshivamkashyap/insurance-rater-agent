import { createHash } from "node:crypto";
import { getDocumentProxy } from "unpdf";
import {
  CONVERTER_VERSION,
  type Band,
  type HdfcRate,
  type HdfcRules,
  type HdfcZoneEntry,
} from "@/lib/grids/types";
import { GridLayoutError } from "@/lib/grids/xlsx";

export const HDFC_FILE =
  "raters/hdfc-ergo/feb-2025/Pvt Car New Grid Eff 1st Feb'25 (HDFC ergo) 1.pdf";

interface Item {
  x: number;
  text: string;
}
interface Line {
  page: number;
  y: number;
  items: Item[];
  text: string;
}

/** Text items of every page grouped into lines (top to bottom), items left to right. */
async function readLines(bytes: Uint8Array): Promise<Line[]> {
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const lines: Line[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const byY = new Map<number, Item[]>();
      for (const it of content.items as {
        str: string;
        transform: number[];
      }[]) {
        if (!it.str?.trim()) continue;
        const y = Math.round(it.transform[5]);
        // merge items within 2pt vertically into the same line
        const key = [...byY.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
        byY.set(key, [
          ...(byY.get(key) ?? []),
          { x: it.transform[4], text: it.str.trim() },
        ]);
      }
      for (const [y, items] of [...byY.entries()].sort((a, b) => b[0] - a[0])) {
        items.sort((a, b) => a.x - b.x);
        lines.push({
          page: p,
          y,
          items,
          text: items.map((i) => i.text).join(" "),
        });
      }
    }
    return lines;
  } finally {
    await doc.loadingTask.destroy().catch(() => undefined);
  }
}

/** "10k" → 10000, "1L" → 100000, "2L" → 200000; a bare number takes `unit` from its partner. */
function amount(token: string, unitHint?: string): number {
  const m = token.trim().match(/^(\d+(?:\.\d+)?)\s*([kKlL])?$/);
  if (!m)
    throw new GridLayoutError(HDFC_FILE, `unrecognised slab amount "${token}"`);
  const unit = (m[2] ?? unitHint ?? "").toLowerCase();
  return Number(m[1]) * (unit === "k" ? 1_000 : unit === "l" ? 100_000 : 1);
}

/**
 * Slab labels as printed: "<10k", ">10-50k", ">50k-1L", ">1L-2L", ">2L". "<" excludes the bound, ">"
 * excludes the lower bound, an upper bound after "-" is inclusive. So exactly 10,000 falls in no slab
 * (the grid does not define it) and is treated as ambiguous by the resolver.
 */
export function parseSlabLabel(label: string): Band {
  const s = label.replace(/\s+/g, "");
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^<(.+)$/)))
    return {
      label,
      min: null,
      minInclusive: false,
      max: amount(m[1]),
      maxInclusive: false,
    };
  if ((m = s.match(/^>(.+?)-(.+)$/))) {
    const hi = m[2];
    const unit = hi.match(/[kKlL]$/)?.[0];
    return {
      label,
      min: amount(m[1], unit),
      minInclusive: false,
      max: amount(hi),
      maxInclusive: true,
    };
  }
  if ((m = s.match(/^>(.+)$/)))
    return {
      label,
      min: amount(m[1]),
      minInclusive: false,
      max: null,
      maxInclusive: false,
    };
  throw new GridLayoutError(HDFC_FILE, `unrecognised slab label "${label}"`);
}

const COLUMNS: Pick<HdfcRate, "section" | "fuel" | "ncb" | "column">[] = [
  {
    section: "PACKAGE",
    fuel: "PETROL",
    ncb: "ANY",
    column: "Package / Petrol / NCB & N-NCB",
  },
  {
    section: "PACKAGE",
    fuel: "NON_PETROL",
    ncb: "NCB",
    column: "Package / Non - Petrol / NCB",
  },
  {
    section: "PACKAGE",
    fuel: "NON_PETROL",
    ncb: "NO_NCB",
    column: "Package / Non - Petrol / N-NCB",
  },
  {
    section: "SAOD",
    fuel: "PETROL",
    ncb: "ANY",
    column: "SAOD / Petrol / NCB & N-NCB",
  },
  {
    section: "SAOD",
    fuel: "NON_PETROL",
    ncb: "NCB",
    column: "SAOD / Non -Petrol / NCB",
  },
  {
    section: "SAOD",
    fuel: "NON_PETROL",
    ncb: "NO_NCB",
    column: "SAOD / Non -Petrol / N-NCB",
  },
];

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function convertHdfc(bytes: Uint8Array): Promise<HdfcRules> {
  const lines = await readLines(bytes);
  const find = (re: RegExp) => lines.find((l) => re.test(l.text));

  const validity = find(/Effective from/i);
  if (!validity)
    throw new GridLayoutError(HDFC_FILE, `"Effective from" line not found`);
  for (const h of [
    /^Zone 1$/,
    /^Zone 2$/,
    /Package.*SAOD/,
    /NCB & N-NCB.*NCB.*N-NCB.*NCB & N-NCB.*NCB.*N-NCB/,
  ]) {
    if (!find(h))
      throw new GridLayoutError(HDFC_FILE, `rate-table header ${h} not found`);
  }

  // ---- rate tables
  const rates: HdfcRate[] = [];
  let zone: 1 | 2 | null = null;
  for (const l of lines) {
    const z = l.text.match(/^Zone ([12])$/);
    if (z) zone = Number(z[1]) as 1 | 2;
    const label = l.items[0]?.text ?? "";
    if (!/^[<>]\s*\d/.test(label) || l.items.length !== 7) continue;
    if (!zone)
      throw new GridLayoutError(
        HDFC_FILE,
        `slab row "${l.text}" before any "Zone" heading`,
      );
    const slab = parseSlabLabel(label);
    l.items.slice(1).forEach((it, i) => {
      const m = it.text.match(/^(\d+(?:\.\d+)?)%$/);
      if (!m)
        throw new GridLayoutError(
          HDFC_FILE,
          `expected a percentage in "${l.text}", got "${it.text}"`,
        );
      rates.push({
        zone: zone!,
        slab,
        ...COLUMNS[i],
        percent: Number(m[1]),
        page: l.page,
        row: `Zone ${zone} · ${label}`,
        printed: it.text,
      });
    });
  }
  if (rates.length !== 60)
    throw new GridLayoutError(
      HDFC_FILE,
      `expected 60 rate cells (2 zones × 5 slabs × 6 columns), found ${rates.length}`,
    );

  // ---- footnotes
  const notes = [
    { id: "slab-basis", re: /^Slab will be calculated/i },
    { id: "non-petrol", re: /^\*Non Petrol includes/i },
    { id: "new-business-ncb", re: /^#New Business/i },
    { id: "ev-hybrid-petrol", re: /^#\s*EV and Hybrid/i },
  ].map(({ id, re }) => {
    const l = find(re);
    if (!l) throw new GridLayoutError(HDFC_FILE, `footnote ${re} not found`);
    return { id, text: l.text, page: l.page };
  });

  // ---- zone map: columns Zone | State Name | Zone-1 | Zone-2 (p1 bottom → p2)
  const zones: HdfcZoneEntry[] = [];
  let inMap = false;
  let state: string | null = null;
  for (const l of lines) {
    if (
      /State Name/.test(l.text) &&
      /Zone-1/.test(l.text) &&
      /Zone-2/.test(l.text)
    ) {
      inMap = true;
      continue;
    }
    if (!inMap) continue;
    const col = (lo: number, hi: number) =>
      l.items
        .filter((i) => i.x >= lo && i.x < hi)
        .map((i) => i.text)
        .join(" ")
        .trim();
    const stateText = col(140, 260);
    const z1 = col(260, 420);
    const z2 = col(420, 10_000);
    if (stateText) state = stateText;
    if (!state || (!z1 && !z2)) continue;
    for (const [label, zn] of [
      [z1, 1],
      [z2, 2],
    ] as const) {
      if (!label) continue;
      const kind = /^rest of /i.test(label)
        ? "rest"
        : fold(label) === fold(state)
          ? "state"
          : "place";
      zones.push({ state, label, kind, zone: zn, page: l.page });
    }
  }
  if (zones.length < 30)
    throw new GridLayoutError(
      HDFC_FILE,
      `zone map looks incomplete (${zones.length} entries)`,
    );

  return {
    insurerId: "HDFC_ERGO",
    insurerName: "HDFC ERGO General Insurance",
    converterVersion: CONVERTER_VERSION,
    source: {
      file: HDFC_FILE,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
    scope: {
      policyTypes: ["COMPREHENSIVE", "SAOD"],
      vehicleClasses: ["PRIVATE_CAR"],
      notes:
        "Private car OD rates only: Package (comprehensive) and SAOD columns. No TP / SATP rate is published anywhere in the file.",
    },
    validity: {
      text: validity.text,
      from: "2025-02-01",
      to: null,
      ref: { page: validity.page, row: validity.text },
    },
    mappings: { zones },
    rates,
    exceptions: notes,
  };
}
