# Insurance Rater Agent

Upload a motor insurance policy PDF; the app extracts the policy facts, finds the insurer's commission grid and returns
the broker commission rate **separately for Own Damage (OD) and Third Party (TP)** — `resolved`, `unsupported` or
`ambiguous` — with a citation for every fact, mapping and rate and a plain-language decision trace.

> **Status: M1 (core path).** Upload → durable storage → background processing → history works end to end. The
> analysis itself is a placeholder until M2 (extraction) and M3 (grid rating). Expected answers for the four sample
> policies are worked out in [`docs/expected-answers.md`](docs/expected-answers.md).

- **Live app:** _added after the first Render deploy_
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

## How it works (M1)

```
Browser ──POST /api/policies (multipart PDF)──▶ verify %PDF + size → GridFS + policies → runs{queued} → 202 {runId}
   │                                                         │
   │                                     background worker (started by src/instrumentation.ts)
   │                                     claims queued runs atomically → analyse → runs{done|failed}
   └──polls GET /api/runs/:id ◀───────────────────────────────┘
```

| Route | Purpose |
|---|---|
| `POST /api/policies` | upload a PDF (field `file`); 415 non-PDF, 413 too large, 429 rate-limited |
| `GET /api/runs` | history, newest first (`?limit=&before=`) |
| `GET /api/runs/:id` | one run with its full result |
| `POST /api/runs/:id/retry` | analyse the same stored PDF again |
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
src/lib/pipeline.ts    PDF → analysis result (placeholder in M1)
tests/                 Vitest suites and hand-transcribed sample facts
```
