import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  quarterAverage, roundColaFraction, colaFromQuarterAverages,
  ssaRoundBenefit, projectBenefit, usd, usdCents, signedUsd,
  parseAmount, roundColaPercent, LIMITS, determinationCycleYear,
  validateBenefit, validatePartB, validateColaPercent, reconcileCola,
  CMS_2026_PART_B_STANDARD, CMS_2027_PART_B_STANDARD,
  ssaRoundToDime, usdExact,
  PART_B_TIERS, partBForTier, matchPartBTier, buildWebMcpColaPayload,
} from "../src/assets/js/lib/cola-core.js";

test("quarterAverage averages three months", () => {
  assert.equal(quarterAverage(300, 303, 306), 303);
});

test("roundColaFraction rounds to the nearest 0.1%", () => {
  assert.equal(roundColaFraction(0.02799), 0.028);
  assert.equal(roundColaFraction(0.02488), 0.025);
  assert.equal(roundColaFraction(0.0), 0);
});

test("colaFromQuarterAverages reproduces the official 2.8% (2026 COLA)", () => {
  const r = colaFromQuarterAverages(308.729, 317.265);
  assert.equal(Number(r.colaPercent.toFixed(1)), 2.8);
});

test("colaFromQuarterAverages reproduces the official 2.5% (2025 COLA)", () => {
  const r = colaFromQuarterAverages(301.236, 308.729);
  assert.equal(Number(r.colaPercent.toFixed(1)), 2.5);
});

test("COLA never goes negative", () => {
  const r = colaFromQuarterAverages(320, 310);
  assert.equal(r.colaFraction, 0);
  assert.equal(r.colaPercent, 0);
});

test("ssaRoundBenefit truncates down to the whole dollar", () => {
  assert.equal(ssaRoundBenefit(2056.99), 2056);
  assert.equal(ssaRoundBenefit(2031.328), 2031);
  assert.equal(ssaRoundBenefit(2000), 2000);
});

test("projectBenefit applies COLA then Part B (the raise you actually keep)", () => {
  const r = projectBenefit({ priorGross: 2000, colaPercent: 2.8, priorPartB: 185, newPartB: 206.5 });
  assert.equal(r.newGross, 2056);          // floor(2056.0)
  assert.equal(r.grossIncrease, 56);
  assert.equal(r.priorNet, 1815);
  assert.equal(r.newNet, 1849);            // floor(2056 - 206.50)
  assert.equal(r.netIncrease, 34);
  assert.ok(r.keptPercentOfRaise > 60 && r.keptPercentOfRaise < 61);
});

test("projectBenefit defaults newPartB to priorPartB when omitted", () => {
  const r = projectBenefit({ priorGross: 1500, colaPercent: 3.6, priorPartB: 185 });
  assert.equal(r.newPartB, 185);
  assert.equal(r.partBIncrease, 0);
  // full raise reaches the deposit when Part B is flat
  assert.equal(r.netIncrease, r.grossIncrease);
});

test("projectBenefit handles zero Part B", () => {
  const r = projectBenefit({ priorGross: 1000, colaPercent: 2.8 });
  assert.equal(r.newGross, 1028);
  assert.equal(r.priorNet, 1000);
  assert.equal(r.newNet, 1028);
});

test("projectBenefit: a Part B decrease grows the deposit by more than the raise", () => {
  const r = projectBenefit({ priorGross: 2000, colaPercent: 2.8, priorPartB: 185, newPartB: 174 });
  assert.ok(r.partBIncrease < 0, "partBIncrease should be negative");
  assert.equal(r.grossIncrease, 56);
  assert.equal(r.netIncrease, 67);            // (2056-174) - (2000-185)
  assert.ok(r.netIncrease > r.grossIncrease, "net should exceed gross when Part B falls");
});

test("currency formatters", () => {
  assert.equal(usd(2056), "$2,056");
  assert.equal(usdCents(1849.5), "$1,849.50");
  assert.equal(signedUsd(56), "+$56");
  assert.equal(signedUsd(-3), "−$3");
  assert.equal(signedUsd(0), "$0");
});

