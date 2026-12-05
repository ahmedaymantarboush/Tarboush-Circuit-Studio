import type { BoardDefinition, ComponentDefinition, TcsComponent, TcsProject } from '../../types/circuit';
import { getComponentDefinition } from '../../catalog/componentCatalog';
import { canonicalBreadboardPin, canonicalBreadboardWires, isBreadboardKind } from '../../parts/breadboardStrips';
import { BoschEnv } from './bosch';
import { Ads1115, AckDevice, At24c32, At24c256, Adxl345, Bh1750, Ds3231, Vl53l0x, Pca9685, Ina219, I2cBus, Mcp23017, Max30102, Mcp4725, MCP4725_PD_OHMS, Mpu6050, Ov2640Sccb, Pcf8574, Pn532, Sh1106, Ssd1306, type I2cDevice } from './i2c';
import type { McuPinDriveState } from '../spiceSolver';

/** Union-find over wires: two pins are on the same net when a chain of wires joins them. Wire-only: a board's internalLinks (e.g. Tiva R9/R10) are NOT followed here, so I2C, SPI and camera edge routing ignore them; only the electrical solver (spiceSolver) joins those pins. */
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
  for (const w of canonicalBreadboardWires(project)) {
    const a = find(`${w.from.nodeId}:${w.from.pinId}`);
    const b = find(`${w.to.nodeId}:${w.to.pinId}`);
    if (a !== b) parent.set(a, b);
  }
  const bbKind = new Map(project.components.filter((c) => isBreadboardKind(c.kind)).map((c) => [c.id, c.kind] as const));
  return (nodeId: string, pinId: string) => find(`${nodeId}:${bbKind.has(nodeId) ? canonicalBreadboardPin(bbKind.get(nodeId), pinId) : pinId}`);
}

/** Minimum supply (V) at which each part's I2C interface works (datasheet VDD minimum; modules with a regulator need their rail). */
const MIN_VDD: Record<string, number> = {
  mpu6050: 2.375,
  'mpu6050-gy521': 3.3, // module feeds the chip through its 3.3 V LDO
  'ds3231-rtc': 2.3,
  'ds3231-zs042': 2.3,
  'oled-sh1106-i2c': 2.5,
  'oled-ssd1306-i2c': 2.5,
  ads1115: 2.0, // sheet VDD range 2 to 5.5 V
  bh1750: 2.4, // sheet VCC range 2.4 to 3.6 V
  max30102: 1.7, // sheet VDD range 1.7 to 2.0 V; the module's regulator is not modelled, any rail from 1.7 V up works
  adxl345: 2.0, // sheet VS range 2.0 to 3.6 V; the sheet gives no behaviour above it
  vl53l0x: 2.6, // sheet AVDD 2.6 to 3.5 V (no behaviour given above it)
  pca9685: 2.3, // sheet VDD range 2.3 to 5.5 V (the power-on reset is released below it; no behaviour is given above 5.5 V)
  at24c256: 1.8, // sheet supply 1.8 V minimum (VCC1 1.8 to 3.6 V; the 2.5 V and 4.5 V ranges go to 5.5 V)
  ina219: 3.0, // sheet operating supply range 3 to 5.5 V (the 2 V power-on reset is below it)
  pcf8574: 2.5, // sheet VCC range 2.5 to 6 V
  mcp4725: 2.7, // sheet operating voltage 2.7 to 5.5 V (the 2 V power-on reset is below it)
  mcp23017: 1.8, // sheet: 1.8 V to 5.5 V
  'pn532-nfc': 2.7,
  'pn532-elechouse': 3.3,
  'ov2640-camera': 3.0, // breakout LDO: 3.3 V or 5 V in
};

interface Ctx {
  project: () => TcsProject;
  voltage: (compId: string, pinId: string) => number;
  nfcTag: () => { uid: string; ndefText: string } | null;
  customComponents: ComponentDefinition[];
  startTime: Date;
  /** Optional loud message to the protocol log (e.g. a property clamped by the part). */
  notice?: (summary: string, detail: string) => void;
}

