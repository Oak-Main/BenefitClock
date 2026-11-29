/* ==========================================================================
   check-nonrenewal-copy.mjs — the last step of `npm run build`.

   Fails the build when dist/ carries stale nonrenewal copy, when a nonrenewal
   FAQ's visible answer and its FAQPage JSON-LD disagree, or when the plan
   tool's terminating-plan row stops saying what the FAQs say. The rules live
   in scripts/lib/nonrenewal-copy.mjs.

   It is part of the build, not only of CI, on purpose: Cloudflare Pages' Git
   integration runs `npm run build` and nothing else, so on 2026-11-28 it
   published copy that test 126 had already failed in CI. A failed build here
   leaves production on its last good deployment, whichever path is deploying.

   Usage: node scripts/check-nonrenewal-copy.mjs [distDir]   (default: dist)
   ========================================================================== */
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditNonrenewalCopy } from "./lib/nonrenewal-copy.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, "dist");

const failures = auditNonrenewalCopy(dist);
if (failures.length) {
  console.error(`\nnonrenewal copy: ${failures.length} problem(s) in the built site — refusing to ship it.`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error("\nSee scripts/lib/nonrenewal-copy.mjs for the approved wording and its sources.\n");
  process.exit(1);
}
console.log("nonrenewal copy: built FAQs, JSON-LD, plan tool and the /medicare-plan-changes control agree; no stale phrasing.");
