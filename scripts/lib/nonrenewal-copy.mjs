/* ==========================================================================
   nonrenewal-copy.mjs — what the site may and must say about a Medicare plan
   that is not renewing, checked against the BUILT output.

   Why the built output: on 2026-11-28 #41 (branched before #43) merged after
   #43 without a conflict and put the blanket "you'll lose drug coverage"
   sentences back into /key-dates, /guides/aep-checklist and the plan tool.
   Test 126 caught it in CI, but Cloudflare Pages' own Git integration runs
   only `npm run build`, never the tests, and it published the bad copy to the
   apex anyway. This guard runs as the last step of `npm run build` (so either
   deploy path refuses to ship stale copy) and again in verify-build-output.mjs.

   Sources for the approved wording:
   - Medicare.gov, Special Enrollment Periods: "My Medicare Advantage Plan,
     Medicare drug plan, or Medicare Cost Plan's contract with Medicare isn't
     renewed" -> between December 8 and the last day in February; "You'll be
     enrolled in Original Medicare if you don't join another Medicare
     Advantage Plan before your current plan ends."
   - Medicare.gov, Reassignment Notice - Plan Termination: Extra Help members
     whose drug plan is leaving are reassigned to a new drug plan unless they
     join one on their own.
   - CMS CY 2027 MA & Part D Enrollment and Disenrollment Guidance §30.6.10
     (the nonrenewal SEP; consolidations are not nonrenewals) and §40.1.9
     (LIS reassignment from non-renewing MA plans and PDPs).

   Limits, on purpose:
   - STALE has the same reach as test 126 (tests/plandiff.test.mjs) plus the
     phrasings listed below. It ignores context, so copy that legitimately
     needs "lose drug coverage" (for example, losing employer drug coverage,
     which is a real SEP) fails the build. Change test 126 and STALE together,
     in one reviewed PR. A failure blocks every deploy path; it never ships.
   - It does not catch every rewording ("losing drug coverage", "no Part D
     coverage", a phrase split across JS string concatenation). The REQUIRED
     sentences are what pin the three guarded surfaces to the approved copy.
   - The FAQ questions are found by exact text. Renaming one fails the build
     with a clear "not found" message rather than skipping the check. The
     tool's copy is dated, so it is checked by running it for each phase.
   - The tool's Original Medicare sentence is unscoped because the dataset is
     Medicare Advantage only (owner decision, 2026-10-29). If stand-alone PDP
     rows are ever added, scope it like the FAQs.
   ========================================================================== */
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { nonrenewalNextStep, nonrenewalDefault } from "../../src/assets/js/lib/plandiff-core.js";

const CORE_SOURCE = fileURLToPath(new URL("../../src/assets/js/lib/plandiff-core.js", import.meta.url));

/* Phrasings that must never reach a reader again. Each one shipped at some
   point (#36, pre-#37, #40, #41) and each is wrong for Extra Help enrollees,
   whom CMS reassigns, or for stand-alone drug-plan members. */
export const STALE = [
  { id: "loses-drug-coverage", re: /\blose (?:your |that |all )?(?:drug|prescription|Part D) coverage\b/i },
  { id: "no-drug-coverage-unless", re: /\bno drug coverage unless\b/i },
  { id: "pr41-ma-members-return", re: /Medicare Advantage members return to Original Medicare/i },
  { id: "pr41-stand-alone-part-d", re: /If you have a stand-alone Part D plan/i },
  { id: "pre43-moved-back", re: /may be moved back to Original Medicare/i },
  { id: "pre37-risk-being-moved", re: /risk being moved to Original Medicare/i },
];

/* The sentences every nonrenewal surface carries. */
export const REQUIRED = {
  // Medicare.gov's own sentence (the approved #37/#43 wording). The tool and
  // /medicare-plan-changes list Medicare Advantage plans only, so it applies
  // there as written.
  maDefault: "You'll be enrolled in Original Medicare if you don't join another Medicare Advantage Plan before your current plan ends.",
  // The same default, scoped for pages that also speak to drug-plan and Cost
  // plan members.
  maDefaultScoped: "If you're in a Medicare Advantage Plan, you'll be enrolled in Original Medicare if you don't join another Medicare Advantage Plan before your current plan ends.",
  // The Extra Help exception. "May", and no promise of coverage.
  extraHelp: "If you get Extra Help, Medicare may reassign you to a new Medicare drug plan and sends a reassignment notice if it does; you can still choose a plan yourself.",
  // The ordinary deadline, kept apart from the nonrenewal SEP.
  separate: /That window is separate from Open Enrollment, which ends [A-Z][a-z]+ \d{1,2}\./,
  sep: /Special Enrollment Period from [A-Z][a-z]+ \d{1,2} through the last day in February/,
  consolidation: "A plan that's being combined (consolidated) with another plan isn't a nonrenewal, so this Special Enrollment Period doesn't apply.",
};

