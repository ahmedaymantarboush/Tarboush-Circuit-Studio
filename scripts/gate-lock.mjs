// One gate per tree. Two gates on one working tree share the tree and the test run: on 2026-11-30 two parts of one chain ran on one
// checkout at once and unit-1 exited non-zero on an unhandled ECONNRESET in bridgeHardening.test.ts with 4446 tests passing, so the rc
// read as a code failure and the chain carried it as one; the same unhandled error hit that test again on 2026-12-03 (4785 passing).
// The chain that keeps going after a failed part is deliberate - all four rc codes are wanted - so the guard belongs here, at launch:
// take a lock, refuse to start while another gate holds it and name the pid holding it, and release it on the way out however the
// gate ends. Same class as the fixture symlink guard: refuse to run in a state where the result would be meaningless, instead of
// producing a number and leaving the reader to work out whether to believe it.
//
// A lock is not proof that its holder is alive, and a pid alone is not proof that its holder is the process that wrote it: pids are
// reused, and after a reboot a lock can name a pid that now belongs to something else entirely. So the lock records the pid with the
// start time of that process and the boot it was written in, and it counts as live only when all of them still match. A lock that
// fails that test is taken over and named, never signalled - this file does not send a signal to any pid, so a reused number can only
// ever cause a takeover, not a kill - and a release only ever removes a lock that carries this process's own pid and start time.
// Where /proc does not exist (macOS, Windows) the start time and boot are recorded as "-" and the check falls back to pid-alive, which
// is weaker; that is stated here rather than left to look like the same guarantee.
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Where the lock for a gate running in `root` lives. `.cache/` is ignored by git, so a lock in flight is not a stray file. */
export const lockPathFor = (root) => path.join(root, '.cache', 'gate.lock');

/** The kernel's boot id, which changes on every boot; null where there is no /proc. */
const bootId = () => {
  try { return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim() || null; } catch { return null; }
};

/** Field 22 of /proc/<pid>/stat: the process start time, in clock ticks since boot. Null when the process is gone or unreadable. */
const startTimeOf = (pid) => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    // field 2 is the command name in parentheses and may contain spaces and parens of its own, so the fields after it are counted
    // from the last ")" rather than by splitting the whole line.
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? null;
  } catch { return null; }
};

/** A lock file's contents: the pid, its start time, and the boot it was written in. Missing fields are "-". */
const readLock = (file) => {
  try {
    const [pidField, start, boot] = readFileSync(file, 'utf8').trim().split(/\s+/);
    const pid = Number(pidField);
    return { pid: Number.isInteger(pid) && pid > 0 ? pid : null, start: start && start !== '-' ? start : null, boot: boot && boot !== '-' ? boot : null };
  } catch { return null; }
};

// EPERM means the pid exists and belongs to another user, which still counts as running.
const isRunning = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
};

/** Why a lock is not this process's, or null when it is live and not ours. Never signals the pid it names. */
const staleReason = (rec) => {
  if (rec === null) return 'the lock cannot be read';
  if (rec.pid === null) return 'the lock names no readable pid';
  const boot = bootId();
  if (rec.boot && boot && rec.boot !== boot) return 'the lock was written before this boot';
  const start = startTimeOf(rec.pid);
  if (rec.start && start && rec.start !== start) return 'that pid now belongs to a different process';
  if (!isRunning(rec.pid)) return 'that process is gone';
  return null;
};

const mine = (rec, pid) => rec !== null && rec.pid === pid && (rec.start === null || rec.start === startTimeOf(pid)) && (rec.boot === null || rec.boot === bootId());

/** Two lock records are the same record when all three fields match; null never equals anything. */
const sameRecord = (a, b) => a !== null && b !== null && a.pid === b.pid && a.start === b.start && a.boot === b.boot;

/**
 * Remove `file` only while it still carries the record that was judged stale. Every removal of a path two gates can write goes through
 * here: the lock in a takeover, and a steal token left by a gate that died mid-steal. Without the re-read, two gates that judged the
 * same stale record both remove it, and the second removal deletes the fresh record the winner has just written. Exported so the rule
 * can be pinned directly: the interleaving it prevents cannot be scheduled from a test, so the test hands it the two records instead.
 */
export const removeIfSame = (file, judged) => {
  if (!sameRecord(readLock(file), judged)) return false;
  try { unlinkSync(file); return true; } catch { return false; }
};

/**
 * Drop a steal token, but only while it is this process's own. A gate whose token was taken over by another gate must not delete the
 * token the taker has just written, or the taker's protection disappears at the moment it starts relying on it.
 */
export const releaseStealToken = (token, pid) => {
  if (!mine(readLock(token), pid)) return false;
  try { unlinkSync(token); return true; } catch { return false; }
};

