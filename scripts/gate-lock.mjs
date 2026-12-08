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
//
// Removal and replacement are one section, not two operations that happen next to each other: a gate that judged a lock stale takes
// the steal token, removes the judged record and writes its own inside that section, and no other gate writes the lock while the token
// is held. A re-read before an unlink is not enough on its own - an open descriptor can return the judged record after the winner has
// unlinked it, and the unlink then deletes the winner's fresh record - so the section is what is relied on, not the re-read. A lock
// file that is empty or names no pid is what another gate's create-then-write looks like from outside: it is waited out and then
// refused, never judged stale and never removed, because a record with no pid gives a removal nothing to check itself against.
import { linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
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

/** The record a gate writes for itself: its pid, that process's start time, and the boot it is in. */
const recordFor = (pid) => `${pid} ${startTimeOf(pid) ?? '-'} ${bootId() ?? '-'}\n`;

/** How long a gate waits for another gate's section, or for an unreadable record, before it refuses. Named so the budget is a stated
 *  number rather than an inline attempt count: a machine slow enough to exceed it turns into a refusal, and the refusal should be read
 *  as this gate giving up after WAIT_BUDGET_MS, not as another gate running. */
const WAIT_BUDGET_MS = 80;
const WAIT_STEP_MS = 2;

/** A synchronous pause, used to wait out another gate's takeover section instead of removing anything while it runs. */
const sleepMs = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* no SharedArrayBuffer: no pause */ } };

/**
 * Two lock records are the same record when all three fields match. A record with no pid matches nothing, itself included: two empty
 * or unreadable records compare equal otherwise, and a claim would then be judged as the record it was told to expect, so a removal
 * would act on a file it had no evidence about.
 */
const sameRecord = (a, b) => a !== null && b !== null && a.pid !== null && b.pid !== null && a.pid === b.pid && a.start === b.start && a.boot === b.boot;

/**
 * Take over a lock that was judged stale: only while holding the steal token, and only if the lock still carries the record that was
 * judged. The removal and this gate's own write both happen inside the section, because the write is the operation the removal has to
 * be atomic with - a gate that removed the judged record and then let go of the token before writing leaves a window in which another
 * gate can create the lock, and the record this gate then writes is not the one the tree agreed on. Returns why it did not take over
 * when it did not, so the refusal can say which of the two it was.
 *
 * `hooks.beforeWrite` runs inside the section, after the judged record is gone and before this gate writes. It exists so a test can
 * attempt another gate's write at exactly the point B's trace reaches, instead of racing 24 processes and reading tea leaves: what the
 * section has to do is refuse that write, and no interleaving is needed to ask the question.
 */
export const takeOverStaleLock = (file, judged, pid, hooks = {}) => {
  const token = `${file}.steal`;
  const taken = takeStealToken(token, pid, hooks);
  if (!taken.took) return { took: false, blockedBy: taken.unreadableToken === null ? 'token' : 'token-unreadable' };
  try {
    // The owner's own token check, immediately before it removes or writes anything: if another gate renamed this token away, this gate
    // no longer holds the section and must not write. That check is what makes a rename of a live token safe.
    if (!mine(readLock(token), pid)) return { took: false, blockedBy: 'token' };
    // The stale lock is claimed the same way the token is: renamed to a path of this gate's own, which exactly one gate can win and
    // every other gate gets ENOENT for. Judging happens on the record that was just claimed, never on a re-read of the shared path:
    // a re-read can be served from a descriptor opened before the winner wrote, which is how a removal here used to delete the fresh
    // record of the gate that had just taken the lock. No gate now unlinks a path it did not rename away a moment earlier.
    const claim = claimPathFor(file, pid);
    try { renameSync(file, claim); } catch (e) { if (e?.code === 'ENOENT') return { took: false, blockedBy: 'changed' }; throw e; }
    hooks.afterClaim?.(claim);
    if (!sameRecord(readLock(claim), judged)) {
      // It is not the record that was judged stale: put it back with a link, and drop this copy when the path has been taken again.
      // A rename here would replace the record of a gate that has taken the lock in the meantime, which is exactly the deletion the
      // claim is supposed to make impossible - the put-back has to be the operation that cannot overwrite.
      linkOrDrop(claim, file);
      return { took: false, blockedBy: 'changed' };
    }
    try { unlinkSync(claim); } catch {}
    hooks.beforeWrite?.();
    if (!mine(readLock(token), pid)) return { took: false, blockedBy: 'token' };
    try { writeFileSync(file, recordFor(pid), { flag: 'wx' }); } catch (e) { if (e?.code === 'EEXIST') return { took: false, blockedBy: 'changed' }; throw e; }
    return { took: true, blockedBy: null };
  } finally { releaseStealToken(token, pid); }
};

