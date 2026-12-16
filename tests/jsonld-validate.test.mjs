/**
 * JSON-LD structural validator — M1 AI-citation readiness.
 *
 * Dependency-free on purpose: the repos this runs in have no node_modules and
 * no lockfile to extend, so the validator carries its own rule table instead
 * of pulling a JSON-Schema engine. It checks what a schema validator would
 * catch for the types these sites actually emit:
 *
 *   - every block parses as JSON
 *   - @context is schema.org and @type is a type this validator knows
 *   - the required properties for that type are present and non-empty
 *   - dates are ISO 8601, URLs are absolute https
 *   - nested nodes (author, publisher, ListItem, Question/Answer) are validated
 *   - the homepage carries Organization + WebSite
 *   - every non-home page carries a BreadcrumbList whose positions run 1..n and
 *     whose final item is the page's own canonical URL
 *   - every page carries at least one page-fitting type
 *   - a visible last-verified date, where the page shows one, equals
 *     dateModified (the page is not required to show one by this gate)
 *
 * SCOPE: this validates structured data only. It does not judge prose.
 *
 * The last test in this file feeds the validator a deliberately broken page
 * and asserts that it reports problems, so a green run means the gate can
 * actually go red.
 */
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(HERE, '..');

/* ---- per-site configuration: these are the only lines a site edits ---- */
/* BenefitDial is a static-site generator: the pages live in src/pages/*.html
   and the validator has to read the BUILD OUTPUT (dist/), because that is what
   crawlers receive — the front-matter, tokens and JSON-LD only exist there. */
const PAGE_DIR = path.join(SITE_ROOT, 'dist');
const ORIGIN = 'https://benefitdial.com';
const HOME = 'index.html';
/* 404.html is excluded because it ships meta robots "noindex, follow" — it is
   deliberately not an indexable page, so it is not part of this gate. */
const EXCLUDE = new Set(['404.html']);
/* ---- end per-site configuration ---- */

/* The gate is only meaningful against a current build. If dist/ is missing or
   older than the sources, build it here (the same two steps `npm run build`
   runs: scripts/build.mjs, then scripts/legal-build.mjs --out dist for the
   legal pages) rather than silently validating stale bytes or failing with a
   bare ENOENT. A build failure fails the test loudly, with the build output. */
function ensureBuild() {
  const marker = path.join(PAGE_DIR, 'index.html');
  const sources = ['src', 'scripts', 'legal'];
  let newestSource = 0;
  for (const dir of sources) {
    const walk = (d) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, entry.name);
        if (entry.isDirectory()) walk(p);
        else newestSource = Math.max(newestSource, fs.statSync(p).mtimeMs);
      }
    };
    walk(path.join(SITE_ROOT, dir));
  }
  if (fs.existsSync(marker) && fs.statSync(marker).mtimeMs >= newestSource) return;
  const run = (args) =>
    execFileSync(process.execPath, args, { cwd: SITE_ROOT, stdio: 'inherit' });
  run([path.join(SITE_ROOT, 'scripts', 'build.mjs')]);
  run([path.join(SITE_ROOT, 'scripts', 'legal-build.mjs'), '--out', path.join(SITE_ROOT, 'dist')]);
}

before(() => {
  ensureBuild();
});

/** Types the task names as page-fitting, plus the two this site already uses. */
const PAGE_TYPES = ['Dataset', 'Article', 'HowTo', 'Recipe'];
const EXTRA_PAGE_TYPES = ['FAQPage', 'WebApplication'];

const REQUIRED = {
  Organization: ['name', 'url'],
  WebSite: ['name', 'url'],
  WebApplication: ['name', 'url', 'applicationCategory'],
  BreadcrumbList: ['itemListElement'],
  ListItem: ['position', 'name', 'item'],
  Article: ['headline', 'dateModified', 'author', 'publisher'],
  Dataset: ['name', 'description'],
  HowTo: ['name', 'step'],
  Recipe: ['name', 'recipeIngredient', 'recipeInstructions'],
  FAQPage: ['mainEntity'],
  Question: ['name', 'acceptedAnswer'],
  Answer: ['text'],
  Offer: ['price', 'priceCurrency'],
};