const prop = (c: TcsComponent | undefined, def: ComponentDefinition, key: string, d: number) => {
  const v = c?.props?.[key] ?? def.defaultProps[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};

/** Cache discriminator beyond kind: AD0 wiring for the GY-521, DIP mode for the Elechouse PN532. */
function sigFor(comp: TcsComponent, ctx: Ctx): string {
  if (comp.kind === 'mpu6050-gy521') return ctx.voltage(comp.id, 'AD0') >= 1.7 ? 'ad0-hi' : 'ad0-lo';
  if (comp.kind === 'pn532-elechouse') return String(comp.props?.interfaceMode ?? 'hsu');
  return '';
}

function modelsFor(comp: TcsComponent, def: ComponentDefinition, ctx: Ctx): I2cDevice[] {
  const live = () => ctx.project().components.find((c) => c.id === comp.id);
  const address = (typeof comp.props?.i2cAddress === 'number' ? comp.props.i2cAddress : def.i2cAddress) ?? 0;
  // The supply pin is VCC on most modules but VDD (ADS1115, MCP23017) or VIN (MAX30102) on others; reading only VCC left those parts silent when powered.
  const supplyPin = ['VCC', 'VDD', 'VIN'].find((p) => def.pins.some((x) => x.id === p)) ?? 'VCC';
  const supply = () => ctx.voltage(comp.id, supplyPin) >= (MIN_VDD[comp.kind] ?? 1.7);
  const mpuSource = () => ({
    accelG: [prop(live(), def, 'accelX', 0), prop(live(), def, 'accelY', 0), prop(live(), def, 'accelZ', 1)] as [number, number, number],
    gyroDps: [prop(live(), def, 'gyroX', 0), prop(live(), def, 'gyroY', 0), prop(live(), def, 'gyroZ', 0)] as [number, number, number],
    temperatureC: prop(live(), def, 'temperatureC', 24),
  });
  const mpuNoise = () => (live()?.props?.noise ?? def.defaultProps.noise) === true;
  switch (comp.kind) {
    case 'mpu6050':
      return [new Mpu6050(address || 0x68, mpuSource, supply, mpuNoise)];
    case 'mpu6050-gy521':
      // AD0 pin selects 0x68 (low/floating; module has a pulldown) or 0x69 (high), per the GY-521 schematic.
      return [new Mpu6050(ctx.voltage(comp.id, 'AD0') >= 1.7 ? 0x69 : 0x68, mpuSource, supply, mpuNoise)];
    case 'ds3231-rtc':
      return [new Ds3231(ctx.startTime, () => prop(live(), def, 'temperatureC', 24.5), supply)];
    case 'ds3231-zs042':
      // The ZS-042 board carries the RTC at 0x68 AND an AT24C32 EEPROM at 0x57 (A0-A2 pads open), both on the bus.
      return [new Ds3231(ctx.startTime, () => prop(live(), def, 'temperatureC', 24.5), supply), new At24c32(0x57, supply)];
    case 'bme280':
    case 'bmp280':
      return [new BoschEnv(address || 0x76, comp.kind === 'bme280' ? 0x60 : 0x58, () => ({
        temperatureC: prop(live(), def, 'temperatureC', 24),
        pressureHpa: prop(live(), def, 'pressureHpa', 1013.25),
        humidity: prop(live(), def, 'humidity', 50),
      }), supply, ctx.notice)];
    case 'oled-sh1106-i2c':
      return [new Sh1106(address || 0x3c, supply)];
    case 'oled-ssd1306-i2c':
      return [new Ssd1306(address || 0x3c, supply)];
    case 'pn532-nfc':
      return [new Pn532(ctx.nfcTag, supply)];
    case 'pn532-elechouse': {
      // DIP switch 1=ON 2=OFF selects I2C (manual V3 table); HSU (factory default) and SPI are not I2C-visible.
      const mode = String(comp.props?.interfaceMode ?? 'hsu');
      return mode === 'i2c' ? [new Pn532(ctx.nfcTag, supply)] : [];
    }
    case 'ads1115':
      return [new Ads1115(address || 0x48, supply, (i) => ctx.voltage(comp.id, `A${i}`))];
    case 'bh1750':
      // ADDR at or above 0.7 VCC selects 0x5C, at or below 0.3 VCC 0x23 (sheet, I2C bus access). The sheet defines nothing between the two levels or for an
      // unwired pin (UNVERIFIED): both read as ADDR low, 0x23, the value this engine gives an unconnected pin; a real board may differ. An explicit props.i2cAddress wins.
      return [new Bh1750(() => (typeof comp.props?.i2cAddress === 'number' ? comp.props.i2cAddress : (() => { const vcc = ctx.voltage(comp.id, 'VCC'); return Number.isFinite(vcc) && vcc > 0 && ctx.voltage(comp.id, 'ADDR') >= 0.7 * vcc ? 0x5c : 0x23; })()), () => prop(live(), def, 'lux', 350), supply)];
    case 'ina219':
      // 0.1 ohm shunt of the Adafruit breakout; the catalog has no IN+/IN- pins, so the load current and VIN- come from the part's properties.
      return [new Ina219(address || 0x40, supply, () => ({ shuntV: (prop(live(), def, 'currentMa', 145) / 1000) * 0.1, busV: prop(live(), def, 'busVolts', 5) }))];
    case 'max30102':
      return [new Max30102(address || 0x57, supply, () => ({ bpm: prop(live(), def, 'bpm', 72), spo2: prop(live(), def, 'spo2', 98) }))];
    case 'adxl345':
      // ALT ADDRESS high (VIH 0.7 VDD I/O) gives 0x1D, grounded 0x53 (Rev. G, I2C section). The sheet says an unwired or floating ALT ADDRESS has no known state, so the model
      // reads it, and any level between VIL and VIH, as grounded (UNVERIFIED choice). Only an explicit props.i2cAddress overrides the pin.
      return [new Adxl345(() => (typeof comp.props?.i2cAddress === 'number' ? comp.props.i2cAddress : (() => { const vcc = ctx.voltage(comp.id, 'VCC'); return Number.isFinite(vcc) && vcc > 0 && ctx.voltage(comp.id, 'ALT') >= 0.7 * vcc ? 0x1d : 0x53; })()), supply, () => [prop(live(), def, 'ax', 0), prop(live(), def, 'ay', 0), prop(live(), def, 'az', 1)])];
    case 'vl53l0x':
      return [new Vl53l0x(address || 0x29, supply, () => prop(live(), def, 'distanceMm', 280))];
    case 'pca9685':
      return [new Pca9685(address || 0x40, supply)];
    case 'at24c256':
      // A1 and A0 select 0x50 to 0x53, and WP at VCC blocks writes (sheet, Device Addressing and Data Security). Unwired reads as low, the value this engine gives an unconnected pin; the sheet pulls A1, A0 and WP low only when coupling to the VCC plane is under 3 pF (above that it says to tie them to GND), so a real board may differ.
      // Input high level VIH is 0.7 VCC (sheet); a level between VIL and VIH is not defined (UNVERIFIED): read as low. Only an explicit props.i2cAddress overrides the pins.
      const hi = (pin: string) => { const vcc = ctx.voltage(comp.id, supplyPin); return Number.isFinite(vcc) && vcc > 0 && ctx.voltage(comp.id, pin) >= 0.7 * vcc ? 1 : 0; };
      return [new At24c256(() => (typeof comp.props?.i2cAddress === 'number' ? comp.props.i2cAddress : 0x50 | (hi('A1') << 1) | hi('A0')), supply, () => ctx.voltage(comp.id, supplyPin), () => hi('WP') === 1)];
    case 'mcp4725':
      // Eligible on the finite differential supply VCC - GND (the same VDD the output amplitude uses), not on VCC against ground.
      // A0 is the address bit (sheet 7.2): high (>= 0.8 VDD) gives 0x61, low (<= 0.2 VDD) 0x60. Unwired or between the levels is not in the sheet (UNVERIFIED): read as low, 0x60, the value this engine gives an unconnected pin; a real board may differ.
      // The part's catalog default 0x60 is the A0 = 0 address, so only an explicit props.i2cAddress overrides the pin.
      return [new Mcp4725(() => {
        if (typeof comp.props?.i2cAddress === 'number') return comp.props.i2cAddress;
        const vdd = ctx.voltage(comp.id, 'VCC') - ctx.voltage(comp.id, 'GND');
        return Number.isFinite(vdd) && vdd > 0 && ctx.voltage(comp.id, 'A0') - ctx.voltage(comp.id, 'GND') >= 0.8 * vdd ? 0x61 : 0x60;
      }, () => { const vdd = ctx.voltage(comp.id, 'VCC') - ctx.voltage(comp.id, 'GND'); return Number.isFinite(vdd) && vdd >= MIN_VDD.mcp4725; })];
    case 'pcf8574': {
      const vcc = () => ctx.voltage(comp.id, 'VCC');
      return [new Pcf8574(address || 0x20, supply, (i) => ctx.voltage(comp.id, `P${i}`), vcc)];
    }
    case 'mcp23017': {
      const vdd = () => ctx.voltage(comp.id, 'VDD');
      const wired = (pin: string) => ctx.project().wires.some((wr) => (wr.from.nodeId === comp.id && wr.from.pinId === pin) || (wr.to.nodeId === comp.id && wr.to.pinId === pin));
      // A0 to A2 are TTL inputs (VIH 0.25 x VDD + 0.8 V); an unwired address pin reads as 0.
      const bit = (pin: string) => (ctx.voltage(comp.id, pin) >= 0.25 * vdd() + 0.8 ? 1 : 0);
      return [new Mcp23017(supply, () => (bit('A2') << 2) | (bit('A1') << 1) | bit('A0'), (port, b) => ctx.voltage(comp.id, `GP${port ? 'B' : 'A'}${b}`), vdd,
        () => wired('RESET') && ctx.voltage(comp.id, 'RESET') <= 0.2 * vdd())];
    }
    case 'ov2640-camera': {
      // Module pulls (Arducam/Waveshare breakout schematics): PWDN pulled down, RESET pulled up; explicit wiring wins.
      // PWDN high or an explicitly wired RESET held low silences the SCCB interface, like the real sensor.
      const rstWired = () =>
        ctx.project().wires.some(
          (wr) => (wr.from.nodeId === comp.id && wr.from.pinId === 'RST') || (wr.to.nodeId === comp.id && wr.to.pinId === 'RST'),
        );
      const active = () => supply() && ctx.voltage(comp.id, 'PWDN') < 1.65 && (!rstWired() || ctx.voltage(comp.id, 'RST') >= 1.65);
      return [new Ov2640Sccb(0x30, active)];
    }
    default:
      return address ? [new AckDevice(address, def.partNumber || comp.kind, supply)] : [];
  }
}

/**
 * Builds the I2C bus a board sees. Devices are attached only when BOTH their SDA and SCL are wired (directly or through
 * other parts' pins) to the board's chosen SDA/SCL pins — a missing wire means a silent bus, like real hardware.
 * Device instances persist per component so RTC time / display RAM survive circuit edits.
 */
export type I2cDeviceCache = Map<string, { kind: string; sig: string; devices: I2cDevice[] }>;

/** The model instances of a component, created once and kept while the kind and signature stay (state survives circuit edits). */
function cachedModels(cache: I2cDeviceCache, comp: TcsComponent, def: ComponentDefinition, ctx: Ctx): I2cDevice[] {
  let entry = cache.get(comp.id);
  const sig = sigFor(comp, ctx);
  if (!entry || entry.kind !== comp.kind || entry.sig !== sig) {
    entry = { kind: comp.kind, sig, devices: modelsFor(comp, def, ctx) };
    cache.set(comp.id, entry);
  }
  return entry.devices;
}

/** Kinds whose model drives an analog pin by itself: they exist for the whole project, not only on a controller's bus. */
const OUTPUT_KINDS = new Set(['mcp4725']);

/**
 * Analog outputs of I2C parts, independent of any I2C bus: a powered DAC holds its level with SDA and SCL unwired and with no controller in the
 * project. ACKs and transactions still need the part on a controller's bus (`I2cBusFactory`, which shares this cache so the state is one).
 */
export class I2cOutputs {
  constructor(private ctx: Ctx, readonly cache: I2cDeviceCache = new Map()) {}

  /** Advance the output parts' clocks (the EEPROM write time) once per simulated step. */
  tick(dtMs: number) {
    for (const { devices } of this.cache.values()) for (const device of devices) device.tick?.(dtMs);
  }

  drives(): Record<string, McuPinDriveState> {
    const out: Record<string, McuPinDriveState> = {};
    for (const comp of this.ctx.project().components) {
      if (!OUTPUT_KINDS.has(comp.kind)) continue;
      const def = getComponentDefinition(comp.kind, this.ctx.customComponents);
      for (const device of cachedModels(this.cache, comp, def, this.ctx)) {
        if (!(device instanceof Mcp4725) || !device.powered()) continue;
        const { code, pd } = device.output();
        const vdd = this.ctx.voltage(comp.id, 'VCC') - this.ctx.voltage(comp.id, 'GND'); // VREF = VDD, measured against the part's VSS (Equation 5-1)
        // Normal mode: the buffered output (DC output impedance 1 ohm typ, sheet). Power-down: a known resistor to VSS (Table 5-2).
        out[`${comp.id}:OUT`] = pd === 0
          ? { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: (vdd * code) / 4096, refPin: 'GND', seriesOhm: 1 }
          : { mode: 'load', digitalHigh: false, pwmDuty: 0, loadOhms: MCP4725_PD_OHMS[pd], refPin: 'GND' };
      }
    }
    return out;
  }
}

export class I2cBusFactory {
  private cache: I2cDeviceCache = new Map();

  /** `shared` holds the output-capable kinds (see I2cOutputs): one instance per component however many buses or none see it. */
  constructor(private ctx: Ctx, private boardId: string, private boardDef: BoardDefinition, private shared: I2cDeviceCache = new Map()) {}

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
    for (const [id, { devices }] of this.cache)
      for (const device of devices) if (device instanceof Sh1106) out.push({ id, version: device.version, frame: () => device.frame() });
    return out;
  }

  /** Pins I2C devices drive by themselves (the MPU-6050 INT line), keyed `${componentId}:${pinId}`; a released pin has no entry. */
  pinDrives(): Record<string, McuPinDriveState> {
    const out: Record<string, McuPinDriveState> = {};
    for (const [id, { devices }] of this.cache) {
      for (const device of devices) {
        if (device instanceof Pcf8574) {
          if (!device.powered()) continue;
          for (let i = 0; i < 8; i++) {
            const low = !((device.portLatch() >> i) & 1);
            out[`${id}:P${i}`] = low ? { mode: 'output', digitalHigh: false, pwmDuty: 0 } : { mode: 'input_pullup', digitalHigh: true, pwmDuty: 0 };
          }
          continue;
        }
        if (device instanceof Mcp23017) {
          if (!device.powered()) continue;
          for (const [pin, d] of Object.entries(device.drives())) out[`${id}:${pin}`] = d === 'pullup' ? { mode: 'input_pullup', digitalHigh: true, pwmDuty: 0 } : { mode: 'output', digitalHigh: d === 'high', pwmDuty: 0 };
          continue;
        }
        if (!(device instanceof Mpu6050)) continue;
        const level = device.intPin();
        if (level !== 'released') out[`${id}:INT`] = { mode: 'output', digitalHigh: level === 'high', pwmDuty: 0 };
      }
    }
    return out;
  }

  /** Advance device clocks (RTC) by simulated time. */
  tick(dtMs: number) {
    for (const { devices } of this.cache.values()) for (const device of devices) device.tick?.(dtMs);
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
      devices.push(...cachedModels(OUTPUT_KINDS.has(comp.kind) ? this.shared : this.cache, comp, def, this.ctx));
    }
    return new I2cBus(devices);
  }
}
