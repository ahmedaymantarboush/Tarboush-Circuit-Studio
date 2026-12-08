// Two gates on one tree is a red nobody can read. On 2026-11-30 two parts of one chain ran on one checkout at once - a unit-1 attempt
// from 02:30:22 to 02:32:58 overlapped that prefix's unit-2 log from 02:30:16 to 02:32:53 - and unit-1 exited non-zero on an unhandled
// ECONNRESET in bridgeHardening.test.ts, "a header trickled one byte per half-timeout still dies at its one clock", with 4446 tests
// passing and nothing failing; the same file's rerun alone then passed. The same unhandled error hit that same test again on
// 2026-12-03 (4785 passing, unit-1 rc 1). The chain that carries on after a failed part is deliberate - all four rc codes are wanted -
// so the guard belongs in the gate: it takes a lock at launch, refuses to start when one is held, and names the pid holding it. Same
// class as the fixture symlink guard: refuse to run in a state where the result would be meaningless, instead of producing a number
// and leaving the reader to work out whether to believe it.
//
// Each case runs the real scripts/gate.mjs in a temp package root with a stub plan, so the exit code can only be about the lock. The
// shape pin comes first in every case: the gate reaches its step and prints the step banner, so a red can only come from the lock.
import { describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { realRoot } from './helpers/repoFixture';

const COPIED = ['gate.mjs', 'gate-env.mjs', 'gate-lock.mjs', 'esp32sim-fixture.mjs', 'esp32sim-lib.mjs', 'wasm-limits.mjs'];

type Repo = {
  dir: string;
  lock: string;
  /** Runs the real gate in the temp root. `steps` picks the stub plan's steps: noop passes, boom fails, slow takes a moment. */
  run: (steps?: string) => { status: number | null; stdout: string; stderr: string };
  env: (steps: string) => Record<string, string>;
};

/** A temp package root the real gate can run in: its own scripts, and a stub plan whose steps come from the environment. */
function makeRepo(): Repo {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-lock-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const f of COPIED) {
    const from = path.join(realRoot, 'scripts', f);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, 'scripts', f));
  }
  fs.mkdirSync(path.join(dir, 'desktop'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'desktop/esp32simRom.cjs'), '');
  const plan = pathToFileURL(path.join(realRoot, 'scripts', 'gate-plan.mjs')).href;
  fs.writeFileSync(path.join(dir, 'scripts/gate-plan.mjs'), [
    `export { PARTS } from ${JSON.stringify(plan)};`,
    `const body = (s) => (s === 'boom' ? 'process.exit(1)' : s === 'slow' ? 'setTimeout(() => {}, 2500)' : '0');`,
    `export const buildSteps = () => (process.env.GATE_STUB_STEPS ?? 'noop').split(',').map((s) => ['noop', process.execPath, ['-e', body(s)]]);`,
    '',
  ].join('\n'));
  const env = (steps: string) => ({ ...process.env, GATE_STUB_STEPS: steps });
  const run = (steps = 'noop') => spawnSync(process.execPath, ['scripts/gate.mjs', '--only=static'], { cwd: dir, encoding: 'utf8', env: env(steps) });
  return { dir, lock: path.join(dir, '.cache/gate.lock'), run, env };
}

