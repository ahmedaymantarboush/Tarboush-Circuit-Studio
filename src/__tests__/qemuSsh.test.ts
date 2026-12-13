// The SSH forward for an emulated board (Phase 2 of docs/PLAN-RASPBERRY-PI.md). Pure logic: the arguments and the command, never a
// connection. Nothing here starts QEMU or opens a socket.
import { describe, expect, it } from 'vitest';
import { appendForward, describeSshForward, sshCommand, sshForward } from '../simulation/qemu/ssh';

describe('turning a leased port into arguments', () => {
  it('forwards the leased loopback port to the guest sshd', () => {
    const forward = sshForward({ hostPort: 61000 });
    expect(forward).toEqual({
      state: 'ok',
      argv: ['-netdev', 'user,id=net0,hostfwd=tcp:127.0.0.1:61000-:22', '-device', 'usb-net,netdev=net0'],
      hostAddress: '127.0.0.1',
      hostPort: 61000,
      guestPort: 22,
      netdevId: 'net0',
    });
  });

  it('takes any port the lease registry can hand out, and only a number', () => {
    // The registry (ports.ts) decides the number; this file only turns it into arguments, so every port in its range is accepted
    // here and nothing about the lease is re-decided.
    for (const hostPort of [61000, 61099, 65535]) {
      const forward = sshForward({ hostPort });
      expect(forward.state).toBe('ok');
      if (forward.state !== 'ok') throw new Error('expected a forward');
      expect(forward.hostPort).toBe(hostPort);
    }
  });

  it('accepts localhost as loopback and normalises it, including case and surrounding space', () => {
    // The tolerance is tested rather than assumed: an untested normalisation is a line written from intent.
    for (const hostAddress of ['localhost', 'LOCALHOST', '  localhost  ', 'LocalHost', ' 127.0.0.1 ']) {
      const forward = sshForward({ hostPort: 61000, hostAddress });
      expect(forward.state).toBe('ok');
      if (forward.state !== 'ok') throw new Error('expected a forward');
      expect(forward.hostAddress).toBe('127.0.0.1');
      expect(forward.argv[1]).toContain('tcp:127.0.0.1:61000-:22');
    }
  });

  it('takes a different guest port and netdev id', () => {
    const forward = sshForward({ hostPort: 61001, guestPort: 2222, netdevId: 'pi-net' });
    if (forward.state !== 'ok') throw new Error('expected a forward');
    expect(forward.argv).toEqual(['-netdev', 'user,id=pi-net,hostfwd=tcp:127.0.0.1:61001-:2222', '-device', 'usb-net,netdev=pi-net']);
  });
});

describe('refusals', () => {
  it('refuses any address that is not loopback, and says why', () => {
    for (const hostAddress of ['0.0.0.0', '192.168.1.10', '10.0.0.5', '::1', '[::1]']) {
      const forward = sshForward({ hostPort: 61000, hostAddress });
      expect(forward.state).toBe('refused');
      if (forward.state !== 'refused') throw new Error('expected a refusal');
      expect(forward.why).toContain('only ever on loopback');
      expect(forward.why).toContain('separate choice');
    }
  });

  it('refuses a port it cannot forward', () => {
    for (const hostPort of [22, 80, 1023, 65536, -1, 61000.5, Number.NaN]) {
      const forward = sshForward({ hostPort });
      expect(forward.state).toBe('refused');
      if (forward.state !== 'refused') throw new Error('expected a refusal');
      expect(forward.why).toContain('not a host port this app can forward');
    }
  });

  it('refuses a guest port outside the range', () => {
    for (const guestPort of [0, 65536, 22.5]) {
      const forward = sshForward({ hostPort: 61000, guestPort });
      expect(forward.state).toBe('refused');
      if (forward.state !== 'refused') throw new Error('expected a refusal');
      expect(forward.why).toContain('not a port inside the guest');
    }
  });

  it('refuses a network device id QEMU would not take', () => {
    for (const netdevId of ['', 'net 0', 'net,0', '-net0']) {
      const forward = sshForward({ hostPort: 61000, netdevId });
      expect(forward.state).toBe('refused');
      if (forward.state !== 'refused') throw new Error('expected a refusal');
      expect(forward.why).toContain('not a usable network device id');
    }
  });
});

describe('using it', () => {
  it('appends the arguments after the ones a boot already has', () => {
    const boot = ['-machine', 'raspi3b', '-drive', 'file=/x.img,format=raw,if=sd', '-display', 'none', '-serial', 'stdio', '-no-reboot'];
    const forward = sshForward({ hostPort: 61000 });
    if (forward.state !== 'ok') throw new Error('expected a forward');
    const argv = appendForward(boot, forward);
    expect(argv.slice(0, boot.length)).toEqual(boot);
    expect(argv.slice(boot.length)).toEqual(forward.argv);
    // A refusal cannot be appended: it has no arguments, so the type does not allow the call that would configure nothing.
    expect('argv' in sshForward({ hostPort: 22 })).toBe(false);
  });

  it('builds the command the user types', () => {
    const forward = sshForward({ hostPort: 61000 });
    if (forward.state !== 'ok') throw new Error('expected a forward');
    expect(sshCommand(forward, 'pi')).toBe('ssh -p 61000 pi@127.0.0.1');
    expect(() => sshCommand(forward, '')).toThrow(/needs the user/);
  });

  it('says what was forwarded, or why it was not', () => {
    const ok = sshForward({ hostPort: 61007 });
    expect(describeSshForward(ok)).toBe('The board\'s port 22 is forwarded to this computer at 127.0.0.1:61007.');
    const refused = sshForward({ hostPort: 61000, hostAddress: '0.0.0.0' });
    expect(describeSshForward(refused)).toContain('only ever on loopback');
  });
});
