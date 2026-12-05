---
title: Copy needed where the site states a figure it cannot source, or where a table contradicts itself
status: open
prepared-by: construction lane M2 (BenefitDial) — read-only inventory + staleness gate
prepared-on: 2026-12-04
approved-by: —
applied-in: —
---

> **STATUS — 2026-12-04.** Nothing here has been applied. This lane changed no
> data value and no reader-facing sentence: the task's evidence pack of
> primary-source figures was never supplied, so every figure that would need
> updating is reported as an OPEN figure instead. The blocks below are the
> copy that is needed, each marked with the literal `[[COPY: …]]` marker, in
> the repo's existing `content/drafts/` convention. **The pages themselves
> were not edited.**

# 1. `src/pages/guide-cola.html:51` — the table caption names the wrong determination

**Current** (renders as `How the 2027 COLA of 3.6% was calculated from CPI-W`)

> How the {{COLA_CONFIRMED_YEAR}} COLA of {{COLA_CONFIRMED}}% was calculated from CPI-W

**Why it is wrong**

The caption is tokenised, so it names the **current** cycle (2027, 3.6%). The
rows beneath it are the **2026** determination, hardcoded at lines 60–73:
CPI-W Jul–Aug–Sep 2024 = 308.729, Jul–Aug–Sep 2025 = 317.373, increase 8.644,
percentage change **2.80%**. The callout immediately above the table already
says so — "A worked example (the last completed determination: 2026)" and
"Here's how the 2026 COLA of 2.8% was actually produced" — so the table
contradicts the paragraph introducing it.

This is live today. Verified on the built page and on the deployed site at
`https://benefitdial.com/guides/2027-social-security-cola` (checked
2026-12-04): the caption reads "How the 2027 COLA of 3.6% was calculated from
CPI-W" over a table whose own arithmetic ends at 2.80%.

The reason it drifted is structural, not a typo: `src/data/cola-history.csv`
leaves `q3_cpiw_avg` **empty** for the 2027 row (the announced row has no
quarterly averages in it), so there is no 2027-cycle arithmetic available to
put in the table. The 2026 row is the newest one that has them.

**Copy needed**

