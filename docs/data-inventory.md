# BenefitDial — data inventory (read-only)

**Prepared:** 2026-12-04 (all source checks performed 2026-12-04 18:12–18:30
Pacific = 2026-12-05 02:12–02:30 UTC).
**Lane:** M2 — read-only inventory + staleness gate.
**Repo:** `Oak-Main/BenefitClock`, branch `mcode/m2-benefitdial`.

> **No data value, figure, table value or date on this site was changed by
> this lane.** The task's evidence pack of primary-source figures was never
> supplied, so every figure that would need updating is recorded below as an
> **OPEN figure** with the source that would settle it. The only things this
> lane added are `docs/data-freshness.json`, `tests/staleness-gate.test.mjs`
> and this file.

## How this was checked

- **Repo:** the site was built (`npm run build`, 16 pages) and every
  data-derived value was extracted from the built HTML by token, page by page.
- **Live:** all 16 pages and all 7 runtime JSON feeds were fetched from
  `https://benefitdial.com` on 2026-12-04 and compared value by value against
  the local build. **All 7 feeds are byte-identical** (SHA-256 equal) and
  **every data value on every page agrees**. The live site is the same build.
- **Sources:** each source below was read first-hand and the date of the read
  is recorded next to it.

---

## 1. The datasets

| # | Dataset (committed) | Source | Publishing interval | Newest data point | Age at 2026-12-04 | Where it shows |
|---|---|---|---|---|---|---|
| 1 | `src/data/cola-history.csv` | SSA COLA determination (annual, each October) | 365 d + 45 d grace | 2026-10-14 (the `announced` column of the 2027 row) | 51 d | §2.1 |
| 2 | `src/data/benefit-examples.csv` | SSA annual COLA fact sheet | 365 d + 45 d | 2026-11-26 (the `read …` date in the `source` column) | 8 d | §2.2 |
| 3 | `src/data/medicare-figures.csv` | CMS Parts A & B premiums/deductibles fact sheet (annual, each November) + Medicare.gov Part D annual parameters | 365 d + 45 d | 2026-11-19 (`verified`; `source_updated` 2026-11-17) | 15 d | §2.3 |
| 4 | `src/data/part-b-irmaa-2027.csv` | Same CMS fact sheet (the IRMAA table) | 365 d + 45 d | 2026-11-19 (`verified`; `source_updated` 2026-11-17) | 15 d | §2.4 — **rendered nowhere** |
| 5 | `src/data/aep.csv` | 42 CFR 422.62 (statutory) + CMS MA/Part D Enrollment & Disenrollment Guidance | 365 d + 45 d | 2026-10-15 (`source_updated`, the `current` row) | 50 d | §2.5 |
| 6 | `src/data/landscape-current.csv` (+ `landscape-current.provenance.json`) | CMS Landscape Source File, CY2026 | 365 d + 45 d | 2026-10-29 (`downloadDate`) | 36 d | §2.6 |
| 7 | `src/data/landscape-next.csv` (+ `landscape-next.provenance.json`) | CMS Landscape Source File, CY2027 | 365 d + 45 d | 2026-10-29 (`downloadDate`) | 36 d | §2.6 |
| 8 | `src/data/crosswalk.csv` (+ `crosswalk.provenance.json`) | CMS Contract Year Plan Crosswalk | 365 d + 45 d | 2026-10-29 (`downloadDate`) | 36 d | §2.6 |

Intervals, the URL that evidences each one and the date that URL was checked
are in `docs/data-freshness.json`. The grace of 45 days covers the sources'
own observed slippage (the SSA determination's Federal Register notice was
published 2025-11-03 for the 2026 cycle, and 2017-12-15 for the 2018 cycle).

---

## 2. Every figure the site shows, and when it was last updated

### 2.1 SSA COLA — `src/data/cola-history.csv` — updated **2026-10-14**

