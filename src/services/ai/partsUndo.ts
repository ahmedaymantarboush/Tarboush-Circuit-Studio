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

/** Called when an AI proposal that changes parts is applied: remember the parts before (for undo) and after (for redo). */
export function recordPartsStep(mem: PartsMemory, before: { project: TcsProject; parts: ComponentDefinition[] }, after: { project: TcsProject; parts: ComponentDefinition[] }): void {
  mem.remember(before.project, before.parts);
  mem.remember(after.project, after.parts);
}

/**
 * Called by undo and redo when the history hands back `target`. Returns the parts to put back, or undefined to leave
 * the parts alone. Also remembers the parts we are leaving, so the opposite step (redo after undo) can restore them.
 */
export function partsForStep(mem: PartsMemory, current: { project: TcsProject; parts: ComponentDefinition[] }, target: TcsProject): ComponentDefinition[] | undefined {
  const parts = mem.recall(target);
  if (parts) mem.remember(current.project, current.parts);
  return parts;
}
