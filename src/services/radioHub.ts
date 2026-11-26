import type { RadioSource } from '../components/RadioPanel';
import { RadioEngine, type RadioEvent, type RadioListener } from '../simulation/radio';
import type { SimulationEngine } from '../simulation/simulationEngine';

/**
 * Stable RadioSource for the Wi-Fi/BLE panel over whatever SimulationEngine is currently running.
 * Everything shown is simulated (generic-model), never a real-device measurement.
 */
export class RadioHub implements RadioSource {
  private listeners = new Set<RadioListener>();
  private detach: (() => void) | null = null;
  private idle = new RadioEngine({});
  constructor(private getEngine: () => SimulationEngine | null, private getBoardId: () => string) {}
  /** Call when a new SimulationEngine is created. */
  attach(engine: SimulationEngine): void {
    this.detach?.();
    this.detach = engine.subscribeRadio((e: RadioEvent) => { for (const l of [...this.listeners]) l(e); });
    for (const l of [...this.listeners]) l({ kind: 'wifi-state', state: this.wifi.state(), tMs: 0 });
  }
  subscribe(l: RadioListener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }
  private cur(): RadioEngine { return this.getEngine()?.getRadio(this.getBoardId()) ?? this.idle; }
  wifi = { state: () => this.cur().wifi.state(), packets: () => this.cur().wifi.packets() };
  ble = { state: () => this.cur().ble.state() };
}
