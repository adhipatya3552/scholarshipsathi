// Mock-runtime test for lambda/handler.mjs (Node.js built-ins only).
// Mocks ONLY the Lambda runtime globals (awslambda.streamifyResponse +
// awslambda.HttpResponseStream.from) and calls the ACTUAL exported handler.
// Verifies: status codes, headers, body integrity, SPA fallback, 404/403/405,
// HEAD, traversal rejection, missing-root 500. Run: node --test lambda/handler.test.mjs
// This proves handler LOGIC, not the real AWS runtime (NOT TESTED live).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Writable } from 'node:stream';

assert.ok(process.version.startsWith('v24.'), `expected Node 24, got ${process.version}`);

process.env.STATIC_DIR = path.resolve('dist');

function makeRuntime() {
  const created = [];
  const awslambda = {
    streamifyResponse: (fn) => fn, // mock: return handler unwrapped (runtime would wrap)
    HttpResponseStream: {
      from: (_raw, metadata) => {
        // Real Writable so pipeline(createReadStream(), stream) works as in production.
        const chunks = [];
        const w = new Writable({
          write(c, _e, cb) { chunks.push(Buffer.from(c)); cb(); },
        });
        w.metadata = metadata;
        w._chunks = chunks;
        // Like the real runtime: a plain Writable with NO finished() method.
        created.push(w);
        return w;
      },
    },
  };
  return { awslambda, created };
}

const DIST = process.env.STATIC_DIR;
const jsFile = fs.readdirSync(path.join(DIST, 'assets')).find((f) => /^index-[A-Za-z0-9_-]+\.js$/.test(f));
const cssFile = fs.readdirSync(path.join(DIST, 'assets')).find((f) => f.endsWith('.css'));
assert.ok(jsFile, 'expected a hashed index-*.js in dist/assets');
assert.ok(cssFile, 'expected a hashed css in dist/assets');

globalThis.awslambda = makeRuntime().awslambda;
const createdStreams = [];
{
  const rt = globalThis.awslambda;
  const origFrom = rt.HttpResponseStream.from;
  rt.HttpResponseStream.from = (s, m) => { const w = origFrom(s, m); createdStreams.push(w); return w; };
}
const { handler } = await import('./handler.mjs');

async function invoke(rawPath, method = 'GET') {
  const before = createdStreams.length;
  const event = { rawPath, requestContext: { http: { method } } };
  await handler(event, {}, {});
  assert.ok(createdStreams.length > before, 'handler must create exactly one response stream');
  const stream = createdStreams[createdStreams.length - 1];
  return { meta: stream.metadata, body: Buffer.concat(stream._chunks) };
}

test('GET / serves index.html with no-cache', async () => {
  const before = createdStreams.length;
  const { body } = await invoke('/');
  const meta = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(meta.statusCode, 200);
  assert.match(meta.headers['Content-Type'], /text\/html/);
  assert.equal(meta.headers['Cache-Control'], 'no-cache');
  assert.deepEqual(body, await fsp.readFile(path.join(DIST, 'index.html')));
  assert.ok(createdStreams.length === before + 1);
});

test('GET hashed JS/CSS: correct MIME + immutable', async () => {
  await invoke(`/assets/${jsFile}`);
  const m = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(m.statusCode, 200);
  assert.match(m.headers['Content-Type'], /javascript/);
  assert.match(m.headers['Cache-Control'], /immutable/);
  await invoke(`/assets/${cssFile}`);
  assert.match(createdStreams[createdStreams.length - 1].metadata.headers['Content-Type'], /css/);
});