test("every formatter uses the same minus sign (U+2212), never an ASCII hyphen", () => {
  assert.equal(usd(-100), "−$100");
  assert.equal(usdCents(-16428), "−$16,428.00");
  assert.equal(signedUsd(-100), "−$100");
  for (const s of [usd(-100), usdCents(-16428), signedUsd(-100), signedUsd(-2.5, true)]) {
    assert.ok(!s.includes("-"), `${s} still contains an ASCII hyphen`);
  }
});

/* ---- Reading what a person typed --------------------------------------- */

test("parseAmount accepts the ways people really write money", () => {
  assert.equal(parseAmount("2000"), 2000);
  assert.equal(parseAmount("2,000"), 2000);
  assert.equal(parseAmount("$2,000.50"), 2000.5);
  assert.equal(parseAmount(" 202.90 "), 202.9);
  assert.equal(parseAmount("3.6%"), 3.6);
  assert.equal(parseAmount("0"), 0);
  assert.equal(parseAmount(".5"), 0.5);
  assert.equal(parseAmount("2000."), 2000);
  assert.equal(parseAmount("12,345,678"), 12345678);
  assert.equal(parseAmount("-500"), -500);
  assert.equal(parseAmount("−500"), -500);
});

test("parseAmount rejects rather than salvages digits", () => {
  // The comma typo used to become 18500 and render −$16,428.00.
  assert.equal(parseAmount("185,00"), null);
  // "1e12" used to be stripped down to "112" and render $112.
  assert.equal(parseAmount("1e12"), null);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseAmount("12 34"), null);
  assert.equal(parseAmount("2,00"), null);
  assert.equal(parseAmount("1,2345"), null);
  assert.equal(parseAmount("$"), null);
  assert.equal(parseAmount("."), null);
  assert.equal(parseAmount(""), null);
  assert.equal(parseAmount("   "), null);
  assert.equal(parseAmount(null), null);
  assert.equal(parseAmount(undefined), null);
  assert.equal(parseAmount("Infinity"), null);
  assert.equal(parseAmount("0x10"), null);
});

test("validateBenefit: an empty field is an error, not a silent $2,000", () => {
  const empty = validateBenefit("");
  assert.equal(empty.ok, false);
  assert.match(empty.error, /enter your current monthly benefit/i);
  assert.equal(validateBenefit("   ").ok, false);
  assert.equal(validateBenefit(null).ok, false);
});

test("validateBenefit rejects zero, negative, unreadable and implausible amounts", () => {
  assert.equal(validateBenefit("0").ok, false);
  assert.equal(validateBenefit("-2000").ok, false);
  assert.equal(validateBenefit("abc").ok, false);
  assert.equal(validateBenefit("1e12").ok, false);
  assert.equal(validateBenefit(String(LIMITS.benefitMax + 1)).ok, false);
  for (const v of ["0", "-2000", "abc", "1e12", "999999"]) {
    assert.equal(validateBenefit(v).value, null, `${v} must not yield a usable number`);
  }
});

test("validateBenefit accepts real benefit amounts", () => {
  assert.deepEqual(validateBenefit("2000"), { ok: true, value: 2000, error: null });
  assert.equal(validateBenefit("$2,412.55").value, 2412.55);
  assert.equal(validateBenefit(String(LIMITS.benefitMax)).ok, true);
});

test("validatePartB rejects the comma typo, negatives and implausible premiums", () => {
  assert.equal(validatePartB("185,00").ok, false);
  assert.equal(validatePartB("-500").ok, false);
  assert.match(validatePartB("-500").error, /never a negative amount/i);
  assert.equal(validatePartB(String(LIMITS.partBMax + 1)).ok, false);
  assert.equal(validatePartB("abc").ok, false);
});

test("validatePartB: current premium is required, next year's is optional", () => {
  assert.equal(validatePartB("").ok, false);
  assert.match(validatePartB("").error, /or 0 if nothing is withheld/i);
  assert.deepEqual(validatePartB("", { required: false }), { ok: true, value: null, error: null });
  assert.deepEqual(validatePartB("202.90"), { ok: true, value: 202.9, error: null });
  assert.equal(validatePartB("0").ok, true, "0 is a real answer — some people pay nothing");
});

