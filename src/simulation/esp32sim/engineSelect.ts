// Decides, per board, whether the optional esp32sim engine runs it. Pure logic: no Worker, no IPC, no file access here.
// The app probes the desktop status once at startup and calls setEsp32simStatus; a later step registers the factory that
// builds the Worker-backed runner. Until both exist, every board keeps the runner it had before.
import type { BoardDefinition, TcsBoard } from '../../types/circuit';
import type { BoardRunner } from '../mcuEmulators';
import type { PeripheralBusCallbacks } from '../cPythonRuntime';

export type Esp32Engine = 'esp32sim' | 'interpreter' | 'generic-hex' | 'not-esp32';
export interface Esp32simStatus { installed: boolean; commit?: string; license?: string; accuracyLabel?: string }
export type Esp32simFactory = (board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks) => BoardRunner | null;

/** Chips the pinned engine build supports. Source-mode boards are never listed: there is no ESP32 compiler in the app. */
const SUPPORTED_KINDS = new Set(['esp32-c3', 'esp32-c3-supermini']);

let status: Esp32simStatus = { installed: false };
let factory: Esp32simFactory | null = null;

export function setEsp32simStatus(s: Esp32simStatus | null | undefined): void {
  status = s && s.installed === true ? { installed: true, commit: s.commit, license: s.license, accuracyLabel: s.accuracyLabel } : { installed: false };
}
export function getEsp32simStatus(): Esp32simStatus { return status; }
export function registerEsp32simFactory(f: Esp32simFactory | null): void { factory = f; }
export function getEsp32simFactory(): Esp32simFactory | null { return factory; }

const isEsp32 = (def: BoardDefinition): boolean => def.kind.startsWith('esp32');
const hasImage = (b: TcsBoard): boolean => b.languageMode === 'hex' && !!b.firmwareBinary && b.firmwareBinary.totalBytes > 0;

export function chooseEsp32Engine(board: TcsBoard, def: BoardDefinition): Esp32Engine {
  if (!isEsp32(def)) return 'not-esp32';
  if (!hasImage(board)) return 'interpreter';
  if (status.installed && SUPPORTED_KINDS.has(def.kind)) return 'esp32sim';
  return 'generic-hex';
}

/** Words for the badge. Says which engine runs; null for boards this module does not decide. */
export function esp32simEngineName(engine: Esp32Engine, s: Esp32simStatus = status): string | null {
  switch (engine) {
    case 'esp32sim': return `esp32sim engine (${s.accuracyLabel || 'generic model'}, not cycle-exact hardware)`;
    case 'interpreter': return 'Source interpreter (not the real chip)';
    case 'generic-hex': return 'Limited built-in executor (generic, few instructions)';
    default: return null;
  }
}
