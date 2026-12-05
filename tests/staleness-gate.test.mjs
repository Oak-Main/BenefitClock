/* ==========================================================================
   staleness-gate.test.mjs — the CI data-freshness gate.

   Every figure the site quotes about someone's money or their coverage comes
   from a data file in src/data/, and every one of those files has a source
   that publishes on its own schedule. Nothing in the build notices when a
   source publishes and the file here does not follow: the build ships last
   season's numbers, the tests pass, and the only symptom is a reader told
   the wrong figure about their benefits. The repo has been bitten by exactly
   that shape of drift before - the build once quoted the previous year's
   COLA estimate in 41 places while every test passed.

   This gate closes it. For every committed dataset it finds the newest data
   point the dataset itself records, measures its age, and fails when that
   age exceeds the publishing interval of the source it came from. The
   interval is not a guess: it is declared in docs/data-freshness.json next
   to the URL that evidences it and the date that URL was checked.

   Two things it deliberately does NOT do:
     - it does not read the network, so it gives the same answer on a laptop
       with no signal as it does in CI;
     - it does not know whether the source has published something NEWER
       than what the repo holds. That is recorded per dataset under
       `knownNewerRelease` and printed below as a warning, because the
       check for it needs the source's current download list.

   The clock can be moved and the repo can be pointed at a fixture, so the
   failure path is rehearsable without editing a data file:
       FRESHNESS_NOW=2027-12-31 node --test tests/staleness-gate.test.mjs
       FRESHNESS_ROOT=<fixture-dir> node --test tests/staleness-gate.test.mjs

   The file name sorts after plandiff.test.mjs so test 126 keeps its number
   in the TAP output, and after stale-nonrenewal-copy.test.mjs.
   ========================================================================== */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = process.env.FRESHNESS_ROOT ? process.env.FRESHNESS_ROOT : REPO;
const MANIFEST_PATH = join("docs", "data-freshness.json");
const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const read = (relPath) => readFileSync(join(ROOT, relPath), "utf8");

/* ---- the clock ---------------------------------------------------------- */
/* FRESHNESS_NOW moves the reference date so the failure path can be
   rehearsed. Left unset, the gate measures against the real clock - which
   is the point: a staleness gate that only compares against a frozen date
   is a calendar, not a gate. */
function nowMs() {
  const override = process.env.FRESHNESS_NOW;
  if (!override) return Date.now();
  const t = Date.parse(override);
  if (Number.isNaN(t)) throw new Error(`FRESHNESS_NOW is not a parseable date: ${override}`);
  return t;
}
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/* ---- the manifest ------------------------------------------------------- */
function loadManifest() {
  const path = join(ROOT, MANIFEST_PATH);
  if (!existsSync(path)) {
    throw new Error(
      `${MANIFEST_PATH} is missing from ${ROOT}. It declares the publishing interval ` +
        `of every source the site's data comes from; without it there is nothing to check.`
    );
  }
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(manifest.datasets) || !manifest.datasets.length) {
    throw new Error(`${MANIFEST_PATH} declares no datasets.`);
  }
  return manifest;
}

/* ---- CSV reading -------------------------------------------------------- */
/* `#` lines are comments, not rows - the same rule the build's own parsers
   use, so a caveat written into a data file can never be read as a data
   point. Quoted fields are honoured so a comma inside a source string
   cannot shift every later column. */
function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#"));
  const [head, ...rows] = lines;
  if (!head) return [];
  const cols = head.split(",").map((c) => c.trim());
  return rows.map((line) => {
    const cells = [];
    let cur = "";
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') { quoted = !quoted; continue; }
      if (ch === "," && !quoted) { cells.push(cur); cur = ""; continue; }
      cur += ch;
    }
    cells.push(cur);
    const row = {};
    cols.forEach((c, i) => (row[c] = (cells[i] ?? "").trim()));
    return row;
  });
}

