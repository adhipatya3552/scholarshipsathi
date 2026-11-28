// Isolated integration test for the REAL final-verify backup failure path.
// Uses temp log/result paths; never touches authoritative e2e/tmp/final-verify.log.
// Verifies: non-zero exit, verification not launched, original byte-identical,
// failure clearly reported, real authoritative log/backups untouched.
// Run: node lambda/test-final-verify-backup-failure.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const realLog = path.resolve('e2e/tmp/final-verify.log');
const realBefore = fs.readFileSync(realLog);
const realBeforeSha = sha(realBefore);
const realBackupsBefore = fs.readdirSync(path.resolve('e2e/tmp')).filter((f) => f.startsWith('final-verify-backup-')).sort();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fvbak-'));
const tempLog = path.join(dir, 'final-verify.log');
const tempResult = path.join(dir, 'final-verify-result.json');
const origContent = 'KNOWN ORIGINAL LOG ' + Date.now() + '\nline2\n';
fs.writeFileSync(tempLog, origContent);
const before = fs.readFileSync(tempLog);
const beforeSha = sha(before);

const out = spawnSync(process.execPath, [path.resolve('lambda/run-final-verify.mjs')], {
  cwd: process.cwd(),
  env: { ...process.env, FINAL_VERIFY_LOG_PATH: tempLog, FINAL_VERIFY_RESULT_PATH: tempResult, FINAL_VERIFY_TEST_FORCE_BACKUP_FAILURE: '1' },
  encoding: 'utf8',
  timeout: 120000,
});
const exitCode = out.status ?? 999;
const combined = String(out.stdout || '') + String(out.stderr || '');
let allOk = true;
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + ' :: ' + detail);
  if (!ok) allOk = false;
}
check('runner exits non-zero', exitCode !== 0, 'exit=' + exitCode);
let result = null;
try { result = JSON.parse(fs.readFileSync(tempResult, 'utf8')); } catch { result = null; }
check('result reports not launched', result && result.launched === false && /backup/i.test(result.abortReason || ''), JSON.stringify(result && result.abortReason));
check('verifyExitCode null (not zero-substituted)', result && (result.verifyExitCode === null), 'verifyExitCode=' + (result && result.verifyExitCode));
// Proof npm run verify was NOT executed: output must not contain build/vitest markers.
const launchedMarkers = /vite building|vitest run|Running \d+ tests using/i.test(combined);
check('npm run verify not executed', !launchedMarkers, 'markersFound=' + launchedMarkers);
const after = fs.readFileSync(tempLog);
check('original temp log byte-identical', after.equals(before), 'len ' + after.length + ' vs ' + before.length);
check('original SHA unchanged', sha(after) === beforeSha, sha(after));
check('backup failure clearly reported', /BACKUP FAILED/i.test(combined), combined.slice(-300).replace(/\n/g, '|'));
console.log('temp original full SHA=' + beforeSha + ' len=' + before.length);
// Real authoritative untouched.
const realAfter = fs.readFileSync(realLog);
check('real authoritative log untouched', sha(realAfter) === realBeforeSha, sha(realAfter).slice(0, 16));
const realBackupsAfter = fs.readdirSync(path.resolve('e2e/tmp')).filter((f) => f.startsWith('final-verify-backup-')).sort();
check('real backups untouched', JSON.stringify(realBackupsAfter) === JSON.stringify(realBackupsBefore), realBackupsAfter.length + ' backups');
fs.rmSync(dir, { recursive: true, force: true });
if (!allOk) process.exit(1);
console.log('final-verify backup-failure integration PASS (real runner, isolated, verify not launched)');