test("validateColaPercent rejects blank, negative and impossible COLAs", () => {
  assert.equal(validateColaPercent("").ok, false, "blank must not quietly become 0.0%");
  assert.equal(validateColaPercent("-5").ok, false);
  assert.match(validateColaPercent("-5").error, /never lowers your benefit/i);
  assert.equal(validateColaPercent("360").ok, false);
  assert.match(validateColaPercent("360").error, /20% or less/i);
  assert.equal(validateColaPercent("abc").ok, false);
});

test("validateColaPercent rounds to a tenth, so the echo matches the math", () => {
  assert.equal(roundColaPercent(2.86), 2.9);
  assert.equal(roundColaPercent(2.8), 2.8);
  assert.equal(validateColaPercent("2.86").value, 2.9);
  assert.equal(validateColaPercent("2.9%").value, 2.9);
  assert.equal(validateColaPercent("0").ok, true);

  // The bug: echoing 2.9% while computing 2.86% showed $2,057 under a caption
  // that says 2.9%. Rounding first makes the two agree.
  const shown = validateColaPercent("2.86").value;
  const r = projectBenefit({ priorGross: 2000, colaPercent: shown });
  assert.equal(shown.toFixed(1), "2.9");
  assert.equal(r.newGross, 2058);
});

/* The build computed this reconciliation, printed "worked check X% (official
   Y%)" and shipped Y regardless. Measured before the guard: setting the 2026
   row to 9.9% put a false confirmed COLA on 5 pages (23 occurrences, including
   the calculator's own dropdown) with 66/66 tests and every CI check green. */
test("reconcileCola agrees when the published figure matches the CPI-W averages", () => {
  // The two real cycles in src/data/cola-history.csv.
  const r2026 = reconcileCola(308.729, 317.265, 2.8);
  assert.equal(r2026.computedColaPercent, 2.8);
  assert.equal(r2026.agrees, true);
  const r2025 = reconcileCola(301.236, 308.729, 2.5);
  assert.equal(r2025.computedColaPercent, 2.5);
  assert.equal(r2025.agrees, true);
});

test("reconcileCola refuses a published figure the averages do not support", () => {
  const r = reconcileCola(308.729, 317.265, 9.9);
  assert.equal(r.computedColaPercent, 2.8);
  assert.equal(r.publishedColaPercent, 9.9);
  assert.equal(r.agrees, false);
});

test("reconcileCola catches a one-tenth slip, the realistic typo", () => {
  assert.equal(reconcileCola(308.729, 317.265, 2.9).agrees, false);
  assert.equal(reconcileCola(308.729, 317.265, 2.7).agrees, false);
});

test("reconcileCola treats a missing or unparseable published figure as disagreement", () => {
  assert.equal(reconcileCola(308.729, 317.265, NaN).agrees, false);
  assert.equal(reconcileCola(308.729, 317.265, undefined).agrees, false);
  assert.equal(reconcileCola(308.729, 317.265, "").agrees, false);
});

/* ---- The determination cycle (announcement-day keying) ------------------- */

test("determinationCycleYear: Sept-Dec aims at next January's raise, Jan-Aug at the raise now paid", () => {
  // Determination window: the raise about to be announced.
  assert.equal(determinationCycleYear("2026-09-01"), 2027);
  assert.equal(determinationCycleYear("2026-10-07"), 2027);
  assert.equal(determinationCycleYear("2026-10-14"), 2027);
  assert.equal(determinationCycleYear("2026-12-31"), 2027);
  // The rest of the year: the most recently announced figure is the story.
  assert.equal(determinationCycleYear("2027-01-01"), 2027);
  assert.equal(determinationCycleYear("2027-08-31"), 2027);
  assert.equal(determinationCycleYear("2027-09-01"), 2028);
});

test("determinationCycleYear refuses an unreadable date", () => {
  assert.throws(() => determinationCycleYear(""));
  assert.throws(() => determinationCycleYear("not-a-date"));
  assert.throws(() => determinationCycleYear("2026-13-01"));
});

