# Insurance Rater Agent — what we built, with what, and how

**Live app:** https://insurance-rater-agent-h3oc.onrender.com · **Code:** github.com/ghshivamkashyap/insurance-rater-agent

---

## 1. What the app does (in plain words)

A broker sells a car insurance policy; the insurance company pays the broker a **commission** — a percentage of the
premium. Each insurer publishes that percentage in its own messy **rate chart** ("grid"): an Excel or PDF table that
depends on where the car is registered, its fuel, engine size, age, the type of policy, the no-claim bonus, footnotes…

The app automates the lookup:

1. You **upload a motor policy PDF** in the browser.
2. **AI (Google Gemini) reads the policy** and returns every fact (insurer, registration, fuel, cc, premiums, dates…)
   together with the **page and the exact words** it read them from.
3. **Plain code — no AI — looks up the rate** in that insurer's grid, separately for:
   - **OD (Own Damage)** — cover for your own car
   - **TP (Third Party)** — legally required cover for damage to others
4. It returns, for each of OD and TP, one of three answers:
   - ✅ **resolved** — the rate, with the exact grid cell it came from
   - ❓ **ambiguous** — a missing/unclear fact changes the rate; the possible rates are shown and a question is asked
   - ⛔ **unsupported** — the grid has no rate for this case; the reason is shown
5. Everything (PDFs, results, history) is **saved permanently** in a cloud database.

A correct "I can't determine this from the grid" is treated as a good answer — guessing a wrong rate is the worst outcome.

---

## 2. How we got here (milestones)

| Milestone | What was done | Commit |
|---|---|---|
| **Setup** | Deleted the earlier prototype (archived outside the repo), kept only the official challenge files in `data/reference/` (checked against `MANIFEST.json`), chose the tech stack, wrote the project brief (`CLAUDE.md`) | `c1b4d47` |
| **M0 — Understand the inputs** | Read all 4 policy scans and all 4 grids by hand; found the traps; worked out the correct answer for each sample with cell citations | `b2f82b2` |
| **M1 — App skeleton** | Next.js app: upload, permanent storage in MongoDB, background processing, history page, tests, Docker setup | `477e630` |
| **M2 — Extraction** | Gemini reads the policy (with retries and fallback models), OCR checks the quotes, values are cleaned up; tested live | `790c94b`, `cc4b3c6` |
| **M3 — Rating** | Grids converted to `rules/*.json`; one lookup module per insurer; confidence, explanation, trace | `2daea6f` |
| **M4 — Answer & re-rate** | Ambiguous / refused results can be answered on the page and re-rated without calling the AI again | `d6aa693` |
| **Deploy** | Deployed on Render; live tests; fixed a Docker build mistake, slow OCR, and non-motor documents | `0320574`, `02b9a31`, `2209090` |
| **UI redesign** | New design system (indigo accent, dark mode), status light in the header, searchable and filterable history, redesigned result page | `e56d82c` |

---

## 3. What we used (tech stack) and why

| Layer | Technology | Why |
|---|---|---|
| Language | **TypeScript** (strict) | One language for UI, API and logic; types catch mistakes |
| Web framework | **Next.js 16** (App Router) + **React 19** | Pages and API routes in one app |
| UI | **Tailwind CSS** + **shadcn/ui** | Clean, consistent components quickly |
| Live updates | **SWR** | The run page polls until the analysis is done |
| Database | **MongoDB Atlas** | Permanent history that survives restarts and redeploys |
| PDF storage | **GridFS** (inside MongoDB) | Uploaded PDFs live in the database, not on the server's disk |
| AI extraction | **Google Gemini** (`@google/genai`), model **gemini-3.5-flash-lite** | Reads scanned PDFs well, fast (≈6 s), free tier available |
| OCR | **Tesseract** + **poppler** (`pdftoppm`) | Turns scanned pages into text so the AI's quotes can be checked |
| PDF text | **unpdf** (pdf.js) | Reads PDFs that have a real text layer (and the HDFC grid) |
| Excel grids | **exceljs** | Reads the XLSX grids including hidden rows |
| Validation | **zod** | Checks API inputs and the AI's replies |
| Tests | **Vitest** + **mongodb-memory-server** | 177 automated tests; real MongoDB in memory for storage tests |
| Hosting | **Render** (Docker web service, free tier) | Container can include the OCR tools; auto-deploys on every `git push` |
| Code quality | ESLint, Prettier | Consistent, readable code |

**Why Render and not Vercel:** all four sample policies are **scanned images with no text layer**. To check that the AI's
quotes really appear on the page we need OCR programs (Tesseract), which need a container. A container also removes
Vercel's 4.5 MB upload limit (one sample is 10.4 MB).