[[COPY: table caption on /guides/2027-social-security-cola — it currently reads "How the 2027 COLA of 3.6% was calculated from CPI-W" while the rows beneath it are the 2026 determination (308.729 → 317.373 → 8.644 → 2.80%) and the callout above it says "A worked example (the last completed determination: 2026)". It needs to name the 2026 determination and its 2.8% figure, or the table needs to be rebuilt around the 2027 cycle's CPI-W averages once those exist in the data layer.]]

---

# 2. `src/pages/guide-cola.html:77` — the final row contradicts the row above it

**Current** (renders as `3.6%`)

> Rounded to the nearest 0.1%

**Why it is wrong**

The row above it reads `Percentage change (8.644 ÷ 308.729)` → **2.80%**, and
this row prints **3.6%** from the `COLA_CONFIRMED` token. A reader who divides
8.644 by 308.729 gets 2.8%, and the table tells them 3.6%. The token is right
about the 2027 COLA and wrong about this table.

The same `{{COLA_CONFIRMED}}` token also drives the table **caption** (block 1
above), the source line at line 82, and the worked-examples table on the same
page. Changing the token would change all of them, so this needs a value for
the **2026** determination — which the data layer holds in
`src/data/cola-history.csv` (row `2026,2.8,…`) but exposes through no token.

**Copy needed**

[[COPY: final row of the worked-example table on /guides/2027-social-security-cola — the row labelled "Rounded to the nearest 0.1%" prints 3.6% directly under a percentage-change row that reads 2.80%, so the table contradicts its own arithmetic. It needs to print the figure that table produces (2.8%, the 2026 determination), which needs a token for that determination because the data layer exposes none today.]]

---

# 3. `src/pages/guide-medicare-changes.html:38`, `:102`, `:172` — a numeric claim with no source

**Current** (body copy, line 38)

> They fell from 474 in 2025 to 367 in 2026, a bit more than one in five gone. Medicare Advantage plans with built-in drug coverage narrowed too, from an average of 34 choices down to 32.

The same pair of numbers appears in the FAQ body at line 102, in the FAQ's
JSON-LD at line 172, on `src/pages/key-dates.html:80`
("nationwide, stand-alone Part D plan choices fell from 474 in 2025 to 367 in
2026") and on `src/pages/medicare-plan-changes.html:161`
("about **32** Medicare Advantage prescription-drug plans, down from 34 a year
earlier"). The two charts that carry the same figures are hardcoded in
`scripts/build.mjs:466` and `scripts/build.mjs:471`.

**Why it is open**

These are the only figures on the site with **no source and no date anywhere
in the repo**. The repo's own front-end audit already recorded the problem:
`docs/FRONTEND-AUDIT.md:261-263` says the 474→367 stand-alone PDP counts are
"internally consistent but could not be reconciled against a reachable primary
source". Nothing in `src/data/` holds them, so the staleness gate added by
this lane cannot see them and no CMS file in the repo's own pipeline
(Landscape, Crosswalk) publishes a national stand-alone PDP count.

The numbers may well be right. What is missing is the citation that would let
a reader check them.

**Copy needed**

[[COPY: source line for the plan-count figures on /guides/what-changed-medicare-2027, /key-dates and /medicare-plan-changes — "474 in 2025 to 367 in 2026" for stand-alone Part D plans and "34 down to 32" for average MA-PD plans are stated without a source anywhere in the repo, and docs/FRONTEND-AUDIT.md records that they could not be reconciled against a reachable primary source. These need a one-line citation naming the source and the year, or they need to be pulled from the data layer once one is found.]]

---

## Also checked, and found still true

Recorded so the next person does not re-open them.

| Where | Why it is still true |
|---|---|
| `src/pages/guide-cola.html:45-46` — "A worked example (the last completed determination: 2026)" and "Here's how the 2026 COLA of 2.8% was actually produced" | Correct, and the callout is what makes blocks 1 and 2 above visible: the page already says out loud that the example is the 2026 determination. |
| `src/pages/guide-cola.html:89-121` — the "Recent Social Security cost-of-living adjustments" table | 2023 8.7%, 2024 3.2%, 2025 2.5% are hardcoded; 2026 and 2027 are tokenised. All five match SSA's published history exactly (https://www.ssa.gov/cola/, checked 2026-12-04). |
| `src/pages/guide-partb.html:60-88` — the $180 / $195 / $45 / $15 / $2,000 / $2,060 / 3% worked example | Illustrative, and labelled as such on the page: "Every dollar figure above is round and made up… The 3% raise and the $180 and $195 Part B amounts are **not** official." |
| `src/pages/guide-aep-checklist.html:32` — the "$0-premium plan with a $95 specialist copay" | An illustration of a comparison mistake, not a figure about any plan. |
| `src/pages/guide-cola.html:142` — the "$2,000 benefit, a 3% raise works out to $60 a month" | An illustration of percentage arithmetic, not a COLA figure. |
| `src/pages/guide-premiums.html:31` — "the 2026 Medicare Trustees Report had projected roughly $209.50. The official amount came in ten cents lower." | Correct as history: the official 2027 premium is $209.40, ten cents below the projection. |
| `src/pages/guide-premiums.html:41-45` — the historical Part B premium table | $164.90 / $174.70 / $185.00 and the deltas +$9.80 / +$10.30 / +$17.90 all reconcile against `src/data/medicare-figures.csv` (185.00 − 174.70 = 10.30; 202.90 − 185.00 = 17.90). |
| `src/pages/guide-premiums.html:78`, `:139` — "CMS announced it on November 17, 2026" | Matches the CMS fact sheet's own publication date (https://www.cms.gov/newsroom/fact-sheets/2027-medicare-parts-b-premiums-deductibles, checked 2026-12-04). |
| `src/pages/guide-partb.html:150`, `:202` and `src/pages/guide-premiums.html:96`, `:142` — the IRMAA explanation and the "25% of projected Part B spending" | Descriptive/programme facts, not annual figures. |