/* ---- finding the newest data point a dataset records -------------------- */
function dateCandidates(entry) {
  if (entry.kind === "csv") {
    const rows = parseCsv(read(entry.file));
    const out = [];
    for (const row of rows) {
      for (const column of entry.dateColumns || []) {
        const cell = row[column];
        if (!cell) continue;
        if (entry.datePattern) {
          const re = new RegExp(entry.datePattern, "g");
          for (const m of cell.matchAll(re)) {
            const candidate = m[1] ?? m[0];
            if (ISO_DATE.test(candidate)) out.push(candidate);
          }
        } else {
          const m = cell.match(/\d{4}-\d{2}-\d{2}/);
          if (m) out.push(m[0]);
        }
      }
    }
    return out;
  }
  if (entry.kind === "provenance") {
    const doc = JSON.parse(read(entry.provenanceFile));
    const value = doc[entry.dateField];
    return typeof value === "string" && ISO_DATE.test(value) ? [value] : [];
  }
  throw new Error(`${entry.id}: unknown kind "${entry.kind}" (expected "csv" or "provenance")`);
}

/* ---- the check ---------------------------------------------------------- */
/* Returns a verdict per dataset. `ok` is the whole gate: false means CI
   fails. The reasons are kept distinct so the failure message can say
   which of the three things went wrong. */
function evaluate(entry, now) {
  const candidates = dateCandidates(entry);
  if (!candidates.length) {
    return { entry, ok: false, reason: "no-date" };
  }
  candidates.sort();
  const newest = candidates[candidates.length - 1];
  const ageDays = Math.floor((now - Date.parse(`${newest}T00:00:00Z`)) / DAY_MS);
  const maxAgeDays = entry.intervalDays + entry.graceDays;
  if (ageDays < 0) return { entry, ok: false, reason: "future", newest, ageDays, maxAgeDays };
  if (ageDays > maxAgeDays) return { entry, ok: false, reason: "stale", newest, ageDays, maxAgeDays };
  return { entry, ok: true, reason: null, newest, ageDays, maxAgeDays };
}

function failureText(result, now) {
  const e = result.entry;
  const where = e.kind === "provenance" ? e.provenanceFile : e.file;
  if (result.reason === "no-date") {
    return (
      `${e.id}: no date found in ${where}. The dataset no longer records when it was ` +
      `last updated, so nothing can say whether it is stale. Restore the date column ` +
      `the manifest points at, or point the manifest at the column that holds it.`
    );
  }
  if (result.reason === "future") {
    return (
      `${e.id}: newest data point ${result.newest} is in the future (today is ` +
      `${isoDay(now)}). A source date cannot be later than the day it is checked.`
    );
  }
  return (
    `${e.id}: newest data point ${result.newest} is ${result.ageDays} days old, past the ` +
    `publishing interval of ${e.intervalDays} days (+${e.graceDays} days grace = ` +
    `${result.maxAgeDays} days).\n` +
    `    source: ${e.source.name}\n` +
    `    evidence: ${e.source.url} (checked ${e.source.checkedOn})\n` +
    `    ${e.source.evidence}`
  );
}

/* ---- the tests ---------------------------------------------------------- */

test("every committed dataset declares an evidenced publishing interval", () => {
  const manifest = loadManifest();
  const entries = manifest.datasets;

  /* A dataset file with no declared interval is a dataset the gate cannot
     see - and a dataset the gate cannot see is one that can go stale
     silently. So the manifest has to cover every committed data file. */
  const dataDir = join(ROOT, "src", "data");
  const declaredFiles = new Set(entries.map((e) => e.file));
  const declaredSidecars = new Set(entries.map((e) => e.provenanceFile).filter(Boolean));

  const undeclared = readdirSync(dataDir)
    .filter((f) => f.endsWith(".csv"))
    .map((f) => `src/data/${f}`)
    .filter((f) => !declaredFiles.has(f));
  assert.deepEqual(
    undeclared,
    [],
    `src/data has data files with no publishing interval declared in docs/data-freshness.json: ` +
      `${undeclared.join(", ")}. Every dataset the site shows needs one, or it can go stale silently.`
  );

  const uncoveredSidecars = readdirSync(dataDir)
    .filter((f) => f.endsWith(".provenance.json"))
    .map((f) => `src/data/${f}`)
    .filter((f) => !declaredSidecars.has(f));
  assert.deepEqual(
    uncoveredSidecars,
    [],
    `src/data has provenance sidecars no entry points at: ${uncoveredSidecars.join(", ")}.`
  );

  /* Every interval has to carry the evidence it rests on. An interval with
     no URL and no check date is a guess wearing a gate's clothes. */
  for (const entry of entries) {
    assert.ok(entry.id, "every entry needs an id");
    assert.ok(
      Number.isInteger(entry.intervalDays) && entry.intervalDays > 0,
      `${entry.id}: intervalDays must be a positive whole number of days`
    );
    assert.ok(
      Number.isInteger(entry.graceDays) && entry.graceDays >= 0,
      `${entry.id}: graceDays must be a whole number of days, zero or more`
    );
    assert.ok(entry.source, `${entry.id}: needs a source`);
    assert.match(
      entry.source.url || "",
      /^https:\/\//,
      `${entry.id}: source.url must be an absolute https URL`
    );
    assert.match(
      entry.source.checkedOn || "",
      ISO_DATE,
      `${entry.id}: source.checkedOn must be a YYYY-MM-DD date`
    );
    assert.ok(
      (entry.source.evidence || "").length > 40,
      `${entry.id}: source.evidence must say what the URL actually shows`
    );
  }
});

