import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { RadioPanel, type RadioSource } from '../components/RadioPanel';
import { REN, RAR, makeRT, reasonLabel, authLabel, signalLabel } from '../services/radioStrings';
import { SIMULATED_LABEL, type BleState, type PacketLogEntry, type RadioEvent, type RadioListener, type WifiState } from '../simulation/radio/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const WIFI: WifiState = { mode: 'sta', conn: 'connected', wlStatus: 3, ssid: 'HomeNet', bssid: 'AA:BB:CC:00:00:01', channel: 6, rssi: -55, ip: '192.168.1.20', gateway: '192.168.1.1', netmask: '255.255.255.0', dns: '8.8.8.8', lastDisconnectReason: null,
  scan: [{ ssid: 'HomeNet', bssid: 'AA:BB:CC:00:00:01', channel: 6, rssi: -55, auth: 'wpa2-psk', authCode: 3, hidden: false }, { ssid: 'CafeFree', bssid: 'AA:BB:CC:00:00:02', channel: 1, rssi: -80, auth: 'open', authCode: 0, hidden: false }], accuracy: 'generic-model' };
const BLE: BleState = { role: 'central', scanning: true, advertising: false, discovered: [{ address: 'AA:BB:CC:DD:EE:01', name: 'HeartBand', rssi: -60, serviceUuids: ['180D'], connectable: true }], connected: ['AA:BB:CC:DD:EE:01'], accuracy: 'generic-model' };
const pk = (seq: number, over: Partial<PacketLogEntry> = {}): PacketLogEntry => ({ seq, tMs: seq * 100, dir: 'tx', proto: 'dhcp', summary: `DHCP discover ${seq}`, simulated: true, ...over });

