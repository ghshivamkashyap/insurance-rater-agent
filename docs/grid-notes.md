# Grid notes

How each supplied commission grid is laid out, what its axes mean, and the traps found while reading it.
All paths are relative to `data/reference/raters/`. Cell references are Excel A1 addresses. Every statement here was
checked against the file itself (openpyxl for XLSX incl. hidden rows/filters/merges; PyMuPDF text + rendered pages for PDF).

General conventions used below:

- **Saved autofilters and hidden rows are view state, not exclusions.** Several workbooks were saved with a filter applied.
  The filtered-out rows still hold valid rates and must be read.
- "0" in a rate cell means *no payout / declined* for that combination → `unsupported` (never "0% resolved"), unless the
  grid explicitly says that component earns no payout (then 0% is the published answer, see Reliance H2).
- Rates are stored differently per file: Digit and Tata store fractions (`0.295` = 29.5%), Reliance stores percent numbers
  (`22.5` = 22.5%), HDFC prints text (`15.00%`).

---

## 1. HDFC ERGO — `hdfc-ergo/feb-2025/Pvt Car New Grid Eff 1st Feb'25 (HDFC ergo) 1.pdf`

PDF with a real text layer, 2 pages. SHA-256 `d0900bf6…12bf9`.

**Validity:** p1 top "Effective from 1st Feb'25" — open-ended (no end date).

**Scope:** private car, sections **Package** (comprehensive) and **SAOD** only. **No TP / SATP rate anywhere** in the file.

**Rate tables (p1):** two tables, "Zone 1" and "Zone 2", identical layout.

| Row (slab) | Package · Petrol · NCB & N-NCB | Package · Non-Petrol · NCB | Package · Non-Petrol · N-NCB | SAOD · Petrol · NCB & N-NCB | SAOD · Non-Petrol · NCB | SAOD · Non-Petrol · N-NCB |
|---|---|---|---|---|---|---|
| Zone 1 `<10k` | 17.50% | 17.50% | 11.00% | 17.50% | 15.00% | 11.00% |
| Zone 1 `>10-50k` | 19.50% | 19.50% | 12.00% | 19.50% | 16.00% | 12.00% |
| Zone 1 `>50k-1L` | 21.00% | 21.00% | 13.00% | 21.00% | 17.00% | 13.00% |
| Zone 1 `>1L-2L` | 23.00% | 23.00% | 14.00% | 23.00% | 18.00% | 14.00% |
| Zone 1 `>2L` | 25.00% | 25.00% | 15.00% | 25.00% | 20.00% | 15.00% |
| Zone 2 `<10k` | 15.00% | 15.00% | 10.00% | 15.00% | 11.00% | 10.00% |
| Zone 2 `>10-50k` | 17.50% | 17.50% | 10.00% | 17.50% | 12.00% | 10.00% |
| Zone 2 `>50k-1L` | 20.00% | 20.00% | 12.00% | 20.00% | 13.00% | 10.00% |
| Zone 2 `>1L-2L` | 22.00% | 22.00% | 12.00% | 22.00% | 14.00% | 10.50% |
| Zone 2 `>2L` | 23.00% | 23.00% | 12.50% | 23.00% | 15.00% | 10.50% |

Text-layer x positions of the value columns (for the converter): ≈172, 262, 339, 412, 487, 562; row labels at x≈76.
Zone 1 rows at y≈170–237, Zone 2 rows at y≈338–405 (PyMuPDF coordinates, page 1).

**Footnotes (p1, below the tables):**
1. "Slab will be calculated basis comprehensive + SAOD GWP on PVT CAR (SATP premium is excluded for slab achievement)"
2. "*Non Petrol includes Diesel, CNG, LPG"
3. "#New Business will be considered as NCB"
4. "# EV and Hybrid is to be considered in Petrol Grid"

**Axes:**
- *Zone* — from the state/city table (p1 bottom → p2). Columns: Zone | State Name | Zone-1 | Zone-2. A state appears in
  exactly one zone column, except split states (by city): **Assam** (Rest of Assam, KAMRUP = Z1; Nagaon = Z2),
  **Karnataka** (BANGALORE = Z1; Rest of Karnataka = Z2), **Tamil Nadu** (ANDAMANS = Z1; Rest of Tamil Nadu = Z2),
  **Gujarat** (AHMEDABAD, DADRA & NAGAR HAVELI, DAMAN, VADODARA = Z1; Rest of Gujarat = Z2).
  Zone 2 also includes Haryana, Himachal Pradesh, Punjab, Uttar Pradesh, Uttarakhand, J&K, **NCR**, Chandigarh, Madhya
  Pradesh, Rajasthan, Chhattisgarh, Mizoram, Kerala. **Delhi = Zone 1** (p2). Not listed at all: Ladakh, Puducherry,
  Lakshadweep, Andaman & Nicobar as a state (only "ANDAMANS" under Tamil Nadu) → unsupported.
