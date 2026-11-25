import React from 'react';
import { pinGeometrySignature, type PartDefinition, type ResolvedPart, type ViewStyle } from './partSchema';

export interface PartRenderContext {
  part: PartDefinition;
  /** Already resolved: style, variant, props and the one shared pin geometry. */
  resolved: ResolvedPart;
  props: Record<string, unknown>;
  state: Record<string, unknown>;
  selected: boolean;
}

export interface PartRenderResult {
  node: React.ReactNode;
  /** Signature of the pin geometry the renderer actually drew. Must equal the resolved geometry. */
  pinSignature: string;
}

export interface PartRenderer {
  style: ViewStyle;
  render(ctx: PartRenderContext): PartRenderResult;
}

const registry = new Map<ViewStyle, PartRenderer>();

export function registerPartRenderer(r: PartRenderer): void {
  registry.set(r.style, r);
}

export function getPartRenderer(style: ViewStyle): PartRenderer | undefined {
  return registry.get(style);
}

/**
 * Render a part in the requested style. Throws if the renderer reports a pin geometry that
 * differs from the resolved one: that would make wires jump when the user switches view.
 */
export function renderPart(style: ViewStyle, ctx: PartRenderContext): PartRenderResult {
  const renderer = registry.get(style);
  if (!renderer) throw new Error(`no part renderer registered for style "${style}"`);
  const result = renderer.render(ctx);
  const expected = pinGeometrySignature(ctx.resolved.geometry);
  if (result.pinSignature !== expected) {
    throw new Error(`pin geometry mismatch in ${style} renderer for "${ctx.part.kind}"`);
  }
  return result;
}

/* Default renderers: generic body + pins drawn only from the shared geometry. Part-specific art
   registers over these. They carry no electrical meaning. */

const realistic: PartRenderer = {
  style: 'realistic',
  render({ resolved, selected }) {
    const { width, height, pins } = resolved.geometry;
    return {
      pinSignature: pinGeometrySignature(resolved.geometry),
      node: (
        <svg width={width} height={height} style={{ overflow: 'visible', display: 'block' }}>
          <rect x={0} y={0} width={width} height={height} rx={6} fill="#1e293b" stroke={selected ? '#FF9852' : '#475569'} strokeWidth={1.5} />
          {pins.map((p) => (
            <circle key={p.id} cx={p.x} cy={p.y} r={3} fill="#d4af37" stroke="#7a5c0f" strokeWidth={0.8} />
          ))}
        </svg>
      ),
    };
  },
};

const schematic: PartRenderer = {
  style: 'schematic',
  render({ resolved, selected }) {
    const { width, height, pins } = resolved.geometry;
    const ink = selected ? '#FF9852' : '#e2e8f0';
    return {
      pinSignature: pinGeometrySignature(resolved.geometry),
      node: (
        <svg width={width} height={height} style={{ overflow: 'visible', display: 'block' }}>
          <rect x={6} y={6} width={Math.max(1, width - 12)} height={Math.max(1, height - 12)} fill="none" stroke={ink} strokeWidth={1.6} />
          {pins.map((p) => {
            const cx = width / 2;
            const cy = height / 2;
            const ix = Math.min(Math.max(p.x, 6), width - 6);
            const iy = Math.min(Math.max(p.y, 6), height - 6);
            return (
              <g key={p.id}>
                <line x1={p.x} y1={p.y} x2={ix} y2={iy} stroke={ink} strokeWidth={1.6} />
                <circle cx={p.x} cy={p.y} r={2.2} fill={ink} />
                <text x={ix + (ix < cx ? 3 : -3)} y={iy + (iy < cy ? 9 : -3)} fontSize={7.5} fill={ink} textAnchor={ix < cx ? 'start' : 'end'} fontFamily="monospace">
                  {p.label}
                </text>
              </g>
            );
          })}
        </svg>
      ),
    };
  },
};

registerPartRenderer(realistic);
registerPartRenderer(schematic);