---

## 4. How it works — the big picture

```
 Browser ──upload PDF──▶ API: check it's a PDF ─▶ save PDF in MongoDB (GridFS) ─▶ create a "queued" run ─▶ reply at once
                                                                                       │
                                        background worker (inside the app) picks up the run
                                                                                       │
         ┌─────────────────────────────── 1. EXTRACTION (src/lib/extract) ──────────────┴─────────────┐
         │ read page text (text layer) ─▶ Gemini: every field + page + exact quote                     │
         │ ─▶ OCR the scanned pages Gemini cited ─▶ check each quote really appears on that page       │
         │ ─▶ clean-up: "HR-26-FB-8239" → RTO HR26 → Haryana; "₹ 8,053" → 8053; dates → ISO;            │
         │    same insurer as last year → renewal; gap between policies; vehicle age                   │
         └──────────────────────────────────────────────────────────────────────────────────────────┘
                                                                                       │
         ┌─────────────────────────────── 2. RATING (src/lib/rating) — no AI ───────────┴─────────────┐
         │ which insurer? → its rules file ─▶ OD/TP applicable? ─▶ private car? ─▶ insurer's lookup:    │
         │ zone / cluster / region ─▶ fuel / cc / age / NCB ─▶ declines & footnotes ─▶ rate cell        │
         │ ─▶ resolved / ambiguous / unsupported, confidence, explanation, step-by-step trace          │
         └──────────────────────────────────────────────────────────────────────────────────────────┘
                                                                                       │
                                  result saved on the run in MongoDB ◀────────────────┘
 Browser polls the run ◀──────────────────────────────────────────────────────────────┘
```

**The key design rule:** the AI only *reads* the policy. Every decision about the rate is ordinary code over the grid
data, so the same facts always give the same answer, and every step can be tested and explained.

---

## 5. How each part is implemented

### 5.1 Upload, storage and history (`src/app/api`, `src/lib/storage`, `src/lib/worker.ts`)
- `POST /api/policies` checks the file starts with `%PDF`, is under 25 MB, and rate-limits uploads (30/hour per IP).
- The PDF goes into **GridFS**; a `policies` record is stored once per distinct file (same file twice = same record,
  identified by its SHA-256 fingerprint); each analysis is a `runs` record.
- A **background worker** starts with the server (`src/instrumentation.ts`), claims queued runs one at a time
  (atomically, so two workers can never take the same run) and processes them.
- If the server restarts in the middle of a run, the run is **put back in the queue on boot** — nothing is lost.
- If Gemini is busy, the run **waits and retries itself** after 3, 10 and 20 minutes instead of failing.
- History is always loaded from the database, so it survives refresh, browser close, restarts and redeploys.

### 5.2 Extraction (`src/lib/extract`)
- **Fields** (`fields.ts`): 29 fields with careful descriptions for the AI, e.g. "NCB of THIS policy, not the previous
  policy's NCB", "never infer fuel from the model name".
- **Gemini call** (`gemini.ts`): sends the PDF plus the prompt and a strict response schema; temperature 0.
  - "Busy" errors (503) → retry with back-off, then the next model (`3.5-flash-lite` → `3.5-flash` → `3.8-flash`).
  - "Daily quota used up" (429) → not retried (that only burns more quota).
  - Replies are validated with zod; an unreadable reply is retried once.
- **OCR** (`pages.ts`, `../ocr.ts`): only the scanned pages Gemini actually cited, most-cited first (max 4), single-threaded
  Tesseract at 150 dpi within a time budget — tuned for Render's small free server.
- **Quote check** (`verify.ts`): the quote must appear in the page text after ignoring case, spacing and common OCR
  mix-ups (l/I/1, 0/O, ₹/Rs). Facts get ✓ (verified) or ? (not verified, with the reason).
- **Clean-up** (`parse.ts`, `normalize.ts`): registration → RTO code and state; Indian date formats; amounts; fuel names;
  policy type; insurer names (tolerant of OCR errors like "TATA AlG"); then derived facts — business type
  (same insurer = renewal), days without cover between policies, vehicle age.
- **Safety nets for real AI mistakes** seen during testing: a value the AI marks "not found" is cleared; an OD premium
  quoted from a "basic" line is marked uncertain; a PA-cover value is ignored if its quote isn't about PA cover.

### 5.3 Grids → rule files (`src/lib/grids`, `rules/*.json`)
`npm run convert-grids` reads each original grid and writes `rules/<insurer>.json` with **every rate tied to its exact
cell (Excel) or page and row (PDF)**, every mapping table and footnote, and the file's SHA-256 (checked against the
official manifest). Converters **stop with an error** if a grid's layout changes, instead of guessing. A test fails if the
committed rule files ever differ from what the converter produces.

