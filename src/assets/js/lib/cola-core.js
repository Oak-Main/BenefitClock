/* ==========================================================================
   cola-core.js — Social Security COLA math (pure, dependency-free)
   Single source of truth: imported by the browser calculator AND Node tests.

   Statutory basis (42 U.S.C. 415(i)):
   The COLA equals the percentage increase in the average CPI-W for the third
   calendar quarter (Jul/Aug/Sep) of the current year over the average CPI-W
   for the third quarter of the most recent year in which a COLA took effect,
   rounded to the nearest one-tenth of one percent.
   ========================================================================== */

/**
 * Average of the three third-quarter CPI-W readings.
 * @param {number} jul @param {number} aug @param {number} sep
 * @returns {number}
 */
export function quarterAverage(jul, aug, sep) {
  return (jul + aug + sep) / 3;
}

/**
 * Round a raw COLA fraction to the nearest 0.1 percent, per SSA rounding.
 * @param {number} rawFraction e.g. 0.0281 -> 0.028
 * @returns {number} fraction rounded to nearest 0.001 (0.1%)
 */
export function roundColaFraction(rawFraction) {
  return Math.round(rawFraction * 1000) / 1000;
}

/**
 * Compute a COLA percentage from two third-quarter CPI-W averages.
 * If the current average is not higher, the COLA is 0 (COLAs never go negative).
 * @param {number} priorQ3Avg
 * @param {number} currentQ3Avg
 * @returns {{ rawFraction:number, colaFraction:number, colaPercent:number }}
 */
export function colaFromQuarterAverages(priorQ3Avg, currentQ3Avg) {
  if (!(priorQ3Avg > 0)) throw new Error("priorQ3Avg must be positive");
  const raw = (currentQ3Avg - priorQ3Avg) / priorQ3Avg;
  const rawFraction = raw > 0 ? raw : 0;
  const colaFraction = roundColaFraction(rawFraction);
  return {
    rawFraction,
    colaFraction,
    colaPercent: colaFraction * 100,
  };
}

/**
 * Reconcile a PUBLISHED COLA against the one the statutory formula produces
 * from the same two third-quarter CPI-W averages.
 *
 * The build already computes both numbers for the "worked example" shown on
 * /how-it-works, and used to print them side by side and ship regardless — so
 * a mistyped cola_pct in the CSV reached the calculator's own dropdown with
 * every test and every CI check green. This turns that arithmetic into an
 * assertion the build can act on.
 *
 * Equality is exact at one decimal place, deliberately: 42 U.S.C. 415(i)
 * defines the COLA as the Q3-over-Q3 increase rounded to the nearest tenth of
 * a percent, and roundColaFraction already applies exactly that rounding. A
 * disagreement therefore means the CSV's CPI-W averages and its published
 * percentage describe different years — not a rounding difference.
 *
 * @param {number} priorQ3Avg
 * @param {number} currentQ3Avg
 * @param {number} publishedColaPercent
 * @returns {{computedColaPercent:number, publishedColaPercent:number, agrees:boolean}}
 */
export function reconcileCola(priorQ3Avg, currentQ3Avg, publishedColaPercent) {
  const computed = Number(colaFromQuarterAverages(priorQ3Avg, currentQ3Avg).colaPercent.toFixed(1));
  const published = Number(publishedColaPercent);
  return {
    computedColaPercent: computed,
    publishedColaPercent: published,
    agrees: Number.isFinite(published) && computed === published,
  };
}

/**
 * SSA rounds an individual monthly benefit DOWN to the next lower whole dollar
 * after applying the COLA.
 * @param {number} amount
 * @returns {number}
 */
export function ssaRoundBenefit(amount) {
  return Math.floor(amount + 1e-9);
}

/**
 * Project a monthly Social Security benefit forward one COLA cycle, and show
 * how the Medicare Part B premium affects the amount actually deposited.
 *
 * @param {object} p
 * @param {number} p.priorGross     Current gross monthly benefit (before Part B).
 * @param {number} p.colaPercent    COLA to apply, in percent (e.g. 2.8).
 * @param {number} [p.priorPartB=0] Current Medicare Part B premium withheld.
 * @param {number} [p.newPartB]     Next year's Part B premium (defaults to prior).
 * @returns {object} projection with gross/net figures and deltas.
 */
