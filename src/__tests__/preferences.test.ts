// Preferences (Arduino-ESP32) over NVS. Key and namespace limit: 15 characters (ESP-IDF NVS documentation).
// Contents live for the simulation run only; real NVS flash keeps them across resets (not modelled).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(g: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Prefs check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: `#include <Preferences.h>\nPreferences p;\n${g}\nvoid setup(){ Serial.begin(9600); ${body} }\nvoid loop(){ delay(1000); }` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? ''));
  return { out, notices };
}
const P = (b: string) => `p.begin("ns", false); ${b}`;

describe('Preferences', () => {
  it('putInt / getInt round trip and the byte count returned', () => {
    expect(run('', P('Serial.println(p.putInt("k", 7)); Serial.println(p.getInt("k", 0)); p.end();'))).toEqual({ out: ['4', '7'], notices: [] });
  });
  it('a missing key returns the default', () => {
    expect(run('', P('Serial.println(p.getInt("nope", 42)); Serial.println(p.isKey("nope"));')).out).toEqual(['42', '0']);
  });
  it('types wrap like the C types', () => {
    expect(run('', P('p.putUChar("a", 300); Serial.println(p.getUChar("a", 0)); p.putChar("b", 200); Serial.println(p.getChar("b", 0)); p.putUShort("c", 70000); Serial.println(p.getUShort("c", 0)); p.putShort("d", 40000); Serial.println(p.getShort("d", 0));')).out).toEqual(['44', '-56', '4464', '-25536']);
  });
  it('putUInt keeps 32 bits', () => {
    expect(run('', P('p.putUInt("u", 4000000000UL); Serial.println(p.getUInt("u", 0));')).out).toEqual(['4000000000']);
  });
  it('reading a key as a different stored type gives the default', () => {
    expect(run('', P('p.putInt("k", 5); Serial.println(p.getUInt("k", 99));')).out).toEqual(['99']);
  });
  it('bool and float', () => {
    expect(run('', P('p.putBool("b", true); Serial.println(p.getBool("b", false)); p.putFloat("f", 2.5); Serial.println(p.getFloat("f", 0));')).out).toEqual(['1', '2.50']);
  });
  it('float is stored as 32 bits (16777217 rounds to 16777216)', () => {
    expect(run('', P('p.putFloat("f", 16777217.0); Serial.println(p.getFloat("f", 0), 0); p.putDouble("d", 16777217.0); Serial.println(p.getDouble("d", 0), 0);')).out).toEqual(['16777216', '16777217']);
  });
  it('putBool stores 0 or 1', () => {
    expect(run('', P('p.putBool("b", 5); Serial.println(p.getBool("b", false)); Serial.println(p.getUChar("b", 9));')).out).toEqual(['1', '1']);
  });
  it('after end() nothing is stored or read until begin() again', () => {
    expect(run('', P('p.putInt("k", 3); p.end(); Serial.println(p.putInt("k", 4)); Serial.println(p.getInt("k", -1)); p.begin("ns", false); Serial.println(p.getInt("k", -1));')).out).toEqual(['0', '-1', '3']);
  });
  it('getString of a key stored as int gives the default', () => {
    expect(run('', P('p.putInt("k", 3); Serial.println(p.getString("k", "dflt"));')).out).toEqual(['dflt']);
  });
  it('strings', () => {
    expect(run('', P('Serial.println(p.putString("s", "hello")); Serial.println(p.getString("s", "dflt")); Serial.println(p.getString("zz", "dflt"));')).out).toEqual(['5', 'hello', 'dflt']);
  });
  it('bytes', () => {
    expect(run('', P('uint8_t a[3] = {1,2,3}; uint8_t b[3] = {0,0,0}; Serial.println(p.putBytes("x", a, 3)); Serial.println(p.getBytesLength("x")); Serial.println(p.getBytes("x", b, 3)); Serial.println(b[2]);')).out).toEqual(['3', '3', '3', '3']);
  });
  it('getBytes into a too-small buffer fails with 0', () => {
    expect(run('', P('uint8_t a[3] = {1,2,3}; uint8_t b[2] = {0,0}; p.putBytes("x", a, 3); Serial.println(p.getBytes("x", b, 2));')).out).toEqual(['0']);
  });
  it('remove and clear', () => {
    expect(run('', P('p.putInt("a", 1); p.putInt("b", 2); Serial.println(p.remove("a")); Serial.println(p.isKey("a")); Serial.println(p.isKey("b")); p.clear(); Serial.println(p.isKey("b"));')).out).toEqual(['1', '0', '1', '0']);
  });
  it('namespaces are separate and survive end() and a second begin()', () => {
    expect(run('', 'p.begin("one", false); p.putInt("k", 1); p.end(); p.begin("two", false); Serial.println(p.getInt("k", -1)); p.end(); p.begin("one", true); Serial.println(p.getInt("k", -1)); p.end();').out).toEqual(['-1', '1']);
  });
  it('a read-only namespace refuses writes (returns 0)', () => {
    expect(run('', 'p.begin("ns", false); p.putInt("k", 1); p.end(); p.begin("ns", true); Serial.println(p.putInt("k", 9)); Serial.println(p.getInt("k", 0)); p.end();').out).toEqual(['0', '1']);
  });
  it('read-only begin of a namespace that does not exist returns false', () => {
    expect(run('', 'Serial.println(p.begin("none", true));').out).toEqual(['0']);
  });
  it('put before begin returns 0 and stores nothing', () => {
    expect(run('', 'Serial.println(p.putInt("k", 1)); p.begin("ns", false); Serial.println(p.getInt("k", -5));').out).toEqual(['0', '-5']);
  });
  it('a key longer than 15 characters fails loudly', () => {
    const r = run('', P('Serial.println(p.putInt("abcdefghijklmnop", 1));'));
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/Preferences\.putInt\(\): the simulator did not model this fully/);
    expect(run('', P('Serial.println(p.putInt("abcdefghijklmno", 1));')).out).toEqual(['4']);
  });
  it('a namespace longer than 15 characters fails loudly', () => {
    const r = run('', 'Serial.println(p.begin("abcdefghijklmnop", false));');
    expect(r.out).toEqual(['0']);
    expect(r.notices.join('|')).toMatch(/Preferences\.begin\(\): the simulator did not model this fully/);
  });
  it('64-bit values are loud, not stored wrong', () => {
    expect(run('', P('p.putLong64("k", 5);')).notices.join('|')).toMatch(/Preferences\.putLong64\(\): the simulator did not model this fully/);
  });
  it('an unmodelled method is loud', () => {
    expect(run('', P('p.freeEntries();')).notices.join('|')).toMatch(/Preferences\.freeEntries\(\) is not implemented/);
  });
  it('a counter survives across loop runs in the same simulation (boot counter pattern)', () => {
    expect(run('', P('unsigned int n = p.getUInt("boot", 0); n++; p.putUInt("boot", n); Serial.println(n); p.end(); p.begin("ns", false); Serial.println(p.getUInt("boot", 0));')).out).toEqual(['1', '1']);
  });
  it('getString(key, buf, maxLen) fills the buffer and returns the length', () => {
    expect(run('', P('p.putString("s", "hello"); char b[16]; Serial.println(p.getString("s", b, 16)); Serial.println(b);')).out).toEqual(['6', 'hello']);
  });
  it('getString into a buffer that is too small returns 0 and leaves it alone', () => {
    expect(run('', P('p.putString("s", "hello"); char b[16] = "zz"; Serial.println(p.getString("s", b, 5)); Serial.println(b);')).out).toEqual(['0', 'zz']);
  });
  it('getString with maxLen exactly length+1 fits', () => {
    expect(run('', P('p.putString("s", "hello"); char b[6]; Serial.println(p.getString("s", b, 6)); Serial.println(b);')).out).toEqual(['6', 'hello']);
  });
  it('getString into a buffer on a missing key returns 0', () => {
    expect(run('', P('char b[8] = "q"; Serial.println(p.getString("none", b, 8)); Serial.println(b);')).out).toEqual(['0', 'q']);
  });
  it('begin() while already started returns false and keeps the first namespace', () => {
    expect(run('', 'Serial.println(p.begin("one", false)); Serial.println(p.begin("two", false)); p.putInt("k", 5); p.end(); p.begin("one", true); Serial.println(p.getInt("k", -1)); p.end(); Serial.println(p.begin("two", true));').out).toEqual(['1', '0', '5', '0']);
  });
  it('a failed read-only begin leaves it not started, so a later begin works', () => {
    expect(run('', 'Serial.println(p.begin("none", true)); Serial.println(p.begin("none", false));').out).toEqual(['0', '1']);
  });
  it('getBool is getUChar == 1, so a stored 2 reads false', () => {
    expect(run('', P('p.putUChar("u", 2); Serial.println(p.getBool("u", true));')).out).toEqual(['0']);
  });
  it('getBool of a stored 1 reads true even with a false default', () => {
    expect(run('', P('p.putUChar("u", 1); Serial.println(p.getBool("u", false));')).out).toEqual(['1']);
  });
  it('putFloat is a 4-byte blob and putDouble an 8-byte blob', () => {
    expect(run('', P('p.putFloat("f", 1.5); Serial.println(p.getBytesLength("f")); p.putDouble("d", 1.5); Serial.println(p.getBytesLength("d"));')).out).toEqual(['4', '8']);
  });
  it('getFloat reads a matching 4-byte blob and getDouble rejects it', () => {
    expect(run('', P('p.putFloat("f", 2.5); Serial.println(p.getFloat("f", 0)); Serial.println(p.getDouble("f", 7));')).out).toEqual(['2.50', '7.00']);
  });
  it('getFloat of an 8-byte double blob gives the default', () => {
    expect(run('', P('p.putDouble("d", 2.5); Serial.println(p.getFloat("d", 9));')).out).toEqual(['9.00']);
  });
  it('putBytes with length 0 stores nothing and returns 0', () => {
    expect(run('', P('uint8_t a[2] = {1, 2}; Serial.println(p.putBytes("b", a, 0)); Serial.println(p.isKey("b"));')).out).toEqual(['0', '0']);
  });
  it('getString writes the terminating NUL over old buffer contents', () => {
    expect(run('', P('p.putString("s", "hi"); char b[8] = "abcdefg"; Serial.println(p.getString("s", b, 8)); Serial.println(b);')).out).toEqual(['3', 'hi']);
  });
  it('getString refuses when the real array is smaller than the text even if maxLen is large', () => {
    expect(run('', P('p.putString("s", "hello"); char b[3] = "x"; Serial.println(p.getString("s", b, 99)); Serial.println(b);')).out).toEqual(['0', 'x']);
  });
  it('getStringLength is strlen+1 for a string key and 0 otherwise', () => {
    expect(run('', P('p.putString("s", "hello"); p.putInt("i", 1); Serial.println(p.getStringLength("s")); Serial.println(p.getStringLength("i")); Serial.println(p.getStringLength("none"));')).out).toEqual(['6', '0', '0']);
  });
});