### 5.4 Rating (`src/lib/rating`)
- **Engine** (`index.ts`): is it a motor policy at all? → which insurer (no grid → unsupported) → OD/TP applicable from
  the policy type (stand-alone TP → OD "not applicable", never 0%) → private car? → the insurer's lookup.
- **Handling unknown facts** (`common.ts`, `decide()`): the lookup tries every possible value of the unknown fact.
  - All give the same rate → resolved ("fuel is not known but doesn't matter").
  - They differ, but the fuel can be inferred from the model (e.g. Renault Kwid is petrol-only) → resolved, with lower
    confidence and the alternative rate shown.
  - Otherwise → ambiguous, listing the possible rates and asking a question.
- **One module per insurer**, because the four grids work very differently:

| Insurer | Grid type | How the lookup works |
|---|---|---|
| **HDFC ERGO** (`hdfc.ts`) | PDF | State → Zone 1/2 (with city splits like Bangalore, and the NCR row); net OD premium → slab (`<10k` …); Petrol vs Non-Petrol; NCB column. No TP rate exists. |
| **Go Digit** (`digit.ts`) | Excel | RTO → TP cluster (sheet `4W  RTO`) → fuel + engine-size segment → age band → decline notes next to the rows ("Few RTOs … declined" → ambiguous). Only stand-alone TP rates exist for private cars. |
| **Reliance** (`reliance.ts`) | Excel | RTO List → region city → private-car row (Noida counts as Delhi!) → petrol/diesel column → footnote adjustments read from the cells: −5 below 1000 cc, +2.5 for tyre/RTI add-on, −1 without owner-driver PA. TP = 0% ("payout will made on OD Premium"). |
| **Tata AIG** (`tata.ts`) | Excel, 55 cluster columns | Cluster from the RTO location; section, business type, fuel, NCB, add-on, vehicle type → cell. Rows hidden by a saved Excel filter are included. A lapse of more than 90 days is refused (no rate bucket for lapsed policies). |

- **Confidence:** lowest confidence of the facts used × 0.7 if any quote couldn't be verified × penalties
  (inferred fuel 0.8, grid period mismatch 0.9, …). ≥ 0.8 high, ≥ 0.5 medium, otherwise low — with reasons shown.
- **Overall state:** ambiguous if any part is ambiguous; otherwise resolved if at least one part is resolved; otherwise
  unsupported.