export function projectBenefit(p) {
  const priorGross = Number(p.priorGross) || 0;
  const colaPercent = Number(p.colaPercent) || 0;
  const priorPartB = Number(p.priorPartB) || 0;
  const newPartB = p.newPartB === undefined || p.newPartB === null || p.newPartB === ""
    ? priorPartB
    : Number(p.newPartB) || 0;

  const colaFraction = colaPercent / 100;

  // Gross benefit after COLA (SSA truncates the monthly benefit to the dollar).
  const newGrossExact = priorGross * (1 + colaFraction);
  const newGross = ssaRoundBenefit(newGrossExact);
  const grossIncrease = newGross - priorGross;

  // Net = what actually lands in the bank after Part B is withheld.
  const priorNet = Number((priorGross - priorPartB).toFixed(2));
  const newNet = Number((newGross - newPartB).toFixed(2));
  const netIncrease = Number((newNet - priorNet).toFixed(2));
  const netIncreaseAnnual = Number((netIncrease * 12).toFixed(2));

  // How much of the raise Part B ate up.
  const partBIncrease = Number((newPartB - priorPartB).toFixed(2));
  const keptPercentOfRaise = grossIncrease > 0
    ? Math.max(0, (netIncrease / grossIncrease) * 100)
    : 0;

  return {
    colaPercent,
    priorGross,
    newGross,
    newGrossExact,
    grossIncrease,
    priorPartB,
    newPartB,
    partBIncrease,
    priorNet,
    newNet,
    netIncrease,
    netIncreaseAnnual,
    keptPercentOfRaise,
  };
}

/* The typographic minus sign. Intl formats negatives with an ASCII hyphen,
   which is narrower and reads as a dash next to a real minus — so every
   formatter here emits the same character in adjacent result tiles. */
const MINUS = "−";
const withRealMinus = (s) => s.replace(/-/g, MINUS);

/**
 * Format a number as whole-dollar USD (no cents) — the friendliest form for
 * monthly benefit figures.
 * @param {number} n
 * @returns {string}
 */
export function usd(n) {
  const v = Number.isFinite(n) ? n : 0;
  return withRealMinus(v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }));
}

/**
 * Format with cents — used for Part B premiums and precise deltas.
 * @param {number} n
 * @returns {string}
 */
export function usdCents(n) {
  const v = Number.isFinite(n) ? n : 0;
  return withRealMinus(v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }));
}

/**
 * Signed dollar string, e.g. "+$56" or "-$3".
 * @param {number} n @param {boolean} [cents=false]
 * @returns {string}
 */
export function signedUsd(n, cents = false) {
  const sign = n > 0 ? "+" : n < 0 ? MINUS : "";
  const body = cents ? usdCents(Math.abs(n)) : usd(Math.abs(n));
  return `${sign}${body}`;
}

/* ==========================================================================
   Reading what a person typed
   People write money the way they say it: "2000", "2,000", "$2,000", "202.90",
   "3.6%". They also mistype it: "185,00", "1e12", "-500", "". The rule here is
   that anything we cannot read confidently comes back as null, so the caller
   asks again instead of quietly salvaging digits and answering a question the
   user never asked.
   ========================================================================== */

/** Bounds used by the validators below. Generous, but tight enough to catch a
    slipped keystroke before it becomes a dollar figure on screen. */
export const LIMITS = {
  benefitMax: 25000,  // far above the largest Social Security benefit
  partBMax: 1000,     // above the highest income-related (IRMAA) Part B amount
  colaMax: 20,        // the largest COLA on record is 14.3% (1980)
};

/**
 * Parse a dollar or percent amount typed by a person.
 * Accepts optional sign, a leading "$", a trailing "%", and US thousands
 * grouping. Rejects anything else — including a decimal comma ("185,00"),
 * exponent notation ("1e12") and stray letters.
 * @param {unknown} raw
 * @returns {number|null} the number, or null if it is not readable as one
 */