test("no dataset is older than the publishing interval of its source", () => {
  const manifest = loadManifest();
  const now = nowMs();
  const failures = manifest.datasets.map((entry) => evaluate(entry, now)).filter((r) => !r.ok);

  assert.equal(
    failures.length,
    0,
    failures.length
      ? `data-freshness gate failed against ${isoDay(now)}:\n` +
        failures.map((r) => "  - " + failureText(r, now)).join("\n")
      : ""
  );
});

test("the gate fails on stale data, on a missing date, and on a future date", () => {
  /* A gate that has never failed is not a gate. These three assertions run
     the SAME comparison the gate above runs, against inputs that are
     deliberately wrong, so every CI run proves the failure path works
     rather than assuming it. */
  const manifest = loadManifest();
  const entry = manifest.datasets.find((e) => e.id === "cola-history");
  assert.ok(entry, "the manifest declares cola-history");

  /* 1. Stale: the real dataset, but a source that publishes every day. The
        newest data point is weeks old, so the interval is exceeded. */
  const stale = evaluate({ ...entry, intervalDays: 1, graceDays: 0 }, Date.now());
  assert.equal(stale.ok, false, "a one-day interval must fail against real data");
  assert.equal(stale.reason, "stale");
  assert.ok(stale.ageDays > 1, `expected an age above the interval, got ${stale.ageDays}`);

  /* 2. Missing date: the dataset points at a column that holds no date, so
        the gate cannot tell whether the data is stale. */
  const noDate = evaluate({ ...entry, dateColumns: ["a_column_that_does_not_exist"] }, Date.now());
  assert.equal(noDate.ok, false, "a dataset with no readable date must fail");
  assert.equal(noDate.reason, "no-date");

  /* 3. Future: the reference date sits before the data's own date. */
  const future = evaluate(entry, Date.parse("2020-01-01T00:00:00Z"));
  assert.equal(future.ok, false, "a data point dated in the future must fail");
  assert.equal(future.reason, "future");

  /* And the same dataset passes when the interval is the one its source
     actually publishes on. */
  const fresh = evaluate(entry, Date.now());
  assert.equal(fresh.ok, true, "cola-history must pass at its declared interval");
});

test("a newer source release the repo has not taken is recorded, not dropped", () => {
  const manifest = loadManifest();
  const known = manifest.datasets.filter((e) => e.knownNewerRelease);

  for (const entry of known) {
    const k = entry.knownNewerRelease;
    assert.match(k.url || "", /^https:\/\//, `${entry.id}: knownNewerRelease.url must be an absolute https URL`);
    assert.match(k.published || "", ISO_DATE, `${entry.id}: knownNewerRelease.published must be a YYYY-MM-DD date`);
    assert.match(k.checkedOn || "", ISO_DATE, `${entry.id}: knownNewerRelease.checkedOn must be a YYYY-MM-DD date`);
    assert.ok((k.status || "").length > 20, `${entry.id}: knownNewerRelease needs a status saying what was done about it`);
    console.log(
      `  ! ${entry.id}: the source has published ${k.releaseLabel} (${k.published}), newer than the ` +
        `release this repo holds. ${k.status}`
    );
  }

  /* The age gate cannot see this class of drift - it measures age against
     the source's publishing interval, not against the source's latest
     release. Say so out loud whenever it is true, so the gap is visible in
     the CI log and not only in a handoff document. */
  if (!known.length) {
    console.log("  (no source release is known to be newer than what the repo holds)");
  }
});
