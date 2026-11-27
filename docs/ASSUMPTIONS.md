# Assumptions and open questions

Judgement calls made while reading the grids and policies (M0, 2026-11-27). Each one names the safer alternative
and what it would change. The app surfaces the relevant ones as `warnings` / trace notes at runtime.

## Decisions taken (2026-11-27)

The user accepted the recommendation on all three questions below: **Q1 = (b)**, **Q2 = (b)**, **Q3 = (a)**.
The table is kept for the reasoning.

| # | Question | Options | Recommendation (adopted) |
|---|---|---|---|
| **Q1** | Overall state when one applicable component resolves and the other is unsupported (HDFC: OD 15%, TP not published) | (a) Brief rule: resolved only if *every* applicable component resolves → HDFC overall **unsupported**. (b) Ambiguous if any applicable component is ambiguous; else **resolved if at least one applicable component is resolved** (the unsupported one is listed as a warning); else unsupported → HDFC overall **resolved** | **(b)** — HDFC's grid is an OD grid; "unsupported" overall would hide a valid, cited OD rate. Each component still shows its own state |
| **Q2** | Fuel not printed (Reliance Kwid; HDFC Bolero Neo) | (a) Missing fact → **ambiguous** + clarifying question (Reliance → ambiguous, candidates 17.5% petrol / 5% diesel). (b) Deterministic **model → single-fuel reference table** (small, documented list of models sold with only one fuel): fuel = `inferred`, confidence lowered, alternative shown, clarification offered → Reliance **resolved 17.5%**, medium confidence | **(b)** — the inference is explicit and checkable, never silent; any model not in the list stays (a). HDFC is unaffected either way (petrol and non-petrol give the same 15%) |
| **Q3** | HDFC slab basis: "Slab will be calculated basis comprehensive + SAOD GWP on PVT CAR (SATP premium is excluded…)" | (a) **OD premium** of the policy (₹8,053 → `<10k` → 15%). (b) Whole policy GWP (₹11,869 / ₹14,005 → `>10-50k` → 17.5%) | **(a)** — the brief lists HDFC's axes as "zone × **OD premium slab** × fuel × NCB"; TP being excluded from the slab fits an OD-only basis. The alternative is shown in the trace |

## Assumptions

**A1 — No official answer key.** The bundle has no verification summary or sample output JSON. Expected answers are
derived by hand in `docs/expected-answers.md`, each cited to a grid cell / PDF row.

**A2 — Hidden rows, hidden columns and saved autofilters are view state.** Tata `Pvtcar` (filter J = "Package" hides 308
SAOD/SATP rows), Digit `CV Grid (excl. HCV)`, `CV RTO Mapping`, `TW 1+1 & SATP`, `2W RTO's`, Tata `TW`. All rows are read.

**A3 — HDFC slab = OD premium** — see Q3. Exactly 10,000 / 50,000 / 1,00,000 / 2,00,000 sits on an undefined boundary →
ambiguous.

**A4 — HDFC TP.** The grid publishes only Package and SAOD rates and never says the Package rate covers TP. TP is
`unsupported` ("no TP rate published"), not 0%.

**A5 — Fuel inference** (if Q2 = b). Only from a small reference table of models sold with a single fuel type
(e.g. Renault Kwid → petrol). Variant text that names a fuel (e.g. "LXI CNG", "CRDi", "Diesel") is used only when the
policy prints it. The fact keeps status `inferred`; when the result depends on it, confidence drops and the alternative
rate is listed.

**A6 — Reliance H3 "5% lesser" = 5 percentage points** (22.5 → 17.5). Relative reading (22.5 × 0.95 = 21.375) is shown
as an alternative. Broker payout grids conventionally state adjustments in points.

**A7 — Reliance geography uses the insurer's `RTO List`**, not the state on the number plate: UP16 (Noida) → Region_City
"Delhi" → PC row 11. Region_City values are mapped to PC "RTO region" rows by an explicit, documented table in the
converter; a city with no clear row → unsupported.

**A8 — Grid period mismatch is a warning, not a refusal.** Only one grid per insurer is supplied. Reliance's PC sheet is
"Jan-26" (file "FEB 26") while the sample policy started 23-Dec-2025. If a grid states an explicit window and the policy
is clearly outside it, warn and lower confidence.

**A9 — Reliance package TP = 0% resolved.** H2 "payout will made on OD Premium" is an explicit rule that TP earns nothing,
so TP is a published 0%, not an unsupported gap. (Contrast A4: HDFC says nothing about TP.)

**A10 — Digit "Max CD2" is the payout rate** for the row (fraction × 100).

**A11 — Invalid manufacture year** (Digit prints "0001-01-01"): treated as missing; vehicle age falls back to the
registration year, flagged as `derived`. If age is needed and neither is valid → ambiguous.

**A12 — Cluster/segment label normalisation** (Digit): trim, case-insensitive, expand compound labels `A/B`
(and `X_Good1/Good2` → `X_Good1`, `X_Good2`). Nothing fuzzier than that.

