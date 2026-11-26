// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { RadioEngine } from '../simulation/radio';
import { WL, WIFI_REASON, type RadioScenario, type RadioEvent } from '../simulation/radio/types';

const scenario: RadioScenario = {
  wifi: {
    aps: [
      { ssid: 'Home', auth: 'wpa2-psk', password: 'secret123', channel: 6, rssi: -50,
        dhcp: { ip: '192.168.1.42', gateway: '192.168.1.1', netmask: '255.255.255.0', dns: '192.168.1.1' }, connectDelayMs: 1200, internet: true },
      { ssid: 'Cafe', auth: 'open', channel: 1, rssi: -70, dhcp: { ip: '10.0.0.9', gateway: '10.0.0.1', netmask: '255.255.255.0', dns: '10.0.0.1' }, internet: false },
      { ssid: 'Hidden', auth: 'wpa2-psk', password: 'x', channel: 11, rssi: -80, hidden: true },
    ],
    hosts: [
      { name: 'api.example.test', ip: '203.0.113.5', latencyMs: 40, http: { 'GET /hello': { status: 200, body: 'hi' } } },
      { name: 'pool.ntp.test', ip: '203.0.113.9', ntpEpoch: 1700000000 },
    ],
  },
  ble: { peripherals: [{
    address: 'AA:BB:CC:DD:EE:01', name: 'HR-Sensor', rssi: -60, connectable: true,
    services: [{ uuid: '180d', characteristics: [
      { uuid: '2a37', props: { read: true, notify: true }, value: [0, 72] },
      { uuid: '2a39', props: { write: true }, value: [0] },
    ] }],
  }] },
};

describe('wifi', () => {
  it('starts off and idle', () => {
    const r = new RadioEngine(scenario);
    expect(r.wifi.state().conn).toBe('off');
    r.wifi.begin('sta');
    expect(r.wifi.state().wlStatus).toBe(WL.DISCONNECTED);
  });
  it('scan is deterministic, sorted by rssi, hides hidden APs', () => {
    const a = new RadioEngine(scenario), b = new RadioEngine(scenario);
    a.wifi.begin('sta'); b.wifi.begin('sta');
    a.wifi.scan(); b.wifi.scan(); a.advance(2000); b.advance(2000);
    const na = a.wifi.state().scan;
    expect(na.map(n => n.ssid)).toEqual(['Home', 'Cafe']);
    expect(na).toEqual(b.wifi.state().scan);
    expect(na[0].authCode).toBe(3);
  });
  it('connects with the right password after the delay and gets DHCP', () => {
    const r = new RadioEngine(scenario); const ev: RadioEvent[] = [];
    r.subscribe(e => ev.push(e));
    r.wifi.begin('sta'); r.wifi.connect('Home', 'secret123');
    r.advance(500);
    expect(r.wifi.state().conn).toBe('connecting');
    r.advance(1000);
    const s = r.wifi.state();
    expect(s.conn).toBe('connected'); expect(s.wlStatus).toBe(WL.CONNECTED);
    expect(s.ip).toBe('192.168.1.42'); expect(s.rssi).toBe(-50); expect(s.channel).toBe(6);
    expect(ev.some(e => e.kind === 'wifi-got-ip')).toBe(true);
    expect(r.wifi.packets().map(p => p.proto)).toContain('dhcp');
    expect(r.wifi.packets().every(p => p.simulated === true)).toBe(true);
  });
  it('wrong password fails with auth fail reason', () => {
    const r = new RadioEngine(scenario); r.wifi.begin('sta'); r.wifi.connect('Home', 'nope');
    r.advance(5000);
    const s = r.wifi.state();
    expect(s.conn).toBe('failed'); expect(s.wlStatus).toBe(WL.CONNECT_FAILED);
    expect(s.lastDisconnectReason).toBe(WIFI_REASON.AUTH_FAIL); expect(s.ip).toBeNull();
  });
  it('unknown SSID gives NO_AP_FOUND', () => {
    const r = new RadioEngine(scenario); r.wifi.begin('sta'); r.wifi.connect('Nope', '');
    r.advance(5000);
    expect(r.wifi.state().wlStatus).toBe(WL.NO_SSID_AVAIL);
    expect(r.wifi.state().lastDisconnectReason).toBe(WIFI_REASON.NO_AP_FOUND);
  });
  it('hidden AP connects when named with the right password', () => {
    const r = new RadioEngine(scenario); r.wifi.begin('sta'); r.wifi.connect('Hidden', 'x'); r.advance(5000);
    expect(r.wifi.state().conn).toBe('connected');
  });
  it('disconnect emits event with reason', () => {
    const r = new RadioEngine(scenario); const ev: RadioEvent[] = []; r.subscribe(e => ev.push(e));
    r.wifi.begin('sta'); r.wifi.connect('Cafe', ''); r.advance(5000); r.wifi.disconnect();
    expect(r.wifi.state().conn).toBe('disconnected');
    expect(ev.find(e => e.kind === 'wifi-sta-disconnected')).toMatchObject({ reason: WIFI_REASON.ASSOC_LEAVE });
  });
  it('fake internet: DNS, HTTP, NTP, offline AP', () => {
    const r = new RadioEngine(scenario); r.wifi.begin('sta'); r.wifi.connect('Home', 'secret123'); r.advance(5000);
    expect(r.wifi.resolve('api.example.test')).toBe('203.0.113.5');
    expect(r.wifi.resolve('missing.test')).toBeNull();
    expect(r.wifi.httpRequest('GET', 'api.example.test', '/hello')).toMatchObject({ status: 200, body: 'hi' });
    expect(r.wifi.httpRequest('GET', 'api.example.test', '/nope')).toMatchObject({ status: 404 });
    expect(r.wifi.ntp('pool.ntp.test')).toBe(1700000000);
    const protos = r.wifi.packets().map(p => p.proto);
    expect(protos).toEqual(expect.arrayContaining(['dns', 'http', 'ntp']));
    const c = new RadioEngine(scenario); c.wifi.begin('sta'); c.wifi.connect('Cafe', ''); c.advance(5000);
    expect(c.wifi.resolve('api.example.test')).toBeNull();
    expect(c.wifi.httpRequest('GET', 'api.example.test', '/hello')).toBeNull();
  });
  it('requests while disconnected return null and log nothing', () => {
    const r = new RadioEngine(scenario); r.wifi.begin('sta');
    expect(r.wifi.resolve('api.example.test')).toBeNull();
    expect(r.wifi.packets().filter(p => p.proto === 'dns')).toHaveLength(0);
  });
});