export function parseAmount(raw) {
  if (raw === undefined || raw === null) return null;
  let s = String(raw).trim();          // trimmed, but a space *inside* a number is a typo
  if (s === "") return null;

  let sign = 1;
  const first = s.charAt(0);
  if (first === "-" || first === MINUS) { sign = -1; s = s.slice(1); }
  else if (first === "+") s = s.slice(1);

  if (s.charAt(0) === "$") s = s.slice(1);
  if (s.charAt(s.length - 1) === "%") s = s.slice(0, -1);

  // Digits, with optional US thousands grouping and optional decimals.
  // The grouping alternative demands full groups of three, so "185,00" fails.
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d*)(?:\.\d*)?$/.test(s)) return null;
  if (!/\d/.test(s)) return null;

  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? sign * n : null;
}

/**
 * Round a COLA percentage to the nearest tenth, the way SSA does. Keeping the
 * figure we compute with identical to the figure we print stops the result
 * from contradicting its own caption.
 * @param {number} percent
 * @returns {number}
 */
export function roundColaPercent(percent) {
  return Number(Number(percent).toFixed(1));
}

/**
 * Which benefit-year's COLA the site is currently telling the story of.
 *
 * Between September and December, the COLA that takes effect the following
 * January is in its determination window — BLS measures the third quarter,
 * SSA announces in October — so the upcoming raise is what readers are asking
 * about. From January through August that raise is already being paid, and the
 * most recently announced figure is still the current story.
 *
 * Keying announcement-cycle content to this year (rather than to the projected
 * row) is what makes announcement day a one-row data edit: the same dollar
 * table that says "projected 3.5%" says "confirmed by SSA" the moment the row
 * is promoted, before any next-year projection row exists.
 *
 * @param {string} today "YYYY-MM-DD" (the build passes the US Eastern date)
 * @returns {number} the benefit year — the January the raise takes effect
 */
export function determinationCycleYear(today) {
  const parts = String(today).split("-").map(Number);
  const y = parts[0];
  const m = parts[1];
  if (!y || !m || m < 1 || m > 12 || parts.length !== 3) {
    throw new Error(`determinationCycleYear: unreadable date ${JSON.stringify(today)}`);
  }
  return m >= 9 ? y + 1 : y;
}

const ok = (value) => ({ ok: true, value, error: null });
const bad = (error) => ({ ok: false, value: null, error });

/**
 * @typedef {{ ok: boolean, value: number|null, error: string|null }} FieldCheck
 */

/**
 * Check a monthly benefit amount.
 * @param {unknown} raw
 * @returns {FieldCheck}
 */
export function validateBenefit(raw) {
  const s = raw === undefined || raw === null ? "" : String(raw).trim();
  if (s === "") return bad("Please enter your current monthly benefit.");
  const n = parseAmount(s);
  if (n === null) return bad("Please use numbers only, like 2000 or 2,000.50.");
  if (n <= 0) return bad("Please enter an amount above $0.");
  if (n > LIMITS.benefitMax) {
    return bad(`That looks too high. Please enter ${usd(LIMITS.benefitMax)} a month or less.`);
  }
  return ok(n);
}

/**
 * Check a Medicare Part B premium.
 * @param {unknown} raw
 * @param {{required?: boolean}} [opts] next year's premium is optional
 * @returns {FieldCheck}
 */
export function validatePartB(raw, opts) {
  const required = !opts || opts.required !== false;
  const s = raw === undefined || raw === null ? "" : String(raw).trim();
  if (s === "") {
    return required
      ? bad("Please enter your Part B premium, or 0 if nothing is withheld.")
      : ok(null);
  }
  const n = parseAmount(s);
  if (n === null) return bad("Please use numbers only, like 202.90.");
  if (n < 0) return bad("Please enter 0 or more. A premium is never a negative amount.");
  if (n > LIMITS.partBMax) {
    return bad(`That looks too high for one month. Please enter ${usd(LIMITS.partBMax)} or less.`);
  }
  return ok(n);
}