/* The FAQ entries that explain a nonrenewal, by built page. */
export const FAQS = [
  { page: "key-dates.html", question: "What if I miss the Annual Enrollment Period?" },
  { page: "guides/aep-checklist.html", question: "Do I have to do something during AEP every year?" },
];

const ENTITIES = { "&nbsp;": " ", "&amp;": "&", "&mdash;": "—", "&ndash;": "–", "&rsquo;": "'", "&#39;": "'", "&quot;": '"', "&lt;": "<", "&gt;": ">" };

/* Markup removed by scanning for "<" + a tag-start character up to the next
   ">". This is a comparison aid, never an HTML sanitizer: nothing it returns
   is rendered. A scanner rather than a regex replace keeps code scanning from
   reading it as one, and leaves comparisons such as "i < n" in code alone. */
export function stripTags(input) {
  const s = String(input);
  let out = "";
  for (let i = 0; i < s.length; ) {
    if (s[i] === "<" && /[A-Za-z/!]/.test(s[i + 1] || "")) {
      const end = s.indexOf(">", i + 1);
      if (end === -1) { out += s.slice(i); break; }
      i = end + 1;
      continue;
    }
    out += s[i];
    i += 1;
  }
  return out;
}

/* Text a reader sees: tags removed, a few entities decoded, curly apostrophes
   straightened, whitespace collapsed. A comparison aid, not a sanitizer. */
export function textOf(html) {
  return stripTags(html)
    .replace(/&(?:nbsp|amp|mdash|ndash|rsquo|quot|lt|gt|#39);/g, (e) => ENTITIES[e])
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export const stripHtmlComments = (html) => String(html).replace(/<!--[\s\S]*?-->/g, " ");

/* Block comments and whole-line // comments. A trailing // comment after code
   is kept on purpose: a false positive fails closed, a false negative ships. */
export const stripJsComments = (js) =>
  String(js).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^[ \t]*\/\/.*$/gm, " ");

/**
 * Stale phrasings in one file's content.
 * @param {string} content
 * @param {"html"|"js"} kind
 * @returns {{id: string, excerpt: string}[]}
 */
export function findStale(content, kind) {
  const raw = kind === "js" ? stripJsComments(content) : stripHtmlComments(content);
  // Raw (JSON-LD, attributes, script strings) and tag-stripped (a phrase split
  // by inline markup such as <em>lose</em> drug coverage).
  const views = kind === "js" ? [raw, textOf(raw)] : [raw, textOf(raw)];
  const hits = [];
  for (const { id, re } of STALE) {
    for (const view of views) {
      const m = view.match(re);
      if (m) {
        const at = m.index ?? 0;
        hits.push({ id, excerpt: view.slice(Math.max(0, at - 80), at + m[0].length + 40).replace(/\s+/g, " ").trim() });
        break;
      }
    }
  }
  return hits;
}

/* The FAQPage JSON-LD of a page, parsed, or null. */
export function faqPage(html) {
  for (const m of String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && parsed["@type"] === "FAQPage") return parsed;
    } catch {
      /* not this block; verify-build-output.mjs reports JSON-LD that fails to parse */
    }
  }
  return null;
}

/* The visible answer and the JSON-LD answer for one FAQ question. */
export function faqAnswers(html, question) {
  let visible = null;
  for (const m of String(html).matchAll(/<details class="faq">([\s\S]*?)<\/details>/g)) {
    const summary = m[1].match(/<summary>([\s\S]*?)<\/summary>/);
    if (summary && textOf(summary[1]) === question) {
      const body = m[1].match(/<div class="faq__body">([\s\S]*?)<\/div>/);
      visible = body ? textOf(body[1]) : null;
      break;
    }
  }
  const page = faqPage(html);
  const entry = page && (page.mainEntity || []).find((q) => q && q.name === question);
  const structured = entry && entry.acceptedAnswer ? textOf(entry.acceptedAnswer.text) : null;
  return { visible, structured };
}

/* What one nonrenewal FAQ answer must and must not say. */
export function checkFaqAnswer(text) {
  const problems = [];
  if (!text) return ["answer not found"];
  for (const key of ["maDefaultScoped", "extraHelp", "consolidation"]) {
    if (!text.includes(REQUIRED[key])) problems.push(`missing the ${key} sentence`);
  }
  if (!REQUIRED.sep.test(text)) problems.push("missing the dated nonrenewal Special Enrollment Period");
  if (!REQUIRED.separate.test(text)) problems.push("missing the Open Enrollment deadline kept apart from the Special Enrollment Period");
  for (const { id, re } of STALE) if (re.test(text)) problems.push(`stale phrasing: ${id}`);
  return problems;
}

