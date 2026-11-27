# Expected answers for the four sample policies

Worked by hand in M0 from the policy scans and the grid files. **These are the golden values for the rating tests.**
Every value is cited: policy → `page · "quote"`; XLSX → `Sheet!Cell`; PDF grid → `page · table · row · column`.
The challenge bundle contains no answer key, so nothing here is copied from elsewhere.
Interpretations are numbered `A#` and explained in [ASSUMPTIONS.md](ASSUMPTIONS.md); open decisions are marked **[Q#]**.

Hand-transcribed facts (page + verbatim quote) are in `tests/fixtures/expected-facts/<sample>.json`.

## Summary

| # | Sample | OD | TP | Overall |
|---|---|---|---|---|
| 1 | `pvt-car-comprehensive-hdfc-ergo.pdf` | **resolved 15%** | **unsupported** — grid publishes no TP rate | resolved (Q1) |
| 2 | `pvt-car-satp-go-digit.pdf` | **not applicable** (stand-alone TP) | **resolved 29.5%** | resolved |
| 3 | `pvt-car-comprehensive-reliance.pdf` | **resolved 17.5%** (fuel inferred: petrol) (Q2, adopted) | **resolved 0%** — payout on OD premium only | resolved |
| 4 | `pvt-car-satp-tata-aig.pdf` | **not applicable** (stand-alone TP) | **unsupported** — 578-day lapse, grid has no bucket for lapsed business | unsupported |

Overall state rule (Q1, adopted): ambiguous if any applicable component is ambiguous; otherwise resolved if at least one
applicable component is resolved (the other component keeps its own state and is listed as a warning); otherwise unsupported.

---

## 1. HDFC ERGO — comprehensive

**Facts (all on p1, the schedule; p3 the proposal transcript repeats them identically — no conflict)**

| Fact | Value | Citation |
|---|---|---|
| Insurer | HDFC ERGO | p1 · "HDFC ERGO General Insurance Company Limited" |
| Policy type | Comprehensive (package) | p1 · "PRIVATE CAR COMPREHENSIVE POLICY" |
| Registration | HR-26-FB-8239 → RTO **HR26** → state **Haryana** | p1 · "Registration No HR-26-FB-8239" |
| RTO location | Gurgaon | p1 · "RTO GURGAON" |
| Make / model | Mahindra Bolero Neo N10 (R) | p1 · "MAHINDRA" · "BOLERO NEO-N10 (R)" |
| Fuel | **not printed** (no fuel field on any page) | — |
| CC / mfg year | 1493 / 2023 | p1 · "Cubic Capacity /Watts 1493" · "Year of Manufacture 2023" |
| NCB (this policy) | 35% | p1 · "Less: No Claim Bonus (35%)" |
| Net OD premium | ₹8,053 (basic OD 2,433 − NCB 852 + add-ons 6,472) | p1 · "Net Own Damage Premium (a) 8053" |
| TP premium | basic ₹3,416; net liability ₹3,816 | p1 · "Basic Third Party Liability 3416" |
| Total package (excl. GST) / total | ₹11,869 / ₹14,005 | p1 · "Total Package Premium (a+b) 11869" · "Total Premium 14005" |
| Period | 29/03/2026 – 28/03/2027 | p1 · "From 29/03/2026 To 28/03/2027" |
| Previous insurer / period | Tata AIG, 29/03/2025 – 28/03/2026 (NCB 25%) | p1 · "29/03/2025 to 28/03/2026 of TATA AIG GENERAL INSURANCE CO.LTD." |

**Derived:** business type **rollover** (previous insurer ≠ current); cover continuous (previous ends 28/03/2026, this
starts 29/03/2026 → 0-day gap).

**Lookup**
1. Grid: `hdfc-ergo/feb-2025/Pvt Car New Grid Eff 1st Feb'25 (HDFC ergo) 1.pdf`, p1 "Effective from 1st Feb'25";
   policy starts 29/03/2026 → in force.
2. Zone: Haryana → **Zone 2** (p2 · zone table · row "Haryana" · column "Zone-2"). Cross-check: Gurgaon is in NCR →
   p2 · row "NCR" · "Zone-2". Both agree.
3. Section: comprehensive → **Package** columns.
4. Slab: net OD premium ₹8,053 → **`<10k`** (p1 · Zone 2 table · row "<10k"). Every OD figure on the policy
   (2,433 / 1,581 / 8,053) gives the same slab. Basis per footnote p1 "Slab will be calculated basis comprehensive + SAOD
   GWP on PVT CAR (SATP premium is excluded for slab achievement)" — read as the OD premium (A3) (Q3, adopted).
5. NCB: the policy carries NCB (35%) → **NCB** column.
6. Fuel: not printed. Package · Petrol · "NCB & N-NCB" = **15.00%**; Package · Non-Petrol · "NCB" = **15.00%** →
   identical, so **fuel does not change the result** (no inference needed).
7. **OD = 15.00%** — p1 · Zone 2 table · row "<10k" · columns "Package / Petrol / NCB & N-NCB" and
   "Package / Non - Petrol / NCB".
8. **TP = unsupported** — the grid has only Package and SAOD columns and no TP / SATP rate anywhere (p1–p2); the payout
   base is not stated, so no TP rate can be read (A4).

**Alternatives shown in the trace:** if the slab were the policy's whole GWP (₹11,869 excl. GST or ₹14,005 incl.) →
`>10-50k` → 17.50% (A3, (Q3, adopted)).

---

## 2. Go Digit — stand-alone TP

**Facts**

| Fact | Value | Citation |
|---|---|---|
| Insurer | Go Digit | p1 · "Go Digit General Insurance Ltd." |
| Policy type | Stand-alone TP | p1 · "Digit Private Car Liability Only Policy" |
| Registration | UP78FZ1372 (printed in **faint grey**) → RTO **UP78** | p1 · "Vehicle Registration No. UP78FZ1372" |
| RTO location | Kanpur Nagar, Uttar Pradesh (consistent with UP78) | p1 · "RTO Location Kanpur Nagar,UTTAR PRADESH" |
| Make / model | Hyundai Santro New 1.1MT Corporate | p1 · "HYUNDAI" · "SANTRO NEW/1.1MT CORPORATE" |
| Fuel / CC | Petrol / 1086 cc | p1 · "Fuel Type Petrol" · "Cubic Capacity 1086 CC" |
| Mfg year | **"0001-01-01" — invalid placeholder** | p1 · "Year of Mfg. 0001-01-01" |
| Registration year | 2019 | p1 · "Year of Regn. 2019" |
| Period / issued | 25-Mar-2026 – 24-Mar-2027 / 24-Mar-2026 | p1 · "25-Mar-2026 00:00:01" · "Policy Issue Date 24-Mar-2026" |
| TP premium | basic ₹3,416; net ₹3,466; final ₹4,089.88 | p2 · "Basic Third-Party Liability 3416.00" · "Net Premium 3466.00" |
| Previous insurer / expiry | Go Digit / 24-Mar-2026 | p2 · "Previous Insurer Go Digit General Insurance Limited" · "Previous Policy Expiry Date 24-Mar-2026" |

**Derived:** business type **renewal** (same insurer — challenge rule); continuous (0-day gap); vehicle age ≈ 7 years from
the registration year (mfg year unusable, A11).

**Lookup**
1. Grid: `godigit/march-2026/Large Insurance Brokers Mar'26 - Shared.xlsx`; private-car SATP sheet `4W SATP`.
2. OD: **not applicable** — liability-only policy (p1 title).
3. Cluster: UP78 → `4W  RTO`!B1609:C1609 → 4WTP cluster **`UP_Bad`** (column C "4WTP" is the TP cluster;
   D/E/F are package/SAOD/PLR clusters and are not used for SATP).
4. Segment: Petrol, 1086 cc → **`Petrol>1000`** (`UP_Bad` offers only `Petrol<1000` / `Petrol>1000`).
5. Age: `UP_Bad` rows all have Age = `All` → age does not matter, so the invalid mfg year does not block the lookup.
6. Note: `4W SATP`!F293 is empty; no decline applies. `UP_Bad` ≠ `All_India_Decline`.
7. **TP = 29.5%** — `4W SATP`!B293:E293 (`UP_Bad` | `Petrol>1000` | `All` | 0.295). Column E header "Max CD2" (A10).

---

## 3. Reliance — comprehensive

**Facts**

| Fact | Value | Citation |
|---|---|---|
| Insurer / type | Reliance General, package (comprehensive) | p2 · "Reliance Private Car Package Policy- Schedule" |
| Registration | UP16CS5830 → RTO **UP16** | p2 · "Registration No. UP16CS5830" |
| RTO location | Noida, Uttar Pradesh | p2 · "RTO Location UTTAR PRADESH - Noida" |
| Make / model / variant | Renault Kwid 1.0 RXT O | p2 · "RENAULT KWID 1.0 RXT O" |
| CC / mfg | 999 cc / Oct-2020 | p2 · "CC / HP 999" · "Mfg. Month & Year OCT-2020" |
| Fuel | **not printed** — proposal Q23 (non-conventional fuel) left blank; CNG/LPG kit value 0.00 | p11 · "Whether the Vehicle is driven by Non-conventional source of power?" · p2 · "CNG / LPG Kit ₹ 0.00" |
| NCB | 25% (previous policy 20%) | p2 · "Deduct 25 % for NCB" · p13 · "NO CLAIM BONUS allowed under previous policy (%) 20" |
| OD premium | ₹4,714.00 total OD | p2 · "TOTAL OWN DAMAGE PREMIUM 4,714.00" |
| TP premium | basic ₹2,094; total liability ₹2,519 | p2 · "Basic Liability (TPPD 1) 2,094.00" |
| CPA | opted, ₹375 | p2 · "Compulsory PA cover to Owner Driver 375.00" |
| Add-ons | Nil Dep, Consumables, Engine Protector, Personal Belongings, Key Protect, Emergency Medical, 24/7 RSA; **Tyre Protector: No, Return to Invoice: No** | p2 add-on list · p11 · "Tyre Protector( Applicable only for annual Policy) No" · "Return to Invoice (Applicable only for Annual Policy) No" |
| Period / invoice date | 23-Dec-2025 – 22-Dec-2026 / 12 Dec 2025 | p2 · "From 00:00 Hrs on 23-Dec-2025 to Midnight of 22-Dec-2026" |
| Previous insurer / expiry | Reliance General / 22-Dec-25 (period 23/12/2024 – 22/12/2025) | p13 · "Full Name of previous insurer Reliance General Insurance Company Ltd." · "Previous Policy Expiry 22-Dec-25" |

**Derived:** business type **renewal** (same insurer); continuous (0-day gap).

**Lookup**
1. Grid: `reliance-indusind/feb-2026/Reliance Broking Premier  FEB 26 Grid.xlsx`, sheet
   `PRIVATE CAR COMP, SAOD & STP`, A1 "Pvt Car Old Business Grid- Jan-26" → old business (renewal) ✓.
   **Warning:** grid month Jan-26 (file FEB 26) vs policy start 23-Dec-2025 / invoice 12-Dec-2025 (A8).
2. RTO: UP16 → `RTO List`!A1253:E1253 (`UP-16` | `UP16` | **`Delhi`** | `T20` | `NORTH`) → PC row 11
   (`PRIVATE CAR COMP, SAOD & STP`!A11:B11 NORTH / **Delhi**). By state alone it would be row 13 (UP) — the insurer's
   own RTO table wins (A7).
3. Model: `Make Model wise segment`!A397:C397 RENAULT | KWID | **SMALL** — model identified; the PC grid has no segment
   split, so the segment does not change the rate.
4. Fuel: not printed. Petrol → C11 = **22.5**; Diesel → D11 = **10** — **the fuel changes the answer.** The Kwid is sold
   only with petrol engines → fuel **inferred = petrol** (flagged `inferred`, confidence lowered) (Q2, adopted), A5.
5. Footnote `PRIVATE CAR COMP, SAOD & STP`!H3 "Payout for < 1000 CC, PO will be 5% lesser than the above Grid": 999 cc <
   1000 → 22.5 − 5 = **17.5** (percentage points, A6).
6. Other T&C: H4 standalone-ZD reduction — not a stand-alone ZD policy → no effect. H5 extended warranty — n/a.
   H6 Tyre/RTI bundle +2.5 — neither add-on opted → no effect. `Enabler, PO Guidelines & T&C`!A47 CPA mandatory else −1%
   — CPA opted → no deduction.
7. **OD = 17.5%** — C11 (22.5) adjusted by H3 (−5).
8. **TP = 0% (resolved)** — H2 "payout will made on OD Premium": the grid explicitly pays nothing on TP (A9).

**Alternatives shown in the trace:** diesel → D11 10 − 5 = 5%; "5% lesser" read as relative → 22.5 × 0.95 = 21.375%.

---

## 4. Tata AIG — stand-alone TP

**Facts**

| Fact | Value | Citation |
|---|---|---|
| Insurer / type | Tata AIG, stand-alone TP | p1 · "Auto Secure - Liability Only Policy" |
| Registration | DL 9C AB 2893 → RTO **DL9C** (Delhi) | p4 · "Registration No. DL 9C AB 2893" |
| RTO location | Delhi (policy also prints "Zone A" — the tariff zone, not a grid cluster, A18) | p4 · "RTO Location DELHI" |
| Make / model / variant | Maruti Zen Estilo LXI CNG, hatchback | p4 · "MARUTI / ZEN ESTILO / LXI CNG" |
| Fuel / CC | CNG / 998 cc | p4 · "Fuel Type CNG" · "CC/KW 998" |
| Mfg / registration | 2011 / 02/11/2011 | p4 · "Mfg. Year 2011" · "Date of Registration 02/11/2011" |
| TP cover period | 01/04/2026 – 31/03/2027 | p1 · "Third-Party Cover 01/04/2026 (00:00 Hrs) 31/03/2027 (Midnight)" |
| TP premium | basic ₹2,094 + CNG kit ₹60 = net ₹2,154; total ₹2,542 | p5 · "Basic TP premium 2094" · "Net Premium (B) 2154" |
| Previous insurer | Tata AIG | p11 · "Name of the Insurer: TATA AIG GENERAL INSURANCE CO.LTD." |
| Previous cover | **Package, expired 30/08/2024** (OD and TP 31/08/2023 – 30/08/2024) | p11 · "Date of Expiry: 30/08/2024" · "Type of Cover: Package" |
| Receipt date | 31/03/2026 | p10 · "Receipt Date 31/03/2026" |

**Derived:** business type **renewal** by the challenge rule (same insurer) — **but cover lapsed**: previous cover ended
30/08/2024, this cover starts 01/04/2026 → **578 days uncovered** (31/08/2024 – 31/03/2026). Vehicle age 14 y 5 m.

**Lookup**
1. Grid: `tata-aig/march-2026/Tata AIG Standard Grid_Communication_Mar'26_F_v2_0212.xlsx`, sheet `Pvtcar`; F1 "Standard
   Grid for Pvt Car LOB to be applicable from 1st Nov'25 policies" → in force; F2 "… SATP % on Net Premium".
2. OD: **not applicable** — liability-only policy.
3. Section: SATP → J = "SATP". The sheet's saved filter (J = "Package") hides these rows — read anyway.
4. Cluster: RTO location Delhi → column **V "DELHI"** (`Pvtcar`!V5; `General Guidelines`!C10 "RTO mapped on policy").
5. Fuel: CNG → I = "CNG". Type: not printed, no model→Type table — but all 7 Types give the same value below, so Type
   does not matter.
6. **Business type:** the grid's buckets are Brand New / Renewal / Rollover (`Pvtcar`!H). The vehicle is not brand new
   (registered 2011) and the policy is **not a continuous renewal or rollover**: there was a 578-day gap with no cover.
   The grid publishes no bucket or rule for lapsed (break-in) business, so placing this policy in the Renewal row would be
   an inference the grid does not support (A13).
7. **TP = unsupported** — reason: lapsed cover (578 days > 90-day continuity limit); no break-in bucket in `Pvtcar`!H.
   The trace shows the nearest row and why it is not used: `Pvtcar`!V511 (Renewal · Compact · CNG · SATP · DELHI) =
   0.38 → 38% on net premium; the same 0.38 for every Type and for Rollover (V511…V563).
8. Clarifying question offered: "Tata AIG treats this lapsed same-insurer policy as a Renewal — confirm?" → if confirmed,
   re-rate → TP 38% (V511), confidence medium.

**Overall: unsupported** (the only applicable component is unsupported).
