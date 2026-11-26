// Poison rule for the esp32sim wasm instance (docs/notes/xtensa-s2-design.md, 4.2).
// Any exception that comes out of an export (a WebAssembly.RuntimeError such as a refused memory.grow, or anything thrown
// back through a host import) leaves the module in an unknown state. From that moment NO export is called again, including
// cleanup (free, delete): the guard throws EnginePoisoned for ordinary calls and does nothing for cleanup.
export class EngineTrap extends Error {
  readonly exportName: string;
  constructor(exportName: string, cause: unknown) {
    super(`esp32sim engine trapped in ${exportName}: ${String((cause as Error)?.message ?? cause).slice(0, 120)}`);
    this.name = 'EngineTrap';
    this.exportName = exportName;
  }
}
export class EnginePoisoned extends Error {
  constructor(exportName: string) {
    super(`esp32sim engine is stopped (an earlier trap); ${exportName} was not called`);
    this.name = 'EnginePoisoned';
  }
}
export const isEngineFailure = (e: unknown): e is EngineTrap | EnginePoisoned => e instanceof EngineTrap || e instanceof EnginePoisoned;

type AnyFn = (...a: number[]) => unknown;
export interface EngineGuard {
  /** Calls an export. Throws EnginePoisoned (without calling) once poisoned; poisons and throws EngineTrap on any exception. */
  call<T = number>(name: string, ...args: number[]): T;
  /** Cleanup (free, delete). Never calls once poisoned. An exception poisons and is swallowed: it must not mask the original error. */
  cleanup(name: string, ...args: number[]): void;
  poisoned(): boolean;
}
export function createEngineGuard(exportsOf: () => object): EngineGuard {
  let poisoned = false;
  const fn = (name: string): AnyFn => (exportsOf() as Record<string, AnyFn>)[name];
  return {
    call<T = number>(name: string, ...args: number[]): T {
      if (poisoned) throw new EnginePoisoned(name);
      try { return fn(name)(...args) as T; } catch (e) { poisoned = true; throw new EngineTrap(name, e); }
    },
    cleanup(name, ...args) {
      if (poisoned) return;
      try { fn(name)(...args); } catch { poisoned = true; }
    },
    poisoned: () => poisoned,
  };
}