| Figure | Value | Lives in | Shown on |
|---|---|---|---|
| 2027 COLA | **3.6%** | `cola-history.csv` row `2027` (`status=official`) | `/`, `/cola-calculator`, `/guides`, `/guides/2027-social-security-cola`, `/guides/medicare-premiums-2027`, `/guides/part-b-premium-and-your-cola`, `/guides/what-changed-medicare-2027`, `/how-it-works`, `/key-dates`, `/open-enrollment` |
| 2027 announcement date | **October 14, 2026** | `cola-history.csv` `announced` | the same ten pages, plus `/about` |
| 2026 COLA (prior year) | **2.8%** | `cola-history.csv` row `2026` | `/cola-calculator`, `/guides/2027-social-security-cola`, `/how-it-works` |
| COLA history 2023–2027 | **8.7 / 3.2 / 2.5 / 2.8 / 3.6 %** | `cola-history.csv` rows 2023–2027 | the bar chart and the history table on `/cola-calculator`, `/guides/2027-social-security-cola`, `/how-it-works` |
| "Figures verified" (COLA pages) | **November 16, 2026** | `medicare-figures.csv` `verified` — see the note under §2.3 | `/`, `/cola-calculator`, `/open-enrollment` |

### 2.2 SSA COLA dollar examples — `src/data/benefit-examples.csv` — updated **2026-11-26**

Shown as one generated table on `/guides/2027-social-security-cola`.

