/* Nonrenewal copy: the stale-copy guard (scripts/lib/nonrenewal-copy.mjs) and
   the source pages it protects. Test 126 in plandiff.test.mjs stays as it is;
   these add what it cannot see: the BUILT output (the guard runs at the end of
   `npm run build` and in verify-build-output.mjs), phrasings its regex misses,
   visible-FAQ / JSON-LD parity, and the plan tool agreeing with the FAQs.

   The file name sorts after plandiff.test.mjs so test 126 keeps its number
   in the TAP output.

   Background: #41 was branched before #43 and merged after it without a
   conflict, which put the blanket drug-coverage sentences back on two pages
   and in the tool. CI failed, but Cloudflare's Git integration (build only, no
   tests) published them anyway. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { toRows, deriveAep } from "../scripts/build-aep-data.mjs";
import {
  STALE, REQUIRED, findStale, stripTags, textOf, faqAnswers, checkFaqAnswer,
  toolTerminationText, checkToolText, phaseDays, auditNonrenewalCopy,
} from "../scripts/lib/nonrenewal-copy.mjs";
import { nonrenewalNextStep } from "../src/assets/js/lib/plandiff-core.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => readFileSync(join(ROOT, p), "utf8");

/* Real dates from aep.csv, so the dated sentences are checked as they build. */
const aep = deriveAep(toRows(src("src/data/aep.csv")));
const TOKENS = {
  AEP_WINDOW_RANGE: aep.windowRange,
  AEP_WINDOW_END: aep.windowEndLabel,
  AEP_NONRENEWAL_SEP_START: aep.nonrenewalSepStartLabel,
  AEP_COVERAGE_YEAR: String(aep.coverageYear),
  AEP_MA_OEP_RANGE_LONG: aep.maOepRangeLong,
  AEP_NONRENEWAL_NEXT_STEP: nonrenewalNextStep(aep, "2026-12-24"),
};
const substitute = (s) => s.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (m, k) => (k in TOKENS ? TOKENS[k] : m));

/* One FAQ's visible answer and its JSON-LD answer, read from the SOURCE page
   (the JSON-LD block also holds COLA status blocks, so it is not parsed whole). */
function sourceFaq(page, question) {
  const html = src(page);
  const esc = question.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const vis = html.match(new RegExp(`<summary>${esc}</summary>\\s*<div class="faq__body">([\\s\\S]*?)</div>`));
  const ld = html.match(new RegExp(`"name": "${esc}", "acceptedAnswer": \\{ "@type": "Answer", "text": "([\\s\\S]*?)" \\} \\}`));
  return { visible: vis && textOf(substitute(vis[1])), structured: ld && textOf(substitute(ld[1])) };
}

const FAQS = [
  ["src/pages/key-dates.html", "What if I miss the Annual Enrollment Period?"],
  ["src/pages/guide-aep-checklist.html", "Do I have to do something during AEP every year?"],
];

/* ---- the guard ---------------------------------------------------------- */

test("the guard flags every nonrenewal phrasing that has shipped before", () => {
  const shipped = {
    "loses-drug-coverage": [
      "If you have a stand-alone Part D plan, you'll lose drug coverage.",          // #40, #41
      "and if you're in a Medicare drug plan, you'll lose that drug coverage when the plan ends", // #36
      "you may be moved back to Original Medicare and <em>lose</em> drug coverage.", // split by markup
    ],
    "no-drug-coverage-unless": ["and you'll have no drug coverage unless you also join a Part D plan."],
    "pr41-ma-members-return": ["Medicare Advantage members return to Original Medicare, and"],
    "pr41-stand-alone-part-d": ["If you have a stand-alone Part D plan, you are"],
    "pre43-moved-back": ["If your plan is being terminated, you may be moved back to Original Medicare."],
    "pre37-risk-being-moved": ["You'll need to choose a new plan during Open Enrollment or risk being moved to Original Medicare."],
  };
  assert.deepEqual(Object.keys(shipped).sort(), STALE.map((s) => s.id).sort(), "every STALE rule has a shipped example");
  for (const [id, samples] of Object.entries(shipped)) {
    for (const s of samples) {
      const asPage = `<p>${s}</p>`;
      const asJsonLd = `<script type="application/ld+json">{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Q","acceptedAnswer":{"@type":"Answer","text":"${stripTags(s)}"}}]}</script>`;
      const asJs = "const m = `" + s + "`;";
      assert.ok(findStale(asPage, "html").some((h) => h.id === id), `page copy not flagged as ${id}: ${s}`);
      assert.ok(findStale(asJsonLd, "html").some((h) => h.id === id), `JSON-LD not flagged as ${id}: ${s}`);
      assert.ok(findStale(asJs, "js").some((h) => h.id === id), `runtime string not flagged as ${id}: ${s}`);
    }
  }
});

