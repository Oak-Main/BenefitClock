import assert from "node:assert/strict";
import test from "node:test";
import { checkBundle, findStale, verifyLive } from "../scripts/md-mirrors-kv.mjs";

const HOST = "benefitdial.com";
const good = [{ key: "benefitdial.com/key-dates.md", value: "# Key dates\n" }, { key: "benefitdial.com/llms.txt", value: "# BenefitDial\n" }];
const live = (pages) => async (url) => {
  const body = pages[url.replace("https://", "")];
  return new Response(body ?? "", { status: body === undefined ? 404 : 200 });
};
const current = { "benefitdial.com/key-dates.md": "# Key dates\n", "benefitdial.com/llms.txt": "# BenefitDial\n" };

test("a bundle for this hostname passes", () => checkBundle(good, HOST));

test("any key outside the hostname is refused", () => {
  for (const key of ["refund-radar.com/index.md", "www.benefitdial.com/key-dates.md", "benefitdial.com.example.com/key-dates.md", "benefitdial.comx/key-dates.md", "benefitdial.com", undefined]) {
    assert.throws(() => checkBundle([...good, { key, value: "x" }], HOST), /outside benefitdial\.com\//, String(key));
  }
});

test("empty bundles and empty pages are refused", () => {
  assert.throws(() => checkBundle([], HOST), /no entries/);
  assert.throws(() => checkBundle([{ key: "benefitdial.com/key-dates.md", value: " " }], HOST), /no content/);
});

test("old text, errors and missing pages all count as stale", async () => {
  assert.deepEqual(await findStale(good, live(current)), []);
  assert.deepEqual(await findStale(good, live({ ...current, "benefitdial.com/key-dates.md": "# Old\n" })), ["benefitdial.com/key-dates.md (old text)"]);
  assert.deepEqual(await findStale(good, live({ "benefitdial.com/key-dates.md": "# Key dates\n" })), ["benefitdial.com/llms.txt (HTTP 404)"]);
  assert.deepEqual(await findStale(good.slice(0, 1), async () => { throw new Error("offline"); }), ["benefitdial.com/key-dates.md (offline)"]);
});

test("verification waits for KV to catch up, then gives up", async () => {
  let calls = 0;
  const late = async (url) => live(++calls > 2 ? current : {})(url);
  const quiet = { delayMs: 0, log: () => {} };
  assert.deepEqual(await verifyLive(good, { ...quiet, attempts: 3, fetchImpl: late }), []);
  assert.equal((await verifyLive(good, { ...quiet, attempts: 2, fetchImpl: live({}) })).length, 2);
});
