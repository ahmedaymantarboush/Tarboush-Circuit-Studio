// The QEMU board table and boot command line (Phase 1 of docs/PLAN-RASPBERRY-PI.md). Pure logic: no QEMU is installed here and
// nothing is started. The label strings are asserted against the plan's own text, so a reworded label fails this file rather than
// quietly changing what the app promises about a board.
import { describe, expect, it } from 'vitest';
import {
  QEMU_BOARDS, QEMU_VIRTUAL_BOARDS, boardFor, describePlan, isRawImage, planBoot, preferredProgram,
} from '../simulation/qemu/boards';

const IMG = '/home/user/2026-05-13-raspios-bookworm-armhf.img';

describe('the faithful board group', () => {
  it('carries exactly the five machines the plan calls faithful', () => {
    const machines = new Set(Object.values(QEMU_BOARDS).map((b) => b.machine));
    expect([...machines].sort()).toEqual(['raspi0', 'raspi1ap', 'raspi2b', 'raspi3ap', 'raspi3b']);
  });

  it('gives each board a machine from that list', () => {
    for (const board of Object.values(QEMU_BOARDS)) {
      expect(['raspi0', 'raspi1ap', 'raspi2b', 'raspi3b', 'raspi3ap']).toContain(board.machine);
      expect(board.id).toBe(boardFor(board.id)?.id);
    }
  });

  it("uses the plan's label strings word for word", () => {
    const emulated =
      'Emulated Raspberry Pi board model (QEMU). Runs real Raspberry Pi OS images. Slow. No PWM. Not cycle-exact.';
    const withNetwork = `${emulated} Network is a virtual USB adapter.`;
    expect(QEMU_BOARDS['pi-zero'].label).toBe(emulated);
    expect(QEMU_BOARDS['pi-1a-plus'].label).toBe(emulated);
    expect(QEMU_BOARDS['pi-2'].label).toBe(withNetwork);
    expect(QEMU_BOARDS['pi-3'].label).toBe(withNetwork);
    expect(QEMU_BOARDS['pi-3a-plus'].label).toBe(withNetwork);
    expect(QEMU_BOARDS['pi-1b'].label).toBe('Approximated by the Pi 1 A+ model. Ethernet is virtual.');
    expect(QEMU_BOARDS['pi-zero-2-w'].label).toBe('Approximated by the Pi 3 A+ model. No Wi-Fi hardware: networking is virtual.');
  });

  it('marks the two approximated boards as approximated, and only those', () => {
    const approximated = Object.values(QEMU_BOARDS).filter((b) => b.approximatedBy);
    expect(approximated.map((b) => b.id).sort()).toEqual(['pi-1b', 'pi-zero-2-w']);
    for (const board of approximated) expect(board.label.startsWith('Approximated')).toBe(true);
    expect(QEMU_BOARDS['pi-1b'].machine).toBe('raspi1ap');
    expect(QEMU_BOARDS['pi-zero-2-w'].machine).toBe('raspi3ap');
    // The board it is approximated by is a real entry, so the label can name it.
    for (const board of approximated) expect(boardFor(board.approximatedBy ?? '')).toBeDefined();
  });

  it('never calls a board cycle-exact or promise-free of the slow warning', () => {
    for (const board of Object.values(QEMU_BOARDS)) {
      if (board.label.includes('cycle-exact')) expect(board.label).toContain('Not cycle-exact');
      if (!board.approximatedBy) {
        expect(board.label).toContain('Slow');
        expect(board.label).toContain('No PWM');
      }
    }
  });
});