test("the guard ignores the explanation in code and HTML comments", () => {
  // plandiff-core.js documents WHY it says nothing about drug coverage.
  const core = src("src/assets/js/lib/plandiff-core.js");
  assert.match(core, /you lose drug coverage/, "fixture: the doc comment still quotes the old claim");
  assert.deepEqual(findStale(core, "js"), []);
  assert.deepEqual(findStale(`<!-- never say "you'll lose drug coverage" --><p>Fine.</p>`, "html"), []);
});

test("stripTags removes markup but leaves comparisons in code alone", () => {
  assert.equal(stripTags('Medicare may <em>reassign</em> you; see <a href="/x">the notice</a>.'), "Medicare may reassign you; see the notice.");
  assert.equal(stripTags("for (let i = 0; i < n; i++) {}"), "for (let i = 0; i < n; i++) {}");
  assert.equal(stripTags("<!-- note --><p>Text</p>"), "Text");
  assert.equal(stripTags("an unclosed <b"), "an unclosed <b");
});

test("the guard passes the approved wording", () => {
  for (const s of [REQUIRED.maDefault, REQUIRED.maDefaultScoped, REQUIRED.extraHelp, REQUIRED.consolidation]) {
    assert.deepEqual(findStale(`<p>${s}</p>`, "html"), [], s);
  }
});

/* ---- the source pages --------------------------------------------------- */

for (const [page, question] of FAQS) {
  test(`${page}: the visible FAQ and its JSON-LD say the same nonrenewal answer`, () => {
    const { visible, structured } = sourceFaq(page, question);
    assert.ok(visible, "visible FAQ answer not found");
    assert.ok(structured, "JSON-LD answer not found");
    assert.equal(structured, visible);
    assert.deepEqual(checkFaqAnswer(visible), []);
  });
}

test("the FAQs name the ordinary deadline and the separate nonrenewal window, with real dates", () => {
  for (const [page, question] of FAQS) {
    const { visible } = sourceFaq(page, question);
    assert.ok(visible.includes(`Special Enrollment Period from ${aep.nonrenewalSepStartLabel} through the last day in February`), page);
    assert.ok(visible.includes(`That window is separate from Open Enrollment, which ends ${aep.windowEndLabel}.`), page);
    assert.doesNotMatch(visible, /\bwill (?:get|have|keep) (?:drug|prescription) coverage\b/i, `${page} promises coverage`);
  }
});

test("the plan tool's terminating-plan copy is right on every side of each deadline", () => {
  for (const [phase, day] of Object.entries(phaseDays(aep))) {
    assert.deepEqual(checkToolText(toolTerminationText(aep, day), phase), [], day);
  }
  // Same Extra Help sentence, word for word, in the tool and in both FAQs.
  for (const [page, question] of FAQS) assert.ok(sourceFaq(page, question).visible.includes(REQUIRED.extraHelp), page);
});

test("the /medicare-plan-changes control keeps the approved Terminating copy", () => {
  const html = src("src/pages/medicare-plan-changes.html");
  const li = [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => textOf(substitute(m[1]))).find((t) => t.startsWith("Terminating"));
  assert.ok(li, "Terminating bullet not found");
  assert.ok(li.includes(REQUIRED.maDefault));
  assert.ok(li.includes(`Special Enrollment Period from ${aep.nonrenewalSepStartLabel} through the last day in February`));
  assert.ok(li.includes("Join by December 31 to have your new coverage start January 1."));
  assert.doesNotMatch(li, /during Open Enrollment, which ends/, "a closed window must not be offered");
  assert.deepEqual(findStale(li, "html"), []);
});

/* ---- the built-output audit, end to end on a throwaway dist/ ------------- */