/* The dollar-impact worked examples the COLA guide ships (from the 2026 SSA
   fact sheet base amounts). Pure math on cola-core, so it stays green when the
   cycle figure changes on announcement day — the data layer re-prices the
   table, and this pins the arithmetic. */
test("worked examples: 3.5% on the 2026 base amounts", () => {
  const avg = projectBenefit({ priorGross: 2071, colaPercent: 3.5, priorPartB: 202.9 });
  assert.equal(avg.newGross, 2143.4);
  assert.equal(avg.grossIncrease, 72.4);
  const max = projectBenefit({ priorGross: 4152, colaPercent: 3.5, priorPartB: 202.9 });
  assert.equal(max.newGross, 4297.3);
  assert.equal(max.grossIncrease, 145.3);
  const ssiInd = projectBenefit({ priorGross: 994, colaPercent: 3.5 });
  assert.equal(ssiInd.newGross, 1028.7);
  assert.equal(ssiInd.grossIncrease, 34.7);
  const ssiCouple = projectBenefit({ priorGross: 1491, colaPercent: 3.5 });
  assert.equal(ssiCouple.newGross, 1543.1);
  assert.equal(ssiCouple.grossIncrease, 52.1);
  const couple = projectBenefit({ priorGross: 4142, colaPercent: 3.5, priorPartB: 405.8 });
  assert.equal(couple.newGross, 4286.9);
  assert.equal(couple.grossIncrease, 144.9);
});

test("worked examples re-price by formula for whatever the confirmed figure turns out to be", () => {
  // Announcement day changes the percentage, never the arithmetic: COLA
  // applied, benefit truncated down to the dime before Part B.
  for (const cola of [2.1, 2.9, 3.5, 4.2]) {
    const r = projectBenefit({ priorGross: 2071, colaPercent: cola });
    assert.equal(r.newGross, ssaRoundToDime(2071 * (1 + cola / 100)));
    assert.equal(r.grossIncrease, Number((r.newGross - 2071).toFixed(2)));
  }
});

test("CMS 2027 reconciliation default: $2,000 gross at 3.6% COLA with $202.90 -> $209.40 Part B", () => {
  assert.equal(CMS_2026_PART_B_STANDARD, 202.9);
  assert.equal(CMS_2027_PART_B_STANDARD, 209.4);
  const r = projectBenefit({
    priorGross: 2000,
    colaPercent: 3.6,
    priorPartB: CMS_2026_PART_B_STANDARD,
    newPartB: CMS_2027_PART_B_STANDARD,
  });
  assert.equal(r.newGross, 2072);
  assert.equal(r.grossIncrease, 72);
  assert.equal(r.partBIncrease, 6.5);
  assert.equal(r.priorNet, 1797);
  assert.equal(r.newNet, 1862);
  assert.equal(r.netIncrease, 65);
  assert.equal(r.netIncreaseAnnual, 780);
  assert.equal(signedUsd(r.grossIncrease, true), "+$72.00");
  assert.equal(signedUsd(r.netIncrease), "+$65");
  assert.equal(signedUsd(r.netIncreaseAnnual), "+$780");
});

test("the 2027 tiers match every row of part-b-irmaa-2027.csv", () => {
  const rows = readFileSync(new URL("../src/data/part-b-irmaa-2027.csv", import.meta.url), "utf8")
    .split(/\r?\n/).filter((l) => l && !l.startsWith("#")).slice(1).map((l) => l.split(","));
  assert.equal(rows.length, 15);
  for (const [filing, tier, , , , total] of rows) {
    const id = filing === "separate" && tier !== "1" ? `separate${tier}` : `tier${tier}`;
    assert.equal(partBForTier(id, 2027), Number(total), `${filing} tier ${tier}`);
  }
});

test("the 2026 tiers are CMS's 2026 totals", () => {
  // cms.gov/newsroom/fact-sheets/2026-medicare-parts-b-premiums-deductibles
  assert.deepEqual(PART_B_TIERS.map((t) => t.total2026), [202.9, 284.1, 405.8, 527.5, 649.2, 689.9, 649.2, 689.9]);
});