const DATE_PROPS = ['datePublished', 'dateModified', 'dateCreated', 'uploadDate'];
const URL_PROPS = ['url', 'item', 'mainEntityOfPage', 'sameAs', 'image', 'contentUrl'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;

const isNonEmpty = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

function validateNode(node, problems, where, isTop = false) {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) {
    problems.push(`${where}: node is not an object`);
    return;
  }
  if (isTop) {
    const ctx = node['@context'];
    if (typeof ctx !== 'string' || !/^https?:\/\/schema\.org\/?$/.test(ctx)) {
      problems.push(`${where}: @context must be https://schema.org (got ${JSON.stringify(ctx)})`);
    }
  }
  const type = node['@type'];
  if (!isNonEmpty(type)) {
    problems.push(`${where}: missing @type`);
    return;
  }
  const types = Array.isArray(type) ? type : [type];
  for (const t of types) {
    if (!REQUIRED[t]) {
      problems.push(`${where}: unknown @type ${JSON.stringify(t)}`);
      continue;
    }
    for (const prop of REQUIRED[t]) {
      if (!isNonEmpty(node[prop])) problems.push(`${where}: ${t} is missing required property "${prop}"`);
    }
  }
  for (const prop of DATE_PROPS) {
    if (node[prop] !== undefined && !ISO_DATE.test(String(node[prop]))) {
      problems.push(`${where}: ${prop} is not ISO 8601 (got ${JSON.stringify(node[prop])})`);
    }
  }
  for (const prop of URL_PROPS) {
    const v = node[prop];
    if (typeof v === 'string' && !/^https:\/\//.test(v)) {
      problems.push(`${where}: ${prop} must be an absolute https URL (got ${JSON.stringify(v)})`);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === '@context' || key === '@type') continue;
    const children = Array.isArray(value) ? value : [value];
    for (const child of children) {
      if (child && typeof child === 'object' && !Array.isArray(child)) {
        validateNode(child, problems, `${where} > ${key}`, false);
      }
    }
  }
}

function expectedUrl(rel) {
  if (rel === HOME) return `${ORIGIN}/`;
  return `${ORIGIN}/${rel.replace(/index\.html$/, '').replace(/\.html$/, '')}`;
}

export function validatePage(html, rel) {
  const problems = [];
  const head = html.split(/<body/i)[0] || html;
  const body = html.split(/<body/i).slice(1).join('<body') || html;

  const canonicals = [...head.matchAll(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/gi)].map((m) => m[1]);
  if (canonicals.length !== 1) problems.push(`canonical: expected exactly 1, found ${canonicals.length}`);
  const canonical = canonicals[0];
  if (canonical && !/^https:\/\//.test(canonical)) problems.push(`canonical: not an absolute https URL (${canonical})`);
  if (canonical && canonical !== expectedUrl(rel)) {
    problems.push(`canonical: ${canonical} does not match this page's own URL ${expectedUrl(rel)}`);
  }

  const nodes = [];
  let blockIndex = 0;
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed;
    try {
      parsed = JSON.parse(m[1]);
    } catch (err) {
      problems.push(`json-ld: block does not parse — ${String(err.message).slice(0, 100)}`);
      continue;
    }
    for (const root of Array.isArray(parsed) ? parsed : [parsed]) {
      const where = `json-ld[${blockIndex}]`;
      if (root && typeof root === 'object' && Array.isArray(root['@graph'])) {
        const ctx = root['@context'];
        if (typeof ctx !== 'string' || !/^https?:\/\/schema\.org\/?$/.test(ctx)) {
          problems.push(`${where}: @context must be https://schema.org (got ${JSON.stringify(ctx)})`);
        }
        root['@graph'].forEach((g, gi) => {
          nodes.push(g);
          validateNode(g, problems, `${where}@graph[${gi}]`, false);
        });
      } else {
        nodes.push(root);
        validateNode(root, problems, where, true);
      }
    }
    blockIndex++;
  }
  if (!nodes.length) problems.push('json-ld: page has no structured data');

  const types = nodes.map((n) => n['@type']).flat().filter(Boolean);

  const isHome = rel === HOME;
  if (isHome) {
    for (const t of ['Organization', 'WebSite']) {
      if (!types.includes(t)) problems.push(`json-ld: homepage is missing ${t}`);
    }
  } else {
    const bc = nodes.find((n) => n['@type'] === 'BreadcrumbList');
    if (!bc) {
      problems.push('json-ld: non-home page is missing BreadcrumbList');
    } else {
      const items = Array.isArray(bc.itemListElement) ? bc.itemListElement : [];
      items.forEach((it, idx) => {
        if (Number(it.position) !== idx + 1) {
          problems.push(`BreadcrumbList: position ${it.position} at index ${idx} (expected ${idx + 1})`);
        }
      });
      const last = items[items.length - 1];
      if (canonical && last && last.item && last.item !== canonical) {
        problems.push(`BreadcrumbList: final item ${last.item} does not match canonical ${canonical}`);
      }
    }
  }

  if (!types.some((t) => PAGE_TYPES.includes(t) || EXTRA_PAGE_TYPES.includes(t))) {
    problems.push(`json-ld: no page-fitting type (one of ${[...PAGE_TYPES, ...EXTRA_PAGE_TYPES].join(', ')})`);
  }

  // Visible last-verified date must agree with dateModified when both exist.
  const dateModified = nodes.map((n) => n.dateModified).filter(Boolean)[0];
  const visible = stripTags(body).match(
    /(?:last\s+(?:verified|updated|checked|reviewed)|as of|updated on|verified on|data as of)\s*[:\-–]?\s*(\d{4}-\d{2}-\d{2}|[A-Z][a-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Z][a-z]+\s+\d{4})/i,
  );
  if (visible) {
    const shown = normaliseDate(visible[1]);
    if (!dateModified) {
      problems.push(`date: page shows a last-verified date (${visible[1]}) but no JSON-LD dateModified`);
    } else if (shown && String(dateModified).slice(0, 10) !== shown) {
      problems.push(`date: visible last-verified ${visible[1]} (${shown}) != dateModified ${String(dateModified).slice(0, 10)}`);
    }
  }

  return problems;
}