function fakeDist({ faqAnswer, ldAnswer = faqAnswer, toolLine, controlLine, core = src("src/assets/js/lib/plandiff-core.js") }) {
  const dir = mkdtempSync(join(tmpdir(), "nonrenewal-dist-"));
  const page = (q) =>
    `<details class="faq"><summary>${q}</summary><div class="faq__body"><p>${faqAnswer}</p></div></details>` +
    `<script type="application/ld+json">${JSON.stringify({ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: ldAnswer } }] })}</script>`;
  mkdirSync(join(dir, "guides"), { recursive: true });
  mkdirSync(join(dir, "assets", "js"), { recursive: true });
  writeFileSync(join(dir, "key-dates.html"), page("What if I miss the Annual Enrollment Period?"));
  writeFileSync(join(dir, "guides", "aep-checklist.html"), page("Do I have to do something during AEP every year?"));
  writeFileSync(join(dir, "medicare-plan-changes.html"), `<ul><li>${controlLine}</li></ul>`);
  writeFileSync(join(dir, "assets", "js", "plan-diff.js"), "const m = `" + toolLine + "`;\n");
  mkdirSync(join(dir, "assets", "js", "lib"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "assets", "js", "lib", "plandiff-core.js"), core);
  writeFileSync(join(dir, "data", "aep.json"), JSON.stringify(aep));
  return dir;
}

const GOOD_FAQ = `Medicare gives you a Special Enrollment Period from December 8 through the last day in February to switch to another plan. ` +
  `That window is separate from Open Enrollment, which ends December 7. ${REQUIRED.maDefaultScoped} ${REQUIRED.extraHelp} ${REQUIRED.consolidation}`;
const GOOD_TOOL = `${REQUIRED.maDefault} ${REQUIRED.extraHelp}`;
const GOOD_CONTROL = `Terminating — Medicare also gives you a Special Enrollment Period from December 8 through the last day in February to switch to another plan. ${REQUIRED.maDefault}`;

test("auditNonrenewalCopy passes a built site with the approved copy", () => {
  const dir = fakeDist({ faqAnswer: GOOD_FAQ, toolLine: GOOD_TOOL, controlLine: GOOD_CONTROL });
  try { assert.deepEqual(auditNonrenewalCopy(dir), []); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("auditNonrenewalCopy fails a built site carrying the #41 copy, a JSON-LD drift, or a stale tool row", () => {
  const pr41 = "If you don't pick a new plan before your current one ends, Medicare Advantage members return to Original Medicare, and you'll have no drug coverage unless you also join a Part D plan. If you have a stand-alone Part D plan, you'll lose drug coverage.";
  const cases = [
    [{ faqAnswer: `${GOOD_FAQ} ${pr41}`, toolLine: GOOD_TOOL, controlLine: GOOD_CONTROL }, /stale nonrenewal copy/],
    [{ faqAnswer: GOOD_FAQ, ldAnswer: GOOD_FAQ.replace(REQUIRED.extraHelp, ""), toolLine: GOOD_TOOL, controlLine: GOOD_CONTROL }, /disagree/],
    [{ faqAnswer: GOOD_FAQ, toolLine: pr41, controlLine: GOOD_CONTROL }, /plan-diff\.js: stale/],
    [{ faqAnswer: GOOD_FAQ, toolLine: GOOD_TOOL, controlLine: GOOD_CONTROL, core: "export {};" }, /differs from the source/],
    [{ faqAnswer: GOOD_FAQ, toolLine: GOOD_TOOL, controlLine: "Terminating — the plan won't be offered next year." }, /control|Terminating bullet/],
  ];
  for (const [opts, expected] of cases) {
    const dir = fakeDist(opts);
    try {
      const failures = auditNonrenewalCopy(dir);
      assert.ok(failures.some((f) => expected.test(f)), `expected ${expected} in:\n${failures.join("\n")}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test("/guides/medicare-aep-2026: the do-nothing FAQ scopes the MA default and carries the Extra Help exception, visible = JSON-LD", () => {
  const { visible, structured } = sourceFaq("src/pages/guide-aep.html", "What happens if I do nothing during Open Enrollment?");
  assert.ok(visible && structured, "FAQ not found");
  assert.equal(structured, visible);
  assert.ok(visible.includes(REQUIRED.maDefaultScoped));
  assert.ok(visible.includes(REQUIRED.extraHelp));
  assert.deepEqual(findStale(visible, "html"), []);
});
