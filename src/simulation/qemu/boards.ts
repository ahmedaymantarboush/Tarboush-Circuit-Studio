// Which QEMU machine each Raspberry Pi board runs as, and the exact command line that starts it. Phase 1 of
// docs/PLAN-RASPBERRY-PI.md ("Pick a Pi OS image, boot raspi3b, see the boot log and a login prompt"), reduced to the part that
// decides anything: the machine, the disk, the serial line, and the board's own label string.
//
// Nothing in this file starts a machine, spawns a program, reads a file or opens a port. It turns a board id and an image path
// into an argv, or refuses with a reason. Starting it is the caller's job, on the Node side of the app.
//
// Three things are deliberately absent from the argv, each because a comment below says why:
//   - no `-m`: the raspi machines set the board's own RAM and exit if you pass a different size (hw/arm/raspi.c,
//     `raspi_machine_init`: `if (machine->ram_size != ram_size) { error_report("Invalid RAM size, should be %s", ...); exit(1); }`).
//     A number here would be a second opinion about a board that already knows its size.
//   - no `-netdev`/`-nic`: networking is Phase 3, and on these boards it is a virtual USB adapter, not the board's Ethernet
//     (docs/PLAN-RASPBERRY-PI.md). A command line with a network device in it would claim a network this phase does not build.
//   - no `-cpu`, `-smp` or `-kernel`: the machine picks the SoC and core count from the board revision
//     (hw/arm/raspi.c, `soc_property[]` and `cores_count`), and the image brings its own firmware and kernel.

import { QEMU_PROGRAMS } from './finder';

/** The QEMU machines the plan calls faithful: "A faithful board model (QEMU's raspi0, raspi1ap, raspi2b, raspi3b, raspi3ap)". */
export type QemuMachineName = 'raspi0' | 'raspi1ap' | 'raspi2b' | 'raspi3b' | 'raspi3ap';

/** The boards the plan gives a faithful model to: "Pi 1, 2, 3 and Zero fall in the first group." */
export type QemuBoardId = 'pi-zero' | 'pi-1a-plus' | 'pi-1b' | 'pi-2' | 'pi-3' | 'pi-3a-plus' | 'pi-zero-2-w';

/** The boards that have no faithful model and are not in this table: Pi 4 and Pi 5 run on the plan's own `virt` kernel (Phase 6/7). */
export type QemuVirtualBoardId = 'pi-4' | 'pi-5';

export interface QemuBoard {
  id: QemuBoardId;
  /** The model name the app shows, in the plan's words. */
  name: string;
  /** The QEMU machine this board runs as. For the two approximated boards this is the neighbouring model's machine. */
  machine: QemuMachineName;
  /** Set when the plan says the board has no QEMU machine of its own: the board id it is approximated by. */
  approximatedBy?: QemuBoardId;
  /** The plan's exact label string for this model ("Exact strings, because the label is the promise"). */
  label: string;
  /** Which program the app prefers by default. Both binaries carry every raspi machine and only the default CPU
   * differs, so this is a preference the caller may override, not a restriction. */
  bits: 32 | 64;
}

/**
 * The seven boards of the faithful group. The machine names come from the plan's list; the labels are the plan's strings
 * verbatim, and two of them say "Approximated" because those boards have no machine of their own in QEMU.
 */