function stripTags(s) {
  return s.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
}

function normaliseDate(raw) {
  if (ISO_DATE.test(raw)) return raw.slice(0, 10);
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function pageFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith('.html')) out.push(p);
    }
  };
  walk(PAGE_DIR);
  return out
    .map((f) => ({ abs: f, rel: path.relative(PAGE_DIR, f).split(path.sep).join('/') }))
    .filter((f) => !EXCLUDE.has(f.rel))
    .sort((a, b) => a.rel.localeCompare(b.rel));
}

test('every indexable page has valid JSON-LD', () => {
  const failures = [];
  for (const { abs, rel } of pageFiles()) {
    const problems = validatePage(fs.readFileSync(abs, 'utf8'), rel);
    if (problems.length) failures.push(`${rel}\n    - ${problems.join('\n    - ')}`);
  }
  assert.deepEqual(failures, [], `JSON-LD problems:\n  ${failures.join('\n  ')}`);
});

test('the validator rejects a broken page (gate can go red)', () => {
  const broken = `<html><head><link rel="canonical" href="/relative"></head><body>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"x","dateModified":"12 July 2026"}</script>
    <p>Last reviewed: 12 July 2026</p></body></html>`;
  const problems = validatePage(broken, 'broken/index.html');
  assert.ok(problems.length > 0, 'expected the validator to report problems on a broken page');
  assert.ok(problems.some((p) => p.includes('canonical')), 'expected a canonical problem');
  assert.ok(problems.some((p) => p.includes('dateModified')), 'expected a dateModified format problem');
  assert.ok(problems.some((p) => p.includes('BreadcrumbList')), 'expected a missing BreadcrumbList problem');
});

test('the validator understands @graph documents', () => {
  const graph = `<html><head><link rel="canonical" href="${ORIGIN}/ok/"></head><body>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
      {"@type":"Organization","name":"S","url":"${ORIGIN}/"},
      {"@type":"Article","headline":"Ok","dateModified":"2026-07-12","author":{"@type":"Organization","name":"S","url":"${ORIGIN}/"},"publisher":{"@type":"Organization","name":"S","url":"${ORIGIN}/"}},
      {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":"${ORIGIN}/"},{"@type":"ListItem","position":2,"name":"Ok","item":"${ORIGIN}/ok/"}]}
    ]}</script></body></html>`;
  assert.deepEqual(validatePage(graph, 'ok/index.html'), []);
});

test('the validator accepts a minimal correct page', () => {
  const good = `<html><head><link rel="canonical" href="${ORIGIN}/ok/"></head><body>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"Ok","dateModified":"2026-07-12","author":{"@type":"Organization","name":"S","url":"${ORIGIN}/"},"publisher":{"@type":"Organization","name":"S","url":"${ORIGIN}/"}}</script>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":"${ORIGIN}/"},{"@type":"ListItem","position":2,"name":"Ok","item":"${ORIGIN}/ok/"}]}</script>
    <p>Last reviewed: 12 July 2026</p></body></html>`;
  assert.deepEqual(validatePage(good, 'ok/index.html'), []);
});