const waitFor = async (what: () => boolean, ms = 5000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (what()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return what();
};

/** A pid that is certainly not running: a process that has already exited. */
function deadPid(): number {
  const r = spawnSync(process.execPath, ['-e', '0']);
  return r.pid;
}

describe('the gate refuses to run beside another gate on the same tree', () => {
  it('a second gate on a held lock refuses, exits 4, and names the pid holding it', async () => {
    const repo = makeRepo();
    let child: ReturnType<typeof spawn> | null = null;
    try {
      child = spawn(process.execPath, ['scripts/gate.mjs', '--only=static'], { cwd: repo.dir, env: repo.env('slow'), stdio: ['ignore', 'pipe', 'pipe'] });
      // the lock names the holder's pid and the process's own start time, so a pid alone is never taken as proof of the holder
      const held = await waitFor(() => {
        if (!fs.existsSync(repo.lock)) return false;
        const [pid, start] = fs.readFileSync(repo.lock, 'utf8').trim().split(/\s+/);
        return pid === String(child?.pid) && !!start;
      });
      expect(held, 'the first gate took the lock with its own pid and start time').toBe(true);

      const second = repo.run('noop');
      // The positive precondition comes first: the second gate started, reached the lock and was refused by it, naming the holder. An
      // absence assertion without a precondition can pass by never happening, which is the one way a contended box turns a test falsely
      // green. Measured: pointing run() at a script that does not exist fails this case here, at the status, before the absence below.
      expect(second.status).toBe(4);
      expect(second.stderr).toMatch(/another gate is running/i);
      expect(second.stderr).toContain(String(child.pid));
      // and only then the shape pin: it did not run, so it was the lock, not a bad selection, that stopped it
      expect(second.stdout).not.toContain('=== gate: noop ===');
      // a refused gate must not take the holder's lock away, and must not rewrite it either
      expect(fs.readFileSync(repo.lock, 'utf8').trim().split(/\s+/)[0]).toBe(String(child.pid));
    } finally {
      child?.kill('SIGKILL');
      fs.rmSync(repo.dir, { recursive: true, force: true });
    }
  }, 20000);

  it('the holder releases the lock when it finishes, so the next gate runs', async () => {
    const repo = makeRepo();
    try {
      const first = repo.run('noop');
      expect(first.stdout).toContain('=== gate: noop ===');
      expect(first.stdout).toMatch(/gate: lock .*pid \d+/); // it took one, so the absence below is a release
      expect(first.status).toBe(0);
      expect(fs.existsSync(repo.lock)).toBe(false);
      const second = repo.run('noop');
      expect(second.status).toBe(0);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});

describe('the lock does not outlive the gate that took it', () => {
  it('a gate that fails releases the lock, not only one that passes', () => {
    const repo = makeRepo();
    try {
      const r = repo.run('boom');
      expect(r.stdout).toContain('=== gate: noop ==='); // the shape pin: the step really ran and really failed
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/gate: lock .*pid \d+/); // it did take one, so its absence below is a release and not a lock never taken
      expect(fs.existsSync(repo.lock)).toBe(false);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  it('a lock left behind by a gate that is gone does not stop the next one, and is named', () => {
    const repo = makeRepo();
    const gone = deadPid();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(repo.lock, `${gone}\n`);
      const r = repo.run('noop');
      expect(r.stdout).toContain('=== gate: noop ==='); // the shape pin: the gate ran instead of refusing
      expect(r.status).toBe(0);
      expect(r.stdout).toContain(String(gone));
      expect(fs.existsSync(repo.lock)).toBe(false);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});

describe('exactly one gate holds the lock, even when they all find the same stale lock', () => {
  // The deterministic half: removal of a stale lock requires the steal token, so a gate that cannot take the token removes nothing.
  // Without that, two gates that judged the same stale lock both unlink, and the second deletes the fresh lock the first just wrote.
  it('a gate that cannot take the steal token does not remove the lock, and does not take it', () => {
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const stale = `${deadPid()}\n`;
      fs.writeFileSync(repo.lock, stale);
      // a live gate is mid-steal: the token names a process that is running, with no start time recorded
      fs.writeFileSync(`${repo.lock}.steal`, `${process.pid} - -\n`);
      const r = repo.run('noop');
      // positive precondition first: it ran and was refused with 4, and the stale lock is still there - then the absence
      expect(r.status).toBe(4);
      expect(fs.readFileSync(repo.lock, 'utf8')).toBe(stale); // the stale lock is still there, not deleted under the stealer
      expect(r.stdout).not.toContain('=== gate: noop ==='); // the shape pin: it did not run, so the lock was not taken
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  // The property the fix is for, sequenced by hand rather than raced. B's trace of the surviving double hold: gate 13895 takes the
  // token, removes the judged record and writes its own; gate 13897 re-reads the judged record through an open descriptor taken before
  // that removal, deletes the winner's fresh record, and writes its own - so both run believing they hold the lock. The event to test
  // is the write from outside the section: it has to be refused while the section runs, and the section's own record has to be the one
  // left on the tree when it clears. Red on e20272d2, where the section is only the removal and the write happens after the token is
  // dropped; green here, where the removal and the write are one section.
  it('a second gate cannot write the lock while the first gate is inside its takeover section', async () => {
    const { acquireGateLock, takeOverStaleLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const judged = { pid: deadPid(), start: null, boot: null };
      fs.writeFileSync(repo.lock, `${judged.pid}\n`);
      let second: { ok: boolean } | null = null;
      const r = takeOverStaleLock(repo.lock, judged, process.pid, {
        beforeWrite: () => {
          // The whole section, not its front half: if the token has been dropped by the time the write happens, this gate no longer
          // holds the section, and the test says so here rather than staying green because the drop came after the hook.
          expect(fs.readFileSync(`${repo.lock}.steal`, 'utf8').trim().split(/\s+/)[0], 'the section still holds its token at the write').toBe(String(process.pid));
          second = acquireGateLock({ path: repo.lock, pid: deadPid() });
        },
      });
      expect(second, 'the hook ran inside the section').not.toBeNull();
      expect((second as { ok: boolean } | null)?.ok, 'a write from outside the section was admitted while the section held the token').toBe(false);
      expect(r.took).toBe(true);
      // the record the section wrote is the one on the tree when it clears, not the other gate's
      expect(Number(fs.readFileSync(repo.lock, 'utf8').trim().split(/\s+/)[0])).toBe(process.pid);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });

  // An empty lock file is what another gate's create-then-write looks like from outside, and it is not evidence that its owner is gone.
  // Judged stale it was taken over, and two records with no pid compare equal, so the removal had nothing to check itself against.
  // Retried, then refused: the run does not proceed on a tree whose lock it could not read.
  it('an empty lock file is retried and refused, not taken over', async () => {
    const { acquireGateLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(repo.lock, '');
      const r = acquireGateLock({ path: repo.lock, pid: process.pid });
      expect(r).toMatchObject({ ok: false, unreadable: true });
      expect(fs.readFileSync(repo.lock, 'utf8')).toBe(''); // neither overwritten nor removed
      const g = repo.run('noop');
      // positive precondition first: it ran, refused with 4 and said why - then the absence
      expect(g.status).toBe(4);
      expect(g.stdout + g.stderr).toContain('cannot be read');
      expect(fs.readFileSync(repo.lock, 'utf8')).toBe('');
      expect(g.stdout).not.toContain('=== gate: noop ==='); // the shape pin: it did not run
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  // The ingredient behind the lock theft, made measurable instead of inferred: the token is created once, it names the gate that took
  // it (pid and that process's start time), and a second gate asking while that owner is alive is refused.
  it('the steal token is created once, names its taker, and refuses a second gate while that owner is alive', async () => {
    const { takeStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      expect(takeStealToken(token, process.pid).took).toBe(true);
      const rec = fs.readFileSync(token, 'utf8').trim().split(/\s+/);
      expect(Number(rec[0])).toBe(process.pid);
      expect(rec[1]).not.toBe('-'); // /proc is there on this platform, so the start time is recorded and not the fallback
      // the precondition is above: the first take succeeded and the token names this process. The refusal below is an absence that would
      // also hold if the second call never ran, so the token's unchanged content is asserted with it.
      expect(takeStealToken(token, deadPid()).took).toBe(false);
      expect(fs.readFileSync(token, 'utf8').trim().split(/\s+/)[0]).toBe(String(process.pid)); // untouched by the refused attempt
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });

  // The integration half: a contention smoke test, and its green is not evidence. B measured this shape with the takeover guard forced
  // open - green in 1 of 5 runs - and with the unconditional unlink restored, green in 2 of 5, because on a loaded machine the spawns
  // serialise and the count it asserts never sees the window. The lead's gate failed it on a quiet machine with one gate running and
  // nothing else on the project, so the double hold needs no second gate: this racer's own 24 children are enough. It stays as a smoke
  // test that the lock works under contention; the proof of the property is the deterministic case above, and these three rounds are
  // three samples of a flaky signal, not three proofs.
  it('twenty-four gates racing one stale lock produce one holder, not several', async () => {
    const repo = makeRepo();
    try {
      const racer = path.join(repo.dir, 'race.mjs');
      const mod = pathToFileURL(path.join(realRoot, 'scripts', 'gate-lock.mjs')).href;
      // A holder stays alive while the others try. An exited holder is a legitimately stale lock rather than a second holder, so a
      // racer that exited at once would make every later winner look correct.
      fs.writeFileSync(racer, [
        `import { acquireGateLock } from ${JSON.stringify(mod)};`,
        `const r = acquireGateLock({ path: process.argv[2] });`,
        `if (!r.ok) { process.stdout.write('no'); process.exit(0); }`,
        `process.stdout.write('ok');`,
        `setTimeout(() => process.exit(0), 1200);`,
        '',
      ].join('\n'));
      for (let round = 0; round < 3; round++) {
        fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
        fs.writeFileSync(repo.lock, `${deadPid()}\n`);
        const kids = Array.from({ length: 24 }, () => spawn(process.execPath, [racer, repo.lock], { stdio: ['ignore', 'pipe', 'ignore'] }));
        const outs = await Promise.all(kids.map((k) => new Promise<string>((res) => { let o = ''; k.stdout?.on('data', (d) => { o += d; }); k.on('close', () => res(o)); })));
        expect(outs, `round ${round + 1}`).toHaveLength(24);
        expect(outs.filter((o) => o === 'ok'), `round ${round + 1}`).toHaveLength(1);
      }
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 40000);
});

describe('a live pid is not proof that the lock belongs to a live gate', () => {
  it('a lock whose pid is running but whose start time is another process is taken over, not honoured', () => {
    const repo = makeRepo();
    try {
      // this test's own pid is certainly running, and "1" is not its start time: a pid reused by an unrelated process looks exactly
      // like this, and honouring it would block a legitimate gate on a tree nothing else is using.
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(repo.lock, `${process.pid} 1 -\n`);
      const r = repo.run('noop');
      expect(r.stdout).toContain('=== gate: noop ==='); // the shape pin: the gate ran instead of refusing
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(new RegExp(`took the lock over from pid ${process.pid}`));
      expect(r.stdout).toContain('belongs to a different process');
      expect(fs.existsSync(repo.lock)).toBe(false);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  it('a lock written before this boot is taken over, not honoured', () => {
    const repo = makeRepo();
    try {
      // the pid is running now, but no process of the boot that wrote this lock can still be running: the number is a stranger's.
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(repo.lock, `${process.pid} - a-boot-that-is-not-this-one\n`);
      const r = repo.run('noop');
      expect(r.stdout).toContain('=== gate: noop ==='); // the shape pin: the gate ran instead of refusing
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('before this boot');
      expect(fs.existsSync(repo.lock)).toBe(false);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});

describe('a lock is only released by the gate that holds it', () => {
  it('does not remove a lock whose pid is not its own, and does remove its own', async () => {
    const { releaseGateLock, lockPathFor } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts/gate-lock.mjs'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-lock-unit-'));
    try {
      const lock = lockPathFor(dir);
      expect(lock).toBe(path.join(dir, '.cache/gate.lock'));
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      fs.writeFileSync(lock, '424242\n');
      expect(releaseGateLock({ path: lock, pid: process.pid })).toBe(false);
      expect(fs.readFileSync(lock, 'utf8').trim()).toBe('424242');
      // a pid that matches but a start time that cannot be this process's is not this process's lock: a release must not take it
      fs.writeFileSync(lock, `${process.pid} 1 -\n`);
      expect(releaseGateLock({ path: lock, pid: process.pid })).toBe(false);
      expect(fs.existsSync(lock)).toBe(true);
      fs.writeFileSync(lock, `${process.pid}\n`);
      expect(releaseGateLock({ path: lock, pid: process.pid })).toBe(true);
      expect(fs.existsSync(lock)).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('the steal token cannot be observed empty, and an empty one does not wedge the tree', () => {
  // wx is openat(O_CREAT|O_EXCL) followed by a write, so a crash between the two leaves an empty token that nothing owns. It used to
  // wedge the tree: every later gate refused with "another gate holds the steal token", naming a gate that does not exist and never
  // will. The token is now created by linking a complete record into place, so this module cannot produce that state; what this case
  // pins is recovery from one left by anything else. The assertion is that the tree comes back, not that the first call refuses.
  it('an empty token is cleared by the run that finds it, and the next gate takes the tree', async () => {
    const { acquireGateLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(`${repo.lock}.steal`, '');
      const first = acquireGateLock({ path: repo.lock, pid: process.pid });
      expect(first).toMatchObject({ ok: false, unreadableToken: true });
      expect(fs.existsSync(`${repo.lock}.steal`)).toBe(false); // nothing owned it, so it is gone rather than left to be waited on
      const second = acquireGateLock({ path: repo.lock, pid: process.pid });
      expect(second.ok, 'a later gate could not take the tree after the unreadable token was cleared').toBe(true);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});

describe('a takeover claims the lock it removes, and a record with no pid is not the record that was judged', () => {
  // The non-null-pid rule in sameRecord, deterministically, and through the claim path that now decides every removal: an empty record
  // is renamed away, judged, found not to be the record that was expected, and put back. Nothing is removed on a re-read.
  it('does not take over a lock whose record has no pid, and puts it back untouched', async () => {
    const { takeOverStaleLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(repo.lock, '');
      const r = takeOverStaleLock(repo.lock, { pid: null, start: null, boot: null }, process.pid);
      expect(r.took).toBe(false);
      expect(r.blockedBy).toBe('changed');
      expect(fs.readFileSync(repo.lock, 'utf8')).toBe(''); // claimed, judged, and put back exactly as it was
      expect(fs.existsSync(`${repo.lock}.steal`)).toBe(false); // and the token is not left behind
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });
});

describe('the tree check drops the lock and nothing else', () => {
  // The user of withoutLockLines, which was exported and used nowhere.
  it('keeps a stray .cache directory elsewhere in the tree and drops the lock at the root', async () => {
    const { withoutLockLines } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const status = ['?? .cache/', ' M .cache/gate.lock', '?? src/foo/.cache/', '?? src/ok.ts'].join('\n');
    expect(withoutLockLines(status, '.cache/gate.lock').split('\n')).toEqual(['?? src/foo/.cache/', '?? src/ok.ts']);
  });
});

describe('the section is held by the token at the moment of the write, and the claim is judged after it is taken', () => {
  // The owner's check before the write is the line the module says makes renaming a live token safe. Without a case that drops the token
  // between the hook and the write, deleting that check leaves every other test green - which is what B found.
  it('refuses the write when its token is gone by the time the write happens', async () => {
    const { takeOverStaleLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const judged = { pid: deadPid(), start: null, boot: null };
      fs.writeFileSync(repo.lock, `${judged.pid}\n`);
      const r = takeOverStaleLock(repo.lock, judged, process.pid, {
        beforeWrite: () => { fs.unlinkSync(`${repo.lock}.steal`); }, // another gate renamed the token away mid-section
      });
      expect(r.took).toBe(false);
      expect(r.blockedBy).toBe('token');
      expect(fs.existsSync(repo.lock)).toBe(false); // nothing was written: the gate did not hold the section any more
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });

  // Judging the record at the shared path and then taking it is the read-then-act this commit removes. The claim's contents are changed
  // after the rename, so a module that judged a copy read before the rename takes a lock it never judged.
  it('judges the record it claimed, not a copy read before the rename', async () => {
    const { takeOverStaleLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const judged = { pid: 999999, start: null, boot: null };
      fs.writeFileSync(repo.lock, '999999 - -\n');
      const r = takeOverStaleLock(repo.lock, judged, process.pid, {
        afterClaim: (claim: string) => { fs.writeFileSync(claim, '4242 - -\n'); },
      });
      expect(r.took).toBe(false); // the claimed record is not the one that was judged stale
      expect(r.blockedBy).toBe('changed');
      expect(fs.readFileSync(repo.lock, 'utf8')).toBe('4242 - -\n'); // and it went back untouched
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });

  // B's ground: putting a claim back must not replace a record another gate wrote in the meantime. rename(2) replaces the destination
  // and never returns EEXIST, so a rename here deletes the fresh record of the gate that has just taken the lock; link fails EEXIST and
  // this gate drops its copy instead.
  it('does not replace a record another gate wrote while the claim was out', async () => {
    const { takeOverStaleLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const judged = { pid: 999999, start: null, boot: null };
      fs.writeFileSync(repo.lock, '999999 - -\n');
      const fresh = `${process.pid} 111 boot-x\n`; // a second gate's fresh record, written in the window
      let claimPath: string | null = null;
      const r = takeOverStaleLock(repo.lock, judged, process.pid, {
        afterClaim: (claim: string) => { claimPath = claim; fs.writeFileSync(claim, '4242 - -\n'); fs.writeFileSync(repo.lock, fresh); },
      });
      expect(r.took).toBe(false);
      expect(fs.readFileSync(repo.lock, 'utf8'), "another gate's fresh record was replaced by the put-back").toBe(fresh);
      expect(fs.existsSync(claimPath as unknown as string)).toBe(false); // this gate's copy is dropped, not left behind
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });

  // The token is linked into place from a complete draft, so it is never observed empty. wx is openat(O_CREAT|O_EXCL) then a write, and
  // the token exists empty between those two syscalls; this case pins the draft-then-link order by looking at the instant between them.
  it('builds the token in a draft and links it into place, so the token never exists empty', async () => {
    const { takeStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      let seen: { draftExists: boolean; tokenExists: boolean; draftComplete: boolean } | null = null;
      const r = takeStealToken(token, process.pid, {
        afterTokenDraft: (draft: string, tok: string) => {
          seen = { draftExists: fs.existsSync(draft), tokenExists: fs.existsSync(tok), draftComplete: fs.readFileSync(draft, 'utf8').trim().split(/\s+/)[0] === String(process.pid) };
        },
      });
      expect(seen, 'the draft-then-link path ran').not.toBeNull();
      const at = seen as unknown as { draftExists: boolean; tokenExists: boolean; draftComplete: boolean };
      expect(at.draftComplete).toBe(true);
      expect(at.draftExists).toBe(true);
      expect(at.tokenExists, 'the token existed before it was linked, which is the empty-token window').toBe(false);
      expect(r.took).toBe(true);
      expect(fs.readFileSync(token, 'utf8').trim().split(/\s+/)[0]).toBe(String(process.pid));
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  });
});

describe('the two token put-backs are the lock put-back: link, and drop the copy when the path is taken', () => {
  // One case per site. The lock's put-back was the only one pinned, so the token's two could be changed back to rename with every test
  // still green - and a rename there replaces the token a second gate has just created, which is the removal this design exists to
  // stop. Each case has a second gate write its own live token while this gate's claim is out; the returning claim must not replace it.
  it("does not replace another gate's live token while the claim is out", async () => {
    const { takeStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    const mineOwner = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'ignore' }); // the token's live owner
    const otherOwner = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'ignore' }); // the second gate
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      fs.writeFileSync(token, `${mineOwner.pid} - -\n`); // a live gate's token: it will be claimed and put back
      const fresh = `${otherOwner.pid} - -\n`; // the token the second gate creates in the window
      let written = false;
      const r = takeStealToken(token, process.pid, {
        afterTokenClaim: () => { if (!written) { written = true; fs.writeFileSync(token, fresh); } },
      });
      expect(written, "the second gate's token was written while the claim was out").toBe(true);
      expect(r.took).toBe(false);
      expect(fs.readFileSync(token, 'utf8'), "the live-token put-back replaced another gate's token").toBe(fresh);
      expect(fs.existsSync(`${token}.${process.pid}.claim`)).toBe(false); // and this gate's copy is dropped, not left behind
    } finally { mineOwner.kill(); otherOwner.kill(); fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  it("does not replace another gate's token when putting back an unreadable one", async () => {
    const { takeStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    const otherOwner = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'ignore' });
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      fs.writeFileSync(token, ''); // the wedge: a token nothing owns
      const fresh = `${otherOwner.pid} - -\n`;
      let written = false;
      const r = takeStealToken(token, process.pid, {
        afterTokenClaim: () => { if (!written) { written = true; fs.writeFileSync(token, fresh); } },
      });
      expect(written).toBe(true);
      expect(r).toMatchObject({ took: false, unreadableToken: token });
      expect(fs.readFileSync(token, 'utf8'), "the unreadable-token put-back replaced another gate's token").toBe(fresh);
    } finally { otherOwner.kill(); fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});

describe('a filesystem failure in the put-back is reported, not read as a lost race', () => {
  // createToken three functions up already refuses to swallow anything but EEXIST. A bare catch at the put-back would answer 'changed' -
  // another gate took the path - for a filesystem that cannot link, so the run would blame a gate that was never there and never say the
  // tree failed. The failure here is a real one from the syscall: the claim is gone by the time the link runs, so link returns ENOENT,
  // which is not EEXIST and must come out. No chmod and no skip, so the case runs on every machine, root included.
  it('throws the ENOENT instead of answering that the record changed', async () => {
    const { takeOverStaleLock } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      fs.writeFileSync(repo.lock, '999999 - -\n');
      let thrown: (Error & { code?: string }) | null = null;
      try {
        takeOverStaleLock(repo.lock, { pid: 999999, start: null, boot: null }, process.pid, {
          // the claim reads differently from the judged record, so the put-back runs - and the copy it would link is already gone
          afterClaim: (claim: string) => { fs.writeFileSync(claim, '4242 - -\n'); fs.unlinkSync(claim); },
        });
      } catch (e) { thrown = e as Error & { code?: string }; }
      expect(thrown, 'a swallowed ENOENT reads as another gate having taken the path').not.toBeNull();
      expect(thrown?.code).toBe('ENOENT');
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});

describe('a release removes only its own token', () => {
  // releaseStealToken is one of the two removals that does not claim the path first: it reads the record and unlinks while holding
  // nothing. The read is safe only because the guard refuses when the record is not this process's. A gate whose token was taken over
  // must not delete the taker's token, or the taker's protection disappears the moment it starts relying on it.
  it('does not delete a token another gate has taken over', async () => {
    const { releaseStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'ignore' });
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      const theirs = `${other.pid} - -\n`; // a live gate's token, taken over from this one
      fs.writeFileSync(token, theirs);
      expect(releaseStealToken(token, process.pid), 'a release must refuse a token that is not its own').toBe(false);
      expect(fs.readFileSync(token, 'utf8'), "another gate's token was deleted by a release").toBe(theirs);
    } finally { other.kill(); fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  // The leftover: a second gate claiming this token renames it away, judges the record, finds this gate alive and links the record
  // back. A release that returns on the first empty read leaves that record at the token path, naming a gate that has already
  // released, and every later gate waits out the 80ms budget and refuses until that pid exits. The put-back is written from the
  // absent-path hook, which is the point in the claim where the other gate does it, so no interleaving is needed to ask the question.
  it('removes its own record when the claiming gate puts it back', async () => {
    const { releaseStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      const own = `${process.pid} - -\n`; // this gate's own record, the one the claimer puts back
      let putBack = false;
      const removed = releaseStealToken(token, process.pid, { afterAbsent: () => { putBack = true; fs.writeFileSync(token, own); } });
      expect(putBack, 'the release concluded on the first empty read, so the record a claiming gate puts back is left behind').toBe(true);
      expect(removed, 'a release must remove its own record when the claiming gate puts it back').toBe(true);
      expect(fs.existsSync(token), 'the token was left naming a gate that had already released it').toBe(false);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  // The limit of the rule above: only a record naming this process is removed. A record the other gate linked back that names the other
  // gate is that gate's token, and deleting it would drop the protection of a gate that is still holding the section.
  it("leaves a record the claiming gate put back that names another gate", async () => {
    const { releaseStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: 'ignore' });
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      const theirs = `${other.pid} - -\n`;
      const removed = releaseStealToken(token, process.pid, { afterAbsent: () => { fs.writeFileSync(token, theirs); } });
      expect(removed, "a release must not remove a record that names another gate").toBe(false);
      expect(fs.readFileSync(token, 'utf8'), "the other gate's token was deleted by a release").toBe(theirs);
    } finally { other.kill(); fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  // And the absent path is only taken when the token really is absent: a release that always waited would add the budget to every
  // ordinary takeover, which is the cost this fix is supposed to pay only in the contended case.
  it('does not wait when its own token is still in place', async () => {
    const { releaseStealToken } = await import(/* @vite-ignore */ path.join(realRoot, 'scripts', 'gate-lock.mjs'));
    const repo = makeRepo();
    try {
      fs.mkdirSync(path.dirname(repo.lock), { recursive: true });
      const token = `${repo.lock}.steal`;
      fs.writeFileSync(token, `${process.pid} - -\n`);
      let waited = false;
      const removed = releaseStealToken(token, process.pid, { afterAbsent: () => { waited = true; } });
      expect(waited, 'the release took the absent path with its own token in place').toBe(false);
      expect(removed).toBe(true);
      expect(fs.existsSync(token)).toBe(false);
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);
});
