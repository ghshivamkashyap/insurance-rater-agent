# Insurance Rater Agent

Upload a motor insurance policy PDF; the app extracts the policy facts, finds the insurer's commission grid and returns
the broker commission rate **separately for Own Damage (OD) and Third Party (TP)** — `resolved`, `unsupported` or
`ambiguous` — with a citation for every fact, mapping and rate and a plain-language decision trace.

> **Status: M4.** Upload → durable storage → Gemini extraction with page-cited quotes → deterministic grid lookup for
> OD and TP → result with citations, confidence and decision trace. All four sample policies produce the answers worked
> out in [`docs/expected-answers.md`](docs/expected-answers.md). Ambiguous or refused results can be answered on the
> run page and re-rated. Still to come: final docs, sample outputs and deployment (M5).

## Results for the four sample policies

| Policy | OD | TP | Overall |
|---|---|---|---|
| HDFC ERGO comprehensive | **15%** — p1 Zone 2 · `<10k` · Package | unsupported — the grid has no TP rate | resolved |
| Go Digit stand-alone TP | not applicable | **29.5%** — `4W SATP`!E293 | resolved |
| Reliance comprehensive | **17.5%** — C11 22.5 − 5 (H3: < 1000 cc); fuel inferred petrol | **0%** — H2: payout on OD premium only | resolved |
| Tata AIG stand-alone TP | not applicable | unsupported — 578 days without cover; no bucket for lapsed business (nearest row V511 = 38% shown, not used) | unsupported |

- **Live app:** https://insurance-rater-agent-h3oc.onrender.com (Render free tier — the first request after ~15 min idle takes about a minute to wake the server; `/api/health` shows status and the deployed commit)
- **Challenge brief:** [`data/reference/challenge.md`](data/reference/challenge.md)

## Where uploads and analyses are stored, and why history survives

Everything is stored in **MongoDB Atlas** (database `insurance_rater`); nothing lives on the server's disk or in the
browser:

| What | Where |
|---|---|
| Uploaded PDF bytes | GridFS bucket `pdfs` (`pdfs.files` + `pdfs.chunks`), deduplicated by SHA-256 |
| Policy record (file name, size, SHA-256, page count) | collection `policies` |
| Every analysis run (status, error, full result, timings) | collection `runs` |
| Upload rate-limit counters | collection `rate_limits` (auto-expiring) |

- **Refresh / close and reopen the browser:** the history table and run pages are always loaded from the API, which
  reads Atlas. The browser stores nothing.
- **Server restart, crash or redeploy:** the container is stateless. A new container reconnects to the same Atlas
  database and sees every policy and run. Runs that were mid-analysis when the old container stopped are put back in
  the queue on boot (`requeueInterrupted`) and finish on the new one.
- **Sign-out / sign-in:** there are no per-user sessions; history is global, so it is unaffected.

The storage boundary is [`src/lib/storage/repository.ts`](src/lib/storage/repository.ts) and is covered by
[`tests/storage.test.ts`](tests/storage.test.ts) (a fresh MongoDB client reads back byte-identical PDFs, dedupe,
atomic job claiming, restart requeue, stale-run timeout, history order).

## How it works

```
Browser ──POST /api/policies (multipart PDF)──▶ verify %PDF + size → GridFS + policies → runs{queued} → 202 {runId}
   │                                                         │
   │                                     background worker (started by src/instrumentation.ts)
   │                                     claims queued runs atomically → analyse → runs{done|failed}
   └──polls GET /api/runs/:id ◀───────────────────────────────┘

analyse = 1. extraction (src/lib/extract) — the only non-deterministic step
            PDF → Gemini: every field with page + verbatim quote → OCR of the cited scanned pages → quote check
            → normalisation (RTO code, state, dates, amounts, business type, gap in cover, vehicle age)
          2. rating (src/lib/rating) — pure TypeScript, no LLM
            insurer → rules/<insurer>.json → OD/TP applicability → scope → mappings (zone/cluster/region)
            → declines and footnotes → rate cell → state, confidence, explanation, trace
```

**Grids.** `npm run convert-grids` turns each original grid in `data/reference/raters/` into `rules/<insurer>.json`:
every rate with its cell (XLSX) or page + row (PDF), every mapping table and footnote, and the source file's SHA-256
(checked against `MANIFEST.json`). Rows hidden by saved Excel filters are included. `tests/rules.test.ts` fails if the
committed rule files drift from what the converter produces. Grid quirks are documented in
[`docs/grid-notes.md`](docs/grid-notes.md); judgement calls in [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md).

