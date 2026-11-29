import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE ?? 'http://localhost:4173/';
const FX_EN = 'e2e/fixtures/english_income.png';
const FX_HI = 'e2e/fixtures/hindi_doc.png';
const FX_PDF = 'e2e/fixtures/digital.pdf';
const FX_SCAN = 'e2e/fixtures/scanned.pdf';
const BENIGN = /third-party cookie|favicon|classify_misfit_junk_penalty|Parameter not found/i;

async function gotoFresh(page: Page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /ScholarshipSathi/i })).toBeVisible();
}

function track(page: Page) {
  const external: string[] = [];
  const seen: Array<{ url: string; method: string; body: string; headers: Record<string, string> }> = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const sockets: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    let b = '';
    try { b = r.postData() ?? ''; } catch { /* no body accessible */ }
    let h: Record<string, string> = {};
    try {
      const all = r.headers();
      for (const k of Object.keys(all)) {
        h[k] = /cookie|auth|token|key|secret/i.test(k) ? '[REDACTED]' : all[k];
      }
    } catch { /* ignore */ }
    // record FIRST, classify second — every request is inspected
    seen.push({ url: u, method: r.method(), body: b, headers: h });
    if (u.startsWith('data:') || u.startsWith('blob:')) return;
    if (u.startsWith('http://localhost:') || u.startsWith('http://127.0.0.1:')) return;
    // same origin as the app under test (e.g. the deployed AWS URL) is not external
    if (u.startsWith(new URL(BASE).origin + '/')) return;
    external.push(u);
  });
  page.on('websocket', (ws) => sockets.push(ws.url()));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  return { external, seen, consoleErrors, pageErrors, sockets };
}

const PII = /Rohan|Verma|Priya|Yadav|240000|280000|180000|Sample College/i;

function expectClean(t: ReturnType<typeof track>) {
  // prove bodies were actually captured: a page load always issues requests
  expect(t.seen.length, 'request log must be non-empty (instrumentation proof)').toBeGreaterThan(0);
  expect(t.external, `external: ${t.external.join('\n')}`).toEqual([]);
  expect(t.sockets, `websockets: ${t.sockets.join('\n')}`).toEqual([]);
  const leak = t.seen.filter((r) => PII.test(r.url) || PII.test(r.body) || PII.test(JSON.stringify(r.headers)));
  expect(leak.map((r) => `${r.method} ${r.url}`), 'personal data in URL/body/headers').toEqual([]);
  expect(t.pageErrors, t.pageErrors.join('\n')).toEqual([]);
  expect(t.consoleErrors.filter((c) => !BENIGN.test(c)), t.consoleErrors.join('\n')).toEqual([]);
}

test('1. initial application loading', async ({ page }) => {
  const t = track(page);
  await gotoFresh(page);
  for (const p of ['/tesseract/worker.min.js', '/tesseract/eng.traineddata.gz', '/tesseract/hin.traineddata.gz', '/pdf/pdf.worker.min.mjs']) {
    const res = await page.request.get(new URL(p, BASE).toString());
    expect(res.status(), `${p} same-origin 200`).toBe(200);
  }
  expectClean(t);
});

test('2. no duplicate inputs', async ({ page }) => {
  await gotoFresh(page);
  // exactly one input per intended main-form field (legacy Document 1/2 inputs removed)
  await expect(page.getByRole('textbox', { name: /institution/i })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: /Annual income/i })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Check readiness/i })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Clear my data/i })).toHaveCount(1);
  await expect(page.getByText(/document 1|document 2/i)).toHaveCount(0);
  // exactly one file picker, single-file design (no multiple attribute)
  const fileInput = page.locator('input[type="file"]');
  await expect(fileInput).toHaveCount(1);
  expect(await fileInput.getAttribute('multiple')).toBeNull();
  // per-card audit: add two manual docs, each card has exactly one of each control
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  await page.getByLabel(/Choose upload document category/).selectOption('caste');
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const cards = page.locator('div.rounded-xl.border.border-slate-200.p-3');
  await expect(cards).toHaveCount(2);
  for (const i of [0, 1]) {
    const card = cards.nth(i);
    await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).toHaveCount(1);
    await expect(card.getByPlaceholder(/Confirmed DOB|पुष्ट जन्मतिथि/)).toHaveCount(1);
    await expect(card.getByRole('checkbox')).toHaveCount(1);
    await expect(card.getByLabel(/Document category|दस्तावेज श्रेणी/)).toHaveCount(1);
  }
  // no raw internal category keys visible as badges
  await expect(page.getByText('income', { exact: true })).toHaveCount(0);
  await expect(page.getByText('caste', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'e2e/tmp/desktop.png' });
});