export const QEMU_BOARDS: Record<QemuBoardId, QemuBoard> = {
  'pi-zero': {
    id: 'pi-zero',
    name: 'Pi Zero',
    machine: 'raspi0',
    label: 'Emulated Raspberry Pi board model (QEMU). Runs real Raspberry Pi OS images. Slow. No PWM. Not cycle-exact.',
    bits: 32,
  },
  'pi-1a-plus': {
    id: 'pi-1a-plus',
    name: 'Pi 1 A+',
    machine: 'raspi1ap',
    label: 'Emulated Raspberry Pi board model (QEMU). Runs real Raspberry Pi OS images. Slow. No PWM. Not cycle-exact.',
    bits: 32,
  },
  'pi-1b': {
    id: 'pi-1b',
    name: 'Pi 1 B',
    machine: 'raspi1ap',
    approximatedBy: 'pi-1a-plus',
    label: 'Approximated by the Pi 1 A+ model. Ethernet is virtual.',
    bits: 32,
  },
  'pi-2': {
    id: 'pi-2',
    name: 'Pi 2',
    machine: 'raspi2b',
    label:
      'Emulated Raspberry Pi board model (QEMU). Runs real Raspberry Pi OS images. Slow. No PWM. Not cycle-exact. Network is a virtual USB adapter.',
    bits: 32,
  },
  'pi-3': {
    id: 'pi-3',
    name: 'Pi 3',
    machine: 'raspi3b',
    label:
      'Emulated Raspberry Pi board model (QEMU). Runs real Raspberry Pi OS images. Slow. No PWM. Not cycle-exact. Network is a virtual USB adapter.',
    bits: 64,
  },
  'pi-3a-plus': {
    id: 'pi-3a-plus',
    name: 'Pi 3 A+',
    machine: 'raspi3ap',
    label:
      'Emulated Raspberry Pi board model (QEMU). Runs real Raspberry Pi OS images. Slow. No PWM. Not cycle-exact. Network is a virtual USB adapter.',
    bits: 64,
  },
  'pi-zero-2-w': {
    id: 'pi-zero-2-w',
    name: 'Pi Zero 2 W',
    machine: 'raspi3ap',
    approximatedBy: 'pi-3a-plus',
    label: 'Approximated by the Pi 3 A+ model. No Wi-Fi hardware: networking is virtual.',
    bits: 64,
  },
};

/** The two boards this table refuses to start, with the plan's labels for the machine they get instead. */
export interface QemuVirtualBoard {
  name: string;
  label: string;
  /** The plan phase that builds the machine this board runs on instead of a raspi machine. */
  phase: 6 | 7;
  /** One sentence a board's owner can act on: what QEMU does have, what it does not, and what this build does instead. */
  why: string;
}

export const QEMU_VIRTUAL_BOARDS: Record<QemuVirtualBoardId, QemuVirtualBoard> = {
  'pi-4': {
    name: 'Pi 4',
    phase: 6,
    label:
      'Pi 4-compatible virtual machine. Runs Raspberry Pi OS software on our kernel. Not the Pi 4 board: no VideoCore, no real GPIO hardware. USB devices are passed through from your computer.',
    why:
      "QEMU has a Pi 4 machine (raspi4b) since 9.0, but it models USB 2 and not the Pi 4's USB 3, it has no PWM, and its PCIe root complex and Ethernet arrived only in later releases, so this build runs Pi 4 software on its own virtual machine instead.",
  },
  'pi-5': {
    name: 'Pi 5',
    phase: 7,
    label:
      'Software-compatible with Pi 5. Not hardware-faithful: no RP1 chip, no Pi 5 kernel. USB devices are passed through from your computer.',
    why:
      "QEMU has no Pi 5 machine at all - its newest Raspberry Pi board model is raspi4b - and nothing models the RP1 southbridge, so this build runs Pi 5 software on its own virtual machine instead.",
  },
};

/** The file name of a program path, on either separator, without a Windows .exe suffix. */
function programName(program: string): string {
  return program.split(/[\\/]/).pop()!.replace(/\.exe$/i, '');
}

/** The board, or undefined for an id this table does not carry. */
export function boardFor(id: string): QemuBoard | undefined {
  return (QEMU_BOARDS as Record<string, QemuBoard>)[id];
}

/**
 * Which QEMU program to start this board with. A preference, not a restriction: `config RASPI` in hw/arm/Kconfig is
 * `default y` with `depends on TCG && ARM`, so every raspi machine is built into both qemu-system-arm and qemu-system-aarch64.
 * The 64-bit boards prefer the aarch64 binary because that is the one whose default CPU is a 64-bit core.
 */
export function preferredProgram(board: QemuBoard): (typeof QEMU_PROGRAMS)[number] {
  return board.bits === 64 ? 'qemu-system-aarch64' : 'qemu-system-arm';
}

export interface QemuBootRequest {
  /** The image the user picked, as a path. Only a raw `.img` is accepted in this phase. */
  imagePath: string;
  /** The QEMU program the finder reported as ready. Defaults to the board's preferred program. */
  program?: string;
}

