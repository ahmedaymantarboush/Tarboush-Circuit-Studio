/**
 * Shared part definition for Tarboush Circuit Studio.
 *
 * One `PartGeometry` (body size + pin positions) is the single source of truth for pin
 * positions. Both the realistic and the schematic-symbol renderer receive the same resolved
 * geometry, and the canvas wires attach to it, so switching view never moves a wire end.
 *
 * Accuracy labels say how far the electrical behaviour can be trusted:
 *  - vendor-model:  built from the vendor's datasheet / SPICE or behavioural model
 *  - generic-model: a standard textbook/generic model for the part class
 *  - ideal:         ideal element (e.g. ideal resistor, ideal switch)
 *  - visual-only:   drawn and wirable, no real electrical behaviour
 */
import type { PinType } from '../types/circuit';
import type { ComponentDefinition } from '../types/circuit';

export const ACCURACY_LABELS = ['vendor-model', 'generic-model', 'ideal', 'visual-only'] as const;
export type PartAccuracy = (typeof ACCURACY_LABELS)[number];

export type ViewStyle = 'realistic' | 'schematic';

export interface PartPin {
  id: string;
  label: string;
  type: PinType;
  /** Body-local position in px (origin = top-left of the body, before rotation). */
  x: number;
  y: number;
  /** Optional hint of which edge the pin leaves from; used for label placement only. */
  side?: 'left' | 'right' | 'top' | 'bottom';
}

export interface PartGeometry {
  width: number;
  height: number;
  pins: PartPin[];
}

export interface PartVariant {
  id: string;
  label: string;
  /** Prop overrides applied on top of the part's default props. */
  props?: Record<string, unknown>;
  /** Real body size in millimetres for this variant (from the datasheet). */
  bodyMm?: { width: number; height: number };
  /** Variant-specific pin positions. Must use exactly the same pin ids as the base part. */
  pins?: PartPin[];
}

export interface PartPhoto {
  file: string;
  /** Id of the row in the image ledger that records source and licence. Required for any real photo. */
  ledgerId?: string;
}

export interface PartViewSpec {
  /** Id of a drawing routine in the renderer registry (e.g. 'axial', 'dip-ic', 'resistor'). */
  id: string;
  photo?: PartPhoto;
}

export interface PartSource {
  datasheetUrl: string;
  /** Package dimensions taken from the datasheet. */
  dimensionsMm?: { width: number; height: number; pitchMm?: number };
}

export interface PartDefinition {
  kind: string;
  name: string;
  partNumber: string;
  category: string;
  /** Undefined means "not labelled yet". The coverage report counts those; nothing is guessed. */
  accuracy?: PartAccuracy;
  geometry: PartGeometry;
  variants: PartVariant[];
  defaultVariant?: string;
  defaultProps?: Record<string, unknown>;
  source?: PartSource;
  views: { realistic?: PartViewSpec; schematic?: PartViewSpec };
}

export interface PartValidationError {
  code:
    | 'bad-accuracy'
    | 'duplicate-pin'
    | 'pin-out-of-bounds'
    | 'bad-size'
    | 'variant-pin-mismatch'
    | 'duplicate-variant'
    | 'bad-default-variant'
    | 'photo-missing-ledger';
  message: string;
}

const BOUNDS_TOLERANCE_PX = 24;

export function validatePartDefinition(part: PartDefinition): PartValidationError[] {
  const errs: PartValidationError[] = [];
  const err = (code: PartValidationError['code'], message: string) => errs.push({ code, message });

  if (part.accuracy !== undefined && !(ACCURACY_LABELS as readonly string[]).includes(part.accuracy)) {
    err('bad-accuracy', `unknown accuracy label "${String(part.accuracy)}"`);
  }
  const { width, height, pins } = part.geometry;
  if (!(width > 0) || !(height > 0)) err('bad-size', `body size ${width}x${height} must be positive`);

  const checkPins = (list: PartPin[], where: string) => {
    const seen = new Set<string>();
    for (const p of list) {
      if (seen.has(p.id)) err('duplicate-pin', `${where}: duplicate pin id "${p.id}"`);
      seen.add(p.id);
      if (
        p.x < -BOUNDS_TOLERANCE_PX || p.y < -BOUNDS_TOLERANCE_PX ||
        p.x > width + BOUNDS_TOLERANCE_PX || p.y > height + BOUNDS_TOLERANCE_PX
      ) {
        err('pin-out-of-bounds', `${where}: pin "${p.id}" at (${p.x},${p.y}) is outside the ${width}x${height} body`);
      }
    }
  };
  checkPins(pins, 'base');

  const baseIds = [...pins.map((p) => p.id)].sort().join('|');
  const variantIds = new Set<string>();
  for (const v of part.variants) {
    if (variantIds.has(v.id)) err('duplicate-variant', `duplicate variant id "${v.id}"`);
    variantIds.add(v.id);
    if (v.pins) {
      checkPins(v.pins, `variant ${v.id}`);
      if ([...v.pins.map((p) => p.id)].sort().join('|') !== baseIds) {
        err('variant-pin-mismatch', `variant "${v.id}" must have exactly the base pin ids`);
      }
    }
  }
  if (part.defaultVariant !== undefined && !variantIds.has(part.defaultVariant)) {
    err('bad-default-variant', `default variant "${part.defaultVariant}" does not exist`);
  }
  for (const style of ['realistic', 'schematic'] as const) {
    const photo = part.views[style]?.photo;
    if (photo && !photo.ledgerId) err('photo-missing-ledger', `${style} view uses photo "${photo.file}" with no image-ledger id`);
  }
  return errs;
}

