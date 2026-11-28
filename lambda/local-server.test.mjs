// Verifies local-server.mjs access-log byte semantics with a known fixture
// (dev tooling test, not shipped). Run via parent runner:
//   node lambda/run-local-server-test.mjs
// which executes `node --test lambda/local-server.test.mjs` and injects the
// REAL process exit code into e2e/tmp/final-server-byte-accounting.json.
// Direct: node --test lambda/local-server.test.mjs (writes JSON without exit code;
// runner adds testExitCode from actual process status).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createJsonlCollector } from './jsonl-collector.mjs';

// Required-environment validation FIRST: fail before creating temp files/servers.
const EVIDENCE_OUT = process.env.EVIDENCE_OUT;
if (!EVIDENCE_OUT) {
  throw new Error('EVIDENCE_OUT is required (run via lambda/run-local-server-test.mjs); refusing to write final evidence directly');
}

// Test-only failure injection (disabled ordinarily): fail before writing fresh evidence.
if (process.env.BYTE_ACCOUNTING_TEST_FORCE_FAILURE === '1') {
  throw new Error('BYTE_ACCOUNTING_TEST_FORCE_FAILURE injected (integration failure-path test)');
}

async function freePort() {
  const s = net.createServer();
  await new Promise((res) => s.listen(0, '127.0.0.1', res));
  const p = s.address().port;
  await new Promise((res) => s.close(res));
  return p;
}

function waitTcp(port, timeoutMs) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const sock = net.connect(port, '127.0.0.1');
      sock.on('connect', () => { sock.destroy(); resolve(); });
      sock.on('error', () => {
        sock.destroy();
        if (Date.now() - t0 > timeoutMs) reject(new Error('server did not start on port ' + port));
        else setTimeout(attempt, 100);
      });
    };
    attempt();
  });
}

const ROOT = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'srvtest-'));
await fs.promises.writeFile(path.join(ROOT, 'file.txt'), 'x'.repeat(1234));
await fs.promises.writeFile(path.join(ROOT, 'index.html'), '<h1>hi</h1>');

// OS-assigned free port (no app-code change): probe the OS, then pass it explicitly.
const PORT = await freePort();
const child = spawn(process.execPath, ['lambda/local-server.mjs', '--port', String(PORT), '--root', ROOT], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
// Single stdout data listener via the shared JSONL collector (handles records
// split across arbitrary stream chunks; final unterminated line on flush).
const lines = [];
const collector = createJsonlCollector((line) => lines.push(line));
child.stdout.on('data', (d) => collector.push(d));
function flushStdout() { collector.flush(); }
child.stderr.on('data', () => {});
let childDead = false;
let cleaned = false;
child.on('exit', () => { childDead = true; });

async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try { if (!childDead) child.kill(); } catch {}
  await new Promise((r) => setTimeout(r, 200));
  // SIGKILL is a last resort and cannot run cleanup handlers in the killed
  // process; it only ensures this test does not leak the helper server.
  // Best effort only — no cleanup guarantee is claimed after SIGKILL.
  try { if (!childDead) child.kill('SIGKILL'); } catch {}
  await fs.promises.rm(ROOT, { recursive: true, force: true }).catch(() => {});
}
process.on('exit', () => { try { if (!childDead) child.kill(); } catch {} });
process.on('SIGINT', () => { cleanup().finally(() => process.exit(1)); });
process.on('uncaughtException', async (e) => { await cleanup(); console.error(e); process.exit(1); });

// Ledger of EVERY HTTP request issued by this test (readiness uses TCP: no HTTP log).
const issued = [];
async function httpFetch(url, opts) {
  const u = new URL(url);
  issued.push({ method: (opts && opts.method) || 'GET', path: u.pathname });
  return fetch(url, opts);
}

let setupError = null;
try {
  // TCP readiness: generates NO HTTP access-log event.
  await waitTcp(PORT, 20000);

  const get = await (await httpFetch(`http://localhost:${PORT}/file.txt`)).arrayBuffer();
  assert.equal(get.byteLength, 1234);
  await httpFetch(`http://localhost:${PORT}/file.txt`, { method: 'HEAD' });
  assert.equal((await (await httpFetch(`http://localhost:${PORT}/nope-abc.txt`)).text()).length, 9); // "Not Found"
  await new Promise((r) => setTimeout(r, 500));
} catch (e) {
  setupError = e;
  await cleanup();
  throw e;
}

