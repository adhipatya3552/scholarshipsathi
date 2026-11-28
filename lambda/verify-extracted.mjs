// Verifies the EXTRACTED deployment package in an isolated child process.
// Parent: spawns child with cwd=<extract-dir>, STATIC_DIR explicitly unset.
// Child: imports ./handler.mjs (resolves via cwd), serves checks through the
// real handler + mocked awslambda runtime, reports JSON on stdout.
// Run: node lambda/verify-extracted.mjs   (uses e2e/tmp/deploy-verify)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('e2e/tmp/deploy-verify');

if (process.argv.includes('--child')) {
  const { Writable } = await import('node:stream');
  const { pathToFileURL } = await import('node:url');
  const { createHash } = await import('node:crypto');
  const created = [];
  globalThis.awslambda = {
    streamifyResponse: (fn) => fn,
    HttpResponse: undefined,
    HttpResponseStream: {
      from: (_s, m) => {
        const chunks = [];
        const w = new Writable({ write(c, e, cb) { chunks.push(Buffer.from(c)); cb(); } });
        w.metadata = m; w._chunks = chunks; w.finished = async () => {};
        created.push(w); return w;
      },
    },
  };
  const staticDirUnset = !('STATIC_DIR' in process.env);
  if (!staticDirUnset) throw new Error('STATIC_DIR must be unset for default-path test');
  const handlerUrl = pathToFileURL(path.join(process.cwd(), 'handler.mjs')).href;
  const staticUrl = pathToFileURL(path.join(process.cwd(), 'static.mjs')).href;
  const { handler } = await import(handlerUrl);
  const { mimeFor, cacheFor, resolveStaticRoot } = await import(staticUrl);
  const resolvedRoot = resolveStaticRoot();
  const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
  async function req(p, method) {
    const before = created.length;
    await handler({ rawPath: p, requestContext: { http: { method: method || 'GET' } } }, {}, {});
    if (created.length !== before + 1) throw new Error('no response stream created for ' + p);
    const w = created[created.length - 1];
    return { status: w.metadata.statusCode, headers: w.metadata.headers, body: Buffer.concat(w._chunks) };
  }
  const indexHtml = fs.readFileSync(path.join(process.cwd(), 'dist', 'index.html'), 'utf8');
  const refs = [...indexHtml.matchAll(/(src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[2]);
  const checks = [];
  const check = (name, cond, detail) => { checks.push({ name, pass: !!cond, detail: detail ?? '' }); if (!cond) throw new Error('FAILED: ' + name + ' :: ' + (detail || '')); };
  const assets = [];
  async function verifyAsset(p) {
    const r = await req(p);
    const diskPath = path.join(process.cwd(), 'dist', p === '/' ? 'index.html' : p.slice(1));
    const disk = fs.readFileSync(diskPath);
    const bodySha = sha256(r.body);
    const fileSha = sha256(disk);
    const expectedMime = mimeFor(diskPath);
    const expectedCache = cacheFor(diskPath);
    const actualMime = String(r.headers['Content-Type'] ?? '');
    const actualCache = String(r.headers['Cache-Control'] ?? '');
    const hasEncoding = 'Content-Encoding' in r.headers;
    const byteEqual = r.body.equals(disk);
    const entry = {
      path: p,
      diskFile: p === '/' ? 'dist/index.html' : 'dist' + p,
      status: r.status,
      contentType: actualMime,
      expectedContentType: expectedMime,
      contentTypeMatch: actualMime === expectedMime,
      cacheControl: actualCache,
      expectedCacheControl: expectedCache,
      cacheControlMatch: actualCache === expectedCache,
      contentEncoding: r.headers['Content-Encoding'] ?? null,
      contentEncodingAbsent: !hasEncoding,
      responseBodyBytes: r.body.length,
      responseBodyLength: r.body.length,
      fileBytes: disk.length,
      sha256Body: bodySha,
      sha256File: fileSha,
      shaMatch: bodySha === fileSha,
      byteEqual,
      immutable: /immutable/.test(actualCache),
      noCache: actualCache === 'no-cache',
    };
    assets.push(entry);
    return { r, disk, entry };
  }
  // 1. index + exact hashed refs from the file itself (explicit policy + hash conditions)
  for (const p of ['/', ...refs]) {
    const { r, disk, entry } = await verifyAsset(p);
    const isHashedAsset = p.startsWith('/assets/') && /-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(p.split('/').pop());
    const ok = r.status === 200
      && entry.contentTypeMatch
      && entry.cacheControlMatch
      && entry.contentEncodingAbsent
      && entry.responseBodyBytes === entry.fileBytes
      && entry.shaMatch
      && entry.byteEqual
      && (!isHashedAsset || /immutable/.test(entry.cacheControl));
    check(`GET ${p} 200 + byte-identical`, ok, `${r.status} ${r.body.length}B vs disk ${disk.length}B ct=${entry.contentType} cc=${entry.cacheControl} enc=${String(r.headers['Content-Encoding'] ?? 'absent')} shaBody=${entry.sha256Body.slice(0, 12)}… shaFile=${entry.sha256File.slice(0, 12)}…`);
    // Explicit hashed-asset policy assertions (pass/fail, not record-only).
    if (isHashedAsset) {
      check(`${p} status-200`, r.status === 200, `got ${r.status}`);
      check(`${p} content-type`, entry.contentTypeMatch, `got ${entry.contentType}, exp ${entry.expectedContentType}`);
      check(`${p} cache-control`, entry.cacheControlMatch, `got ${entry.cacheControl}, exp ${entry.expectedCacheControl}`);
      check(`${p} immutable`, /immutable/.test(entry.cacheControl), entry.cacheControl);
      check(`${p} content-encoding-absent`, entry.contentEncodingAbsent, String(r.headers['Content-Encoding'] ?? 'absent'));
      check(`${p} length`, entry.responseBodyBytes === entry.fileBytes, `${entry.responseBodyBytes}B vs ${entry.fileBytes}B`);
      check(`${p} sha256`, entry.shaMatch, `${entry.sha256Body.slice(0, 16)}… vs ${entry.sha256File.slice(0, 16)}…`);
      check(`${p} byte-equal`, entry.byteEqual, String(entry.byteEqual));
    }
  }
  // 2. critical assets (exact header + hash + byte rules)
  const crit = [
    '/tesseract/worker.min.js',
    '/tesseract/tesseract-core-simd-lstm.wasm.js',
    '/tesseract/eng.traineddata.gz',
    '/tesseract/hin.traineddata.gz',
    '/pdf/pdf.worker.min.mjs',
  ];
  for (const p of crit) {
    const { r, entry } = await verifyAsset(p);
    const isGz = p.endsWith('.traineddata.gz');
    const mimeOk = isGz
      ? entry.contentType === 'application/gzip'
      : /javascript/.test(entry.contentType);
    const encOk = !('Content-Encoding' in r.headers);
    const cacheOk = entry.cacheControlMatch;
    const ok = r.status === 200 && mimeOk && encOk && cacheOk && entry.byteEqual && entry.shaMatch;
    check(`GET ${p}`, ok, `${r.status} ct=${entry.contentType} (exp ${entry.expectedContentType}) cc=${entry.cacheControl} (exp ${entry.expectedCacheControl}) enc=${String(r.headers['Content-Encoding'] ?? 'absent')} ${entry.responseBodyBytes}B sha=${entry.sha256Body.slice(0, 16)}…`);
    if (isGz) {
      check(`${p} gzip-no-encoding`, entry.contentType === 'application/gzip' && entry.contentEncodingAbsent, `ct=${entry.contentType} enc=${String(r.headers['Content-Encoding'] ?? 'absent')}`);
    }
    if (p.startsWith('/assets/') && /-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(p.split('/').pop())) {
      check(`${p} immutable`, /immutable/.test(entry.cacheControl), entry.cacheControl);
    }
  }
  // HTML no-cache policy (already covered by GET / asset entry, explicit check retained)
  {
    const htmlEntry = assets.find((a) => a.path === '/');
    check('HTML no-cache', htmlEntry && htmlEntry.cacheControl === 'no-cache', htmlEntry?.cacheControl ?? 'missing');
  }
  // wasm files must be absent (self-contained loaders) — 404, not 200
  const miss = await req('/tesseract/tesseract-core-relaxedsimd-lstm.wasm');
  check('absent .wasm => 404', miss.status === 404, `got ${miss.status}`);
  // 3. HEAD empty body (status + MIME + explicit zero-length body)
  const head = await (async () => { await handler({ rawPath: '/', requestContext: { http: { method: 'HEAD' } } }, {}, {}); return created[created.length - 1]; })();
  const headBody = Buffer.concat(head._chunks || []);
  check('HEAD / empty body + text/html', head.metadata.statusCode === 200 && /text\/html/.test(head.metadata.headers['Content-Type']) && headBody.length === 0, `status=${head.metadata.statusCode} ct=${head.metadata.headers['Content-Type']} bodyLen=${headBody.length}`);
  // 4. SPA fallback
  const spa = await req('/some/app/route');
  check('SPA fallback 200 index.html', spa.status === 200 && spa.body.equals(fs.readFileSync(path.join(process.cwd(), 'dist', 'index.html'))), '');
  // 5. missing asset 404 (never index)
  const nf = await req('/assets/missing-abc123XY.js');
  check('missing asset 404', nf.status === 404 && !nf.body.toString().includes('<!doctype html>'), `got ${nf.status}`);
  // 6. POST 405
  const m405 = await req('/', 'POST');
  check('POST => 405 + Allow', m405.status === 405 && /GET/.test(m405.headers.Allow || ''), `got ${m405.status}`);
  // 7. traversal blocked
  const trav = await req('/%2e%2e/secret');
  check('encoded traversal => 403', trav.status === 403, `got ${trav.status}`);
  console.log(JSON.stringify({
    cwd: process.cwd(),
    handler: handlerUrl,
    staticModule: staticUrl,
    staticDirUnset,
    staticRoot: resolvedRoot,
    defaultResolution: 'STATIC_DIR unset; handler resolved ./dist next to itself inside extracted package',
    node: process.version,
    exactHashedAssetsFromIndexHtml: refs,
    assets,
    checks,
  }));
  process.exit(0);
}

const env = { ...process.env };
delete env.STATIC_DIR;
const out = spawnSync(process.execPath, [path.resolve('lambda/verify-extracted.mjs'), '--child'], {
  cwd: ROOT,
  env,
  encoding: 'utf8',
  timeout: 120000,
});
const logLines = [];
logLines.push(`isolated process working directory: ${ROOT}`);
logLines.push(`STATIC_DIR unset in child env: ${!('STATIC_DIR' in env)}`);
logLines.push(`child exit code: ${out.status}`);
if (out.error) { console.error('CHILD FAILED TO START:', out.error.message); process.exit(1); }
if (out.status !== 0) { console.error('CHILD STDERR:\n' + out.stderr); console.error('CHILD STDOUT:\n' + out.stdout); process.exit(1); }
const result = JSON.parse(out.stdout.trim().split('\n').pop());
result.parentCwd = process.cwd();
result.extractedPackage = ROOT;
result.subprocessExitCode = out.status;
fs.writeFileSync('e2e/tmp/extracted-handler-check.json', JSON.stringify(result, null, 2));
logLines.push(`actual imported handler path: ${result.handler}`);
logLines.push(`STATIC_DIR unset confirmation: ${result.staticDirUnset === true ? 'PASS (unset)' : 'FAIL'}`);
logLines.push(`resolved static root: ${result.staticRoot}`);
logLines.push(`node: ${result.node} (required 24.x: ${String(result.node).startsWith('v24.') ? 'PASS' : 'FAIL'})`);
logLines.push(`exact hashed assets from index.html: ${(result.exactHashedAssetsFromIndexHtml || []).join(', ')}`);
for (const a of (result.assets || [])) {
  logLines.push(`${a.path}: status=${a.status} ct=${a.contentType} (exp ${a.expectedContentType}, match=${a.contentTypeMatch}) cc=${a.cacheControl} (exp ${a.expectedCacheControl}, match=${a.cacheControlMatch}) enc=${a.contentEncoding === null ? 'absent' : a.contentEncoding} len=${a.responseBodyBytes}B file=${a.fileBytes}B shaBody=${a.sha256Body} shaFile=${a.sha256File} byteEqual=${a.byteEqual}`);
}
for (const c of (result.checks || [])) {
  logLines.push(`check ${c.pass ? 'PASS' : 'FAIL'}: ${c.name} :: ${c.detail}`);
}
logLines.push(`checks passed: ${result.checks.filter((c) => c.pass).length}/${result.checks.length}`);
logLines.push(`actual subprocess exit code: ${out.status}`);
fs.writeFileSync('e2e/tmp/final-extracted-handler-verification.log', logLines.join('\n') + '\n');
console.log(`extracted-package checks passed: ${result.checks.filter((c) => c.pass).length}/${result.checks.length}`);