/**
 * Check a COLA percentage typed into the "enter my own" field.
 * @param {unknown} raw
 * @returns {FieldCheck} value is rounded to the nearest tenth of a percent
 */
export const CMS_2026_PART_B_STANDARD = 202.90;
export const CMS_2027_PART_B_STANDARD = 209.40;

/**
 * Official CMS 2027 6-tier Medicare Part B IRMAA brackets (released Nov 17, 2026).
 * Matches src/data/part-b-irmaa-2027.csv ($112k single / $224k joint floor).
 */
export const IRMAA_2027_TIERS = [
  { id: "tier1", label: "Tier 1 (Standard)", singleRange: "≤ $112,000", jointRange: "≤ $224,000", irmaa: 0.00, totalMonthly: 209.40 },
  { id: "tier2", label: "Tier 2", singleRange: "$112,001–$141,000", jointRange: "$224,001–$282,000", irmaa: 83.70, totalMonthly: 293.10 },
  { id: "tier3", label: "Tier 3", singleRange: "$141,001–$177,000", jointRange: "$282,001–$354,000", irmaa: 209.40, totalMonthly: 418.80 },
  { id: "tier4", label: "Tier 4", singleRange: "$177,001–$212,000", jointRange: "$354,001–$424,000", irmaa: 335.00, totalMonthly: 544.40 },
  { id: "tier5", label: "Tier 5", singleRange: "$212,001–$499,999", jointRange: "$424,001–$749,999", irmaa: 460.60, totalMonthly: 670.00 },
  { id: "tier6", label: "Tier 6", singleRange: "≥ $500,000", jointRange: "≥ $750,000", irmaa: 502.40, totalMonthly: 711.80 },
];

export function getIrmaa2027Tier(tierId) {
  return IRMAA_2027_TIERS.find((t) => t.id === tierId) || null;
}

export function matchIrmaa2027Tier(premium) {
  if (!Number.isFinite(premium)) return "custom";
  const rounded = Number(premium.toFixed(2));
  const hit = IRMAA_2027_TIERS.find((t) => Math.abs(t.totalMonthly - rounded) < 0.005);
  return hit ? hit.id : "custom";
}

/**
 * Build deterministic WebMCP JSON output matching the rendered calculator DOM.
 */
export function buildWebMcpColaPayload({ priorGross, colaPercent, priorPartB, newPartB, irmaaTier }) {
  const r = projectBenefit({ priorGross, colaPercent, priorPartB, newPartB });
  const resolvedTier = irmaaTier || matchIrmaa2027Tier(r.newPartB);
  return {
    gross2026: Number(r.priorGross.toFixed(2)),
    colaPct: Number(r.colaPercent.toFixed(1)),
    gross2027: Number(r.newGross.toFixed(2)),
    grossIncreaseMonthly: Number(r.grossIncrease.toFixed(2)),
    partB2026: Number(r.priorPartB.toFixed(2)),
    partB2027: Number(r.newPartB.toFixed(2)),
    irmaaTier: resolvedTier,
    netIncreaseMonthly: Number(r.netIncrease.toFixed(2)),
    netIncreaseAnnual: Number(r.netIncreaseAnnual.toFixed(2)),
    netDeposit2027: Number(r.newNet.toFixed(2)),
  };
}

export function validateColaPercent(raw) {
  const s = raw === undefined || raw === null ? "" : String(raw).trim();
  if (s === "") return bad("Please enter a COLA percentage, like 2.8.");
  const n = parseAmount(s);
  if (n === null) return bad("Please use numbers only, like 2.8.");
  if (n < 0) return bad("Please enter 0% or more. A COLA never lowers your benefit.");
  if (n > LIMITS.colaMax) {
    return bad(`Please enter ${LIMITS.colaMax}% or less. The largest COLA ever was 14.3%, in 1980.`);
  }
  return ok(roundColaPercent(n));
}