- *Slab* — premium slab, rupees: `<10k`, `>10-50k`, `>50k-1L`, `>1L-2L`, `>2L`. Boundaries are not defined at exactly
  10,000 / 50,000 / 1,00,000 / 2,00,000 → a premium exactly on a boundary is **ambiguous**. Which premium is the slab
  basis is an interpretation (see ASSUMPTIONS A3).
- *Section* — Package (comprehensive) or SAOD (stand-alone OD).
- *Fuel* — Petrol vs Non-Petrol (Diesel/CNG/LPG). EV and Hybrid → Petrol grid (footnote 4).
- *NCB* — NCB vs N-NCB (no NCB). Petrol columns are "NCB & N-NCB" (both). New business → NCB column (footnote 3).

**Not covered:** SATP policies, TP component of package policies, two-wheelers, commercial vehicles.

---

## 2. Go Digit — `godigit/march-2026/Large Insurance Brokers Mar'26 - Shared.xlsx`

14 sheets, all visible. SHA-256 `6efb7ca4…ac034`. No validity date inside the workbook; the folder/file name says Mar'26.

**Private-car sheets (the only ones in scope):**

| Sheet | Purpose | Layout |
|---|---|---|
| `4W  RTO` (**two spaces**) | RTO → cluster maps | B=RTO Code, C=4WTP cluster, D=4W Package cluster, E=4WSAOD cluster, F=PLR Cluster; header row 2, data rows 3–1724 (1,723 RTO codes, no duplicates) |
| `4W SATP` | private-car stand-alone TP rates | B=Cluster, C=Segment, D=Age, E="Max CD2" (fraction), F=Note; header row 2, rows 3–328. Col A on some rows is a helper concat formula (`=B&C&D`) — ignore |
| `4W New Business 1+3` | brand-new private cars (1-yr OD + 3-yr TP) | A=Cluster, B..H = make groups, I = "3+3 (Payable over 3 Yrs)"; rows 4–31 |

**There is no private-car Package or SAOD grid for renewal / rollover business.** The `4W  RTO` sheet has a `4WSAOD`
cluster column, but no sheet carries SAOD rates → renewal/rollover package and SAOD policies are **unsupported** for Digit.

**`4W SATP` axes:**
- *Cluster* — from `4W  RTO` column **C (4WTP)**. Label traps: case differs between sheets (`AP TS_BAD` vs `AP TS_Bad`,
  `DELHI` vs `Delhi`, `JH_BAD` vs `JH_Bad`, `NE_REF` vs `NE_Ref`); trailing spaces (`'AP TS_Good1 '`); compound rate-sheet
  labels that cover two clusters (`Delhi/NCR`, `AP TS_Good1/Good2`, `JH_Bad/JH_Good`). Matching must trim, ignore case,
  and expand `A/B` (and the short form `X_Good1/Good2` → `X_Good1`, `X_Good2`).
- `All_India_Decline` — a cluster (80 RTOs map to it, e.g. CG05) whose rows are all 0 → **declined**.
- *Segment* — fuel + cc band: `Petrol<1000`, `Petrol>1000`, `Petrol 1000-1500`, `Petrol>1500`, `CNG`, `CNG<1000`,
  `CNG>1000`, `CNG 1000-1500`, `CNG>1500`/`CNG >1500`, `Diesel`, `Diesel<1500`, `Diesel>1500`. Bands differ per cluster;
  a cc exactly on 1000 or 1500 is not defined (`<1000` vs `>1000`) → ambiguous.