test('3. Hindi/English switching without losing data', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('textbox', { name: /institution/i }).fill('Sample College');
  // document record with confirmed values must also survive the toggle
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').first();
  await card.getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Verma');
  await card.getByPlaceholder(/Confirmed DOB|पुष्ट जन्मतिथि/).fill('2005-03-12');
  await card.getByRole('checkbox').check();
  await page.locator('button[aria-label="Language toggle"]').click();
  await expect(page.getByRole('textbox', { name: /संस्थान/i })).toHaveValue('Sample College');
  await expect(page.getByRole('heading', { name: /पात्रता प्री-फ्लाइट/i })).toBeVisible();
  await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).toHaveValue('Rohan Verma');
  await expect(card.getByPlaceholder(/Confirmed DOB|पुष्ट जन्मतिथि/)).toHaveValue('2005-03-12');
  await expect(card.getByRole('checkbox')).toBeChecked();
  await expect(card.getByLabel(/दस्तावेज श्रेणी/)).toHaveValue('income');
  await page.screenshot({ path: 'e2e/tmp/hindi.png' });
  await page.locator('button[aria-label="Language toggle"]').click();
  await expect(page.getByRole('textbox', { name: /institution/i })).toHaveValue('Sample College');
  await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).toHaveValue('Rohan Verma');
});

test('4. fresh applicant validation', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: failing case/i }).click();
  await expect(page.getByRole('combobox').first()).toHaveValue('FRESH');
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/Must fix/i).first()).toBeVisible();
  // fresh without rank card => R5 error present
  await expect(page.getByText(/R5-RANK/).first()).toBeVisible();
});

test('5. renewal applicant validation', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: passing case/i }).click();
  await expect(page.getByRole('combobox').first()).toHaveValue('RENEWAL');
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/Must fix: 0/).first()).toBeVisible();
  await page.screenshot({ path: 'e2e/tmp/report.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'e2e/tmp/mobile.png' });
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('6. successful English OCR from cleared state', async ({ page }) => {
  const t = track(page);
  await gotoFresh(page);
  await page.locator('input[type="file"]').setInputFiles([FX_EN]);
  await expect(page.getByText(/OCR done/i).first()).toBeVisible({ timeout: 90000 });
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').filter({ hasText: 'english_income.png' });
  await expect(card.getByText(/Rohan Verma/).first()).toBeVisible();
  await expect(card.getByText(/240000/).first()).toBeVisible();
  // suggestions offered, nothing auto-accepted: confirmed field still empty before student acts
  await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).toHaveValue('');
  await expect(card.getByRole('button', { name: /लिखें|use/i }).first()).toBeVisible();
  const ocrPre = await card.locator('pre').first().innerText();
  expect(ocrPre, 'OCR text must be non-empty').not.toHaveLength(0);
  fs.writeFileSync(
    'e2e/tmp/english-ocr.txt',
    ['GROUND TRUTH fixture english_income.png (1600x1000):',
      'Student Name: Rohan Verma | Annual Family Income: Rs 240000 | Category: OBC | College: Sample College',
      '--- ACTUAL OCR TEXT (local Tesseract, same origin) ---',
      ocrPre,
      '--- TOKENS CHECK: Rohan Verma=' + /Rohan Verma/.test(ocrPre) + ' 240000=' + /240000/.test(ocrPre) + ' OBC=' + /OBC/.test(ocrPre),
    ].join('\n')
  );
  // accepting is explicit: click suggestion fills only that card
  await card.getByRole('button', { name: /लिखें|use/i }).first().click();
  await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).not.toBeEmpty();
  expectClean(t);
});