describe('ble', () => {
  it('scan discovers peripherals then stops', () => {
    const r = new RadioEngine(scenario); r.ble.init('central'); r.ble.startScan(); r.advance(1000);
    expect(r.ble.state().discovered[0]).toMatchObject({ name: 'HR-Sensor', address: 'AA:BB:CC:DD:EE:01', serviceUuids: ['180d'] });
    r.ble.stopScan(); expect(r.ble.state().scanning).toBe(false);
  });
  it('connect, read, write, notify', () => {
    const r = new RadioEngine(scenario); const ev: RadioEvent[] = []; r.subscribe(e => ev.push(e));
    r.ble.init('central');
    expect(r.ble.connect('AA:BB:CC:DD:EE:01')).toBe(true);
    expect(r.ble.state().connected).toEqual(['AA:BB:CC:DD:EE:01']);
    expect(r.ble.read('AA:BB:CC:DD:EE:01', '2a37')).toEqual([0, 72]);
    expect(r.ble.write('AA:BB:CC:DD:EE:01', '2a39', [5])).toBe(true);
    expect(r.ble.write('AA:BB:CC:DD:EE:01', '2a37', [5])).toBe(false); // not writable
    expect(r.ble.read('AA:BB:CC:DD:EE:01', '2a39')).toBeNull();        // not readable
    expect(r.ble.subscribe('AA:BB:CC:DD:EE:01', '2a37')).toBe(true);
    r.ble.simulateNotify('AA:BB:CC:DD:EE:01', '2a37', [0, 80]);
    expect(ev.find(e => e.kind === 'ble-notify')).toMatchObject({ value: [0, 80] });
    expect(r.ble.packets().every(p => p.simulated)).toBe(true);
    r.ble.disconnect('AA:BB:CC:DD:EE:01');
    expect(r.ble.state().connected).toEqual([]);
  });
  it('connect to unknown or before init fails', () => {
    const r = new RadioEngine(scenario);
    expect(r.ble.connect('AA:BB:CC:DD:EE:01')).toBe(false);
    r.ble.init('central'); expect(r.ble.connect('00:00:00:00:00:00')).toBe(false);
  });
});

describe('packet log cap', () => {
  it('keeps only the newest 2000 Wi-Fi packets; seq keeps counting', () => {
    const r = new RadioEngine(scenario); r.wifi.begin('sta'); r.wifi.connect('Home', 'secret123'); r.advance(5000);
    for (let i = 0; i < 1500; i++) r.wifi.resolve('api.example.test'); // 2 packets each
    const p = r.wifi.packets();
    expect(p).toHaveLength(2000);
    expect(p[p.length - 1].seq).toBeGreaterThan(3000);
    expect(p[0].seq).toBe(p[p.length - 1].seq - 1999);
  });
  it('keeps only the newest 2000 BLE packets', () => {
    const r = new RadioEngine(scenario); r.ble.init('central'); r.ble.connect('AA:BB:CC:DD:EE:01');
    for (let i = 0; i < 1500; i++) r.ble.read('AA:BB:CC:DD:EE:01', '2a37'); // 2 packets each
    const p = r.ble.packets();
    expect(p).toHaveLength(2000);
    expect(p[0].seq).toBe(p[p.length - 1].seq - 1999);
  });
});

describe('packet log cap edges', () => {
  const fill = (n: number) => { // exactly n packets after the connect handshake is cleared by counting
    const r = new RadioEngine(scenario); r.ble.init('central'); r.ble.connect('AA:BB:CC:DD:EE:01');
    const have = r.ble.packets().length;
    for (let i = 0; i < (n - have) / 2; i++) r.ble.read('AA:BB:CC:DD:EE:01', '2a37');
    return r;
  };
  it('exactly 2000 packets: nothing dropped; 2001: oldest dropped', () => {
    const r = fill(1999); // connect adds 1 packet, so 1 + 2*999 = 1999
    expect(r.ble.packets()).toHaveLength(1999);
    const first = r.ble.packets()[0].seq;
    r.ble.write('AA:BB:CC:DD:EE:01', '2a39', [1]); // one more packet -> exactly 2000
    expect(r.ble.packets()).toHaveLength(2000);
    expect(r.ble.packets()[0].seq).toBe(first);
    r.ble.write('AA:BB:CC:DD:EE:01', '2a39', [2]); // 2001st -> oldest dropped
    expect(r.ble.packets()).toHaveLength(2000);
    expect(r.ble.packets()[0].seq).toBe(first + 1);
  });
});
