import { describe, expect, it } from 'vitest';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { RadioScenario, RadioEvent } from '../simulation/radio/types';

const scenario: RadioScenario = { wifi: { aps: [
  { ssid: 'Home', auth: 'wpa2-psk', password: 'pw12345678', channel: 6, rssi: -52, dhcp: { ip: '192.168.1.50', gateway: '192.168.1.1', netmask: '255.255.255.0', dns: '192.168.1.1' }, connectDelayMs: 1000 },
  { ssid: 'Guest', auth: 'open', channel: 1, rssi: -75 },
] } };

function run(code: string, steps = 200, sc: RadioScenario | null = scenario) {
  const out: string[] = []; const ev: RadioEvent[] = [];
  const r = createBoardRunner(
    { id: 'b', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] } as any,
    getBoardDefinition('esp32-devkit-v1'), code,
    { onSerialOut: (t: string) => out.push(t), onProtocolEvent: () => {}, readPinVoltage: () => 0, radioScenario: () => sc ?? undefined, onRadioEvent: (e: RadioEvent) => ev.push(e) } as any,
  );
  for (let i = 0; i < steps; i++) r.step(30);
  return { lines: out.join('').trim().split(/\r?\n/), ev };
}

describe('Arduino WiFi on the simulated radio', () => {
  it('connects, prints IP, and the status loop terminates on virtual time', () => {
    const { lines, ev } = run(`void setup(){ Serial.begin(115200); WiFi.begin("Home","pw12345678");
      while (WiFi.status() != WL_CONNECTED) { delay(250); }
      Serial.println("up"); Serial.println(WiFi.localIP()); Serial.println(WiFi.RSSI()); } void loop(){}`);
    expect(lines).toEqual(['up', '192.168.1.50', '-52']);
    expect(ev.some(e => e.kind === 'wifi-got-ip')).toBe(true);
  });
  it('wrong password reports connect-failed status, never connected', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); WiFi.begin("Home","bad");
      delay(3000); Serial.println(WiFi.status()); Serial.println(WiFi.localIP()); } void loop(){}`);
    expect(lines).toEqual(['4', '0.0.0.0']);
  });
  it('unknown SSID gives NO_SSID_AVAIL', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); WiFi.begin("Nope","x"); delay(3000); Serial.println(WiFi.status()); } void loop(){}`);
    expect(lines).toEqual(['1']);
  });
  it('scanNetworks lists virtual APs sorted by signal', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); int n = WiFi.scanNetworks(); Serial.println(n);
      for (int i = 0; i < n; i++) { Serial.println(WiFi.SSID(i)); Serial.println(WiFi.RSSI(i)); } } void loop(){}`);
    expect(lines).toEqual(['2', 'Home', '-52', 'Guest', '-75']);
  });
  it('legacy esp_wifi_connect() still reaches the default virtual AP when no scenario is set', () => {
    const { ev } = run(`void setup(){ esp_wifi_init(NULL); esp_wifi_start(); esp_wifi_connect(); } void loop(){}`, 100, null);
    expect(ev.some(e => e.kind === 'wifi-got-ip' && e.ip === '192.168.4.12')).toBe(true);
  });
});
