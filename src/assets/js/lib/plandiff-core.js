/* ==========================================================================
   plandiff-core.js — Medicare "What Changed" plan-year diff (pure, no deps)
   Single source of truth: imported by the browser tool AND Node tests.

   Data model (see scripts/build-plan-data.mjs for the CMS ingestion that
   produces these shapes from the public Landscape + Crosswalk files):

     Plan   { contractId, planId, segmentId, planName, orgName, planType,
              network, state, county, fips, premium, drugDeductible, moop,
              starRating, hasDental, hasVision, hasHearing, hasDrugCoverage }
     Xwalk  { fromContractId, fromPlanId, toContractId, toPlanId, status }

   Year labels are never hardcoded: every function that puts a plan year in
   front of a reader takes it from the caller (the manifest), so the copy
   cannot contradict the table headers once the data rolls to a new year.
   ========================================================================== */

/** Canonical key for a plan within a county. County names repeat across states. */
export function planKey(contractId, planId, county, state) {
  return `${contractPlanKey(contractId, planId)}|${normCounty(county)}|${String(state || "").trim().toUpperCase()}`;
}

/** Contract+plan key ignoring county (crosswalk granularity). */
export function contractPlanKey(contractId, planId) {
  return `${String(contractId).toUpperCase()}|${String(planId).padStart(3, "0")}`;
}

function normCounty(county) {
  return String(county || "").trim().toLowerCase();
}

/**
 * Year wording for copy. `nextYear` comes from the data manifest; when a
 * caller has no manifest we fall back to neutral wording rather than to a
 * literal year that would be wrong the moment the data moves on.
 */
function yearWords(opts) {
  const o = opts || {};
  const next = o.nextYear === null || o.nextYear === undefined || o.nextYear === "" ? null : String(o.nextYear);
  return {
    next: next || "next year",
    inNext: next ? `in ${next}` : "next year",
    forNext: next ? `for ${next}` : "for next year",
  };
}

/**
 * True when ANY part of the plan dataset is sample data.
 *
 * The manifest's per-part flags are the source of truth: the current-year
 * landscape, the next-year landscape and the crosswalk are three separate
 * files, and a dataset built from two real files and one generated one is
 * still a dataset with made-up numbers in it. The top-level `sample` flag
 * says the same thing, but it is the summary — this function derives the
 * answer from the parts so the browser, the build and the tests cannot
 * disagree about whether the disclosure belongs on the page.
 *
 * A manifest with no parts at all (an older build) falls back to the
 * top-level flag.
 *
 * @param {object|null} manifest
 * @returns {boolean}
 */
export function isSampleDataset(manifest) {
  if (!manifest) return true;
  const parts = manifest.parts;
  if (parts && typeof parts === "object") {
    const flags = Object.values(parts).map((p) =>
      p && typeof p === "object" ? p.sample : p
    );
    if (flags.some((f) => f === true)) return true;
    if (flags.length && flags.every((f) => f === false)) return false;
  }
  return manifest.sample !== false;
}

/**
 * A benefit flag CMS did not publish in the file the site read.
 * null/undefined means "not published", which is different from false
 * ("CMS published it and it says no").
 */
function isUnpublished(v) {
  return v === null || v === undefined;
}

/**
 * Build lookup indexes over a flat list of plan records for a single year.
 *
 * Two records sharing one `contract|plan|county` identity are not a thing CMS
 * publishes, and silently keeping one of them means comparing a beneficiary
 * against a plan that is not theirs. We keep the first, record the key in
 * `duplicateKeys`, and let buildDiff() refuse to guess.
 * @param {Array<object>} plans
 */
