import { describe, expect, it } from 'vitest';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';

function run(code: string, kind = 'arduino-uno') {
  const out: string[] = [];
  const r = createBoardRunner(
    { id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] },
    getBoardDefinition(kind), code,
    { onSerialOut: (t) => out.push(t), onProtocolEvent: () => {}, readPinVoltage: () => 0 },
  );
  r.step(30);
  return out.join('').trim().split(/\r?\n/);
}

describe('interpreter semantics (regressions)', () => {
  it('assignments inside if / for / while bodies reach the enclosing function variables', () => {
    expect(run(`int g = 0;
void setup() { Serial.begin(9600);
  int peak = 0; for (int i = 0; i < 5; i++) { if (i > 2) peak = i; } Serial.println(peak);
  int sum = 0; for (int i = 0; i < 5; i++) { int v = i * 2; if (v > 3) { sum = sum + v; } } Serial.println(sum);
  for (int i = 0; i < 3; i++) { g += 2; } Serial.println(g);
  int k = 0; while (k < 3) { k++; } Serial.println(k);
  int total = 0; for (int i = 0; i < 4; i++) { for (int j = 0; j < 2; j++) { total += 1; } } Serial.println(total);
} void loop() {}`)).toEqual(['4', '18', '6', '3', '8']);
  });

  it('a block-local variable shadows and does not leak', () => {
    expect(run(`void setup() { Serial.begin(9600);
  int x = 1; { int x = 5; x = 6; } Serial.println(x);
  for (int i = 0; i < 2; i++) { int y = i; } Serial.println(x);
} void loop() {}`)).toEqual(['1', '1']);
  });

  it('local arrays: declared with a size, filled in loops, passed to functions', () => {
    expect(run(`int sumOf(int a[], int n) { int s = 0; for (int i = 0; i < n; i++) { s += a[i]; } return s; }
void setup() { Serial.begin(9600); int a[4]; for (int i = 0; i < 4; i++) { a[i] = i + 1; } Serial.println(sumOf(a, 4)); }
void loop() {}`)).toEqual(['10']);
  });

  it('declarations, constructors, strings and print formats', () => {
    expect(run(`Servo s; int a = 1, b = 2, c;
void setup() { Serial.begin(9600); c = a + b; Serial.println(c);
  Serial.print("-"); Serial.print("+"); Serial.println("*");
  Serial.println(255, HEX); Serial.println(5, BIN); Serial.println(3.14159, 3); Serial.println(2.5); }
void loop() {}`)).toEqual(['3', '-+*', 'FF', '101', '3.142', '2.50']);
  });
});