- *Age* — `<10`, `>10`, `All` (years). Exactly 10 is undefined → ambiguous when it matters.
- *Max CD2* — the payout fraction (×100 = %). "Max" read as the published rate (ASSUMPTIONS A10).
- *Note* (col F) — free text written beside one row. Seen: "1000-1500CC and <10 age is declined" (HR_Bad, Kerala
  Petrol>1000), "More than 1500CC and 10+age is declined" (AP TS_Good1 row 27), "Few RTOs for … are declined"
  (Delhi/NCR, Delhi, NCR, Mumbai, Mumbai 2, RJ_Good). A note applies to the fuel of the row it sits on, and to its own
  cc/age condition. "Few RTOs …" notes do not name the RTOs → a policy matching the condition is **ambiguous**.

**`4W New Business 1+3`:** cluster names match `4W  RTO` column D (4W Package) **case-insensitively** (`BAD_UP`/`Bad_UP`,
`MUM`/`Mum`, …). Make groups: Tata, Kia, Mahindra, Hyundai, Toyota, a long "HEV-Mercedes Benz, Ford, BMW, …, Renault, …"
group (G3) and "Maruti, MG, Skoda, Volks, Honda, Renault, Others" (H3) — **Renault appears in both G3 and H3** →
ambiguous for Renault. The sheet does not say which premium the % applies to.

**Out of scope (other vehicle classes):** `CV Grid (excl. HCV)`, `HCV GRID`, `TAXI Segments and Location wise`,
`TW 1+1 & SATP`, `TW 1+5`, `2W Grid 5+5`, `TW SAOD with Flexi Options`, `School & Staff Bus `, `School & Staff Bus RTO`,
`CV RTO Mapping`, `2W RTO's`. Saved filters exist on `CV Grid (excl. HCV)` (col B = "Good UP", 802 rows hidden),
`TW 1+1 & SATP` (HR_Good), `CV RTO Mapping` (UP36, 1,920 rows hidden), `2W RTO's` — all view state.

---

## 3. Reliance — `reliance-indusind/feb-2026/Reliance Broking Premier  FEB 26 Grid.xlsx` (two spaces in name)

8 sheets, all visible. SHA-256 `50cd340b…b3142`.

**`PRIVATE CAR COMP, SAOD & STP`** (A1:Q17) — the private-car grid.
- A1 "Pvt Car Old Business Grid- Jan-26" → covers **old business** (renewal / rollover), month **Jan-26**.
- Header row 2: A Zone | B RTO region | C Petrol/Bifuel/Comp | D Diesel/EV/Comp | E SA OD | F STP. Values are percent
  numbers. Zone cells are merged (A3:A6 WEST, A7:A10 SOUTH, A11:A13 NORTH, A14:A17 EAST).
- Rows: 3 Mumbai, Pune, Goa · 4 Rest Of Maharashtra · 5 Gujrat · 6 Madhya Pradesh · 7 Banglore, Hyderabad ·
  8 rest of KA,TS,AP · 9 Kerala · 10 TamilNadu · **11 Delhi (22.5 | 10 | 20 | 0)** · 12 Punjab, HP , JK ·
  13 UP, Haryana , Rajasthan (12.5 | 5 | 15 | 0) · 14 NE , Odisha, Chhattisgarh · 15 Bihar , Jharkhand · 16 Kolkata ·
  17 West Bengal.
- **STP column F is 0 in every row** → stand-alone TP private car earns no payout here (unsupported).
- T&C, merged H:Q: **H2** "payout will made on OD Premium" · **H3** "Payout for < 1000 CC, PO will be 5% lesser than the
  above Grid" · **H4** "Standlone ZD policies 2.5%will be redused from the above Grid" · **H5** "EW of Pvivate car will be
  Flat 20% Payout" · **H6** "Addon Bundle (Tyre / RTI) if Sourced, 2.5% Additional Payout Shall be offered".

**`Enabler, PO Guidelines & T&C`:** mostly CV / school-bus rules. Private-car relevant: **A47** "3.CPA is mandatoryfor all
policies,Else 1% PO shall be deducted from the overall PO." and A48 (falsified NCB → 2.5% recovered; not checkable).

**`RTO List`** (A1:E1502): A Region_Code (`UP-16`), B RTO code (`UP16`), C Region_City, D Market_Type, E Zone.
Region_City has 74 values (e.g. `Delhi`, `Up1`, `Up2`, `Rom`, `Guj 1`, `Hp And Jammu`, `Chennai`, `Coimbatore`) that do
**not** line up 1:1 with the 15 "RTO region" labels of the PC sheet — a city → PC-row mapping is needed and is partly a
judgement (documented per value in the converter). Traps:
- **UP16 (Noida) → Region_City `Delhi`** (row 1253), likewise HR26/HR29/HR51/HR55 → `Delhi`. The insurer's own table
  puts these NCR RTOs in the Delhi region, so they take PC row 11, not row 13 (UP, Haryana, Rajasthan).
