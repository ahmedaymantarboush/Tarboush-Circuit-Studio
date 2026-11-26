import { describe, expect, it } from 'vitest';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { RadioScenario, RadioEvent } from '../simulation/radio/types';

const scenario: RadioScenario = {
  wifi: { aps: [
    { ssid: 'Home', auth: 'wpa2-psk', password: 'pw12345678', channel: 6, rssi: -52, internet: true, connectDelayMs: 500 },
    { ssid: 'Offline', auth: 'open', channel: 1, rssi: -60, internet: false, connectDelayMs: 500 },
  ], hosts: [{ name: 'api.example.test', ip: '203.0.113.5', latencyMs: 40, http: { 'GET /hello': { status: 200, body: 'hi there' } } }] },
  ble: { peripherals: [
    { address: 'AA:BB:CC:DD:EE:01', name: 'HR-Sensor', rssi: -60, services: [{ uuid: '180d', characteristics: [] }] },
    { address: 'AA:BB:CC:DD:EE:02', name: 'Beacon', rssi: -80, services: [] },
  ] },
};
function run(code: string, steps = 300) {
  const out: string[] = []; const ev: RadioEvent[] = [];
  const r = createBoardRunner(
    { id: 'b', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] } as any,
    getBoardDefinition('esp32-devkit-v1'), code,
    { onSerialOut: (t: string) => out.push(t), onProtocolEvent: () => {}, readPinVoltage: () => 0, radioScenario: () => scenario, onRadioEvent: (e: RadioEvent) => ev.push(e) } as any,
  );
  for (let i = 0; i < steps; i++) r.step(30);
  return { lines: out.join('').trim().split(/\r?\n/), ev };
}
const conn = `WiFi.begin("Home","pw12345678"); while (WiFi.status() != WL_CONNECTED) { delay(100); }`;

describe('Arduino BLE scan on the simulated radio', () => {
  it('BLEDevice::init + scan lists virtual peripherals', () => {
    const { lines, ev } = run(`BLEScan* pScan;
void setup(){ Serial.begin(115200); BLEDevice::init("esp"); pScan = BLEDevice::getScan(); pScan->setActiveScan(true);
  BLEScanResults found = pScan->start(3, false); Serial.println(found.getCount());
  for (int i = 0; i < found.getCount(); i++) { BLEAdvertisedDevice d = found.getDevice(i); Serial.println(d.getName()); Serial.println(d.getRSSI()); } } void loop(){}`);
    expect(lines).toEqual(['2', 'HR-Sensor', '-60', 'Beacon', '-80']);
    expect(ev.some(e => e.kind === 'ble-adv')).toBe(true);
  });
});
describe('Arduino HTTPClient on the fake internet', () => {
  it('GET returns 200 and body from a virtual host', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); ${conn}
      HTTPClient http; http.begin("http://api.example.test/hello"); int code = http.GET(); Serial.println(code); Serial.println(http.getString()); http.end(); } void loop(){}`);
    expect(lines).toEqual(['200', 'hi there']);
  });
  it('unknown path 404, unknown host and offline AP give a negative error code', () => {
    const a = run(`void setup(){ Serial.begin(115200); ${conn}
      HTTPClient http; http.begin("http://api.example.test/nope"); Serial.println(http.GET());
      http.begin("http://nowhere.test/"); Serial.println(http.GET()); } void loop(){}`);
    expect(a.lines).toEqual(['404', '-1']);
    const b = run(`void setup(){ Serial.begin(115200); WiFi.begin("Offline"); while (WiFi.status() != WL_CONNECTED) { delay(100); }
      HTTPClient http; http.begin("http://api.example.test/hello"); Serial.println(http.GET()); } void loop(){}`);
    expect(b.lines).toEqual(['-1']);
  });
  it('GET without Wi-Fi fails and logs no packets', () => {
    const { lines, ev } = run(`void setup(){ Serial.begin(115200); HTTPClient http; http.begin("http://api.example.test/hello"); Serial.println(http.GET()); } void loop(){}`);
    expect(lines).toEqual(['-1']);
    expect(ev.filter(e => e.kind === 'packet' && e.entry.proto === 'http')).toHaveLength(0);
  });
  it('WiFiClient.connect succeeds only for known hosts when online', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); ${conn}
      WiFiClient c; Serial.println(c.connect("api.example.test", 80)); Serial.println(c.connected()); c.stop(); Serial.println(c.connected());
      Serial.println(c.connect("nowhere.test", 80)); } void loop(){}`);
    expect(lines).toEqual(['1', '1', '0', '0']);
  });
});
