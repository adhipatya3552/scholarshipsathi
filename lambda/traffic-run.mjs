// Traffic measurement driver (dev tooling, not shipped).
// Runs a full user workflow in a FRESH browser context against a given base URL.
// FAILS unless OCR actually recognises the synthetic fixture (no silent fallback).
// The AUTHORITATIVE request list is the server access log (sees worker-internal
// fetches too). Usage: node lambda/traffic-run.mjs --base URL --mode cold|warm --out FILE
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const get = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const BASE = get('--base', 'http://localhost:4174/');
const MODE = get('--mode', 'cold');
const OUT = get('--out', 'e2e/tmp/traffic-run.json');
const FX_EN = 'e2e/fixtures/english_income.png';
const FX_PDF = 'e2e/fixtures/digital.pdf';
const FX_SCAN = 'e2e/fixtures/scanned.pdf';

function fail(msg) { console.error('MEASUREMENT FAILED: ' + msg); process.exit(1); }

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const pageReqs = [];
page.on('response', async (r) => {
  let body = Buffer.alloc(0);
  let bodyOk = false;
  let bodyError = '';
  try { body = await r.body(); bodyOk = true; } catch (e) { bodyError = String((e && e.message) || e); }
  const u = new URL(r.url());
  pageReqs.push({
    url: r.url(),
    scheme: u.protocol.replace(':', ''),
    host: u.hostname,
    port: u.port || (u.protocol === 'https:' ? '443' : '80'),
    path: u.pathname,
    query: u.search ? u.search.slice(1) : '',
    method: r.request().method(),
    resourceType: r.request().resourceType(),
    status: r.status(),
    bytes: body.length,
    bodyOk,
    bodyError,
    t: Date.now(),
  });
});

async function hasText(re, timeout) {
  try {
    await page.getByText(re).first().waitFor({ timeout });
    return true;
  } catch { return false; }
}

async function visit(label) {
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const h = await page.locator('h1').first().textContent().catch(() => '');
  if (!/ScholarshipSathi/i.test(h || '')) fail('app heading missing at ' + BASE);

  // English OCR fixture — recognition is MANDATORY, not optional
  await page.locator('input[type="file"]').setInputFiles([FX_EN]);
  if (!await hasText(/OCR done/i, 90000)) fail('OCR worker never finished (english fixture)');
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').filter({ hasText: 'english_income.png' });
  const ocrText = await card.locator('pre').first().innerText().catch(() => '');
  for (const token of ['Rohan Verma', '240000', 'OBC']) {
    if (!ocrText.includes(token)) fail(`OCR missing expected token "${token}". Got: ${ocrText.slice(0, 200)}`);
  }

  // Digital PDF — text extraction must succeed
  await page.locator('input[type="file"]').setInputFiles([FX_PDF]);
  if (!await hasText(/PDF text extracted/i, 30000)) fail('digital PDF text was not extracted');

  // Scanned PDF — manual fallback is the CORRECT outcome
  await page.locator('input[type="file"]').setInputFiles([FX_SCAN]);
  if (!await hasText(/no text layer|Scanned PDF/i, 30000)) fail('scanned PDF fallback missing');
  return { label, t0, t1: Date.now() };
}

const events = [];
if (MODE === 'warm') {
  await visit('prime-uncached');
  events.push({ boundary: 'warm-start', t: Date.now() });
  events.push(await visit('warm'));
} else {
  events.push({ boundary: 'cold-start', t: Date.now() });
  events.push(await visit('cold'));
}
await browser.close();
fs.writeFileSync(OUT, JSON.stringify({ mode: MODE, base: BASE, events, pageReqs }, null, 2));
console.log(`wrote ${OUT}: pageRequests=${pageReqs.length}`);