/**
 * Take the steal token beside the lock, so only one gate removes a stale lock at a time. A token left by a gate that died mid-steal is
 * not live and is removed the same way a stale lock is, so a crash cannot wedge every later gate on this tree.
 */
const takeStealToken = (token, pid) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(token, `${pid} ${startTimeOf(pid) ?? '-'} ${bootId() ?? '-'}\n`, { flag: 'wx' });
      return true;
    } catch (e) { if (e?.code !== 'EEXIST') throw e; }
    const judged = readLock(token);
    if (staleReason(judged) === null) return false; // a live stealer holds it
    removeIfSame(token, judged); // same rule as the lock: remove it only while it still carries the record judged stale
  }
  return false;
};

/** Remove the lock, but only when it carries this process's pid (and start time, where it was recorded). */
export function releaseGateLock({ path: file, pid = process.pid }) {
  if (!mine(readLock(file), pid)) return false;
  try { unlinkSync(file); return true; } catch { return false; }
}

/**
 * Take the lock for `pid`, or say who holds it. `stale` is { pid, reason } when a lock that was not live was taken over, so the run
 * can say what it replaced. Returns { ok: true, stale } or { ok: false, holder }.
 */
export function acquireGateLock({ path: file, pid = process.pid }) {
  mkdirSync(path.dirname(file), { recursive: true });
  let stale = null;
  let blockedByToken = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    // wx: create or fail, so two gates can never both believe they created it.
    try {
      writeFileSync(file, `${pid} ${startTimeOf(pid) ?? '-'} ${bootId() ?? '-'}\n`, { flag: 'wx' });
      return { ok: true, stale };
    } catch (e) { if (e?.code !== 'EEXIST') throw e; }
    const rec = readLock(file);
    if (mine(rec, pid)) return { ok: true, stale };
    const reason = staleReason(rec);
    if (reason === null) return { ok: false, holder: rec.pid };
    // Not live, so it may be removed - but not by unlinking on the strength of a read that is already old. Two gates can read the
    // same stale lock, and if both unlink, the loser deletes the fresh lock the winner has just written and both run believing they
    // hold it (measured: 24 processes on one stale lock gave 1, 6, 2, 4 and 3 holders in five rounds). Removal happens only while
    // holding the steal token, and only if the lock still carries the record that was judged stale; then the token is dropped and the
    // wx write retried. A gate that cannot get the token does not remove anything: it retries and finds either the winner's live lock
    // (and refuses) or no lock (and races for the wx create, which only one can win).
    const judged = rec;
    const gotToken = takeStealToken(`${file}.steal`, pid);
    if (!gotToken) blockedByToken = true;
    if (gotToken) {
      try {
        if (sameRecord(readLock(file), judged)) { stale = { pid: judged?.pid ?? null, reason }; try { unlinkSync(file); } catch {} }
      } finally { releaseStealToken(`${file}.steal`, pid); }
    }
  }
  // A refusal has to say which of the two it is: a live gate holds the lock, or the lock is stale and this run could not remove it
  // because another gate holds the steal token. The pid alone cannot tell them apart, and on the second one it is a dead pid.
  const left = readLock(file);
  const leftReason = left === null ? null : staleReason(left);
  return {
    ok: false,
    holder: left?.pid ?? null,
    stale: leftReason === null ? null : { pid: left?.pid ?? null, reason: leftReason },
    blockedBy: blockedByToken ? 'token' : null,
  };
}

/** The refusal text for a gate that could not take the lock, saying what is true about the lock and why it was not removed. */
export const lockRefusal = ({ lockPath, result }) => {
  if (result.stale !== null && result.blockedBy === 'token') {
    return `gate: the lock on this tree is stale: ${lockPath} holds pid ${result.stale.pid ?? '(a pid this run cannot read)'}, which is no longer running (${result.stale.reason}), and another gate holds the steal token, so this run did not remove it. Wait for that gate to finish, then run this again.`;
  }
  return `gate: another gate is running on this tree: ${lockPath} holds pid ${result.holder ?? '(a pid this run cannot read)'}. Two gates share the working tree and the test run, so a red from one is not readable as code. Wait for that gate to finish, then run this again.`;
};

/**
 * Drop the lock file and its directory from a `git status --porcelain -uall` listing. The match is anchored to the whole path field
 * (the space that ends the two-character status), so `?? .cache/` is dropped and a stray `?? src/foo/.cache/` somewhere else in the
 * tree is kept and reported.
 */
export const withoutLockLines = (status, lockRel) => {
  const dirRel = lockRel.slice(0, lockRel.lastIndexOf('/') + 1);
  return status.split('\n').filter((l) => !l.endsWith(' ' + lockRel) && !l.endsWith(' ' + dirRel)).join('\n');
};
