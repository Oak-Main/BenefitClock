#!/usr/bin/env node
/* Guard and verify the Markdown mirrors that a deploy writes to AEO_MD_KV.
 *
 *   node scripts/md-mirrors-kv.mjs check  <hostname> <kv_upload.json>
 *   node scripts/md-mirrors-kv.mjs verify <hostname> <kv_upload.json>
 *
 * The namespace is shared by about 70 hostnames, so `check` refuses a bundle
 * with any key outside <hostname>/. `verify` fetches every key as
 * https://<key> and exits 1 if a live response still differs from the bundle
 * after three minutes (KV is eventually consistent).
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function checkBundle(entries, host) {
  if (!Array.isArray(entries) || !entries.length) throw new Error("Refusing KV bundle: it has no entries");
  const foreign = entries.filter((e) => typeof e?.key !== "string" || !e.key.startsWith(`${host}/`));
  if (foreign.length) {
    throw new Error(`Refusing KV bundle: ${foreign.length} of ${entries.length} keys are outside ${host}/ (first: ${foreign[0]?.key})`);
  }
  const empty = entries.filter((e) => typeof e.value !== "string" || !e.value.trim());
  if (empty.length) throw new Error(`Refusing KV bundle: ${empty[0].key} has no content`);
}

export async function findStale(entries, fetchImpl = fetch) {
  const results = await Promise.all(entries.map(async ({ key, value }) => {
    try {
      const res = await fetchImpl(`https://${key}`, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
      const body = await res.text();
      if (res.status !== 200) return `${key} (HTTP ${res.status})`;
      return body === value ? null : `${key} (old text)`;
    } catch (err) {
      return `${key} (${err.message})`;
    }
  }));
  return results.filter(Boolean);
}

export async function verifyLive(entries, { attempts = 12, delayMs = 15_000, fetchImpl = fetch, log = console.log } = {}) {
  let stale = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    stale = await findStale(entries, fetchImpl);
    if (!stale.length) return [];
    log(`attempt ${attempt}: ${stale.length} not current yet: ${stale.join(", ")}`);
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return stale;
}

async function main([command, host, bundlePath]) {
  if (!["check", "verify"].includes(command) || !host || !bundlePath) {
    throw new Error("Usage: md-mirrors-kv.mjs <check|verify> <hostname> <kv_upload.json>");
  }
  const entries = JSON.parse(readFileSync(bundlePath, "utf8"));
  checkBundle(entries, host);
  if (command === "check") {
    console.log(`${entries.length} KV entries, all under ${host}/`);
    return;
  }
  const stale = await verifyLive(entries);
  if (stale.length) throw new Error(`Live Markdown differs from this build: ${stale.join(", ")}`);
  console.log(`All ${entries.length} live mirrors match this build`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`::error::${err.message}`);
    process.exit(1);
  });
}
