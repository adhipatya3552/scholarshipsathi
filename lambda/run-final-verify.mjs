// Full verification runner: executes the REAL `npm run verify`, captures the
// actual process exit status and combined output, saves the log, and derives
// test-group counts by parsing that output (no hardcoded counts).
// Usage: node lambda/run-final-verify.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

const logPath = path.resolve(process.env.FINAL_VERIFY_LOG_PATH || 'e2e/tmp/final-verify.log');
const resultPath = path.resolve(process.env.FINAL_VERIFY_RESULT_PATH || 'e2e/tmp/final-verify-result.json');

// Failure-safe backup: verify size + SHA before allowing overwrite.
// Abort before `npm run verify` if the backup cannot be created/verified.
// Test-only injection FINAL_VERIFY_TEST_FORCE_BACKUP_FAILURE=1 forces this path.
if (fs.existsSync(logPath)) {
  const uniq = `final-verify-backup-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e6)}.log`;
  const bak = path.resolve(path.dirname(logPath), uniq);
  let backupOk = false;
  let backupError = '';
  try {
    if (process.env.FINAL_VERIFY_TEST_FORCE_BACKUP_FAILURE === '1') {
      throw new Error('FINAL_VERIFY_TEST_FORCE_BACKUP_FAILURE injected (backup-failure integration test)');
    }
    if (fs.existsSync(bak)) throw new Error('backup collision: ' + bak + ' already exists');
    const orig = fs.readFileSync(logPath);
    fs.copyFileSync(logPath, bak, fs.constants.COPYFILE_EXCL);
    const copy = fs.readFileSync(bak);
    const sizeEq = copy.length === orig.length;
    const shaEq = crypto.createHash('sha256').update(copy).digest('hex') === crypto.createHash('sha256').update(orig).digest('hex');
    backupOk = sizeEq && shaEq;
    if (!backupOk) backupError = `sizeEq=${sizeEq} shaEq=${shaEq} origLen=${orig.length} copyLen=${copy.length}`;
    else console.log('preserved previous log at ' + bak + ' (size+SHA verified)');
  } catch (e) { backupOk = false; backupError = String(e.message || e); }
  if (!backupOk) {
    console.error('BACKUP FAILED — aborting before npm run verify to preserve original log: ' + backupError);
    console.error('original log preserved at ' + logPath + '; nothing overwritten');
    const failResult = {
      method: 'Derived from the actual npm run verify child-process result; no hardcoded exit or counts.',
      generatedAt: new Date().toISOString(),
      verifyExitCode: null,
      exitSignal: null,
      launchError: null,
      launched: false,
      abortReason: 'final-verify.log backup verification failed; verification not executed: ' + backupError,
      logPath: path.relative(process.cwd(), logPath) || logPath,
      counts: { vitest: 'UNKNOWN', staticTests: 'UNKNOWN', localServer: 'UNKNOWN', handler: 'UNKNOWN', playwright: 'UNKNOWN' },
      independentTestsTotal: 'UNKNOWN',
      parsingStatus: 'ABORTED: backup failed',
      runner: 'lambda/run-final-verify.mjs',
    };
    try { fs.writeFileSync(resultPath, JSON.stringify(failResult, null, 2)); } catch {}
    process.exit(1);
  }
}

const out = spawnSync('npm run verify', [], {
  cwd: process.cwd(),
  encoding: 'utf8',
  timeout: 600000,
  maxBuffer: 64 * 1024 * 1024,
  shell: true,
});

const combined = (out.stdout || '') + '\n' + (out.stderr || '');
try { fs.writeFileSync(logPath, combined); } catch (e) { console.error('log write failed: ' + e.message); }

const exitCode = out.status ?? null;
const signal = out.signal || null;
const error = out.error ? String(out.error.message || out.error) : null;
const launched = !error;

// Parse counts from ACTUAL output; UNKNOWN where not extractable.
function parseCounts(text) {
  const res = { vitest: 'UNKNOWN', staticTests: 'UNKNOWN', localServer: 'UNKNOWN', handler: 'UNKNOWN', playwright: 'UNKNOWN' };
  // Vitest: "Tests  21 passed (21)" — capital T plus passed.
  const v = text.match(/Tests\s+(\d+)\s+passed/);
  if (v) res.vitest = Number(v[1]);
  // Node --test summaries render as "? tests N" (ℹSign may decode as ? in logs).
  // In execution order they are: static.test (3), local-server (1), handler (10).
  const nodeCounts = [...text.matchAll(/^[^\S\r\n]*[?ℹi]\s*tests\s+(\d+)/gmi)].map(m => Number(m[1]));
  if (nodeCounts.length >= 1) res.staticTests = nodeCounts[0];
  if (nodeCounts.length >= 2) res.localServer = nodeCounts[1];
  if (nodeCounts.length >= 3) res.handler = nodeCounts[2];
  // Playwright: "20 passed (24.5s)" after "Running 20 tests using".
  const pwIdx = text.search(/Running \d+ tests using/);
  if (pwIdx >= 0) {
    const slice = text.slice(pwIdx);
    const m = slice.match(/(\d+)\s+passed\s*\(/);
    if (m) res.playwright = Number(m[1]);
  }
  return res;
}

const counts = launched ? parseCounts(combined) : { vitest: 'UNKNOWN', staticTests: 'UNKNOWN', localServer: 'UNKNOWN', handler: 'UNKNOWN', playwright: 'UNKNOWN' };
const nums = Object.values(counts).filter(v => typeof v === 'number');
const total = nums.length === 5 ? nums.reduce((a, b) => a + b, 0) : 'UNKNOWN';

let staticPropCount = 'UNKNOWN';
try {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  staticPropCount = Object.keys(pkg.scripts || {}).filter(k => k === 'test:static').length;
} catch {}

let extractedAssertions = 'UNKNOWN';
try {
  const ext = JSON.parse(fs.readFileSync(path.resolve('e2e/tmp/extracted-handler-check.json'), 'utf8'));
  if (Array.isArray(ext.checks)) extractedAssertions = ext.checks.filter(c => c.pass).length + '/' + ext.checks.length;
} catch {}

let zipId = {};
try {
  const integ = JSON.parse(fs.readFileSync(path.resolve('e2e/tmp/final-package-integrity.json'), 'utf8'));
  zipId = { zipBytes: integ.zipBytes, sha256: integ.zipSha256, verdict: integ.verdict };
} catch { zipId = 'UNKNOWN'; }

const result = {
  method: 'Derived from the actual npm run verify child-process result; no hardcoded exit or counts.',
  generatedAt: new Date().toISOString(),
  verifyExitCode: exitCode,
  exitSignal: signal,
  launchError: error,
  launched,
  logPath: path.relative(process.cwd(), logPath) || logPath,
  counts,
  independentTestsTotal: total,
  parsingStatus: nums.length === 5 ? 'all groups parsed from output' : 'PARTIAL: some groups UNKNOWN, see counts',
  testStaticPropertyCount: staticPropCount,
  extractedHandlerAssertions: extractedAssertions,
  extractedHandlerNote: 'Assertion count reported separately; NOT added to independent test total.',
  zipIdentity: zipId,
  runner: 'lambda/run-final-verify.mjs',
};
fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
process.stdout.write('verify exit=' + exitCode + ' signal=' + signal + ' total=' + total + ' counts=' + JSON.stringify(counts) + '\n');
if (exitCode === null || exitCode === undefined) process.exit(1);
process.exit(exitCode);
