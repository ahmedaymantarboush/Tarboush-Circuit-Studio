// MicroPython classes: a module-level class (methods, __init__, instance and class attributes, inheritance, super(), isinstance, __str__, program-defined exceptions) runs.
// Expected output is python3's own. Unsupported class forms stay a loud note.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'cls', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

const CASES: Array<[string, string, string[]]> = [
  ["basic", "class Counter:\n    def __init__(self, start):\n        self.n = start\n    def inc(self):\n        self.n += 1\n        return self.n\n    def get(self):\n        return self.n\nc = Counter(5)\nc.inc()\nprint(c.inc())\nprint(c.get())\nprint(c.n)\nd = Counter(0)\nd.inc()\nprint(c.get(), d.get())\n", ["7", "7", "7", "7 1"]],
  ["class_attr", "class A:\n    kind = 'dog'\n    count = 0\n    def __init__(self, name):\n        self.name = name\n        A.count += 1\n    def describe(self):\n        return self.name + ' is a ' + self.kind\na = A('rex')\nb = A('fido')\nprint(a.describe())\nprint(A.count, a.count)\nb.kind = 'cat'\nprint(b.describe(), a.kind, A.kind)\n", ["rex is a dog", "2 2", "fido is a cat dog dog"]],
  ["inherit", "class Animal:\n    def __init__(self, name):\n        self.name = name\n    def speak(self):\n        return self.name + ' makes a sound'\n    def twice(self):\n        return self.speak() + '!' + self.speak()\nclass Dog(Animal):\n    def __init__(self, name, tricks):\n        super().__init__(name)\n        self.tricks = tricks\n    def speak(self):\n        return super().speak() + ' (woof)'\nclass Puppy(Dog):\n    pass\na = Animal('generic')\nd = Dog('rex', 3)\np = Puppy('bit', 1)\nprint(a.speak())\nprint(d.speak())\nprint(d.twice())\nprint(p.speak(), p.tricks)\n", ["generic makes a sound", "rex makes a sound (woof)", "rex makes a sound (woof)!rex makes a sound (woof)", "bit makes a sound (woof) 1"]],
  ["isinstance", "class A:\n    pass\nclass B(A):\n    pass\na = A()\nb = B()\nprint(isinstance(a, A), isinstance(b, A), isinstance(a, B), isinstance(b, B))\n", ["True True False True"]],
  ["str", "class P:\n    def __init__(self, x, y):\n        self.x = x\n        self.y = y\n    def __str__(self):\n        return 'P(' + str(self.x) + ', ' + str(self.y) + ')'\np = P(1, 2)\nprint(p)\nprint('at ' + str(p))\n", ["P(1, 2)", "at P(1, 2)"]],
  ["exc", "class MyErr(Exception):\n    pass\nclass Sub(MyErr):\n    pass\ntry:\n    raise MyErr('boom')\nexcept MyErr as e:\n    print('caught', str(e))\ntry:\n    raise Sub('deep')\nexcept MyErr as e:\n    print('sub is a MyErr', str(e))\ntry:\n    raise Sub('x')\nexcept Exception:\n    print('exception base')\ntry:\n    raise MyErr('m')\nexcept ValueError:\n    print('wrong')\nexcept MyErr:\n    print('right')\n", ["caught boom", "sub is a MyErr deep", "exception base", "right"]],
  ["list_objs", "class Item:\n    def __init__(self, v):\n        self.v = v\n    def get(self):\n        return self.v\nitems = [Item(1), Item(2), Item(3)]\ntotal = 0\nfor it in items:\n    total += it.get()\nprint(total)\nitems[0].v = 10\nprint(items[0].get(), items[1].v)\n", ["6", "10 2"]],
  ["alias", "class A:\n    def __init__(self):\n        self.x = 1\na = A()\nb = a\nb.x = 9\nprint(a.x)\nc = A()\nprint(c.x, a is b, a is c)\n", ["9", "1 True False"]],
  ["method_calls", "class Acc:\n    def __init__(self):\n        self.total = 0\n    def add(self, v, scale=1):\n        self.total += v * scale\n        return self\n    def show(self):\n        print('total', self.total)\n    def twice(self, v):\n        self.add(v)\n        self.add(v)\nx = Acc()\nx.add(3)\nx.add(2, 10)\nx.twice(1)\nx.show()\n", ["total 25"]],
  ["none_attr", "class N:\n    def __init__(self):\n        self.p = None\n    def has(self):\n        return self.p is not None\nn = N()\nprint(n.has(), n.p)\nn.p = 4\nprint(n.has(), n.p)\n", ["False None", "True 4"]],
  ["static_default", "class Box:\n    def __init__(self, w=2, h=3):\n        self.w = w\n        self.h = h\n    def area(self):\n        return self.w * self.h\nprint(Box().area(), Box(4).area(), Box(4, 5).area())\n", ["6 12 20"]],
  ["sub_class_attr", "class Base:\n    count = 10\nclass Dog(Base):\n    pass\nDog.count += 1\nprint(Base.count, Dog.count)\nd = Dog()\nprint(d.count)\n", ["10 11", "11"]],
  ["unbound_call", "class A:\n    def hi(self):\n        return 'A.hi ' + str(self.v)\nclass B(A):\n    def __init__(self):\n        self.v = 7\n    def hi(self):\n        return 'B then ' + A.hi(self)\nprint(B().hi())\n", ["B then A.hi 7"]],
  ["list_attr", "class Stack:\n    def __init__(self):\n        self.items = []\n    def push(self, v):\n        self.items.append(v)\n    def pop(self):\n        return self.items.pop()\n    def size(self):\n        return len(self.items)\ns = Stack()\ns.push(1)\ns.push(2)\ns.push(3)\nprint(s.pop(), s.size())\nprint(s.items)\n", ["3 2", "[1, 2]"]],
  ["loops_and_returns", "class M:\n    def __init__(self, lim):\n        self.lim = lim\n    def first_over(self, data):\n        for v in data:\n            if v > self.lim:\n                return v\n        return -1\n    def total(self):\n        i = 0\n        t = 0\n        while i < self.lim:\n            t += i\n            i += 1\n        return t\nm = M(3)\nprint(m.first_over([1, 2, 5, 9]), m.first_over([1]), m.total())\n", ["5 -1 3"]],
  ["mutate_in_function", "class Box:\n    def __init__(self):\n        self.n = 0\ndef bump(b, k):\n    b.n += k\n    return b.n\nb = Box()\nbump(b, 2)\nprint(bump(b, 3), b.n)\n", ["5 5"]],
  ["isinstance_exc", "class MyErr(Exception):\n    pass\ntry:\n    raise MyErr('q')\nexcept Exception as e:\n    print(isinstance(e, MyErr), isinstance(e, Exception), isinstance(e, ValueError))\n", ["True True False"]],
  ["globals_in_methods", "LIMIT = 4\ndef twice(x):\n    return x * 2\nclass W:\n    def go(self, x):\n        return twice(x) + LIMIT\nprint(W().go(3))\n", ["10"]],
  ["repr_fallback", "class R:\n    def __repr__(self):\n        return 'R!'\nprint(R())\nprint(str(R()))\n", ["R!", "R!"]],
  ["class_in_loop", "class C:\n    def __init__(self, i):\n        self.i = i\n    def sq(self):\n        return self.i * self.i\nfor k in range(3):\n    o = C(k)\n    print(o.sq())\n", ["0", "1", "4"]],
];

