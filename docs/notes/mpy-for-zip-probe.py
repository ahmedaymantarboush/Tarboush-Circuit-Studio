# Run from the repo root on a tree WITHOUT zip support (develop da7bcd9a, parent of bf1c615b). Writes a throwaway
# src/__tests__/zzZipProbe.test.ts; run it with: npx vitest run src/__tests__/zzZipProbe.test.ts ; then read /tmp/zipprobe.jsonl. Delete the test afterwards.
import json, subprocess
progs = {
'two_lists': 'a = [1, 2, 3]\nb = [10, 20, 30]\nfor x, y in zip(a, b):\n    print(x, y)',
'unequal_first_short': 'for x, y in zip([1, 2], [10, 20, 30]):\n    print(x, y)',
'unequal_second_short': 'for x, y in zip([1, 2, 3], [10]):\n    print(x, y)',
'empty_first': 'for x, y in zip([], [1, 2]):\n    print(x, y)\nprint("end")',
'empty_second': 'for x, y in zip([1, 2], []):\n    print(x, y)\nprint("end")',
'three': 'for x, y, z in zip([1, 2], [3, 4], [5, 6]):\n    print(x, y, z)',
'three_unequal': 'for x, y, z in zip([1, 2, 3], [4, 5], [6, 7, 8]):\n    print(x, y, z)',
'one_iterable': 'for x in zip([1, 2]):\n    print(x)',
'tuple_lits': 'for x, y in zip((1, 2), ("a", "b")):\n    print(x, y)',
'same_list_twice': 'a = [1, 2]\nfor x, y in zip(a, a):\n    print(x, y)',
'body_rebinds_a': 'a = [1, 2, 3]\nb = [4, 5, 6]\nfor x, y in zip(a, b):\n    a = [9]\n    print(x, y)\nprint(a)',
'body_append_a': 'a = [1]\nb = [5, 6, 7]\nfor x, y in zip(a, b):\n    if len(a) < 3:\n        a.append(x + 1)\n    print(x, y)',
'body_append_b': 'a = [1, 2, 3]\nb = [5]\nfor x, y in zip(a, b):\n    if len(b) < 3:\n        b.append(y + 1)\n    print(x, y)',
'body_pop_a': 'a = [1, 2, 3, 4]\nb = [5, 6, 7, 8]\nfor x, y in zip(a, b):\n    a.pop()\n    print(x, y)',
'body_pop_b': 'a = [1, 2, 3, 4]\nb = [5, 6, 7, 8]\nfor x, y in zip(a, b):\n    b.pop()\n    print(x, y)',
'body_clear_a': 'a = [1, 2, 3]\nb = [4, 5, 6]\nfor x, y in zip(a, b):\n    a.clear()\n    print(x, y)',
'a_is_loop_name': 'a = [1, 2]\nb = [3, 4]\nfor a, y in zip(a, b):\n    print(a, y)\nprint(a)',
'b_is_loop_name': 'a = [1, 2]\nb = [3, 4]\nfor x, b in zip(a, b):\n    print(x, b)\nprint(b)',
'break_': 'for x, y in zip([1, 2, 3], [4, 5, 6]):\n    if x == 2:\n        break\n    print(x, y)',
'continue_': 't = 0\nfor x, y in zip([1, 2, 3], [4, 5, 6]):\n    if x == 2:\n        continue\n    t += x * y\nprint(t)',
'after_loop': 'for x, y in zip([1, 2], [3, 4]):\n    pass\nprint(x, y)',
'after_loop_empty': 'x = 7\ny = 8\nfor x, y in zip([], []):\n    pass\nprint(x, y)',
'shadow_names': 'x = 100\ny = 200\nfor x, y in zip([1], [2]):\n    pass\nprint(x, y)',
'nested_zip': 'for x, y in zip([1, 2], [3, 4]):\n    for p, q in zip([10, 20], [30, 40]):\n        print(x, y, p, q)',
'nested_same': 'a = [1, 2]\nb = [3, 4]\nfor x, y in zip(a, b):\n    for p, q in zip(a, b):\n        print(x, y, p, q)',
'in_def': 'def f():\n    t = 0\n    for x, y in zip([1, 2, 3], [4, 5, 6]):\n        t += x * y\n    return t\nprint(f())',
'eval_order': 'log = []\ndef f(n):\n    log.append(n)\n    return [1, 2]\nfor x, y in zip(f("a"), f("b")):\n    pass\nprint(log)',
'eval_order_side': 'a = [1, 2]\ndef g():\n    global a\n    a = [8, 9]\n    return [3, 4]\nfor x, y in zip(a, g()):\n    print(x, y)',
'string_zip': 'for c, d in zip("ab", [1, 2]):\n    print(c, d)',
'start_after': 'for i, (x, y) in enumerate(zip([1, 2], [3, 4])):\n    print(i, x, y)',
'list_of_zip': 'print(list(zip([1, 2], [3, 4])))',
'reassign_loopvar': 'for x, y in zip([1, 2], [3, 4]):\n    x = x * 10\n    print(x, y)',
'same_loopvars': 'for x, x in zip([1, 2], [3, 4]):\n    print(x)',
'L:tuple_name': 'a = (1, 2)\nb = [3, 4]\nfor x, y in zip(a, b):\n    print(x, y)',
'L:range_name': 'r = range(2)\nfor x, y in zip(r, [3, 4]):\n    print(x, y)',
'L:range_call': 'for x, y in zip(range(2), [3, 4]):\n    print(x, y)',
'L:dict_name': 'd = {1: 2}\nfor x, y in zip(d, [3]):\n    print(x, y)',
'L:comp': 'for x, y in zip([i for i in range(2)], [3, 4]):\n    print(x, y)',
'L:gen': 'g = (i for i in range(2))\nfor x, y in zip(g, [3, 4]):\n    print(x, y)',
'L:sorted_': 'for x, y in zip(sorted([2, 1]), [3, 4]):\n    print(x, y)',
'L:nested_pat': 'for x, (y, z) in zip([1], [(2, 3)]):\n    print(x, y, z)',
'L:paren_pat': 'for (x, y) in zip([1, 2], [3, 4]):\n    print(x, y)',
'L:star_pat': 'for x, *y in zip([1], [2]):\n    print(x, y)',
'L:single_target_tuple': 'for t in zip([1, 2], [3, 4]):\n    print(t)',
'L:arity_mismatch': 'for x, y, z in zip([1], [2]):\n    print(x)',
'L:zero_args': 'for x, y in zip():\n    print(x)',
'L:kw_strict': 'for x, y in zip([1], [2], strict=True):\n    print(x, y)',
'L:call_in_arg': 'def f():\n    return [1, 2]\nfor x, y in zip(f(), [3, 4]):\n    print(x, y)',
'L:zip_name': 'z = zip([1], [2])\nfor x, y in z:\n    print(x, y)',
}
def py(s):
    r = subprocess.run(['python3', '-c', s], capture_output=True, text=True)
    return r.stdout.strip().split('\n') if r.stdout.strip() else []
cases = [{'name': k, 'src': s, 'out': py(s)} for k, s in progs.items()]
ts = """import { describe, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
function run(body: string, boardKind: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\\r?\\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary)).join('|');
  return { out, notices };
}
const CASES: Array<{ name: string; src: string; out: string[] }> = """ + json.dumps(cases) + """;
describe('zip probe', () => { it('prints', () => {
  const rows: string[] = [];
  for (const b of ['esp32-s3', 'rp2040-pico']) for (const c of CASES) { const r = run(c.src, b); rows.push(JSON.stringify({ b, n: c.name, ok: JSON.stringify(r.out) === JSON.stringify(c.out), notes: r.notices })); }
  require('fs').writeFileSync('/tmp/zipprobe.jsonl', rows.join('\\n'));
}); });
"""
open('src/__tests__/zzZipProbe.test.ts', 'w').write(ts)
print(len(cases), 'programs written')