export function indexPlans(plans) {
  const byKey = new Map();          // contract|plan|county|state -> plan
  const byContractPlan = new Map(); // contract|plan -> [plans across counties]
  const byCounty = new Map();       // state|county -> [plans]
  const duplicateKeys = new Set();  // keys seen more than once (ambiguous)
  for (const p of plans) {
    const k = planKey(p.contractId, p.planId, p.county, p.state);
    if (byKey.has(k)) duplicateKeys.add(k);
    else byKey.set(k, p);
    const cp = contractPlanKey(p.contractId, p.planId);
    if (!byContractPlan.has(cp)) byContractPlan.set(cp, []);
    byContractPlan.get(cp).push(p);
    const ck = `${String(p.state).toUpperCase()}|${normCounty(p.county)}`;
    if (!byCounty.has(ck)) byCounty.set(ck, []);
    byCounty.get(ck).push(p);
  }
  return { byKey, byContractPlan, byCounty, duplicateKeys, all: plans };
}

/**
 * Index a crosswalk list by the prior-year contract|plan key.
 *
 * One prior-year plan can have SEVERAL rows: CMS splits its members between
 * successors. Every row is kept, because keeping one of them shows some
 * members a plan that is not theirs.
 * @returns {Map<string, Array<object>>}
 */
export function indexCrosswalk(rows) {
  const map = new Map();
  for (const r of rows) {
    // "new for next year" rows have no prior-year plan to key on.
    if (r.fromContractId == null || r.fromPlanId == null) continue;
    const k = contractPlanKey(r.fromContractId, r.fromPlanId);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  return map;
}

/* Plain state names read better than two-letter codes for this audience. */
const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", PR: "Puerto Rico",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee",
  TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
export const stateName = (code) => STATE_NAMES[String(code).toUpperCase()] || String(code);

/** List distinct states present in a plan index, sorted. */
export function listStates(index) {
  const set = new Set(index.all.map((p) => String(p.state).toUpperCase()));
  return [...set].sort();
}

/** List counties for a state, sorted. */
export function listCounties(index, state) {
  const s = String(state).toUpperCase();
  const set = new Set(
    index.all.filter((p) => String(p.state).toUpperCase() === s).map((p) => p.county)
  );
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** All plans available in a state+county, sorted by org then name. */
export function plansInCounty(index, state, county) {
  const ck = `${String(state).toUpperCase()}|${normCounty(county)}`;
  const list = index.byCounty.get(ck) || [];
  return [...list].sort(
    (a, b) => a.orgName.localeCompare(b.orgName) || a.planName.localeCompare(b.planName)
  );
}

/**
 * The comparable metrics, in display order. `higherIsBetter` drives red/green.
 * `kind` selects the formatter and comparison behaviour.
 * `maOnly` marks rows a stand-alone drug plan never had, so they are reported
 * as not applicable instead of a misleading "No change".
 */
export const METRICS = [
  { field: "premium",       label: "Monthly plan premium",     kind: "money",  higherIsBetter: false },
  { field: "network",       label: "Plan type",                kind: "network" },
  { field: "drugDeductible",label: "Drug (Part D) deductible", kind: "money",  higherIsBetter: false },
  { field: "moop",          label: "Yearly limit on what you pay (MOOP)", kind: "money", higherIsBetter: false, maOnly: true },
  { field: "starRating",    label: "CMS Star Rating",          kind: "stars",  higherIsBetter: true  },
  { field: "hasDental",     label: "Dental benefit",           kind: "bool",   higherIsBetter: true, maOnly: true },
  { field: "hasVision",     label: "Vision benefit",           kind: "bool",   higherIsBetter: true, maOnly: true },
  { field: "hasHearing",    label: "Hearing benefit",          kind: "bool",   higherIsBetter: true, maOnly: true },
];

function fmtMoney(n) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  // Cents when there are any: rounding them away once read "going down by $0".
  const cents = Number.isInteger(v) ? 0 : 2;
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents, maximumFractionDigits: cents });
}
function fmtStars(n) {
  if (n === null || n === undefined || n === "") return "Not rated";
  const v = Number(n);
  if (!Number.isFinite(v)) return "Not rated";
  return `${v.toFixed(1)} ★`;
}
function fmtBool(b) {
  /* null means CMS did not publish this flag in the file the site read.
     "Not included" would be a claim about the plan that the file does not
     support, so say what is actually true instead. */
  if (b === null || b === undefined) return "Not published by CMS in this file";
  return b ? "Included" : "Not included";
}
function fmtNetwork(v) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s) return "—";
  if (s === "PDP") return "Drug-only";
  return s;
}