/* Days that exercise every phase of the season's nonrenewal copy. */
export function phaseDays(aep) {
  const y = Number(aep.maOepStart.slice(0, 4));
  return {
    "fall-open": aep.windowEnd,
    "before-coverage": `${y - 1}-12-31`,
    "after-coverage": `${y}-02-28`,
    closed: `${y}-03-01`,
  };
}

/* What the plan tool tells a member of a non-renewing plan on a given day. */
export const toolTerminationText = (aep, today) => `${nonrenewalNextStep(aep, today)} ${nonrenewalDefault(aep, today)}`;

/* An open window comes first; a closed one is never offered. */
export function checkToolText(text, phase) {
  const problems = [];
  if (!text.includes(REQUIRED.extraHelp)) problems.push("missing the extraHelp sentence");
  if (!REQUIRED.sep.test(text)) problems.push("missing the nonrenewal Special Enrollment Period");
  const planStillRunning = phase === "fall-open" || phase === "before-coverage";
  if (planStillRunning !== text.includes(REQUIRED.maDefault)) problems.push("the maDefault sentence belongs only before the plan ends");
  if ((phase === "fall-open") !== /during Open Enrollment, which ends/.test(text)) problems.push("fall Open Enrollment must be offered only while it is open");
  if ((phase === "before-coverage") !== /Join by December 31/.test(text)) problems.push("the December 31 date belongs only before coverage ends");
  if ((phase === "closed") !== /has closed/.test(text)) problems.push("a closed Special Enrollment Period must be called closed");
  for (const { id, re } of STALE) if (re.test(text)) problems.push(`stale phrasing: ${id}`);
  return problems;
}

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

/**
 * Audit a built site. Returns a list of human-readable failures (empty = pass).
 * @param {string} dist  path to the built site
 */
export function auditNonrenewalCopy(dist) {
  const failures = [];
  const read = (p) => readFileSync(p, "utf8");
  if (!existsSync(dist) || !statSync(dist).isDirectory()) return [`${dist} does not exist — build first`];

  // 1. No stale phrasing anywhere a reader or a crawler can see it.
  const files = walk(dist).filter((f) => f.endsWith(".html") || f.endsWith(".js"));
  for (const f of files) {
    for (const hit of findStale(read(f), f.endsWith(".js") ? "js" : "html")) {
      failures.push(`${relative(dist, f)}: stale nonrenewal copy (${hit.id}): "${hit.excerpt}"`);
    }
  }

  // 2. Each nonrenewal FAQ: visible answer and JSON-LD answer agree, and say
  //    everything required.
  for (const { page, question } of FAQS) {
    const p = join(dist, page);
    if (!existsSync(p)) { failures.push(`${page}: missing from the build`); continue; }
    const { visible, structured } = faqAnswers(read(p), question);
    if (!visible) failures.push(`${page}: visible FAQ "${question}" not found`);
    if (!structured) failures.push(`${page}: FAQPage JSON-LD entry "${question}" not found`);
    if (visible && structured && visible !== structured) {
      failures.push(`${page}: visible FAQ and JSON-LD disagree for "${question}"`);
    }
    for (const prob of checkFaqAnswer(visible)) failures.push(`${page}: visible "${question}": ${prob}`);
    for (const prob of checkFaqAnswer(structured)) failures.push(`${page}: JSON-LD "${question}": ${prob}`);
  }

  // 3. The plan tool ships the copy checked here, and it is right on every
  //    side of each deadline.
  const corePath = join(dist, "assets", "js", "lib", "plandiff-core.js");
  const aepPath = join(dist, "data", "aep.json");
  if (!existsSync(corePath)) failures.push("assets/js/lib/plandiff-core.js: missing from the build");
  else if (read(corePath) !== read(CORE_SOURCE)) failures.push("assets/js/lib/plandiff-core.js: differs from the source this guard checks");
  if (!existsSync(aepPath)) failures.push("data/aep.json: missing from the build");
  else {
    const aep = JSON.parse(read(aepPath));
    for (const [phase, day] of Object.entries(phaseDays(aep))) {
      for (const prob of checkToolText(toolTerminationText(aep, day), phase)) failures.push(`plan tool on ${day}: ${prob}`);
    }
  }

  // 4. The control: /medicare-plan-changes keeps the approved Terminating copy.
  const ctl = join(dist, "medicare-plan-changes.html");
  if (!existsSync(ctl)) failures.push("medicare-plan-changes.html: missing from the build");
  else {
    const li = [...read(ctl).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => textOf(m[1])).find((t) => t.startsWith("Terminating"));
    if (!li) failures.push("medicare-plan-changes.html: Terminating bullet not found");
    else {
      if (!li.includes(REQUIRED.maDefault)) failures.push("medicare-plan-changes.html: Terminating bullet lost the approved Original Medicare sentence");
      if (!REQUIRED.sep.test(li)) failures.push("medicare-plan-changes.html: Terminating bullet lost the nonrenewal Special Enrollment Period");
    }
  }
  return failures;
}
