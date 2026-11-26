import type { ComponentDefinition } from '../../types/circuit';
import type { TcsProject } from '../../types/circuit';

/**
 * Custom parts live outside the project object, so the undo history (a list of projects) cannot hold them.
 * This remembers which custom parts went with a project object, keyed by the object itself. Undo and redo hand back
 * the project from the history list (the same object), so looking it up restores the parts too.
 */
export interface PartsMemory {
  remember(project: TcsProject, parts: ComponentDefinition[]): void;
  /** The parts that went with this project, or undefined when nothing was recorded (leave the parts alone). */
  recall(project: TcsProject): ComponentDefinition[] | undefined;
}

export function createPartsMemory(): PartsMemory {
  const map = new WeakMap<TcsProject, ComponentDefinition[]>();
  return { remember: (p, parts) => { map.set(p, parts); }, recall: (p) => map.get(p) };
}
