// Outcome normalization for spawned child processes (dev tooling, not shipped).
// Preserves unknown numeric status as null; never fabricates an exit code.
// Distinguishes: numeric exit, signal termination, launch failure, timeout.
export function normalizeChildOutcome(out) {
  const childExitCode = (out && typeof out.status === 'number') ? out.status : null;
  const childSignal = (out && out.signal) || null;
  const errMsg = out && out.error ? String(out.error.message || out.error) : null;
  const childLaunchError = errMsg;
  const childTimedOut = !!(
    out && out.error && /ETIMEDOUT|timed out|timeout/i.test(String(out.error.message || '') + ' ' + String(out.error.code || ''))
  );
  let runnerExit;
  let outcomeKind;
  if (childExitCode !== null && childExitCode !== 0) {
    runnerExit = childExitCode;
    outcomeKind = 'child-nonzero-exit';
  } else if (childExitCode === 0) {
    runnerExit = 0; // provisional; caller upgrades to non-zero when fresh evidence invalid
    outcomeKind = 'child-zero-exit';
  } else if (childTimedOut) {
    runnerExit = 1;
    outcomeKind = 'child-timeout';
  } else if (errMsg) {
    runnerExit = 1;
    outcomeKind = 'child-launch-failure';
  } else if (childSignal) {
    runnerExit = 1;
    outcomeKind = 'child-signal-termination';
  } else {
    runnerExit = 1;
    outcomeKind = 'child-unknown-no-status';
  }
  return { childExitCode, childSignal, childLaunchError, childTimedOut, runnerExit, outcomeKind };
}
