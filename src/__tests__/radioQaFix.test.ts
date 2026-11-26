import { describe, expect, it } from 'vitest';
import { createBoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { RadioScenario, RadioEvent, HttpRequest } from '../simulation/radio/types';

function make(captured: HttpRequest[]): RadioScenario {
  return {
    wifi: { aps: [{ ssid: 'Home', auth: 'open', channel: 6, rssi: -52, internet: true, connectDelayMs: 300 }],
      hosts: [{ name: 'api.example.test', ip: '203.0.113.5', latencyMs: 20, http: {
        'GET /hello': { status: 200, body: 'hi there' },
        'POST /items': { status: 200, body: '', respond: (r) => { captured.push(r); return { status: 201, body: 'created' }; } },
        'PUT /items': { status: 200, body: '', respond: (r) => { captured.push(r); return { status: 204, body: '' }; } },
        'GET /q': { status: 200, body: '', respond: (r) => { captured.push(r); return { status: 200, body: 'q-ok' }; } },
      } }] },
    ble: { peripherals: [{ address: 'AA:BB:CC:DD:EE:01', name: 'HR-Sensor', rssi: -60, services: [{ uuid: '180d', characteristics: [] }] }] },
  };
}
function run(code: string, captured: HttpRequest[] = [], steps = 300) {
  const out: string[] = []; const ev: RadioEvent[] = [];
  const sc = make(captured);
  const r = createBoardRunner(
    { id: 'b', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] } as any,
    getBoardDefinition('esp32-devkit-v1'), code,
    { onSerialOut: (t: string) => out.push(t), onProtocolEvent: () => {}, readPinVoltage: () => 0, radioScenario: () => sc, onRadioEvent: (e: RadioEvent) => ev.push(e) } as any,
  );
  for (let i = 0; i < steps; i++) r.step(30);
  return { lines: out.join('').split(/\r?\n/).filter(l => !l.startsWith('[SIM')).join('\n').trim().split('\n'), raw: out.join(''), ev };
}
const conn = `WiFi.begin("Home"); while (WiFi.status() != WL_CONNECTED) { delay(100); }`;

describe('QA 1: POST/PUT body and headers reach the scenario host', () => {
  it('POST', () => {
    const cap: HttpRequest[] = [];
    const { lines } = run(`void setup(){ Serial.begin(115200); ${conn} HTTPClient http; http.begin("http://api.example.test/items");
      http.addHeader("Content-Type", "application/json"); int c = http.POST("{\\"a\\":1}"); Serial.println(c); Serial.println(http.getString()); } void loop(){}`, cap);
    expect(lines).toEqual(['201', 'created']);
    expect(cap).toHaveLength(1);
    expect(cap[0]).toMatchObject({ method: 'POST', path: '/items', body: '{"a":1}' });
    expect(cap[0].headers['content-type']).toBe('application/json');
  });
  it('PUT', () => {
    const cap: HttpRequest[] = [];
    const { lines } = run(`void setup(){ Serial.begin(115200); ${conn} HTTPClient http; http.begin("http://api.example.test/items"); Serial.println(http.PUT("x=1")); } void loop(){}`, cap);
    expect(lines).toEqual(['204']);
    expect(cap[0]).toMatchObject({ method: 'PUT', body: 'x=1' });
  });
});
describe('QA 2: query string is stripped before route lookup and logged', () => {
  it('GET /q?x=1&y=2 hits route GET /q', () => {
    const cap: HttpRequest[] = [];
    const { lines, ev } = run(`void setup(){ Serial.begin(115200); ${conn} HTTPClient http; http.begin("http://api.example.test/q?x=1&y=2"); Serial.println(http.GET()); Serial.println(http.getString()); } void loop(){}`, cap);
    expect(lines).toEqual(['200', 'q-ok']);
    expect(cap[0]).toMatchObject({ path: '/q', query: 'x=1&y=2' });
    const tx = ev.find(e => e.kind === 'packet' && e.entry.proto === 'http' && e.entry.dir === 'tx');
    expect(tx && tx.kind === 'packet' && tx.entry.detail?.query).toBe('x=1&y=2');
  });
});
describe('QA 3: https is not faked', () => {
  it('https GET fails with -1 and emits a loud TLS notice, no 200', () => {
    const { lines, ev, raw } = run(`void setup(){ Serial.begin(115200); ${conn} HTTPClient http; http.begin("https://api.example.test/hello"); Serial.println(http.GET()); } void loop(){}`);
    expect(lines).toEqual(['-1']);
    const n = ev.find(e => e.kind === 'notice');
    expect(n && n.kind === 'notice' && n.message).toMatch(/TLS/);
    expect(raw).toMatch(/\[SIM NOTICE\].*TLS/);
    expect(ev.some(e => e.kind === 'packet' && e.entry.summary.includes('HTTP 200'))).toBe(false);
  });
});
describe('QA 4: errorToString gives real text', () => {
  it('static and instance forms', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); HTTPClient http;
      Serial.println(HTTPClient::errorToString(-1).c_str()); Serial.println(http.errorToString(-11).c_str());
      Serial.println(http.errorToString(-4)); Serial.println(http.errorToString(200)); Serial.println("end"); } void loop(){}`);
    expect(lines).toEqual(['connection refused', 'read Timeout', 'not connected', '', 'end']);
  });
});
describe('QA 5: WiFiClient byte stream', () => {
  it('HTTP request over print() gets a response through available/readString', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); ${conn} WiFiClient c; c.connect("api.example.test", 80);
      c.print("GET /hello HTTP/1.1\\r\\nHost: api.example.test\\r\\n\\r\\n");
      Serial.println(c.available() > 0); String first = c.readStringUntil('\\n'); Serial.println(first);
      String rest = c.readString(); Serial.println(rest.indexOf("hi there") >= 0); Serial.println(c.available()); } void loop(){}`);
    expect(lines).toEqual(['1', 'HTTP/1.1 200 OK\r', '1', '0']);
  });
  it('non-HTTP payload gets a loud notice and no reply', () => {
    const { lines, ev } = run(`void setup(){ Serial.begin(115200); ${conn} WiFiClient c; c.connect("api.example.test", 1883); c.print("MQTT"); Serial.println(c.available()); } void loop(){}`);
    expect(lines).toEqual(['0']);
    expect(ev.some(e => e.kind === 'notice')).toBe(true);
  });
  it('getStreamPtr exposes the response body', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); ${conn} HTTPClient http; http.begin("http://api.example.test/hello"); http.GET();
      WiFiClient* s = http.getStreamPtr(); Serial.println(s->available()); Serial.println(s->readString()); } void loop(){}`);
    expect(lines).toEqual(['8', 'hi there']);
  });
});
describe('QA 6: BLE address and UUID toString', () => {
  it('getAddress().toString().c_str() and getServiceUUID().toString()', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); BLEDevice::init("e"); BLEScan* s = BLEDevice::getScan(); BLEScanResults r = s->start(2, false);
      BLEAdvertisedDevice d = r.getDevice(0); Serial.println(d.getAddress().toString().c_str()); Serial.println(d.getServiceUUID().toString().c_str()); } void loop(){}`);
    expect(lines).toEqual(['AA:BB:CC:DD:EE:01', '180d']);
  });
});

