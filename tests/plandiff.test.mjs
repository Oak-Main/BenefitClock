import { test } from "node:test";
import assert from "node:assert/strict";
import {
  indexPlans, indexCrosswalk, buildDiff, diffMetric, METRICS,
  listStates, listCounties, plansInCounty, statusInfo, planKey, planTypeLabel, nonrenewalWindow,
} from "../src/assets/js/lib/plandiff-core.js";

function plan(over) {
  return {
    contractId: "H1234", planId: "001", segmentId: "0",
    planName: "Test Plan (HMO)", orgName: "TestCare", planType: "MAPD", network: "HMO",
    state: "FL", county: "Broward", fips: "12011",
    premium: 20, drugDeductible: 400, moop: 5500, starRating: 4.0,
    hasDrugCoverage: true, hasDental: true, hasVision: true, hasHearing: true,
    ...over,
  };
}

test("indexes and geography helpers", () => {
  const plans = [plan(), plan({ contractId: "H9", planId: "002", county: "Miami-Dade", fips: "12086" }), plan({ state: "TX", county: "Harris" })];
  const idx = indexPlans(plans);
  assert.deepEqual(listStates(idx), ["FL", "TX"]);
  assert.deepEqual(listCounties(idx, "FL"), ["Broward", "Miami-Dade"]);
  assert.equal(plansInCounty(idx, "FL", "Broward").length, 1);
});