test('7. Hindi OCR behaviour documented', async ({ page }) => {
  await gotoFresh(page);
  await page.locator('input[type="file"]').setInputFiles([FX_HI]);
  await expect(page.getByText(/OCR done|No text found|empty|failed/i).first()).toBeVisible({ timeout: 90000 });
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').filter({ hasText: 'hindi_doc.png' });
  // latin tokens must survive; manual confirm input always present
  await expect(card.getByText(/240000/)).toBeVisible();
  await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).toBeVisible();
  const ocrPre = card.locator('pre').first();
  const hasText = await ocrPre.count();
  fs.writeFileSync(
    'e2e/tmp/hindi-ocr.txt',
    ['GROUND TRUTH fixture hindi_doc.png (Mangal font):',
      'छात्र नाम रोहन वर्मा | आय 240000 | जाति OBC  (simple words, no complex conjuncts)',
      '--- ACTUAL OCR TEXT (local Tesseract hin+eng, same origin) ---',
      hasText ? await ocrPre.innerText() : '(no text layer extracted - manual fallback shown)',
      '--- LIMITATION: Devanagari recognition is partial; Latin digits/tokens recognised;',
      'manual confirmation is mandatory. No accuracy percentage is claimed.',
    ].join('\n')
  );
});

test('8. digital PDF text extraction', async ({ page }) => {
  await gotoFresh(page);
  await page.locator('input[type="file"]').setInputFiles([FX_PDF]);
  await expect(page.getByText(/PDF text extracted/i).first()).toBeVisible({ timeout: 30000 });
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').filter({ hasText: 'digital.pdf' });
  await expect(card.getByText(/Rohan Verma/)).toBeVisible();
  await expect(card.getByText(/240000/)).toBeVisible();
});

test('9. scanned PDF fallback', async ({ page }) => {
  await gotoFresh(page);
  await page.locator('input[type="file"]').setInputFiles([FX_SCAN]);
  await expect(page.getByText(/no text layer|Scanned PDF/i).first()).toBeVisible({ timeout: 30000 });
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').filter({ hasText: 'scanned.pdf' });
  await expect(card.getByText(/Fill manually|मैनुअल भरें/)).toBeVisible();
});

test('9b. multiple files are rejected, not silently ignored', async ({ page }) => {
  await gotoFresh(page);
  // (i) the control itself is single-file: the browser refuses multi-select
  const multiple = await page.locator('input[type="file"]').getAttribute('multiple');
  expect(multiple, 'no multiple attribute on file input').toBeNull();
  await expect(page.locator('input[type="file"]').setInputFiles([FX_EN, FX_HI])).rejects.toThrow();
  await expect(page.locator('div.rounded-xl.border.border-slate-200.p-3')).toHaveCount(0);
  // (ii) handler guard: even if multiple files reach the handler, reject the batch
  await page.evaluate(() => document.querySelector('input[type="file"]')?.setAttribute('multiple', ''));
  await page.locator('input[type="file"]').setInputFiles([FX_EN, FX_HI]);
  await expect(page.getByText(/only one document|केवल एक दस्तावेज/i).first()).toBeVisible();
  await expect(page.locator('div.rounded-xl.border.border-slate-200.p-3')).toHaveCount(0);
});

test('10. document-specific field confirmation', async ({ page }) => {
  await gotoFresh(page);
  // manual doc path: no file needed
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').first();
  await card.getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Verma');
  await card.getByRole('checkbox').check();
  await expect(card.getByPlaceholder(/Confirmed name|पुष्ट नाम/)).toHaveValue('Rohan Verma');
  // an unconfirmed second doc must not participate in comparisons
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const cards = page.locator('div.rounded-xl.border.border-slate-200.p-3');
  await cards.nth(1).getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Someone Else');
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/R11-NAME-CONSISTENCY/)).toHaveCount(0);
});

test('11. income certificate vs declared income', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: failing case/i }).click(); // declared 2,80,000
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').first();
  await card.getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Verma');
  await card.getByPlaceholder(/Confirmed amount|पुष्ट राशि/).fill('2,40,000');
  await card.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/2,80,000.*2,40,000|declared income differs/i).first()).toBeVisible();
});

