// Isolated integration tests for the REAL byte-accounting parent runner.
// Covers (A) child-failure with successful backup and (B) backup-failure fail-closed.
// Uses isolated temp dirs; never touches authoritative e2e/tmp/final-server-byte-accounting.json.
// Run: node lambda/test-byte-runner-failure-paths.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const realFinal = path.resolve('e2e/tmp/final-server-byte-accounting.json');
const realBefore = fs.readFileSync(realFinal);
const realBeforeSha = sha(realBefore);
const realBeforeLen = realBefore.length;

function runRunner(envExtra) {
  return spawnSync(process.execPath, [path.resolve('lambda/run-local-server-test.mjs')], {
    cwd: process.cwd(),
    env: { ...process.env, ...envExtra },
    encoding: 'utf8',
    timeout: 120000,
  });
}

let allOk = true;
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + ' :: ' + detail);
  if (!ok) allOk = false;
}

// ---- Path A: child failure with successful backup ----
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'byteA-'));
  const tempFinal = path.join(dir, 'final-server-byte-accounting.json');
  const prev = { method: 'prev-success-A', fixtureSize: 1234, getResponseBodyBytes: 1234, sentinel: 'A-' + Date.now() };
  fs.writeFileSync(tempFinal, JSON.stringify(prev, null, 2));
  const before = fs.readFileSync(tempFinal);
  const beforeSha = sha(before);
  const out = runRunner({ BYTE_ACCOUNTING_FINAL_PATH: tempFinal, BYTE_ACCOUNTING_TEST_FORCE_FAILURE: '1' });
  const exitCode = out.status ?? 999;
  let result = null;
  try { result = JSON.parse(fs.readFileSync(tempFinal, 'utf8')); } catch { result = null; }
  check('A1 child exits non-zero', exitCode !== 0, 'exit=' + exitCode);
  check('A2 fresh not produced', result && result.freshMeasurementsProduced === false, String(result && result.freshMeasurementsProduced));
  check('A3 actual exit recorded', result && result.testExitCode === exitCode, 'testExitCode=' + (result && result.testExitCode));
  const reused = result && ('getResponseBodyBytes' in result || 'fixtureSize' in result);
  check('A4 no stale values reused', !reused, 'keys=' + (result ? Object.keys(result).join(',') : 'none'));
  const backups = fs.readdirSync(dir).filter((f) => f.startsWith('final-server-byte-accounting-prev-'));
  check('A5 backup created alongside temp final', backups.length >= 1, backups.join(','));
  let identical = false;
  if (backups.length) {
    const b = fs.readFileSync(path.join(dir, backups[0]));
    identical = b.equals(before) && sha(b) === beforeSha;
  }
  check('A6 backup byte-identical + SHA', identical, 'sha=' + beforeSha);
  // Original temp final should now be failure JSON (replaced after verified backup) — verify backup preserved prev.
  check('A7 temp final is failure record (not prev)', result && !('sentinel' in result), 'sentinel absent=' + String(!(result && 'sentinel' in result)));
  const leftovers = fs.readdirSync(dir).filter((f) => f.startsWith('byte-acct-'));
  check('A8 unique temp evidence cleaned', leftovers.length === 0, leftovers.join(','));
  console.log('A prev full SHA=' + beforeSha + ' len=' + before.length);
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---- Path B: backup-failure fail-closed ----
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'byteB-'));
  const tempFinal = path.join(dir, 'final-server-byte-accounting.json');
  const prev = { method: 'prev-success-B', fixtureSize: 1234, getResponseBodyBytes: 1234, sentinel: 'B-' + Date.now() };
  fs.writeFileSync(tempFinal, JSON.stringify(prev, null, 2));
  const before = fs.readFileSync(tempFinal);
  const beforeSha = sha(before);
  const out = runRunner({
    BYTE_ACCOUNTING_FINAL_PATH: tempFinal,
    BYTE_ACCOUNTING_TEST_FORCE_FAILURE: '1',
    BYTE_ACCOUNTING_TEST_FORCE_BACKUP_FAILURE: '1',
  });
  const exitCode = out.status ?? 999;
  const stderr = String(out.stderr || '') + String(out.stdout || '');
  check('B1 runner exits non-zero', exitCode !== 0, 'exit=' + exitCode);
  const after = fs.readFileSync(tempFinal);
  check('B2 original still present', !!after, 'len=' + after.length);
  check('B3 byte-length unchanged', after.length === before.length, after.length + ' vs ' + before.length);
  check('B4 SHA-256 unchanged', sha(after) === beforeSha, sha(after));
  let parsed = null;
  try { parsed = JSON.parse(after.toString()); } catch { parsed = null; }
  check('B5 no failure JSON overwrote original', parsed && parsed.sentinel === prev.sentinel, 'sentinel=' + (parsed && parsed.sentinel));
  const reused = parsed && ('freshMeasurementsProduced' in parsed && parsed.freshMeasurementsProduced === false && !('sentinel' in parsed));
  check('B6 no stale/new mix (original intact)', !reused || parsed.sentinel === prev.sentinel, 'keys=' + (parsed ? Object.keys(parsed).join(',') : 'none'));
  const diags = fs.readdirSync(dir).filter((f) => f.startsWith('byte-acct-backup-failure-'));
  const reported = diags.length >= 1 || /BACKUP FAILED/i.test(stderr);
  check('B7 failure reported separately/stderr', reported, 'diags=' + diags.join(',') + ' stderrHasBackupFailed=' + /BACKUP FAILED/i.test(stderr));
  check('B8 no measurement values reused in final', parsed && parsed.fixtureSize === 1234 && parsed.sentinel === prev.sentinel, 'original prev retained, not failure object');
  console.log('B prev full SHA=' + beforeSha + ' len=' + before.length + ' after SHA=' + sha(after));
  // Real authoritative untouched.
  const realAfter = fs.readFileSync(realFinal);
  check('B9 real authoritative untouched', sha(realAfter) === realBeforeSha && realAfter.length === realBeforeLen, 'realSHA=' + sha(realAfter).slice(0, 16));
  console.log('real authoritative full SHA before=' + realBeforeSha + ' after=' + sha(realAfter));
  fs.rmSync(dir, { recursive: true, force: true });
}

const realAfterAll = fs.readFileSync(realFinal);
check('final real authoritative byte-identical', sha(realAfterAll) === realBeforeSha, sha(realAfterAll).slice(0, 16));
if (!allOk) process.exit(1);
console.log('byte-runner backup integration PASS (both paths, real runner, isolated)');