test("renewal with premium increase is flagged bad (red)", () => {
  const cur = indexPlans([plan({ premium: 20 })]);
  const next = indexPlans([plan({ premium: 45, year: 2027 })]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId: "001", status: "renewal" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward" });
  assert.equal(d.ok, true);
  const prem = d.metrics.find((m) => m.field === "premium");
  assert.equal(prem.direction, "up");
  assert.equal(prem.tone, "bad");
  assert.match(prem.deltaText, /\+\$25/);
  assert.match(d.headline, /premium is going up/i);
});

test("higher star rating is good (green)", () => {
  const m = diffMetric(METRICS.find((x) => x.field === "starRating"), { starRating: 3.5 }, { starRating: 4.5 });
  assert.equal(m.direction, "up");
  assert.equal(m.tone, "good");
});

test("dropping a dental benefit is bad", () => {
  const m = diffMetric(METRICS.find((x) => x.field === "hasDental"), { hasDental: true }, { hasDental: false });
  assert.equal(m.direction, "removed");
  assert.equal(m.tone, "bad");
  assert.match(m.deltaText, /Dropped/);
});

test("termination yields no successor and a clear headline", () => {
  const cur = indexPlans([plan()]);
  const next = indexPlans([]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: null, toPlanId: null, status: "termination" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward" });
  assert.equal(d.ok, true);
  assert.equal(d.status, "termination");
  assert.equal(d.next, null);
  assert.match(d.headline, /ending/i);
});

test("consolidation follows the crosswalk to the successor plan id", () => {
  const cur = indexPlans([plan({ planId: "001", premium: 30 })]);
  const next = indexPlans([plan({ planId: "004", premium: 0, year: 2027 })]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId: "004", status: "consolidation" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward" });
  assert.equal(d.ok, true);
  assert.equal(d.status, "consolidation");
  assert.equal(d.next.planId, "004");
  const prem = d.metrics.find((m) => m.field === "premium");
  assert.equal(prem.direction, "down");
  assert.equal(prem.tone, "good");
});

test("unknown plan returns ok:false", () => {
  const cur = indexPlans([plan()]);
  const next = indexPlans([plan({ year: 2027 })]);
  const xw = indexCrosswalk([]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H0000", planId: "999", state: "FL", county: "Broward" });
  assert.equal(d.ok, false);
  assert.equal(d.reason, "not-found");
});

test("statusInfo covers all codes", () => {
  for (const s of ["renewal", "consolidation", "service-area-reduction", "termination", "new", "???"]) {
    const info = statusInfo(s);
    assert.ok(info.label && info.note && info.tone);
  }
});

test("a missing numeric metric is non-comparable, not a fabricated $0 movement", () => {
  const moop = METRICS.find((x) => x.field === "moop");
  const d = diffMetric(moop, { moop: 6700 }, { moop: null });
  assert.equal(d.direction, "flat");
  assert.equal(d.tone, "flat");
  assert.equal(d.deltaText, "No change");
  assert.equal(d.priorText, "$6,700");
  assert.equal(d.nextText, "—");
  // and the reverse (missing -> present) is also non-comparable
  const d2 = diffMetric(moop, { moop: null }, { moop: 5000 });
  assert.equal(d2.direction, "flat");
  assert.equal(d2.deltaText, "No change");
});

/* ---- colour comes from meaning, not from arithmetic direction ---------- */

test("a falling star rating is bad news even though the number went down", () => {
  const stars = METRICS.find((x) => x.field === "starRating");
  const drop = diffMetric(stars, { starRating: 3.0 }, { starRating: 2.5 });
  assert.equal(drop.direction, "down");
  assert.equal(drop.tone, "bad", "renderers must colour from tone, not direction");
  const rise = diffMetric(stars, { starRating: 2.5 }, { starRating: 3.0 });
  assert.equal(rise.direction, "up");
  assert.equal(rise.tone, "good");
});

/* ---- duplicate identities are surfaced, never silently resolved -------- */

test("two plans under one contract|plan|county identity are flagged as duplicates", () => {
  const idx = indexPlans([
    plan({ premium: 35, planName: "Core (HMO)" }),
    plan({ premium: 0, planName: "Choice (HMO)" }),
    plan({ county: "Miami-Dade" }),
  ]);
  assert.equal(idx.duplicateKeys.size, 1);
  assert.ok(idx.duplicateKeys.has(planKey("H1234", "001", "Broward", "FL")));
  // the first record wins the slot, but the key is known to be unsafe
  assert.equal(idx.byKey.get(planKey("H1234", "001", "Broward", "FL")).premium, 35);
});

test("a colliding successor yields no comparison instead of the wrong one", () => {
  const cur = indexPlans([plan({ premium: 40 })]);
  const next = indexPlans([
    plan({ premium: 0, year: 2027 }),
    plan({ premium: 5, year: 2027, planName: "Sibling (HMO)" }),
  ]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId: "001", status: "renewal" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward", nextYear: 2027 });
  assert.equal(d.ok, true);
  assert.equal(d.ambiguous, true);
  assert.equal(d.next, null);
  assert.deepEqual(d.metrics, []);
  assert.doesNotMatch(d.headline, /premium is going (up|down)/i);
  assert.match(d.statusInfo.note, /more than one plan/i);
});

test("a clean successor is not flagged ambiguous", () => {
  const cur = indexPlans([plan({ premium: 40 })]);
  const next = indexPlans([plan({ premium: 45, year: 2027 })]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId: "001", status: "renewal" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward", nextYear: 2027 });
  assert.equal(d.ambiguous, false);
  assert.ok(d.metrics.length > 0);
});

test("crosswalk rows for brand-new plans do not collide on a null key", () => {
  const xw = indexCrosswalk([
    { fromContractId: null, fromPlanId: null, toContractId: "H1", toPlanId: "090", status: "new" },
    { fromContractId: null, fromPlanId: null, toContractId: "H2", toPlanId: "090", status: "new" },
    { fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId: "001", status: "renewal" },
  ]);
  assert.equal(xw.size, 1);
  assert.equal(xw.get("H1234|001")[0].status, "renewal");
});

/* ---- year labels come from the data, not from a literal ---------------- */

test("every year label is driven by the manifest year", () => {
  const info = statusInfo("termination", { nextYear: 2031 });
  assert.match(info.label, /2031/);
  assert.match(info.note, /2031/);
  assert.doesNotMatch(`${info.label} ${info.note}`, /2027/);
  assert.match(statusInfo("renewal", { nextYear: 2031 }).label, /2031/);
  assert.match(statusInfo("new", { nextYear: 2031 }).label, /2031/);

  const dental = METRICS.find((x) => x.field === "hasDental");
  const dropped = diffMetric(dental, { hasDental: true }, { hasDental: false }, { nextYear: 2031 });
  assert.match(dropped.deltaText, /2031/);

  const cur = indexPlans([plan()]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: null, toPlanId: null, status: "termination" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: indexPlans([]), crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward", nextYear: 2031 });
  assert.match(d.headline, /2031/);
});

test("without a manifest year no year is invented", () => {
  const info = statusInfo("termination");
  assert.doesNotMatch(`${info.label} ${info.note}`, /\d{4}/);
  assert.match(info.label, /next year/);
});

/* ---- jargon is expanded on first use ----------------------------------- */

test("runtime copy spells out AEP and MAPD", () => {
  const note = statusInfo("termination", { nextYear: 2027 }).note;
  assert.doesNotMatch(note, /\bAEP\b/);
  assert.match(note, /Open Enrollment/);
  const label = planTypeLabel({ planType: "MAPD", network: "PPO" });
  assert.doesNotMatch(label, /MAPD/);
  assert.match(label, /Medicare Advantage/);
  assert.match(planTypeLabel({ planType: "PDP", network: "PDP" }), /Drug-only plan/);
});

/* ---- plan type / network is compared ----------------------------------- */

test("a PPO to HMO switch is compared and explained in plain language", () => {
  const cur = indexPlans([plan({ network: "PPO", premium: 10 })]);
  const next = indexPlans([plan({ network: "HMO", premium: 30, year: 2027 })]);
  const xw = indexCrosswalk([{ fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId: "001", status: "consolidation" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "H1234", planId: "001", state: "FL", county: "Broward", nextYear: 2027 });
  const net = d.metrics.find((m) => m.field === "network");
  assert.ok(net, "plan type must be one of the compared metrics");
  assert.equal(net.priorText, "PPO");
  assert.equal(net.nextText, "HMO");
  assert.equal(net.direction, "changed");
  assert.equal(net.tone, "warn");
  assert.ok(d.notes.some((n) => /doctors/i.test(n)), "a network change must be called out, not hidden behind the premium");
});

test("an unchanged plan type reports no change", () => {
  const net = diffMetric(METRICS.find((x) => x.field === "network"), { network: "HMO" }, { network: "HMO" });
  assert.equal(net.direction, "flat");
  assert.equal(net.deltaText, "No change");
});

/* ---- drug-only plans never had medical benefits ------------------------ */

test("a drug-only plan shows medical rows as not applicable, not 'No change'", () => {
  const pdp = (over) => plan({
    contractId: "S5555", planType: "PDP", network: "PDP", planName: "Test Rx (PDP)",
    moop: null, hasDental: false, hasVision: false, hasHearing: false, ...over,
  });
  const cur = indexPlans([pdp({ premium: 12, drugDeductible: 400 })]);
  const next = indexPlans([pdp({ premium: 18, drugDeductible: 615, year: 2027 })]);
  const xw = indexCrosswalk([{ fromContractId: "S5555", fromPlanId: "001", toContractId: "S5555", toPlanId: "001", status: "renewal" }]);
  const d = buildDiff({ currentIndex: cur, nextIndex: next, crosswalk: xw, contractId: "S5555", planId: "001", state: "FL", county: "Broward", nextYear: 2027 });
  for (const field of ["moop", "hasDental", "hasVision", "hasHearing"]) {
    const row = d.metrics.find((m) => m.field === field);
    assert.equal(row.direction, "na", `${field} must not claim "No change"`);
    assert.equal(row.deltaText, "Not applicable");
    assert.equal(row.priorText, "—");
    assert.equal(row.nextText, "—");
  }
  // the rows a drug plan really does have still compare normally
  assert.equal(d.metrics.find((m) => m.field === "drugDeductible").direction, "up");
  assert.ok(d.notes.some((n) => /drug-only/i.test(n)));
});

test("a Medicare Advantage plan still compares its medical rows", () => {
  const moop = METRICS.find((x) => x.field === "moop");
  const m = diffMetric(moop, plan({ moop: 5500 }), plan({ moop: 6700 }));
  assert.equal(m.direction, "up");
  assert.equal(m.tone, "bad");
});

test("zero is a real value, not treated as missing", () => {
  const prem = METRICS.find((x) => x.field === "premium");
  const d = diffMetric(prem, { premium: 0 }, { premium: 20 });
  assert.equal(d.direction, "up");
  assert.equal(d.tone, "bad");
  assert.match(d.deltaText, /\+\$20/);
  // premium dropping to $0 is a real, good change
  const d2 = diffMetric(prem, { premium: 20 }, { premium: 0 });
  assert.equal(d2.direction, "down");
  assert.equal(d2.tone, "good");
  assert.equal(d2.nextText, "$0");
});

/* ---- terminating-plan note: nonrenewal SEP, dates from aep.json -------- */

const AEP = { windowEnd: "2026-12-07", nonrenewalSepStart: "2026-12-08", maOepStart: "2027-01-01", maOepEnd: "2027-03-31" };
const TERMINATION = [{ fromContractId: "H1234", fromPlanId: "001", toContractId: null, toPlanId: null, status: "termination" }];
const diffOf = (rows, nextPlans, over = {}) => buildDiff({
  currentIndex: indexPlans([plan({ premium: 40 })]), nextIndex: indexPlans(nextPlans), crosswalk: indexCrosswalk(rows),
  contractId: "H1234", planId: "001", state: "FL", county: "Broward", nextYear: 2027, aep: AEP, ...over,
});
const row = (toPlanId, status) => ({ fromContractId: "H1234", fromPlanId: "001", toContractId: "H1234", toPlanId, status });

test("an ended plan is only offered windows that are open on the reader's day", () => {
  const on = (today) => { const d = diffOf(TERMINATION, [], { today }); return `${d.headline} ${d.statusInfo.note}`; };
  const fall = /during Open Enrollment, which ends December 7/;
  for (const day of ["2026-10-20", "2026-12-07"]) assert.match(on(day), fall, day);
  for (const day of ["2026-12-08", "2026-12-24", "2026-12-31"]) {
    assert.doesNotMatch(on(day), fall, day);
    assert.match(on(day), /Join by December 31 to have your new coverage start January 1/, day);
    assert.match(on(day), /December 8 through the last day in February \(February 28, 2027\)/, day);
  }
  for (const day of ["2027-01-01", "2027-01-15", "2027-02-28"]) {
    assert.doesNotMatch(on(day), /December 31|December 7/, day);
    assert.match(on(day), /can still join another plan through February 28, 2027/, day);
  }
  assert.match(on("2027-03-01"), /has closed/);
  assert.doesNotMatch(on("2027-03-01"), /can still (?:join|pick)/);
});

test("the February end date follows leap years", () => {
  assert.equal(nonrenewalWindow({ windowEnd: "2027-12-07", nonrenewalSepStart: "2027-12-08", maOepStart: "2028-01-01" }, "2028-02-29").phase, "after-coverage");
});

/* ---- the successor is the one offered in the reader's own county -------- */

test("another county's or state's plan is never shown as the reader's", () => {
  for (const elsewhere of [{ county: "Miami-Dade" }, { state: "NY" }]) {
    const d = diffOf([row("004", "consolidation")], [plan({ planId: "004", premium: 0, ...elsewhere })], { today: "2026-12-24" });
    assert.equal(d.next, null);
    assert.equal(d.status, "not-in-county");
    assert.doesNotMatch(d.headline, /premium/i);
    assert.match(d.statusInfo.note, /If your county is being dropped/);
  }
  // and the current-year side does not borrow one either
  assert.equal(diffOf([row("001", "renewal")], [plan()], { county: "Miami-Dade" }).ok, false);
});

test("a successor in the county is found whatever order the rows come in", () => {
  const rows = [row("004", "consolidation"), row("005", "consolidation")];
  for (const order of [rows, [...rows].reverse()]) {
    const d = diffOf(order, [plan({ planId: "004", premium: 10 }), plan({ planId: "005", county: "Miami-Dade" })]);
    assert.equal(d.next.planId, "004");
    assert.equal(d.needsChoice, false);
  }
});

test("several successors in the county are listed, and compared only once chosen", () => {
  const rows = [row("001", "renewal"), row("004", "consolidation")];
  const nextPlans = [plan({ premium: 45 }), plan({ planId: "004", premium: 0 })];
  const d = diffOf(rows, nextPlans);
  assert.equal(d.needsChoice, true);
  assert.equal(d.next, null);
  assert.deepEqual(d.metrics, []);
  assert.deepEqual(d.choices.map((c) => c.id), ["H1234-001", "H1234-004"]);
  const picked = diffOf(rows, nextPlans, { successor: "H1234-004" });
  assert.equal(picked.next.planId, "004");
  assert.match(picked.headline, /going down by \$40/);
  assert.equal(diffOf(rows, nextPlans, { successor: "H9999-001" }).needsChoice, true);
});

test("a service-area reduction that spares the county reads as a renewal", () => {
  const d = diffOf([row("001", "service-area-reduction")], [plan()]);
  assert.match(d.statusInfo.label, /Renewing/);
  assert.match(d.statusInfo.note, /still lists it in yours/);
});

test("every plan and county pair in the shipped data gets its own county's answer", async () => {
  const { readFileSync } = await import("node:fs");
  // From the committed CSVs: CI runs the tests before the build writes the JSON.
  const csv = (f) => {
    const [head, ...lines] = readFileSync(new URL(`../src/data/${f}.csv`, import.meta.url), "utf8").trim().split(/\r?\n/);
    const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1] ?? m[2]);
    const cols = cells(head);
    return lines.map((l) => Object.fromEntries(cells(l).map((v, i) => [cols[i], v])));
  };
  const toPlan = (r) => plan({ contractId: r.contract_id, planId: r.plan_id, planName: r.plan_name, orgName: r.organization_name, state: r.state, county: r.county, premium: Number(r.premium) });
  const plans = csv("landscape-current").map(toPlan), nextPlans = csv("landscape-next").map(toPlan);
  const rows = csv("crosswalk").map((r) => ({
    fromContractId: r.previous_plan_id ? r.previous_contract_id : null, fromPlanId: r.previous_plan_id || null,
    toContractId: r.contract_id || null, toPlanId: r.plan_id || null, status: r.status,
  }));
  assert.ok(plans.length > 2000 && nextPlans.length > 2000 && rows.length > 1500, "the shipped CMS files were read");
  const currentIndex = indexPlans(plans), nextIndex = indexPlans(nextPlans), crosswalk = indexCrosswalk(rows);
  // Independent of the index: plain sets built from the files.
  const offered = new Set(nextPlans.map((p) => [p.contractId, p.planId, p.county, p.state].join("|")));
  const successors = {};
  for (const r of rows) if (r.fromPlanId && r.toPlanId) (successors[`${r.fromContractId}-${r.fromPlanId}`] ??= new Set()).add(`${r.toContractId}-${r.toPlanId}`);
  const seen = { one: 0, several: 0, none: 0, ended: 0 };
  for (const p of plans) {
    const id = `${p.contractId}-${p.planId}`;
    const where = `${id} in ${p.county}, ${p.state}`;
    const expected = [...(successors[id] || [])].filter((s) => offered.has([...s.split("-"), p.county, p.state].join("|"))).sort();
    const d = buildDiff({ currentIndex, nextIndex, crosswalk, contractId: p.contractId, planId: p.planId, state: p.state, county: p.county, nextYear: 2027, aep: AEP, today: "2026-12-24" });
    assert.equal(d.ok, true, where);
    assert.deepEqual(d.choices.map((c) => c.id).sort(), expected, where);
    assert.equal(d.needsChoice, expected.length > 1, where);
    if (d.next) assert.deepEqual([d.next.county, d.next.state], [p.county, p.state], where);
    if (!expected.length) assert.ok(["termination", "not-in-county"].includes(d.status), where);
    seen[d.next ? "one" : d.needsChoice ? "several" : d.status === "termination" ? "ended" : "none"] += 1;
  }
  for (const [kind, n] of Object.entries(seen)) assert.ok(n > 0, `no ${kind} case exercised`);
});

test("termination note types no dates when aep.json is unavailable", () => {
  const note = statusInfo("termination", { nextYear: 2027 }).note;
  assert.match(note, /Special Enrollment Period/);
  assert.doesNotMatch(note, /(January|February|March|April|May|June|July|August|September|October|November|December) \d/);
});

test("the nonrenewal SEP is named only for a termination or a dropped county", () => {
  assert.match(statusInfo("service-area-reduction").note, /If your county is being dropped.*Special Enrollment Period/);
  for (const s of ["renewal", "consolidation", "new", "unknown"]) {
    assert.doesNotMatch(statusInfo(s, { nextYear: 2027 }).note, /Special Enrollment Period/);
  }
});

/* CMS reassigns Extra Help (LIS) enrollees in terminating plans (CY 2027
   enrollment guidance §40.1.9), so a blanket "you'll lose drug coverage" is
   wrong for some readers. Removed in #37, crept back in #40; keep it out. */
test("no page or runtime copy says a nonrenewal means losing drug coverage", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const files = [
    ...readdirSync("src/pages").filter((f) => f.endsWith(".html")).map((f) => `src/pages/${f}`),
    "src/assets/js/plan-diff.js",
  ];
  const bad = /lose (your )?drug coverage|no drug coverage unless/i;
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), bad, f);
  for (const s of ["termination", "service-area-reduction"]) assert.doesNotMatch(statusInfo(s).note, bad);
});

test("a premium change under a dollar shows its cents, never $0", () => {
  const metric = METRICS.find((m) => m.field === "premium");
  const d = diffMetric(metric, plan({ premium: 34.6 }), plan({ premium: 34.2 }), { nextYear: 2027 });
  assert.equal(d.priorText, "$34.60");
  assert.equal(d.nextText, "$34.20");
  assert.equal(d.deltaText, "−$0.40");
  assert.equal(diffMetric(metric, plan({ premium: 30.2 }), plan({ premium: 34.1 }), { nextYear: 2027 }).deltaText, "+$3.90");
  assert.equal(diffMetric(metric, plan({ premium: 20 }), plan({ premium: 25 }), { nextYear: 2027 }).deltaText, "+$5");
});
