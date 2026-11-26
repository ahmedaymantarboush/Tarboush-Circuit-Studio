import type { BoardDefinition } from '../types/circuit';

/** Most links a board may declare. The real boards have 2 (Tiva R9/R10); a larger list is data we do not trust. */
export const MAX_INTERNAL_LINKS = 32;

/**
 * Board `internalLinks` (0 ohm links on the PCB) come from the catalog AND from imported custom boards, so they are untrusted data.
 * Returns the usable links: a bounded list of exactly-2-element arrays of two different pin ids that exist on the board.
 * `rejected` counts everything dropped (not an array, wrong length, non-string, unknown pin, self link, beyond the bound).
 * The electrical solver only unions links, and the network builder in devices/factory.ts (buildNets) is wire-only, so SPI, I2C and
 * camera edge routing does NOT follow these links: only the electrical solver does.
 */
export function validInternalLinks(def: { pins?: unknown; internalLinks?: unknown }): { links: Array<[string, string]>; rejected: number } {
  const raw = def.internalLinks;
  if (raw === undefined || raw === null) return { links: [], rejected: 0 };
  if (!Array.isArray(raw)) return { links: [], rejected: 1 };
  const ids = new Set<string>();
  if (Array.isArray(def.pins)) for (const p of def.pins as unknown[]) { const id = (p as { id?: unknown } | null)?.id; if (typeof id === 'string') ids.add(id); }
  const links: Array<[string, string]> = [];
  let rejected = Math.max(0, raw.length - MAX_INTERNAL_LINKS);
  for (const e of raw.slice(0, MAX_INTERNAL_LINKS)) {
    if (Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && typeof e[1] === 'string' && e[0] !== e[1] && ids.has(e[0]) && ids.has(e[1])) links.push([e[0], e[1]]);
    else rejected++;
  }
  return { links, rejected };
}

export type { BoardDefinition };