**Result states.** Each of OD and TP is `resolved` (rate + exact cell), `unsupported` (the grid has no rate for this case
— with the reason and evidence) or `ambiguous` (a missing or uncertain fact changes the rate — with the possible rates
and a question). A component that does not apply (OD on a stand-alone TP policy) is "not applicable", never 0%.
Overall: ambiguous if any applicable component is ambiguous; otherwise resolved if at least one is resolved; otherwise
unsupported.

**Answering questions.** An ambiguous or refused result lists the facts that would settle it (e.g. the fuel type, the
Tata AIG vehicle type, or whether a lapsed policy should count as a continuous renewal). Answers given on the run page
create a new run — linked to the original, which is kept — with the answered facts marked as reviewer-supplied; the
policy is re-rated from the grid without calling the AI again.

**Confidence.** Per component: the lowest confidence among the facts the lookup used, × 0.7 if any of their quotes could
not be verified against the page text, × penalties (0.8 inferred fuel; 0.9 grid period mismatch, vehicle class not
stated or continuity unchecked; 0.85 assumed cluster meaning). Overall = the weakest applicable component:
≥ 0.8 high, ≥ 0.5 medium, otherwise low — with the reasons listed on the result.

| Route | Purpose |
|---|---|
| `POST /api/policies` | upload a PDF (field `file`); 415 non-PDF, 413 too large, 429 rate-limited |
| `GET /api/runs` | history, newest first (`?limit=&before=`) |
| `GET /api/runs/:id` | one run with its full result |
| `POST /api/runs/:id/retry` | analyse the same stored PDF again |
| `POST /api/runs/:id/clarify` | re-rate a finished run with reviewer answers (`{ answers: { fuel, cc, tataType, treatLapseAsContinuous, … } }`); no LLM call, returns the new run (201) |
| `GET /api/files/:policyId` | stream the stored PDF (inline; `#page=N` works) |
| `GET /api/health` | MongoDB, OCR tools and LLM configuration status |

## Run locally

Requirements: Node.js 22+, a MongoDB Atlas cluster (or any MongoDB 7+), optionally a Gemini API key.

```bash
npm install
cp .env.example .env.local      # fill in MONGODB_URI (and GEMINI_API_KEY)
npm run dev                     # http://localhost:3000
```

Production build: `npm run build && npm start`.

OCR (`tesseract`, `pdftoppm` from poppler) is installed in the Docker image. Locally it is optional; without it the
app still runs and marks quotes it cannot verify.

## Tests and checks

```bash
npm test             # Vitest — storage tests use an in-memory MongoDB (downloaded on first run)
npm run typecheck
npm run lint
npm run format:check
```

## Deploy (Render + MongoDB Atlas)

1. **Atlas:** create a cluster and a database user; under *Network Access* allow `0.0.0.0/0` (Render's free tier has
   no fixed outbound IP — use a strong password). Copy the `mongodb+srv://…` connection string.
2. **Render:** *New → Blueprint* and select this repository (uses [`render.yaml`](render.yaml)), or *New → Web Service
   → Docker* with health check path `/api/health`.
3. Set the environment variables `MONGODB_URI` and `GEMINI_API_KEY` in the Render dashboard (the others have
   defaults in `render.yaml`).
4. Every push to `main` redeploys. `/api/health` should report `"mongo": true` and `"ocr": {"tesseract": true, "pdftoppm": true}`.

The free plan sleeps after ~15 minutes without traffic; the first request then takes about a minute.

## Repository layout

```
data/reference/        official challenge bundle (policies, grids, MANIFEST with SHA-256s)
docs/                  grid notes, expected answers, assumptions
src/app/               pages (upload + history, run view) and API routes
src/lib/storage/       MongoDB/GridFS repository (the storage boundary)
src/lib/worker.ts      background job processing
src/lib/pipeline.ts    PDF → analysis result (extraction, then rating)
src/lib/extract/       Gemini extraction, OCR, quote verification, normalisation
src/lib/grids/         grid converters (XLSX via exceljs, PDF via pdf.js) and rule-file types
src/lib/rating/        deterministic resolvers: hdfc.ts, digit.ts, reliance.ts, tata.ts + engine (index.ts)
rules/                 converted grids (generated by npm run convert-grids; do not edit by hand)
tests/                 Vitest suites, hand-transcribed sample facts, recorded Gemini replies, OCR fixtures
```