export type QemuBootPlan =
  /** A board with a faithful model, an image this phase can use, and a program to start it. */
  | { state: 'ready'; board: QemuBoard; program: string; imagePath: string; argv: string[] }
  /** Pi 4 or Pi 5: no faithful model, so no raspi machine and no argv. Phase 6/7 build these on `virt`. */
  | { state: 'no-faithful-model'; id: QemuVirtualBoardId; name: string; label: string; why: string }
  /** An id that is not a board in the plan at all. */
  | { state: 'unknown-board'; id: string }
  /** An image this phase cannot hand to QEMU, with the reason in the user's words. */
  | { state: 'unsupported-image'; imagePath: string; why: string }
  /** A program name that is not one of the QEMU programs the finder looks for. */
  | { state: 'unknown-program'; program: string };

/** True when the path ends in `.img`, ignoring case. The check is on the name only: this module reads no files. */
export function isRawImage(imagePath: string): boolean {
  return /\.img$/i.test(imagePath.trim());
}

/** QEMU's -drive parses its value as a comma-separated list of options, so a comma inside a path has to be doubled to
 * survive the parse. The path is the user's, so this is the app's job and not the user's. */
function doubledCommas(path: string): string {
  return path.replace(/,/g, ',,');
}

/**
 * The command line that boots `imagePath` as the board, or a refusal that says why not.
 *
 * The disk is attached with `if=sd` because the raspi machines create an SD card controller
 * (hw/arm/raspi.c sets `mc->auto_create_sdcard = true`, and hw/arm/Kconfig selects SDHCI). The serial line goes to stdio
 * because the boot log is what this phase is for: the caller reads the child's stdout and shows it in a panel.
 */
export function planBoot(id: string, request: QemuBootRequest): QemuBootPlan {
  const virtual = (QEMU_VIRTUAL_BOARDS as Record<string, QemuVirtualBoard>)[id];
  if (virtual) {
    return {
      state: 'no-faithful-model',
      id: id as QemuVirtualBoardId,
      name: virtual.name,
      label: virtual.label,
      why: `${virtual.why} That machine is not built yet: it is Phase ${virtual.phase} of the plan.`,
    };
  }
  const board = boardFor(id);
  if (!board) return { state: 'unknown-board', id };

  const program = request.program ?? preferredProgram(board);
  // The finder reports a path ("/usr/bin/qemu-system-aarch64"), not a bare name, so the name is what is compared. A program that
  // is not one of QEMU's two system emulators is still refused, whatever directory it is in.
  if (!(QEMU_PROGRAMS as readonly string[]).includes(programName(program))) return { state: 'unknown-program', program };

  const imagePath = request.imagePath.trim();
  if (!imagePath) {
    return { state: 'unsupported-image', imagePath, why: 'No image was picked. A Raspberry Pi OS image is needed before this board can start.' };
  }
  if (!isRawImage(imagePath)) {
    return {
      state: 'unsupported-image',
      imagePath,
      why: `This phase starts a raw .img image, and ${imagePath} is not one. A compressed image is not unpacked for you yet.`,
    };
  }

  return {
    state: 'ready',
    board,
    program,
    imagePath,
    argv: [
      '-machine', board.machine,
      '-drive', `file=${doubledCommas(imagePath)},format=raw,if=sd`,
      '-display', 'none',
      '-serial', 'stdio',
      '-no-reboot',
    ],
  };
}

/**
 * One plain sentence for a ready plan: which board, as which machine, with which image. It is the line the app can show next to
 * a start button. It does not say the board is running, because this function has started nothing.
 */
export function describePlan(plan: QemuBootPlan): string {
  switch (plan.state) {
    case 'ready':
      return `${plan.board.name} starts as QEMU's ${plan.board.machine} machine with ${plan.program} and the image at ${plan.imagePath}. ${plan.board.label}`;
    case 'no-faithful-model':
      return `${plan.name}: ${plan.label}`;
    case 'unknown-board':
      return `There is no Raspberry Pi board called "${plan.id}" in this build.`;
    case 'unsupported-image':
      return plan.why;
    case 'unknown-program':
      return `${plan.program} is not a QEMU program this app looks for.`;
  }
}