test('server byte accounting: one log record per request, HEAD bodies zero', () => {
  if (setupError) throw setupError;
  // Shared-collector fragmentation assertions (same imported helper the test
  // itself uses; kept inside this test so the independent test count is unchanged).
  {
    const got = [];
    const c = createJsonlCollector((line) => got.push(line));
    const o1 = JSON.stringify({ t: 1, method: 'GET', path: '/a' });
    const o2 = JSON.stringify({ t: 2, method: 'HEAD', path: '/b' });
    const o3 = JSON.stringify({ t: 3, method: 'GET', path: '/c' });
    const o4 = JSON.stringify({ t: 4, method: 'GET', path: '/d' });
    c.push(o1.slice(0, Math.floor(o1.length / 2))); // half of a JSON object
    c.push(o1.slice(Math.floor(o1.length / 2)) + '\n'); // remainder + newline
    c.push(o2 + '\n'); // complete record
    c.push(o3.slice(0, 5)); // fourth record split across two chunks (part 1)
    c.push(o3.slice(5) + '\n'); // remainder + newline
    c.push(o4); // unterminated final line
    assert.equal(got.length, 3, 'no partial line emitted prematurely, got=' + JSON.stringify(got));
    c.flush(); // unterminated final record handled on flush
    assert.equal(got.length, 4, 'final unterminated line captured on flush');
    assert.deepEqual(got.map((l) => JSON.parse(l).path), ['/a', '/b', '/c', '/d']);
    assert.equal(new Set(got).size, 4, 'no duplicates, none lost');
  }
  flushStdout();
  const recs = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((o) => o && o.method);
  const gets = recs.filter((r) => r.path === '/file.txt' && r.method === 'GET');
  const heads = recs.filter((r) => r.path === '/file.txt' && r.method === 'HEAD');
  const miss = recs.filter((r) => r.path === '/nope-abc.txt');
  assert.equal(gets.length, 1, 'exactly one GET record, got: ' + JSON.stringify(recs.map((r) => r.method + ' ' + r.path)));
  assert.equal(heads.length, 1, 'exactly one HEAD record');
  assert.equal(miss.length, 1, 'exactly one 404 record');
  assert.equal(gets[0].responseBodyBytes, 1234);
  assert.equal(gets[0].representationFileBytes, 1234);
  assert.equal(gets[0].status, 200);
  assert.equal(heads[0].responseBodyBytes, 0, 'HEAD must report zero body bytes');
  assert.equal(heads[0].representationFileBytes, 1234, 'HEAD keeps file size as diagnostic only');
  assert.equal(miss[0].status, 404);
  assert.equal(miss[0].responseBodyBytes, 9, '404 error body ("Not Found") is counted');
  // Every HTTP request issued must have exactly one JSON log event (TCP readiness excluded).
  assert.equal(recs.length, issued.length, `every HTTP request must have exactly one log event: issued=${JSON.stringify(issued)} logs=${JSON.stringify(recs.map((r) => r.method + ' ' + r.path))}`);
  for (const q of issued) {
    const n = recs.filter((r) => r.method === q.method && r.path === q.path).length;
    assert.equal(n, 1, `expected exactly one log for ${q.method} ${q.path}, got ${n}`);
  }
  const evidence = {
    method: 'Actual local-server access-log measurement (not manually entered)',
    generatedAt: new Date().toISOString(),
    port: PORT,
    portAssignment: 'OS-assigned free port (probe-then-bind); application code unchanged',
    readiness: 'TCP connect (no HTTP access-log event); ledger covers all 3 HTTP requests',
    issuedHttpRequests: issued,
    fixtureSize: 1234,
    fixturePath: '/file.txt',
    getResponseBodyBytes: gets[0]?.responseBodyBytes ?? null,
    getRepresentationFileBytes: gets[0]?.representationFileBytes ?? null,
    getStatus: gets[0]?.status ?? null,
    getLogEvents: gets.length,
    headResponseBodyBytes: heads[0]?.responseBodyBytes ?? null,
    headRepresentationFileBytes: heads[0]?.representationFileBytes ?? null,
    headStatus: heads[0]?.status ?? null,
    headLogEvents: heads.length,
    missingFilePath: '/nope-abc.txt',
    missingFileStatus: miss[0]?.status ?? null,
    missingFileResponseBodyBytes: miss[0]?.responseBodyBytes ?? null,
    missingFileLogEvents: miss.length,
    totalHttpIssued: issued.length,
    totalLogEvents: recs.length,
    logEventsPerRequest: 'exactly one JSON access-log event per HTTP request (GET=1, HEAD=1, 404=1; TCP readiness generates none)',
    duplicateCheck: gets.length === 1 && heads.length === 1 && miss.length === 1 && recs.length === issued.length ? 'PASS: no duplicate log events' : 'FAIL',
  };
  fs.writeFileSync(EVIDENCE_OUT, JSON.stringify(evidence, null, 2));
});

test.after(async () => {
  flushStdout();
  await cleanup();
});