/** Format a raw metric value for display. */
export function formatMetric(kind, value) {
  if (kind === "money") return fmtMoney(value);
  if (kind === "stars") return fmtStars(value);
  if (kind === "bool") return fmtBool(value);
  if (kind === "network") return fmtNetwork(value);
  return String(value ?? "—");
}

/** True for a stand-alone Part D drug plan (no medical benefits to compare). */
export function isDrugOnlyPlan(plan) {
  if (!plan) return false;
  return /^pdp$/i.test(String(plan.planType || "")) || /^pdp$/i.test(String(plan.network || ""));
}

/**
 * Compare one metric between prior and next plan.
 * direction: 'up' | 'down' | 'flat' | 'added' | 'removed' | 'changed' | 'na'
 * tone:      'good' | 'bad' | 'warn' | 'flat'  (this is what drives colour —
 *            never `direction`, because a falling star rating is a bad thing)
 * @param {object} opts  { nextYear } — year wording for the delta copy.
 */
export function diffMetric(metric, prior, next, opts) {
  const a = prior ? prior[metric.field] : undefined;
  const b = next ? next[metric.field] : undefined;
  const yr = yearWords(opts);

  let direction = "flat";
  let tone = "flat";
  let deltaText = "No change";

  // A drug-only plan never had a dental benefit or an out-of-pocket limit, so
  // "No change" would read as "you still have it". Say it does not apply.
  if (metric.maOnly && (isDrugOnlyPlan(prior) || isDrugOnlyPlan(next))) {
    return {
      field: metric.field,
      label: metric.label,
      kind: metric.kind,
      priorText: "—",
      nextText: "—",
      priorRaw: a,
      nextRaw: b,
      direction: "na",
      tone: "flat",
      deltaText: "Not applicable",
    };
  }

  if (metric.kind === "bool") {
    /* A null flag is "CMS did not publish this in this file", on either
       side. Comparing it would turn an unknown into a fact — "Newly added"
       for a plan whose next-year row simply came from a different file.
       So an unpublished flag is never comparable. */
    const aUnknown = a === null || a === undefined;
    const bUnknown = b === null || b === undefined;
    if (aUnknown || bUnknown) {
      return {
        field: metric.field,
        label: metric.label,
        kind: metric.kind,
        priorText: formatMetric(metric.kind, a),
        nextText: formatMetric(metric.kind, b),
        priorRaw: a,
        nextRaw: b,
        direction: "na",
        tone: "flat",
        deltaText: aUnknown && bUnknown ? "Not published by CMS in this file" : "Not applicable",
      };
    }
    const av = !!a, bv = !!b;
    if (av === bv) {
      direction = "flat"; tone = "flat"; deltaText = "No change";
    } else if (bv && !av) {
      direction = "added"; tone = "good"; deltaText = "Newly added";
    } else {
      direction = "removed"; tone = "bad"; deltaText = `Dropped ${yr.forNext}`;
    }
  } else if (metric.kind === "network") {
    const av = String(a ?? "").trim().toUpperCase();
    const bv = String(b ?? "").trim().toUpperCase();
    if (!av || !bv || av === bv) {
      direction = "flat"; tone = "flat"; deltaText = "No change";
    } else {
      direction = "changed"; tone = "warn"; deltaText = "Changed";
    }
  } else {
    const av = Number(a), bv = Number(b);
    // A missing metric (null / undefined / "") is NOT comparable. Guard before
    // coercing, because Number(null) and Number("") are 0, not NaN — otherwise a
    // blank value would masquerade as a real $0 and fabricate a movement.
    const missing = (x) => x === null || x === undefined || x === "";
    const bothNum = !missing(a) && !missing(b) && Number.isFinite(av) && Number.isFinite(bv);
    if (!bothNum || av === bv) {
      direction = "flat"; tone = "flat"; deltaText = "No change";
    } else {
      const up = bv > av;
      direction = up ? "up" : "down";
      const better = up ? metric.higherIsBetter : !metric.higherIsBetter;
      tone = better ? "good" : "bad";
      if (metric.kind === "money") {
        const delta = Number((bv - av).toFixed(2)); // 34.1 - 30.2 is not exactly 3.9
        deltaText = `${delta > 0 ? "+" : "−"}${fmtMoney(Math.abs(delta))}`;
      } else if (metric.kind === "stars") {
        const delta = bv - av;
        deltaText = `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)} ★`;
      }
    }
  }

  return {
    field: metric.field,
    label: metric.label,
    kind: metric.kind,
    priorText: formatMetric(metric.kind, a),
    nextText: formatMetric(metric.kind, b),
    priorRaw: a,
    nextRaw: b,
    direction,
    tone,
    deltaText,
  };
}

