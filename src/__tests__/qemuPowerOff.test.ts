// The guest power off (Phase 1 of docs/PLAN-RASPBERRY-PI.md: "power off cleanly"). No QEMU and no Pi OS image exist in this box, so
// the machine is fed lines directly, and one case runs a real shell script through a real pipe: a stand-in guest that asks for a
// login, reads the answer, and reports what it was sent.
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PowerOffSession, describePowerOff, powerOffGuest, type PowerOffOutcome } from '../simulation/qemu/poweroff';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pi-poweroff-'));
  dirs.push(dir);
  return dir;
}

/** A session that records what it was told to send. */
function recording(user = 'pi', password = 'raspberry') {
  const sent: string[] = [];
  const session = new PowerOffSession({ send: (line) => sent.push(line), user, password });
  return { sent, session };
}

describe('the login and the shell prompt', () => {
  it('logs in, then asks for a power off', () => {
    const { sent, session } = recording();
    session.feed('raspberrypi login: ');
    expect(sent).toEqual(['pi']);
    session.feed('Password: ');
    expect(sent).toEqual(['pi', 'raspberry']);
    session.feed('pi@raspberrypi:~$ ');
    expect(sent).toEqual(['pi', 'raspberry', 'sudo poweroff']);
    expect(session.done()).toEqual(['login', 'password', 'shell', 'poweroff']);
  });

  it('answers a prompt that has a space before the sigil', () => {
    // Some images print "pi@raspberrypi:~ $ ". Missing that prompt is not a failed power off, it is a minute-long stall on every
    // stop, so it is worth its own case.
    const { sent, session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~ $ ');
    expect(sent).toEqual(['pi', 'raspberry', 'sudo poweroff']);
  });

  it('does not fire on a line that merely ends in a sigil', () => {
    const { sent, session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('Last login: Tue May 13 from 10.0.0.2 $');
    expect(sent).toEqual(['pi', 'raspberry']);
  });

  it('uses plain poweroff when the shell is already root', () => {
    const { sent, session } = recording('root', '');
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('root@raspberrypi:~# ');
    expect(sent[2]).toBe('poweroff');
  });

  it('recognises a prompt that arrived with colour around it', () => {
    const { sent, session } = recording();
    session.feed('\u001B[32mraspberrypi login: \u001B[0m');
    expect(sent).toEqual(['pi']);
  });

  it('ignores ordinary boot lines before the prompt', () => {
    const { sent, session } = recording();
    for (const line of ['[    0.000000] Booting Linux on physical CPU 0x0', '[  OK  ] Started Serial Getty on ttyAMA0.', '']) session.feed(line);
    expect(sent).toEqual([]);
    expect(session.done()).toEqual([]);
  });

  it('does not take a line that merely ends in $ or # for a shell prompt', () => {
    const { sent, session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    // The motd and the last-login notice print after the password, and either can end in the character a prompt ends in.
    session.feed('Last login: Thu Dec 10 09:12:33 2026 from 192.168.1.5#\n');
    session.feed('Debian GNU/Linux 12 raspberrypi ttyAMA0 $\n');
    expect(sent).toEqual(['pi', 'raspberry']);
    expect(session.done()).toEqual(['login', 'password']);
    session.feed('pi@raspberrypi:~$ ');
    expect(sent).toEqual(['pi', 'raspberry', 'sudo poweroff']);
  });
});

describe('the outcomes', () => {
  it('reports a clean power down only after the guest says it halted', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~$ ');
    expect(session.result()).toBeUndefined();
    session.feed('[  120.5] reboot: Power down');
    expect(session.result()).toEqual({ how: 'guest', steps: ['login', 'password', 'shell', 'poweroff'], via: 'halt' });
    expect(describePowerOff(session.result()!)).toBe('The board powered itself down, so the image on disk is as the guest left it.');
  });

  it('treats a halt message before the command as nothing of the sort', () => {
    const { session } = recording();
    session.feed('System halted');
    expect(session.result()).toBeUndefined();
  });

  it('reads no refusal out of a boot log it has not asked anything', () => {
    const { sent, session } = recording();
    for (const line of [
      '[   12.345678] systemd[1]: Failed to start Serial Getty on ttyAMA0: Permission denied',
      '[   12.401122] rc.local[512]: /etc/rc.local: 9: /opt/thing: command not found',
      '[   12.900311] CRON[600]: pam_unix(cron:session): Authentication failure',
    ]) session.feed(`${line}\n`);
    expect(session.result()).toBeUndefined();
    expect(sent).toEqual([]);
    expect(session.done()).toEqual([]);
  });

  it('still reads a Permission denied as a refusal once the command has gone out', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~$ ');
    session.feed('[  121.0] sudo: unable to execute /usr/sbin/poweroff: Permission denied\n');
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
    if (outcome?.how === 'refused') expect(outcome.why).toContain('Permission denied');
  });

  it('reports a refused login rather than waiting for the clock', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('Login incorrect');
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
    if (outcome?.how === 'refused') expect(outcome.why).toContain('Login incorrect');
  });

  it('gives up when the guest keeps asking for a login', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    // A guest that prints the login prompt again and again, without ever saying the login was wrong.
    for (let i = 0; i < 2; i++) session.feed('raspberrypi login: ');
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
    if (outcome?.how === 'refused') expect(outcome.why).toContain('3 times');
  });

  it('reports a refused sudo', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~$ ');
    session.feed('pi is not in the sudoers file.  This incident will be reported.');
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
  });

  it('says the board stopped before it could be asked, when it exits early', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.exited();
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
    if (outcome?.how === 'refused') expect(outcome.why).toContain('stopped before');
  });

  it('records an exit after the command as an exit, not as a halt the guest never printed', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~$ ');
    session.exited(0);
    const outcome = session.result();
    expect(outcome).toEqual({ how: 'guest', steps: ['login', 'password', 'shell', 'poweroff'], via: 'exit' });
    // A crashed QEMU and a caller that killed the process exit too, so the sentence says only what it saw.
    expect(describePowerOff(outcome!)).toBe('The board stopped after the power off was sent, so the guest had its chance to shut down cleanly.');
    expect(describePowerOff(outcome!)).not.toContain('powered itself down');
  });

  it('does not take a non-zero exit after the command as a shutdown', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~$ ');
    session.exited(9);
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
    if (outcome?.how === 'refused') expect(outcome.why).toContain('code 9');
  });

  it('does not take a signal after the command as a shutdown', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.feed('Password: ');
    session.feed('pi@raspberrypi:~$ ');
    session.exited(null, 'SIGKILL');
    const outcome = session.result();
    expect(outcome?.how).toBe('refused');
    if (outcome?.how === 'refused') expect(outcome.why).toContain('SIGKILL');
  });

  it('times out with the step it was waiting on, and does not call it a shutdown', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.timedOut();
    const outcome = session.result();
    expect(outcome?.how).toBe('timeout');
    if (outcome?.how === 'timeout') {
      expect(outcome.why).toContain('login');
      expect(outcome.why).toContain('stopped instead');
    }
  });

  it('keeps the first outcome', () => {
    const { session } = recording();
    session.feed('raspberrypi login: ');
    session.exited();
    session.timedOut();
    session.feed('raspberrypi login: ');
    expect(session.result()?.how).toBe('refused');
  });
});

