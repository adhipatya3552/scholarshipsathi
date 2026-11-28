import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const BASE = process.env.E2E_LAMBDA_BASE ?? 'http://localhost:4174/';

// Runs against lambda/local-server.mjs (same static core as the Lambda handler).
// Verifies: status codes, MIME types, cache headers, SPA fallback, HEAD,
// missing-asset 404, chunked streaming, and measures per-visit cost inputs.
test('lambda static core over local HTTP', async ({ page }) => {
  const reqs: Array<{ url: string; status: number; bytes: number; type: string; cache: string; encoding: string }> = [];
  page.on('response', async (r) => {
    if (!r.url().startsWith(BASE)) return;
    let body: Buffer;
    try { body = await r.body(); } catch { body = Buffer.alloc(0); }
    reqs.push({
      url: new URL(r.url()).pathname,
      status: r.status(),
      bytes: body.length,
      type: r.headers()['content-type'] ?? '',
      cache: r.headers()['cache-control'] ?? '',
      encoding: r.headers()['content-encoding'] ?? '',
    });
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /ScholarshipSathi/i })).toBeVisible();

  // trigger lazy OCR asset downloads with a real synthetic fixture
  await page.locator('input[type="file"]').setInputFiles(['e2e/fixtures/english_income.png']);
  await expect(page.getByText(/OCR done/i).first()).toBeVisible({ timeout: 90000 });

  const byPath = (p: string) => reqs.filter((r) => r.url === p);
  const html = byPath('/')[0] ?? byPath('/index.html')[0];
  expect(html, 'index served').toBeTruthy();
  expect(html.status).toBe(200);
  expect(html.type).toContain('text/html');
  expect(html.cache).toContain('no-cache');

  // NOTE: Emscripten fetches the .wasm binary from inside the Web Worker only
  // when a separate .wasm file exists. Our loaders are single-file builds, so
  // no .wasm subresource occurs (verified: full OCR passes with zero .wasm
  // files on disk). Here we only require the worker/core loader + language
  // pack in page-visible traffic.
  const loaderSeen = reqs.some((r) => r.url.endsWith('worker.min.js'));
  const langSeen = reqs.some((r) => r.url.endsWith('eng.traineddata.gz'));
  expect(loaderSeen, 'worker loader fetched').toBe(true);
  expect(langSeen, 'language pack fetched').toBe(true);
  // worker/core/lang files that were fetched must carry correct types
  for (const r of reqs.filter((r) => r.url.includes('/tesseract/') || r.url.includes('/pdf/'))) {
    if (r.url.endsWith('.js') || r.url.endsWith('.mjs')) expect(r.type).toContain('javascript');
    if (r.url.endsWith('.traineddata.gz')) {
      expect(r.type).toContain('application/gzip');
      expect(r.encoding, 'must NOT set Content-Encoding: gzip (double-gunzip breaks Tesseract)').toBe('');
    }
  }
  const totalBytes = reqs.reduce((a, r) => a + r.bytes, 0);
  expect(reqs.length).toBeGreaterThan(0);
  expect(totalBytes).toBeGreaterThan(0);

  // SPA fallback: extensionless app route serves index.html with 200
  const spa = await page.request.get(new URL('/some/app/route', BASE).toString());
  expect(spa.status()).toBe(200);
  expect(spa.headers()['content-type']).toContain('text/html');

  // no Content-Length is set by the handler => Node streams chunked
  const chunked = await page.request.get(new URL('/', BASE).toString());
  expect(chunked.headers()['transfer-encoding'] ?? '').toMatch(/chunked/i);

  // missing hashed asset => 404, never index.html
  const miss = await page.request.get(new URL('/assets/missing-abc123XY.js', BASE).toString());
  expect(miss.status()).toBe(404);

  // HEAD returns headers without a body
  const head = await page.request.head(new URL('/index.html', BASE).toString());
  expect(head.status()).toBe(200);
  expect(head.headers()['content-type']).toContain('text/html');

  // direct binary checks (same assertions the Function URL must satisfy):
  // .wasm: standalone files are intentionally NOT shipped (self-contained
  // loaders proven by OCR-without-wasm test), so this must 404, never 200.
  // traineddata must be application/gzip with NO Content-Encoding.
  const wasmDirect = await page.request.get(new URL('/tesseract/tesseract-core-relaxedsimd-lstm.wasm', BASE).toString());
  expect(wasmDirect.status(), 'standalone .wasm is not shipped by design').toBe(404);
  const langDirect = await page.request.get(new URL('/tesseract/eng.traineddata.gz', BASE).toString());
  expect(langDirect.status()).toBe(200);
  expect(langDirect.headers()['content-type']).toContain('application/gzip');
  expect(langDirect.headers()['content-encoding'] ?? '').toBe('');
  expect((await langDirect.body()).length).toBeGreaterThan(1000000);

  fs.writeFileSync(
    'e2e/tmp/lambda-local-measure.json',
    JSON.stringify(
      {
        note: 'cold-cache full load incl. one real OCR pass (fresh browser profile)',
        requests: reqs.length,
        totalBytes,
        largest: reqs.slice().sort((a, b) => b.bytes - a.bytes)[0],
      },
      null,
      2
    )
  );
});