test("a typed premium finds its tier, and keeps a selected tier that shares the total", () => {
  assert.equal(matchPartBTier(209.4, 2027), "tier1");
  assert.equal(matchPartBTier(405.8, 2026), "tier3");
  assert.equal(matchPartBTier(670, 2027), "tier5");
  assert.equal(matchPartBTier(670, 2027, "separate2"), "separate2");
  assert.equal(matchPartBTier(250, 2027), "custom");
});

test("someone in the same higher tier both years gets a raise, not a cut", () => {
  const same = (id) => projectBenefit({ priorGross: 2000, colaPercent: 3.6, priorPartB: partBForTier(id, 2026), newPartB: partBForTier(id, 2027) });
  const t3 = same("tier3");
  assert.equal(t3.grossIncrease, 72);
  assert.equal(t3.netIncrease, 59);
  for (const { id } of PART_B_TIERS) assert.ok(same(id).netIncrease > 0, id);
});

test("SSA rounds the benefit to the dime, then the deposit to the dollar", () => {
  const r = projectBenefit({ priorGross: 1847, colaPercent: 3.6, priorPartB: 202.9, newPartB: 209.4 });
  assert.equal(r.newGross, 1913.4);   // 1913.492
  assert.equal(r.newNet, 1704);       // 1913.40 - 209.40 = 1704.00 exactly
  assert.equal(r.priorNet, 1644);     // 1644.10
  assert.equal(ssaRoundToDime(1913.4), 1913.4, "an exact dime is not rounded down again");
  assert.equal(usdExact(1913.4), "$1,913.40");
  assert.equal(usdExact(2072), "$2,072");
});

test("a premium larger than the benefit deposits nothing, never a negative amount", () => {
  const r = projectBenefit({ priorGross: 150, colaPercent: 3.6, priorPartB: 202.9, newPartB: 209.4 });
  assert.equal(r.newNet, 0);
  assert.equal(r.newPartBExceedsBenefit, true);
});

test("WebMCP payload returns deterministic 2027 COLA + Part B + IRMAA JSON", () => {
  const payload = buildWebMcpColaPayload({
    priorGross: 2000,
    colaPercent: 3.6,
    priorPartB: 202.9,
    newPartB: 209.4,
    irmaaTier: "tier1",
  });
  assert.deepEqual(payload, {
    gross2026: 2000,
    colaPct: 3.6,
    gross2027: 2072,
    grossIncreaseMonthly: 72,
    partB2026: 202.9,
    partB2027: 209.4,
    irmaaTier: "tier1",
    netIncreaseMonthly: 65,
    netIncreaseAnnual: 780,
    netDeposit2027: 1862,
  });
});

test("cola-calculator.html defaults to 2027 Part B, wires 6-tier IRMAA and WebMCP without toolautosubmit", () => {
  const html = readFileSync(new URL("../src/pages/cola-calculator.html", import.meta.url), "utf8");
  assert.match(html, /id="f-partb-next"[^>]*value="\{\{PART_B_PREMIUM_NEXT\}\}"/);
  assert.match(html, /id="f-irmaa-tier"/);
  assert.match(html, /toolname="calculate_2027_net_social_security_cola"/);
  assert.match(html, /tooldescription="/);
  assert.match(html, /toolparamdescription="/);
  assert.doesNotMatch(html, /toolautosubmit/i);
});

test("the published worked example is SSA's own calculation for the newest COLA", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const rows = read("src/data/cola-history.csv").trim().split(/\r?\n/).slice(1).map((l) => l.split(","))
    .filter((c) => c[5] === "official");
  const [prior, newest] = rows.slice(-2);
  // https://www.ssa.gov/oact/cola/latestCOLA.html
  assert.deepEqual([prior[4], newest[4]], ["317.265", "328.746"]);
  assert.equal(reconcileCola(Number(prior[4]), Number(newest[4]), Number(newest[1])).agrees, true);
  for (const page of ["src/pages/how-it-works.html", "src/pages/guide-cola.html"]) {
    const html = read(page);
    assert.match(html, /COLA_WORKED_NEW_AVG/, page);
    assert.doesNotMatch(html, /3(?:08|17|28)\.\d{3}/, `${page} types a CPI-W average by hand`);
  }
});
