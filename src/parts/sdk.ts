/**
 * Component SDK: one declarative file per part.
 *
 *   src/parts/<kind>/part.ts      default export = definePart({...})       (required)
 *   src/parts/<kind>/behavior.ts  default export = defineBehavior({...})   (optional, bus/behavioral parts)
 *   docs/validation/<kind>.md     validation card, checked by `npm run gate`
 *
 * No core file needs editing: src/parts/registry.ts finds every part.ts / behavior.ts by glob.
 */
import {
  ACCURACY_LABELS,
  validatePartDefinition,
  type PartDefinition,
  type PartValidationError,
} from './partSchema';
import type { KernelParams, ParamSource, SubcircuitElement } from '../simulation/models/types';
import { validateElectrical } from '../simulation/models/validate';

/** Electrical model as a SPICE subcircuit. `pinOrder` lists part pin ids in .subckt node order. */
export interface SpiceElectrical {
  type: 'spice';
  subckt: string;
  netlist: string;
  pinOrder: string[];
  /** File name of the vendor model when the netlist is a transcription of it (needed for `vendor-model`). */
  vendorModelFile?: string;
}

/** Primitive: one built-in solver kernel covers the part (resistor, capacitor, led-pwl, ...). */
export interface PrimitiveElectrical {
  type: 'primitive';
  kernel: string;
  params?: KernelParams;
}

/** Structured subcircuit: internal netlist of kernel elements, pins mapped by pin id. */
export interface SubcircuitElectrical {
  type: 'subcircuit';
  nodes: string[];
  elements: SubcircuitElement[];
  /** external pin id -> internal node name */
  pinMap: Record<string, string>;
}

/** Behavioral / bus device: logic lives in behavior.ts. */
export interface BehavioralElectrical {
  type: 'behavioral';
  bus?: 'i2c' | 'spi' | 'uart' | 'i2s' | 'onewire' | 'gpio' | 'analog';
  i2cAddress?: number;
  /** Supply pins and typical draw, fed into the power ledger (Simulation team). */
  supply?: { vccPin: string; gndPin: string; currentMa: ParamSource };
  /** Bus pins excluded from the analog matrix (documentation + future net hygiene). */
  busPins?: string[];
}

export type PartElectrical = PrimitiveElectrical | SubcircuitElectrical | SpiceElectrical | BehavioralElectrical;

export interface PartModule {
  part: PartDefinition;
  /** Required unless accuracy is `visual-only`. */
  electrical?: PartElectrical;
  /** What the model reports back (telemetry keys, fault ids) so panels stay generic. */
  claims?: { telemetry?: string[]; faults?: string[] };
}

/** Runtime behaviour hook for behavioral parts. Kept deliberately small; the solver contract extends it. */
export interface BehaviorContext {
  props: Record<string, unknown>;
  /** Read a pin voltage (V). */
  readPin(pinId: string): number;
  /** Drive a pin to a voltage (V) through an output resistance (ohm). */
  drivePin(pinId: string, volts: number, ohms?: number): void;
  /** Simulated time in seconds. */
  now: number;
}
export interface PartBehavior {
  /** Called once per solver step. */
  step(ctx: BehaviorContext): void;
  reset?(): void;
}
export interface BehaviorModule {
  create(props: Record<string, unknown>): PartBehavior;
}

export const definePart = (m: PartModule): PartModule => m;
export const defineBehavior = (m: BehaviorModule): BehaviorModule => m;

export const KIND_PATTERN = /^[a-z][a-z0-9-]*$/;

export interface SdkError {
  code: string;
  message: string;
}

export function validatePartModule(mod: PartModule, folder?: string): SdkError[] {
  const errs: SdkError[] = [];
  const err = (code: string, message: string) => errs.push({ code, message });
  const p = mod.part;

  if (!KIND_PATTERN.test(p.kind)) err('bad-kind', `kind "${p.kind}" must be lowercase letters, digits and dashes`);
  if (folder !== undefined && folder !== p.kind) err('folder-kind-mismatch', `folder "${folder}" must equal kind "${p.kind}"`);
  for (const e of validatePartDefinition(p) as PartValidationError[]) err(e.code, e.message);

  if (!p.accuracy) err('missing-accuracy', 'accuracy label is required (vendor-model, generic-model, ideal, visual-only)');
  else if (!(ACCURACY_LABELS as readonly string[]).includes(p.accuracy)) err('bad-accuracy', `unknown accuracy "${p.accuracy}"`);
  if (!p.source?.datasheetUrl) err('missing-datasheet', 'source.datasheetUrl is required');
  if (!p.views.realistic || !p.views.schematic) err('missing-view', 'both realistic and schematic views are required');

  const e = mod.electrical;
  if (p.accuracy === 'visual-only') {
    if (e) err('visual-only-has-model', 'a visual-only part must not declare an electrical model');
  } else if (!e) {
    err('missing-electrical', `accuracy "${p.accuracy}" needs an electrical model`);
  }
  if (e?.type === 'spice') {
    const ids = [...p.geometry.pins.map((x) => x.id)].sort().join('|');
    if ([...e.pinOrder].sort().join('|') !== ids) err('spice-pin-mismatch', 'spice.pinOrder must list exactly the part pin ids');
    const re = new RegExp(`^\\s*\\.subckt\\s+${e.subckt}\\b`, 'im');
    if (!re.test(e.netlist)) err('spice-no-subckt', `netlist has no ".subckt ${e.subckt}"`);
    if (!/^\s*\.ends\b/im.test(e.netlist)) err('spice-no-ends', 'netlist has no ".ends"');
    if (p.accuracy === 'vendor-model' && !e.vendorModelFile) err('vendor-needs-file', 'vendor-model requires spice.vendorModelFile');
  }
  if (p.accuracy === 'vendor-model' && e && e.type !== 'spice' && e.type !== 'behavioral') err('vendor-needs-model', 'vendor-model needs a model');
  if (e?.type === 'behavioral' && e.bus === 'i2c' && (e.i2cAddress === undefined || e.i2cAddress < 0x08 || e.i2cAddress > 0x77)) {
    err('bad-i2c-address', 'i2c parts need i2cAddress in 0x08..0x77');
  }
  // Simulation team: pin/kernel/capability validation of the electrical block.
  if (e) for (const ve of validateElectrical(p, e)) err(ve.code, ve.message);
  return errs;
}