describe('driving a real process through a pipe', () => {
  /** A stand-in guest: asks for a login, reads three lines, records them, then says it powered down. */
  function standInGuest(body: string): { script: string; record: string } {
    const dir = tmpDir();
    const record = join(dir, 'received.txt');
    const script = join(dir, 'guest.sh');
    writeFileSync(script, `#!/bin/sh\n${body.replace(/__RECORD__/g, record)}\n`);
    chmodSync(script, 0o755);
    return { script, record };
  }

  async function drive(script: string, timeoutMs = 3000): Promise<{ outcome: PowerOffOutcome; sent: string[] }> {
    // Detached, so the stand-in's own `sleep` dies with it: a killed shell would otherwise leave it running.
    const child = spawn(script, [], { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    const sent: string[] = [];
    const { session, result } = powerOffGuest({
      send: (line) => { sent.push(line); child.stdin.write(`${line}\n`); },
      user: 'pi',
      password: 'raspberry',
      timeoutMs,
    });
    // The session takes the stream as it arrives and keeps the unfinished tail itself, which is where a prompt lives.
    child.stdout.on('data', (chunk: Buffer) => session.feed(chunk.toString('utf8')));
    child.on('exit', (code, signal) => session.exited(code, signal));
    const outcome = await result;
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL');
    } catch {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }
    return { outcome, sent };
  }

  it('logs in and powers the guest down over a real pipe', async () => {
    const { script, record } = standInGuest(
      'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\n' +
      'printf "pi@raspberrypi:~$ "\nread cmd\nprintf "%s|%s|%s" "$user" "$pass" "$cmd" > __RECORD__\n' +
      'printf "[ 120.5] reboot: Power down\\n"\nexit 0',
    );
    const { outcome, sent } = await drive(script);
    expect(outcome).toMatchObject({ how: 'guest', via: 'halt' });
    expect(sent).toEqual(['pi', 'raspberry', 'sudo poweroff']);
    expect(readFileSync(record, 'utf8')).toBe('pi|raspberry|sudo poweroff');
  });

  it('reports a refused login from a real process instead of hanging', async () => {
    const { script } = standInGuest(
      'printf "raspberrypi login: "\nread user\nprintf "Password: "\nread pass\nprintf "Login incorrect\\nraspberrypi login: "\nsleep 5',
    );
    const { outcome } = await drive(script);
    expect(outcome.how).toBe('refused');
  });

  it('times out against a guest that never answers, and says it was stopped instead', async () => {
    const { script } = standInGuest('sleep 30');
    const { outcome } = await drive(script, 300);
    expect(outcome.how).toBe('timeout');
    expect(describePowerOff(outcome)).toContain('stopped instead');
  });
});

describe('the sentence', () => {
  it('does not claim a shutdown for a timeout or a refusal', () => {
    const guest = describePowerOff({ how: 'guest', steps: ['login', 'password', 'shell', 'poweroff'], via: 'halt' });
    expect(guest).toContain('powered itself down');
    const timeout = describePowerOff({ how: 'timeout', steps: ['login'], why: 'The guest never finished powering down after the login step, so it was stopped instead.' });
    expect(timeout).not.toContain('powered itself down');
    const refused = describePowerOff({ how: 'refused', steps: [], why: 'The guest answered: Login incorrect' });
    expect(refused).toContain('could not be powered down');
  });
});
