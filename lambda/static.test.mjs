// node --test lambda/static.test.mjs  (Node.js built-ins only)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cacheFor, hasExtension, mimeFor, routeStatic } from './static.mjs';

test('mime types incl. wasm + traineddata (no content-encoding here)', () => {
  assert.equal(mimeFor('a.wasm'), 'application/wasm');
  assert.equal(mimeFor('eng.traineddata.gz'), 'application/gzip');
  assert.equal(mimeFor('x.JS'), 'text/javascript; charset=utf-8');
  assert.equal(mimeFor('/pdf/pdf.worker.min.mjs'), 'text/javascript; charset=utf-8');
  assert.equal(mimeFor('index.html'), 'text/html; charset=utf-8');
  assert.equal(mimeFor('nope.xyz'), 'application/octet-stream');
});

test('cache policy: html revalidates, hashed assets immutable, models short', () => {
  assert.equal(cacheFor('index.html'), 'no-cache');
  assert.equal(cacheFor('index-ABC123xy.js'), 'public, max-age=31536000, immutable');
  assert.equal(cacheFor('eng.traineddata.gz'), 'public, max-age=86400');
  assert.equal(cacheFor('worker.min.js'), 'public, max-age=3600');
});

test('routing: files, spa fallback, 404s, traversal blocked', async () => {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sch-'));
  await fs.promises.mkdir(path.join(root, 'assets'), { recursive: true });
  await fs.promises.writeFile(path.join(root, 'index.html'), '<html></html>');
  await fs.promises.writeFile(path.join(root, 'assets', 'a-HASH12.js'), 'x');
  assert.deepEqual((await routeStatic(root, '/')).kind, 'file');
  assert.deepEqual((await routeStatic(root, '/index.html')).kind, 'file');
  assert.deepEqual((await routeStatic(root, '/app/route')).kind, 'spa');
  assert.deepEqual((await routeStatic(root, '/assets/nope-HASH12.js')).kind, 'missing');
  assert.deepEqual((await routeStatic(root, '/%2e%2e/package.json')).kind, 'blocked');
  assert.deepEqual((await routeStatic(root, '/../secret')).kind, 'blocked');
  assert.equal(hasExtension('/app/route'), false);
  assert.equal(hasExtension('/assets/a.js'), true);
  await fs.promises.rm(root, { recursive: true, force: true });
});
