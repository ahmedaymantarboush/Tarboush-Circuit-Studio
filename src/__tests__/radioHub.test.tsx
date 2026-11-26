import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { RadioPanel } from '../components/RadioPanel';
import { RadioHub } from '../services/radioHub';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { SimulationEngine } from '../simulation/simulationEngine';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(hub: RadioHub) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<RadioPanel radio={hub} onClose={() => {}} />));
  return { host, root };
}

describe('RadioHub with the Wi-Fi + MQTT sample', () => {
  it('before any firmware run the panel has no packets; after running it shows connection and packet rows', () => {
    const entry = DEMO_PROJECTS.find((d) => d.id === 'esp32-wifi-mqtt')!;
    let engine: SimulationEngine | null = null;
    const hub = new RadioHub(() => engine, () => 'esp-mqtt');
    engine = new SimulationEngine(entry.project, []);
    hub.attach(engine);
    expect(hub.wifi.packets()).toHaveLength(0);
    const { host, root } = mount(hub);
    const before = host.textContent ?? '';
    for (let i = 0; i < 200; i++) act(() => engine!.step(30));
    const st = hub.wifi.state();
    expect(st.conn).toBe('connected');
    expect(st.ip).toBe('192.168.4.12');
    const pk = hub.wifi.packets();
    expect(pk.length).toBeGreaterThan(3);
    expect(pk.every((p) => p.simulated === true)).toBe(true);
    const after = host.textContent ?? '';
    expect(after).not.toBe(before);
    expect(after).toContain('192.168.4.12');
    expect(after).toContain('VirtualAP-2.4GHz');
    act(() => root.unmount());
  });
  it('engine rebuild re-attaches: events from the new engine reach the same hub', () => {
    const entry = DEMO_PROJECTS.find((d) => d.id === 'esp32-wifi-mqtt')!;
    let engine: SimulationEngine | null = null;
    const hub = new RadioHub(() => engine, () => 'esp-mqtt');
    let n = 0; hub.subscribe(() => { n++; });
    for (let k = 0; k < 2; k++) { engine = new SimulationEngine(entry.project, []); hub.attach(engine); }
    const base = n;
    for (let i = 0; i < 100; i++) engine!.step(30);
    expect(n).toBeGreaterThan(base);
  });
});

describe('panel honesty text', () => {
  it('says MQTT is not simulated, with the sample project open', () => {
    const hub = new RadioHub(() => null, () => '');
    const { host, root } = mount(hub);
    expect(host.textContent).toMatch(/MQTT, TLS and real internet traffic are not simulated/);
    act(() => root.unmount());
  });
});

describe('RadioHub.attach detaches the previous engine', () => {
  it('events from a replaced engine no longer reach hub listeners', () => {
    const entry = DEMO_PROJECTS.find((d) => d.id === 'esp32-wifi-mqtt')!;
    let engine: SimulationEngine | null = null;
    const hub = new RadioHub(() => engine, () => 'esp-mqtt');
    const old = new SimulationEngine(entry.project, []);
    engine = old; hub.attach(old);
    const fresh = new SimulationEngine(entry.project, []);
    engine = fresh; hub.attach(fresh);
    let n = 0; hub.subscribe(() => { n++; });
    for (let i = 0; i < 100; i++) old.step(30);
    expect(n).toBe(0); // old engine produced radio events, none delivered
    for (let i = 0; i < 100; i++) fresh.step(30);
    expect(n).toBeGreaterThan(0);
  });
});