- Jaipur is listed under WEST zone in the RTO list while the PC sheet puts Rajasthan under NORTH (row label wins).
- Chandigarh, Uttarakhand/Dehradun, Pondicherry have no PC row of their own → resolve only where a row label clearly
  includes them, else unsupported.

**`Make Model wise segment`** (A1:C536): MAKE | MODEL_NO | VEHICLE_SEGMENT (SMALL, COMPACT, MIDSIZE, SUV / MUV, HIGH END).
`RENAULT KWID` = SMALL (row 397). The PC grid is **not** split by segment, so the segment confirms the model is known
but does not change the rate.

**`FEB'26 - Grid`** (A1:AU76): "PO Grid for FEB '26 FY 25-26" — commercial-vehicle grid; also has **AR:AT "PC STP
Non-Diesel"** by cc (<1000 / 1000–1500 / >1500). DELHI row 41: AR41:AT41 = 0 — consistent with the PC sheet STP = 0.

**Out of scope:** `TW SCOOTER GRID`, `Short Term Taxi` (image only), `Contest` (image only, CV).

---

## 4. Tata AIG — `tata-aig/march-2026/Tata AIG Standard Grid_Communication_Mar'26_F_v2_0212.xlsx`

7 sheets (2 hidden). SHA-256 `c62b657e…f879`.

**`General Guidelines`:** C7 "Payout % for Pvt Car- SATP on Net Premium; Package and SAOD on OD premium" · C9 "LTTP not be
considered for premium slab as well as payout %" · C10 "RTO Cluster identification- for all policies_RTO mapped on policy;
for Brand New- If RTO is not available; producer tagged to branch and RTO of that branch to be used".

**`Pvtcar`** (A1:BR568) — the private-car grid.
- F1 "Standard Grid for Pvt Car LOB to be applicable from 1st Nov'25 policies" (open-ended); F2 "Package/SAOD % on OD
  Premium; SATP % on Net Premium".
- Header row 5: F Concatenate (`=H&G&I&J&K&L`) | **G Type | H Business Type | I Fuel Type | J Section Text | K NCB |
  L Add On** | **M..BO = 55 cluster columns** (AHMEDABAD … **V = DELHI** … X = HARYANA … BO = ROWB2). Row 4 above the
  clusters says DM / HOM (not used). BQ/BR are a helper flag + concat — ignore.
- Data rows 6–565 (560 rows): Type ∈ {Compact, MPV SUV, Mid Size, Ultra High End, Mini, High End, Quadricycle};
  Business ∈ {Brand New, Renewal, Rollover}; Fuel ∈ {Diesel, CNG, Electric, Other Than Diesel}; Section ∈ {Package,
  SAOD, SATP}; NCB, Add On ∈ {Yes, No, All}. Values are fractions.
- **Saved autofilter A5:BR565 with J = "Package" → all 224 SAOD and 84 SATP rows are hidden (308 rows).** They are real
  rows. Example: **V511** (Renewal · Compact · CNG · SATP · All · All · DELHI) = **0.38**; every Type gives 0.38 for
  Renewal *and* Rollover CNG SATP in DELHI (V511…V563); Brand New CNG SATP DELHI = 0.20.
- Many clusters are 0 for some sections (e.g. HARYANA X = 0 for SATP) → no payout → unsupported.
- Columns A–E ("New Type / New Business / New Section Text / New NCB / New Fuel Type", rows 6–131) are a separate stale
  list whose header cells are `#REF!` and whose values do not line up with G–L of the same row — **ignore**.
- Row 567 = `SUBTOTAL(9, …)` check sums — ignore.
- **No model → Type table and no RTO → cluster table** in the workbook. The cluster comes from the RTO location printed on
  the policy (C10). Type is unknown unless every Type gives the same rate.
- **Business type buckets assume a continuous policy**: there is no bucket or rule for lapsed / break-in business
  (ASSUMPTIONS A13).

**Ignore:** hidden `cv checks`, `pci checks` (stale pivots). **Out of scope:** `CV`, `TW` (filtered to Scooter/Renewal/
Package — view state), `Pvtcar_Extended Warranty` (extended warranty product, not a motor policy).