/**
 * Drop a steal token, but only while it is this process's own. A gate whose token was taken over by another gate must not delete the
 * token the taker has just written, or the taker's protection disappears at the moment it starts relying on it.
 */
export const releaseStealToken = (token, pid, hooks = {}) => {
  const first = readLock(token);
  if (first !== null) {
    if (!mine(first, pid)) return false;
    try { unlinkSync(token); return true; } catch { return false; }
  }
  // Absent does not mean gone. A second gate claiming this token renames it to a path of its own, judges it, finds this gate alive and
  // links the record back - so the empty read this release just did can be the middle of that, and returning here left the record
  // behind, naming a gate that had already released. Every later gate then waited out WAIT_BUDGET_MS and refused until that pid
  // exited. So the absent path waits out the same budget as every other wait in this file, and removes the record only when what
  // reappears names this process: a record naming this pid is this gate's own and this gate has released, while a record naming
  // anyone else belongs to the gate that took the token over and is left alone.
  //
  // `hooks.afterAbsent` runs once, on the first empty read, so a test can put the record back at exactly the point the claiming gate
  // does, instead of racing two processes for a window of microseconds.
  hooks.afterAbsent?.();
  const until = Date.now() + WAIT_BUDGET_MS;
  while (Date.now() <= until) {
    const rec = readLock(token);
    if (rec !== null) {
      if (!mine(rec, pid)) return false;
      try { unlinkSync(token); return true; } catch { return false; }
    }
    sleepMs(WAIT_STEP_MS);
  }
  return false;
};

/**
 * Take the steal token beside the lock, so only one gate removes a stale lock at a time. A token left by a gate that died mid-steal is
 * not live and is removed the same way a stale lock is, so a crash cannot wedge every later gate on this tree.
 *
 * Created with wx, so the create is one syscall and cannot happen twice. Exported so the property is measurable rather than inferred:
 * a test can take the token, read the record it wrote (its taker's pid and that process's start time), and show that a second gate
 * asking while that owner is alive is refused. The double-token this prevents could not be instrumented from outside, and a fix for a
 * mechanism nobody can measure is a guess.
 */
/** Where a gate builds a complete token record before linking it into place, and where it claims a token already there. Both are
 *  paths of its own pid, so neither can collide with another gate's. */
const tokenDraftPathFor = (token, pid) => `${token}.${pid}.draft`;
// One claim per process: two gates in one process would share this path, and the second rename would replace the first's claim - the
// replace hazard this file exists to remove, one level down. The gate runs one process per run and the tests drive the module in-process
// one call at a time, so the assumption holds today; it is written here because nothing else states it, and a caller that reuses the
// module in-process would break it silently. No assert: a claim left behind by a crashed run whose pid was reused would trip it, so it
// can fire in a legitimate run - the rule is stated here instead.
const claimPathFor = (token, pid) => `${token}.${pid}.claim`;

/**
 * Create the token with one atomic operation: the record is written in full to a path of this gate's own and then linked into place,
 * which succeeds or fails EEXIST in a single syscall. writeFileSync with wx is openat(O_CREAT|O_EXCL) followed by a write, so the token
 * exists empty between those two syscalls; a link has no such moment. A token created this way is either absent or complete, so the
 * empty-token wedge cannot be created by this module at all - only a token left by an older version or by hand can be unreadable.
 */
const createToken = (token, pid, hooks = {}) => {
  const draft = tokenDraftPathFor(token, pid);
  writeFileSync(draft, recordFor(pid));
  hooks.afterTokenDraft?.(draft, token);
  try { linkSync(draft, token); return true; }
  catch (e) { if (e?.code !== 'EEXIST') throw e; return false; }
  finally { try { unlinkSync(draft); } catch { /* the draft is this gate's own */ } }
};

/**
 * Put a claimed record back at `target` only if nothing is there: link fails EEXIST when the path has been taken again, and this gate's
 * copy is then dropped. Never rename - rename replaces the destination and cannot tell the difference between an empty path and another
 * gate's fresh record.
 *
 * Only EEXIST is a lost race. Every other failure - EPERM on a filesystem that does not do hard links, EMLINK, ENOSPC, EROFS, EXDEV if a
 * claim path ever crosses a mount - is a filesystem problem, and swallowing it would report a refusal that blames another gate for it.
 * createToken three functions up does the same check; the two are meant to read alike, so neither gets copied without the other's rule.
 *
 * The unlink of the claim runs on both paths and must. After a successful link the record survives at `target` and the claim is only a
 * second name for it; after a failed link the claim is the copy that has nowhere to go. Moving the unlink inside the success branch turns
 * a correct drop into a leaked `<path>.<pid>.claim` that nothing cleans up and no check looks at.
 */