test('GET wasm + traineddata + pdf worker: exact bytes, correct types, no content-encoding', async () => {
  // Standalone .wasm files are deliberately NOT shipped: the *-lstm.wasm.js
  // loaders are self-contained single-file Emscripten builds (proven: full OCR
  // recognition passes with zero .wasm files on disk; server logs across cold
  // runs show no .wasm requests). Requesting one must 404, not serve stale bytes.
  const gone = await invoke('/tesseract/tesseract-core-relaxedsimd-lstm.wasm');
  assert.equal(createdStreams[createdStreams.length - 1].metadata.statusCode, 404);
  assert.equal(gone.body.length, 9); // "Not Found"
  for (const [p, type] of [
    ['/tesseract/eng.traineddata.gz', 'application/gzip'],
    ['/tesseract/hin.traineddata.gz', 'application/gzip'],
    ['/pdf/pdf.worker.min.mjs', 'javascript'],
  ]) {
    const { body } = await invoke(p);
    const m = createdStreams[createdStreams.length - 1].metadata;
    assert.equal(m.statusCode, 200, p);
    assert.ok(m.headers['Content-Type'].includes(type), `${p}: ${m.headers['Content-Type']}`);
    assert.equal(m.headers['Content-Encoding'], undefined, `${p} must not set Content-Encoding`);
    const disk = await fsp.readFile(path.join(DIST, p));
    assert.deepEqual(body, disk, `${p} byte-identical`);
  }
});

test('HEAD returns headers, empty body', async () => {
  const { body } = await invoke('/index.html', 'HEAD');
  const m = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(m.statusCode, 200);
  assert.match(m.headers['Content-Type'], /text\/html/);
  assert.equal(body.length, 0);
});

test('SPA fallback serves index.html with 200', async () => {
  const { body } = await invoke('/some/app/route');
  const m = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(m.statusCode, 200);
  assert.deepEqual(body, await fsp.readFile(path.join(DIST, 'index.html')));
});

test('missing hashed asset => 404, never index', async () => {
  const { body } = await invoke('/assets/missing-abc123XY.js');
  const m = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(m.statusCode, 404);
  assert.ok(!body.toString().includes('<!doctype html>'));
});

test('POST => 405 with Allow header', async () => {
  await invoke('/', 'POST');
  const m = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(m.statusCode, 405);
  assert.match(m.headers.Allow, /GET/);
});

test('encoded traversal => 403', async () => {
  for (const p of ['/%2e%2e/secret', '/..%2f..%2fpackage.json', '/%2E%2E/%2E%2E/x']) {
    await invoke(p);
    assert.equal(createdStreams[createdStreams.length - 1].metadata.statusCode, 403, p);
  }
});

test('missing root => 404 for /index.html, 500 for SPA fallback with no index', async () => {
  const empty = await fsp.mkdtemp(path.join(os.tmpdir(), 'empty-root-'));
  const calls = [];
  const awslambda2 = {
    streamifyResponse: (fn) => fn,
    HttpResponseStream: {
      from: (_s, m) => {
        calls.push(m);
        const chunks = [];
        const w = new Writable({ write(c, _e, cb) { chunks.push(Buffer.from(c)); cb(); } });
        w._chunks = chunks;
        return w;
      },
    },
  };
  const real = globalThis.awslambda;
  globalThis.awslambda = awslambda2;
  process.env.STATIC_DIR = empty;
  const mod = await import('./handler.mjs?empty=1');
  await mod.handler({ rawPath: '/index.html', requestContext: { http: { method: 'GET' } } }, {}, {});
  assert.equal(calls[calls.length - 1].statusCode, 404);
  await mod.handler({ rawPath: '/no-such-app-page', requestContext: { http: { method: 'GET' } } }, {}, {});
  assert.equal(calls[calls.length - 1].statusCode, 500);
  globalThis.awslambda = real;
  delete process.env.STATIC_DIR;
  await fsp.rm(empty, { recursive: true, force: true });
});

test('default static-root resolution works with STATIC_DIR unset', async () => {
  // Repo layout: <root>/lambda/handler.mjs with <root>/dist next to lambda/.
  // Must resolve without any env override.
  delete process.env.STATIC_DIR;
  const mod = await import('./handler.mjs?defaultroot=1');
  const before = createdStreams.length;
  await mod.handler({ rawPath: '/', requestContext: { http: { method: 'GET' } } }, {}, {});
  assert.ok(createdStreams.length > before, 'handler served a request with default root');
  const m = createdStreams[createdStreams.length - 1].metadata;
  assert.equal(m.statusCode, 200);
  assert.match(m.headers['Content-Type'], /text\/html/);
});

