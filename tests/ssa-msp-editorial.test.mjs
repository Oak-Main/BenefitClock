import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../src/pages/' + f, import.meta.url), 'utf8');
test('2027 SSA payment timing and taxable maximum stay distinct', () => {
  const html = read('guide-cola.html');
  assert.match(html, /January 2027 carry the confirmed 3[.]6% COLA/);
  assert.match(html, /datetime="2026-12-31"/);
  assert.match(html, /[$]192,300/);
  assert.match(html, /not a benefit payment, an SSI resource limit, or the retirement earnings test/);
  assert.match(html, /https:\/\/www[.]ssa[.]gov\/cola\//);
});
test('MSP resource standards distinguish QMB, SLMB, QI and QDWI', () => {
  const html = read('guide-premiums.html');
  assert.match(html, /QMB.*SLMB.*QI/);
  assert.match(html, /[$]10,320.*[$]15,470/);
  assert.match(html, /resource standards, not income thresholds or an individual eligibility determination/);
  assert.match(html, /QDWI.*[$]4,000.*[$]6,000/);
  assert.match(html, /cib11242026[.]pdf/);
});
