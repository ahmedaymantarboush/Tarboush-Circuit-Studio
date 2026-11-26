// MFRC522 (miguelbalboa): card presence, UID, wiring and power rules, and loud notices for calls the engine does not model.
// Generic-model: no real SPI/MIFARE stack. UNVERIFIED against the library source.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

type Opt = { present?: boolean; uid?: string; skip?: string[]; vcc?: string; kind?: string; ctor?: string };
function build(body: string, o: Opt = {}) {
  const code = `#include <SPI.h>\n#include <MFRC522.h>\n${o.ctor ?? 'MFRC522 rfid(10, 9);'}\nvoid setup(){ Serial.begin(9600); SPI.begin(); ${o.ctor ? '' : 'rfid.PCD_Init();'} }\nvoid loop(){ ${body} delay(100); }`;
  const w = (id: string, bp: string, cp: string) => ({ id, from: { nodeId: 'b', pinId: bp }, to: { nodeId: 'r', pinId: cp } });
  const wires = [w('1', 'D10', 'SDA'), w('2', 'D13', 'SCK'), w('3', 'D11', 'MOSI'), w('4', 'D12', 'MISO'), w('5', 'GND', 'GND'), w('6', 'D9', 'RST'), w('7', o.vcc ?? '3V3', 'VCC')].filter((x) => !(o.skip ?? []).includes(x.id));
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Rfid check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [{ id: 'r', kind: o.kind ?? 'mfrc522-rfid', x: 400, y: 400, rotation: 0, props: { cardPresent: o.present ?? true, cardUid: o.uid ?? 'DE:AD:BE:EF' } }], wires } as any);
  return e;
}
function run(body: string, o: Opt = {}) {
  const e = build(body, o);
  for (let i = 0; i < 20; i++) e.step(20);
  const logs = Object.values(e.getSerialLogs() as Record<string, string>).join('');
  const sim = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { logs, sim };
}
const read = 'if (rfid.PICC_IsNewCardPresent()) { if (rfid.PICC_ReadCardSerial()) { Serial.print("UID:"); Serial.print(rfid.uid.size); Serial.print(":"); for (byte i = 0; i < rfid.uid.size; i++) { Serial.print(rfid.uid.uidByte[i], HEX); Serial.print(" "); } Serial.println(); } } else Serial.println("none");';

describe('MFRC522', () => {
  it('reads the card UID when a card is present and the module is wired and powered', () => {
    const r = run(read);
    expect(r.logs).toContain('UID:4:DE AD BE EF');
    expect(r.sim).toEqual([]);
  });
  it('a 7-byte UID has size 7', () => {
    expect(run(read, { uid: '04:A3:29:7B:1C:40:80' }).logs).toContain('UID:7:4 A3 29 7B 1C 40 80');
  });
  it('reports no card when none is present', () => {
    const r = run(read, { present: false });
    expect(r.logs).toContain('none');
    expect(r.logs).not.toContain('UID:');
  });
  it('a card that stays in the field is new only once; after it leaves and returns it is new again', () => {
    const r = run('Serial.println(rfid.PICC_IsNewCardPresent());');
    expect(r.logs.replace(/\s/g, '').startsWith('1')).toBe(true);
    expect(r.logs.replace(/\s/g, '').slice(1)).toMatch(/^0+$/);
    const e = build('Serial.println(rfid.PICC_IsNewCardPresent() ? "new" : "old");');
    for (let i = 0; i < 10; i++) e.step(20);
    const card = (e as any).project.components.find((c: any) => c.id === 'r');
    card.props.cardPresent = false; for (let i = 0; i < 10; i++) e.step(20);
    card.props.cardPresent = true; for (let i = 0; i < 10; i++) e.step(20);
    const lines = (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
    expect(lines.filter((l) => l === 'new').length).toBe(2);
  });
  it('PICC_ReadCardSerial without a card request first does not read', () => {
    const r = run('Serial.println(rfid.PICC_ReadCardSerial() ? "got" : "no");');
    expect(r.logs).toContain('no');
    expect(r.logs).not.toContain('got');
  });
  it('a PN532 part is not an MFRC522 reader (no cross-chip read)', () => {
    const r = run(read, { kind: 'pn532-nfc' });
    expect(r.logs).not.toContain('UID:');
  });
  it.each([
    ['SS (SDA) not wired', ['1']], ['SCK not wired', ['2']], ['MOSI not wired', ['3']], ['MISO not wired', ['4']], ['GND not wired', ['5']], ['RST not wired to the sketch RST pin', ['6']], ['VCC not wired', ['7']],
  ])('no read when %s', (_n, skip) => {
    const r = run(read, { skip: skip as string[] });
    expect(r.logs).not.toContain('UID:');
  });
  it('unmodelled calls are loud, halt is quiet', () => {
    const r = run('rfid.PICC_HaltA(); rfid.PCD_StopCrypto1(); rfid.PICC_DumpToSerial(&rfid.uid);');
    expect(r.sim.some((x) => /MFRC522\.PICC_DumpToSerial\(\) is not implemented/.test(x))).toBe(true);
    expect(r.sim.some((x) => /PICC_HaltA|StopCrypto1/.test(x))).toBe(false);
  });
  it('PCD_Authenticate returns an error status, never OK, and is loud', () => {
    const r = run('byte st = rfid.PCD_Authenticate(0x60, 4, 0, &rfid.uid); Serial.println(st);');
    expect(r.logs.trim().split(/\r?\n/)[0]).not.toBe('0');
    expect(r.sim.some((x) => /MFRC522\.PCD_Authenticate\(\) is not implemented/.test(x))).toBe(true);
  });
  it('PICC_GetType gives a notice', () => {
    const r = run('byte t = rfid.PICC_GetType(rfid.uid.sak); Serial.println(t);');
    expect(r.sim.some((x) => /MFRC522\.PICC_GetType\(\) is not implemented/.test(x))).toBe(true);
  });
  it('a PN532 sketch does not read an MFRC522 part (no cross-chip read the other way)', () => {
    const e = build('uint8_t uid[7]; uint8_t len; Serial.println(nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &len) ? "got" : "no");', { ctor: 'Adafruit_PN532 nfc(2, 3);' });
    for (let i = 0; i < 20; i++) e.step(20);
    const logs = Object.values(e.getSerialLogs() as Record<string, string>).join('');
    expect(logs).toContain('no');
    expect(logs).not.toContain('got');
  });
});
