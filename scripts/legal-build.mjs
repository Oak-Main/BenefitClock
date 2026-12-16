#!/usr/bin/env node
// legal-build.mjs — renders the site's missing legal pages from legal/templates and
// legal/legal.config.json, and FAILS CLOSED while any {{TOKEN}} in the config is
// unresolved, so nothing ships with a placeholder. Added 2026-11-09 (away run);
// owner review required before merge.
//
//   node scripts/legal-build.mjs --check-only        exit 1 if any token is unresolved
//   node scripts/legal-build.mjs --out dist          check, then write <out>/<page>/index.html
//                                                    for each page in config.pages that the
//                                                    site's own build did not already produce,
//                                                    and add the inline affiliate notice to
//                                                    pages that carry an affiliate link.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const args = process.argv.slice(2)
const checkOnly = args.includes('--check-only')
const outIdx = args.indexOf('--out')
const out = outIdx >= 0 ? path.resolve(root, args[outIdx + 1]) : null

const cfg = JSON.parse(readFileSync(path.join(root, 'legal/legal.config.json'), 'utf8'))
const TOKEN = /\{\{[A-Z_]+\}\}/
const unresolved = Object.entries(cfg).filter(([, v]) => typeof v === 'string' && TOKEN.test(v)).map(([k, v]) => `${k}=${v}`)
if (unresolved.length) {
  console.error(`legal-build: FAIL CLOSED — unresolved legal token(s): ${unresolved.join(', ')}`)
  console.error('legal-build: set them in legal/legal.config.json (owner decision) before this site can build.')
  process.exit(1)
}
console.log('legal-build: all legal tokens resolved')
if (checkOnly || !out) process.exit(0)

const fill = (s) => s
  .replace(/\{\{([A-Z_]+)\}\}/g, (_, k) => {
    const key = k.toLowerCase()
    if (key === 'analytics_list') return (cfg.analytics || []).map((a) => `<li>${a}</li>`).join('') || '<li>None</li>'
    if (key === 'amazon_sentence') return cfg.amazon ? '<p>As an Amazon Associate I earn from qualifying purchases.</p>' : ''
    const v = cfg[key]
    if (v === undefined) throw new Error(`legal-build: template token {{${k}}} has no config value`)
    return String(v)
  })
/* The legal pages are indexable pages like any other, so they carry the same
   machine-readable facts the site's own pages do: the Organization node, a
   page-fitting type, a breadcrumb trail, and the date the legal text last
   changed. The date comes from git, the same source scripts/build.mjs uses
   for the site's own pages, so it is never a hand-typed literal. */
function gitDate(file) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim()
    return /^\d{4}-\d{2}-\d{2}$/.test(out) ? out : null
  } catch {
    return null
  }
}
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&mdash;': '—', '&rsquo;': '’' }
/* Strip tags until none are left (a single pass can leave a tag behind, e.g.
   "<scr<b>ipt>"), then decode entities in one pass so nothing is unescaped twice. */