**A13 — Continuity / lapsed business.** A policy is a continuous renewal/rollover only if the previous cover ended at most
**90 days** before the new cover starts (the IMT GR 27 renewal window — the Reliance sample prints it on p2). For grids that
key on business type and have no break-in bucket (Tata `Pvtcar`!H: Brand New / Renewal / Rollover), a longer gap means the
policy fits no bucket → `unsupported`, with the nearest row shown and a clarifying question. Grids that do not key on
business type (Digit `4W SATP`, HDFC) are unaffected. Tata sample: 578-day gap → unsupported (V511 = 38% shown, not used).
1–90-day gaps produce a warning only.

**A14 — Unknown vehicle Type/segment** (Tata has no model → Type table): evaluate every Type; if all give the same rate the
fact does not matter (trace says so); otherwise ambiguous with all candidates.

**A15 — Business type rule** (challenge text): same insurer as current and previous → renewal; different → rollover;
no previous policy and a new vehicle → new business. Insurer names are compared after OCR-tolerant folding
(case, punctuation, l/I/1, 0/O) against an alias table.

**A16 — Extraction fields beyond the brief's list:** previous policy type, previous policy start/end dates, previous NCB,
registration date/year, issue date, add-on list, CPA opted. Needed for continuity (A13), Reliance T&C and age.

**A17 — Grid applicability windows:** HDFC from 1-Feb-2025 (open); Tata from 1-Nov-2025 policies (open); Reliance PC sheet
Jan-26 / file Feb-26; Digit Mar'26 (folder/file name only).

**A18 — Tata policy "Zone A"** is the IRDAI tariff zone printed by the insurer, not a commission-grid cluster; not used.

**A19 — Digit `4W  RTO` column choice:** SATP uses column C (4WTP). Column D (4W Package) is used only by
`4W New Business 1+3`; E (4WSAOD) has no rate sheet; F (PLR cluster) is not used by any private-car rate sheet.

**A20 — Payout base is reported, not applied.** Tata: SATP % on net premium, Package/SAOD % on OD premium; Reliance: on OD
premium; HDFC / Digit: not stated. Rupee commission amounts are optional in the challenge and only shown when the base is
stated.

**A21 — Tata AIG cluster from the RTO location.** The workbook has no RTO → cluster table (its guideline says "RTO
mapped on policy"). The resolver first looks for a cluster name in the printed RTO location (e.g. "DELHI"), then uses a
documented state → cluster table in `src/lib/rating/tata.ts` (named city clusters such as MUMBAI/PUNE/NAGPUR, otherwise the
state's remaining clusters such as ROM1–ROM4 or UP1–UP3). When several clusters remain, it resolves only if they all give
the same rate. "ROE" is read as "Rest of East" (used for the north-eastern states) with a confidence penalty.

**A22 — Tata AIG vehicle Type is unknown.** No model → Type table exists; every Type is evaluated and the rate is
resolved only when all Types agree (e.g. DELHI · Renewal · CNG · SATP = 38% for all seven Types). Otherwise ambiguous with
the candidates and a question.

**A23 — Package TP = 0% (Tata as well as Reliance).** Tata `Pvtcar`!F2 "Package/SAOD % on OD Premium" means a package
policy's payout is computed on the OD premium only, so the TP part earns 0% — resolved, cited to F2 (same reasoning as A9).

**A24 — Vehicle class not printed.** All supplied grid sections are for private cars. A policy that states another class
(two-wheeler, commercial) is unsupported; one that states no class is rated as a private car with a confidence penalty
(×0.9) and a warning.

**A25 — Go Digit package / SAOD / new business.** No private-car package or SAOD sheet exists for renewal/rollover →
unsupported. The `4W New Business 1+3` sheet does not say which premium its rate applies to → unsupported rather than
guessing an OD/TP split.

**A26 — Reliance CPA unknown.** `Enabler…`!A47 deducts 1% when owner-driver PA cover is absent. If the policy does not show
whether CPA is included and that changes the rate, the result is ambiguous with both candidates.

**A27 — HDFC NCR.** The zone map has both state rows and an "NCR" row. A location in the NCR (Gurgaon, Noida, Ghaziabad, …)
must get the same zone from both; if they disagreed the result would be ambiguous. (Haryana, UP and NCR are all Zone 2.)

**A28 — Confidence rule.** For each component: the lowest confidence among the facts its lookup used, × 0.7 if any of
those facts' quotes could not be verified against the page text, × each penalty (0.8 inferred fuel, 0.9 grid period
mismatch / vehicle class not stated / continuity unchecked, 0.85 assumed cluster meaning). Overall = the weakest applicable
component; ≥ 0.8 high, ≥ 0.5 medium, otherwise low. A component's `confidence` field is 0 unless it is resolved; the
overall confidence also describes refusals (how sure we are that no rate applies).

**A29 — Reviewer answers.** Answers re-rate a run deterministically from its stored normalised facts; answered facts are
recorded with source "user" and confidence 1, and the original run is kept unchanged. "Rate the lapsed policy as
continuous" is a reviewer decision, not evidence from the grid, so it carries a ×0.9 confidence penalty and is stated in
the trace. Go Digit's "few RTOs are declined" notes cannot be answered from the policy and stay ambiguous.
