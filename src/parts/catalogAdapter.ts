import type { ComponentCategory, ComponentDefinition, PinSide } from '../types/circuit';
import type { PartModule } from './sdk';
import { getRegisteredParts } from './registry';

const CATEGORIES: ComponentCategory[] = [
  'Passives & Power', 'Semiconductors & Analog ICs', 'LEDs & Lighting', 'Displays', 'Switches & Inputs', 'Sensors',
  'Motors & Actuators', 'Logic, Memory & Expanders', 'Wireless, RFID & Comms', 'Prototyping & Instruments', 'Custom',
];

function nearestSide(x: number, y: number, w: number, h: number): PinSide {
  const d = { left: x, right: w - x, top: y, bottom: h - y };
  return (Object.keys(d) as PinSide[]).reduce((a, b) => (d[b] < d[a] ? b : a));
}

/**
 * Turn an SDK part into an editor catalog entry. Pin positions are copied exactly.
 * `behavior` is 'none': SDK electrical models are not connected to the simulator yet, so the picker
 * must not imply any simulated behaviour. The description states the accuracy label.
 */
export function partModuleToComponentDefinition(mod: PartModule): ComponentDefinition {
  const p = mod.part;
  const { width, height, pins } = p.geometry;
  return {
    kind: p.kind,
    name: p.name,
    partNumber: p.partNumber,
    category: (CATEGORIES as string[]).includes(p.category) ? (p.category as ComponentCategory) : 'Custom',
    description: `SDK part. Accuracy label: ${p.accuracy ?? 'unlabelled'}. Placed and wired in the editor; solver connection pending.`,
    packageStyle: 'pcb-module',
    width,
    height,
    bodyColor: '#334155',
    pins: pins.map((q) => ({ id: q.id, label: q.label, type: q.type, side: q.side ?? nearestSide(q.x, q.y, width, height), offset: q.x === 0 || q.x === width ? q.y : q.x, x: q.x, y: q.y })),
    datasheetUrl: p.source?.datasheetUrl ?? '',
    specs: { Accuracy: p.accuracy ?? 'unlabelled' },
    behavior: 'none',
    defaultProps: { ...(p.defaultProps ?? {}) },
  };
}

export const registeredPartDefinitions = (): ComponentDefinition[] => getRegisteredParts().map(partModuleToComponentDefinition);