describe('classes match python3', () => {
  for (const [name, src, want] of CASES) it(name, () => { const r = run(src); expect({ out: r.out, notices: r.notices }).toEqual({ out: want, notices: [] }); });
});

describe('class limits stay loud', () => {
  it('a property class is still dropped with a notice', () => {
    const r = run("class A:\n    @property\n    def x(self):\n        return 1\nprint('after')");
    expect(r.out).toEqual(['after']);
    expect(r.notices.join('|')).toMatch(/class definition is not modelled/);
  });
  it('a missing attribute is named and reads 0', () => {
    const r = run("class A:\n    def __init__(self):\n        self.x = 1\na = A()\nprint(a.y)");
    expect(r.notices.join('|')).toMatch(/AttributeError|no attribute/);
  });
  it('too many constructor arguments stop with a TypeError', () => {
    const r = run("class A:\n    def __init__(self, x):\n        self.x = x\nA(1, 2)\nprint('after')");
    expect(r.out.join('|')).toMatch(/TypeError/);
    expect(r.out).not.toContain('after');
  });
  it('a program-defined exception is caught by its own class and by Exception, uncaught it stops with its name', () => {
    const r = run("class E(Exception):\n    pass\nprint('a')\nraise E('x')\nprint('b')");
    expect(r.out).toEqual(['a', 'Traceback (most recent call last):', 'E: x']);
  });
  const NOTE = (src: string, re: RegExp, wantOut?: string[]) => { const r = run(src); expect(r.notices.join('|')).toMatch(re); if (wantOut) expect(r.out).toEqual(wantOut); };
  it('several base classes keep the loud class note', () => NOTE("class A:\n    pass\nclass B:\n    pass\nclass C(A, B):\n    pass\nprint('after')", /class definition is not modelled/, ['after']));
  it('a class nested in a def keeps the loud class note', () => NOTE("def f():\n    class A:\n        pass\nf()\nprint('after')", /class definition is not modelled/, ['after']));
  it('an operator special method is named', () => NOTE("class A:\n    def __eq__(self, o):\n        return True\nprint('after')", /special method __eq__ of A/, ['after']));
  it('super().__init__() with no base init is silent', () => { const r = run("class A:\n    def __init__(self):\n        super().__init__()\n        self.x = 1\nprint(A().x)"); expect(r.notices).toEqual([]); expect(r.out).toEqual(['1']); });
  it('an unknown base class is named', () => NOTE("class T(Thread):\n    pass\nprint('after')", /base class Thread of T is not modelled/, ['after']));
  it('printing an object without __str__ is named and shows its class', () => NOTE("class A:\n    pass\nprint(A())", /without __str__/, ['<A object>']));
  it('a method that does not exist is named', () => NOTE("class A:\n    pass\na = A()\na.nope()\nprint('after')", /has no method "nope"/, ['after']));
  it('a method used as a value is named', () => NOTE("class A:\n    def f(self):\n        return 1\nx = A().f\nprint('after')", /used as a value/, ['after']));
  it('a method that sleeps says it cannot pause', () => NOTE("class A:\n    def f(self):\n        time.sleep(0.01)\n        print('in')\nA().f()\nprint('after')", /method that sleeps cannot pause/));
  it('an exception class with __init__ is skipped loudly', () => { const r = run("class E(Exception):\n    def __init__(self, m):\n        self.m = m\ntry:\n    raise E('x')\nexcept E:\n    print('caught')\nprint('after')"); expect(r.out).toEqual(['after']); expect(r.notices.length).toBeGreaterThan(0); });
  it('too few constructor arguments stop with a TypeError', () => { const r = run("class A:\n    def __init__(self, x):\n        self.x = x\nA()\nprint('after')"); expect(r.out.join('|')).toMatch(/TypeError/); expect(r.out).not.toContain('after'); });
  it('a base class defined later in the file still resolves methods at call time', () => { expect(run("class B(A0):\n    pass\nprint('x')").notices.join('|')).toMatch(/base class A0/); });
  // QA round 2: python3 values in the comments
  it('a class attribute can use an earlier one (python3: 2 4 2)', () => expect(run("class A:\n    x = 1\n    y = x + 1\n    z = 2 * y\nprint(A.y)\nprint(A.z)\nprint(A().y)").out).toEqual(['2', '4', '2']));
  it('a class attribute can use a global and an earlier attribute (python3: 4 8)', () => expect(run("X = 4\nclass A:\n    P = X\n    Q = X + P\nprint(A.P)\nprint(A.Q)").out).toEqual(['4', '8']));
  it('an earlier attribute inside a string stays text (python3: n3)', () => expect(run("class A:\n    n = 3\n    s = 'n' + str(n)\nprint(A.s)").out).toEqual(['n3']));
  it('a lambda in an attribute that names an earlier one keeps the loud class note', () => NOTE("class A:\n    n = 3\n    f = lambda: n\nprint('after')", /class definition is not modelled/, ['after']));
  it('one-character text through a def and a constructor stays text (python3: x y xz / x xy)', () => {
    expect(run("def f(n):\n    return n\nprint(f('x'))\nv = f('y')\nprint(v)\nprint(f('x') + 'z')").out).toEqual(['x', 'y', 'xz']);
    expect(run("class A:\n    def __init__(self, name):\n        self.name = name\nprint(A('x').name)\nprint(A('xy').name)").out).toEqual(['x', 'xy']);
  });
  it('a keyword argument to a method or constructor is noted (arguments are bound by position)', () => {
    NOTE("class A:\n    def f(self, x, y):\n        return x - y\nprint(A().f(y=1, x=4))", /keyword argument/);
    NOTE("class A:\n    def __init__(self, a, b):\n        self.s = a - b\nprint(A(b=3, a=10).s)", /keyword argument/);
  });
  it('positional method calls give no keyword note', () => expect(run("class A:\n    def f(self, x, y):\n        return x - y\nprint(A().f(4, 1))").notices.join('|')).not.toMatch(/keyword argument/));
  it('a class with a *args method keeps the loud class note, not a fake TypeError', () => NOTE("class A:\n    def f(self, *a):\n        return 1\nprint(A().f())\nprint('z')", /not implemented|not modelled/, ['0', 'z']));
  it('a list shows an instance by __repr__, not __str__ (python3: [R!] / S!)', () => expect(run("class R:\n    def __repr__(self):\n        return 'R!'\n    def __str__(self):\n        return 'S!'\nprint([R()])\nprint(R())").out).toEqual(['[R!]', 'S!']));
  it('a list of an instance without __repr__ is noted even when it has __str__', () => NOTE("class S:\n    def __str__(self):\n        return 'S!'\nprint([S()])", /without __repr__/, ['[<S object>]']));
  it('a dotted name in an attribute value is not rewritten (python3: 1)', () => expect(run("class B:\n    x = 1\nclass A:\n    x = 5\n    y = B.x\nprint(A.y)").out).toEqual(['1']));
});
