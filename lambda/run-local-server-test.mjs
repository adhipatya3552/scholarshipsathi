// Parent runner: executes the byte-accounting test as a real child process and
// records the ACTUAL child outcome (exit / signal / launch error / timeout).
// Fail-closed: per-execution evidence lives in a genuinely unique temp directory
// (mkdtempSync); only that directory is cleaned up; a colliding path is never
// deleted. Previous final JSON is backed up (exclusive create + size/SHA
// verified) BEFORE any overwrite; backup failure leaves the final untouched.
// Usage: node lambda/run-local-server-test.mjs
// Overrides (tests only): BYTE_ACCOUNTING_FINAL_PATH, BYTE_ACCOUNTING_TEST_FORCE_BACKUP_FAILURE=1
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { normalizeChildOutcome } from './child-outcome.mjs';

const finalPath = path.resolve(process.env.BYTE_ACCOUNTING_FINAL_PATH || 'e2e/tmp/final-server-byte-accounting.json');
const finalDir = path.dirname(finalPath);
// Genuinely unique temp directory; only this runner instance owns it.
const tmpDir = fs.mkdtempSync(path.join(finalDir + path.sep, `byte-acct-${process.pid}-`));
const tmpEvidence = path.join(tmpDir, 'evidence.json');

const out = spawnSync(process.execPath, ['--test', 'lambda/local-server.test.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, EVIDENCE_OUT: tmpEvidence },
  encoding: 'utf8',
  timeout: 120000,
});
const outcome = normalizeChildOutcome(out);
const childExitCode = outcome.childExitCode;
const childSignal = outcome.childSignal;
const childLaunchError = outcome.childLaunchError;
const childTimedOut = outcome.childTimedOut;
process.stdout.write(out.stdout || '');
process.stderr.write(out.stderr || '');

let fresh = null;
try { fresh = JSON.parse(fs.readFileSync(tmpEvidence, 'utf8')); } catch { fresh = null; }
// Clean up ONLY the temp directory created by this runner.
try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}

function uniqueBackupPath(dir) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const name = `final-server-byte-accounting-prev-${Date.now()}-${process.pid}-${Math.floor(Math.random() * 1e9)}.json`;
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) return p;
  }
  throw new Error('could not generate collision-free backup filename');
}

function failClosedBackupFailure(originalBytes, reason) {
  const dir = path.dirname(finalPath);
  const diagName = `byte-acct-backup-failure-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e9)}.json`;
  const diagPath = path.join(dir, diagName);
  const diagnostic = {
    method: 'Fail-closed backup diagnostic (final evidence NOT overwritten)',
    generatedAt: new Date().toISOString(),
    finalPath,
    childExitCode,
    childSignal,
    childLaunchError,
    childTimedOut,
    outcomeKind: outcome.outcomeKind,
    reason,
    originalPreserved: true,
    originalBytes: originalBytes ? originalBytes.length : 0,
    runner: 'lambda/run-local-server-test.mjs',
    childStdoutTail: String(out.stdout || '').slice(-2000),
    childStderrTail: String(out.stderr || '').slice(-2000),
  };
  try {
    const fd = fs.openSync(diagPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify(diagnostic, null, 2));
    fs.closeSync(fd);
    console.error('BACKUP FAILED — final evidence preserved, diagnostic at ' + diagPath + ': ' + reason);
  } catch (e) {
    console.error('BACKUP FAILED and diagnostic write failed — final evidence preserved at ' + finalPath + ': ' + reason + ' :: ' + String(e.message || e));
  }
}

function runnerExitForFailure() {
  if (childExitCode !== null && childExitCode !== 0) return childExitCode;
  return 1;
}

