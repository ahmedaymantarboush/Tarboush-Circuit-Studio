# MicroPython float literal sweep, 2026-12-07

Why: the list-repeat fix started as "a count truncated by Math.trunc" and turned out to be a transpiler rewrite
matching an operand with `(\w+)`, which took the `2` of `2.5` and dropped the `.5`. A literal silently rewritten into a
different number is a wrong answer with nothing said about it, so the class needed measuring, not the incident patching.

Method: 29 constructs, each run through the simulator (esp32-s3, micropython, `SimulationEngine`, 8 steps of 20) and
through python3 3.x on the same source, compared line for line. Measured on 3e026d6d, base develop 204dea4a. A construct
"survives" when the literal's value reaches the output unchanged; a difference that the simulator announces with a notice
is called out as noticed, because that is the difference between a wrong answer and a reported one.

| # | construct | python3 | simulator (3e026d6d) | verdict |
| --- | --- | --- | --- | --- |
| 1 | `print(2.5)` | `2.5` | `2.5` | survives |
| 2 | `x = 2.5` then `print(x)` | `2.5` | `2.5` | survives |
| 3 | `print(2.5 + 0)` | `2.5` | `2.5` | survives |
| 4 | `print(2.5 * 2)` | `5.0` | `5.0` | survives, with the notice that a whole-number float is shown without the `.0` |
| 5 | `print(-2.5)` | `-2.5` | `-2.5` | survives |
| 6 | `print(5 / 2)` | `2.5` | `2.5` | survives |
| 7 | `print(2.5 // 1)` | `2.0` | `2` | value right, `.0` difference noticed |
| 8 | `print(2.5 % 1)` | `0.5` | `0.5` | survives |
| 9 | `print(2.5 > 2)` | `True` | `True` | survives |
| 10 | `print(int(2.5))` | `2` | `2` | survives |
| 11 | `print(str(2.5))` | `2.5` | `2.5` | survives |
| 12 | `print(abs(-2.5))` | `2.5` | `2.5` | survives |
| 13 | `print(max(2.5, 1))` | `2.5` | `2.5` | survives |
| 14 | `def f(a): return a` then `print(f(2.5))` | `2.5` | `2.5` | survives |
| 15 | `print([2.5][0])` | `2.5` | `2.5` | survives |
| 16 | `v = [2.5]` then `print(v[0])` | `2.5` | `2.5` | survives |
| 17 | `t = (2.5,)` then `print(t[0])` | `2.5` | `0` | loud: tuple not modelled (its own row) |
| 18 | `d = {2.5: 1}` then `print(d[2.5])` | `1` | `0` | loud: dict literal skipped (fw-mpy-dict-literal-truncates-file) |
| 19 | `v = [1, 2, 3]` then `print(v[0:2.5])` | TypeError | `[]` | loud: float slice bound refused, right in kind |
| 20 | `x = 2.5` then `x += 1` then `print(x)` | `3.5` | `3.5` | survives |
| 21 | `x = 2.5` then `x *= 2` then `print(x)` | `5.0` | `5` | value right, and SILENT: the `*` path notices, `*=` does not (fw-mpy-augmented-float-result-not-noticed) |
| 22 | `print("%.1f" % 2.5)` | `2.5` | `2.5` | survives |
| 23 | `print(f"{2.5}")` | `2.5` | `2.5` | survives |
| 24 | `print(2.5e1)` | `25.0` | `25.0` | survives, with the exponent-form notice |
| 25 | `for i in range(int(2.5)): print(i)` | `0`, `1` | `0`, `1` | survives |
| 26 | `print(2.5 if True else 1)` | `2.5` | `2.5` | survives |
| 27 | `def f(): return 2.5` then `print(f())` | `2.5` | `2.5` | survives |
| 28 | `print([1] * 2.5)` | TypeError | `0` | refused with the whole-number notice (was `[1, 1]` silently before 3e026d6d) |
| 29 | `print("ab" * 2.5)` | TypeError | `abab` | SILENT, no notice (fw-mpy-string-repeat-float-not-checked) |

Every capture site that could hold an operand: every `(\w+)` and `(\d+)` in `src/simulation/cPythonRuntime.ts`, 14 in all.

| site | what it captures | can a float literal lose digits here |
| --- | --- | --- |
| 3530, the `__listrep` rewrite | the repeat count | yes, and it did: `[1] * 2.5` became a repeat of 2. Fixed in 3e026d6d |
| 2816 `super().(\w+)()` | a method name | no |
| 3033 `def \w+?__m_(\w+)`, `__class("(\w+)"` | a def or class name | no |
| 4006 `using std::(\w+)` | a C++ identifier | no |
| 1872, 1926, 1996, 2048, the format-spec parsers | width and precision digit groups inside one spec | no, the whole spec is consumed |
| 2142, 2195, 2226, 2244, 2266, 3374 | internal `\u0001` and `\u0003` placeholder indices | no, not program text |
| 5233 `^(?:GP|GPIO)?(\d+)$`, 6375 `^pin(\d+)$` | a pin name, anchored | no |

So one operand capture in the file, and it is the one that was broken. The two silent rows above are the remainders, both
opened in `docs/ledgers/known-gaps.json`; neither is a rewrite dropping a digit.

Linux only: Windows, macOS and real hardware UNVERIFIED.
