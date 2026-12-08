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
import { lockRefusal, releaseGateLock, releaseStealToken, removeIfSame, withoutLockLines } from '../../scripts/gate-lock.mjs';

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
      // the shape pin: the second gate was a working gate invocation - it is the lock, not a bad selection, that stopped it
      expect(second.stdout).not.toContain('=== gate: noop ===');
      expect(second.status).toBe(4);
      expect(second.stderr).toMatch(/another gate is running/i);
      expect(second.stderr).toContain(String(child.pid));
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
      expect(r.stdout).not.toContain('=== gate: noop ==='); // the shape pin: it did not run, so the lock was not taken
      expect(r.status).toBe(4);
      expect(fs.readFileSync(repo.lock, 'utf8')).toBe(stale); // and the stale lock is still there, not deleted under the stealer
    } finally { fs.rmSync(repo.dir, { recursive: true, force: true }); }
  }, 20000);

  // The integration half, in the shape the reviewer measured: many gates at once on one stale lock.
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

describe('a path two gates can write is removed only while it still carries the record judged stale', () => {
  const record = (pid: number) => `${pid} - -\n`;
  it('removes the file while it still carries the judged record', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-same-'));
    const f = path.join(dir, 'gate.lock');
    fs.writeFileSync(f, record(999999));
    expect(removeIfSame(f, { pid: 999999, start: null, boot: null })).toBe(true);
    expect(fs.existsSync(f)).toBe(false);
  });
  it('leaves a file that has changed since the read, so a fresh record is never deleted', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-same-'));
    const f = path.join(dir, 'gate.lock');
    fs.writeFileSync(f, record(4242));
    expect(removeIfSame(f, { pid: 999999, start: null, boot: null })).toBe(false);
    expect(fs.readFileSync(f, 'utf8')).toBe(record(4242));
  });
});

describe('a gate does not delete a steal token another gate now holds', () => {
  it('leaves the token when it carries another pid, and removes its own', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-token-'));
    const t = path.join(dir, 'gate.lock.steal');
    fs.writeFileSync(t, `${process.pid + 100000} - -\n`);
    expect(releaseStealToken(t, process.pid)).toBe(false);
    expect(fs.existsSync(t)).toBe(true);
    fs.writeFileSync(t, `${process.pid} - -\n`);
    expect(releaseStealToken(t, process.pid)).toBe(true);
    expect(fs.existsSync(t)).toBe(false);
  });
});

describe('a refusal says which state the lock is in', () => {
  it("a stale lock blocked by another gate's token says so, and does not call the dead pid a running gate", () => {
    const msg = lockRefusal({
      lockPath: '/t/.cache/gate.lock',
      result: { ok: false, holder: 999999, stale: { pid: 999999, reason: 'that process is gone' }, blockedBy: 'token' },
    });
    expect(msg).toContain('stale');
    expect(msg).toContain('no longer running');
    expect(msg).toContain('that process is gone');
    expect(msg).toContain('steal token');
    expect(msg).not.toContain('another gate is running on this tree');
  });
  it('a live holder still reads as another gate running', () => {
    const msg = lockRefusal({ lockPath: '/t/.cache/gate.lock', result: { ok: false, holder: 4242, stale: null, blockedBy: null } });
    expect(msg).toContain('another gate is running on this tree');
    expect(msg).toContain('4242');
  });
});

describe('the tree check drops the lock and nothing else', () => {
  it('keeps a stray .cache directory elsewhere in the tree and drops the lock at the root', () => {
    const status = ['?? .cache/', ' M .cache/gate.lock', '?? src/foo/.cache/', '?? src/ok.ts'].join('\n');
    expect(withoutLockLines(status, '.cache/gate.lock').split('\n')).toEqual(['?? src/foo/.cache/', '?? src/ok.ts']);
  });
});

describe("a gate whose lock was taken over leaves the taker's lock alone", () => {
  it('releases its own lock, refuses to release another gate\'s, and leaves no lock of its own behind', () => {
    // The question this pins: if another gate's finally deleted this gate's steal token, what happens to this gate's own lock when it
    // releases? The release checks the lock, not the token, so it removes its own and never the taker's, and the only lock left on the
    // tree is a live gate's, which that gate releases. It fails closed and leaves nothing stale of its own.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-release-'));
    const lock = path.join(dir, 'gate.lock');
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { stdio: 'ignore' });
    try {
      fs.writeFileSync(lock, `${process.pid} - -\n`);
      expect(releaseGateLock({ path: lock, pid: process.pid })).toBe(true);
      expect(fs.existsSync(lock)).toBe(false);
      fs.writeFileSync(lock, `${child.pid} - -\n`);
      expect(releaseGateLock({ path: lock, pid: process.pid })).toBe(false);
      expect(fs.readFileSync(lock, 'utf8')).toBe(`${child.pid} - -\n`);
    } finally { child.kill(); }
  });
});