| Benefit level | Before | After | Change / month | Change / year | Source row |
|---|---|---|---|---|---|
| Average retirement benefit | $2,095 | $2,170 | +$75 | +$900 | `average` |
| Maximum benefit, worker retiring at full retirement age | $4,152 | $4,188 | +$36 | +$432 | `max_fra` (SSA's own 2027 figure, not base × COLA) |
| SSI (individual) | $994 | $1,029 | +$35 | +$420 | `ssi_individual` |
| SSI (eligible couple) | $1,491 | $1,544 | +$53 | +$636 | `ssi_couple` |
| Retired couple (two average benefits) | $4,190 | $4,340 | +$150 | +$1,800 | `couple` — **derived** (2 × $2,095), labelled as such |

### 2.3 Statutory Medicare figures — `src/data/medicare-figures.csv` — updated **2026-11-19**

| Figure | Value | Token | Shown on |
|---|---|---|---|
| Part B standard premium, 2026 | **$202.90** | `PART_B_PREMIUM` | `/`, `/cola-calculator`, `/guides`, `/guides/medicare-premiums-2027`, `/guides/part-b-premium-and-your-cola`, `/open-enrollment` |
| Part B annual deductible, 2026 | **$283** | `PART_B_DEDUCTIBLE` | `/guides/medicare-premiums-2027`, `/guides/part-b-premium-and-your-cola`, `/open-enrollment` |
| Part D out-of-pocket cap, 2026 | **$2,100** | `PART_D_OOP_CAP` | `/guides/what-changed-medicare-2027`, `/open-enrollment` |
| Part D deductible, 2026 | **$615** | *(no token)* | **rendered nowhere** |
| Part B standard premium, 2027 | **$209.40** | `PART_B_PREMIUM_NEXT` | `/guides`, `/guides/medicare-premiums-2027`, `/open-enrollment` |
| Part B annual deductible, 2027 | **$292** | `PART_B_DEDUCTIBLE_NEXT` | `/guides/medicare-premiums-2027`, `/open-enrollment` |
| Part D out-of-pocket cap, 2027 | **$2,400** | `PART_D_OOP_CAP_NEXT` | `/guides`, `/guides/what-changed-medicare-2027`, `/open-enrollment` |
| Part D deductible, 2027 | **$700** | *(no token)* | **rendered nowhere** |
| "Figures verified" / "Data last refreshed" | **November 16, 2026** | `DATA_UPDATED` | `/`, `/cola-calculator`, `/medicare-plan-changes`, `/open-enrollment` |

**Note on that last row.** The label reads the `verified` date of the newest
**`status=official`** row, which is the 2026 row (verified 2026-11-16). The
2027 Part B figures were confirmed first-hand on 2026-11-19 but sit on a
`status=announced` row, which the build excludes. The label therefore
understates the freshness of the 2027 figures by three days. Conservative
rather than wrong; logged as OPEN-5.

### 2.4 Part B IRMAA — `src/data/part-b-irmaa-2027.csv` — updated **2026-11-19**

15 rows: 6 individual tiers, 6 joint tiers, 3 separate-filing tiers. Each row
carries the MAGI band, the IRMAA amount and the total monthly premium
(individual: $0.00 / $83.70 / $209.40 / $335.00 / $460.60 / $502.40 added to
the $209.40 base; totals $209.40 / $293.10 / $418.80 / $544.40 / $670.00 /
$711.80; MAGI bands $112,000 / $141,000 / $177,000 / $212,000 / $500,000;
joint bands $224,000 / $282,000 / $354,000 / $424,000 / $750,000; separate
bands $112,000 / $388,000).

**No page renders this table.** The only IRMAA figures a reader sees are the
MAGI thresholds **$112,000** (individual) and **$224,000** (joint) and the
first-tier total **$293.10**, all hardcoded in `src/pages/guide-premiums.html:33`
rather than tokenised. The CSV is a staged record that nothing reads except
`tests/medicare-2027-partb.test.mjs`, which checks it is not half-filled.
Logged as OPEN-4.

### 2.5 Enrolment season — `src/data/aep.csv` — updated **2026-10-15**

| Figure | Value | Token |
|---|---|---|
| AEP window | **October 15 – December 7, 2026** | `AEP_WINDOW_RANGE_LONG` |
| Coverage year | **2027** | `AEP_COVERAGE_YEAR` |
| MA Open Enrollment Period | **January 1 – March 31, 2027** | `AEP_MA_OEP_RANGE_LONG` |
| Non-renewal SEP starts | **December 8** | `AEP_NONRENEWAL_SEP_START` |

Shown on `/`, `/about`, `/guides`, `/guides/aep-checklist`,
`/guides/medicare-aep-2026`, `/guides/medicare-premiums-2027`,
`/guides/part-b-premium-and-your-cola`, `/guides/what-changed-medicare-2027`,
`/key-dates`, `/medicare-plan-changes`, `/open-enrollment`.

### 2.6 CMS plan data — the three archive-backed files — downloaded **2026-10-29**

| File | Release the site is pinned to | Rows | What it feeds |
|---|---|---|---|
| `landscape-current.csv` (CY2026) | `CY2026 Landscape (202609) (ZIP)` | 2,288 | the prior-year half of the plan comparison |
| `landscape-next.csv` (CY2027) | `CY2027 Landscape (202610) (ZIP)` | 2,137 | the next-year half |
| `crosswalk.csv` (CY2026 → CY2027) | `Contract Year (CY) 2027 Plan Crosswalk: Read Me, October 1, 2026` | 1,845 | the identity mapping and status: renewal 938, consolidation 313, termination 235, new 201, service-area-reduction 158 |

Each carries a provenance sidecar with the source URL, release label, download
date and SHA-256 of the archive and of the normalised output. The two plan
files and the crosswalk feed `/medicare-plan-changes` (at runtime, through
`/data/*.json`) and `/guides/what-changed-medicare-2027`.

**The site is pinned one CMS release behind on `landscape-next`** — see
OPEN-1.

### 2.7 The runtime feeds (`/data/*.json`, fetched by the browser)

All seven are byte-identical between the local build and production
(SHA-256 equal, checked 2026-12-04).

| Feed | Bytes | Last updated | Carries |
|---|---|---|---|
| `/data/cola.json` | 4,166 | 2026-10-14 | the COLA cycle, its history and the dollar examples |
| `/data/medicare-figures.json` | 2,568 | 2026-11-19 | Part B / Part D figures and their history |
| `/data/aep.json` | 1,805 | 2026-10-15 | the enrolment season and its history |
| `/data/manifest.json` | 3,498 | 2026-10-29 | the plan years, the per-part provenance, the sample flag |
| `/data/plans-current.json` | 875,099 | 2026-10-29 | 2,288 CY2026 plan rows |
| `/data/plans-next.json` | 817,871 | 2026-10-29 | 2,137 CY2027 plan rows |
| `/data/crosswalk.json` | 196,969 | 2026-10-29 | 1,845 crosswalk rows |

### 2.8 Per page — the distinct data values each page shows

| Page | Data values shown |
|---|---|
| `/` | 3.6% · 2027 · Oct 14 2026 · Nov 16 2026 · 2026 · Oct 15 – Dec 7 2026 · Jan 1 · Jan 1 – Mar 31 2027 |
| `/about` | 2027 · 2026 · Oct 15 · Dec 7 |
| `/404` | 2027 · 2026 |
| `/cola-calculator` | 3.6% · 2027 · Oct 14 2026 · Nov 16 2026 · 2026 · 2.8% · $202.90 |
| `/guides` | 3.6% · 2027 · 2026 · $202.90 · $2,400 · $209.40 · Oct 15 · Dec 7 |
| `/guides/2027-social-security-cola` | 3.6% · 2027 · Oct 14 2026 · 2026 · 2.8% · the five dollar-example rows · the CPI-W worked example (§3) |
| `/guides/aep-checklist` | 2027 · 2026 · Oct 15 · Dec 7 2026 · Oct 15 – Dec 7 2026 · Jan 1 2027 · Jan 1 – Mar 31 2027 · Dec 8 |
| `/guides/medicare-aep-2026` | Oct 14 2026 · Oct 15 – Dec 7 2026 · Jan 1 2027 · Jan 1 – Mar 31 2027 · Dec 8 · 2027 · 2026 |
| `/guides/medicare-premiums-2027` | 3.6% · 2027 · Oct 14 2026 · 2026 · $202.90 · $283 · $209.40 · $292 · Oct 15 · Dec 7 |
| `/guides/part-b-premium-and-your-cola` | 3.6% · 2027 · Oct 14 2026 · 2026 · $202.90 · $283 |
| `/guides/what-changed-medicare-2027` | 2027 · 2026 · $2,100 · $2,400 · Oct 15 · Dec 7 |
| `/how-it-works` | 3.6% · 2027 · Oct 14 2026 · 2026 · 2.8% |
| `/key-dates` | 3.6% · 2027 · Oct 14 2026 · 2026 · Oct 15 · Dec 7 2026 · Oct 15 – Dec 7 2026 · Jan 1 2027 · Jan 1 – Mar 31 2027 · Dec 8 |
| `/medicare-plan-changes` | 2027 · 2026 · Nov 16 2026 · Dec 7 · Dec 8 · the plan comparison at runtime |
| `/open-enrollment` | 3.6% · 2027 · Oct 14 2026 · Nov 16 2026 · 2026 · $202.90 · $283 · $2,100 · $2,400 · $209.40 · $292 · Oct 15 · Dec 7 2026 · Oct 15 – Dec 7 2026 · Jan 1 2027 |
| `/privacy` | 2026 |
| `/terms` | 2026 |

---

## 3. Figures that live OUTSIDE the data layer

These are reader-facing numbers typed into markup or into the build. The
staleness gate cannot see them, and a yearly data refresh will not move them.

| Figure | Value | Where it lives | Last updated |
|---|---|---|---|
| MA-PD plan count | 34 (2025) → 32 (2026) | `scripts/build.mjs:466` (chart) + `src/pages/guide-medicare-changes.html:38,102,172` + `src/pages/medicare-plan-changes.html:161` | **no date recorded anywhere** |
| Stand-alone PDP count | 474 (2025) → 367 (2026) | `scripts/build.mjs:471` (chart) + `src/pages/guide-medicare-changes.html:38,102,172` + `src/pages/key-dates.html:80` | **no date recorded anywhere** |
| Part B premium increase | $6.50 | `src/pages/guide-premiums.html:3,30,78,119,139` | **no date recorded** (reconciles: 209.40 − 202.90) |
| Part B deductible increase | $9 | `src/pages/guide-premiums.html:30` | **no date recorded** (reconciles: 292 − 283) |
| IRMAA MAGI thresholds | $112,000 / $224,000 | `src/pages/guide-premiums.html:33` | **no date recorded** (matches the 2027 CMS fact sheet) |
| IRMAA first-tier total | $293.10 | `src/pages/guide-premiums.html:33` | **no date recorded** (matches `part-b-irmaa-2027.csv`) |
| Historical Part B premiums | $164.90 / $174.70 / $185.00 and +$9.80 / +$10.30 / +$17.90 | `src/pages/guide-premiums.html:41-44` | **no date recorded** (all reconcile against `medicare-figures.csv`) |
| CMS announcement date, in prose | "November 17, 2026" | `src/pages/guide-premiums.html:78,139` | **no date recorded** (matches the fact sheet) |
| CPI-W worked example | 317.265 · 328.746 · 11.481 · 3.62% | `src/data/cola-history.csv`, printed on `/how-it-works` and the COLA guide | [SSA COLA calculation](https://www.ssa.gov/oact/cola/latestCOLA.html), checked 2026-12-24 |
| COLA history table, hardcoded rows | 8.7% (2023) · 3.2% (2024) · 2.5% (2025) | `src/pages/guide-cola.html:99-110` | **no date recorded** (all match SSA's published history) |
| Part B funding share | 25% | `src/pages/guide-premiums.html:96,142` | programme fact, not annual data |
| Historical projection | ~$209.50 | `src/pages/guide-premiums.html:31` | correct as history (the official figure is $209.40) |

**Illustrative figures, not data** (labelled as such on the page, recorded so
nobody re-opens them): `$180 / $195 / $45 / $15 / $2,000 / $2,060 / 3%` on
`/guides/part-b-premium-and-your-cola` ("Every dollar figure above is round
and made up…"); `$0-premium plan with a $95 specialist copay` on
`/guides/aep-checklist`; `$2,000 benefit, a 3% raise works out to $60 a month`
on `/guides/2027-social-security-cola`.

---

## 4. OPEN figures — stale, unsourced, or unverifiable

Each row is a figure the site states that this lane could **not** confirm
against a current primary source, or that a newer source release has
superseded. **None was changed.**

### OPEN-1 — the site is pinned one CMS release behind on the CY2027 plan data

- **Figure:** every plan premium, drug deductible, maximum out-of-pocket
  amount and star rating for 2027 on `/medicare-plan-changes` (2,137 rows).
- **Shipped:** `CY2027 Landscape (202610) (ZIP)`, downloaded 2026-10-29.
- **Update 2026-12-24:** CMS now lists `(202612)` as its only CY2027 file, on a
  page last modified 12/15/2026. The owner approved taking it; it waits for the
  archive, because the build machine cannot download from www.cms.gov.
- **Source's latest release:** `CY2027 Landscape (202611) (ZIP)` —
  <https://www.cms.gov/files/zip/cy2027-landscape-202611.zip>, 12,580,399
  bytes, HTTP `Last-Modified: 2026-11-03`. It is the first item in CMS's
  download list at <https://www.cms.gov/medicare/coverage/prescription-drug-coverage>
  (page last modified 11/03/2026 04:06 PM). **Checked 2026-12-04.**
- **The shipped archive is intact:** `cy2027-landscape-202610.zip` is still
  12,746,875 bytes with `Last-Modified: 2026-10-20` — the same size this repo
  recorded, i.e. CMS has not silently replaced it.
- **What settling it needs:** re-download the (202611) archive, re-run
  `scripts/normalize-landscape.mjs`, re-commit `landscape-next.csv` and its
  provenance sidecar. That is a **data change**, so it was not made here.
- **Consequence for the gate:** the gate measures age against the source's
  publishing interval (the annual contract-year release). It does **not**
  detect that a newer release of the same cycle exists. That gap is recorded
  in `docs/data-freshness.json` under `knownNewerRelease` and printed in the
  CI log on every run.

### CLOSED 2026-12-24 — was OPEN-2: the plan-count figures had no source

- The 474, 367 and 34 figures were removed. The site now shows KFF's counts of
  CMS plan files, with a link beside them (`PLAN_COUNT_SOURCE` in
  `scripts/build.mjs`):
  - average Medicare Advantage drug plans per person: 32 in 2026, 28 in 2027
    (<https://www.kff.org/medicare/the-average-medicare-beneficiary-has-28-medicare-advantage-prescription-drug-plan-options-for-2027/>)
  - stand-alone drug plans, excluding the territories: 360 in 2026, 316 in 2027
    (<https://www.kff.org/medicare/many-medicare-part-d-stand-alone-drug-plan-enrollees-will-see-modest-premium-increases-for-2027-but-others-could-pay-much-more-if-they-dont-switch-plans/>)
- Read 2026-12-24. Replace them when KFF publishes the 2028 counts.

### CLOSED 2026-12-24 — was OPEN-3: the COLA guide's worked example contradicted itself

- **Figures:** the caption "How the 2027 COLA of 3.6% was calculated from
  CPI-W" and the final row "Rounded to the nearest 0.1% → 3.6%" on
  `/guides/2027-social-security-cola`, over a table whose rows are the 2026
  determination and whose own arithmetic ends at 2.80%.
- **Verified live** at <https://benefitdial.com/guides/2027-social-security-cola>
  on 2026-12-04 (the deployed HTML contains the caption, `2.80%` and `3.6%`
  in the same table).
- **Why open:** the fix needs a value for the **2026** determination. The data
  layer holds it (`cola-history.csv` row `2026,2.8,…`) but exposes no token for
  it, so the fix needs a build change as well as copy.
- **Fixed 2026-12-24:** `COLA_WORKED_*` tokens print the newest official
  determination from `cola-history.csv`, and the build stops without it.

### OPEN-4 — the IRMAA table is in the data layer but on no page

- **Figures:** 15 IRMAA rows in `src/data/part-b-irmaa-2027.csv`, all
  confirmed against the CMS fact sheet. **Rendered nowhere.**
- **The reader-facing subset** — MAGI thresholds $112,000 / $224,000 and
  $293.10 — is hardcoded in `src/pages/guide-premiums.html:33` instead.
- **Why open:** the values are correct today. What is missing is a token path,
  so the next annual refresh would have to find and edit the markup by hand.
  Fixing that is a build change, which is out of scope for this lane.

### OPEN-5 — the "Figures verified" label understates the 2027 verification

- **Figure:** "Figures verified November 16, 2026" / "Data last refreshed
  November 16, 2026".
- **Why open:** the label reads the newest `status=official` row's `verified`
  date (the 2026 row, 2026-11-16). The 2027 Part B figures were confirmed
  first-hand on 2026-11-19 but sit on a `status=announced` row, which the
  build excludes. Conservative, not wrong; the fix is a build change.

### OPEN-6 — two `benefit-examples.csv` rows attribute their source to the 2026 fact sheet

- **Rows:** `ssi_individual` and `ssi_couple` carry
  `source = "SSA 2026 COLA fact sheet (SSI federal payment standard)"`.
- **Why open:** the values ($994 / $1,491 before, $1,029 / $1,544 after) come
  from the **2027** fact sheet's 2026 and 2027 columns; the 2026 sheet carries
  the same statutory payment standards, so the numbers are right either way.
  The `source` string is a data-layer constant and was not changed.

### OPEN-7 — the CMS Landscape "publishing interval" is the one the gate uses

- CMS publishes one Landscape file per contract year and then issues
  month-stamped revisions of the in-season file — which is exactly what
  OPEN-1 is. The gate therefore uses the **annual contract-year release**
  (365 days) as the interval, which is the interval the source is evidenced to
  publish on, and records the revision cadence separately rather than letting
  an unevidenced shorter interval make the gate red for a condition this lane
  is forbidden to fix. The cost of that choice is stated plainly: **the gate
  would not have caught OPEN-1.**

---

## 5. What was verified against a primary source, and what was not

**Verified first-hand on 2026-12-04:**

| Claim | Source read | Result |
|---|---|---|
| 2027 COLA is 3.6% | SSA <https://www.ssa.gov/cola/> and the Federal Register notice <https://www.federalregister.gov/documents/2026/10/26/2026-21796/cost-of-living-increase-and-other-determinations-for-2027> | Confirmed. The FR abstract reads "there will be a 3.6 percent cost-of-living increase in Social Security benefits effective December 2026". |
| SSA's COLA history 8.7 / 3.2 / 2.5 / 2.8 / 3.6% | SSA <https://www.ssa.gov/cola/> | Confirmed, all five years. |
| SSA's announcement date 2026-10-14 | SSA <https://www.ssa.gov/news/en/press/releases/2026-10-14.html> (linked from the COLA page) | Confirmed. |
| $2,095 / $2,170 average benefit; $4,152 / $4,188 max at full retirement age; $994 / $1,029 and $1,491 / $1,544 SSI standards | SSA 2027 COLA fact sheet <https://www.ssa.gov/news/en/cola/factsheets/2027.html> | Confirmed, every row. |
| 2027 Part B premium $209.40 and deductible $292 | CMS fact sheet <https://www.cms.gov/newsroom/fact-sheets/2027-medicare-parts-b-premiums-deductibles> (Nov 17, 2026) and Medicare.gov <https://www.medicare.gov/basics/costs/medicare-costs> | Confirmed, both sources. |
| 2026 Part B premium $202.90 and deductible $283 | Medicare.gov <https://www.medicare.gov/basics/costs/medicare-costs> | Confirmed. |
| Part D deductible $615 (2026) / $700 (2027); out-of-pocket limit $2,100 (2026) / $2,400 (2027) | Medicare.gov <https://www.medicare.gov/health-drug-plans/part-d/basics/costs> | Confirmed. |
| 2027 IRMAA table (amounts, MAGI bands, totals) | CMS fact sheet (as above) | Confirmed, all 15 rows. |
| AEP is October 15 – December 7 | eCFR 42 CFR 422.62 <https://www.ecfr.gov/current/title-42/part-422/section-422.62> | Confirmed: "Beginning in 2011, the annual coordinated election period for the following calendar year is October 15 through December 7." |
| CY2026 Landscape release | CMS download page (checked 2026-12-04) | `CY2026 Landscape (202609)` is still the only CY2026 file — **current for its cycle**. |
| CY2027 Crosswalk release | CMS crosswalk page (checked 2026-12-04) | `plan-crosswalk-2027.zip` is still 676,272 bytes, `Last-Modified: 2026-10-05` — **unchanged since the repo's download**. |
| BLS publishes CPI monthly; the September 2027 CPI lands 2027-10-14 08:30 | BLS <https://www.bls.gov/schedule/news_release/cpi.htm> | Confirmed — the same day SSA is expected to announce the 2028 COLA. |

**Could NOT be verified from this environment:**

- **SSA's COLA fact sheet is reachable only through the reader**, not through
  a direct request: `https://www.ssa.gov/cola/` and every other ssa.gov path
  returned HTTP 403 to this machine's own client. The content quoted above
  was read through the reader and cross-checked against the Federal Register
  notice, which is an independent primary source for the same determination.
- **bls.gov** also returned HTTP 403 to a direct request; the release
  schedule above was read through the reader.
- **The 474 / 367 / 34 / 32 plan counts** could not be reconciled with any
  source. Since replaced with KFF figures (see the closed OPEN-2).
- **Part A figures** ($1,776 deductible in 2027) and the **national base
  beneficiary premium** ($41.33 in 2027) were read while checking Part B and
  Part D; the site does not show them, so they are not in the inventory.

---

## 6. The staleness gate

`tests/staleness-gate.test.mjs`, with its declaration of publishing
intervals and their evidence in `docs/data-freshness.json`. It runs in CI
because `ci.yml` runs `node --test` with no path filter.

What it does, per dataset:

1. finds the newest data point the dataset itself records (a date column in
   the CSV, or the `downloadDate` in the provenance sidecar);
2. measures its age against the source's evidenced publishing interval;
3. **fails CI** when the age exceeds `intervalDays + graceDays`.

It also fails when a dataset records no date at all, when a date is in the
future, and when a committed data file has no declared interval — so a new
dataset cannot be added without one and go stale silently.

What it deliberately does not do: read the network, or know whether the
source has published something newer than what the repo holds (OPEN-1).

**The failure path is proven, not assumed.** The in-suite test
"the gate fails on stale data, on a missing date, and on a future date" runs
the same comparison against deliberately wrong inputs on every CI run. It was
also exercised by hand on 2026-12-04:

| Rehearsal | Result |
|---|---|
| `FRESHNESS_NOW=2027-12-31 node --test tests/staleness-gate.test.mjs` | **RED**, exit code 1 — "cola-history: newest data point 2026-10-14 is 443 days old, past the publishing interval of 365 days (+45 days grace = 410 days)", and the same for every other dataset. |
| `FRESHNESS_ROOT=<fixture> node --test tests/staleness-gate.test.mjs`, with the fixture's `landscape-next.provenance.json` `downloadDate` temporarily back-dated to 2024-10-01 | **RED**, exit code 1 — "landscape-next: newest data point 2024-10-01 is 795 days old…". The repo's own files were not touched by either rehearsal. |
| The gate as committed | **GREEN** — 4 tests, 4 pass, 0 fail. |
