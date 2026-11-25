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
 * `behavior` is 'none' so the legacy catalog switch never claims a legacy behaviour; the solver
 * binds the part's SDK electrical model through the parts registry instead (see spiceSolver).
 * The description states the accuracy label.
 */
export function partModuleToComponentDefinition(mod: PartModule): ComponentDefinition {
  const p = mod.part;
  const { width, height, pins } = p.geometry;
  const hasVariants = p.variants.length > 1;
  const defaultVariant = p.variants.find((v) => v.id === p.defaultVariant) ?? p.variants[0];
  return {
    kind: p.kind,
    name: p.name,
    partNumber: p.partNumber,
    category: (CATEGORIES as string[]).includes(p.category) ? (p.category as ComponentCategory) : 'Custom',
    description: `SDK part. Accuracy label: ${p.accuracy ?? 'unlabelled'}. Simulated via its SDK electrical model when present.`,
    packageStyle: 'pcb-module',
    width,
    height,
    bodyColor: '#334155',
    pins: pins.map((q) => ({ id: q.id, label: q.label, type: q.type, side: q.side ?? nearestSide(q.x, q.y, width, height), offset: q.x === 0 || q.x === width ? q.y : q.x, x: q.x, y: q.y })),
    datasheetUrl: p.source?.datasheetUrl ?? '',
    specs: { Accuracy: p.accuracy ?? 'unlabelled' },
    behavior: 'none',
    defaultProps: { ...(p.defaultProps ?? {}), ...(hasVariants ? { variantId: defaultVariant?.label } : {}) },
    ...(hasVariants ? { interactiveControls: [{ key: 'variantId', label: 'Module', kind: 'select' as const, options: p.variants.map((v) => v.label) }] } : {}),
  };
}

export const registeredPartDefinitions = (): ComponentDefinition[] => getRegisteredParts().map(partModuleToComponentDefinition);
