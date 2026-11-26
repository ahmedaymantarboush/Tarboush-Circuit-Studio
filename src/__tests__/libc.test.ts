// libc basics in the firmware interpreter: implemented over a byte view, or reported loudly. Never a silent wrong answer.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

function project(code: string): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Libc check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: [], wires: [],
  };
}
/** Runs setup() and returns the serial lines and the Sim notices. */
function exec(globals: string, body: string) {
  const e = new SimulationEngine(project(`${globals}\nvoid setup(){ Serial.begin(115200); ${body} }\nvoid loop(){ delay(1000); }`));
  for (let i = 0; i < 3; i++) e.step(20);
  const notices = ((e as any).getProtocolEvents?.() ?? (e as any).protocolEvents).filter((ev: any) => ev.bus === 'Sim').map((ev: any) => ev.summary as string);
  return { out: (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean), notices };
}
const sign = (s: string) => Math.sign(Number(s));

describe('memcmp', () => {
  const G = 'int a[3] = {1,2,3}; int b[3] = {1,2,4}; uint8_t x[4] = {1,2,3,4}; uint8_t y[4] = {1,2,3,5};';
  it('equal, less and greater', () => {
    const { out } = exec(G, 'Serial.println(memcmp(a, a, sizeof(a))); Serial.println(memcmp(a, b, sizeof(a))); Serial.println(memcmp(b, a, sizeof(a)));');
    expect(out[0]).toBe('0');
    expect(sign(out[1])).toBeLessThan(0);
    expect(sign(out[2])).toBeGreaterThan(0);
  });
  it('only compares n bytes', () => {
    const { out } = exec(G, 'Serial.println(memcmp(x, y, 3)); Serial.println(memcmp(x, y, 4));');
    expect(out[0]).toBe('0');
    expect(sign(out[1])).toBeLessThan(0);
  });
  it('a difference inside the 4-byte int shows up when n covers it', () => {
    const { out } = exec(G, 'Serial.println(memcmp(a, b, 8)); Serial.println(memcmp(a, b, 9));');
    expect(out[0]).toBe('0');
    expect(sign(out[1])).toBeLessThan(0);
  });
  it('unsupported shapes are reported and never compare equal', () => {
    const { out, notices } = exec('float f[2] = {1.5, 2.5};', 'Serial.println(memcmp(f, f, 8));');
    expect(out[0]).not.toBe('0');
    expect(notices.join('|')).toContain('memcmp');
  });
});

describe('reads past the data and signed values', () => {
  it('memcmp with n beyond the arrays is reported, not compared', () => {
    const { out, notices } = exec('int a[3] = {1,2,3};', 'Serial.println(memcmp(a, a, 100));');
    expect(out[0]).not.toBe('0');
    expect(notices.join('|')).toContain('memcmp');
  });
  it('memcpy keeps negative ints negative', () => {
    const { out } = exec('int a[2] = {-5, 7}; int b[2];', 'memcpy(b, a, sizeof(a)); Serial.println(b[0]); Serial.println(b[1]);');
    expect(out.slice(0, 2)).toEqual(['-5', '7']);
  });
});

describe('sizeof knows element sizes', () => {
  it('char, short and int arrays', () => {
    const { out } = exec('char c[16]; uint16_t s[5]; int i[3] = {1,2,3};', 'Serial.println(sizeof(c)); Serial.println(sizeof(s)); Serial.println(sizeof(i));');
    expect(out.slice(0, 3)).toEqual(['16', '10', '12']);
  });
});

describe('strings', () => {
  const G = 'char buf[16];';
  it('strlen, strcmp, strncmp', () => {
    const { out } = exec(G, 'Serial.println(strlen("abc")); Serial.println(strcmp("abc","abc")); Serial.println(strcmp("abc","abd")); Serial.println(strcmp("b","a")); Serial.println(strncmp("abcX","abcY",3)); Serial.println(strncmp("abcX","abcY",4));');
    expect(out[0]).toBe('3');
    expect(out[1]).toBe('0');
    expect(sign(out[2])).toBeLessThan(0);
    expect(sign(out[3])).toBeGreaterThan(0);
    expect(out[4]).toBe('0');
    expect(sign(out[5])).toBeLessThan(0);
  });
  it('strcpy, strcat, strncpy and strlen on a char buffer', () => {
    const { out } = exec(G, 'strcpy(buf, "hey"); Serial.println(strlen(buf)); strcat(buf, " you"); Serial.println(buf); Serial.println(strlen(buf)); strncpy(buf, "ABCDEFGH", 3); Serial.println(buf); strncat(buf, "12345", 2); Serial.println(buf);');
    expect(out).toEqual(['3', 'hey you', '7', 'ABC you', 'ABC you12']);
  });
  it('strncpy pads with NULs', () => {
    const { out } = exec(G, 'strcpy(buf, "xxxxxxxx"); strncpy(buf, "ab", 6); Serial.println(strlen(buf)); Serial.println(buf[3]);');
    expect(out).toEqual(['2', '0']);
  });
  it('a copy that would overflow the buffer writes nothing and is reported', () => {
    const { out, notices } = exec('char small[4];', 'strcpy(small, "abc"); strcpy(small, "toolongvalue"); Serial.println(small);');
    expect(out[0]).toBe('abc');
    expect(notices.join('|')).toContain('strcpy');
  });
  it('memcpy and memset', () => {
    const { out } = exec('int a[3] = {1,2,3}; int b[3]; char c[8];', 'memcpy(b, a, sizeof(a)); Serial.println(b[2]); memset(b, 0, sizeof(b)); Serial.println(b[2]); memset(c, 65, 3); c[3] = 0; Serial.println(c);');
    expect(out).toEqual(['3', '0', 'AAA']);
  });
  it('strchr is reported as unsupported instead of returning NULL quietly', () => {
    const { notices } = exec(G, 'Serial.println(strchr("abc", 98));');
    expect(notices.join('|')).toContain('strchr');
  });
});

describe('number and character helpers', () => {
  it('atoi, atof, toupper, tolower, isdigit, isalpha, isspace', () => {
    const { out } = exec('', 'Serial.println(atoi("42abc")); Serial.println(atoi("-7")); Serial.println(atoi("x")); Serial.printf("%.2f\\n", atof("3.25")); Serial.println(toupper(97)); Serial.println(tolower(66)); Serial.println(isdigit(53)); Serial.println(isdigit(65)); Serial.println(isalpha(65)); Serial.println(isspace(32));');
    expect(out).toEqual(['42', '-7', '0', '3.25', '65', '98', '1', '0', '1', '1']);
  });
});
