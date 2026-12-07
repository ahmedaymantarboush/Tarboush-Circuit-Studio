// MicroPython: a decorator is not modelled, and the skip note says the decorated function runs undecorated. That is true
// of a def and false of the two places the note used to fire anyway: inside a class body, which is dropped whole, and
// directly above a class statement, which is dropped too - in both, nothing runs at all, so "runs undecorated" is a claim
// about a function that does not exist.
//
// The class-statement case is the one that can regress unnoticed, so it is pinned to the class note's exact sentence
// rather than to the absence of the decorator note alone.
// Red on 6e0f0363: four cases fail there, one assertion each - the decorator inside a dropped class body, the decorator
// above a modelled class, the chain, and the decorator above a class that is itself dropped. The cases that pin behaviour
// that was already right pass on both trees.
//
// Red on d264068e: the two speed-decorator-then-@deco cases fail there. prevIsDecorator counted a @micropython.native line
// as the chain's first line while the branch that emits excludes such lines, so the chain had no speaker at all and the
// real decorator was dropped in silence - loud-but-wrong became silent.
// Accuracy label: generic-model. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { SIM_SKIP_PREFIX } from '../simulation/cPythonRuntime';

const CLASS_NOTE = 'a class definition is not modelled; its methods and attributes do not exist, so using the class gives wrong results';
const DECO_NOTE = 'a decorator is not modelled; the decorated function runs undecorated, so its result can be wrong';
const CLASS_DECO_NOTE = 'a decorator on a class is not modelled; the class is defined without the decorator applied, so it can behave differently from python3';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const lines = (s: string) => s.split(/\r?\n/).filter((l) => l !== '');
  const display = lines(Object.values(e.getSerialDisplay() as Record<string, string>)[0] ?? '');
  const skips = display.filter((l) => l.startsWith(SIM_SKIP_PREFIX));
  const text = skips.map((l) => l.slice(SIM_SKIP_PREFIX.length).replace(/^\s*line \d+:\s*/, ''));
  return { skips, text };
}

describe('the decorator note fires only where a function actually runs undecorated', () => {
  it('a decorator inside a dropped class body says nothing: the class note covers it', () => {
    const { text } = run('class A:\n    @deco\n    def m(self):\n        return 1\nprint("after")');
    expect(text).toEqual([CLASS_NOTE]);
    expect(text).not.toContain(DECO_NOTE);
  });

  it('a decorator above a modelled class says the class runs without it, not that a function does', () => {
    const { text } = run('@deco\nclass A:\n    pass\nprint("after")');
    expect(text).toEqual([CLASS_DECO_NOTE]);
  });

  it('a chain of decorators above a modelled class says it once, and never claims a function', () => {
    const { text } = run('@one\n@two\nclass A:\n    pass\nprint("after")');
    expect(text).toEqual([CLASS_DECO_NOTE]);
  });

  it('a decorator above a class that is itself dropped leaves the sentence to the class note', () => {
    const { text } = run('@deco\nclass A:\n    @deco2\n    def m(self):\n        return 1\nprint("after")');
    expect(text).toEqual([CLASS_NOTE]);
  });

  it('a decorator above a def still says so, and names the undecorated run', () => {
    const { text } = run('@deco\ndef f():\n    return 1\nprint(f())');
    expect(text).toEqual([DECO_NOTE]);
  });

  it('a speed decorator first in the chain does not silence the decorator below it: def', () => {
    expect(run('@micropython.native\n@deco\ndef f():\n    return 1\nprint(f())').text).toEqual([DECO_NOTE]);
  });

  it('a speed decorator first in the chain does not silence the decorator below it: modelled class', () => {
    expect(run('@micropython.viper\n@deco\nclass A:\n    pass\nprint("after")').text).toEqual([CLASS_DECO_NOTE]);
  });

  it('the micropython speed decorators stay silent above a def', () => {
    expect(run('@micropython.native\ndef f():\n    return 1\nprint(f())').text).toEqual([]);
    expect(run('@micropython.viper\ndef g():\n    return 2\nprint(g())').text).toEqual([]);
  });
});