/* ------------------------------------------------------------------ pin geometry */

export function resolvePinLocal(_geometry: PartGeometry, pin: PartPin): { x: number; y: number } {
  return { x: pin.x, y: pin.y };
}

/** World position of a pin: same maths the canvas uses (rotation about the body centre). */
export function resolvePinWorld(
  geometry: PartGeometry,
  pin: PartPin,
  nodeX: number,
  nodeY: number,
  rotationDeg = 0
): { x: number; y: number } {
  return localToWorld(nodeX, nodeY, geometry.width, geometry.height, resolvePinLocal(geometry, pin), rotationDeg);
}

/** Rotate a body-local point about the body centre and translate it to the world. Used by the canvas too. */
export function localToWorld(
  nodeX: number,
  nodeY: number,
  width: number,
  height: number,
  local: { x: number; y: number },
  rotationDeg = 0
): { x: number; y: number } {
  if (!rotationDeg) return { x: nodeX + local.x, y: nodeY + local.y };
  const cx = width / 2;
  const cy = height / 2;
  const rad = (rotationDeg * Math.PI) / 180;
  const dx = local.x - cx;
  const dy = local.y - cy;
  return {
    x: nodeX + cx + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: nodeY + cy + dx * Math.sin(rad) + dy * Math.cos(rad),
  };
}

/** Stable string of body size and pin positions; two views are "the same geometry" iff these match. */
export function pinGeometrySignature(geometry: PartGeometry): string {
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  const pins = [...geometry.pins]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) => `${p.id}@${r(p.x)},${r(p.y)}`);
  return `${r(geometry.width)}x${r(geometry.height)}:${pins.join(';')}`;
}

/* ------------------------------------------------------------------ resolution */

export interface ResolveOptions {
  style: ViewStyle;
  variantId?: string;
  props?: Record<string, unknown>;
}

export interface ResolvedPart {
  style: ViewStyle;
  variantId: string | undefined;
  geometry: PartGeometry;
  props: Record<string, unknown>;
  bodyMm?: { width: number; height: number };
}

/**
 * Resolve a part for drawing. The view style never influences geometry: only the variant does.
 * Unknown variant ids fall back to the default variant (or the first one).
 */
export function resolvePartForRender(part: PartDefinition, opts: ResolveOptions): ResolvedPart {
  const variant =
    part.variants.find((v) => v.id === opts.variantId) ??
    part.variants.find((v) => v.id === part.defaultVariant) ??
    part.variants[0];
  const pins = variant?.pins ?? part.geometry.pins;
  return {
    style: opts.style,
    variantId: variant?.id,
    geometry: { width: part.geometry.width, height: part.geometry.height, pins },
    props: { ...(part.defaultProps ?? {}), ...(variant?.props ?? {}), ...(opts.props ?? {}) },
    bodyMm: variant?.bodyMm ?? part.source?.dimensionsMm,
  };
}

/* ------------------------------------------------------------------ adapter */

/** Same side/offset rules as the canvas `getPinLocalXY`. */
export function legacyPinLocal(width: number, height: number, p: import('../types/circuit').PinDef): { x: number; y: number } {
  if (p.x !== undefined && p.y !== undefined) return { x: p.x, y: p.y };
  switch (p.side) {
    case 'left': return { x: 0, y: p.offset };
    case 'right': return { x: width, y: p.offset };
    case 'top': return { x: p.offset, y: 0 };
    case 'bottom': return { x: p.offset, y: height };
  }
}

/** Wrap an existing catalog definition. Pins are copied exactly; accuracy is only set when given. */
export function fromComponentDefinition(def: ComponentDefinition, accuracy?: PartAccuracy): PartDefinition {
  return {
    kind: def.kind,
    name: def.name,
    partNumber: def.partNumber,
    category: def.category,
    accuracy,
    geometry: {
      width: def.width,
      height: def.height,
      pins: def.pins.map((p) => ({
        id: p.id,
        label: p.label,
        type: p.type,
        side: p.side,
        ...legacyPinLocal(def.width, def.height, p),
      })),
    },
    variants: [{ id: 'default', label: 'Default' }],
    defaultVariant: 'default',
    defaultProps: def.defaultProps,
    source: def.datasheetUrl ? { datasheetUrl: def.datasheetUrl } : undefined,
    views: { realistic: { id: def.packageStyle }, schematic: { id: def.behavior } },
  };
}