describe('planBoot', () => {
  it('builds the command line for a Pi 3: machine, disk, serial, no reboot', () => {
    const plan = planBoot('pi-3', { imagePath: IMG });
    expect(plan.state).toBe('ready');
    if (plan.state !== 'ready') throw new Error('expected a ready plan');
    expect(plan.program).toBe('qemu-system-aarch64');
    expect(plan.imagePath).toBe(IMG);
    expect(plan.argv).toEqual([
      '-machine', 'raspi3b',
      '-drive', `file=${IMG},format=raw,if=sd`,
      '-display', 'none',
      '-serial', 'stdio',
      '-no-reboot',
    ]);
  });

  it('passes no memory size, because the raspi machine owns it', () => {
    // hw/arm/raspi.c raspi_machine_init: `if (machine->ram_size != ram_size) { error_report("Invalid RAM size..."); exit(1); }`
    for (const id of Object.keys(QEMU_BOARDS)) {
      const plan = planBoot(id, { imagePath: IMG });
      expect(plan.state).toBe('ready');
      if (plan.state !== 'ready') throw new Error('expected a ready plan');
      expect(plan.argv).not.toContain('-m');
      expect(plan.argv.some((a) => /^-m\d/.test(a))).toBe(false);
    }
  });

  it('claims no network, because this phase builds none', () => {
    for (const id of Object.keys(QEMU_BOARDS)) {
      const plan = planBoot(id, { imagePath: IMG });
      if (plan.state !== 'ready') throw new Error('expected a ready plan');
      for (const flag of ['-netdev', '-nic', '-net', '-device']) expect(plan.argv).not.toContain(flag);
    }
  });

  it('refuses Pi 4 and Pi 5 with their own label and no command line', () => {
    for (const id of ['pi-4', 'pi-5'] as const) {
      const plan = planBoot(id, { imagePath: IMG });
      expect(plan.state).toBe('no-faithful-model');
      if (plan.state !== 'no-faithful-model') throw new Error('expected a refusal');
      expect(plan.label).toBe(QEMU_VIRTUAL_BOARDS[id].label);
      expect(plan.why).toContain('virtual machine');
      expect(plan).not.toHaveProperty('argv');
    }
    expect(QEMU_VIRTUAL_BOARDS['pi-4'].label).toContain('Not the Pi 4 board');
    expect(QEMU_VIRTUAL_BOARDS['pi-5'].label).toContain('Not hardware-faithful');
  });

  it('refuses an id that is not a board', () => {
    expect(planBoot('pi-400', { imagePath: IMG })).toEqual({ state: 'unknown-board', id: 'pi-400' });
    expect(planBoot('', { imagePath: IMG }).state).toBe('unknown-board');
  });

  it('accepts a raw .img only, and says why for anything else', () => {
    expect(isRawImage('/x/pios.img')).toBe(true);
    expect(isRawImage('/x/PIOS.IMG')).toBe(true);
    for (const bad of ['/x/pios.img.xz', '/x/pios.zip', '/x/pios', '']) {
      const plan = planBoot('pi-3', { imagePath: bad });
      expect(plan.state).toBe('unsupported-image');
      if (plan.state !== 'unsupported-image') throw new Error('expected a refusal');
      expect(plan.why.length).toBeGreaterThan(20);
    }
  });

  it('doubles a comma in the image path, because -drive reads its value as a comma-separated list', () => {
    const path = '/home/ahmed/My Images/pi os, bookworm.img';
    const plan = planBoot('pi-2', { imagePath: path });
    if (plan.state !== 'ready') throw new Error('expected a ready plan');
    // QEMU parses "file=...,format=raw,if=sd" as options separated by commas, so an undoubled comma in the path would end
    // the filename at "pi os" and read " bookworm.img" as an option. A doubled comma is QEMU's escape for a literal one.
    expect(plan.argv[3]).toBe('file=/home/ahmed/My Images/pi os,, bookworm.img,format=raw,if=sd');
    expect(plan.argv.filter((a) => a.includes('pi os'))).toHaveLength(1);
  });

  it('tells a Pi 4 owner what QEMU actually has, and never says there is no Pi 4 machine', () => {
    const plan = planBoot('pi-4', { imagePath: IMG });
    if (plan.state !== 'no-faithful-model') throw new Error('expected a refusal');
    expect(plan.why).toContain('raspi4b');
    expect(plan.why).toContain('Phase 6');
    expect(plan.why).not.toMatch(/no faithful Pi 4 model|no Pi 4 model/i);
    const five = planBoot('pi-5', { imagePath: IMG });
    if (five.state !== 'no-faithful-model') throw new Error('expected a refusal');
    expect(five.why).toContain('Phase 7');
  });

  it('accepts the path the finder reports, and still refuses a program that is not QEMU', () => {
    // findQemu returns a path such as /usr/bin/qemu-system-aarch64, so the name is what has to be recognised.
    for (const program of ['/usr/bin/qemu-system-aarch64', '/opt/qemu/bin/qemu-system-arm', 'C:\\qemu\\qemu-system-aarch64.exe']) {
      const plan = planBoot('pi-3', { imagePath: IMG, program });
      expect(plan.state).toBe('ready');
      if (plan.state === 'ready') expect(plan.program).toBe(program);
    }
    for (const program of ['/usr/bin/qemu', '/usr/bin/qemu-img', '/usr/bin/not-qemu-system-arm']) {
      expect(planBoot('pi-3', { imagePath: IMG, program })).toEqual({ state: 'unknown-program', program });
    }
  });

  it('takes the program the finder found, and refuses one it does not know', () => {
    const withArm = planBoot('pi-3', { imagePath: IMG, program: 'qemu-system-arm' });
    if (withArm.state !== 'ready') throw new Error('expected a ready plan');
    expect(withArm.program).toBe('qemu-system-arm');
    expect(planBoot('pi-3', { imagePath: IMG, program: 'qemu' })).toEqual({ state: 'unknown-program', program: 'qemu' });
  });

  it('prefers the aarch64 program for the 64-bit boards and the arm one for the rest', () => {
    expect(preferredProgram(QEMU_BOARDS['pi-3'])).toBe('qemu-system-aarch64');
    expect(preferredProgram(QEMU_BOARDS['pi-zero-2-w'])).toBe('qemu-system-aarch64');
    expect(preferredProgram(QEMU_BOARDS['pi-zero'])).toBe('qemu-system-arm');
    expect(preferredProgram(QEMU_BOARDS['pi-1b'])).toBe('qemu-system-arm');
  });
});

describe('describePlan', () => {
  it('names the board, the machine and the image without claiming it is running', () => {
    const plan = planBoot('pi-3', { imagePath: IMG });
    const line = describePlan(plan);
    expect(line).toContain('Pi 3');
    expect(line).toContain('raspi3b');
    expect(line).toContain(IMG);
    expect(line).toContain('Not cycle-exact');
    expect(line.toLowerCase()).not.toContain('running');
    expect(line.toLowerCase()).not.toContain('started');
  });

  it('gives a line for every refusal', () => {
    for (const plan of [
      planBoot('pi-5', { imagePath: IMG }),
      planBoot('pi-400', { imagePath: IMG }),
      planBoot('pi-3', { imagePath: '/x/pios.zip' }),
      planBoot('pi-3', { imagePath: IMG, program: 'qemu' }),
    ]) {
      expect(describePlan(plan).length).toBeGreaterThan(10);
    }
  });
});
