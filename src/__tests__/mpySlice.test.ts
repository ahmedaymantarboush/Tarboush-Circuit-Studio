// MicroPython slices: x[a:b], x[a:], x[:b], x[a:b:c], x[::-1] on lists and text. Expected values come from real python3.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Ops check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import Pin\nimport time\n${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}

const GOOD: Array<[string, string[]]> = [
  ["a=[1,2,3]\nprint(a[len([1.5, 2.5]):])", ["[3]"]],
  ["a=[1,2,3]\nprint(a['x/y'.find('y')-1:])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a['a.5'.find('5')-1:])", ["[2, 3]"]],
  ["a=[1,2,3]\nx=1.0\nprint(a[len('x'):])", ["[2, 3]"]],
  ["a=[1,2,3]\nx=1.0\nprint(a['x'.find('x')+1:])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[ 'math.pi'.find('p')-4:])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[int(1.5):])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[len('math.x')-5:])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[len('a.5'):])", ["[]"]],
  ["a=[1,2,3]\nprint(a[round(1.4):])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[int(2.5):])", ["[3]"]],
  ["a=[1,2,3]\nprint(a[len(\"x/y\")-2:])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[len('1e5')-2:])", ["[2, 3]"]],
  ["a=[1,2,3]\nprint(a[1//1:])", ["[2, 3]"]],
  ["a=['x.y','b']\nprint(a[0][1:2])", ["."]],
  ["a=[1,2,3,4]\nn=2\nprint(a[n*1:n+1])", ["[3]"]],
  ["print('a.b'[1:])", [".b"]],
  ["a=[1,2,3]\nb=[1,2]\nprint(a[b[0:1][0]:])", ["[2, 3]"]],
  ["s='hello'\nprint(s[1:3])", ["el"]],
  ["a=[1,2,3,4]\nprint(a[1:3])", ["[2, 3]"]],
  ["a=[1,2,3,4]\nprint(a[::-1])", ["[4, 3, 2, 1]"]],
  ["s='hello'\nprint(s[::-1])", ["olleh"]],
  ["a=[1,2,3,4]\nprint(a[:2])", ["[1, 2]"]],
  ["a=[1,2,3,4]\nprint(a[-2:])", ["[3, 4]"]],
  ["a=[1,2,3]\nb=a[:]\nb.append(4)\nprint(a,b)", ["[1, 2, 3] [1, 2, 3, 4]"]],
  ["s='hello'\nprint(s[:-1])", ["hell"]],
  ["a=[1,2,3]\nprint(a[5:9])", ["[]"]],
  ["a=[1,2,3,4,5]\nprint(a[::2])", ["[1, 3, 5]"]],
  ["s='hello'\nprint(s[1:4:2])", ["el"]],
  ["a=[1,2,3,4,5]\nprint(a[1:4][1:])", ["[3, 4]"]],
  ["a=[[1,2],[3,4]]\nprint(a[1][0:1])", ["[3]"]],
  ["a=[1,2,3,4]\ni=1\nprint(a[i+1:len(a)])", ["[3, 4]"]],
  ["a=[1,2,3]\nprint(a[-1:-4:-1])", ["[3, 2, 1]"]],
  ["s='abc'\nprint(s[10:])", []],
  ["d=[1,2,3]\nprint(d[1:][0])", ["2"]],
  ["a=[1,2,3,4,5]\nprint(a[3:0:-1])", ["[4, 3, 2]"]],
  ["a=[1,2,3,4,5]\nprint(a[-10:2])", ["[1, 2]"]],
  ["a=[1,2,3,4,5]\nprint(a[1:-1])", ["[2, 3, 4]"]],
  ["a=[1,2,3,4,5]\nprint(a[:-2])", ["[1, 2, 3]"]],
  ["a=[1,2,3,4,5]\nprint(a[-3:-1])", ["[3, 4]"]],
  ["a=[1,2,3,4,5]\nprint(a[4:1])", ["[]"]],
  ["a=[1,2,3,4,5]\nprint(a[::-2])", ["[5, 3, 1]"]],
  ["a=[1,2,3,4,5]\nprint(a[-1::-1])", ["[5, 4, 3, 2, 1]"]],
  ["a=[1,2,3,4,5]\nprint(a[:-6:-1])", ["[5, 4, 3, 2, 1]"]],
  ["a=[1,2,3,4,5]\nprint(a[100:-100:-1])", ["[5, 4, 3, 2, 1]"]],
  ["s='hello world'\nprint(s[6:])", ["world"]],
  ["s='hello world'\nprint(s[-5:-1])", ["worl"]],
  ["s='hello'\nprint(s[::2])", ["hlo"]],
  ["s='hello'\nprint(len(s[:]))", ["5"]],
  ["a=[1,2,3]\nb=a[:]\nb[0]=9\nprint(a,b)", ["[1, 2, 3] [9, 2, 3]"]],
  ["a=[1,2,3]\nx=a[0:2]\nprint(x[0]+x[1])", ["3"]],
  ["a=[3,4]\nprint('v',a[:1])", ["v [3]"]],
  ["print('abc'[1:])", ["bc"]],
  ["print(\"hello\".upper()[1:3])", ["EL"]],
  ["a=[1,2,3]\nprint(a[1:2]+a[0:1])", ["[2, 1]"]],
  ["a=[1,2,3]\nprint(len(a[:2]))", ["2"]],
  ["a=[1,2,3]\nif a[1:] == [2,3]:\n    print('y')", ["y"]],
  ["a=[1,2,3]\nn=0\nwhile n<len(a[:]):\n    n+=1\nprint(n)", ["3"]],
];
const LOUD: Array<[string, RegExp]> = [
  ["a=[1,2,3]\nprint(a[round(1.4, 1):])", /float is a TypeError/],
  ["a=[1,2,3]\nx=1.0\nprint(a[x:])", /assigned a float elsewhere/],
  ["a=[1,2,3]\nx=1.5\nprint(a[:x])", /assigned a float elsewhere/],
  ["a=[1,2,3]\nx=2/1\nprint(a[::x])", /assigned a float elsewhere/],
  ["a=[1,2,3]\nprint(a[math.sqrt(1):])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[1.0:])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[-0.0:])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[float(1):])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[1/1:])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[:2.5])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[::1e0])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[.5:])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[1:2.0])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[::-1.0])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a[math.floor(1)/1:])", /float is a TypeError/],
  ["a=[1,2,3]\nprint(a['a':])", /whole numbers/],
  ["a=[1,2,3]\nprint(a[:'a'])", /whole numbers/],
  ["a=[1,2,3]\nprint(a[::'a'])", /whole numbers/],
  ["s='hello'\nprint(s['e':])", /whole numbers/],
  ["s='hello'\nc='e'\nprint(s[c:])", /whole numbers/],
  ["a=[1,2,3]\nprint(a['ab':])", /whole numbers/],
  ["print('{}'.format('xy')[1:])", /line \d+: the simulator did not model this/],
  ["a=[1,2,3]\nfor v in a[1:]:\n    print(v)", /for loop over/],
  ["a=[1,2,3]\nfor v in a[::-1]:\n    print(v)", /for loop over/],
  ["a=[1,2,3]\na[0:2]+=[9]\nprint(a)", /line \d+: the simulator did not model this|assign|slicing/],
  ["a=[1,2,3]\nprint(a[::0])", /slice step cannot be zero/],
  ["a=[1,2,3]\nprint(a[1.5:2])", /float is a TypeError/],
  ["x=5\nprint(x[1:2])", /only a list or a text/],
];
describe('python3 output, no notice', () => {
  for (const [src, want] of GOOD) it(src.replace(/\n/g, ' ; '), () => { const r = run(src); expect(r.out).toEqual(want); expect(r.notices).toEqual([]); });
});
describe('loud, never silent', () => {
  for (const [src, re] of LOUD) it(src.replace(/\n/g, ' ; '), () => { expect(run(src).notices.join('|')).toMatch(re); });
});