test('11b. fee receipt does not pollute income comparison', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: failing case/i }).click(); // declared 2,80,000, hasFeeProof checked
  await page.getByLabel(/Choose upload document category/).selectOption('fee');
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').first();
  await card.getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Verma');
  await card.getByPlaceholder(/Confirmed amount|पुष्ट राशि/).fill('50,000');
  await card.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Check readiness/i }).click();
  // fee amount must NOT appear in any annual-income issue text
  const r2texts = await page.getByText(/R2-INCOME/).allInnerTexts();
  expect(r2texts.length).toBeGreaterThan(0);
  expect(r2texts.join(' ')).not.toMatch(/50,000/);
  // the only R2 issue is the threshold error on the declared value itself
  await expect(page.getByText(/exceeds Rs 2,50,000 threshold/i).first()).toBeVisible();
});

test('12. caste certificate vs declared category', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: failing case/i }).click(); // declared OBC
  await page.getByLabel(/Choose upload document category/).selectOption('caste');
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const card = page.locator('div.rounded-xl.border.border-slate-200.p-3').first();
  await expect(card.locator('select').first()).toHaveValue('caste');
  await card.getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Verma');
  await card.locator('select').last().selectOption('EBC');
  await card.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/OBC.*EBC|differs/i).first()).toBeVisible();
});

test('13. name mismatch across document records', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  await page.getByLabel(/Choose upload document category/).selectOption('caste');
  await page.getByRole('button', { name: /Add details manually|विवरण मैनुअल जोड़ें/i }).click();
  const cards = page.locator('div.rounded-xl.border.border-slate-200.p-3');
  await cards.nth(0).getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Verma');
  await cards.nth(0).getByRole('checkbox').check();
  await cards.nth(1).getByPlaceholder(/Confirmed name|पुष्ट नाम/).fill('Rohan Vermaa');
  await cards.nth(1).getByRole('checkbox').check();
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/REVIEW WARNING/i).first()).toBeVisible();
  // never an automatic rejection for names
  const errs = await page.getByText(/R11-NAME-CONSISTENCY/).count();
  expect(errs).toBeGreaterThan(0);
});

test('14. English PDF generation', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: passing case/i }).click();
  await page.getByRole('button', { name: /Check readiness/i }).click();
  const dl = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await page.getByRole('button', { name: /Download English PDF/i }).click();
  const download = await dl;
  expect(download).not.toBeNull();
  if (download) {
    const p = await download.path();
    expect(p).toBeTruthy();
    if (p) expect(fs.statSync(p).size).toBeGreaterThan(1000);
  }
});

test('15b. worker termination and object-URL revocation are real', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__workerStats = { created: 0, terminated: 0 };
    const Orig = window.Worker;
    (window as any).Worker = function (url: any, opts: any) {
      (window as any).__workerStats.created += 1;
      const w = new Orig(url, opts);
      const origTerm = w.terminate.bind(w);
      w.terminate = () => {
        (window as any).__workerStats.terminated += 1;
        return origTerm();
      };
      return w;
    };
  });
  await gotoFresh(page);
  await page.locator('input[type="file"]').setInputFiles([FX_EN]);
  await expect(page.getByText(/OCR done|No text found/i).first()).toBeVisible({ timeout: 90000 });
  const statsBefore = await page.evaluate(() => (window as any).__workerStats);
  expect(statsBefore.created, 'Tesseract must run in a real Worker').toBeGreaterThan(0);
  const previewSrc: string = await page.locator('div.rounded-xl.border.border-slate-200.p-3 img').first().getAttribute('src') ?? '';
  expect(previewSrc.startsWith('blob:'), 'preview must be a blob object URL').toBe(true);
  await page.getByRole('button', { name: /Clear my data|मेरा डेटा मिटाएं/i }).click();
  await expect(page.getByText(/Fill details above|ऊपर विवरण/i)).toBeVisible();
  const statsAfter = await page.evaluate(() => (window as any).__workerStats);
  expect(statsAfter.terminated, 'terminate() must actually be called on Clear').toBeGreaterThanOrEqual(statsBefore.created);
  // a revoked blob URL must no longer fetch
  const fetchOk = await page.evaluate(async (u) => {
    try { const r = await fetch(u); await r.blob(); return true; } catch { return false; }
  }, previewSrc);
  expect(fetchOk, 'revoked object URL must not fetch').toBe(false);
  // app still works after termination (fresh worker can start)
  await page.locator('input[type="file"]').setInputFiles([FX_EN]);
  await expect(page.getByText(/OCR done|No text found/i).first()).toBeVisible({ timeout: 90000 });
});