const linkOrDrop = (claim, target) => {
  let linked = false;
  try { linkSync(claim, target); linked = true; } catch (e) { if (e?.code !== 'EEXIST') { try { unlinkSync(claim); } catch {} throw e; } }
  try { unlinkSync(claim); } catch {}
  return linked;
};

/**
 * Claim a token that is already there by renaming it to a path of this gate's own. rename is one syscall and succeeds for exactly one
 * gate; every other gate gets ENOENT. The record is judged only after the rename, never before: reading the shared path, judging it and
 * then removing it is the read-then-unlink this file exists to avoid, and the token is the thing being taken, so there is no section
 * above it to hide in.
 *
 * Renaming a live token away is safe, and this is the part a reader will suspect. The owner checks that the token still names it
 * immediately before it removes or writes anything, so an owner whose token was renamed away aborts before writing. The claimer
 * judges the record it now owns, sees a live owner, and puts it back; if another gate has created a token in the meantime the
 * rename back fails EEXIST, and the claimer drops its copy and starts over rather than retrying in place - it never writes anything
 * on the strength of a live token it took.
 */
const claimToken = (token, pid, hooks = {}) => {
  const claim = claimPathFor(token, pid);
  try { renameSync(token, claim); } catch (e) { if (e?.code === 'ENOENT') return { state: 'gone', claim: null }; throw e; }
  hooks.afterTokenClaim?.(claim);
  const judged = readLock(claim);
  if (judged === null || judged.pid === null) return { state: 'unreadable', claim };
  if (staleReason(judged) === null) {
    // Put it back with a link, not a rename: link fails EEXIST when another gate has created a token in the meantime, and then this
    // copy is dropped. rename(2) replaces whatever is at the destination and never returns EEXIST, so a rename here would overwrite the
    // other gate's token - the removal this whole design exists to avoid, done by the operation meant to undo a wrong claim.
    if (!linkOrDrop(claim, token)) return { state: 'live-lost', claim: null };
    return { state: 'live', claim: null };
  }
  try { unlinkSync(claim); } catch {}
  return { state: 'stale', claim: null };
};

/**
 * Take the steal token, or say why not. `unreadableToken` is the token path when a token that cannot be read was found: it is waited out
 * for the same budget as the lock, then removed and named, because a token nothing owns cannot become readable and waiting will not clear
 * it. The budget is named rather than inlined because a gate descheduled for longer than it would otherwise turn a slow machine into a
 * refusal whose text blames another gate for the wait.
 */