const stripTags = (s) => {
  let prev
  do { prev = s; s = s.replace(/<[^>]*>/g, '') } while (s !== prev)
  return s.replace(/[<>]/g, '')
}
const plainText = (s) => stripTags(s).replace(/&(?:amp|lt|gt|nbsp|mdash|rsquo);/g, (v) => ENTITIES[v]).trim()
/* JSON-LD sits inside a <script> element, so "<" must never appear raw in it. */
const ldJson = (v) => JSON.stringify(v, null, 2).replace(/</g, '\\u003c')
const shell = (title, body, page) => {
  const site = cfg.site_url.replace(/\/$/, '')
  const canonical = `${site}/${cfg.slugs[title]}/`
  const h1 = plainText((body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || title)
  const modified = gitDate(path.join(root, 'legal/templates', `${page}.html`))
  const org = { '@type': 'Organization', '@id': `${site}/#org`, name: cfg.site_name, url: `${site}/` }
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      org,
      {
        '@type': 'Article',
        headline: h1,
        name: h1,
        datePublished: modified,
        dateModified: modified,
        author: org,
        publisher: org,
        mainEntityOfPage: canonical,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${site}/` },
          { '@type': 'ListItem', position: 2, name: title, item: canonical },
        ],
      },
    ],
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="index, follow, max-image-preview:large">
<title>${title} - ${cfg.site_name}</title>
<link rel="canonical" href="${canonical}">
<script type="application/ld+json">
${ldJson(ld)}
</script>
</head>
<body>
<main style="max-width:44rem;margin:3rem auto;padding:0 1rem;font-family:system-ui,sans-serif;line-height:1.6">
<p><a href="/">${cfg.site_name}</a></p>
${body}
</main>
</body>
</html>
`
}
/* The legal page is indexable, so the sitemap has to list it like every other
   indexable page — with a TRUE lastmod, taken from the legal template's own
   last change in git. build.mjs writes the rest of the sitemap. */
function addToSitemap(slug, modified) {
  const sitemapPath = path.join(out, 'sitemap.xml')
  if (!existsSync(sitemapPath)) { console.log('legal-build: no sitemap.xml to update'); return }
  const loc = `${cfg.site_url.replace(/\/$/, '')}/${slug}/`
  let xml = readFileSync(sitemapPath, 'utf8')
  if (xml.includes(`<loc>${loc}</loc>`)) { console.log(`legal-build: ${slug} already in sitemap.xml`); return }
  const entry = `  <url><loc>${loc}</loc><changefreq>yearly</changefreq><priority>0.3</priority>${modified ? `<lastmod>${modified}</lastmod>` : ''}</url>`
  xml = xml.replace('</urlset>', `${entry}\n</urlset>`)
  writeFileSync(sitemapPath, xml, 'utf8')
  console.log(`legal-build: added ${loc} to sitemap.xml`)
}
const titles = { privacy: 'Privacy Policy', terms: 'Terms of Use', 'affiliate-disclosure': 'Affiliate Disclosure' }
cfg.slugs = Object.fromEntries(Object.entries(titles).map(([k, t]) => [t, k]))
for (const page of cfg.pages) {
  const dest = path.join(out, page, 'index.html')
  if (existsSync(dest) || existsSync(path.join(out, `${page}.html`))) { console.log(`legal-build: ${page} already built by the site; left alone`); continue }
  const tpl = readFileSync(path.join(root, 'legal/templates', `${page}.html`), 'utf8')
  mkdirSync(path.dirname(dest), { recursive: true })
  writeFileSync(dest, shell(titles[page], fill(tpl), page), 'utf8')
  addToSitemap(page, gitDate(path.join(root, 'legal/templates', `${page}.html`)))
  console.log(`legal-build: wrote ${path.relative(root, dest)}`)
}

// Inline notice: only on pages that actually carry an affiliate link.
const AFF = /<a\b[^>]*(rel="[^"]*\bsponsored\b[^"]*"|href="[^"]*(amazon\.[a-z.]+\/[^"]*[?&]tag=|\/go\/)[^"]*")/i
const NOTICE = `<p class="affiliate-disclosure-inline" style="font-size:.9em;opacity:.85">This page contains affiliate links. ${cfg.site_name} may earn a commission if you buy through them, at no extra cost to you. <a href="${cfg.disclosure_url}">Affiliate disclosure</a>.</p>`
let tagged = 0
const walk = (d) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.html')) {
  let h = readFileSync(p, 'utf8')
  if (!AFF.test(h) || h.includes('affiliate-disclosure-inline')) continue
  const m = h.match(/<main\b[^>]*>/i) || h.match(/<body\b[^>]*>/i)
  if (!m) continue
  h = h.replace(m[0], m[0] + NOTICE); writeFileSync(p, h, 'utf8'); tagged++ } } }
walk(out)
console.log(`legal-build: inline affiliate notice added to ${tagged} page(s) with affiliate links`)