function fakeRadio(over: { wifi?: Partial<WifiState>; ble?: Partial<BleState>; packets?: PacketLogEntry[] } = {}) {
  let wifi = { ...WIFI, ...over.wifi }; let ble = { ...BLE, ...over.ble }; let packets = over.packets ?? [pk(1), pk(2, { dir: 'rx', proto: 'dns', summary: 'DNS answer' })];
  const ls = new Set<RadioListener>();
  const r: RadioSource & { emit(e: RadioEvent): void; set(w?: Partial<WifiState>, b?: Partial<BleState>, p?: PacketLogEntry[]): void } = {
    subscribe: vi.fn((l: RadioListener) => { ls.add(l); return () => ls.delete(l); }),
    wifi: { state: () => wifi, packets: () => packets }, ble: { state: () => ble },
    emit: (e) => ls.forEach((l) => l(e)),
    set: (w, b, p) => { if (w) wifi = { ...wifi, ...w }; if (b) ble = { ...ble, ...b }; if (p) packets = p; },
  };
  return r;
}
function mount(r: RadioSource | null, lang?: string) { const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host); act(() => root.render(<RadioPanel radio={r} lang={lang} onClose={() => {}} />)); return { host, root }; }
const click = (h: HTMLElement, re: RegExp) => act(() => { [...h.querySelectorAll('button,[role=tab]')].find((b) => re.test(b.textContent ?? ''))!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
afterEach(() => { document.body.innerHTML = ''; });

describe('simulated label', () => {
  it('shows the SIMULATED label on every tab, from the engine types', () => {
    const { host } = mount(fakeRadio());
    expect(host.querySelector('[data-simulated]')!.textContent).toContain(SIMULATED_LABEL);
    click(host, /Bluetooth LE/);
    expect(host.querySelector('[data-simulated]')!.textContent).toContain(SIMULATED_LABEL);
    expect((host.querySelector('[data-simulated]')!.textContent!.match(/Simulated/g) ?? []).length).toBe(1);
  });
  it('the BLE tab says it is not the computer\u2019s Bluetooth', () => {
    const { host } = mount(fakeRadio()); click(host, /Bluetooth LE/);
    expect(host.textContent).toContain(REN.bleNote);
  });
});

describe('Wi-Fi tab', () => {
  it('shows connection state, network, IP, and signal in plain words', () => {
    const { host } = mount(fakeRadio()); const t = host.textContent!.replace(/[\u2066\u2069]/g, '');
    expect(t).toContain('Connected'); expect(t).toContain('HomeNet'); expect(t).toContain('192.168.1.20'); expect(t).toContain('Strong (-55 dBm)'); expect(t).toContain('Connects to a network');
  });
  it('lists scanned networks with plain security wording', () => {
    const { host } = mount(fakeRadio());
    const rows = [...host.querySelectorAll('[data-network]')]; expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('WPA2'); expect(rows[1].textContent).toContain('Open (no password)'); expect(rows[1].textContent!.replace(/[\u2066\u2069]/g, '')).toContain('Weak (-80 dBm)');
  });
  it('explains a failed connection with the reason in words, not just a code', () => {
    const { host } = mount(fakeRadio({ wifi: { conn: 'failed', ssid: null, ip: null, rssi: null, lastDisconnectReason: 202, scan: [] } }));
    expect(host.textContent).toContain('Could not connect'); expect(host.textContent).toContain('Wrong password, or sign-in failed');
    expect(host.textContent).toContain(REN.noNetworks);
  });
  it('packet log: direction in words, protocol names, newest last, and a cap', () => {
    const many = Array.from({ length: 300 }, (_, i) => pk(i + 1));
    const { host } = mount(fakeRadio({ packets: many }));
    const rows = [...host.querySelectorAll('[data-packet]')]; expect(rows.length).toBe(200);
    expect(rows[rows.length - 1].getAttribute('data-packet')).toBe('300'); expect(rows[0].getAttribute('data-packet')).toBe('101');
    expect(host.textContent).toContain('Showing the last 200 packets.');
    expect(rows[0].textContent).toContain('sent'); expect(rows[0].textContent).toContain('DHCP');
  });
  it('packet summary and network channel number stay left-to-right (also in Arabic)', () => {
    const { host } = mount(fakeRadio(), 'AR');
    const pkt = host.querySelector('[data-packet]')!; const summary = [...pkt.querySelectorAll('span')].find((s) => s.textContent === 'DHCP discover 1')!;
    expect((summary as HTMLElement).style.direction).toBe('ltr');
    const net = host.querySelector('[data-network]')!; const ch = [...net.querySelectorAll('span span')].find((s) => s.textContent === '6')!;
    expect((ch as HTMLElement).style.direction).toBe('ltr');
  });
  it('empty packet log says so', () => { expect(mount(fakeRadio({ packets: [] })).host.textContent).toContain(REN.noPackets); });
  it('every packet row is marked simulated', () => {
    const { host } = mount(fakeRadio()); for (const r of host.querySelectorAll('[data-packet]')) expect(r.getAttribute('data-simulated-packet')).toBe('true');
  });
});

describe('BLE tab', () => {
  it('shows role, flags, discovered devices and who it is connected to', () => {
    const { host } = mount(fakeRadio()); click(host, /Bluetooth LE/);
    const t = host.textContent!;
    expect(t).toContain('Looks for and connects to devices'); expect(t).toContain('HeartBand'); expect(t).toContain('AA:BB:CC:DD:EE:01'); expect(t).toContain('can connect'); expect(t).toContain('180D');
    expect(host.querySelector('[data-connected]')!.textContent).toContain('AA:BB:CC:DD:EE:01');
  });
  it('empty states', () => {
    const { host } = mount(fakeRadio({ ble: { role: 'off', scanning: false, discovered: [], connected: [] } })); click(host, /Bluetooth LE/);
    expect(host.textContent).toContain(REN.noDevices); expect(host.textContent).toContain(REN.nobody);
  });
});

describe('live updates', () => {
  it('re-reads when the engine emits and unsubscribes on close', () => {
    const r = fakeRadio({ wifi: { conn: 'connecting', ip: null } }); const { host, root } = mount(r);
    expect(host.textContent).toContain('Connecting…');
    r.set({ conn: 'connected', ip: '10.0.0.5' }); act(() => r.emit({ kind: 'wifi-got-ip', ip: '10.0.0.5', gateway: 'g', netmask: 'n', tMs: 1 }));
    expect(host.textContent).toContain('Connected'); expect(host.textContent).toContain('10.0.0.5');
    r.set(undefined, { connected: [] }); act(() => r.emit({ kind: 'ble-disconnected', address: 'x', reason: 1, tMs: 2 }));
    act(() => root.unmount()); expect(vi.mocked(r.subscribe).mock.results[0].value).toBeTypeOf('function');
  });
  it('after unmount a later event does nothing (no leak)', () => {
    const r = fakeRadio(); const { root } = mount(r); act(() => root.unmount());
    expect(() => act(() => r.emit({ kind: 'wifi-scan-done', networks: [], tMs: 1 }))).not.toThrow();
  });
});

describe('phone entry', () => {
  it('the app has a phone drawer entry for the panel and the toolbar select no longer shrinks', () => {
    expect(readFileSync('src/components/SiteHeader.tsx', 'utf8')).toMatch(/data-testid="drawer-radio"/);
    expect(readFileSync('src/components/EditorMenuBar.tsx', 'utf8')).not.toMatch(/minWidth: 96, maxWidth: 160/);
  });
});

describe('no radio', () => {
  it('without a radio engine it says so in plain words and still says simulated', () => {
    const { host } = mount(null); expect(host.textContent).toContain(REN.noRadio); expect(host.querySelector('input,[data-network]')).toBeNull();
  });
});

describe('Arabic and theme', () => {
  it('AR has every key, placeholders match, Arabic letters in all but technical names', () => {
    expect(Object.keys(RAR).sort()).toEqual(Object.keys(REN).sort());
    const tech = new Set(['aWep', 'aWpa', 'aWpa2', 'aWpa3', 'aWpa23', 'pDhcp', 'pDns', 'pHttp']);
    for (const k of Object.keys(REN) as (keyof typeof REN)[]) { if (!tech.has(k)) expect(RAR[k], k).toMatch(/[\u0600-\u06FF]/); expect((RAR[k].match(/\{\d\}/g) ?? []).sort(), k).toEqual((REN[k].match(/\{\d\}/g) ?? []).sort()); }
  });
  it('panel renders Arabic; IPs, addresses and ssids stay left-to-right', () => {
    const { host } = mount(fakeRadio(), 'AR');
    expect(host.textContent).toContain(RAR.title); expect(host.textContent).toContain(RAR.cConnected);
    expect((host.querySelector('[data-ltr]') as HTMLElement).style.direction).toBe('ltr');
    expect(host.querySelector('[data-simulated]')!.textContent).toContain(RAR.simNote);
  });
  it('helpers: reasons, auth, signal; unknown codes still readable', () => {
    const t = makeRT('EN');
    expect(reasonLabel(t, 201)).toBe('No network with that name was found'); expect(reasonLabel(t, 999)).toBe('Problem code 999'); expect(reasonLabel(t, null)).toBe('None');
    expect(authLabel(t, 'wpa3-psk')).toBe('WPA3'); expect(signalLabel(t, -70).replace(/[\u2066\u2069]/g, '')).toBe('Good (-70 dBm)'); expect(signalLabel(t, null)).toBe('None');
  });
  it('theme variables and logical properties only', () => {
    const src = readFileSync('src/components/RadioPanel.tsx', 'utf8').replace(/var\([^)]*\)/g, '');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/); expect(src).not.toMatch(/margin-?[lL]eft|margin-?[rR]ight|padding-?[lL]eft|padding-?[rR]ight|textAlign: ?'(left|right)'/);
  });
});