export const takeStealToken = (token, pid, hooks = {}) => {
  const until = Date.now() + WAIT_BUDGET_MS;
  let sawUnreadable = false;
  while (Date.now() <= until) {
    if (createToken(token, pid, hooks)) return { took: true, unreadableToken: null };
    const claim = claimToken(token, pid, hooks);
    if (claim.state === 'unreadable') {
      // put it back and wait: a token that is unreadable this instant may be one an older version is still finishing
      sawUnreadable = true;
      linkOrDrop(claim.claim, token);
      sleepMs(WAIT_STEP_MS);
    } else if (claim.state === 'live' || claim.state === 'live-lost') {
      sleepMs(WAIT_STEP_MS);
    }
    // 'gone' and 'stale' leave the path free: the next pass creates this gate's own token
  }
  if (sawUnreadable) {
    const final = claimToken(token, pid, hooks);
    if (final.state === 'unreadable') { try { unlinkSync(final.claim); } catch {} }
    return { took: false, unreadableToken: token };
  }
  return { took: false, unreadableToken: null };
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
/**
 * True when another gate holds the steal token and is alive. A gate inside its takeover section is the one process allowed to remove
 * and write the lock, so every other gate waits rather than writing beside it.
 */
const tokenHeldByOther = (token, pid) => {
  const rec = readLock(token);
  if (rec === null || mine(rec, pid)) return false;
  return staleReason(rec) === null;
};

/**
 * Take the lock for `pid`, or say who holds it. `stale` is { pid, reason } when a lock that was not live was taken over, so the run
 * can say what it replaced. Returns { ok: true, stale } or { ok: false, holder, stale, blockedBy, unreadable }.
 */
export function acquireGateLock({ path: file, pid = process.pid }) {
  mkdirSync(path.dirname(file), { recursive: true });
  const token = `${file}.steal`;
  let stale = null;
  let blockedByToken = false;
  let unreadableToken = false;
  let unreadable = 0;
  // Every attempt checks the token first: while a gate is inside its takeover section no other gate creates, removes or writes the
  // lock, so the section cannot be split by a write from outside it. The section is microseconds, so it is waited out rather than
  // refused. A live holder is still refused at once, which is what keeps a second gate from starting.
  const until = Date.now() + WAIT_BUDGET_MS;
  while (Date.now() <= until) {
    const tokenRecord = readLock(token);
    // An unreadable token is what a crashed create of an older version leaves: nothing owns it, so it blocks nothing, but it also cannot
    // become readable. It is waited out for the same budget as everything else here, then removed and named, and this run refuses - the
    // next gate gets the tree. Treating it as absent instead would let this gate into the section beside a token it never took.
    if (tokenRecord !== null && tokenRecord.pid === null) { unreadableToken = true; sleepMs(WAIT_STEP_MS); continue; }
    if (tokenHeldByOther(token, pid)) { blockedByToken = true; continue; }
    // wx: create or fail, so two gates can never both believe they created it.
    try {
      writeFileSync(file, recordFor(pid), { flag: 'wx' });
      return { ok: true, stale };
    } catch (e) { if (e?.code !== 'EEXIST') throw e; }
    const rec = readLock(file);
    if (mine(rec, pid)) return { ok: true, stale };
    // An empty or unreadable record is exactly what another gate's create-then-write looks like from outside, so it is not evidence
    // that its owner is gone: it is waited out, and then refused. Judging it stale is how a gate takes a lock out from under the gate
    // writing it, and two records with no pid compare equal, so a removal would have nothing to check itself against.
    if (rec === null || rec.pid === null) { unreadable++; continue; }
    const reason = staleReason(rec);
    if (reason === null) return { ok: false, holder: rec.pid };
    // Not live, so it may be removed - inside the takeover section, which holds the steal token across the removal and this gate's
    // own write. A gate that cannot get the token removes nothing and writes nothing here: the next attempt finds either the winner's
    // live lock and refuses, or no lock and races for the wx create, which only one gate can win.
    const judged = rec;
    const takeover = takeOverStaleLock(file, judged, pid);
    if (takeover.took) return { ok: true, stale: { pid: judged.pid, reason } };
    if (takeover.blockedBy === 'token') blockedByToken = true;
    if (takeover.blockedBy === 'token-unreadable') unreadableToken = true;
    sleepMs(WAIT_STEP_MS);
  }
  // A refusal has to say which of the three it is: a live gate holds the lock, the lock is stale and another gate holds the token, or
  // the lock cannot be read at all. The pid alone cannot tell them apart, and on the second one it is a dead pid.
  if (unreadableToken) {
    // Clear the wedge on the way out: claim it, and since it is unreadable nothing owns it, so it is dropped rather than left for the
    // next gate to wait on.
    const final = claimToken(token, pid);
    if (final.state === 'unreadable') { try { unlinkSync(final.claim); } catch {} }
  }
  const left = readLock(file);
  const leftReason = left === null ? null : staleReason(left);
  return {
    ok: false,
    holder: left?.pid ?? null,
    stale: leftReason === null ? null : { pid: left?.pid ?? null, reason: leftReason },
    blockedBy: blockedByToken ? 'token' : null,
    unreadable: unreadable > 0,
    unreadableToken,
  };
}

/** The refusal text for a gate that could not take the lock, saying what is true about the lock and why it was not removed. */
export const lockRefusal = ({ lockPath, result }) => {
  if (result.unreadableToken === true) {
    return `gate: the steal token beside the lock cannot be read: ${lockPath}.steal is empty or names no pid. Nothing owns it, so waiting will not clear it: this run removed it and did not take the lock. Run this again.`;
  }
  if (result.unreadable === true && result.holder === null) {
    return `gate: the lock on this tree cannot be read: ${lockPath} is empty or names no pid. Another gate may be writing it, and this run did not remove it, because a record with no pid is not evidence that its owner is gone. Wait a moment and run this again; if the file stays empty, delete it and run this again.`;
  }
  if (result.stale !== null && result.blockedBy === 'token') {
    return `gate: the lock on this tree is stale: ${lockPath} holds pid ${result.stale.pid ?? '(a pid this run cannot read)'}, which is no longer running (${result.stale.reason}), and another gate holds the steal token, so this run did not remove it. Wait for that gate to finish, then run this again.`;
  }
  if (result.blockedBy === 'token' && result.holder === null) {
    return `gate: another gate is taking over the lock on this tree: ${lockPath} holds no lock at the moment this run looked, and another gate holds the steal token, so this run did not write the lock. Wait for that gate to finish, then run this again.`;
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