describe('Security nit: BLE scan duration is clamped', () => {
  it('start(1000000) advances virtual time by at most 30 s and still returns results', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); BLEDevice::init("e"); BLEScan* s = BLEDevice::getScan(); unsigned long t0 = millis();
      BLEScanResults r = s->start(1000000, false); Serial.println(r.getCount()); Serial.println(millis() - t0 <= 30000); } void loop(){}`);
    expect(lines[0]).toBe('1');
    expect(lines[1]).toBe('1');
  });
});

describe('WiFiClient tx buffer is bounded', () => {
  it('an unterminated HTTP verb print cannot grow past 64 KB: one loud notice, data dropped', () => {
    const { lines, ev } = run(`void setup(){ Serial.begin(115200); ${conn} WiFiClient c; c.connect("api.example.test", 80);
      c.print("GET /x HTTP/1.1");
      for (int i = 0; i < 2000; i++) { c.print("0123456789012345678901234567890123456789"); }
      Serial.println("done"); c.print("more"); Serial.println(c.available()); } void loop(){}`, [], 2000);
    expect(lines).toEqual(['done', '0']);
    const notes = ev.filter(e => e.kind === 'notice' && /buffer|64 KB/i.test(e.message));
    expect(notes).toHaveLength(1);
  });
});
describe('BLEAdvertisedDevice.toString (arduino-esp32 format)', () => {
  it('prints Name, Address, serviceUUID and rssi like BLEAdvertisedDevice.cpp', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); BLEDevice::init("e"); BLEScan* s = BLEDevice::getScan(); BLEScanResults r = s->start(2, false);
      BLEAdvertisedDevice d = r.getDevice(0); Serial.println(d.toString().c_str()); Serial.println(d.toString()); } void loop(){}`);
    expect(lines).toEqual(['Name: HR-Sensor, Address: AA:BB:CC:DD:EE:01, serviceUUID: 180d, rssi: -60', 'Name: HR-Sensor, Address: AA:BB:CC:DD:EE:01, serviceUUID: 180d, rssi: -60']);
  });
});
describe('negative and odd scan durations', () => {
  it('negative or NaN-like duration is treated as 0 s: no time passes, no results', () => {
    const { lines } = run(`void setup(){ Serial.begin(115200); BLEDevice::init("e"); BLEScan* s = BLEDevice::getScan(); unsigned long t0 = millis();
      BLEScanResults r = s->start(-5, false); Serial.println(r.getCount()); Serial.println(millis() - t0); } void loop(){}`);
    expect(lines).toEqual(['0', '0']);
  });
});