/* ---- What a member of a non-renewing plan can do, by date ---------------
   Sources: Medicare.gov, Special Enrollment Periods ("contract with Medicare
   isn't renewed"): December 8 through the last day in February, coverage
   starts the first of the month after the plan gets the request. CMS
   enrollment guidance 30.6.10.A. Every date comes from aep.json; without it,
   or without a "today", the copy gives no dates rather than stale ones.
   Deliberately never says a nonrenewal means "you lose drug coverage": CMS
   reassigns Extra Help enrollees (40.1.9), so that is wrong for some readers. */

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const isoDay = (d) => d.toISOString().slice(0, 10);
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const monthDay = (iso) => `${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/**
 * Which enrollment window a member of a non-renewing plan is in.
 * @param {object} aep    aep.json
 * @param {string} today  YYYY-MM-DD
 * @returns {{phase: "undated"|"fall-open"|"before-coverage"|"after-coverage"|"closed"}}
 */
export function nonrenewalWindow(aep, today) {
  const a = aep || {};
  if (![today, a.windowEnd, a.nonrenewalSepStart, a.maOepStart].every(isIso)) return { phase: "undated" };
  const year = Number(a.maOepStart.slice(0, 4));
  const sepEnd = isoDay(new Date(Date.UTC(year, 2, 0)));         // last day of February
  const planEnd = isoDay(new Date(Date.UTC(year, 0, 0)));        // December 31
  const dates = {
    windowEnd: monthDay(a.windowEnd),
    sepStart: monthDay(a.nonrenewalSepStart),
    sepEnd: `${monthDay(sepEnd)}, ${year}`,
    planEnd: monthDay(planEnd),
    coverageStart: monthDay(a.maOepStart),
  };
  const phase =
    today <= a.windowEnd ? "fall-open"
    : today <= planEnd ? "before-coverage"
    : today <= sepEnd ? "after-coverage"
    : "closed";
  return { phase, ...dates };
}

/** The next step for a member of a non-renewing plan, open windows first. */
export function nonrenewalNextStep(aep, today) {
  const w = nonrenewalWindow(aep, today);
  const sep = `Special Enrollment Period from ${w.sepStart} through the last day in February`;
  switch (w.phase) {
    case "fall-open":
      return `You can choose a new plan during Open Enrollment, which ends ${w.windowEnd}. ` +
        `Because the plan isn't renewing, Medicare also gives you a ${sep} to switch to another plan.`;
    case "before-coverage":
      return `You can still join another plan. Join by ${w.planEnd} to have your new coverage start ${w.coverageStart}. ` +
        `Because the plan isn't renewing, Medicare gives you a ${sep} (${w.sepEnd}).`;
    case "after-coverage":
      return `You can still join another plan through ${w.sepEnd}. ` +
        `Because the plan didn't renew, Medicare gives you a ${sep}. ` +
        "New coverage starts the first day of the month after the plan gets your request.";
    case "closed":
      return `The ${sep} has closed. ` +
        "Call 1-800-MEDICARE (TTY 1-877-486-2048) or your State Health Insurance Assistance Program to ask what you can still do.";
    default:
      return "Because the plan isn't renewing, Medicare gives you a Special Enrollment Period, separate from Open Enrollment, to switch to another plan.";
  }
}

