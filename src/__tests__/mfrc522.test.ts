// MFRC522 (miguelbalboa): card presence, UID, and loud notices for calls the engine does not model.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(present: boolean, body: string) {
  const code = `#include <SPI.h>\n#include <MFRC522.h>\nMFRC522 rfid(10, 9);\nvoid setup(){ Serial.begin(9600); SPI.begin(); rfid.PCD_Init(); }\nvoid loop(){ ${body} delay(100); }`;
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Rfid check', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [{ id: 'r', kind: 'mfrc522-rfid', x: 400, y: 400, rotation: 0, props: { cardPresent: present, cardUid: 'DE:AD:BE:EF' } }], wires: [] } as any);
  for (let i = 0; i < 20; i++) e.step(20);
  const logs = Object.values(e.getSerialLogs() as Record<string, string>).join('');
  const sim = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { logs, sim };
}
const read = 'if (rfid.PICC_IsNewCardPresent()) { if (rfid.PICC_ReadCardSerial()) { Serial.print("UID:"); for (byte i = 0; i < rfid.uid.size; i++) { Serial.print(rfid.uid.uidByte[i], HEX); Serial.print(" "); } Serial.println(); } } else Serial.println("none");';

describe('MFRC522', () => {
  it('reads the card UID when a card is present', () => {
    const r = run(true, read);
    expect(r.logs).toContain('UID:DE AD BE EF');
    expect(r.sim).toEqual([]);
  });
  it('reports no card when none is present', () => {
    const r = run(false, read);
    expect(r.logs).toContain('none');
    expect(r.logs).not.toContain('UID:');
  });
  it('a card that stays in the field is new only once', () => {
    const r = run(true, 'Serial.println(rfid.PICC_IsNewCardPresent());');
    expect(r.logs.replace(/\s/g, '').startsWith('1')).toBe(true);
    expect(r.logs.replace(/\s/g, '').slice(1)).toMatch(/^0+$/);
  });
  it('unmodelled calls are loud, halt is quiet', () => {
    const r = run(true, 'rfid.PICC_HaltA(); rfid.PCD_StopCrypto1(); rfid.PICC_DumpToSerial(&rfid.uid);');
    expect(r.sim.some((x) => /MFRC522\.PICC_DumpToSerial\(\) is not implemented/.test(x))).toBe(true);
    expect(r.sim.some((x) => /PICC_HaltA|StopCrypto1/.test(x))).toBe(false);
  });
  it('PICC_ReadCardSerial without a card request first does not read', () => {
    const r = run(true, 'Serial.println(rfid.PICC_ReadCardSerial() ? "got" : "no");');
    expect(r.logs).toContain('no');
    expect(r.logs).not.toContain('got');
  });
});
