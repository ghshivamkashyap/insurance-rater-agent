# CLAUDE.md — Insurance Rater Agent

> Project brief for Claude Code. Read this whole file before writing any code.
> If anything here conflicts with the official challenge text `data/reference/challenge.md`,
> **the challenge text wins** — note the conflict in `docs/ASSUMPTIONS.md`.
> Decisions taken so far are logged in §16 — do not re-open them without a strong reason.

---

## 0. Overview

### Reference data
`data/reference/` contains exactly the official challenge bundle (all SHA-256s verified against `MANIFEST.json`):
- `challenge.md` — the official task, output contract and evaluation weights (Accuracy 40, Traceability 25, Resilience 20, Engineering 15)
- `README.md`, `MANIFEST.json` (SHA-256 + size of every bundled file)
- `sample-policies/` — 4 motor policy PDFs. **All four are image-only scans: every page is one 1190×1684 image, no text layer.**
- `raters/` — 3 XLSX (Go Digit multi-sheet; Reliance; Tata AIG with 55 cluster columns) and 1 PDF (HDFC ERGO, 2 pages, has a text layer)

**There is no verification summary and no sample output JSON in the bundle.** Expected answers must be derived by hand
from the grid files in M0 (with exact cell/page citations) and written to `docs/expected-answers.md`.

### Purpose
The user's **own project**, intended to be reusable for document processing at their organisation — **not** a job
application, even though `challenge.md` is written as one. The challenge bundle is the starting spec and test data.
For real organisational use expect: real customer PII (data-handling approval for Gemini/Atlas), access control,
monthly grid updates / more insurers, and reuse of the pattern for other document types.

### What we are building
A web app where a user uploads a **motor insurance policy PDF**, and the app:
1. Extracts the policy facts (with page citations and uncertainty).
2. Looks up the **broker commission rate** from the insurer's commission grid — **separately for OD and TP**.
3. Returns `resolved`, `unsupported`, or `ambiguous`, with an exact citation for every fact, mapping and rate, plus a plain-language explanation.
4. Stores every upload and analysis durably so history survives refresh, browser close, restarts and redeploys.

### Priorities
1. **Accuracy** — correct facts and rates, **or the correct refusal**.
2. **Traceability** — every transformation and lookup is inspectable and cited.
3. **Resilience** — missing fields, exclusions, footnotes and unsupported segments are handled explicitly.
4. **Engineering quality** — readable code, meaningful tests, sensible boundaries, a useful README.

**Core requirement:** the hosted app must accept a **new** policy PDF (not just the samples), return a result, and keep history. Protect this path above everything else.

> A correct, evidenced "I cannot determine this rate from the supplied evidence" is a valid and valuable result. Refusing correctly is a feature, not a failure.

---

## 1. Domain primer

- **OD (Own Damage):** covers damage to the insured vehicle.
- **TP (Third Party):** covers legal liability to others.
- **Comprehensive / Package policy** = OD + TP.
- **Stand-alone TP (SATP)** = TP only. For SATP, OD is **"not applicable" — never 0**.
- Grids often pay **different rates for OD and TP**. Never apply one rate to the whole premium.
- **RTO code:** registration code (e.g. `MH01`, `DL3C`) — a geographic key mapped to zones/clusters.
- **CC:** engine capacity, usually bucketed into bands.
- **NCB:** No Claim Bonus percentage.
- **Business type:** new business, renewal, or rollover (switching from another insurer).
- **Premium slab:** a range bucket (e.g. OD premium 0–15k).
- **Segment:** an insurer-defined vehicle bucket (by model, fuel, engine size…).

### Sample policies
| # | Insurer | Policy type | Grid dimensions | Grid file type |
|---|---|---|---|---|
| 1 | HDFC ERGO | Comprehensive | zone × OD premium slab × fuel × NCB | PDF (2 pages) |
| 2 | Go Digit | Stand-alone TP | RTO cluster × fuel/engine-size segment | XLSX, multi-sheet |
| 3 | Reliance | Comprehensive | RTO zone × model segment × **exception footnote** | XLSX |
| 4 | Tata AIG | Stand-alone TP | cluster column × type × business type × fuel × section | XLSX, 55 cluster columns |

Expected answers: `docs/expected-answers.md` (written in M0 from the grid files, every value cited) is the source of golden
test values. **Never invent expected values**, and do not copy them from anywhere that is not traceable to a grid cell.
Note: "Tata AIG must show why no supported rate exists (TP-only coverage gap)" is **not** in the official `challenge.md`
(it came from an unofficial spec). Derive Tata's answer from the grid in M0. Known trap: the Tata `Pvtcar` sheet has a saved
autofilter on Section = "Package" that **hides the SAOD/SATP rows** — hidden rows are view state, not exclusions.

---

## 2. Non-negotiable rules

