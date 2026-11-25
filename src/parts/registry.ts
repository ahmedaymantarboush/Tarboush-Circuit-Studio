/**
 * Automatic part registry. Adding src/parts/<kind>/part.ts is enough; nothing else is edited.
 * A broken part throws at load time, so mistakes show up in dev, tests and `npm run gate`.
 */
import type { PartModule, BehaviorModule } from './sdk';
import { validatePartModule } from './sdk';

export interface Registry {
  parts: Map<string, PartModule>;
  behaviors: Map<string, BehaviorModule>;
}

const folderOf = (path: string): string => path.split('/').slice(-2, -1)[0];

/** Pure builder (also used by tests with fake module maps). Throws on any error. */
export function buildRegistry(
  partModules: Record<string, { default: PartModule }>,
  behaviorModules: Record<string, { default: BehaviorModule }> = {}
): Registry {
  const parts = new Map<string, PartModule>();
  const behaviors = new Map<string, BehaviorModule>();
  const problems: string[] = [];
  for (const [path, m] of Object.entries(partModules)) {
    const folder = folderOf(path);
    const mod = m.default;
    if (!mod || !mod.part) { problems.push(`${path}: default export must be definePart({...})`); continue; }
    for (const e of validatePartModule(mod, folder)) problems.push(`${path}: [${e.code}] ${e.message}`);
    if (parts.has(mod.part.kind)) problems.push(`${path}: duplicate kind "${mod.part.kind}"`);
    parts.set(mod.part.kind, mod);
  }
  for (const [path, m] of Object.entries(behaviorModules)) {
    const folder = folderOf(path);
    if (!parts.has(folder)) problems.push(`${path}: behavior.ts has no matching part.ts`);
    else if (typeof m.default?.create !== 'function') problems.push(`${path}: default export must be defineBehavior({ create })`);
    else behaviors.set(folder, m.default);
  }
  for (const [kind, mod] of parts) {
    if (mod.electrical?.type === 'behavioral' && !behaviors.has(kind) && mod.electrical.bus !== 'analog') {
      problems.push(`${kind}: behavioral part needs src/parts/${kind}/behavior.ts`);
    }
  }
  if (problems.length) throw new Error(`Part registry errors:\n - ${problems.join('\n - ')}`);
  return { parts, behaviors };
}

const registry = buildRegistry(
  import.meta.glob<{ default: PartModule }>('./*/part.ts', { eager: true }),
  import.meta.glob<{ default: BehaviorModule }>('./*/behavior.ts', { eager: true })
);

export const getRegisteredParts = (): PartModule[] => [...registry.parts.values()];
export const getRegisteredPart = (kind: string): PartModule | undefined => registry.parts.get(kind);
export const getRegisteredBehavior = (kind: string): BehaviorModule | undefined => registry.behaviors.get(kind);