### 5.5 Answer & re-rate (`src/lib/rating/answers.ts`, `POST /api/runs/:id/clarify`)
An ambiguous or refused result lists the answers that would settle it (fuel, cc, Tata vehicle type, "treat the lapse as
continuous", …). The run page shows a small form; submitting re-rates instantly from the stored facts (no AI call),
creates a new linked run, and marks the answered facts as **reviewer-supplied**.

### 5.6 The screens (`src/components`)
- **Home:** drop area with upload progress, a three-step "how it works" panel, and the history list with search,
  filters by result (with counts), clickable rows and a compact phone layout.
- **Result page:** a summary card (overall result, explanation, confidence bar with reasons, grid file used), OD and
  TP cards (rate, exact grid cell, what premium it's paid on, alternatives, question), the answer form, warnings,
  and two tabs: the decision trace as a timeline with a citation on every step, and the policy facts grouped by
  section (value used, as printed, page link, quote verified or not). "Download JSON" exports the full result.
- **Look:** grey base with one indigo accent; green = resolved, amber = ambiguous, grey = unsupported everywhere;
  dark mode follows the device setting. A status light in the header shows database, OCR and AI model health.

---

## 6. The four samples — results

| Policy | OD | TP | Overall | Why |
|---|---|---|---|---|
| HDFC ERGO comprehensive | **15%** | unsupported | resolved | Haryana → Zone 2; OD premium ₹8,053 → `<10k`; petrol and non-petrol both 15%, so the missing fuel doesn't matter. The grid has no TP rate. |
| Go Digit stand-alone TP | not applicable | **29.5%** | resolved | UP78 → `UP_Bad`; petrol 1086 cc → `Petrol>1000` (cell E293) |
| Reliance comprehensive | **17.5%** | **0%** | resolved | Noida RTO → Delhi row: 22.5% − 5 (engine under 1000 cc). Fuel not printed → petrol inferred (Kwid). Payout on OD only. |
| Tata AIG stand-alone TP | not applicable | unsupported | unsupported | 578 days without cover before this policy; the grid has no rate for lapsed policies (nearest row 38% shown, not used) |

Expected answers were worked out by hand first (`docs/expected-answers.md`) and are checked by the automated tests.

---

## 7. Important decisions

| Decision | Reason |
|---|---|
| AI only reads; code decides the rate | Reproducible, testable, explainable |
| Render (Docker) instead of Vercel | OCR tools for scanned PDFs; no 4.5 MB upload limit |
| `gemini-3.5-flash-lite` as the main model | All 44 rate-relevant facts correct on the samples, 6–8 s per PDF; the bigger models were slow and often overloaded |
| HDFC overall = resolved when OD resolves but TP has no rate | A valid, cited OD rate shouldn't be hidden as "unsupported" |
| Infer fuel only from a small list of single-fuel models | Explicit and checkable; always labelled "inferred" with the alternative shown |
| HDFC slab uses the net OD premium | Matches the grid's "OD premium slab" reading |
| Rows hidden by saved Excel filters are read | They are view settings, not exclusions (Tata's TP rates are all hidden) |

All judgement calls are listed with reasons in `docs/ASSUMPTIONS.md`; grid quirks in `docs/grid-notes.md`.

---

## 8. Testing

**177 automated tests** (`npm test`), none of which call the real AI:
- **Storage:** PDFs read back byte-identical through a fresh database connection, duplicate detection, job claiming,
  restart recovery, timeouts, automatic retries.
- **Extraction:** parsers, quote checking, Gemini retry/fallback logic, the 4 samples with hand-typed facts and with the
  **recorded real Gemini replies**.
- **Grids:** rule files match the converter output; key cells spot-checked.
- **Rating:** the 4 golden samples + ~30 edge cases (unknown insurer, slab boundaries, declined segments, footnotes,
  missing facts, other states…).
- **Answers:** re-rating with reviewer answers.

**Live tests on the deployed app:** all 4 samples correct; a new (non-sample) HDFC policy → 19.5% with 25/25 quotes
verified; ICICI Lombard → "no grid"; a rental agreement → "not a motor policy"; corrupted PDF and `.txt` rejected;
history intact after a redeploy.

---

## 9. Problems we hit and how we fixed them

| Problem | Fix |
|---|---|
| All 4 sample PDFs are scans with no text | Gemini reads the images; OCR verifies the quotes |
| Gemini often "busy" (503); free tier only 20 requests/day per model | Retries, fallback models, automatic delayed retry; quota errors not retried |
| `gemini-2.5-flash` retired for new users | Fallback list updated |
| AI response schema too complex for `flash-lite` | Switched to Gemini's own schema format |
| AI picked the previous policy's NCB / the basic OD premium | Clearer prompt + code-level safety nets |
| Docker build on Render failed | Kept `tests/` in the build (a script imports a test helper) |
| OCR timed out on Render's tiny free CPU | Single-threaded, 150 dpi, most-cited pages first, time budget → ~30 s per scanned policy |
| A non-motor PDF got a confusing question | Now refused: "does not look like a motor insurance policy" |

---

## 10. Limitations and next steps

- **No login yet** — anyone with the link can upload and see history. Needed before real customer data.
- **Customer data** goes to Google Gemini and MongoDB Atlas — needs your organisation's approval; a **billing-enabled**
  Gemini key gives more capacity and keeps data out of Google's model training.
- **Free Render plan** sleeps after ~15 minutes idle (first load ~1 minute).
- **Grids change monthly** — today a new grid needs a code change to its converter; a "upload a new grid" flow would help.
- Only the four supplied insurers have grids; others are refused with a clear reason.
- Still to do (M5): saved outputs and traces for the 4 samples in `outputs/`, `docs/ARCHITECTURE.md`, final README pass.

---

## 11. Where to find things

```
data/reference/        official challenge files (policies, grids, manifest)
docs/                  this overview, grid notes, expected answers, assumptions
rules/                 converted grids (generated — npm run convert-grids)
src/app/               pages and API routes
src/lib/extract/       AI extraction, OCR, quote check, clean-up
src/lib/grids/         grid converters
src/lib/rating/        rate lookup (one file per insurer + engine)
src/lib/storage/       MongoDB / GridFS
src/components/        UI pieces (upload, history, run page, facts table, answer form)
tests/                 automated tests and fixtures
Dockerfile, render.yaml   deployment
CLAUDE.md              detailed project brief and decision log
```

**Useful commands:** `npm run dev` (run locally) · `npm test` · `npm run build` · `npm run convert-grids` ·
`npm run extract:samples` (live Gemini check on the samples — uses API quota).
