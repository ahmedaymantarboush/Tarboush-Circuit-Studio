import type { BoardDefinition, ComponentDefinition, TcsComponent, TcsProject } from '../../types/circuit';
import { getComponentDefinition } from '../../catalog/componentCatalog';
import { AckDevice, Ds3231, I2cBus, Mpu6050, Ov2640Sccb, Pn532, Sh1106, Ssd1306, type I2cDevice } from './i2c';

/** Union-find over wires: two pins are on the same net when a chain of wires joins them. */
export function buildNets(project: TcsProject) {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    if (!parent.has(k)) parent.set(k, k);
    const p = parent.get(k)!;
    if (p === k) return k;
    const r = find(p);
    parent.set(k, r);
    return r;
  };
  for (const w of project.wires) {
    const a = find(`${w.from.nodeId}:${w.from.pinId}`);
    const b = find(`${w.to.nodeId}:${w.to.pinId}`);
    if (a !== b) parent.set(a, b);
  }
  return (nodeId: string, pinId: string) => find(`${nodeId}:${pinId}`);
}

/** Minimum supply (V) at which each part's I2C interface works (datasheet VDD minimum; modules with a regulator need their rail). */
const MIN_VDD: Record<string, number> = { mpu6050: 2.375, 'ds3231-rtc': 2.3, 'oled-sh1106-i2c': 2.5, 'oled-ssd1306-i2c': 2.5, 'pn532-nfc': 2.7, 'ov2640-camera': 3.0 };

interface Ctx {
  project: () => TcsProject;
  voltage: (compId: string, pinId: string) => number;
  nfcTag: () => { uid: string; ndefText: string } | null;
  customComponents: ComponentDefinition[];
  startTime: Date;
}

const prop = (c: TcsComponent | undefined, def: ComponentDefinition, key: string, d: number) => {
  const v = c?.props?.[key] ?? def.defaultProps[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};

function modelFor(comp: TcsComponent, def: ComponentDefinition, ctx: Ctx): I2cDevice | null {
  const live = () => ctx.project().components.find((c) => c.id === comp.id);
  const address = (typeof comp.props?.i2cAddress === 'number' ? comp.props.i2cAddress : def.i2cAddress) ?? 0;
  const supply = () => ctx.voltage(comp.id, 'VCC') >= (MIN_VDD[comp.kind] ?? 1.7);
  switch (comp.kind) {
    case 'mpu6050':
      return new Mpu6050(address || 0x68, () => ({
        accelG: [prop(live(), def, 'accelX', 0), prop(live(), def, 'accelY', 0), prop(live(), def, 'accelZ', 1)],
        gyroDps: [prop(live(), def, 'gyroX', 0), prop(live(), def, 'gyroY', 0), prop(live(), def, 'gyroZ', 0)],
        temperatureC: prop(live(), def, 'temperatureC', 24),
      }), supply);
    case 'ds3231-rtc':
      return new Ds3231(ctx.startTime, () => prop(live(), def, 'temperatureC', 24.5), supply);
    case 'oled-sh1106-i2c':
      return new Sh1106(address || 0x3c, supply);
    case 'oled-ssd1306-i2c':
      return new Ssd1306(address || 0x3c, supply);
    case 'pn532-nfc':
      return new Pn532(ctx.nfcTag, supply);
    case 'ov2640-camera': {
      // Module pulls (Arducam/Waveshare breakout schematics): PWDN pulled down, RESET pulled up; explicit wiring wins.
      // PWDN high or an explicitly wired RESET held low silences the SCCB interface, like the real sensor.
      const rstWired = () =>
        ctx.project().wires.some(
          (wr) => (wr.from.nodeId === comp.id && wr.from.pinId === 'RST') || (wr.to.nodeId === comp.id && wr.to.pinId === 'RST'),
        );
      const active = () => supply() && ctx.voltage(comp.id, 'PWDN') < 1.65 && (!rstWired() || ctx.voltage(comp.id, 'RST') >= 1.65);
      return new Ov2640Sccb(0x30, active);
    }
    default:
      return address ? new AckDevice(address, def.partNumber || comp.kind, supply) : null;
  }
}

/**
 * Builds the I2C bus a board sees. Devices are attached only when BOTH their SDA and SCL are wired (directly or through
 * other parts' pins) to the board's chosen SDA/SCL pins — a missing wire means a silent bus, like real hardware.
 * Device instances persist per component so RTC time / display RAM survive circuit edits.
 */
export class I2cBusFactory {
  private cache = new Map<string, { kind: string; device: I2cDevice | null }>();

  constructor(private ctx: Ctx, private boardId: string, private boardDef: BoardDefinition) {}

  private boardPins(type: 'i2c_sda' | 'i2c_scl', gpio?: number): string[] {
    const typed = this.boardDef.pins.filter((p) => p.type === type).map((p) => p.id);
    if (gpio === undefined) return typed;
    const chosen = this.boardDef.pins.find((p) => p.gpioNumber === gpio);
    return chosen ? [chosen.id] : typed;
  }

  private last?: { project: TcsProject; key: string; bus: I2cBus };

  /** Bus for the given SDA/SCL pins (defaults: the board's typed I2C pins). Cached until the circuit changes. */
  bus(sdaGpio?: number, sclGpio?: number): I2cBus {
    const project = this.ctx.project();
    const key = `${sdaGpio ?? ''}/${sclGpio ?? ''}`;
    if (this.last && this.last.project === project && this.last.key === key) return this.last.bus;
    const bus = this.build(sdaGpio, sclGpio);
    this.last = { project, key, bus };
    return bus;
  }

  /** Display controllers' current pixels, for the canvas. Only changed displays are re-rendered (version check). */
  displays(): Array<{ id: string; version: number; frame: () => Uint8Array }> {
    const out: Array<{ id: string; version: number; frame: () => Uint8Array }> = [];
    for (const [id, { device }] of this.cache) if (device instanceof Sh1106) out.push({ id, version: device.version, frame: () => device.frame() });
    return out;
  }

  /** Advance device clocks (RTC) by simulated time. */
  tick(dtMs: number) {
    for (const { device } of this.cache.values()) device?.tick?.(dtMs);
  }

  private build(sdaGpio?: number, sclGpio?: number): I2cBus {
    const project = this.ctx.project();
    const net = buildNets(project);
    const sdaNets = new Set(this.boardPins('i2c_sda', sdaGpio).map((p) => net(this.boardId, p)));
    const sclNets = new Set(this.boardPins('i2c_scl', sclGpio).map((p) => net(this.boardId, p)));
    const devices: I2cDevice[] = [];
    for (const comp of project.components) {
      const def = getComponentDefinition(comp.kind, this.ctx.customComponents);
      const sda = def.pins.find((p) => p.type === 'i2c_sda');
      const scl = def.pins.find((p) => p.type === 'i2c_scl');
      if (!sda || !scl) continue;
      if (!sdaNets.has(net(comp.id, sda.id)) || !sclNets.has(net(comp.id, scl.id))) continue;
      let entry = this.cache.get(comp.id);
      if (!entry || entry.kind !== comp.kind) {
        entry = { kind: comp.kind, device: modelFor(comp, def, this.ctx) };
        this.cache.set(comp.id, entry);
      }
      if (entry.device) devices.push(entry.device);
    }
    return new I2cBus(devices);
  }
}