/** What happens to someone who does not choose, and the Extra Help exception. */
export function nonrenewalDefault(aep, today) {
  const { phase } = nonrenewalWindow(aep, today);
  const ended = phase === "after-coverage" || phase === "closed";
  return (ended
    ? "If you didn't join another Medicare Advantage Plan before your old plan ended, you're now in Original Medicare. "
    : "You'll be enrolled in Original Medicare if you don't join another Medicare Advantage Plan before your current plan ends. ") +
    "If you get Extra Help, Medicare may reassign you to a new Medicare drug plan and sends a reassignment notice if it does; you can still choose a plan yourself.";
}

function terminationNote(yr, opts) {
  const o = opts || {};
  return `This plan will not be offered ${yr.inNext}. ${nonrenewalNextStep(o.aep, o.today)}`;
}

function endingHeadline(yr, args) {
  const { phase } = nonrenewalWindow(args.aep, args.today);
  if (phase === "before-coverage") return `This plan is ending. You can still pick a new plan ${yr.forNext}.`;
  if (phase === "after-coverage") return `This plan was not renewed ${yr.forNext}. You can still join another plan.`;
  if (phase === "closed") return `This plan was not renewed ${yr.forNext}.`;
  return `This plan is ending. You will need to pick a new plan ${yr.forNext}.`;
}

/**
 * Human-readable label + tone for a crosswalk status code.
 * @param {string} status
 * @param {object} opts  { nextYear } from the data manifest; { aep } from
 *                       aep.json and { today } as YYYY-MM-DD for dated copy.
 */
export function statusInfo(status, opts) {
  const yr = yearWords(opts);
  switch (status) {
    case "renewal":
      return { label: `Renewing ${yr.forNext}`, tone: "good", note: `Your plan continues ${yr.inNext}. Review the changes below.` };
    case "consolidation":
      return { label: "Consolidated into another plan", tone: "warn", note: "CMS is merging your plan into the successor plan shown. Your benefits map to the new plan ID." };
    case "service-area-reduction":
      return { label: "Service-area reduction", tone: "warn", note: "This plan is shrinking its service area. Confirm it is still offered in your county. If your county is being dropped, Medicare treats that as a nonrenewal for you, so a Special Enrollment Period applies." };
    case "termination":
      return { label: `Terminating — not offered ${yr.inNext}`, tone: "bad", note: terminationNote(yr, opts) };
    case "new":
      return { label: `New plan ${yr.forNext}`, tone: "info", note: `This is a newly offered plan ${yr.forNext}.` };
    default:
      return { label: "Status unavailable", tone: "flat", note: `We could not tell what happens to this plan ${yr.inNext} from the Crosswalk file.` };
  }
}

/**
 * Status copy once the successor in the reader's own county is known. The
 * crosswalk status alone is about the whole plan; these cases say what it
 * means here.
 */
function resolvedStatusInfo(status, prior, next, several, opts) {
  const yr = yearWords(opts);
  const sameId = contractPlanKey(prior.contractId, prior.planId) === contractPlanKey(next.contractId, next.planId);
  if (sameId && status === "service-area-reduction") {
    return { label: `Renewing ${yr.forNext}`, tone: "good", note: `This plan is leaving some counties, but CMS still lists it in yours ${yr.forNext}. Review the changes below.` };
  }
  if (sameId && status === "consolidation") {
    return { label: `Renewing ${yr.forNext}`, tone: "good", note: `Your plan ID continues ${yr.inNext}, and CMS is merging another plan into it. Review the changes below.` };
  }
  if (!sameId && (several || status !== "consolidation")) {
    return { label: "Moving to a different plan", tone: "warn", note: `CMS lists the ${yr.next} plan shown as ${several ? "one that can follow" : "the one that follows"} yours in your county. Review the changes below.` };
  }
  return statusInfo(status, opts);
}