1. **Deterministic boundary.** The LLM (Gemini) is used **only for extraction** of facts from the policy PDF. Normalization, mapping and rate lookup are **pure TypeScript functions** — no LLM calls, no randomness, fully unit-testable.
2. **Never infer through a missing, declined, contradictory or out-of-scope rule.** If the lookup can't be completed with evidence, stop and return `unsupported` or `ambiguous` with the reason and citation.
3. **Cite everything:** policy page (+ exact quote) for each fact; grid source for each mapping; exact grid file + sheet + cell (XLSX) or page + row (PDF) for each rate. "Found in the grid" is not a citation.
4. **OD and TP are separate** results, each with its own applicability, state, rate and citation.
5. **Uncertainty is preserved.** A field that can't be found is `null` with a reason — never guessed, never defaulted.
6. **Durable storage only.** Nothing persisted on the server's local disk. No browser storage as source of truth. Everything in MongoDB Atlas.
   (Temporary files during one OCR job — page images in the OS temp dir — are allowed and deleted when the job ends.)
7. **Secrets never committed.** `.env.local` is gitignored; only `.env.example` (no real values) is committed.

---

## 3. Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js (latest, App Router) + TypeScript (strict), `output: "standalone"` |
| Runtime | Node.js 22 (local: v22.15). All API routes use `export const runtime = "nodejs"` (MongoDB driver needs Node) |
| Hosting | **Render — Docker web service**, auto-deployed from GitHub (see §16 for why not Vercel) |
| Database | MongoDB Atlas (server 8.0), official `mongodb` driver; database `insurance_rater` |
| PDF storage | GridFS (bucket name `pdfs`) in the same Atlas database |
| LLM | Gemini via `@google/genai` — extraction only. Model pinned via `GEMINI_MODEL` (chosen in M2; never a `-latest` alias) |
| PDF text | `unpdf` for PDFs that have a text layer (page-by-page) |
| OCR | `poppler-utils` (`pdftoppm` → page PNGs) + `tesseract-ocr` (eng), installed in the Docker image; used for scanned PDFs so quotes can be verified |
| Background jobs | In-process worker started from `instrumentation.ts`; claims queued runs atomically in Mongo; requeues stale runs on boot |
| Validation | `zod` (also used for Gemini's response schema) |
| Grid conversion | `exceljs` in a one-off script (`scripts/convert-grids.ts`) |
| UI | Tailwind CSS + shadcn/ui |
| Client data | SWR (poll run status until done) |
| Tests | Vitest + `mongodb-memory-server` |

### Setup
The repo root is not empty (CLAUDE.md, data/), so scaffold in a temp folder and move the files in, or set up by hand:
```bash
npx create-next-app@latest <tmp>/app --ts --tailwind --eslint --app --src-dir --use-npm   # then move into repo root
npm i mongodb @google/genai zod unpdf swr
npm i -D vitest mongodb-memory-server exceljs tsx
npx shadcn@latest init
```
Local machine (Windows): Node 22, git, winget. **Not installed: Docker, tesseract, pdftoppm (poppler), gh.**
OCR is needed locally only to test quote verification; the pipeline must still work without it (quotes then flagged
"unverified: OCR unavailable"). Install with `winget install UB-Mannheim.TesseractOCR` + poppler when M2 needs it.

### Environment variables (`.env.local` locally — already created, git-ignored; same keys on Render)
```bash
MONGODB_URI=            # Atlas connection string (user provided; in .env.local only; never commit or print)
MONGODB_DB=insurance_rater
GEMINI_API_KEY=         # user provided; in .env.local only; never commit or print
GEMINI_MODEL=           # pinned model id, chosen in M2 by testing the 4 samples (key verified: gemini-3.5/3.6/3.7/3.8-flash available)
MAX_UPLOAD_MB=25        # largest sample is 10.4 MB
ACCESS_CODE=            # optional; if set, middleware requires it (cookie). Default: unset = open
```
Atlas → Network Access must allow `0.0.0.0/0` (Render free tier has no fixed outbound IPs). Connection + write access verified.

> Note: Google's docs examples have lagged behind `@google/genai` releases. Check the installed SDK's TypeScript types for the exact `generateContent` config shape (JSON response MIME type + response schema). Use `generateContent`, not the beta Interactions API.

---

## 4. Architecture

```
Browser
  │ multipart/form-data, one request (≤ MAX_UPLOAD_MB), upload progress via XHR
  ▼
POST /api/policies               → verify size + %PDF magic, compute sha256
                                   → GridFS → upsert policy (dedupe by sha256)
                                   → create run {status:"queued"} → return {runId, policyId} (202)
                                   → poke the worker
  │
  ▼
Worker (src/lib/worker.ts, started once from instrumentation.ts)
  loop: findOneAndUpdate oldest queued → processing (atomic claim) → processRun(runId)
  on boot: runs stuck in processing (container restarted / redeployed mid-job) → back to queued
  per-job timeout (6 min) → failed "timed out" (retryable)
  │
  ▼
processRun (src/lib/pipeline.ts)  status: queued → processing → done | failed
  1. load PDF bytes from GridFS
  2. page text: unpdf text layer; pages with no text → pdftoppm (300 dpi) + tesseract   → pages[] {text, source}
  3. Gemini extraction (PDF itself + page-tagged text)  → raw facts JSON
  4. zod validate (retry once on failure)
  5. verify quotes against page text (text layer or OCR) → quoteVerified + method per fact
  6. normalize facts (pure TS)                 → NormalizedFacts
  7. route to insurer rule set (alias table)   → or unsupported "no grid for insurer"
  8. resolve OD and TP (pure TS, rules/*.json) → RateResult × 2 + trace
  9. compute confidence + explanation (pure TS templates)
 10. save run (incl. page texts used for verification)
  │
  ▼
UI polls GET /api/runs/:id (SWR) → renders result
```

### Container (Render) constraints to design around
- **Free tier sleeps after ~15 min idle** (first request ~1 min). A sleep/redeploy can kill a job mid-run → the boot-time
  requeue picks it up again. README must tell reviewers about the cold start (or upgrade to Starter, $7/mo).
- **Ephemeral container disk.** Only OS temp files during a job; everything durable goes to Mongo/GridFS.
- **One Mongo client per process** (module-level singleton, also cached on `globalThis` for Next.js dev hot-reload).
- **No platform request-size or duration limit** → plain single-request upload; our own `MAX_UPLOAD_MB` and job timeout apply.
- **Stale runs:** `GET /api/runs` also marks runs stuck in `processing` > 6 min as `failed` ("timed out") so the UI never
  spins forever. Provide `POST /api/runs/:id/retry`.
- **Health:** `GET /api/health` reports Mongo connectivity, OCR availability (`tesseract`/`pdftoppm` on PATH), LLM configured — used as Render's health check.

---

## 5. Data model (MongoDB)

**`policies`**
```ts
{ _id, filename, sha256, sizeBytes, pageCount, gridfsId, uploadedAt }
// unique index on sha256 (same file uploaded twice → same policy, new run)
```

**`runs`**
```ts
{ _id, policyId, status: "queued"|"processing"|"done"|"failed",
  error?: string, attempts: number,
  result?: AnalysisResult,             // see §7
  meta: { model, promptVersion, rulesVersion, startedAt, finishedAt, durationMs },
  createdAt, updatedAt }
// index { createdAt: -1 }, index { policyId: 1 }
```

**GridFS bucket `pdfs`** — original PDF bytes, metadata `{ sha256, filename }`.
**`runs.pages`** (or a `run_pages` collection if documents get large) — page text used for quote verification, with its source (`text_layer` | `ocr`).
**`rate_limits`** — per-IP upload counter, TTL index.

---

## 6. Extraction (Gemini)

- Send the **PDF itself** (inline base64 if the request stays under Gemini's inline limit — the 10.4 MB Reliance sample is ~13.8 MB
  base64 — Files API otherwise) **plus** the page-tagged text (text layer or OCR):
  `=== PAGE 1 ===\n...text...\n=== PAGE 2 ===\n...`
- `temperature: 0`, JSON response MIME type, response schema from Zod.
- Prompt rules (store in `src/lib/extract/prompt.ts`, versioned as `PROMPT_VERSION`):
  - Extract only. Do **not** compute, guess or look up commission rates.
  - For every field return `value` (raw text as written), `page` (1-based), `quote` (exact verbatim snippet from that page that contains the value), `confidence` (0–1), `status` (`found` | `not_found` | `uncertain`), optional `note`.
  - If a field is absent, return `status: "not_found"`, `value: null`. Never fill with defaults.
  - If the document shows conflicting values, return `status: "uncertain"` and explain in `note`.
- Fields to extract:
  - `insurer`, `previousInsurer`, `businessType`, `policyType` (comprehensive / SATP / OD-only / other)
  - `vehicleMake`, `vehicleModel`, `variant`, `fuelType`, `cubicCapacity`, `manufactureYear`, `registrationNumber`, `rtoCode` (+ `rtoLocation` if printed)
  - `ncbPercent`, `policyStartDate`, `policyEndDate`, `vehicleClass` (private car / two-wheeler / commercial…)
  - `premium`: `odPremium` (state which OD figure: basic / net after NCB & discounts), `tpPremium` (basic TP), `paOwnerDriver`, `addOns`, `netPremium`, `gst`, `totalPremium`
- **Quote verification (deterministic):** normalize whitespace/case and check `quote` appears in that page's text
  (text layer, else OCR text). OCR text has character confusions (l/I/1, 0/O, ₹/Rs) — fold those on both sides before
  matching, and record the method (`text_layer` | `ocr`) on the citation. Set `quoteVerified: true|false`.
  If OCR is unavailable or cannot read the quote (e.g. faint grey text), set `quoteVerified: false` with a note
  (`"OCR unavailable"` / `"quote not found in OCR text"`) and reduce confidence. Never let verification change a value.
- **Normalization (pure TS, `src/lib/normalize/`)**: fuel synonyms (`Petrol`, `PETROL`, `P` → `PETROL`; CNG/LPG bi-fuel handling explicit), CC → integer, RTO from registration number (`MH 01 AB 1234` → `MH01`) with a cross-check against the extracted `rtoCode`, NCB → number, premiums → numbers (strip ₹, commas), insurer name → canonical id via alias table. Every normalization is recorded as a trace step.
- Failure handling: encrypted PDF, zero pages, Gemini error/timeout, schema failure after retry → run `failed` with a clear human-readable `error`.

---

## 7. Result schema (`AnalysisResult`)

Align field names with the sample JSON in the reference spec where sensible — the schema may differ as long as applicability, evidence and uncertainty are explicit.

```ts
type Citation =
  | { kind: "policy"; page: number; quote: string; quoteVerified: boolean; verifiedBy?: "text_layer" | "ocr" }
  | { kind: "grid_xlsx"; file: string; sheet: string; cell: string; value?: string }
  | { kind: "grid_pdf"; file: string; page: number; row: string; column?: string; value?: string }
  | { kind: "rule_note"; file: string; sheet?: string; page?: number; cell?: string; text: string };

type Fact<T> = {
  value: T | null; raw: string | null;
  status: "found" | "not_found" | "uncertain";
  confidence: number; citation: Citation | null; note?: string;
};

type ComponentResult = {
  component: "OD" | "TP";
  applicability: "applicable" | "not_applicable" | "unknown";
  state: "resolved" | "unsupported" | "ambiguous";
  ratePercent: number | null;          // null unless resolved
  rateCitation: Citation | null;       // exact sheet+cell or page+row
  reason: string | null;               // required when not resolved
  candidates?: { ratePercent: number; citation: Citation }[]; // for ambiguous
  confidence: number;
};

type TraceStep = {
  n: number;
  kind: "extract" | "normalize" | "route" | "map" | "match" | "exception" | "stop" | "result";
  description: string;                 // plain language
  input?: unknown; output?: unknown;
  citations: Citation[];
};

type AnalysisResult = {
  overallState: "resolved" | "unsupported" | "ambiguous";
  insurerGrid: { insurerId: string; ruleFile: string; sourceFile: string; sha256: string } | null;
  facts: Record<string, Fact<unknown>>;
  components: { OD: ComponentResult; TP: ComponentResult };
  trace: TraceStep[];
  explanation: string;                 // short plain-language summary, generated from the trace (template, not LLM)
  warnings: string[];
};
```

**Overall state rule:** `resolved` only if every *applicable* component is resolved; `ambiguous` if any applicable component is ambiguous; otherwise `unsupported`. A `not_applicable` component never makes the run fail.

**Confidence rule (document it in README):** component confidence = min(confidence of the facts used in that lookup), × 0.7 if any of those facts has `quoteVerified: false`; 0 when not resolved. Keep it simple and explainable.

---

## 8. Grid rules and the resolver

### 8.1 Convert grids once, commit the output
- `scripts/convert-grids.ts` (run with `tsx`) reads each XLSX with `exceljs` and writes `rules/<insurer>.json`.
- The HDFC ERGO grid is a **PDF**: extract text with unpdf, build the JSON semi-manually, and record page + row/column labels for every rate. Hand-verify every number against the PDF.
- Every rule file records the source file name and its **SHA-256** (must match the manifest).
- Write `docs/grid-notes.md`: for each grid, what the axes mean, footnotes, declined/excluded segments, scope (which policy types/vehicle classes it covers), boundary conventions for slabs, and every assumption made.

### 8.2 Rule file shape (adapt per grid, keep the same top-level keys)
```jsonc
{
  "insurerId": "HDFC_ERGO",
  "aliases": ["HDFC ERGO General Insurance", "HDFC ERGO"],
  "source": { "file": "raters/<file>", "sha256": "<from manifest>" },
  "scope": { "policyTypes": ["COMPREHENSIVE"], "vehicleClasses": ["PRIVATE_CAR"], "notes": "..." },
  "mappings": {
    "rtoToZone": [ { "match": "MH01", "zone": "A", "citation": { "kind": "grid_xlsx", "sheet": "...", "cell": "B12" } } ]
  },
  "rates": [
    { "when": { "zone": "A", "fuel": "PETROL", "odPremiumSlab": [0, 15000], "ncb": "YES" },
      "od": 0.0, "tp": 0.0,
      "citation": { "kind": "grid_pdf", "page": 1, "row": "Zone A / 0-15k", "column": "Petrol, NCB" } }
  ],
  "exceptions": [ { "id": "footnote-1", "when": { }, "effect": "override|decline", "text": "...", "citation": { } } ],
  "declined":   [ { "when": { }, "reason": "...", "citation": { } } ]
}
```
(Values above are placeholders — real values come only from the grid files.)

### 8.3 Resolver semantics (`src/lib/rating/`) — pure functions
`resolve(facts: NormalizedFacts, rules: RuleSet): { OD: ComponentResult; TP: ComponentResult; trace: TraceStep[] }`

Order of checks, each producing a trace step:
1. **Route:** canonical insurer → rule set. No rule set → both components `unsupported` ("no commission grid supplied for insurer X").
2. **Applicability:** from `policyType`. SATP → OD `not_applicable`. Unknown policy type → `ambiguous`.
3. **Scope:** policy type / vehicle class not covered by the grid → `unsupported` with the grid's scope cited — prove it by citing what the grid *does* cover. Before declaring a scope gap, check hidden rows/sheets and saved filters: a row hidden by a filter is still in scope.
4. **Required facts:** each grid dimension needs its fact. Missing or `uncertain` → `ambiguous`, naming the missing fact.
5. **Mappings** (RTO → zone/cluster, model → segment, CC → band): exact match after normalization only. No match → `unsupported` (or `ambiguous` if the fact itself is uncertain). Multiple conflicting matches → `ambiguous` with all candidates cited. **No fuzzy matching.**
6. **Declines/exclusions:** a matching declined rule → `unsupported` with citation.
7. **Exceptions/footnotes:** apply before the base rate; record the footnote text and citation (Reliance pattern).
8. **Rate match:** exactly one matching rate row → `resolved` with exact cell/page citation. Zero → `unsupported`. More than one with different rates → `ambiguous`.
9. **Slab boundaries:** use the grid's stated convention; if the value sits on a boundary the grid doesn't define → `ambiguous`.

When a grid's meaning is genuinely unclear, choose the safer outcome (`ambiguous`/`unsupported`), record the assumption in `docs/ASSUMPTIONS.md`, and surface it in `warnings`.

---

## 9. API routes

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/policies` | Multipart upload (field `file`); reject non-PDF (415) / too large (413); GridFS + policy upsert + queued run → `{runId, policyId}` (202) |
| GET | `/api/runs` | History list (paginated, newest first); sweeps stale runs |
| GET | `/api/runs/:id` | Run status + full result |
| POST | `/api/runs/:id/retry` | Re-run analysis for the same policy (new run) |
| GET | `/api/files/:policyId` | Stream PDF from GridFS (`Content-Type: application/pdf`, inline) |
| GET | `/api/health` | Checks Mongo connectivity (for monitoring and the README) |

Validate all inputs with Zod. Return clear JSON errors. Basic per-IP rate limit on upload (Mongo counter with TTL) to protect the Gemini quota.

---

## 10. UI

**`/` — Upload + History**
- Drag-and-drop / file picker (PDF only, size limit shown), upload progress bar (XHR `upload.onprogress`).
- History table: filename, insurer, policy type, OD (state + %), TP (state + %), overall state badge, status, created time. Click → run page. Data comes from the API (survives refresh/redeploy).

**`/runs/[id]` — Result**
- Header: filename, overall state badge (green resolved / amber ambiguous / grey-red unsupported), status, re-run button.
- **OD card and TP card:** applicability, state, rate %, exact grid citation, reason (if not resolved), confidence, candidates (if ambiguous).
- **Facts table:** field, value, status, confidence, page link (`/api/files/:policyId#page=N` opens the PDF at that page), quote, ✓/✗ quote verified.
- **Lookup trace:** numbered steps in plain language, each with its citations.
- **Explanation** paragraph and **warnings**.
- "Download JSON" button for the full `AnalysisResult`.
- While processing: polling with a clear progress state; on failure: the error message + retry.

Keep it clean and readable — users verify results through this screen.

---

## 11. Tests (Vitest)

- **Rating (most important):** golden tests for all 4 sample policies using recorded extraction fixtures (`tests/fixtures/extraction/*.json`) → expected OD/TP states, rates and citations from `docs/expected-answers.md`. Tata AIG asserts whatever M0 proves from the grid (with its reason).
- **Resolver edge cases:** missing fact → `ambiguous`; uncertain fact → `ambiguous`; SATP → OD `not_applicable` (not 0); unknown insurer → `unsupported`; declined segment → `unsupported`; two conflicting rows → `ambiguous` with candidates; slab boundary values; footnote exception applied.
- **Normalization:** fuel synonyms, RTO from registration number, premium parsing, insurer aliases.
- **Quote verification:** match, whitespace/case differences, mismatch, no text layer.
- **Storage (mongodb-memory-server):** save policy + PDF to GridFS + run; open a **fresh client**; read everything back; PDF bytes identical (sha256 match); sha256 dedupe works; stale-run sweep works.
- No live Gemini calls in tests.

Scripts in `package.json`: `dev`, `build`, `start`, `lint`, `test`, `convert-grids`, `samples`.
- `npm run samples` regenerates `outputs/<sample>.json` and `outputs/<sample>.trace.md` for all 4 samples from fixtures (deterministic). `npm run samples -- --live` calls Gemini and refreshes the fixtures.

---

## 12. Repository contents

- `README.md`: what it does, live URL, how to use, local setup, env vars, deployment (Render Docker + Atlas steps, cold-start note), **where PDFs and analyses are stored and how history persists** (Atlas collections + GridFS; nothing on server disk or in browser storage), how to run tests, confidence rule, known limitations.
- `docs/ARCHITECTURE.md`: short note on architecture, assumptions, failure modes, trade-offs (LLM vs deterministic boundary, OCR
  for quote verification, in-process worker vs an external queue, container vs serverless, free-tier sleep).
- `docs/ASSUMPTIONS.md`, `docs/grid-notes.md`, `docs/expected-answers.md`.
- `Dockerfile` (Node 22 + poppler-utils + tesseract-ocr, Next.js standalone) and `render.yaml`.
- `outputs/`: structured outputs + decision traces for all 4 samples.
- `rules/`: converted grids with citations and source hashes.
- `.env.example`; `.gitignore` includes `.env*.local`. Keep the sample files in `data/reference/` in the repo so tests run.

---

## 13. Build order (milestones)

Commit at the end of each milestone. Run `npm test` and `npm run build` before each commit.

**M0 — Understand the inputs (docs only, no app code)**
- Read `challenge.md` and every grid in full: all sheets (incl. hidden), hidden rows/columns, saved autofilters, merged cells,
  footnotes/T&C text, mapping tables (RTO → zone/cluster, model → segment). Write `docs/grid-notes.md`.
- Read the 4 policies page by page (they are scans — render the pages and read them). Hand-transcribe the brokerage facts
  with page + verbatim quote → `tests/fixtures/expected-facts/<sample>.json`.
- Work out OD and TP for each sample by hand, every step cited to a cell/page → `docs/expected-answers.md`.
  Open questions and judgement calls → `docs/ASSUMPTIONS.md`.

**M1 — Core path end-to-end, deployed (highest priority)**
- Scaffold Next.js + Tailwind + shadcn. Mongo singleton, GridFS, `POST /api/policies`, runs, worker from `instrumentation.ts`
  with a **stub** analysis, `/api/health`, `/api/files/:id`, history page, basic run page.
- Storage tests (mongodb-memory-server): fresh-client read-back, GridFS bytes identical, sha256 dedupe, atomic claim, stale requeue.
- `Dockerfile` + `render.yaml`. User creates the GitHub repo (no `gh` CLI locally) → push → Render web service (Docker) with
  env vars → Atlas Network Access `0.0.0.0/0`.
- Verify on the live URL: upload the 10.4 MB Reliance PDF → run appears → refresh → trigger redeploy → still there; `/api/health` shows `ocr: true`.

> **M0 done** (commit b2f82b2). **M1 code done and verified locally** against Atlas (13 tests, typecheck, lint, build
> without secrets, production server smoke test: upload incl. 10.4 MB, 415/400/404 paths, dedupe, corrupted PDF → clear
> failure, GridFS stream byte-identical, retry). **Deployed 2026-11-28: https://insurance-rater-agent-h3oc.onrender.com** (Render free, Docker). Live-verified: health (Mongo, OCR, LLM), 4 samples correct, non-sample HDFC policy → 19.5%, ICICI → no grid, rental agreement → not a motor policy, corrupted PDF and .txt rejected, history (24 runs) survived a redeploy.

**M2 — Extraction**
- Page text: unpdf text layer; OCR (pdftoppm 300 dpi + tesseract) for pages without text; graceful when OCR is missing.
- Gemini structured extraction (zod → response schema, temperature 0, timeout), quote verification, normalization.
  **Availability is the main risk** (see §17): retry 429/503 with backoff, then fall back through a model list
  (gemini-3.5-flash-lite → gemini-3.5-flash → gemini-3.8-flash), then OCR-text-only extraction; record which model answered in `run.meta`.
  The job timeout (`JOB_TIMEOUT_MS`, 8 min) must cover the retries.

> **M2 done** (code + tests; live-verified on the 4 samples). `src/lib/extract/`: fields/prompt/schema → Gemini
> (`gemini.ts`: per-model retries for 503/timeout, no retry on quota 429, model fallback, `ServiceBusyError` → worker
> auto-retries the run after 3/10/20 min) → OCR of cited scanned pages only → `verify.ts` → `normalize.ts` (+ derived
> rtoCode/state/businessType/coverGapDays/vehicleAgeYears). Deterministic guards for real model mistakes: not_found
> clears value; OD premium quoted from a "basic" line → uncertain; PA owner-driver quote must mention PA.
> Recorded real replies: `tests/fixtures/extraction/*.json` (replayed offline by `tests/extraction-fixtures.test.ts`).
> 107 tests. The OCR-text-only extraction fallback is **not** built (deferred; the retry/fallback/auto-retry chain covers overload).
- Known model error to guard against: HDFC "NCB 25%" (previous policy) returned instead of "No Claim Bonus (35%)" (this policy).
- Choose and pin `GEMINI_MODEL` by running the 4 samples against `tests/fixtures/expected-facts/` (accuracy first, then latency).
- Record live outputs as `tests/fixtures/extraction/*.json`. Tests: normalization, quote verification, reply parsing — no live calls.

**M3 — Grids + resolver**
- `scripts/convert-grids.ts` → `rules/*.json` (all rows incl. filter-hidden ones, sha256 from MANIFEST, cell citations).
  HDFC from the PDF's text layer by position, hand-checked against the PDF.
- Drift test: re-running the converter reproduces the committed JSON; source sha256 matches MANIFEST.
- Resolver per §8.3. Golden tests for the 4 samples (values from `docs/expected-answers.md`) + all edge cases in §11.

> **M3 done.** `src/lib/grids/convert/*` (exceljs / pdf.js, layout assertions → `GridLayoutError`, SHA-256 vs MANIFEST)
> → `rules/*.json` (generated, Prettier-ignored, bundled into the app by import). `src/lib/rating/`: `common.ts`
> (`decide()`: all possibilities agree → resolved; inferred value narrows → resolved + penalty + alternatives; else
> ambiguous + question), one resolver per insurer, `index.ts` engine (route → applicability → scope → resolver →
> overall state Q1, confidence A28, explanation). Fuel inference table: `src/lib/reference/fuel-by-model.ts` (Q2).
> Tests: `rules.test.ts` (drift), `rating.samples.test.ts` (golden, from hand facts and recorded Gemini replies),
> `rating.edge.test.ts`. 170 tests. Run page shows rate cells, basis, alternatives, questions, confidence, trace citations.

**M4 — Result UI**
OD/TP cards, facts table with page links + verified badges, trace, explanation, warnings, JSON download, retry, failure states.

> **M4 done.** Reviewer answers: `src/lib/rating/answers.ts` (zod `AnswersSchema`, `applyAnswers` → facts with source
> "user", Tata choices `tataType` / `treatLapseAsContinuous`), resolvers tag unknown dims with an answer key → results carry
> `clarify` keys; `POST /api/runs/:id/clarify` re-rates from the run's stored `normalized` facts (no LLM) and stores a done
> child run (`parentRunId`, `answers`). Run page: rate cells, basis, alternatives, questions, `ClarifyForm`, answered-run
> banner; history marks answered runs. Prompt v2026-11-28.1 asks for the full product title / vehicle class (fixes the
> "vehicle class not stated" penalty seen live). 176 tests.
Follow-ups found in M3: a live Reliance reply had no vehicle class and a policy type without "Private Car" → the
"vehicle class not stated" penalty dropped confidence to low (0.41) although the rate was right — consider deriving the class
from the insurer's product title / model segment. Clarification answers (re-rate a run with a user-supplied fact) are not built yet.

**M5 — Docs and polish**
README, ARCHITECTURE, ASSUMPTIONS, `outputs/` for the 4 samples (`npm run samples`), error states, final deploy.
On the live URL, test at least one PDF that is **not** in the samples, one non-motor PDF and one corrupted/non-PDF file.

---

## 14. Definition of done

- [ ] Live Render URL accepts a new policy PDF and shows a result.
- [ ] History survives refresh, browser close/reopen, server restart and redeploy (all data in Atlas).
- [ ] Uploads up to `MAX_UPLOAD_MB` work (the 10.4 MB Reliance sample uploads on the live URL).
- [ ] All 4 samples produce OD/TP states/rates matching `docs/expected-answers.md` (every expected value cited to the grid).
- [ ] Every fact has a page + quote, verified against the text layer or OCR where readable (unverified ones flagged with a
      reason); every mapping and rate has an exact grid citation.
- [ ] Resolver has zero LLM calls and is covered by tests.
- [ ] Tests for rating and storage pass (`npm test`).
- [ ] README explains storage and persistence; docs folder complete; `outputs/` present.
- [ ] No secrets in the repo or git history.

---

## 15. Working rules for Claude Code

- Ask before adding any new external service, paid plan, or auth provider.
- Never print or log `MONGODB_URI` or `GEMINI_API_KEY`.
- Do not hard-code expected rates in application code — rates live only in `rules/*.json`, derived from the grid files.
- Prefer small, readable modules over clever abstractions; keep the code easy for maintainers to follow.
- If a grid rule is unclear, pick the safer outcome, document the assumption, and keep going — do not block.
- Keep the user informed at each milestone with what works on the live URL and what's left.
- Secrets live only in `.env.local` (git-ignored) locally and in Render's environment settings. Before any commit, confirm
  `git status` does not list `.env.local`.

---

## 16. Decisions log

| Date | Decision | Why |
|---|---|---|
| 2026-11-27 | Rebuild from scratch on this brief; old build archived at `../_old-build-backup/` (outside the repo) | User's call. The archive may be consulted for grid-reading hints, but every fact must be re-verified against the files |
| 2026-11-27 | Reference bundle at `data/reference/` = official challenge zip, SHA-256 verified | Single source of truth; tests read from it |
| 2026-11-27 | **Hosting: Render Docker web service** instead of Vercel | All 4 policies are image-only scans → OCR binaries (tesseract, poppler) are needed to verify quotes; a container also removes the 4.5 MB body limit (no chunked upload) and the 300 s limit |
| 2026-11-27 | Render **free tier** for now (sleeps after ~15 min idle) | No paid plan agreed yet; revisit before submission (Starter $7/mo) |
| 2026-11-27 | LLM: Gemini via `@google/genai`; key verified (HTTP 200) | Free tier; extraction only. Model pinned in M2 |
| 2026-11-27 | DB: user's Atlas cluster `cluster0`, database `insurance_rater`; connection + write verified (server 8.0) | Durable history across refresh/restart/redeploy |
| 2026-11-27 | Git repo `main`, remote `github.com/ghshivamkashyap/insurance-rater-agent` | User created it |
| 2026-11-27 | Next.js 16.4 template defaults kept (`cacheComponents`, `partialPrefetching`, Turbopack); shadcn `base-nova` style (Base UI) | Pages are static shells + client SWR fetching, which fits Cache Components |
| 2026-11-27 | Prettier (defaults) added and applied | User's editor formats on save with Prettier defaults; keeps diffs clean |
| 2026-11-27 | Upload rate limit 30/hour/IP (Mongo TTL counter) | Protects the Gemini quota |
| 2026-11-27 | **Extraction model: `gemini-3.5-flash-lite`** (fallbacks `gemini-3.5-flash`, `gemini-3.8-flash`), thinking LOW | Live run on the 4 samples: all 44 brokerage-relevant facts correct, 6–8 s per PDF (3.5-flash: 1–3 min and often overloaded); separate free-tier quota |
| 2026-11-27 | Gemini response schema written in Gemini's native format (`responseSchema`, `nullable: true`), not zod's JSON Schema | zod emits `anyOf` for nullables → flash-lite 400 "too many states"; zod remains the validator |
| 2026-11-27 | Busy AI service → run waits and auto-retries (3/10/20 min) instead of failing; quota exhausted → clear failure | Free tier overload is frequent; retrying a daily quota only burns more quota |
| 2026-11-27 | Q1/Q2/Q3 adopted (user): overall resolved if ≥1 applicable component resolved and none ambiguous; fuel inferred from a small single-fuel model table when it changes the rate; HDFC slab = net OD premium | See docs/ASSUMPTIONS.md |
| 2026-11-27 | One resolver module per insurer over grid-specific rule JSON (shared `decide()` + engine), not a generic rule interpreter | The four grids differ too much (zone maps, notes, T&C adjustments, cluster columns); explicit code is easier to review and test |
| 2026-11-27 | Rule files imported (bundled) rather than read from disk at runtime | Works in the standalone Docker build without file tracing config |
| 2026-11-29 | UI redesign: zinc base + one indigo accent, semantic success/warning/danger tokens in `globals.css`, dark mode follows the OS (`prefers-color-scheme`), shadcn tabs/tooltip/skeleton/input added as local code, no new npm deps | Premium, consistent look; result states keep one colour language (green resolved / amber ambiguous / grey unsupported) across badges, cards and the trace |

---

## 17. Gotchas learned so far

- **Next.js 16 is not the Next.js in training data.** Read `node_modules/next/dist/docs/` before using an API (see AGENTS.md).
  - Cache Components: DB-reading GET handlers call `await connection()` first; dynamic `params` in pages must be read inside
    `<Suspense>` (see `src/app/runs/[id]/page.tsx`). `export const dynamic/revalidate` are removed.
  - `proxy.ts` (ex-middleware) buffers request bodies up to **10 MB** (`experimental.proxyClientMaxBodySize`). If an
    access-code proxy is added, exclude `/api/policies` from its matcher or raise the limit — the Reliance sample is 10.4 MB.
  - `instrumentation.ts` and route handlers can live in different bundles: share singletons via `globalThis`
    (`src/lib/db.ts`, `src/lib/worker.ts`).
  - `output: "standalone"`: `npm start` runs `.next/standalone/server.js`; `postbuild` copies static assets locally;
    a running local server locks `.next/standalone` on Windows (stop it before rebuilding).
- pdf.js via unpdf: release documents with `doc.loadingTask.destroy()` (no `doc.destroy()`).
- Vitest 5 needs `@types/node` ≥ 22; config is `vitest.config.mts`.
- **Gemini test (2026-11-27, scratch script, 4 samples):** `gemini-3.5-flash` 59/60 fields correct on HDFC/Digit/Tata
  (read Digit's faint `UP78FZ1372`; returned fuel = null for HDFC — no invention; only error HDFC NCB 25% vs 35%), 65–182 s
  per PDF. Reliance (10.4 MB) and every `gemini-3.8-flash` call failed with **HTTP 503 "high demand"** even after 5
  retries over ~4 min. Design M2 for overload: backoff, model fallback chain, OCR-only fallback.
- **Render free tier OCR:** ~0.1 CPU — tesseract at 200 dpi with default threads timed out (>90 s/page). Now single-threaded
  (OMP_THREAD_LIMIT=1), 150 dpi, LSTM, 120 s/page in a 240 s budget, max 4 most-cited pages → Digit sample 31 s, 20/22 quotes verified.
- The Docker build type-checks `scripts/` and `tests/`; do not exclude `tests/` in `.dockerignore`.
- Windows dev box has no Docker / tesseract / pdftoppm; `/api/health` locally shows `ocr: false` — expected.
- **Gemini free tier (the user's current key): 20 requests / day / project / model** (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`),
  reset ≈ midnight Pacific. `gemini-3.7-flash` and `gemini-flash-latest` count against the **`gemini-3.8-flash`** quota.
  **`gemini-2.5-flash` is retired for new users (HTTP 404).** Every retry costs quota → a quota 429 is never retried
  (`outcome: "quota"`), only "high demand" 503s are. Be frugal with live test runs (`npm run extract:samples -- --only digit`).
  For real organisational use a **billing-enabled** key is needed (capacity, and paid-tier data is not used by Google for
  training — relevant for customer PII).
- `.env.local` has `GEMINI_MODEL=` (empty) → treated as unset (default `gemini-3.5-flash`); scripts must use `||`, not `??`.