test('15. Clear My Data', async ({ page }) => {
  await gotoFresh(page);
  await page.getByRole('button', { name: /Demo: failing case/i }).click();
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/Must fix/i).first()).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles([FX_EN]);
  await expect(page.getByText(/OCR done|No text found/i).first()).toBeVisible({ timeout: 90000 });
  await page.getByRole('button', { name: /Clear my data|मेरा डेटा मिटाएं/i }).click();
  await expect(page.getByText(/Fill details above|ऊपर विवरण/i)).toBeVisible();
  await expect(page.locator('div.rounded-xl.border.border-slate-200.p-3')).toHaveCount(0);
});

test('16. privacy: full workflows, storage, sockets, persistence after Clear', async ({ page }) => {
  const t = track(page);
  await gotoFresh(page);
  // 1. English image OCR (synthetic values make leaks detectable)
  await page.locator('input[type="file"]').setInputFiles([FX_EN]);
  await expect(page.getByText(/OCR done|No text found/i).first()).toBeVisible({ timeout: 90000 });
  // 2. Hindi image OCR
  await page.locator('input[type="file"]').setInputFiles([FX_HI]);
  await expect(page.getByText(/OCR done|No text found|empty|failed/i).first()).toBeVisible({ timeout: 90000 });
  // 3. digital PDF extraction
  await page.locator('input[type="file"]').setInputFiles([FX_PDF]);
  await expect(page.getByText(/PDF text extracted|scanned PDF|failed/i).first()).toBeVisible({ timeout: 30000 });
  // 4. scanned PDF fallback
  await page.locator('input[type="file"]').setInputFiles([FX_SCAN]);
  await expect(page.getByText(/no text layer|Scanned PDF/i).first()).toBeVisible({ timeout: 30000 });
  // 5+6. fresh + renewal validation (failing case then passing case)
  await page.getByRole('button', { name: /Demo: failing case/i }).click();
  await expect(page.getByRole('combobox').first()).toHaveValue('FRESH');
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/Must fix/i).first()).toBeVisible();
  await page.getByRole('button', { name: /Demo: passing case/i }).click();
  await expect(page.getByRole('combobox').first()).toHaveValue('RENEWAL');
  await page.getByRole('button', { name: /Check readiness/i }).click();
  await expect(page.getByText(/Must fix: 0/).first()).toBeVisible();
  // 7. PDF generation (download event proves completion, no fixed delay)
  const dl = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: /Download English PDF/i }).click();
  await expect(await dl).not.toBeNull();
  // 8. language switching mid-session
  await page.locator('button[aria-label="Language toggle"]').click();
  await expect(page.getByRole('heading', { name: /पात्रता प्री-फ्लाइट/i })).toBeVisible();
  // persistence inspection BEFORE clear (model-weight cache is not PII)
  const before = await page.evaluate(async () => ({
    ls: { ...localStorage },
    ss: { ...sessionStorage },
    cookies: document.cookie,
    idb: typeof indexedDB.databases === 'function' ? await indexedDB.databases().catch(() => 'n/a') : 'n/a',
    caches: await caches.keys().catch(() => []),
    sw: (await navigator.serviceWorker?.getRegistrations().catch(() => []))?.map((r: any) => r.scope) ?? [],
  }));
  expect(Object.keys(before.ls), 'localStorage must stay empty').toEqual([]);
  expect(Object.keys(before.ss), 'sessionStorage must stay empty').toEqual([]);
  expect(before.cookies, 'no cookies may be set').toBe('');
  expect(before.caches, 'no Cache Storage entries from the app').toEqual([]);
  expect(before.sw, 'no service workers may be registered').toEqual([]);
  // 9. Clear My Data, then inspect values (keys AND values) for PII
  await page.getByRole('button', { name: /Clear my data|मेरा डेटा मिटाएं/i }).click();
  await expect(page.getByText(/Fill details above|ऊपर विवरण/i)).toBeVisible();
  const after = await page.evaluate(async () => {
    const dbs: any[] = typeof indexedDB.databases === 'function' ? await indexedDB.databases().catch(() => []) : [];
    const strings: string[] = [];
    for (const db of dbs) {
      if (!db.name) continue;
      try {
        const open: IDBDatabase = await new Promise((res, rej) => {
          const q = indexedDB.open(db.name);
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        });
        for (const store of Array.from(open.objectStoreNames)) {
          try {
            const [keys, vals] = await new Promise<[any[], any[]]>((res, rej) => {
              const tx = open.transaction(store, 'readonly');
              const os = tx.objectStore(store);
              const qk = os.getAllKeys();
              const qv = os.getAll();
              let k: any[] = [];
              let v: any[] = [];
              qk.onsuccess = () => { k = qk.result as any[]; if (v !== undefined) res([k, v]); };
              qv.onsuccess = () => { v = qv.result as any[]; if (k !== undefined) res([k, v]); };
              qk.onerror = () => rej(qk.error);
              qv.onerror = () => rej(qv.error);
            });
            keys.forEach((x) => strings.push('K:' + String(x).slice(0, 200)));
            vals.forEach((x) => {
              if (typeof x === 'string') strings.push('V:' + x.slice(0, 200));
              else if (x && typeof x === 'object' && !(x instanceof ArrayBuffer) && !ArrayBuffer.isView(x)) {
                try { strings.push('V:' + JSON.stringify(x).slice(0, 200)); } catch { /* ignore */ }
              }
              // ArrayBuffer/views (model weights, image bytes) carry no searchable PII text
            });
          } catch { /* ignore per-store errors */ }
        }
        open.close();
      } catch { /* ignore per-db errors */ }
    }
    return { ls: { ...localStorage }, ss: { ...sessionStorage }, strings };
  });
  expect(Object.keys(after.ls)).toEqual([]);
  expect(Object.keys(after.ss)).toEqual([]);
  const piiPersist = after.strings.filter((s) => PII.test(s));
  expect(piiPersist, 'no personal data in persistence keys/values: ' + piiPersist.join('|')).toEqual([]);
  // network: no external, no personal data in URL/body/headers, no sockets
  expectClean(t);
  // persist the audit artifact (sanitised sample; headers already redacted by track())
  fs.writeFileSync(
    'e2e/tmp/final-privacy-audit.json',
    JSON.stringify(
      {
        method: 'Browser-level request inspection across 9 workflows (EN/Hindi OCR, digital/scanned PDF, fresh/renewal validation, PDF download, language switch, Clear). Server logs are a separate authority for byte counts.',
        requestLogNonEmpty: t.seen.length > 0,
        totalRequestsObserved: t.seen.length,
        externalRequests: t.external,
        websocketCount: t.sockets.length,
        piiUrlBodyHeaderHits: t.seen.filter((r) => PII.test(r.url) || PII.test(r.body) || PII.test(JSON.stringify(r.headers))).length,
        sanitisedSample: t.seen.slice(0, 6).map((r) => ({ method: r.method, url: r.url, headers: r.headers, bodyPreview: r.body.slice(0, 120) })),
        persistence: {
          localStorageKeys: Object.keys(before.ls),
          sessionStorageKeys: Object.keys(before.ss),
          cookies: before.cookies,
          cacheStorage: before.caches,
          serviceWorkers: before.sw,
          indexedDbInspection: `${after.strings.length} key/value strings inspected, 0 PII hits (ArrayBuffers excluded: model weights/image bytes carry no searchable text)`,
        },
        limitations: [
          'Binary request/response bodies (ArrayBuffers) are excluded from text inspection by design; they are identified by type, not content-scanned.',
          'bodyBytes for HEAD responses are zero by definition; header bytes are not measured.',
          'Coverage is limited to the 9 scripted workflows; ad-hoc user paths outside the suite are not observed.',
        ],
      },
      null,
      2
    )
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'e2e/tmp/mobile-hi.png' });
  await page.setViewportSize({ width: 1280, height: 800 });
});