/** Plain-language name for a plan type code, for the meta line. */
export function planTypeLabel(plan) {
  if (!plan) return "";
  const type = String(plan.planType || "").toUpperCase();
  const net = String(plan.network || "").toUpperCase();
  if (type === "PDP" || net === "PDP") return "Drug-only plan (Part D)";
  if (type === "MAPD") return `Medicare Advantage with drug coverage${net && net !== "PDP" ? ` · ${net}` : ""}`;
  if (type === "MA") return `Medicare Advantage${net && net !== "PDP" ? ` · ${net}` : ""}`;
  return [type, net].filter(Boolean).join(" · ");
}

/**
 * Produce the full diff for a beneficiary's plan.
 * @param {object} args
 * @param {object} args.currentIndex   indexPlans() of prior year
 * @param {object} args.nextIndex      indexPlans() of upcoming year
 * @param {Map}    args.crosswalk      indexCrosswalk()
 * @param {string} args.contractId
 * @param {string} args.planId
 * @param {string} args.county
 * @param {string} args.state
 * @param {number} [args.nextYear]     upcoming plan year, from the manifest
 * @param {object} [args.aep]          aep.json, for dates in the status note
 * @param {string} [args.today]        YYYY-MM-DD, so only open windows are offered
 * @param {string} [args.successor]    "H1234-001": which successor the reader's
 *                                     letter names, when CMS lists several
 * @returns {object} { ok, reason?, prior, next, choices, needsChoice, status,
 *                     statusInfo, metrics, headline }
 *
 * A plan from another county or state is never used, on either side: its
 * premium is not the reader's premium.
 */