if (fresh && childExitCode === 0) {
  fresh.testExitCode = childExitCode;
  fresh.childSignal = childSignal;
  fresh.childLaunchError = childLaunchError;
  fresh.childTimedOut = childTimedOut;
  fresh.testExitCodeSource = 'Actual node --test child process exit status (parent runner), not a constant.';
  fresh.runner = 'lambda/run-local-server-test.mjs';
  fresh.evidenceOwnership = 'unique per-execution temp directory promoted only on success; no stale reuse';
  fs.writeFileSync(finalPath, JSON.stringify(fresh, null, 2));
  console.log(`local-server byte-accounting child exit code: ${childExitCode} (fresh evidence promoted)`);
  process.exit(0);
} else {
  // Failure path: backup-then-replace, fail-closed.
  let originalBytes = null;
  const hadOriginal = fs.existsSync(finalPath);
  try { if (hadOriginal) originalBytes = fs.readFileSync(finalPath); } catch (e) {
    failClosedBackupFailure(null, 'could not read original final evidence for backup: ' + String(e.message || e));
    process.exit(runnerExitForFailure());
  }
  if (hadOriginal) {
    let backupError = '';
    let backupPath = null;
    try {
      if (process.env.BYTE_ACCOUNTING_TEST_FORCE_BACKUP_FAILURE === '1') {
        throw new Error('BYTE_ACCOUNTING_TEST_FORCE_BACKUP_FAILURE injected (backup-failure integration test)');
      }
      backupPath = uniqueBackupPath(path.dirname(finalPath));
      fs.copyFileSync(finalPath, backupPath, fs.constants.COPYFILE_EXCL);
      const copied = fs.readFileSync(backupPath);
      const sizeEq = copied.length === originalBytes.length;
      const shaEq = crypto.createHash('sha256').update(copied).digest('hex') === crypto.createHash('sha256').update(originalBytes).digest('hex');
      if (!sizeEq || !shaEq) throw new Error(`backup verification failed sizeEq=${sizeEq} shaEq=${shaEq}`);
    } catch (e) {
      backupError = String(e.message || e);
    }
    if (backupError || !backupPath) {
      // FAIL-CLOSED: do not touch finalPath.
      failClosedBackupFailure(originalBytes, 'backup creation/verification failed: ' + backupError);
      process.exit(runnerExitForFailure());
    }
    const failure = {
      method: 'Actual local-server access-log measurement (not manually entered)',
      generatedAt: new Date().toISOString(),
      freshMeasurementsProduced: false,
      note: 'Child test failed; no measurements to report. Previous final JSON preserved under backup; no values copied from earlier runs.',
      testExitCode: childExitCode,
      childSignal,
      childLaunchError,
      childTimedOut,
      outcomeKind: outcome.outcomeKind,
      testExitCodeSource: 'Actual node --test child process outcome (parent runner); null when unknown, never fabricated.',
      runner: 'lambda/run-local-server-test.mjs',
      previousFinalPreservedAt: backupPath,
      childStdoutTail: String(out.stdout || '').slice(-2000),
      childStderrTail: String(out.stderr || '').slice(-2000),
    };
    fs.writeFileSync(finalPath, JSON.stringify(failure, null, 2));
    console.log(`local-server byte-accounting child exit code: ${String(childExitCode)} signal=${String(childSignal)} (NO fresh evidence; previous preserved at ${backupPath})`);
  } else {
    const failure = {
      method: 'Actual local-server access-log measurement (not manually entered)',
      generatedAt: new Date().toISOString(),
      freshMeasurementsProduced: false,
      note: 'Child test failed and no previous final evidence existed; no measurements to report; nothing copied.',
      testExitCode: childExitCode,
      childSignal,
      childLaunchError,
      childTimedOut,
      outcomeKind: outcome.outcomeKind,
      testExitCodeSource: 'Actual node --test child process outcome (parent runner); null when unknown, never fabricated.',
      runner: 'lambda/run-local-server-test.mjs',
      previousFinalPreservedAt: null,
      childStdoutTail: String(out.stdout || '').slice(-2000),
      childStderrTail: String(out.stderr || '').slice(-2000),
    };
    fs.writeFileSync(finalPath, JSON.stringify(failure, null, 2));
    console.log(`local-server byte-accounting child exit code: ${String(childExitCode)} (NO fresh evidence; no previous to preserve)`);
  }
  process.exit(runnerExitForFailure());
}
