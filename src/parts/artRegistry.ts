import type React from 'react';
import type { ComponentDefinition } from '../types/circuit';
import type { PartDefinition, PartVariant, ViewStyle } from './partSchema';

// Kept apart from the part registry so a part's art file can register itself without an import cycle.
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
export const getPartArt = (id: string, style: ViewStyle): PartArtFn | undefined => artMap.get(key(id, style));