export function buildDiff(args) {
  const { currentIndex, nextIndex, crosswalk, contractId, planId, county, state } = args;
  const yr = yearWords(args);
  const yearOpts = { nextYear: args.nextYear, aep: args.aep, today: args.today };

  const priorKey = planKey(contractId, planId, county, state);
  const prior = currentIndex.byKey.get(priorKey);
  if (!prior) {
    return { ok: false, reason: "not-found" };
  }

  // No crosswalk row: assume the same ID renews, if this county still lists it.
  const rows = crosswalk.get(contractPlanKey(contractId, planId)) ||
    [{ toContractId: contractId, toPlanId: planId, status: "renewal" }];

  // Every successor CMS names that is actually offered in this county.
  const choices = [];
  for (const r of rows) {
    if (r.toContractId == null || r.toPlanId == null) continue;
    const key = planKey(r.toContractId, r.toPlanId, county, state);
    const plan = nextIndex.byKey.get(key);
    if (plan && !choices.some((c) => c.key === key)) {
      choices.push({ key, id: `${plan.contractId}-${plan.planId}`, plan, status: r.status });
    }
  }

  const chosen = choices.length === 1 ? choices[0] : choices.find((c) => c.id === args.successor) || null;
  const next = chosen ? chosen.plan : null;
  const needsChoice = choices.length > 1 && !chosen;

  let status, info;
  if (chosen) {
    status = chosen.status;
    info = resolvedStatusInfo(status, prior, next, choices.length > 1, yearOpts);
  } else if (needsChoice) {
    status = "several-successors";
    info = {
      label: "More than one possible plan",
      tone: "warn",
      note: `CMS lists ${choices.length} plans in your county that could follow yours ${yr.forNext}. ` +
        "Which one is yours can depend on your situation. Your Annual Notice of Change or another letter from your plan names it. Choose that plan below to compare. " +
        "If you can't find the letter, call your plan or 1-800-MEDICARE.",
    };
  } else if (rows.every((r) => r.status === "termination")) {
    status = "termination";
    info = statusInfo(status, yearOpts);
  } else {
    status = "not-in-county";
    info = {
      label: `Not listed in your county ${yr.forNext}`,
      tone: "bad",
      note: `CMS's plan file ${yr.forNext} does not list this plan, or a plan that follows it, in your county. Check your plan's letter or call 1-800-MEDICARE to confirm. ` +
        `If your county is being dropped, Medicare treats that as a nonrenewal for you. ${nonrenewalNextStep(args.aep, args.today)}`,
    };
  }

  // Refuse to compare when one identity maps to two different plan records:
  // picking either one would put another plan's dollars under this plan's name.
  const dupPrior = currentIndex.duplicateKeys && currentIndex.duplicateKeys.has(priorKey);
  const dupNext = !!(chosen && nextIndex.duplicateKeys && nextIndex.duplicateKeys.has(chosen.key));

  if (dupPrior || dupNext) {
    return {
      ok: true,
      ambiguous: true,
      ambiguousSide: dupPrior ? "prior" : "next",
      prior,
      next: null,
      choices: [],
      needsChoice: false,
      status,
      statusInfo: {
        label: "Comparison unavailable",
        tone: "warn",
        note:
          "Our copy of the plan file lists more than one plan under this exact plan ID in your county. " +
          "Rather than show you numbers that may belong to a different plan, we are not comparing it. " +
          "Please check the official Medicare Plan Finder at medicare.gov or call 1-800-MEDICARE.",
      },
      metrics: [],
      headline: "We can't safely compare this plan.",
      counts: { good: 0, bad: 0 },
    };
  }

  /* A row whose value CMS did not publish on EITHER side is not a row a
     reader can act on. When both years are unpublished for a benefit flag
     (the combined Landscape file publishes no dental / vision / hearing
     flags at all), the row is dropped rather than rendered as a row of
     "not published" — three dead rows in every comparison is noise, and it
     hides the rows that DO carry a real change. A ONE-SIDED null is kept:
     that row still says something (one year published it, the other did
     not), so it keeps the "Not published by CMS in this file" wording. */
  const metrics = next
    ? METRICS
        .filter(
          (m) =>
            !(
              m.kind === "bool" &&
              isUnpublished(prior[m.field]) &&
              isUnpublished(next[m.field])
            )
        )
        .map((m) => diffMetric(m, prior, next, yearOpts))
    : [];

  // Headline: premium movement is what people feel first.
  let headline = info.label;
  const premiumDiff = metrics.find((m) => m.field === "premium");
  if (status === "termination") {
    headline = endingHeadline(yr, args);
  } else if (status === "not-in-county") {
    headline = `This plan is not listed in your county ${yr.forNext}.`;
  } else if (needsChoice) {
    headline = `More than one plan could follow yours ${yr.forNext}.`;
  } else if (premiumDiff && premiumDiff.direction === "up") {
    headline = `Your premium is going up by ${premiumDiff.deltaText.replace("+", "")} a month.`;
  } else if (premiumDiff && premiumDiff.direction === "down") {
    headline = `Your premium is going down by ${premiumDiff.deltaText.replace("−", "")} a month.`;
  } else if (next) {
    headline = "Your premium is unchanged — but other details may have moved. See below.";
  }

  // Plain-language flags for changes a premium headline would otherwise hide.
  const notes = [];
  const netDiff = metrics.find((m) => m.field === "network");
  if (netDiff && netDiff.direction === "changed") {
    notes.push(
      `Your plan type changes from ${netDiff.priorText} to ${netDiff.nextText}. ` +
        "That can change which doctors and hospitals you can use, and whether you need referrals. Check that your doctors are in the new plan."
    );
  }
  if (next && isDrugOnlyPlan(prior)) {
    notes.push(
      "This is a drug-only Part D plan, so the rows for dental, vision, hearing and the yearly limit on what you pay do not apply to it."
    );
  }

  const bad = metrics.filter((m) => m.tone === "bad").length;
  const good = metrics.filter((m) => m.tone === "good").length;

  return {
    ok: true,
    ambiguous: false,
    prior,
    next,
    choices,
    needsChoice,
    status,
    statusInfo: info,
    metrics,
    notes,
    headline,
    counts: { good, bad },
  };
}
