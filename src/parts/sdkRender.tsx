import React from 'react';
import type { ComponentDefinition, PinDef, TcsComponent } from '../types/circuit';
import type { PartModule } from './sdk';
import { getRegisteredPart } from './registry';
import type { PartDefinition, PartPin, PartVariant, ViewStyle } from './partSchema';

type Lookup = (kind: string) => PartModule | undefined;

/** Version of the part chosen on a placed component. Accepts the version id or its label; unknown values give the default. */
export function findVariant(part: PartDefinition, chosen: unknown): PartVariant | undefined {
  const v = part.variants.find((x) => x.id === chosen || x.label === chosen);
  return v ?? part.variants.find((x) => x.id === part.defaultVariant) ?? part.variants[0];
}

export const pinFromPartPin = (q: PartPin, width: number, height: number): PinDef => {
  const side = q.side ?? ((): PinDef['side'] => {
    const d = { left: q.x, right: width - q.x, top: q.y, bottom: height - q.y };
    return (Object.keys(d) as PinDef['side'][]).reduce((a, b) => (d[b] < d[a] ? b : a));
  })();
  return { id: q.id, label: q.label, type: q.type, side, offset: q.x === 0 || q.x === width ? q.y : q.x, x: q.x, y: q.y };
};

/** Definition with the pin positions of the chosen version. Non-SDK parts come back unchanged (same object). Pin ids never change. */
export function resolveCompDef(comp: TcsComponent, def: ComponentDefinition, lookup: Lookup = getRegisteredPart): ComponentDefinition {
  const mod = lookup(comp.kind);
  if (!mod) return def;
  const variant = findVariant(mod.part, comp.props?.variantId);
  if (!variant?.pins) return def;
  return { ...def, pins: variant.pins.map((q) => pinFromPartPin(q, def.width, def.height)) };
}

export interface ArtContext {
  part: PartDefinition;
  variant: PartVariant | undefined;
  def: ComponentDefinition;
  props: Record<string, unknown>;
  state: Record<string, unknown>;
  selected: boolean;
  style: ViewStyle;
}
export type PartArtFn = (c: ArtContext) => React.ReactNode;

const artMap = new Map<string, PartArtFn>();
const key = (id: string, style: ViewStyle) => `${style}:${id}`;
/** Register the drawing for a view id (the `id` in a part's `views`). */
export function registerPartArt(id: string, style: ViewStyle, fn: PartArtFn): void { artMap.set(key(id, style), fn); }

export interface SdkArtInput { style: ViewStyle; comp: TcsComponent; def: ComponentDefinition; props: Record<string, unknown>; state: Record<string, unknown>; selected: boolean }

/** Art for an SDK part, or null so the legacy renderers keep drawing everything that has no registered SDK art. */
export function renderSdkArt(i: SdkArtInput, lookup: Lookup = getRegisteredPart): React.ReactNode | null {
  const mod = lookup(i.comp.kind);
  if (!mod) return null;
  const viewId = mod.part.views[i.style]?.id;
  const fn = viewId ? artMap.get(key(viewId, i.style)) : undefined;
  if (!fn) return null;
  const variant = findVariant(mod.part, i.comp.props?.variantId);
  return fn({ part: mod.part, variant, def: i.def, props: i.props, state: i.state, selected: i.selected, style: i.style });
}
