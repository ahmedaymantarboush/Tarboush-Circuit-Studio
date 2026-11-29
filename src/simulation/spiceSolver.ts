import { validInternalLinks } from '../catalog/internalLinks';
import { canonicalBreadboardProject } from '../parts/breadboardStrips';
import { seededNormal, thermalNoiseVoltageRms } from './noise';
import type {
  BoardDefinition,
  CircuitTelemetry,
  ComponentDefinition,
  ElectricalFault,
  PinRuntimeState,
  TcsBoard,
  TcsComponent,
  TcsProject,
  TcsWire,
} from '../types/circuit';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { getRegisteredPart } from '../parts/registry';
import type { PartBehavior, PartElectrical } from '../parts/sdk';
import { stampSdkModel, sdkTelemetry, sdkCommitState, sdkInternalNodes, sdkUsesReactive, sdkDcTopology, type HostEnv } from './models/host';
import { ntcBetaResistance, LDR_GAMMA, LDR_R10_OHM, ldrResistance, resolveParam } from './models/registry';

/** Largest analog component drive accepted, in volts: far above any part's rail, small enough that a source current stays finite for any series resistance down to the 0.01 ohm floor. */
const ANALOG_DRIVE_MAX_V = 1000;

export interface McuPinDriveState {
  mode: 'input' | 'input_pullup' | 'output' | 'pwm' | 'dac' | 'load';
  digitalHigh: boolean;
  pwmDuty: number; // 0..1
  dacVoltage?: number;
  /**
   * Analog drive of a component pin (key `${componentId}:${pinId}`, not a board pin). `dac` is a voltage source of `dacVoltage` volts above the part's `refPin`
   * (ground when refPin is absent), behind `seriesOhm` when that is a positive number and ideal otherwise. `load` is a resistor of `loadOhms` from the pin to `refPin`.
   * A pin with no entry is Hi-Z. An entry that names no pin of the part, or lacks its voltage or resistance, is ignored.
   */
  seriesOhm?: number;
  loadOhms?: number;
  refPin?: string;
}

export interface McuRuntimePinMap {
  // key: `${boardId}:${pinId}` or `${boardId}:GPIO${n}`
  [pinKey: string]: McuPinDriveState;
}

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    let p = this.parent.get(x);
    if (!p) {
      this.parent.set(x, x);
      return x;
    }
    while (p !== (this.parent.get(p) ?? p)) {
      p = this.parent.get(p) ?? p;
    }
    let cur = x;
    while (cur !== p) {
      const next = this.parent.get(cur) ?? p;
      this.parent.set(cur, p);
      cur = next;
    }
    return p;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(rb, ra);
    }
  }
}

/** ngspice default convergence tolerances (manual sec. 1.4): 0.1% relative, 1 uV / 1 pA absolute. */
export const SPICE_TOLERANCES = { reltol: 1e-3, abstol: 1e-12, vntol: 1e-6, maxIterations: 50 } as const;

/** Test hook: number of power-probe solves started (the bound is two per pass: sensors off, then sensors on for relay inputs; a frame with a DC prepass, i.e. startFromDcOperatingPoint on the first frame or reinitFromDcOp, has two passes and so up to four). */
export const probeStats = { solves: 0 };

/** 74HC gate functions (SN74HC00/04/08/32/86). */
const GATE_FN: Record<string, (a: boolean, b: boolean) => boolean> = {
  NAND: (a, b) => !(a && b), AND: (a, b) => a && b, OR: (a, b) => a || b, XOR: (a, b) => a !== b, NOT: (a) => !a,
};
/** SN74HC supply 2 V to 6 V; inputs are guaranteed high from 0.7 VCC (VIH 3.15 V at 4.5 V) and low to 0.3 VCC (VIL 1.35 V). */
const HC_VCC_MIN = 2;
const HC_VIH = 0.7;
const HC_VIL = 0.3;
/** Derived from the sheet typ figures at 4.5 V: VOH 4.3 V at -4 mA (50 ohm) and VOL 0.17 V at 4 mA (42.5 ohm), taken as their midpoint. Not a sheet number. */
const R_OUT_74HC = 47;
/** CD74HC4067 (TI SCHS209D): supply 2 V to 6 V; RON typ 70 ohm at VCC 4.5 V and 60 ohm at 6 V (VIS at VCC or GND). Below 4.5 V the sheet gives no RON figure, so the 4.5 V value is held (UNVERIFIED). */
const MUX_VCC_MIN = 2;
const MUX_VCC_MAX = 6;
const muxRon = (vcc: number): number => (vcc <= 4.5 ? 70 : vcc >= 6 ? 60 : 70 - (10 * (vcc - 4.5)) / 1.5);
/** Control input levels (sheet DC table): VIH min 1.5 / 3.15 / 4.2 V and VIL max 0.5 / 1.35 / 1.8 V at VCC 2 / 4.5 / 6 V, as fractions of VCC interpolated between those supplies. */
const muxFrac = (vcc: number, at2: number, at45: number, at6: number): number => (vcc <= 2 ? at2 : vcc >= 6 ? at6 : vcc <= 4.5 ? at2 + ((at45 - at2) * (vcc - 2)) / 2.5 : at45 + ((at6 - at45) * (vcc - 4.5)) / 1.5);
const muxVih = (vcc: number): number => muxFrac(vcc, 0.75, 0.7, 0.7) * vcc;
const muxVil = (vcc: number): number => muxFrac(vcc, 0.25, 0.3, 0.3) * vcc;
const HC_IO_MAX_MA = 25; // SN74HC04 absolute maximum continuous output current, +/-25 mA

/** Thermal voltage at ~300 K. */
const VT = 0.025852;

/** Joystick module internal potentiometer value, ohms (Components101 joystick page: 10k). */
const JOYSTICK_POT_OHM = 10000;

/** Traffic light module: series resistor per channel (MODULE ASSUMPTION: the catalog says 330 ohm, no opened source) and the LED forward voltages at 15 mA (the catalog led-red, led-yellow and led-green points, Kingbright WP7113ID / WP7113YD / WP7113GD cards). */
const TRAFFIC_R_OHM = 330;
const TRAFFIC_VF: Record<string, number> = { R: 1.85, Y: 1.95, G: 2.0 };

export interface SolveOptions {
  /** Override the Newton iteration cap (tests use this to force the non-convergence path). */
  maxIterations?: number;
  /** Internal: this call IS the DC operating point pass (capacitors open, states snap to OP). */
  dcOp?: boolean;
  /** Re-initialize reactive/junction states from a DC operating point before this frame
   *  (used on topology change while running or paused). */
  reinitFromDcOp?: boolean;
  /** Live pixel colors per neopixel part, for the WS2812B supply-current model (engine supplies these). */
  neopixelPixels?: (compId: string) => Array<[number, number, number]> | undefined;
  /** Internal: this call is a side-effect-free power probe on cloned memory. In a transient pass it is a real transient step; in the DC prepass pass (dcOp) it stays a DC solve. Inside it no probe is started, gated sensors are off
   *  (or follow `sensorPowered`), SDK behaviours are not created or stepped, and the neopixel callback is not called. */
  powerProbe?: boolean;
  /** Internal: sensor power decided by the first probe, used by the second (relay) probe. */
  sensorPowered?: Record<string, { on: boolean; supply: number; gnd: number }>;
  /** Internal (PWM probes): every PWM pin is held at its supply ('on') or at 0 V ('off') instead of its mean voltage. */
  pwmForce?: 'on' | 'off';
}

/** ngspice DEVpnjlim: limit the new junction-voltage guess so the exponential never overshoots. */
function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): number {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    }
    return vt * Math.log(Math.max(vnew, 1e-12) / vt);
  }
  return vnew;
}

/**
 * ULN2003A channel (TI SLRS027T figure 7-2): input pin -> 2.7 kohm -> base of Q1; Q1 emitter -> base of Q2; both collectors on the output; 7.2 kohm base-emitter on Q1 and 3 kohm on Q2.
 * The two transistors use the Ebers-Moll model with Is and beta fitted to the ULN2003A sheet points (25 C): VCE(sat) 0.9 V at II 250 uA / IC 100 mA, 1.0 V at 350 uA / 200 mA, 1.2 V at 500 uA / 350 mA,
 * and II 0.93 mA at VI 3.85 V (the three saturation points are matched to under 1 percent; the input-current target is approximate, see scripts/uln2003a-fit.py). The fit is a stated model choice, not a transistor datasheet value (the sheet gives no Is or beta).
 */
const ULN_Q1 = { isSat: 1.03e-14, bf: 1.605 };
const ULN_Q2 = { isSat: 1.6785e-14, bf: 390.3 };
const ULN_RB = 2700;
const ULN_R1 = 7200;
const ULN_R2 = 3000;
/** Clamp diode OUT -> COM: VF 1.7 V typ at IF 350 mA (sheet), slope n = 2.0 assumed. */
const ULN_CLAMP_VF = 1.7;
const ULN_CLAMP_IF = 0.35;
const ULN_CH = [1, 2, 3, 4, 5, 6, 7];

interface Bjt {
  id: string;
  nB: number;
  nC: number;
  nE: number;
  /** +1 NPN, -1 PNP: junction voltages and terminal currents are taken s-directed. */
  sign: 1 | -1;
  isSat: number;
  bf: number;
  br: number;
  vcrit: number;
}

interface Mosfet {
  id: string;
  nG: number;
  nD: number;
  nS: number;
  vth: number;
  kp: number;
  /** P-channel: voltages and current mirrored (vth is the magnitude). */
  p?: boolean;
}

/**
 * Deterministic start-up kick for circuits balanced exactly on an unstable equilibrium (a comparator or
 * relaxation oscillator whose inputs start equal): a seeded offset of up to +-2 mV, per part id. Off unless
 * project.simulation.noise.enabled is true. A kick to get oscillation started, not a model of a part's offset.
 */
export function noiseKick(noise: { enabled?: boolean; seed?: number } | undefined, id: string): number {
  if (!noise?.enabled) return 0;
  let h = 2166136261 ^ ((noise.seed ?? 0) | 0);
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16;
  return (((h >>> 0) / 4294967295) * 2 - 1) * 2e-3;
}

/** 555-style timer pins (net indices). Latch and comparators follow the TI xx555 functional description. */
interface Timer555 {
  id: string;
  label: string;
  nVcc: number;
  nTrig: number;
  nThres: number;
  nReset: number;
  nCtrl: number;
  nDisch: number;
  srcK: number;
}

interface OpAmp {
  id: string;
  /** Catalog component this channel belongs to (ids may contain colons, so it is stored, not parsed out of `id`). */
  compId: string;
  nP: number;
  nM: number;
  nOut: number;
  nVcc: number;
  /** Seeded start-up kick (V), referred to the inputs; 0 unless project.simulation.noise.enabled. */
  vos: number;
  /** Open-collector output (LM393): can sink, cannot source. In the high state the output is high impedance and a pull-up makes the level. */
  openCollector: boolean;
}

/** Linear regulator: output = min(set voltage, Vin - dropout), clamped at 0; no ground pin wired means no output. */
/** LM317 reference voltage between OUT and ADJ: 1.25 V typ (1.2 to 1.3), TI SLVS044Z electrical characteristics. */
const ADJ_REF_V = 1.25;

interface Regulator {
  id: string;
  label: string;
  nIn: number;
  nGnd: number;
  vSet: number;
  dropout: number;
  /** True when the GND pin has a real DC path to ground (checked after the net graph is built). Parts without a GND pin are always true. */
  grounded: boolean;
  hasGndPin: boolean;
  /** Adjustable part (LM317): ADJ net index, output = V(ADJ) + 1.25 V reference. 0 for fixed parts. */
  nAdj: number;
  /** True for an adjustable part. Kept apart from nAdj because net index 0 is a valid net (ADJ wired straight to ground). */
  isAdj: boolean;
  name: string;
  srcK: number;
}

interface Junction {
  id: string;
  isLed: boolean;
  isZener: boolean;
  nA: number;
  nK: number;
  isSat: number;
  nVt: number;
  vcrit: number;
  /** Largest exponent argument v/nVt before the exponential is clamped. 80 for every junction except an LED whose calibration point already sits above ~2.7 V: there it is vf/nVt + ln(1e8), so the curve reaches 1e8 x the reference current before it flattens. */
  expMax?: number;
  zenerVoltage?: number;
  /** Breakdown line V = zenerKnee + I * zenerRz: the sheet's VZ is given at the test current IZT, so the knee is VZ - IZT * ZZT. */
  zenerKnee?: number;
  zenerRz?: number;
}

export interface SpiceMemoryState {
  capacitorVoltages: Record<string, number>;
  /** Warm-start junction voltages for the Newton loop, keyed by component id. */
  diodeVoltages: Record<string, number>;
  /** Trapezoidal history: last accepted capacitor branch current (A->B). */
  capacitorCurrents: Record<string, number>;
  /** Inductor flux state: last accepted branch current (A->B). */
  inductorCurrents: Record<string, number>;
  /** Inductor flux state: last accepted terminal voltage v(A)-v(B). */
  inductorVoltages: Record<string, number>;
  /** Last accepted adaptive sub-step (s); warm start for the next frame. */
  adaptiveStepSec?: number;
  /** Op-amp output region (linear / clamped to a rail) at the end of the last frame: a latching comparator or relaxation oscillator keeps its state between frames. */
  opampRails?: Record<string, 'linear' | 'high' | 'low'>;
  /** 555 timer output latch (true = output high) per component id, kept between frames. */
  timerOut?: Record<string, boolean>;
  /** 74HC gate output levels (true = high) per `${id}:${channel}`, kept between frames (the input dead band holds the last level). */
  gateOut?: Record<string, boolean>;
  /** Passive piezo: last terminal voltage, last significant step (V) and the sim time until which the drive counts as alternating, per component id. */
  buzzerLastV?: Record<string, number>;
  buzzerLastStep?: Record<string, number>;
  buzzerSoundUntil?: Record<string, number>;
  simTimeSec: number;
  /** Live behavioral-part instances (SDK behavior.ts), keyed by component id. */
  behaviors: Record<string, PartBehavior>;
}

export function createSpiceMemory(): SpiceMemoryState {
  return {
    capacitorVoltages: {},
    diodeVoltages: {},
    capacitorCurrents: {},
    inductorCurrents: {},
    inductorVoltages: {},
    simTimeSec: 0,
    behaviors: {},
  };
}

function pinEndpointKey(nodeId: string, pinId: string): string {
  return `${nodeId}:${pinId}`;
}

/** Capacitor-like parts: capacitors and the passive piezo (a 5.5 nF ceramic disc, Murata PKM13EPYH4000-A0) share one transient stamp. */
function isCapLike(comp: TcsComponent, def: ComponentDefinition): boolean {
  return def.behavior === 'capacitor' || comp.kind === 'buzzer-passive';
}
function capFarads(comp: TcsComponent, props: Record<string, unknown>): number {
  return comp.kind === 'buzzer-passive' ? Math.max(1e-12, Number(props.capacitanceNf ?? 5.5) * 1e-9) : Math.max(1e-9, Number(props.capacitanceUf ?? 10) * 1e-6);
}

function getEffectiveResistance(comp: TcsComponent, def: ComponentDefinition): number {
  const props = { ...def.defaultProps, ...(comp.props ?? {}) };
  if (comp.kind === 'ldr') {
    return Math.round(ldrResistance(Number(props.lux ?? 400), Number(props.ldrR10Ohm ?? LDR_R10_OHM), Number(props.ldrGamma ?? LDR_GAMMA)));
  }
  if (comp.kind === 'thermistor-ntc') {
    return Math.round(ntcBetaResistance(Number(props.temperatureC ?? 25), Number(props.r25 ?? 10000), Number(props.beta ?? 3977)));
  }
  // Floor 0.01 ohm: covers 10 mOhm current-sense shunts without misreading them 5x high;
  // matrix conditioning stays near 1e11 (vs the 1e-9 gmin), far inside double precision.
  return Math.max(0.01, Number(props.resistance ?? 220));
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) {
      M[col][col] = 1e-6;
    }
    const inv = 1 / M[col][col];
    for (let j = col; j <= n; j++) M[col][j] *= inv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-14) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => (Number.isFinite(row[n]) ? row[n] : 0));
}

/**
 * Full Modified Nodal Analysis (MNA) SPICE Electrical Solver + Thermal / Fault Guard.
 */
/** Pin ids the op-amp model reads: [non-inverting, inverting, output, positive supply, (optional) negative supply].
 *  Parts whose pinout differs from the dual LM358 layout declare them in defaultProps.opampPins ("IN+,IN-,OUT,V+,V-"). */
function opampPinNames(def: ComponentDefinition): string[] {
  const custom = def.defaultProps?.opampPins;
  return typeof custom === 'string' ? custom.split(',') : ['IN1+', 'IN1-', 'OUT1', 'VCC'];
}

/** Resistance the solver stamps for dc-motor-behavior parts (hobby motor, solenoid). Not a datasheet value: a fixed stand-in. */
const DC_MOTOR_R_OHM = 24;
/** Adafruit product 2776 (5 V mini push-pull solenoid): DC resistance 4.5 ohm +/- 5 percent, 1.1 A at 5 V, rated 5 V. */
const SOLENOID_R_OHM = 4.5;
const SOLENOID_RATED_V = 5;
/** Warn above the 5 V rating plus the 5 percent a 5 V rail normally varies by. The datasheet gives no maximum; this margin is a choice. */
const SOLENOID_WARN_V = SOLENOID_RATED_V * 1.05;
const motorOhms = (kind: string) => (kind === 'solenoid-5v' ? SOLENOID_R_OHM : DC_MOTOR_R_OHM);
const L298_VTH = 1.9;
/** Output stages as resistances from the datasheet saturation drops: L298 1 A typ (1.35 V source, 1.2 V sink), L293D 0.6 A typ (VCC2 - 1.4 V source, 1.2 V sink). vsMin: L298 VIH + 2.5 V, L293D 4.5 V. iMax: DC limit. */
const BRIDGE_SPEC = {
  L298: { rSrc: 1.35, rSink: 1.2, vsMin: 4.8, iMax: 2 },
  L293D: { rSrc: 1.4 / 0.6, rSink: 1.2 / 0.6, vsMin: 4.5, iMax: 0.6 },
} as const;

/** Supply range (V, VCC to GND) inside which a sensor drives its output pins; outside it the pins float. Sheet ranges: HC-SR501 4.5-20 (vendor sheets), LM35 4-30 (TI SNIS159H),
 *  TMP36 2.7-5.5 (ADI TMP35/36/37), ACS712 4.5-5.5 (Allegro), A3144 4.5-24 (Allegro), soil sensor 3.3-5.5 (DFRobot SEN0193).
 *  Rain, sound, TCRT5000 and the MQ modules have no sheet range for the module: 3.0-5.5 V is an ASSUMPTION. */
const SENSOR_SUPPLY: Record<string, [number, number]> = {
  'pir-hcsr501': [4.5, 20], lm35: [4, 30], tmp36: [2.7, 5.5], acs712: [4.5, 5.5], 'hall-sensor': [4.5, 24], 'soil-moisture': [3.3, 5.5],
  'rain-sensor': [3, 5.5], 'sound-sensor': [3, 5.5], tcrt5000: [3, 5.5], 'mq2-gas': [3, 5.5], 'mq135-air': [3, 5.5],
  'ttp223-touch': [2, 5.5], // TTP223-BA6 sheet: VDD 2.0 to 5.5 V
};
/** A3144 open-collector output: saturation 175 mV at 20 mA (Allegro sheet) as a resistor to the part's GND with the magnet, 24 V / 1 uA leakage without it. */
const HALL_SAT_OHM = 0.175 / 0.02;
const HALL_OFF_OHM = 24 / 1e-6;

/** Active-low relay module input stage (Handsontec 4-channel guide, schematic p. 2): VCC -> R1 1 kohm -> PC817 LED (VF 1.2 V typ at 20 mA, Sharp sheet) -> indicator LED -> IN.
 *  The indicator LED drop (2.0 V) is an assumption with no source. The 1 mA 'on' current is an assumption anchored on the PC817 note that CTR varies more below 1 mA. */
const RELAY_R1_OHM = 1000;
const RELAY_OPTO_VF = 1.2;
const RELAY_LED_VF = 2.0;
const RELAY_ON_MA = 1;
const RELAY_NOTICE_LO_MA = 0.1;
const RELAY_NOTICE_HI_MA = 1.5;

export function solveCircuitElectricalNetwork(
  project: TcsProject,
  mcuPinDrives: McuRuntimePinMap,
  memory: SpiceMemoryState,
  dtSec = 0.02,
  customBoards: BoardDefinition[] = [],
  customComponents: ComponentDefinition[] = [],
  options: SolveOptions = {}
): CircuitTelemetry {
  project = canonicalBreadboardProject(project); // old breadboard pin ids are the strips they meant
  const isFirstFrame = memory.simTimeSec === 0;
  if (!options.dcOp) {
    const wantsDcOp = !options.powerProbe && (
      options.reinitFromDcOp === true ||
      (isFirstFrame && project.simulation?.startFromDcOperatingPoint === true));
    if (wantsDcOp) {
      // SPICE-style operating point: capacitors open, NR to convergence, states snap to it.
      solveCircuitElectricalNetwork(project, mcuPinDrives, memory, dtSec, customBoards, customComponents, { ...options, dcOp: true });
    }
    memory.simTimeSec += dtSec;
  }
  // Seeded measurement noise: only when the project turns it on, never in the DC operating point solve.
  const noiseOn = !options.dcOp && project.simulation?.noise?.enabled === true;
  const noiseSeed = project.simulation?.noise?.seed ?? 1;
  const noiseFrame = Math.round(memory.simTimeSec / Math.max(1e-6, dtSec));
  const uf = new UnionFind();
  const faults: ElectricalFault[] = [];
  const allEndpoints = new Set<string>();

  const boardMap = new Map<string, { board: TcsBoard; def: BoardDefinition }>();
  for (const b of project.boards) {
    const def = getBoardDefinition(b.boardKind, customBoards, b.revision);
    boardMap.set(b.id, { board: b, def });
    for (const p of def.pins) {
      allEndpoints.add(pinEndpointKey(b.id, p.id));
    }
  }

  const compMap = new Map<string, { comp: TcsComponent; def: ComponentDefinition }>();
  const unmodelled = new Set<string>(); // transistor/MOSFET parts whose definition lacks the pins the model needs
  for (const c of project.components) {
    const def = getComponentDefinition(c.kind, customComponents);
    // Loud, not silent: getComponentDefinition falls back to the first catalog entry (a resistor) for a kind it does not know, which would
    // stamp a made-up 1k resistor into the live nets. An unknown part is left out of the network entirely and reported instead.
    // A transistor, MOSFET or op-amp definition without its pins would be stamped against nets that do not exist: also reported and skipped.
    if (def.kind !== c.kind) {
      faults.push({
        id: `unknown-kind-${c.id}`,
        severity: 'critical',
        title: `Unknown component kind "${c.kind}"`,
        detail: `"${c.kind}" is not in the catalog, so the simulator cannot model it. It is left out of the circuit (nothing is simulated for it). Pick a catalog part.`,
        nodeIds: [c.id],
      });
      continue;
    }
    compMap.set(c.id, { comp: c, def });
    {
      const need = def.behavior === 'transistor-npn' || def.behavior === 'transistor-pnp' ? ['B', 'C', 'E']
        : def.behavior === 'mosfet-n' || def.behavior === 'mosfet-p' ? ['G', 'D', 'S']
        : def.behavior === 'opamp' ? [...opampPinNames(def), ...(def.pins.some((p) => ['IN2+', 'IN2-', 'OUT2'].includes(p.id)) ? ['IN2+', 'IN2-', 'OUT2'] : [])] : [];
      const missing = need.filter((n) => !def.pins.some((p) => p.id === n));
      if (missing.length > 0) {
        unmodelled.add(c.id);
        faults.push({
          id: `pin-mismatch-${c.id}`,
          severity: 'critical',
          title: `Pin mismatch on ${c.kind}`,
          detail: `The ${def.behavior} model needs pins ${need.join('/')} but this part has no ${missing.join('/')}, so it is not simulated.`,
          nodeIds: [c.id],
        });
      }
    }
    for (const p of def.pins) {
      allEndpoints.add(pinEndpointKey(c.id, p.id));
    }
  }

  // Breadboards need no grouping here: every pin is one whole strip (a rail or a column of 5 holes), and the
  // four rails of the half board are four separate strips (Jameco BB400 sheet), so nothing is joined inside the part.

  // Pin id <-> silkscreen label aliases: axial diodes declare id B with label K, and saved
  // projects (UI, demos) wire by id while hand-written circuits wire by label. Union the two
  // endpoint keys so both resolve to the same net. Skipped when the label collides with
  // another pin's id on the same part, or isn't a plain pin name (e.g. "A (+)").
  const PLAIN_PIN_NAME = /^[A-Za-z0-9_+~-]{1,8}$/;
  for (const { comp, def } of compMap.values()) {
    for (const p of def.pins) {
      if (p.label === p.id || !PLAIN_PIN_NAME.test(p.label)) continue;
      if (def.pins.some((q) => q !== p && q.id === p.label)) continue;
      uf.union(pinEndpointKey(comp.id, p.id), pinEndpointKey(comp.id, p.label));
    }
  }

  // Group wires
  for (const w of project.wires) {
    const k1 = pinEndpointKey(w.from.nodeId, w.from.pinId);
    const k2 = pinEndpointKey(w.to.nodeId, w.to.pinId);
    allEndpoints.add(k1);
    allEndpoints.add(k2);
    uf.union(k1, k2);
  }

  // Group closed switches & relays
  const componentStates: Record<string, Record<string, any>> = {};
  for (const { comp, def } of compMap.values()) {
    const props = { ...def.defaultProps, ...(comp.props ?? {}) };
    componentStates[comp.id] = { ...props };

    if (def.behavior === 'pushbutton') {
      if (props.pressed || props.latched) {
        uf.union(pinEndpointKey(comp.id, 'A'), pinEndpointKey(comp.id, 'B'));
      }
    } else if (def.behavior === 'toggle-switch') {
      if (comp.kind === 'slide-switch-spdt') {
        uf.union(
          pinEndpointKey(comp.id, 'COM'),
          pinEndpointKey(comp.id, props.closed ? 'R' : 'L')
        );
      } else if (props.closed) {
        uf.union(pinEndpointKey(comp.id, 'A'), pinEndpointKey(comp.id, 'B'));
      }
    } else if (def.behavior === 'h-bridge' && comp.kind === 'l293d') {
      // Pins 4, 5, 12 and 13 are one die ground (TI SLRS008D page 3): one wired pin is enough for all four, in the real net graph.
      for (const g of ['GND2', 'GND3', 'GND4']) uf.union(pinEndpointKey(comp.id, 'GND'), pinEndpointKey(comp.id, g));
    } else if (def.behavior === 'joystick') {
      // The centre push button shorts SW to GND while pressed (polarity UNVERIFIED: the Components101 page only says SW is a push button); released, SW is not driven.
      if (props.pressed) uf.union(pinEndpointKey(comp.id, 'SW'), pinEndpointKey(comp.id, 'GND'));
    } else if (def.behavior === 'dip-switch') {
      for (let i = 1; i <= 4; i++) {
        if (props[`sw${i}`]) {
          uf.union(pinEndpointKey(comp.id, `A${i}`), pinEndpointKey(comp.id, `B${i}`));
        }
      }
    }
  }

  // Ground reference (item F, real-world semantics): every ground symbol is the same
  // node 0, and board GND pins and battery/PSU negative terminals count as ground
  // connections exactly as they do on real hardware. If NOTHING references ground the
  // circuit is floating: like real SPICE we refuse to pick a ground silently.
  const GND_NET = '__GLOBAL_GND__';
  let groundRefCount = 0;
  for (const { board, def } of boardMap.values()) {
    for (const pin of def.pins) {
      if (pin.type === 'gnd') {
        uf.union(GND_NET, pinEndpointKey(board.id, pin.id));
        groundRefCount++;
      }
    }
    for (const [a, b] of validInternalLinks(def).links) uf.union(pinEndpointKey(board.id, a), pinEndpointKey(board.id, b)); // PCB links (0 ohm resistors)
  }
  for (const { comp, def } of compMap.values()) {
    if (def.behavior === 'power-gnd') {
      uf.union(GND_NET, pinEndpointKey(comp.id, 'GND'));
      groundRefCount++;
    } else if (comp.kind.startsWith('battery-') || comp.kind === 'bench-psu') {
      uf.union(GND_NET, pinEndpointKey(comp.id, 'B'));
      groundRefCount++;
    }
  }

  // Probe budget, one place for all of it, run on cloned memory (a real transient step in a transient pass, a DC solve in the DC pass). Per pass at most four extra solves: probe A (sensors off), probe B (relays and PWM see the sensor decisions),
  // PWM-on and PWM-off (only with a PWM pin of duty 0 < d < 1 that reaches an LED). A frame with a DC prepass adds the DC pass's own probes (at most two, no PWM probes in DC), six in all. A probe never starts a probe.
  const gatedSensors = [...compMap.values()].filter(({ comp, def }) => def.behavior === 'analog-sensor' && SENSOR_SUPPLY[comp.kind]);
  const runProbe = (extra: SolveOptions) => {
    probeStats.solves++;
    // A full copy of the real state (reactive, junction, 555 latch, op-amp rails, adaptive step), so the probe is the same kind of step as its pass; behaviours are not copied.
    const clone: SpiceMemoryState = { ...memory, behaviors: {} };
    for (const k of Object.keys(clone) as Array<keyof SpiceMemoryState>) {
      const val = clone[k];
      if (k !== 'behaviors' && val && typeof val === 'object') (clone as unknown as Record<string, unknown>)[k] = { ...(val as object) };
    }
    clone.simTimeSec = options.dcOp ? memory.simTimeSec : memory.simTimeSec - dtSec;
    return solveCircuitElectricalNetwork(project, mcuPinDrives, clone, dtSec, customBoards, customComponents, { ...options, dcOp: !!options.dcOp, reinitFromDcOp: false, neopixelPixels: undefined, powerProbe: true, ...extra });
  };
  let probeAT: CircuitTelemetry | undefined;
  let probeBT: CircuitTelemetry | undefined;
  /** Probe A: every gated sensor off, so a sensor can never power itself. */
  const probeA = () => (probeAT ??= runProbe({ sensorPowered: undefined }));
  /** Sensor power from probe A (or from the decisions passed into this probe). */
  const sensorPower = (comp: TcsComponent): { on: boolean; supply: number; gnd: number; range?: [number, number]; ok: boolean } => {
    const range = SENSOR_SUPPLY[comp.kind];
    const given = options.sensorPowered?.[comp.id];
    if (options.powerProbe) return given ? { ...given, range, ok: true } : { on: !range, supply: 5, gnd: 0, range, ok: true };
    const gndIsGround = uf.find(pinEndpointKey(comp.id, 'GND')) === uf.find(GND_NET);
    if (!range && gndIsGround) return { on: true, supply: 5, gnd: 0, ok: true };
    const t = probeA();
    const ok = !t.faults?.some((f) => f.id === 'non-convergence');
    const gnd = gndIsGround ? 0 : (t.nodeVoltages[`${comp.id}:GND`] ?? 0);
    const supply = (t.nodeVoltages[`${comp.id}:VCC`] ?? NaN) - gnd;
    const on = !range || (ok && Number.isFinite(supply) && supply >= range[0] - 0.001 && supply <= range[1] + 0.001);
    return { on, supply: Number.isFinite(supply) ? supply : 0, gnd: Number.isFinite(gnd) ? gnd : 0, range, ok };
  };
  /** Probe for relay inputs: sensors on per probe A's decisions, so a sensor output can drive a relay input. */
  const sensorDecisions = () => Object.fromEntries([...compMap.values()].filter(({ def }) => def.behavior === 'analog-sensor').map(({ comp }) => { const r = sensorPower(comp); return [comp.id, { on: r.on, supply: r.supply, gnd: r.gnd }]; }));
  const relayProbeT = () => {
    if (gatedSensors.length === 0) return probeA();
    return (probeBT ??= runProbe({ sensorPowered: sensorDecisions() }));
  };
  // First pass: check relay coil energization using rough VCC/GND presence
  for (const { comp, def } of compMap.values()) {
    if (def.behavior !== 'relay') continue;
    const props = { ...def.defaultProps, ...(comp.props ?? {}) };
    // relay-1ch: one coil (IN) switching COM to NO or NC. relay-2ch: two coils (IN1, IN2), each switching COMn to NOn (the catalog part has no NC pin).
    const channels = comp.kind === 'relay-1ch' ? [{ n: '', inPin: 'IN', com: 'COM', no: 'NO', nc: 'NC' }]
      : comp.kind === 'relay-2ch' ? [1, 2].map((n) => ({ n: String(n), inPin: `IN${n}`, com: `COM${n}`, no: `NO${n}`, nc: null as string | null }))
      : [];
    for (const ch of channels) {
      const inKey = pinEndpointKey(comp.id, ch.inPin);
      const vccKey = pinEndpointKey(comp.id, 'VCC');
      // Determine if driven by MCU pin in same net
      let drivenHigh = false;
      let outputDriven = false; // a board pin on this net is an output (high or low)
      let analogDriven = false; // a board pin on this net is a PWM or DAC source
      for (const { board, def: bDef } of boardMap.values()) {
        for (const p of bDef.pins) {
          if (uf.find(pinEndpointKey(board.id, p.id)) === uf.find(inKey)) {
            const drv = lookupPinDrive(mcuPinDrives, board.id, p.id, p.gpioNumber);
            if (drv && drv.mode === 'output') outputDriven = true;
            if (drv && drv.mode === 'output' && drv.digitalHigh) drivenHigh = true;
            if (drv && (drv.mode === 'pwm' || drv.mode === 'dac')) analogDriven = true;
          }
        }
      }
      // A coil needs VCC wired and not shorted to ground; an unconnected VCC pin is its own net, which is not a supply.
      const wired = (pin: string) => project.wires.some((w) => (w.from.nodeId === comp.id && w.from.pinId === pin) || (w.to.nodeId === comp.id && w.to.pinId === pin));
      const hasSupply = wired('VCC') && uf.find(vccKey) !== uf.find(GND_NET);
      let energized = hasSupply && (props.activeLow ? !drivenHigh : drivenHigh);
      // An active-low module whose IN is not on a signal pin of a board (a battery, a source, a switch, a transistor, a board supply pin) follows the SOLVED IN voltage
      // through its input stage. A board signal pin keeps the digital pin-drive rule (the pin voltage is the drive).
      let onSignalPin = false;
      for (const { board, def: bDef } of boardMap.values()) {
        for (const p of bDef.pins) if (p.type !== 'vcc' && p.type !== 'gnd' && uf.find(pinEndpointKey(board.id, p.id)) === uf.find(inKey)) onSignalPin = true;
      }
      // Something other than board pins and this relay input sits on the IN net (a jumper or switch to GND, a resistor, a source): the board pin, if undriven, is not the only thing setting IN.
      const boardIds = new Set([...boardMap.values()].map((b) => b.board.id));
      const netHasOther = uf.find(inKey) === uf.find(GND_NET) || project.wires.some((w) => [w.from, w.to].some((e) => !(e.nodeId === comp.id && e.pinId === ch.inPin) && !boardIds.has(e.nodeId) && uf.find(pinEndpointKey(e.nodeId, e.pinId)) === uf.find(inKey)));
      const followsSolved = !!props.activeLow && project.wires.some((w) => (w.from.nodeId === comp.id && w.from.pinId === ch.inPin) || (w.to.nodeId === comp.id && w.to.pinId === ch.inPin)) && (!onSignalPin || (!outputDriven && (analogDriven || netHasOther)));
      if (followsSolved) {
        energized = false;
        if (!options.powerProbe && hasSupply) {
          const relayProbeV = relayProbeT().nodeVoltages;
          const vcc = relayProbeV[`${comp.id}:VCC`];
          const vin = relayProbeV[`${comp.id}:${ch.inPin}`];
          if (Number.isFinite(vcc) && Number.isFinite(vin)) {
            const ifMa = Math.round(((vcc - vin - RELAY_OPTO_VF - RELAY_LED_VF) / RELAY_R1_OHM) * 1e9) / 1e6; // mA, rounded so 3.3 V - 3.2 V is exactly 0.1 mA
            energized = ifMa >= RELAY_ON_MA;
            if (ifMa >= RELAY_NOTICE_LO_MA && ifMa < RELAY_NOTICE_HI_MA) {
              faults.push({
                id: `relay-in-threshold-${comp.id}${ch.n}`,
                severity: 'warning',
                title: `${comp.label ?? comp.id}: relay input current ${ifMa.toFixed(2)} mA is near the switching threshold`,
                detail: `This active-low module is modelled as VCC, a 1 kohm resistor, the optocoupler LED (1.2 V, PC817 sheet) and an indicator LED assumed to drop 2.0 V, into IN. The coil is taken as on at 1 mA or more of input current (assumption: the PC817 sheet says the current transfer ratio varies more below 1 mA). Here the input current is ${ifMa.toFixed(2)} mA, close to that line, so a real board may switch differently from this simulation.`,
                nodeIds: [comp.id],
              });
            }
          }
        }
      }
      // Active low with IN only on board pins that drive nothing (INPUT, high impedance, before pinMode, at reset) and nothing else on the net: the optocoupler LED has no current path, so the relay is off.
      if (!!props.activeLow && onSignalPin && !outputDriven && !analogDriven && !netHasOther) energized = false;
      // This model sets the coil from the MCU pin drive state on the IN net (and activeLow), not from the solved voltage. A drive that is not a board pin on that very net is not followed, so say so without claiming which way the relay ends up.
      if (wired(ch.inPin)) {
        let onBoardNet = false;
        for (const { board, def: bDef } of boardMap.values()) {
          for (const p of bDef.pins) if (uf.find(pinEndpointKey(board.id, p.id)) === uf.find(inKey)) onBoardNet = true;
        }
        if (!onBoardNet && !followsSolved) {
          faults.push({
            id: `relay-in-no-mcu-${comp.id}${ch.n}`,
            severity: 'warning',
            title: `${comp.label ?? comp.id}: relay input is not followed unless a board pin is on it`,
            detail: 'This model sets the relay from the microcontroller pin drive state (and the active-low setting), not from the voltage it solves on the IN net. IN is wired to a net with no board pin on it (a battery, a switch, a transistor, or a pin through a series resistor), so that drive is not followed. The relay state shown comes from the missing pin drive and may not match a real module.',
            nodeIds: [comp.id],
          });
        }
      }
      componentStates[comp.id][ch.n === '' ? 'energized' : `energized${ch.n}`] = energized;
      if (ch.n !== '') componentStates[comp.id].energized = !!(componentStates[comp.id].energized1 || componentStates[comp.id].energized2);
      const contact = energized ? ch.no : ch.nc;
      if (contact) uf.union(pinEndpointKey(comp.id, ch.com), pinEndpointKey(comp.id, contact));
    }
  }

  // Map every union-find root to a dense integer node index (0 = GND)
  const gndRoot = uf.find(GND_NET);
  const rootToIdx = new Map<string, number>();
  rootToIdx.set(gndRoot, 0);
  const netRoots: string[] = [gndRoot];

  const getNetIdx = (key: string): number => {
    const r = uf.find(key);
    let idx = rootToIdx.get(r);
    if (idx === undefined) {
      idx = netRoots.length;
      netRoots.push(r);
      rootToIdx.set(r, idx);
    }
    return idx;
  };

  for (const ep of allEndpoints) {
    getNetIdx(ep);
  }

  // SDK parts: pre-register subcircuit internal nodes so they exist in the matrix.
  const sdkModels = new Map<string, PartElectrical>();
  for (const { comp } of compMap.values()) {
    const mod = getRegisteredPart(comp.kind);
    if (!mod?.electrical) continue;
    sdkModels.set(comp.id, mod.electrical);
    for (const n of sdkInternalNodes(mod.electrical, comp.kind)) getNetIdx(`${comp.id}$${n}`);
  }

  // ULN2003A: two internal nodes per channel (Q1 base after the 2.7 kohm, Q1 emitter / Q2 base).
  for (const { comp } of compMap.values()) {
    if (comp.kind !== 'uln2003a') continue;
    for (const k of ULN_CH) { getNetIdx(`${comp.id}$b${k}`); getNetIdx(`${comp.id}$m${k}`); }
  }

  // 74HC gates: one internal node per channel (the source behind the output resistance).
  for (const { comp, def } of compMap.values()) {
    const type = String({ ...def.defaultProps, ...comp.props }.gateType ?? '');
    if (def.behavior !== 'logic-gate' || !GATE_FN[type]) continue;
    for (let k = 1; k <= (type === 'NOT' ? 6 : 4); k++) getNetIdx(`${comp.id}$Y${k}`);
  }

  // Batteries: an internal node behind a user-supplied internal resistance (only when it is set above 0).
  const batteryIr = (comp: TcsComponent, def: ComponentDefinition): number => {
    if (!comp.kind.startsWith('battery-')) return 0;
    const r = Number({ ...def.defaultProps, ...(comp.props ?? {}) }.internalResistanceOhm ?? 0);
    return Number.isFinite(r) && r > 0 ? r : 0;
  };
  for (const { comp, def } of compMap.values()) if (batteryIr(comp, def) > 0) getNetIdx(`${comp.id}$ir`);

  // Traffic light module: one internal node per channel, between the series resistor and the LED anode.
  for (const { comp } of compMap.values()) {
    if (comp.kind !== 'traffic-light') continue;
    for (const ch of ['R', 'Y', 'G']) getNetIdx(`${comp.id}$${ch}`);
  }

  const numNodes = netRoots.length - 1; // excluding GND (node 0)

  // Floating circuit: no ground symbol, no board GND pin, no battery negative terminal.
  // Report a clear fault instead of leakage-anchored made-up voltages.
  if (groundRefCount === 0 && allEndpoints.size > 0) {
    faults.push({
      id: 'no-ground-reference',
      severity: 'critical',
      title: 'No ground reference',
      detail: 'Add a GND symbol or a board GND pin: without ground the voltages don\'t mean anything.',
      nodeIds: [],
    });
    return {
      nodeVoltages: {},
      pinStates: {},
      componentStates,
      faults,
      totalCurrentMa: 0,
      totalPowerMw: 0,
      sourceCurrentsMa: {},
    };
  }
  const regulatorList: Regulator[] = [];
  const timerList: Timer555[] = [];
  // 74HC00/04/08/32/86 (TI sheets): every gate is a source behind an output resistance, on an internal node `${id}$Y<k>`.
  // CD74HC4067 analog multiplexers: COMMON (pin SIG) joins the selected channel through RON while E is low. The selection (S0..S3, E levels) is held in gateState under `${id}:ms0..3` and `${id}:me`.
  const muxList: Array<{ id: string; nCom: number; nCh: number[]; nS: number[]; nE: number; nVcc: number; nGnd: number }> = [];
  const gateList: Array<{ id: string; key: string; type: string; nIn: number[]; nInt: number; nOut: number; nVcc: number; nGnd: number; srcLabel: string; srcK: number }> = [];
  // L298N full bridges (ST DS0218): each output is one half bridge that follows its IN pin while the channel ENABLE is high.
  const bridgeList: { id: string; chip: 'L298' | 'L293D'; nIn: number; nOut: number; nEn: number; nVs: number; nGnd: number; nLogic: number }[] = [];
  const hallDrive = new Map<string, number>();
  const pwmPeak = new Map<number, number>(); // net -> peak volts of the PWM pin on it (the node solve holds only the mean)
  const pwmNodes = new Set<number>(); // nets driven by a PWM pin with 0 < duty < 1 (duty 0 and 1 are plain levels and stay byte-identical)
  const pwmPinsAt = new Map<number, Array<{ key: string; duty: number }>>(); // every PWM pin per net: two pins on one net are two owners
  const voltageSources: Array<{
    nodePos: number;
    voltage: number;
    label: string;
    ownerId: string;
    isFiveVolt?: boolean;
    /** Battery with a user-set internal resistance: the pin node the source feeds through that resistor (the short-circuit check uses it). */
    pinNode?: number;
  }> = [];
  /** Analog component sources measured from a reference pin: V(nPos) - V(nRef) = volts. They bypass the ground-referenced short, contention and DC-ground logic. */
  const relSources: Array<{ nPos: number; nRef: number; volts: number; label: string; ownerId: string }> = [];
  /** Analog component drives that stamp as conductances: a source behind a series resistance, and a load resistor to a reference pin. */
  const analogSeries: Array<{ nPin: number; nRef: number; volts: number; ohms: number }> = [];
  const analogLoads: Array<{ nPin: number; nRef: number; ohms: number }> = [];
  /** Batteries with a user-supplied internal resistance: source on the internal node `${id}$ir`, resistor to the + pin node. */
  const batteryIrList: Array<{ id: string; nInt: number; nPin: number; ohms: number }> = [];

  // Board power pins & MCU driven outputs
  for (const { board, def } of boardMap.values()) {
    for (const pin of def.pins) {
      const nIdx = getNetIdx(pinEndpointKey(board.id, pin.id));
      if (pin.type === 'vcc') {
        const v =
          pin.id.includes('5V') || pin.id === 'VIN' || pin.id === 'VBUS'
            ? 5.0
            : pin.id.includes('3V3')
            ? 3.3
            : def.operatingVoltage;
        voltageSources.push({
          nodePos: nIdx,
          voltage: v,
          label: `${board.id}:${pin.id}`,
          ownerId: board.id,
          isFiveVolt: v >= 4.5,
        });
      } else if (pin.type !== 'gnd') {
        const drv = lookupPinDrive(mcuPinDrives, board.id, pin.id, pin.gpioNumber);
        if (drv) {
          if (drv.mode === 'output') {
            voltageSources.push({
              nodePos: nIdx,
              voltage: drv.digitalHigh ? def.operatingVoltage : 0,
              label: `${board.id}:${pin.id}`,
              ownerId: board.id,
              isFiveVolt: drv.digitalHigh && def.operatingVoltage >= 4.5,
            });
          } else if (drv.mode === 'pwm') {
            const duty = Math.max(0, Math.min(1, drv.pwmDuty));
            if (duty > 0 && duty < 1 && nIdx > 0) { pwmNodes.add(nIdx); pwmPeak.set(nIdx, Math.max(pwmPeak.get(nIdx) ?? 0, def.operatingVoltage)); (pwmPinsAt.get(nIdx) ?? pwmPinsAt.set(nIdx, []).get(nIdx)!).push({ key: `${board.id}:${pin.id}`, duty }); }
            voltageSources.push({
              nodePos: nIdx,
              voltage: options.pwmForce && duty > 0 && duty < 1 ? (options.pwmForce === 'on' ? def.operatingVoltage : 0) : def.operatingVoltage * duty,
              label: `${board.id}:${pin.id}`,
              ownerId: board.id,
            });
          } else if (drv.mode === 'dac' && drv.dacVoltage !== undefined) {
            voltageSources.push({
              nodePos: nIdx,
              voltage: drv.dacVoltage,
              label: `${board.id}:${pin.id}`,
              ownerId: board.id,
            });
          }
        }
      }
    }
  }

  // Standalone power sources, regulators, NE555, sensors
  for (const { comp, def } of compMap.values()) {
    const props = { ...def.defaultProps, ...(comp.props ?? {}) };
    if (def.behavior === 'power-vcc') {
      const pKey = comp.kind.startsWith('battery-') || comp.kind === 'bench-psu' ? 'A' : 'OUT';
      const v = Number(props.voltage ?? 5.0);
      const irOhms = batteryIr(comp, def);
      const nPin = getNetIdx(pinEndpointKey(comp.id, pKey));
      if (irOhms > 0) batteryIrList.push({ id: comp.id, nInt: getNetIdx(`${comp.id}$ir`), nPin, ohms: irOhms });
      voltageSources.push({
        nodePos: irOhms > 0 ? getNetIdx(`${comp.id}$ir`) : nPin,
        voltage: v,
        label: comp.id,
        ownerId: comp.id,
        isFiveVolt: v >= 4.5,
        pinNode: irOhms > 0 ? nPin : undefined,
      });
    } else if (def.behavior === 'regulator') {
      const inIdx = getNetIdx(pinEndpointKey(comp.id, 'IN'));
      if (inIdx !== 0) {
        // A real linear regulator needs a wired ground pin and cannot output more than Vin - dropout (ST L7805: 2 V typ at 1 A;
        // AMS1117: 1.1 V typ at 0.8 A). The set voltage and dropout come from the catalog props; the voltage is updated each iteration.
        // The LM317 has no GND pin: its reference is the 1.25 V between OUT and ADJ (TI SLVS044Z), solved as a floating branch row.
        const hasGndPin = def.pins.some((pin) => pin.id === 'GND');
        const grounded = true; // refined after the DC graph is built: a wire on the GND pin is not enough, it must reach ground
        const label = `${comp.id}:reg`;
        regulatorList.push({
          id: comp.id, label, nIn: inIdx, nGnd: hasGndPin ? getNetIdx(pinEndpointKey(comp.id, 'GND')) : 0, vSet: Number(props.outputVoltage ?? 3.3),
          dropout: Math.max(0, Number(props.dropoutV ?? 0)), grounded, hasGndPin, name: def.name,
          isAdj: def.pins.some((pin) => pin.id === 'ADJ'),
          nAdj: def.pins.some((pin) => pin.id === 'ADJ') ? getNetIdx(pinEndpointKey(comp.id, 'ADJ')) : 0, srcK: -1,
        });
        voltageSources.push({
          nodePos: getNetIdx(pinEndpointKey(comp.id, 'OUT')),
          voltage: Number(props.outputVoltage ?? 3.3),
          label,
          ownerId: comp.id,
        });
      }
    } else if (def.behavior === 'h-bridge') {
      const pk = (pin: string) => getNetIdx(pinEndpointKey(comp.id, pin));
      if (comp.kind === 'l293d') {
        // TI L293D pin functions: drivers 1 and 2 enabled by EN1 (1,2EN), drivers 3 and 4 by EN2 (3,4EN); VCC1 is the 5 V logic supply, VCC2 the motor supply.
        for (const [inP, outP, enP, gP] of [['IN1', 'OUT1', 'EN1', 'GND'], ['IN2', 'OUT2', 'EN1', 'GND'], ['IN3', 'OUT3', 'EN2', 'GND'], ['IN4', 'OUT4', 'EN2', 'GND']]) {
          bridgeList.push({ id: comp.id, chip: 'L293D', nIn: pk(inP), nOut: pk(outP), nEn: pk(enP), nVs: pk('VCC2'), nGnd: pk(gP), nLogic: pk('VCC1') });
        }
      } else {
        for (const [inP, outP, enP] of [['IN1', 'OUT1', 'ENA'], ['IN2', 'OUT2', 'ENA'], ['IN3', 'OUT3', 'ENB'], ['IN4', 'OUT4', 'ENB']]) {
          bridgeList.push({ id: comp.id, chip: 'L298', nIn: pk(inP), nOut: pk(outP), nEn: pk(enP), nVs: pk('V12'), nGnd: pk('GND'), nLogic: -1 });
        }
      }
    } else if (comp.kind === 'cd74hc4067') {
      const pin = (n: string) => getNetIdx(pinEndpointKey(comp.id, n));
      muxList.push({ id: comp.id, nCom: pin('SIG'), nCh: Array.from({ length: 16 }, (_, k) => pin(`I${k}`)), nS: [0, 1, 2, 3].map((b) => pin(`S${b}`)), nE: pin('E'), nVcc: pin('VCC'), nGnd: pin('GND') });
    } else if (def.behavior === 'logic-gate' && GATE_FN[String(props.gateType ?? '')]) {
      const type = String(props.gateType);
      for (let k = 1; k <= (type === 'NOT' ? 6 : 4); k++) {
        const nInt = getNetIdx(`${comp.id}$Y${k}`);
        const srcLabel = `${comp.id}:g${k}`;
        gateList.push({ id: comp.id, key: `${comp.id}:${k}`, type, nIn: type === 'NOT' ? [getNetIdx(pinEndpointKey(comp.id, `${k}A`))] : [getNetIdx(pinEndpointKey(comp.id, `${k}A`)), getNetIdx(pinEndpointKey(comp.id, `${k}B`))], nInt, nOut: getNetIdx(pinEndpointKey(comp.id, `${k}Y`)), nVcc: getNetIdx(pinEndpointKey(comp.id, 'VCC')), nGnd: getNetIdx(pinEndpointKey(comp.id, 'GND')), srcLabel, srcK: -1 });
        voltageSources.push({ nodePos: nInt, voltage: 0, label: srcLabel, ownerId: comp.id });
      }
    } else if (def.behavior === 'ne555' && comp.kind === 'ne555') {
      // Real 555 (TI xx555 functional block diagram): comparators on THRES (> CTRL) and TRIG (< CTRL / 2) set or reset an
      // output latch that drives OUT and turns the DISCH transistor on while the output is low.
      const pk = (pin: string) => getNetIdx(pinEndpointKey(comp.id, pin));
      timerList.push({ id: comp.id, label: `${comp.id}:OUT`, nVcc: pk('VCC'), nTrig: pk('TRIG'), nThres: pk('THRES'), nReset: pk('RESET'), nCtrl: pk('CTRL'), nDisch: pk('DISCH'), srcK: -1 });
      voltageSources.push({ nodePos: pk('OUT'), voltage: 0, label: `${comp.id}:OUT`, ownerId: comp.id });
    } else if (def.behavior === 'ne555') {
      const freq = Math.max(0.2, Number(props.frequencyHz ?? 2));
      const amp = Number(props.amplitudeV ?? (comp.kind === 'siggen-node' ? 3.3 : 5.0));
      const phase = (memory.simTimeSec * freq) % 1;
      let v = 0;
      if (props.waveform === 'sine') {
        v = amp * 0.5 * (1 + Math.sin(phase * Math.PI * 2));
      } else if (props.waveform === 'triangle') {
        v = amp * (phase < 0.5 ? phase * 2 : 2 - phase * 2);
      } else {
        v = phase < 0.5 ? amp : 0;
      }
      const outPin = comp.kind === 'siggen-node' ? 'OUT' : 'OUT';
      voltageSources.push({
        nodePos: getNetIdx(pinEndpointKey(comp.id, outPin)),
        voltage: v,
        label: comp.id,
        ownerId: comp.id,
      });
      componentStates[comp.id].outputVoltage = v;
    } else if (def.behavior === 'analog-sensor') {
      const sp = sensorPower(comp);
      const range = sp.range;
      const powered = sp.on;
      const vccV = sp.supply;
      if (range && !powered && !options.powerProbe) {
        faults.push({
          id: `sensor-unpowered-${comp.id}`,
          severity: 'warning',
          title: `${comp.label ?? comp.id}: ${sp.ok ? `supply ${sp.supply.toFixed(1)} V is outside ${range[0]} to ${range[1]} V` : 'the supply could not be checked (the power check did not converge)'}, so its outputs are off`,
          detail: `This sensor drives its output pins only when VCC to GND is inside ${range[0]} to ${range[1]} V. Outside that range the output pins float.`,
          nodeIds: [comp.id],
        });
      }
      // Outputs are referenced to the sensor's own GND pin (its level in the power probe), not to the global ground.
      const drive = (pin: string, voltage: number) => voltageSources.push({ nodePos: getNetIdx(pinEndpointKey(comp.id, pin)), voltage: voltage + sp.gnd, label: comp.id, ownerId: comp.id });
      if (!powered) {
        // Outputs float.
      } else if (comp.kind === 'lm35') {
        drive('OUT', Math.max(0, Math.min(1.5, Number(props.temperatureC ?? 25) * 0.01)));
      } else if (comp.kind === 'tmp36') {
        drive('OUT', Math.max(0, Math.min(2.0, 0.5 + Number(props.temperatureC ?? 25) * 0.01)));
      } else if (comp.kind === 'soil-moisture') {
        drive('AOUT', 3.0 - (Number(props.moisturePct ?? 45) / 100) * 1.8);
      } else if (comp.kind === 'mq2-gas' || comp.kind === 'mq135-air') {
        const ppm = Number(props.ppm ?? 120);
        drive('AO', Math.min(4.8, 0.4 + (ppm / 2000) * 4.0));
        drive('DO', ppm > 500 ? 3.3 : 0);
      } else if (comp.kind === 'pir-hcsr501') {
        drive('OUT', props.motion ? 3.3 : 0);
      } else if (comp.kind === 'ttp223-touch') {
        drive('SIG', props.touched ? vccV : 0); // CMOS output: the high level is VDD (TTP223-BA6 sheet)
      } else if (comp.kind === 'acs712') {
        // Allegro ACS712 x05B: VIOUT = 0.5 x VCC + 185 mV/A x (VCC / 5 V) x IP (ratiometric), kept between 0 V and VCC.
        const amps = Number(props.currentAmps ?? 0);
        drive('OUT', Math.max(0, Math.min(vccV, 0.5 * vccV + 0.185 * (vccV / 5) * amps)));
      } else if (comp.kind === 'rain-sensor') {
        const wet = Math.max(0, Math.min(100, Number(props.wetnessPct ?? 0)));
        drive('AO', 3.3 - 3.0 * (wet / 100));
        drive('DO', wet >= 50 ? 0 : 3.3);
      } else if (comp.kind === 'sound-sensor') {
        const db = Number(props.soundDb ?? 45);
        drive('AO', Math.max(0.2, Math.min(3.2, 0.2 + (3.0 * (db - 20)) / 90)));
        drive('DO', db >= 80 ? 3.3 : 0);
      } else if (comp.kind === 'tcrt5000') {
        drive('AO', props.onBlackLine ? 3.0 : 0.4);
        drive('DO', props.onBlackLine ? 3.3 : 0);
      } else if (comp.kind === 'hall-sensor') {
        hallDrive.set(comp.id, props.magnetPresent ? HALL_SAT_OHM : HALL_OFF_OHM);
      } else if (comp.kind === 'ir-obstacle' || comp.kind === 'reed-switch') {
        const active = Boolean(props.obstacle || props.triggered);
        drive(comp.kind === 'reed-switch' ? 'DO' : 'OUT', active ? 0 : 3.3);
      }
    }
  }

  // 74HC595 outputs: the engine decides each pin's logic level from the shift/storage registers (keys `${id}:QA`..`QH`, `QH*`);
  // the solver drives it as an ideal source at the part's own VCC (high) or 0 V (low). Output impedance is not modelled.
  const logicOutList: Array<{ label: string; nVcc: number; nGnd: number; high: boolean }> = [];
  // CD4017 (onsemi MC14017B): Q0..Q9 and Cout the same way, high at the part's VDD.
  const ENGINE_LOGIC: Record<string, { vcc: string; gnd: string; pins: string[] }> = {
    'ic-74hc595': { vcc: 'VCC', gnd: 'GND', pins: ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'QH*'] },
    'ir-receiver': { vcc: 'VCC', gnd: 'GND', pins: ['SIG'] },
    'mcp23017': { vcc: 'VDD', gnd: 'VSS', pins: ['A', 'B'].flatMap((x) => [0, 1, 2, 3, 4, 5, 6, 7].map((n) => `GP${x}${n}`)) },
    'ic-cd4017': { vcc: 'VDD', gnd: 'VSS', pins: ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'CO'] },
  };
  for (const { comp } of compMap.values()) {
    const spec = ENGINE_LOGIC[comp.kind];
    if (!spec) continue;
    const nVcc = getNetIdx(pinEndpointKey(comp.id, spec.vcc));
    const nGnd = getNetIdx(pinEndpointKey(comp.id, spec.gnd));
    for (const pin of spec.pins) {
      const drv = mcuPinDrives[`${comp.id}:${pin}`];
      if (!drv || drv.mode !== 'output') continue;
      const label = `${comp.id}:${pin}`;
      voltageSources.push({ nodePos: getNetIdx(pinEndpointKey(comp.id, pin)), voltage: drv.digitalHigh ? 5 : 0, label, ownerId: comp.id });
      logicOutList.push({ label, nVcc, nGnd, high: drv.digitalHigh });
    }
  }

  // MPU-6050 INT (keys `${id}:INT`): the engine decides the level from INT_PIN_CFG / INT_STATUS; an ideal source at the module's 3.3 V logic level (high) or 0 V (low). Released pins have no drive.
  for (const { comp, def } of compMap.values()) {
    if ((comp.kind !== 'mpu6050-gy521' && comp.kind !== 'mpu6050') || !def.pins.some((q) => q.id === 'INT')) continue;
    const drv = mcuPinDrives[`${comp.id}:INT`];
    if (!drv || drv.mode !== 'output') continue;
    voltageSources.push({ nodePos: getNetIdx(pinEndpointKey(comp.id, 'INT')), voltage: drv.digitalHigh ? 3.3 : 0, label: `${comp.id}:INT`, ownerId: comp.id });
  }

  // Analog component drives (modes 'dac' and 'load', keys `${id}:${pin}`): a part with a real analog output (DAC) or a switched load on a pin. Measured from the part's own reference pin.
  for (const { comp, def } of compMap.values()) {
    for (const pin of def.pins) {
      const drv = mcuPinDrives[`${comp.id}:${pin.id}`];
      if (!drv || (drv.mode !== 'dac' && drv.mode !== 'load')) continue;
      const nPin = getNetIdx(pinEndpointKey(comp.id, pin.id));
      if (drv.refPin !== undefined && !def.pins.some((q) => q.id === drv.refPin)) continue;
      const nRef = drv.refPin === undefined ? 0 : getNetIdx(pinEndpointKey(comp.id, drv.refPin));
      if (nPin === nRef) {
        // Both terminals on one net (the same pin, or pins wired together): no source or load can exist. An ideal source asked for a real voltage there is a wiring error: loud, like a source wired to ground.
        if (drv.mode === 'dac' && typeof drv.dacVoltage === 'number' && Math.abs(drv.dacVoltage) > 0.4 && Math.abs(drv.dacVoltage) <= ANALOG_DRIVE_MAX_V && !(typeof drv.seriesOhm === 'number' && drv.seriesOhm > 0 && Number.isFinite(drv.seriesOhm)))
          faults.push({ id: `short-ref-${comp.id}:${pin.id}`, severity: 'critical', title: `Short Circuit (${comp.id}:${pin.id})`, detail: `${comp.id}:${pin.id} is asked for ${drv.dacVoltage.toFixed(1)}V ${drv.refPin === undefined ? 'above ground' : `above ${drv.refPin}`}, but its wires join the two together.`, nodeIds: [comp.id] });
        continue;
      }
      if (drv.mode === 'load') {
        if (typeof drv.loadOhms === 'number' && drv.loadOhms > 0 && Number.isFinite(drv.loadOhms) && drv.refPin !== undefined) analogLoads.push({ nPin, nRef, ohms: drv.loadOhms });
      } else if (typeof drv.dacVoltage === 'number' && Math.abs(drv.dacVoltage) <= ANALOG_DRIVE_MAX_V) { // NaN fails the comparison too
        if (typeof drv.seriesOhm === 'number' && drv.seriesOhm > 0 && Number.isFinite(drv.seriesOhm)) analogSeries.push({ nPin, nRef, volts: drv.dacVoltage, ohms: Math.max(0.01, drv.seriesOhm) }); // same 0.01 ohm floor as stampResistor
        else relSources.push({ nPos: nPin, nRef, volts: drv.dacVoltage, label: `${comp.id}:${pin.id}`, ownerId: comp.id });
      }
    }
  }

  // PCF8574 (keys `${id}:P0`..`P7`): the part decides each pin from its latch. A latched 0 is an ideal 0 V source (sink); a latched 1 releases the pin to the weak pull-up stamped below.
  for (const { comp } of compMap.values()) {
    if (comp.kind !== 'pcf8574') continue;
    for (let i = 0; i < 8; i++) {
      const drv = mcuPinDrives[`${comp.id}:P${i}`];
      if (drv?.mode === 'output') voltageSources.push({ nodePos: getNetIdx(pinEndpointKey(comp.id, `P${i}`)), voltage: 0, label: `${comp.id}:P${i}`, ownerId: comp.id });
    }
  }

  // Detect direct short-circuits (voltage source connected directly to GND or two conflicting sources)
  const netSourceMap = new Map<number, { voltage: number; ownerId: string; label: string }>();
  for (const vs of voltageSources) {
    if ((vs.pinNode ?? vs.nodePos) === 0 && vs.voltage > 0.4) {
      faults.push({
        id: `short-gnd-${vs.label}`,
        severity: 'critical',
        title: `Short Circuit to GND (${vs.label})`,
        detail: `${vs.voltage.toFixed(1)}V source on ${vs.label} is wired directly to Ground (0V)!`,
        nodeIds: [vs.ownerId],
      });
      // An ideal source on ground is dropped from the matrix. A battery behind an internal resistance is not on ground: keep its row.
      if (vs.nodePos === 0) continue;
    }
    const existing = netSourceMap.get(vs.nodePos);
    if (existing && Math.abs(existing.voltage - vs.voltage) > 0.6) {
      faults.push({
        id: `bus-contention-${vs.nodePos}`,
        severity: 'critical',
        title: `Voltage Contention (${existing.voltage.toFixed(1)}V vs ${vs.voltage.toFixed(1)}V)`,
        detail: `${existing.label} and ${vs.label} are both driving the same wire to different voltages.`,
        nodeIds: [existing.ownerId, vs.ownerId],
      });
    } else {
      netSourceMap.set(vs.nodePos, vs);
    }
  }

  // True MNA voltage-source rows: each source gets a branch-current unknown (no fake series resistance).
  const sourceList = [...netSourceMap.entries()]
    .filter(([nIdx]) => nIdx > 0)
    .map(([nIdx, src]) => ({ nIdx, voltage: src.voltage, label: src.label, nRef: 0, rel: false }));
  // One row per distinct (+, reference) pair; a second source on the same pair with another voltage is a contradiction, reported once and dropped.
  const relSeen = new Map<string, { volts: number; label: string; ownerId: string }>();
  // Both terminals already held by fixed ideal supplies: the row would be redundant (singular) or contradictory. Check the difference once, report a contradiction, keep no row.
  // Sources whose level changes at run time (timers, gates, regulators, logic outputs) are not fixed and are not judged here (ledger: analog-drive-hook-limits).
  const dynamicLabels = new Set<string>([...timerList.map((x) => x.label), ...regulatorList.map((x) => x.label), ...logicOutList.map((x) => x.label)]);
  const fixedLevel = (n: number) => { if (n === 0) return 0; const s = netSourceMap.get(n); return s && !dynamicLabels.has(s.label) ? s.voltage : undefined; };
  for (const r of relSources) {
    const vp = fixedLevel(r.nPos), vr = fixedLevel(r.nRef);
    if (vp !== undefined && vr !== undefined) {
      if (Math.abs(vp - vr - r.volts) > 0.6) faults.push({ id: `bus-contention-rel-${r.label}`, severity: 'critical', title: `Voltage Contention (${r.label})`, detail: `${r.label} drives ${r.volts.toFixed(1)}V above its reference pin, but the wires hold the pins ${(vp - vr).toFixed(1)}V apart.`, nodeIds: [r.ownerId] });
      continue;
    }
    // One row per unordered pin pair, kept in the orientation of the lower node: a source that goes the other way round is the same constraint with its sign flipped.
    const flip = r.nPos > r.nRef;
    const key = flip ? `${r.nRef}|${r.nPos}` : `${r.nPos}|${r.nRef}`;
    const volts = flip ? -r.volts : r.volts;
    const prev = relSeen.get(key);
    if (prev) {
      if (Math.abs(prev.volts - volts) > 0.6) faults.push({ id: `bus-contention-rel-${key}`, severity: 'critical', title: `Voltage Contention (${prev.volts.toFixed(1)}V vs ${volts.toFixed(1)}V)`, detail: `${prev.label} and ${r.label} drive the same pin pair to different voltages.`, nodeIds: [prev.ownerId, r.ownerId] });
      continue;
    }
    relSeen.set(key, { volts, label: r.label, ownerId: r.ownerId });
    sourceList.push({ nIdx: r.nPos, voltage: r.volts, label: r.label, nRef: r.nRef, rel: true });
  }
  for (const t of timerList) t.srcK = sourceList.findIndex((x) => x.label === t.label);
  for (const g of gateList) g.srcK = sourceList.findIndex((x) => x.label === g.srcLabel);
  for (const r of regulatorList) r.srcK = sourceList.findIndex((x) => x.label === r.label);
  // matrixSize is declared after the device lists below (op-amps add branch rows).

  // Shockley junctions (diode, LED, zener): the I(V) curve is pinned through the catalog's
  // (reference current, forwardVoltage) point, so the prop dial stays meaningful, then solved
  // exactly. Diode n=1.8 at 5 mA, LED n=2 at 15 mA unless the instance overrides vfCurrentMa.
  // A bridge rectifier is four rectifier junctions: generic 1.0 V at 0.4 A per leg (the Diodes Inc MB10S sheet gives VF 0.93 V typ and 1.1 V max at 0.8 A per element).
  const junctionList: Junction[] = [];
  for (const { comp, def } of compMap.values()) {
    const isBar = comp.kind === 'led-bar-graph';
    const isLed = def.behavior === 'led' && !isBar;
    const isBridge = def.behavior === 'bridge-rectifier';
    const isRgb = def.behavior === 'rgb-led';
    if (!isLed && !isBar && !isBridge && !isRgb && def.behavior !== 'diode' && def.behavior !== 'zener' && def.behavior !== 'optocoupler') continue;
    const props = { ...def.defaultProps, ...(comp.props ?? {}) };
    // Optocoupler LED side (PC817 pins 1A/2K): Shockley like any junction (n 1.8 assumed), Vf 1.2 V typ at IF 20 mA (PC817X sheet; the previous 10 mA reference point was not a sheet condition).
    const vf = Number(props.forwardVoltage ?? (isLed || isBar ? 2.0 : def.behavior === 'optocoupler' ? 1.2 : isBridge ? 1.0 : 0.7));
    const nVt = (isLed || isBar || isRgb ? 2.0 : 1.8) * VT;
    const iRef = Number(props.vfCurrentMa ?? (isLed || isBar ? 15 : def.behavior === 'optocoupler' ? 20 : isBridge ? 400 : 5)) / 1000;
    // Floor 1e-60 (was 1e-24): a floor above iRef/exp(vf/nVt) bends the curve, so any LED over about 2.7 V (blue, white, UV) read about 2.67 V at 15 mA instead of its Vf.
    const isSat = Math.max(1e-60, iRef / (Math.exp(vf / nVt) - 1));
    const mkJunction = (id: string, aPin: string, kPin: string, vfOverride?: number): Junction => {
      const vfJ = vfOverride ?? vf;
      const isSatJ = vfOverride === undefined ? isSat : Math.max(1e-60, iRef / (Math.exp(vfJ / nVt) - 1));
      return {
      id,
      isLed: isLed || isBar || isRgb,
      isZener: def.behavior === 'zener',
      nA: getNetIdx(pinEndpointKey(comp.id, aPin)),
      nK: getNetIdx(pinEndpointKey(comp.id, kPin)),
      isSat: isSatJ,
      nVt,
      vcrit: nVt * Math.log(nVt / (Math.SQRT2 * isSatJ)),
      expMax: Math.max(80, vfJ / nVt + Math.log(1e8)),
      zenerVoltage: def.behavior === 'zener' ? Number(props.zenerVoltage ?? 5.1) : undefined,
      zenerRz: def.behavior === 'zener' ? Math.max(0.1, Number(props.zenerImpedanceOhm ?? 10)) : undefined,
      zenerKnee: def.behavior === 'zener' ? Math.max(0.1, Number(props.zenerVoltage ?? 5.1) - (Number(props.zenerTestMa ?? 0) / 1000) * Math.max(0.1, Number(props.zenerImpedanceOhm ?? 10))) : undefined,
      };
    };
    if (comp.kind === 'traffic-light') {
      // Three LED junctions, each from its internal node (after the series resistor) to GND.
      for (const ch of ['R', 'Y', 'G']) {
        const j = mkJunction(`${comp.id}:${ch}`, ch, 'GND', TRAFFIC_VF[ch]);
        j.nA = getNetIdx(`${comp.id}$${ch}`);
        junctionList.push(j);
      }
    } else if (isRgb) {
      // Three LED junctions (Young Sun YSL-R596CR3G4B5C-C10: VF at 20 mA red 2.0 V, green 3.2 V, blue 3.2 V typ). Common cathode: colour pin -> GND; common anode: VCC -> colour pin.
      const rgbCa = Boolean(props.commonAnode);
      for (const [ch, key, dflt] of [['R', 'vfR', 2.0], ['G', 'vfG', 3.2], ['B', 'vfB', 3.2]] as const) {
        junctionList.push(rgbCa ? mkJunction(`${comp.id}:${ch}`, 'VCC', ch, Number(props[key] ?? dflt)) : mkJunction(`${comp.id}:${ch}`, ch, 'GND', Number(props[key] ?? dflt)));
      }
    } else if (isBar) {
      // HDSP-4830: ten independent LEDs, anode A<i> and cathode K<i> (AV02-1798EN pinout).
      for (let n = 1; n <= 10; n++) junctionList.push(mkJunction(`${comp.id}:s${n}`, `A${n}`, `K${n}`));
    } else if (isBridge) {
      // Full-wave bridge: AC1->PLUS, AC2->PLUS sourcing; MINUS->AC1, MINUS->AC2 sinking.
      junctionList.push(
        mkJunction(`${comp.id}:ac1+`, 'AC1', 'PLUS'),
        mkJunction(`${comp.id}:ac2+`, 'AC2', 'PLUS'),
        mkJunction(`${comp.id}:-ac1`, 'MINUS', 'AC1'),
        mkJunction(`${comp.id}:-ac2`, 'MINUS', 'AC2'),
      );
    } else {
      junctionList.push(mkJunction(comp.id, 'A', 'K'));
    }
  }
  // MOSFET body diode (anode on the source for an N channel, on the drain for a P channel). Generic silicon junction, 0.7 V at 5 mA:
  // the forward drop is NOT a datasheet value. It makes a part wired backwards conduct instead of staying silently off.
  for (const { comp, def } of compMap.values()) {
    if (def.behavior !== 'mosfet-n' && def.behavior !== 'mosfet-p') continue;
    if (unmodelled.has(comp.id)) continue; // already reported as a pin mismatch
    const nVt = 1.8 * VT;
    const isSat = Math.max(1e-24, 0.005 / (Math.exp(0.7 / nVt) - 1));
    const pCh = def.behavior === 'mosfet-p';
    junctionList.push({
      id: `${comp.id}:body`,
      isLed: false,
      isZener: false,
      nA: getNetIdx(pinEndpointKey(comp.id, pCh ? 'D' : 'S')),
      nK: getNetIdx(pinEndpointKey(comp.id, pCh ? 'S' : 'D')),
      isSat,
      nVt,
      vcrit: nVt * Math.log(nVt / (Math.SQRT2 * isSat)),
    });
  }
  // ULN2003A output clamp diodes (OUT anode, COM cathode).
  for (const { comp } of compMap.values()) {
    if (comp.kind !== 'uln2003a' || unmodelled.has(comp.id)) continue;
    const nCom = getNetIdx(pinEndpointKey(comp.id, 'COM'));
    for (const k of ULN_CH) {
      const nOut = getNetIdx(pinEndpointKey(comp.id, `OUT${k}`));
      const nVtC = 2.0 * VT;
      const isSatC = Math.max(1e-60, ULN_CLAMP_IF / (Math.exp(ULN_CLAMP_VF / nVtC) - 1));
      junctionList.push({ id: `${comp.id}:d${k}`, isLed: false, isZener: false, nA: nOut, nK: nCom, isSat: isSatC, nVt: nVtC, vcrit: nVtC * Math.log(nVtC / (Math.SQRT2 * isSatC)) });
    }
  }
  const junctionById = new Map(junctionList.map((j) => [j.id, j]));
  const junctionsByComp = new Map<string, Junction[]>();
  for (const j of junctionList) {
    const compId = j.id.split(':')[0];
    const list = junctionsByComp.get(compId) ?? [];
    list.push(j);
    junctionsByComp.set(compId, list);
  }

  // PWM into LEDs. The main solve keeps the mean voltage on the pin (what a meter reads). An LED is not linear, so its current is the on/off average:
  // duty x I(pin at supply) + (1 - duty) x I(pin at 0 V), from two probe solves with every PWM pin forced on, then off.
  // A PWM pin owns an LED when the pin reaches the LED's anode or cathode net through wires and resistors only; the search stops at ground, at any other
  // fixed-source net, and at every other part (LED, capacitor, inductor, transistor or IC pin). Two or more PWM pins on one LED: no attribution, mean-voltage
  // result plus a warning, because their phases are unknown.
  const pwmLed = new Map<string, number>(); // junction id -> duty
  const pwmOnMa: Record<string, number> = {};
  const pwmOffMa: Record<string, number> = {};
  if (pwmNodes.size > 0 && !options.dcOp && !options.powerProbe) {
    const barrier = new Set<number>([0]);
    for (const k of netSourceMap.keys()) if (!pwmNodes.has(k)) barrier.add(k);
    const adj = new Map<number, number[]>();
    for (const { comp, def } of compMap.values()) {
      if (def.behavior !== 'resistor') continue;
      const a = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const b = getNetIdx(pinEndpointKey(comp.id, 'B'));
      if (a === b) continue;
      (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
      (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
    }
    const owners = new Map<string, Set<string>>();
    for (const start of pwmNodes) {
      const seen = new Set<number>([start]);
      const queue = [start];
      while (queue.length) {
        const n = queue.pop()!;
        for (const m of adj.get(n) ?? []) if (!seen.has(m) && !barrier.has(m)) { seen.add(m); queue.push(m); } // a PWM net reached through a resistor joins the cluster, so every LED there ends up with two owners
      }
      for (const j of junctionList) {
        if (!j.isLed) continue;
        if (seen.has(j.nA) || seen.has(j.nK)) { const set = owners.get(j.id) ?? owners.set(j.id, new Set()).get(j.id)!; for (const p of pwmPinsAt.get(start) ?? []) set.add(p.key); }
      }
    }
    // Coupling: forcing every PWM pin together is only right when no other PWM pin can change the LED's circuit. Walk wider than the owner search:
    // through every part except LEDs (their junctions are the thing being averaged) and the board, and stop only at ground and fixed-source nets.
    // An LED whose circuit is also reached by a PWM pin other than its owner keeps the mean-voltage solve and gets a warning.
    const wide = new Map<number, number[]>();
    const ledParts = new Set(junctionList.filter((j) => j.isLed).map((j) => j.id.split(':')[0]));
    for (const { comp, def } of compMap.values()) {
      if (ledParts.has(comp.id)) continue;
      const nets = [...new Set(def.pins.map((q) => getNetIdx(pinEndpointKey(comp.id, q.id))))].filter((n) => n > 0 && !barrier.has(n));
      for (const a of nets) for (const b of nets) if (a !== b) (wide.get(a) ?? wide.set(a, []).get(a)!).push(b);
    }
    const reach = new Map<number, Set<number>>();
    for (const start of pwmNodes) {
      const seen = new Set<number>([start]);
      const queue = [start];
      while (queue.length) { const n = queue.pop()!; for (const m of wide.get(n) ?? []) if (!seen.has(m)) { seen.add(m); queue.push(m); } }
      reach.set(start, seen);
    }
    const coupledWarned = new Set<string>();
    for (const [jid, pins] of [...owners]) {
      if (pins.size !== 1) continue;
      const j = junctionList.find((x) => x.id === jid)!;
      const mine = [...pins][0];
      let coupled = false;
      for (const [start, seen] of reach) {
        if (!seen.has(j.nA) && !seen.has(j.nK)) continue;
        if ((pwmPinsAt.get(start) ?? []).some((q) => q.key !== mine)) coupled = true;
      }
      if (!coupled) continue;
      owners.delete(jid);
      const cid = jid.split(':')[0];
      if (coupledWarned.has(cid)) continue;
      coupledWarned.add(cid);
      faults.push({
        id: `pwm-coupled-${cid}`,
        severity: 'warning',
        title: `${cid}: another PWM pin also reaches this LED`,
        detail: 'A PWM pin drives this LED, and another PWM pin reaches its circuit through an IC, transistor or other part. Their phase is not known, so the on/off average is not computed and the LED current is solved from the mean pin voltages (a dim LED may show as dark, a gated one may be wrong).',
        nodeIds: [cid],
      });
    }
    const warned = new Set<string>();
    for (const [jid, pins] of owners) {
      if (pins.size === 1) pwmLed.set(jid, [...pwmPinsAt.values()].flat().find((p) => p.key === [...pins][0])!.duty);
      else if (!warned.has(jid.split(':')[0])) {
        const cid = jid.split(':')[0];
        warned.add(cid);
        faults.push({
          id: `pwm-shared-path-${cid}`,
          severity: 'warning',
          title: `${cid}: two PWM pins reach this LED`,
          detail: 'Two or more PWM pins drive this LED through resistors, and their phase is not known, so the LED current is solved from the mean pin voltages (a dim LED may show as dark).',
          nodeIds: [cid],
        });
      }
    }
    if (pwmLed.size > 0) {
      const given = gatedSensors.length > 0 ? sensorDecisions() : undefined;
      const on = runProbe({ pwmForce: 'on', sensorPowered: given });
      const off = runProbe({ pwmForce: 'off', sensorPowered: given });
      // A probe that did not converge is not a result: its currents are not used, the LEDs keep the mean-voltage solve, and a warning says so.
      const bad = (t: CircuitTelemetry) => t.faults.some((f) => f.id === 'non-convergence');
      if (bad(on) || bad(off)) {
        for (const cid of new Set([...pwmLed.keys()].map((k) => k.split(':')[0]))) {
          faults.push({ id: `pwm-probe-failed-${cid}`, severity: 'warning', title: `${cid}: PWM average not solved`, detail: 'The on or off state of the PWM drive did not converge, so this LED shows the mean-voltage result (a dim LED may show as dark).', nodeIds: [cid] });
        }
      } else {
        for (const jid of pwmLed.keys()) {
          pwmOnMa[jid] = on.junctionMa?.[jid] ?? NaN;
          pwmOffMa[jid] = off.junctionMa?.[jid] ?? NaN;
        }
      }
    }
  }
  /** LED current: the on/off average for a PWM-owned junction (when both probes converged), else the solved current. peak is the larger of the pin-high and pin-low currents (an active-low LED conducts while the pin is low), which the overcurrent warning judges. */
  const ledCurrent = (jid: string, solved: number): { avg: number; peak: number } => {
    const d = pwmLed.get(jid);
    const hi = pwmOnMa[jid];
    const lo = pwmOffMa[jid];
    if (d === undefined || !Number.isFinite(hi) || !Number.isFinite(lo)) return { avg: solved, peak: solved };
    return { avg: d * hi + (1 - d) * lo, peak: Math.max(hi, lo) };
  };

  // Ebers-Moll (transport form) NPNs: two junctions + transport current, beta from the part props.
  const bjtList: Bjt[] = [];
  const mosfetList: Mosfet[] = [];
  const opampList: OpAmp[] = [];
  for (const { comp } of compMap.values()) {
    if (comp.kind !== 'uln2003a' || unmodelled.has(comp.id)) continue;
    const nE = getNetIdx(pinEndpointKey(comp.id, 'GND'));
    for (const k of ULN_CH) {
      const nOut = getNetIdx(pinEndpointKey(comp.id, `OUT${k}`));
      const nB = getNetIdx(`${comp.id}$b${k}`);
      const nM = getNetIdx(`${comp.id}$m${k}`);
      bjtList.push({ id: `${comp.id}$q1_${k}`, nB, nC: nOut, nE: nM, sign: 1, isSat: ULN_Q1.isSat, bf: ULN_Q1.bf, br: 1, vcrit: VT * Math.log(VT / (Math.SQRT2 * ULN_Q1.isSat)) });
      bjtList.push({ id: `${comp.id}$q2_${k}`, nB: nM, nC: nOut, nE, sign: 1, isSat: ULN_Q2.isSat, bf: ULN_Q2.bf, br: 1, vcrit: VT * Math.log(VT / (Math.SQRT2 * ULN_Q2.isSat)) });
    }
  }
  for (const { comp, def } of compMap.values()) {
    if (unmodelled.has(comp.id)) continue;
    const props = { ...def.defaultProps, ...(comp.props ?? {}) };
    if (def.behavior === 'transistor-npn' || def.behavior === 'transistor-pnp') {
      const isSat = Math.max(1e-18, Number(props.is ?? 1e-14));
      bjtList.push({
        id: comp.id,
        nB: getNetIdx(pinEndpointKey(comp.id, 'B')),
        nC: getNetIdx(pinEndpointKey(comp.id, 'C')),
        nE: getNetIdx(pinEndpointKey(comp.id, 'E')),
        sign: def.behavior === 'transistor-pnp' ? -1 : 1,
        isSat,
        bf: Math.max(1, Number(props.beta ?? 150)),
        br: 1,
        vcrit: VT * Math.log(VT / (Math.SQRT2 * isSat)),
      });
    } else if (def.behavior === 'mosfet-n' || def.behavior === 'mosfet-p') {
      const vth = Math.max(0.2, Number(props.vth ?? 1.5));
      const rdsOn = Number(props.rdsOn ?? 0);
      // Level-1 transconductance: derived from catalog rdsOn (measured at Vgs = rdsOnVgs, 5 V unless the part says otherwise) when present.
      const vgsRef = Number(props.rdsOnVgs ?? 5);
      const kp = Number(props.kp ?? (rdsOn > 0 ? 1 / (rdsOn * Math.max(0.5, vgsRef - vth)) : 0.05));
      mosfetList.push({
        id: comp.id,
        nG: getNetIdx(pinEndpointKey(comp.id, 'G')),
        nD: getNetIdx(pinEndpointKey(comp.id, 'D')),
        nS: getNetIdx(pinEndpointKey(comp.id, 'S')),
        vth,
        kp,
        p: def.behavior === 'mosfet-p',
      });
    } else if (def.behavior === 'level-shifter') {
      // SparkFun BOB-12009 topology (4x BSS138 + 10k pull-ups, schematic V13): gate to LV, source to LVx, drain to HVx.
      // BSS138 sheet (Fairchild, linked by SparkFun): Vgs(th) 0.8 / 1.3 typ / 1.5 V at 1 mA; Rds(on) 6.0 ohm MAX at Vgs=4.5 V, 1.0 ohm typ (3.5 ohm max is the 10 V row).
      // The model uses the 4.5 V maximum, a conservative stated choice.
      const vth = 1.3;
      const kp = 1 / (6.0 * Math.max(0.5, 4.5 - vth));
      const nLV = getNetIdx(pinEndpointKey(comp.id, 'LV'));
      for (const ch of [1, 2, 3, 4]) {
        mosfetList.push({
          id: `${comp.id}$ch${ch}`,
          nG: nLV,
          nD: getNetIdx(pinEndpointKey(comp.id, `HV${ch}`)),
          nS: getNetIdx(pinEndpointKey(comp.id, `LV${ch}`)),
          vth,
          kp,
        });
      }
    } else if (def.behavior === 'opamp') {
      const [pP, pM, pO, pV, pN] = opampPinNames(def);
      // The model has a 0 V low rail (single supply). A part with a V- pin that is not on ground would be simulated wrongly: say so.
      if (pN && getNetIdx(pinEndpointKey(comp.id, pN)) !== 0) {
        faults.push({
          id: `opamp-split-supply-${comp.id}`,
          severity: 'warning',
          title: `${def.name}: ${pN} is not on ground`,
          detail: `The simulator models this op-amp on a single supply with ${pN} at 0 V. A negative or split supply is not modelled, so its output swing will be wrong.`,
          nodeIds: [comp.id],
        });
      }
      opampList.push({
        id: comp.id,
        compId: comp.id,
        nP: getNetIdx(pinEndpointKey(comp.id, pP)),
        nM: getNetIdx(pinEndpointKey(comp.id, pM)),
        nOut: getNetIdx(pinEndpointKey(comp.id, pO)),
        nVcc: getNetIdx(pinEndpointKey(comp.id, pV)),
        vos: noiseKick(project.simulation?.noise, comp.id),
        openCollector: props.openCollector === true,
      });
      // Second channel of the dual parts (LM358, LM393 layout: IN2+, IN2-, OUT2 share the VCC pin).
      if (def.pins.some((p) => p.id === 'OUT2')) {
        opampList.push({
          id: `${comp.id}:2`,
          compId: comp.id,
          nP: getNetIdx(pinEndpointKey(comp.id, 'IN2+')),
          nM: getNetIdx(pinEndpointKey(comp.id, 'IN2-')),
          nOut: getNetIdx(pinEndpointKey(comp.id, 'OUT2')),
          nVcc: getNetIdx(pinEndpointKey(comp.id, pV)),
          vos: noiseKick(project.simulation?.noise, `${comp.id}:2`),
          openCollector: props.openCollector === true,
        });
      }
    }
  }
  // Per-subnet floating detection (item F, real-world semantics): a net with no DC
  // path to ground has undefined voltages in reality (SPICE: "no DC path to ground").
  // Conservative by design: capacitors are DC-open, known devices conduct, and any
  // UNKNOWN device kind or kernel exempts its nets entirely, so this never false-faults.
  const dcUf = new UnionFind();
  const DC_GND = '__DC_GND__';
  const dcKey = (n: number) => `dc:${n}`;
  const dcSafeNodes = new Set<number>();
  {
    const u = (a: number, b: number) => {
      if (a > 0 && b > 0) dcUf.union(dcKey(a), dcKey(b));
      else if (a === 0 && b > 0) gnd(b); // device wired straight to the ground net
      else if (b === 0 && a > 0) gnd(a);
    };
    const gnd = (a: number) => {
      if (a > 0) dcUf.union(dcKey(a), DC_GND);
    };
    const safe = (a: number) => {
      if (a > 0) dcSafeNodes.add(a);
    };
    // One-terminal sources and op-amp outputs are ground-referenced by construction.
    // A regulator's own OUT is not a ground reference for its GND pin; it is added below once its GND is shown to reach ground.
    for (const src of voltageSources) if (!src.label.endsWith(':reg')) gnd(src.nodePos);
    for (const r of relSources) u(r.nPos, r.nRef);
    for (const l of analogLoads) u(l.nPin, l.nRef);
    for (const s of analogSeries) u(s.nPin, s.nRef);
    for (const o of opampList) gnd(o.nOut);
    // Board pins: drive state is runtime-dependent, so exempt them (never a false fault).
    for (const { board, def } of boardMap.values()) {
      for (const p of def.pins) safe(getNetIdx(pinEndpointKey(board.id, p.id)));
    }
    for (const { comp, def } of compMap.values()) {
      const pin = (p: string) => getNetIdx(pinEndpointKey(comp.id, p));
      const sdkSpec = sdkModels.get(comp.id);
      if (batteryIrList.some((b) => b.id === comp.id)) u(pin('A'), getNetIdx(`${comp.id}$ir`));
      if (sdkSpec) {
        const topo = sdkDcTopology(sdkSpec, comp.kind);
        const resolve = (d: { pin?: string; internal?: string }) => (d.pin ? pin(d.pin) : getNetIdx(`${comp.id}$${d.internal}`));
        for (const group of topo.conducts) for (let i = 1; i < group.length; i++) u(resolve(group[0]), resolve(group[i]));
        for (const d of topo.safe) safe(resolve(d));
        continue;
      }
      if (comp.kind === 'uln2003a') {
        for (const k of ULN_CH) { u(pin(`IN${k}`), pin('GND')); u(pin(`OUT${k}`), pin('GND')); u(pin(`OUT${k}`), pin('COM')); }
        continue;
      }
      switch (def.behavior) {
        case 'resistor':
        case 'inductor':
        case 'buzzer':
        case 'dc-motor':
        case 'vibration-motor':
          if (comp.kind === 'buzzer-passive') break; // a piezo disc is DC-open, like a capacitor
          u(pin('A'), pin('B'));
          break;
        case 'joystick':
          u(pin('VCC'), pin('VRX')); u(pin('VRX'), pin('GND'));
          u(pin('VCC'), pin('VRY')); u(pin('VRY'), pin('GND'));
          break;
        case 'potentiometer':
          u(pin('VCC'), pin('SIG'));
          u(pin('SIG'), pin('GND'));
          break;
        case 'led':
        case 'diode':
        case 'zener':
          if (comp.kind === 'led-bar-graph') {
            // A bar usually drives fewer than ten segments: an unused segment is a normal state, never a floating-subcircuit fault.
            for (let n = 1; n <= 10; n++) {
              u(pin(`A${n}`), pin(`K${n}`));
              safe(pin(`A${n}`));
              safe(pin(`K${n}`));
            }
            break;
          }
          if (comp.kind === 'traffic-light') {
            for (const ch of ['R', 'Y', 'G']) { const nInt = getNetIdx(`${comp.id}$${ch}`); u(pin(ch), nInt); u(nInt, pin('GND')); }
            break;
          }
          u(pin('A'), pin('K'));
          break;
        case 'rgb-led':
          for (const ch of ['R', 'G', 'B']) u(pin(ch), pin(comp.props?.commonAnode ?? def.defaultProps?.commonAnode ? 'VCC' : 'GND'));
          break;
        case 'bridge-rectifier':
          u(pin('AC1'), pin('PLUS'));
          u(pin('AC2'), pin('PLUS'));
          u(pin('MINUS'), pin('AC1'));
          u(pin('MINUS'), pin('AC2'));
          break;
        case 'optocoupler':
          u(pin('A'), pin('K'));
          u(pin('C'), pin('E'));
          break;
        case 'transistor-npn':
        case 'transistor-pnp':
          u(pin('B'), pin('C'));
          u(pin('C'), pin('E'));
          break;
        case 'mosfet-n':
        case 'mosfet-p':
          u(pin('D'), pin('S')); // gate is insulated: no DC path
          break;
        case 'logic-gate':
          if (GATE_FN[String(comp.props?.gateType ?? def.defaultProps?.gateType ?? '')]) {
            const n = String(comp.props?.gateType ?? def.defaultProps?.gateType) === 'NOT' ? 6 : 4;
            for (let k = 1; k <= n; k++) { u(pin(`${k}Y`), pin('GND')); safe(pin(`${k}A`)); if (n === 4) safe(pin(`${k}B`)); }
          }
          break;
        case 'level-shifter':
          for (const ch of [1, 2, 3, 4]) { u(pin(`LV${ch}`), pin('LV')); u(pin(`HV${ch}`), pin('HV')); } // 10k pull-ups
          break;
        case 'h-bridge':
          if (comp.kind === 'l293d') {
            for (const o of ['OUT1', 'OUT2']) { u(pin(o), pin('VCC2')); u(pin(o), pin('GND')); }
            for (const o of ['OUT3', 'OUT4']) { u(pin(o), pin('VCC2')); u(pin(o), pin('GND')); }
            for (const i of ['IN1', 'IN2', 'IN3', 'IN4', 'EN1', 'EN2', 'VCC1']) safe(pin(i));
            break;
          }
          for (const o of ['OUT1', 'OUT2', 'OUT3', 'OUT4']) { u(pin(o), pin('V12')); u(pin(o), pin('GND')); } // either leg can conduct
          for (const i of ['IN1', 'IN2', 'IN3', 'IN4', 'ENA', 'ENB', 'V5']) safe(pin(i)); // logic inputs: never a false floating fault
          break;
        case 'relay':
          u(pin('COM'), pin('NC'));
          u(pin('COM'), pin('NO'));
          break;
        case 'capacitor':
        case 'power-gnd':
          break; // DC-open, or already node 0
        case 'none':
          // Instruments (probe, multimeter, scope pod) are ideal voltmeters: no DC path and no exemption, so a lead on a net with no other path to ground is reported floating (and read as open).
          if (comp.kind === 'voltage-probe' || comp.kind === 'multimeter-node' || comp.kind === 'oscilloscope-probe') break;
          for (const p of def.pins) safe(pin(p.id));
          break;
        case 'regulator':
          safe(pin('IN'));
          safe(pin('OUT'));
          safe(pin('ADJ'));
          break; // GND is deliberately not exempt: it is checked below
        default:
          for (const p of def.pins) safe(pin(p.id));
      }
    }
  }
  // Regulator GND must have a real DC path to ground (a wire to a dangling part is not one). A GND net that touches an unmodelled
  // device is exempt (never a false fault). Only then does the regulator's OUT count as ground-referenced.
  // Pass 1: decide every regulator from the same unchanged connectivity snapshot, so the answer does not depend on part order.
  for (const r of regulatorList) {
    if (r.hasGndPin) r.grounded = r.nGnd === 0 || dcSafeNodes.has(r.nGnd) || dcUf.find(dcKey(r.nGnd)) === dcUf.find(DC_GND);
  }
  // Pass 2: report, and only now touch the sets. The GND-net exemption below only silences a duplicate floating-subnet warning;
  // it is never read as evidence that a node is grounded.
  for (const r of regulatorList) {
    if (r.hasGndPin && !r.grounded) {
      faults.push({
        id: `regulator-no-ground-${r.id}`,
        severity: 'critical',
        title: `${r.name}: GND pin has no path to ground`,
        detail: 'A linear regulator needs its ground pin connected to the circuit ground. A wire to a part whose other end is open does not count. The output is off (0 V) here.',
        nodeIds: [r.id],
      });
    }
    if (r.hasGndPin && r.nGnd > 0) dcSafeNodes.add(r.nGnd);
    const k = voltageSources.find((x) => x.label === r.label);
    if (k && k.nodePos > 0 && r.grounded) dcUf.union(dcKey(k.nodePos), DC_GND);
  }
  const instrumentIds = new Set([...compMap.values()].filter(({ comp }) => comp.kind === 'voltage-probe' || comp.kind === 'multimeter-node' || comp.kind === 'oscilloscope-probe').map(({ comp }) => comp.id));
  const floatingNodes = new Set<number>();
  for (let n = 1; n <= numNodes; n++) {
    if (dcSafeNodes.has(n)) continue;
    if (dcUf.find(dcKey(n)) !== dcUf.find(DC_GND)) floatingNodes.add(n);
  }
  if (floatingNodes.size > 0) {
    const affected = new Set<string>();
    for (const ep of allEndpoints) {
      const owner = ep.split(':')[0];
      if (instrumentIds.has(owner)) continue; // an open instrument lead reads as open; it is not a circuit fault
      if (floatingNodes.has(getNetIdx(ep))) affected.add(owner);
    }
    if (affected.size > 0) faults.push({
      id: 'floating-subnet',
      severity: 'warning',
      title: 'Floating subcircuit',
      detail: `Part of the circuit has no DC path to ground (a capacitor blocks DC), so those voltages don't mean anything. Affected: ${[...affected].sort().join(', ')}.`,
      nodeIds: [...affected].sort(),
    });
  }

  const matrixSize = numNodes + sourceList.length + opampList.length;
  const bjtById = new Map(bjtList.map((b) => [b.id, b]));
  const mosfetById = new Map(mosfetList.map((m) => [m.id, m]));

  // Newton-Raphson: linearize each junction at its current guess (companion conductance +
  // equivalent current), solve, check node-voltage and junction deltas against SPICE tolerances.
  const maxIterations = options.maxIterations ?? SPICE_TOLERANCES.maxIterations;
  const diodeGuess = new Map<string, number>();
  for (const j of junctionList) diodeGuess.set(j.id, memory.diodeVoltages[j.id] ?? 0);
  for (const b of bjtList) {
    diodeGuess.set(`${b.id}:be`, memory.diodeVoltages[`${b.id}:be`] ?? 0);
    diodeGuess.set(`${b.id}:bc`, memory.diodeVoltages[`${b.id}:bc`] ?? 0);
  }
  const opampState = new Map<string, 'linear' | 'high' | 'low'>();
  if (!options.dcOp && memory.opampRails) for (const o of opampList) { const r = memory.opampRails[o.id]; if (r) opampState.set(o.id, r); }
  const gateState = new Map<string, boolean>();
  if (!options.dcOp && memory.gateOut) for (const g of gateList) if (memory.gateOut[g.key] !== undefined) gateState.set(g.key, memory.gateOut[g.key]);
  const muxKeys = (id: string): string[] => [`${id}:ms0`, `${id}:ms1`, `${id}:ms2`, `${id}:ms3`, `${id}:me`];
  if (!options.dcOp && memory.gateOut) for (const m of muxList) for (const k of muxKeys(m.id)) if (memory.gateOut[k] !== undefined) gateState.set(k, memory.gateOut[k]);
  const timerState = new Map<string, boolean>();
  if (!options.dcOp && memory.timerOut) for (const t of timerList) if (memory.timerOut[t.id] !== undefined) timerState.set(t.id, memory.timerOut[t.id]);
  let converged = false;
  let nodeV = new Array<number>(numNodes + 1).fill(0);
  const bridgeOn = (b: { chip: 'L298' | 'L293D'; nEn: number; nVs: number; nGnd: number; nLogic: number }) => nodeV[b.nEn] - nodeV[b.nGnd] > L298_VTH && nodeV[b.nVs] - nodeV[b.nGnd] >= BRIDGE_SPEC[b.chip].vsMin && (b.nLogic < 0 || nodeV[b.nLogic] - nodeV[b.nGnd] >= 4.5);
  let branchCurrents = new Array<number>(sourceList.length).fill(0);
  // One Newton solve of step h: stamps the frame's components with h, iterates to
  // SPICE tolerances, then advances trapezoidal reactive state for the accepted step.
  const solveOneStep = (stepH: number): boolean => {
    // Junction conduction state at step entry (the last accepted solution). A flip during
    // this step means a stiff nonlinear element switched, and trapezoidal integration rings
    // through it (a diode's history current pushes a capacitor above its source). Discard
    // the trap step and re-solve it as backward Euler, which is L-stable and cannot ring.
    const entryJunctionV = new Map(diodeGuess);
    const entryOpampState = new Map(opampState);
    // Op-amps that just left a rail for 'linear' (id -> the rail they left); see the stability probe below.
    const leftRail = new Map<string, 'high' | 'low'>();
    // Op-amps with no remembered state (first frame / operating point) get the same probe.
    const fresh = new Set<string>(opampList.filter((o) => !entryOpampState.has(o.id) && !(memory.opampRails && memory.opampRails[o.id])).map((o) => o.id));
    let forceBE = false;
    for (let beRetry = 0; beRetry < 2; beRetry++) {
    let stepConverged = false;
    for (let iter = 0; iter < maxIterations; iter++) {
    const G: number[][] = Array.from({ length: matrixSize }, () => new Array<number>(matrixSize).fill(0));
    const I: number[] = new Array<number>(matrixSize).fill(0);

    const stampResistor = (n1: number, n2: number, rOhms: number) => {
      const g = 1 / Math.max(0.01, rOhms);
      if (n1 > 0) G[n1 - 1][n1 - 1] += g;
      if (n2 > 0) G[n2 - 1][n2 - 1] += g;
      if (n1 > 0 && n2 > 0) {
        G[n1 - 1][n2 - 1] -= g;
        G[n2 - 1][n1 - 1] -= g;
      }
    };

    const stampG = (n1: number, n2: number, g: number) => {
      if (n1 > 0) G[n1 - 1][n1 - 1] += g;
      if (n2 > 0) G[n2 - 1][n2 - 1] += g;
      if (n1 > 0 && n2 > 0) {
        G[n1 - 1][n2 - 1] -= g;
        G[n2 - 1][n1 - 1] -= g;
      }
    };

    const stampCurrentSource = (nPos: number, nNeg: number, amps: number) => {
      if (nPos > 0) I[nPos - 1] += amps;
      if (nNeg > 0) I[nNeg - 1] -= amps;
    };

    // Ebers-Moll companion model at the pnjlim-limited junction guesses.
    // s-directed: for PNP the junction voltages are veb/vcb and terminal currents flip.
    const stampBjt = (b: Bjt) => {
      const sgn = b.sign;
      const vbe = diodeGuess.get(`${b.id}:be`) ?? 0;
      const vbc = diodeGuess.get(`${b.id}:bc`) ?? 0;
      const evbe = Math.exp(Math.min(vbe / VT, 80));
      const evbc = Math.exp(Math.min(vbc / VT, 80));
      const icc = b.isSat * (evbe - 1);
      const ice = b.isSat * (evbc - 1);
      const gmf = (b.isSat * evbe) / VT;
      const gmr = (b.isSat * evbc) / VT;
      const gbe = Math.max(1e-12, gmf / b.bf);
      stampG(b.nB, b.nE, gbe);
      stampCurrentSource(b.nE, b.nB, sgn * (icc / b.bf - gbe * vbe));
      const gbc = Math.max(1e-12, gmr / b.br);
      stampG(b.nB, b.nC, gbc);
      stampCurrentSource(b.nC, b.nB, sgn * (ice / b.br - gbc * vbc));
      // Transport current C->E: icc - ice*(1+1/br); linearized into two VCCS + a constant.
      const gmrP = gmr * (1 + 1 / b.br);
      const iceFull = ice * (1 + 1 / b.br);
      if (b.nC > 0) {
        if (b.nB > 0) G[b.nC - 1][b.nB - 1] += gmf;
        if (b.nE > 0) G[b.nC - 1][b.nE - 1] -= gmf;
        G[b.nC - 1][b.nC - 1] += gmrP;
        if (b.nB > 0) G[b.nC - 1][b.nB - 1] -= gmrP;
      }
      if (b.nE > 0) {
        if (b.nB > 0) G[b.nE - 1][b.nB - 1] -= gmf;
        G[b.nE - 1][b.nE - 1] += gmf;
        if (b.nC > 0) G[b.nE - 1][b.nC - 1] -= gmrP;
        if (b.nB > 0) G[b.nE - 1][b.nB - 1] += gmrP;
      }
      stampCurrentSource(b.nE, b.nC, sgn * (icc - iceFull - gmf * vbe + gmrP * vbc));
    };

    // Tiny leakage to GND ensures every floating node has a well-conditioned matrix
    for (let n = 1; n <= numNodes; n++) {
      G[n - 1][n - 1] += 1e-9;
    }

    // 555 timers: output level follows the latch (ideal, up to VCC), CTRL sits on the internal 5k divider (2/3 VCC open),
    // DISCH is the discharge transistor to ground while the output is low (0.15 V at 8 mA, TI table: about 19 ohm).
    for (const t of timerList) {
      const high = timerState.get(t.id) === true;
      if (t.srcK >= 0) sourceList[t.srcK].voltage = high ? Math.max(0, nodeV[t.nVcc] || 0) : 0;
      if (t.nCtrl > 0 && t.nVcc > 0) {
        stampResistor(t.nCtrl, t.nVcc, 5000);
        stampResistor(t.nCtrl, 0, 10000);
      }
      if (!high && t.nDisch > 0) stampResistor(t.nDisch, 0, 19);
    }
    // 74HC gates: the output source follows the gate level (relative to the part's own GND); R_OUT_74HC joins it to the pin. Under 2 V supply the output is released.
    for (const g of gateList) {
      const supply = (nodeV[g.nVcc] || 0) - (nodeV[g.nGnd] || 0);
      const on = supply >= HC_VCC_MIN;
      if (g.srcK >= 0) sourceList[g.srcK].voltage = (nodeV[g.nGnd] || 0) + (on && gateState.get(g.key) === true ? supply : 0);
      stampG(g.nInt, g.nOut, on ? 1 / R_OUT_74HC : 1e-9);
    }
    // CD74HC4067: the selected channel is a RON resistor to COMMON; E high, or a supply outside 2 V to 6 V, leaves every switch open.
    for (const m of muxList) {
      const supply = (nodeV[m.nVcc] || 0) - (nodeV[m.nGnd] || 0);
      if (supply < MUX_VCC_MIN || supply > MUX_VCC_MAX || gateState.get(`${m.id}:me`) === true) continue;
      let ch = 0;
      for (let b = 0; b < 4; b++) if (gateState.get(`${m.id}:ms${b}`) === true) ch |= 1 << b;
      stampG(m.nCom, m.nCh[ch], 1 / muxRon(supply));
    }
    // stampG, not stampResistor: stampResistor floors at 10 mohm. Internal resistance below 1 mohm is simulated as 1 mohm.
    for (const b of batteryIrList) stampG(b.nInt, b.nPin, 1 / Math.max(1e-3, b.ohms));
    // L298 truth table (DS0218 Table 5): EN high, IN high turns the source transistor on (1.35 V at 1 A typ, as 1.35 ohm), IN low turns the
    // sink on (1.2 V at 1 A typ, as 1.2 ohm). EN low is high impedance. Needs VS >= VIH + 2.5 = 4.8 V. Logic threshold 1.9 V is the
    // midpoint of VIL max 1.5 V and VIH min 2.3 V.
    for (const b of bridgeList) {
      if (!bridgeOn(b)) continue;
      const k = BRIDGE_SPEC[b.chip];
      if (nodeV[b.nIn] - nodeV[b.nGnd] > L298_VTH) stampResistor(b.nOut, b.nVs, k.rSrc);
      else stampResistor(b.nOut, b.nGnd, k.rSink);
    }
    for (const r of regulatorList) {
      if (r.srcK < 0) continue;
      const sk = sourceList[r.srcK];
      // The output is referenced to the regulator's own GND pin: V(OUT) - V(GND) = min(set, Vin - Vgnd - dropout), so a lifted GND lifts OUT.
      if (r.isAdj) {
        // Adjustable: hold 1.25 V between OUT and ADJ while there is headroom, otherwise follow Vin - dropout.
        if (nodeV[r.nAdj] + ADJ_REF_V <= nodeV[r.nIn] - r.dropout) { sk.nRef = r.nAdj; sk.voltage = ADJ_REF_V; } // nAdj 0 = ADJ on ground: the row then constrains V(OUT) alone
        else { sk.nRef = 0; sk.voltage = Math.max(0, nodeV[r.nIn] - r.dropout); }
        continue;
      }
      sk.nRef = r.grounded && r.hasGndPin ? r.nGnd : 0;
      sk.voltage = r.grounded ? Math.max(0, Math.min(r.vSet, nodeV[r.nIn] - nodeV[r.nGnd] - r.dropout)) : 0;
    }
    for (const o of logicOutList) {
      const k = sourceList.findIndex((x) => x.label === o.label);
      if (k >= 0) sourceList[k].voltage = o.high ? Math.max(0, nodeV[o.nVcc] || 0) : Math.max(0, nodeV[o.nGnd] || 0); // low is the part's own ground pin, high its supply pin (both against the circuit ground)
    }

    // Stamp independent voltage sources as MNA branch rows: v(node) = V, unknown = branch current.
    sourceList.forEach((src, k) => {
      const j = src.nIdx - 1;
      const row = numNodes + k;
      if (j >= 0) { G[j][row] += 1; G[row][j] += 1; }
      if (src.nRef > 0) G[row][src.nRef - 1] -= 1; // floating reference (regulator OUT - GND): constrains the difference, branch current enters OUT only
      if (src.rel && src.nRef > 0) G[src.nRef - 1][row] -= 1; // an analog part's output current returns through its own reference pin
      I[row] = src.voltage;
    });

    // Stamp internal pull-ups on MCU input_pullup pins
    for (const { board, def } of boardMap.values()) {
      for (const pin of def.pins) {
        const drv = lookupPinDrive(mcuPinDrives, board.id, pin.id, pin.gpioNumber);
        if (drv && drv.mode === 'input_pullup') {
          const nIdx = getNetIdx(pinEndpointKey(board.id, pin.id));
          if (nIdx > 0) {
            const gPull = 1 / 45000;
            G[nIdx - 1][nIdx - 1] += gPull;
            I[nIdx - 1] += def.operatingVoltage * gPull;
          }
        }
      }
    }

    // Analog component drives: a load is a resistor to the reference pin; a source behind a resistance is its Norton equivalent between the pin and the reference pin.
    for (const l of analogLoads) stampResistor(l.nPin, l.nRef, l.ohms);
    for (const s of analogSeries) {
      const g = 1 / s.ohms;
      stampG(s.nPin, s.nRef, g);
      stampCurrentSource(s.nPin, s.nRef, s.volts * g);
    }

    // PCF8574 weak pull-up on each released pin: the 100 uA current source of the sheet's Fig 7-2 as 50 kohm to VCC (100 uA at 5 V). Real value is 30 to 310 uA across 2.5 to 6 V.
    for (const { comp } of compMap.values()) {
      if (comp.kind !== 'pcf8574') continue;
      const nVcc = getNetIdx(pinEndpointKey(comp.id, 'VCC'));
      for (let i = 0; i < 8; i++) {
        if (mcuPinDrives[`${comp.id}:P${i}`]?.mode !== 'input_pullup') continue;
        const nP = getNetIdx(pinEndpointKey(comp.id, `P${i}`));
        if (nP > 0 && nVcc !== nP) stampResistor(nP, nVcc, 50000);
      }
    }

    // MCP23017 GPPU: a 100 kohm pull-up to VDD on an input pin whose GPPU bit is set (sheet section 3.5.7; D070 lists 75 uA typ at 5 V).
    for (const { comp } of compMap.values()) {
      if (comp.kind !== 'mcp23017') continue;
      const nVdd = getNetIdx(pinEndpointKey(comp.id, 'VDD'));
      for (const x of ['A', 'B']) for (let i = 0; i < 8; i++) {
        if (mcuPinDrives[`${comp.id}:GP${x}${i}`]?.mode !== 'input_pullup') continue;
        const nP = getNetIdx(pinEndpointKey(comp.id, `GP${x}${i}`));
        if (nP > 0 && nVdd !== nP) stampResistor(nP, nVdd, 100000);
      }
    }

    // Host environment for SDK part models (electrical block from src/parts/<kind>/part.ts)
    const makeEnv = (comp: TcsComponent, props: Record<string, unknown>): HostEnv => ({
      compId: comp.id,
      kind: comp.kind,
      props,
      iter,
      dt: Math.max(1e-6, stepH),
      simTime: memory.simTimeSec,
      nodeV,
      pinNode: (p) => getNetIdx(pinEndpointKey(comp.id, p)),
      internalNode: (name) => getNetIdx(`${comp.id}$${name}`),
      stampConductance: stampResistor,
      stampCurrentSource,
      state: memory.capacitorVoltages,
      capCurrents: memory.capacitorCurrents,
      indCurrents: memory.inductorCurrents,
      indVoltages: memory.inductorVoltages,
      dcOp: !!options.dcOp,
      behaviors: memory.behaviors,
      probe: !!options.powerProbe,
    });

    // Stamp passive and active components
    // MOSFET body diodes stamp here (the part's own channel is stamped in the component loop below).
    for (const m of junctionList) {
      if (!m.id.endsWith(':body')) continue;
      const g = Math.max(-40 * m.nVt, diodeGuess.get(m.id) ?? 0);
      const ev = Math.exp(Math.min(g / m.nVt, 80));
      const geq = Math.max(1e-9, (m.isSat * ev) / m.nVt);
      stampG(m.nA, m.nK, geq);
      stampCurrentSource(m.nK, m.nA, m.isSat * (ev - 1) - geq * g);
    }
    for (const { comp, def } of compMap.values()) {
      const props = { ...def.defaultProps, ...(comp.props ?? {}) };
      const sdkSpec = sdkModels.get(comp.id);
      if (sdkSpec) {
        stampSdkModel(sdkSpec, makeEnv(comp, props));
        continue;
      }
      // Traffic light: the series resistors here; its three LED junctions are stamped by the junction branch of this chain.
      if (comp.kind === 'traffic-light') for (const ch of ['R', 'Y', 'G']) stampResistor(getNetIdx(pinEndpointKey(comp.id, ch)), getNetIdx(`${comp.id}$${ch}`), Number(props.seriesOhm ?? TRAFFIC_R_OHM));
      if (def.behavior === 'resistor') {
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        const rEff = getEffectiveResistance(comp, def);
        stampResistor(nA, nB, rEff);
        if (noiseOn && rEff > 0) {
          // Johnson-Nyquist noise as a Norton current source: In = sqrt(4kTB/R). The bandwidth is the frame's Nyquist
          // bandwidth 1/(2 dt), so the number is the noise a probe sampled once per frame would see.
          const vn = thermalNoiseVoltageRms(rEff, 1 / (2 * Math.max(1e-6, dtSec)));
          stampCurrentSource(nA, nB, (vn / rEff) * seededNormal(noiseSeed, comp.id, noiseFrame));
        }
      } else if (def.behavior === 'inductor') {
        // Real flux: trapezoidal companion geq = h/2L with history current i_prev + geq*v_prev.
        // First step after a breakpoint uses backward Euler (geq = h/L); at the DC operating
        // point the inductor is its small source resistance (shorted-to-source-resistance).
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        if (options.dcOp) {
          stampResistor(nA, nB, 0.25);
        } else {
          const lHenry = Math.max(1e-9, props.inductanceMh != null ? Number(props.inductanceMh) * 1e-3 : Number(props.inductanceUh ?? 100000) * 1e-6);
          const h = Math.max(1e-12, stepH);
          const iPrev = memory.inductorCurrents[comp.id];
          const vPrev = memory.inductorVoltages[comp.id] ?? 0;
          const beStep = forceBE || iPrev === undefined;
          const geq = Math.max(1e-9, beStep ? h / lHenry : h / (2 * lHenry));
          stampG(nA, nB, geq);
          if (!beStep) stampCurrentSource(nB, nA, (iPrev ?? 0) + geq * vPrev);
        }
      } else if (def.behavior === 'joystick') {
        // Two independent 10 kohm potentiometers across VCC and GND (Components101 joystick page); `x` and `y` (0 to 1) are the wiper positions, clamped 0.001 to 0.999 so neither segment is 0 ohm.
        const nVcc = getNetIdx(pinEndpointKey(comp.id, 'VCC'));
        const nGnd = getNetIdx(pinEndpointKey(comp.id, 'GND'));
        for (const [pin, key] of [['VRX', 'x'], ['VRY', 'y']] as const) {
          const pos = Math.max(0.001, Math.min(0.999, Number(props[key] ?? 0.5)));
          const nSig = getNetIdx(pinEndpointKey(comp.id, pin));
          stampResistor(nVcc, nSig, JOYSTICK_POT_OHM * (1 - pos));
          stampResistor(nSig, nGnd, JOYSTICK_POT_OHM * pos);
        }
      } else if (def.behavior === 'potentiometer') {
        const total = Math.max(100, Number(props.resistance ?? 10000));
        const pos = Math.max(0.01, Math.min(0.99, Number(props.position ?? 0.5)));
        const nVcc = getNetIdx(pinEndpointKey(comp.id, 'VCC'));
        const nSig = getNetIdx(pinEndpointKey(comp.id, 'SIG'));
        const nGnd = getNetIdx(pinEndpointKey(comp.id, 'GND'));
        stampResistor(nVcc, nSig, total * (1 - pos));
        stampResistor(nSig, nGnd, total * pos);
      } else if (isCapLike(comp, def)) {
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        const cFarads = capFarads(comp, props);
        if (!options.dcOp) {
          // Trapezoidal companion (geq = 2C/h + history current); first step after a
          // breakpoint (no committed current) uses backward Euler (order 1).
          const h = Math.max(1e-12, stepH);
          const prevVc = memory.capacitorVoltages[comp.id] ?? 0;
          const prevIc = memory.capacitorCurrents[comp.id];
          const beStep = forceBE || prevIc === undefined;
          const geq = beStep ? Math.min(1e6, cFarads / h) : Math.min(1e6, (2 * cFarads) / h);
          stampG(nA, nB, Math.max(1e-7, geq));
          stampCurrentSource(nA, nB, beStep ? geq * prevVc : geq * prevVc + (prevIc ?? 0));
        }
      } else if (junctionsByComp.has(comp.id) && !mosfetById.has(comp.id)) {
        for (const j of junctionsByComp.get(comp.id)!) {
        // Zeners need the guess to reach past breakdown; the -40*nVt floor (1.9 V)
        // would keep a 5.1 V zener out of reverse breakdown forever.
        const gFloor = j.isZener && j.zenerVoltage !== undefined ? -2 * j.zenerVoltage : -40 * j.nVt;
        const g = Math.max(gFloor, diodeGuess.get(j.id) ?? 0);
        const ev = Math.exp(Math.min(g / j.nVt, j.expMax ?? 80));
        const idc = j.isSat * (ev - 1);
        const geq = Math.max(1e-9, (j.isSat * ev) / j.nVt);
        const ieq = idc - geq * g;
        stampG(j.nA, j.nK, geq);
        stampCurrentSource(j.nK, j.nA, ieq);
        if (j.isZener && j.zenerKnee !== undefined && j.zenerRz !== undefined && -g >= j.zenerKnee) {
          stampG(j.nA, j.nK, 1 / j.zenerRz);
          stampCurrentSource(j.nK, j.nA, j.zenerKnee / j.zenerRz);
        }
        }
      } else if (mosfetById.has(comp.id) || def.behavior === 'level-shifter') {
        // Level-1 (Shichman-Hodges): symmetric source/drain swap for negative Vds.
        // A level-shifter comp carries four of these (one per BSS138 channel), a plain mosfet-n one.
        const stampPmos = (m: Mosfet) => {
          // Mirror of the N model: the more positive of S and D acts as the source; vsg and vsd are positive when on.
          let a = m.nS;
          let b = m.nD;
          if (nodeV[a] - nodeV[b] < 0) { a = m.nD; b = m.nS; }
          const vgs = nodeV[a] - nodeV[m.nG];
          const vds = nodeV[a] - nodeV[b];
          const vov = vgs - m.vth;
          let id = 0;
          let gm = 0;
          let gds = 1e-9;
          if (vov > 0 && vds < vov) {
            id = m.kp * (vov * vds - (vds * vds) / 2);
            gm = m.kp * vds;
            gds = Math.max(1e-9, m.kp * (vov - vds));
          } else if (vov > 0) {
            id = (m.kp / 2) * vov * vov;
            gm = m.kp * vov;
          }
          // current a -> b = gm*(Va - Vg) + gds*(Va - Vb) + ieq
          const ieq = id - gm * vgs - gds * vds;
          stampG(a, b, gds);
          if (a > 0) {
            G[a - 1][a - 1] += gm;
            if (m.nG > 0) G[a - 1][m.nG - 1] -= gm;
          }
          if (b > 0) {
            if (a > 0) G[b - 1][a - 1] -= gm;
            if (m.nG > 0) G[b - 1][m.nG - 1] += gm;
          }
          stampCurrentSource(b, a, ieq);
        };
        const stampMosfet = (m: Mosfet) => {
          if (m.p) { stampPmos(m); return; }
          let vgs = nodeV[m.nG] - nodeV[m.nS];
          let vds = nodeV[m.nD] - nodeV[m.nS];
          let vd = m.nD;
          let vs = m.nS;
          if (vds < 0) {
            vgs = nodeV[m.nG] - nodeV[m.nD];
            vds = -vds;
            vd = m.nS;
            vs = m.nD;
          }
          const vov = vgs - m.vth;
          let id = 0;
          let gm = 0;
          let gds = 1e-9;
          if (vov > 0 && vds < vov) {
            id = m.kp * (vov * vds - (vds * vds) / 2);
            gm = m.kp * vds;
            gds = Math.max(1e-9, m.kp * (vov - vds));
          } else if (vov > 0) {
            id = (m.kp / 2) * vov * vov;
            gm = m.kp * vov;
          }
          const ieq = id - gm * vgs - gds * vds;
          stampG(vd, vs, gds);
          if (vd > 0) {
            if (m.nG > 0) G[vd - 1][m.nG - 1] += gm;
            if (vs > 0) G[vd - 1][vs - 1] -= gm;
          }
          if (vs > 0) {
            if (m.nG > 0) G[vs - 1][m.nG - 1] -= gm;
            G[vs - 1][vs - 1] += gm;
          }
          stampCurrentSource(vs, vd, ieq);
        };
        const single = mosfetById.get(comp.id);
        if (single) stampMosfet(single);
        if (def.behavior === 'level-shifter') {
          // 10k pull-up on every channel pin to its own rail (real board resistors)
          const nLV = getNetIdx(pinEndpointKey(comp.id, 'LV'));
          const nHV = getNetIdx(pinEndpointKey(comp.id, 'HV'));
          for (const ch of [1, 2, 3, 4]) {
            stampResistor(getNetIdx(pinEndpointKey(comp.id, `LV${ch}`)), nLV, 10000);
            stampResistor(getNetIdx(pinEndpointKey(comp.id, `HV${ch}`)), nHV, 10000);
            stampMosfet(mosfetById.get(`${comp.id}$ch${ch}`)!);
          }
        }
      } else if (bjtById.has(comp.id)) {
        stampBjt(bjtById.get(comp.id)!);
      } else if (def.behavior === 'vibration-motor') {
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        stampResistor(nA, nB, Number(props.ratedVoltage ?? 3) / (Number(props.ratedCurrentMa ?? 50) / 1000));
      } else if (def.behavior === 'buzzer' || def.behavior === 'dc-motor') {
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        stampResistor(nA, nB, def.behavior === 'dc-motor' ? motorOhms(comp.kind) : comp.kind === 'speaker-8ohm' ? Math.max(0.1, Number(props.impedanceOhm ?? 8)) : comp.kind === 'buzzer-active' ? Math.max(1, Number(props.loadOhm ?? 180)) : 180);
      }
      if (comp.kind === 'hall-sensor' && hallDrive.has(comp.id)) {
        stampResistor(getNetIdx(pinEndpointKey(comp.id, 'OUT')), getNetIdx(pinEndpointKey(comp.id, 'GND')), hallDrive.get(comp.id)!);
      }
      if (comp.kind === 'uln2003a' && !unmodelled.has(comp.id)) {
        const nE = getNetIdx(pinEndpointKey(comp.id, 'GND'));
        for (const k of ULN_CH) {
          const nIn = getNetIdx(pinEndpointKey(comp.id, `IN${k}`));
          const nB = getNetIdx(`${comp.id}$b${k}`);
          const nM = getNetIdx(`${comp.id}$m${k}`);
          stampResistor(nIn, nB, ULN_RB);
          stampResistor(nB, nM, ULN_R1);
          stampResistor(nM, nE, ULN_R2);
          stampBjt(bjtById.get(`${comp.id}$q1_${k}`)!);
          stampBjt(bjtById.get(`${comp.id}$q2_${k}`)!);
        }
      }
      if (def.behavior === 'optocoupler') {
        // Phototransistor side (PC817 pins 4C/3E), no base pin: Newton-linearized
        // collector resistance R_ce = clamp(vce, 0.3..) / (ctr * iF), driven by the
        // LED junction current at the pnjlim-limited guess (ctr default 1).
        const j = junctionById.get(comp.id);
        if (j) {
          const nC = getNetIdx(pinEndpointKey(comp.id, 'C'));
          const nE = getNetIdx(pinEndpointKey(comp.id, 'E'));
          const g = diodeGuess.get(comp.id) ?? 0;
          const iF = Math.max(0, j.isSat * (Math.exp(Math.min(g / j.nVt, j.expMax ?? 80)) - 1));
          const iCmax = Math.max(0.01, Number(props.ctr ?? 1)) * iF;
          const vce = nodeV[nC] - nodeV[nE];
          stampResistor(nC, nE, iCmax > 1e-9 ? Math.min(1e8, Math.max(1, Math.max(vce, 0.3) / iCmax)) : 1e8);
        }
      }
    }

    // Op-amps as linear VCVS (A = 1e5, Rout = 25 ohm) on their own MNA branch rows.
    // Rail state (LM358 single-supply swing: low 0.01 V, high Vcc - 1.5) iterates with Newton.
    opampList.forEach((o, k) => {
      const row = numNodes + sourceList.length + k;
      if (o.nOut <= 0) {
        G[row][row] = 1;
        return;
      }
      G[o.nOut - 1][row] += 1;
      G[row][o.nOut - 1] += 1;
      const state = opampState.get(o.id) ?? 'linear';
      if (state === 'linear') {
        if (o.nP > 0) G[row][o.nP - 1] -= 1e5;
        if (o.nM > 0) G[row][o.nM - 1] += 1e5;
        G[row][row] -= 25;
        I[row] = 1e5 * o.vos;
      } else if (o.openCollector && state === 'high') {
        // Output transistor off: no branch current (high impedance), the pull-up sets the level.
        G[row][o.nOut - 1] -= 1;
        G[row][row] = 1;
        I[row] = 0;
      } else {
        const vcc = nodeV[o.nVcc] || 5;
        I[row] = state === 'high' ? Math.max(0.2, vcc - 1.5) : 0.01;
      }
    });

    const solved = solveLinearSystem(G, I);
    const nextV = [0, ...solved.slice(0, numNodes)];

    let settled = iter >= 1;
    if (settled) {
      for (let nn = 1; nn <= numNodes; nn++) {
        const dv = Math.abs(nextV[nn] - nodeV[nn]);
        if (dv > SPICE_TOLERANCES.vntol + SPICE_TOLERANCES.reltol * Math.max(Math.abs(nextV[nn]), Math.abs(nodeV[nn]))) {
          settled = false;
          break;
        }
      }
    }
    for (const j of junctionList) {
      const gOld = diodeGuess.get(j.id) ?? 0;
      const vLim = pnjlim(nextV[j.nA] - nextV[j.nK], gOld, j.nVt, j.vcrit);
      diodeGuess.set(j.id, vLim);
      if (settled) {
        const dv = Math.abs(vLim - gOld);
        if (dv > SPICE_TOLERANCES.vntol + SPICE_TOLERANCES.reltol * Math.max(Math.abs(vLim), Math.abs(gOld))) settled = false;
        const iOld = j.isSat * Math.exp(Math.min(gOld / j.nVt, j.expMax ?? 80));
        const iNew = j.isSat * Math.exp(Math.min(vLim / j.nVt, j.expMax ?? 80));
        if (Math.abs(iNew - iOld) > SPICE_TOLERANCES.abstol + SPICE_TOLERANCES.reltol * Math.max(Math.abs(iNew), Math.abs(iOld))) settled = false;
      }
    }
    for (const b of bjtList) {
      for (const pn of ['be', 'bc'] as const) {
        const key = `${b.id}:${pn}`;
        const gOld = diodeGuess.get(key) ?? 0;
        const vRaw = pn === 'be' ? b.sign * (nextV[b.nB] - nextV[b.nE]) : b.sign * (nextV[b.nB] - nextV[b.nC]);
        const vLim = pnjlim(vRaw, gOld, VT, b.vcrit);
        diodeGuess.set(key, vLim);
        if (settled) {
          const dv = Math.abs(vLim - gOld);
          if (dv > SPICE_TOLERANCES.vntol + SPICE_TOLERANCES.reltol * Math.max(Math.abs(vLim), Math.abs(gOld))) settled = false;
        }
      }
    }
    opampList.forEach((o, k) => {
      const prev = opampState.get(o.id) ?? 'linear';
      let next = prev;
      const vcc = nextV[o.nVcc] || 5;
      const high = Math.max(0.2, vcc - 1.5);
      const low = 0.01;
      if (prev === 'linear') {
        // Coming straight back to the rail it just left means the linear solution is the unstable
        // equilibrium of a positive-feedback loop (it solves beyond the rail it left): take the other rail.
        const came = leftRail.get(o.id);
        if (o.nOut > 0 && nextV[o.nOut] > high) next = came === 'high' ? 'low' : 'high';
        else if (o.nOut > 0 && nextV[o.nOut] < low) next = came === 'low' ? 'high' : 'low';
      } else {
        const vWant = 1e5 * (nextV[o.nP] - nextV[o.nM] + o.vos);
        // Leave a rail toward the region the input demand points at. With positive feedback the
        // linear solution is the unstable equilibrium (wrong sign), so a demand past the opposite
        // rail goes straight there instead of through 'linear' (which would bounce back).
        if (prev === 'high' && vWant < high) next = vWant < low ? 'low' : 'linear';
        else if (prev === 'low' && vWant > low) next = vWant > high ? 'high' : 'linear';
      }
      if (next !== prev) {
        if (next === 'linear' && prev !== 'linear') leftRail.set(o.id, prev);
        opampState.set(o.id, next);
        settled = false;
      }
      void k;
    });
    // Stability probe for an op-amp that just came off a rail into 'linear'. With positive feedback
    // (a comparator with hysteresis, a relaxation oscillator) the linear system has an unstable
    // equilibrium between the thresholds, and Newton lands on it and sits there. Nudge the amplifier
    // output equation by a small offset: negative feedback moves the output the same way (stable),
    // positive feedback moves it the opposite way (unstable), so we hand the op-amp to the opposite rail.
    if (settled && (leftRail.size > 0 || fresh.size > 0)) {
      opampList.forEach((o, k) => {
        const origin = leftRail.get(o.id) ?? (fresh.has(o.id) ? (o.vos > 0 ? 'low' : 'high') : undefined);
        if (origin === undefined || (opampState.get(o.id) ?? 'linear') !== 'linear' || o.nOut <= 0) return;
        leftRail.delete(o.id);
        fresh.delete(o.id);
        const probe = I.slice();
        probe[numNodes + sourceList.length + k] += 1e-3;
        const nudged = solveLinearSystem(G, probe);
        if (nudged[o.nOut - 1] - nextV[o.nOut] < 0) {
          opampState.set(o.id, origin === 'low' ? 'high' : 'low');
          settled = false;
        }
      });
    }
    for (const g of gateList) {
      const supply = nextV[g.nVcc] - nextV[g.nGnd];
      if (supply < HC_VCC_MIN) continue; // unpowered: the state is kept and the output is released
      const levels = g.nIn.map((n) => {
        const v = nextV[n] - nextV[g.nGnd];
        return v >= HC_VIH * supply ? true : v <= HC_VIL * supply ? false : undefined;
      });
      const prev = gateState.get(g.key);
      let next: boolean | undefined;
      if (levels.every((l) => l !== undefined)) next = GATE_FN[g.type](levels[0] as boolean, (levels[1] ?? false) as boolean);
      else if (g.type === 'AND' && levels.includes(false)) next = false; // a definite low decides these two even with the other input in the band
      else if (g.type === 'NAND' && levels.includes(false)) next = true;
      else if (g.type === 'OR' && levels.includes(true)) next = true;
      else next = prev ?? false; // dead band (between 0.3 and 0.7 VCC): the sheet guarantees nothing, so the last level holds
      if (next !== (prev ?? false) || prev === undefined) {
        if (next !== (prev ?? false)) settled = false; // the output source takes the new level on the next iteration
        gateState.set(g.key, next);
      }
    }
    for (const m of muxList) {
      const supply = nextV[m.nVcc] - nextV[m.nGnd];
      if (supply < MUX_VCC_MIN || supply > MUX_VCC_MAX) continue; // out of range: the switches are open and the control state is kept
      [...m.nS, m.nE].forEach((n, i) => {
        const key = i < 4 ? `${m.id}:ms${i}` : `${m.id}:me`;
        const v = nextV[n] - nextV[m.nGnd];
        const prev = gateState.get(key) === true;
        const next = v >= muxVih(supply) ? true : v <= muxVil(supply) ? false : prev; // the band between VIL and VIH is undefined on silicon: the last level holds
        if (next !== prev || !gateState.has(key)) {
          if (next !== prev) settled = false; // the switch moves on the next iteration
          gateState.set(key, next);
        }
      });
    }
    for (const t of timerList) {
      const vCtrl = nextV[t.nCtrl];
      const prev = timerState.get(t.id) === true;
      let next = prev;
      if (nextV[t.nReset] < 0.7) next = false; // RESET (active low) overrides TRIG, which overrides THRES
      else if (nextV[t.nTrig] < vCtrl / 2) next = true;
      else if (nextV[t.nThres] > vCtrl) next = false;
      if (next !== prev || !timerState.has(t.id)) {
        if (next !== prev) settled = false;
        timerState.set(t.id, next);
      }
    }

    nodeV = nextV;
    branchCurrents = solved.slice(numNodes, numNodes + sourceList.length);
    if (settled) {
      stepConverged = true;
      break;
    }
  }
    if (stepConverged && !options.dcOp && !forceBE) {
      // Stiff state change this step? Only meaningful when a reactive element used trap
      // (a first/backward-Euler step cannot ring, so skip the detector there).
      const trapUsed = [...compMap.values()].some(
        ({ comp, def }) =>
          (isCapLike(comp, def) && memory.capacitorCurrents[comp.id] !== undefined) ||
          (def.behavior === 'inductor' && memory.inductorCurrents[comp.id] !== undefined),
      );
      if (trapUsed) {
        const conducting = (j: Junction, v: number) =>
          j.isSat * Math.exp(Math.min(v / j.nVt, j.expMax ?? 80)) > 1e-6 ||
          (j.isZener === true && j.zenerKnee !== undefined && v < -j.zenerKnee);
        const flipped = junctionList.some(
          (j) => conducting(j, entryJunctionV.get(j.id) ?? 0) !== conducting(j, diodeGuess.get(j.id) ?? 0),
        );
        // BJT base-emitter / base-collector junctions (s-directed voltages, Ebers-Moll isSat):
        // a transistor switching off is the same stiff opening as a diode cutting off.
        const bjtFlipped = bjtList.some((b) => {
          const cond = (key: string, v: number) => b.isSat * Math.exp(Math.min(v / VT, 80)) > 1e-6;
          return (
            cond('be', entryJunctionV.get(`${b.id}:be`) ?? 0) !== cond('be', diodeGuess.get(`${b.id}:be`) ?? 0) ||
            cond('bc', entryJunctionV.get(`${b.id}:bc`) ?? 0) !== cond('bc', diodeGuess.get(`${b.id}:bc`) ?? 0)
          );
        });
        // Op-amp rail transitions. Rail states stamp as ideal clamps that absorb history
        // current (no ring measured), so this is protective symmetry, not a measured fix.
        const opampFlipped = opampList.some(
          (o) => (entryOpampState.get(o.id) ?? 'linear') !== (opampState.get(o.id) ?? 'linear'),
        );
        if (flipped || bjtFlipped || opampFlipped) {
          forceBE = true;
          diodeGuess.clear();
          for (const [k, v] of entryJunctionV) diodeGuess.set(k, v);
          opampState.clear();
          for (const [k, v] of entryOpampState) opampState.set(k, v);
          continue; // re-solve this step as backward Euler
        }
      }
    }
    // Advance trapezoidal state for this accepted step (discarded by the LTE driver on reject).
    for (const { comp, def } of compMap.values()) {
      if (sdkModels.has(comp.id)) continue;
      const props = { ...def.defaultProps, ...(comp.props ?? {}) };
      if (isCapLike(comp, def)) {
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        const vNew = nodeV[nA] - nodeV[nB];
        if (options.dcOp) {
          memory.capacitorVoltages[comp.id] = vNew;
          memory.capacitorCurrents[comp.id] = 0; // no displacement current at the operating point
        } else {
          const cFarads = capFarads(comp, props);
          const h = Math.max(1e-12, stepH);
          const vPrev = memory.capacitorVoltages[comp.id] ?? 0;
          const iPrev = memory.capacitorCurrents[comp.id];
          memory.capacitorCurrents[comp.id] =
            iPrev === undefined || forceBE ? Math.min(1e6, cFarads / h) * (vNew - vPrev) : Math.min(1e6, (2 * cFarads) / h) * (vNew - vPrev) - iPrev;
          memory.capacitorVoltages[comp.id] = vNew;
        }
      } else if (def.behavior === 'inductor') {
        const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
        const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
        const vNew = nodeV[nA] - nodeV[nB];
        if (options.dcOp) {
          memory.inductorCurrents[comp.id] = vNew / 0.25;
          memory.inductorVoltages[comp.id] = 0;
        } else {
          const lHenry = Math.max(1e-9, props.inductanceMh != null ? Number(props.inductanceMh) * 1e-3 : Number(props.inductanceUh ?? 100000) * 1e-6);
          const h = Math.max(1e-12, stepH);
          const iPrev = memory.inductorCurrents[comp.id];
          const vPrev = memory.inductorVoltages[comp.id] ?? 0;
          memory.inductorCurrents[comp.id] =
            iPrev === undefined || forceBE ? (h / lHenry) * vNew : iPrev + (h / (2 * lHenry)) * (vNew + vPrev);
          memory.inductorVoltages[comp.id] = vNew;
        }
      }
    }
    for (const { comp, def } of compMap.values()) {
      const spec = sdkModels.get(comp.id);
      if (!spec) continue;
      const props = { ...def.defaultProps, ...(comp.props ?? {}) };
      const noStamp = () => {
        throw new Error('SDK models may only stamp during the solve');
      };
      const env: HostEnv = {
        compId: comp.id,
        kind: comp.kind,
        props,
        iter: 0,
        dt: Math.max(1e-6, stepH),
        simTime: memory.simTimeSec,
        nodeV,
        pinNode: (p) => getNetIdx(pinEndpointKey(comp.id, p)),
        internalNode: (name) => getNetIdx(`${comp.id}$${name}`),
        stampConductance: noStamp,
        stampCurrentSource: noStamp,
        state: memory.capacitorVoltages,
        capCurrents: memory.capacitorCurrents,
        indCurrents: memory.inductorCurrents,
        indVoltages: memory.inductorVoltages,
        dcOp: !!options.dcOp,
        behaviors: memory.behaviors,
      };
      sdkCommitState(spec, env);
    }
    return stepConverged;
    }
    return false; // unreachable: the backward-Euler retry always returns
  };

  // Adaptive sub-stepping: step-doubling LTE (TRTOL 7, ngspice-style). Only kicks in
  // when a reactive element is stamped; purely resistive frames keep one solve.
  const captureReactive = () => ({
    cv: { ...memory.capacitorVoltages },
    cc: { ...memory.capacitorCurrents },
    li: { ...memory.inductorCurrents },
    lv: { ...memory.inductorVoltages },
    dv: { ...memory.diodeVoltages },
    dg: new Map(diodeGuess),
    os: new Map(opampState),
    ts: new Map(timerState),
    gs: new Map(gateState),
  });
  const restoreReactive = (snap: ReturnType<typeof captureReactive>) => {
    // Fresh copies: after a restore the live records must not alias the snapshot,
    // or the next trial would mutate the snapshot it might need to restore again.
    memory.capacitorVoltages = { ...snap.cv };
    memory.capacitorCurrents = { ...snap.cc };
    memory.inductorCurrents = { ...snap.li };
    memory.inductorVoltages = { ...snap.lv };
    memory.diodeVoltages = { ...snap.dv };
    diodeGuess.clear();
    for (const [k, v] of snap.dg) diodeGuess.set(k, v);
    opampState.clear();
    for (const [k, v] of snap.os) opampState.set(k, v);
    timerState.clear();
    for (const [k, v] of snap.ts) timerState.set(k, v);
    gateState.clear();
    for (const [k, v] of snap.gs) gateState.set(k, v);
  };
  const hasReactive =
    !options.dcOp &&
    dtSec > 1e-9 &&
    [...compMap.values()].some(({ comp, def }) => {
      const spec = sdkModels.get(comp.id);
      if (spec) return sdkUsesReactive(spec, comp.kind);
      return isCapLike(comp, def) || def.behavior === 'inductor';
    });
  if (!hasReactive) {
    converged = solveOneStep(dtSec);
  } else {
    const TRTOL = 7;
    let remaining = dtSec;
    let h = Math.min(memory.adaptiveStepSec ?? dtSec, dtSec);
    // Timestep floor (ngspice-style): below dtSec/64 the LTE check is skipped and
    // the step is taken as-is. Bounds the order-1 first step after a breakpoint.
    const hFloor = dtSec / 64;
    let guard = 0;
    // Every step of the frame must converge. (`converged` starts false, so ANDing it with a floor-step result could never turn it true.)
    let stepsOk = true;
    while (remaining > 1e-12 && guard++ < 512) {
      h = Math.min(h, remaining);
      if (h <= hFloor) {
        stepsOk = solveOneStep(h) && stepsOk;
        remaining -= h;
        continue;
      }
      const snap = captureReactive();
      const okFull = solveOneStep(h);
      const vFull = nodeV.slice();
      restoreReactive(snap);
      const okHalf = solveOneStep(h / 2) && solveOneStep(h / 2);
      let err = Infinity;
      if (okFull && okHalf) {
        err = 0;
        for (let n = 1; n <= numNodes; n++) {
          const dv = Math.abs(vFull[n] - nodeV[n]);
          err = Math.max(err, dv / (SPICE_TOLERANCES.vntol + SPICE_TOLERANCES.reltol * Math.max(Math.abs(vFull[n]), Math.abs(nodeV[n]))));
        }
      }
      if (err <= TRTOL) {
        remaining -= h;
        if (err < TRTOL / 10) h = Math.min(h * 2, dtSec);
      } else {
        restoreReactive(snap);
        h /= 2;
      }
    }
    converged = stepsOk && remaining <= 1e-12;
    h = Math.max(h, hFloor);
    memory.adaptiveStepSec = h;
    if (remaining > 1e-12) {
      converged = false;
      faults.push({
        id: 'integration-step-limit',
        severity: 'warning',
        title: 'Adaptive step limit reached',
        detail: 'The LTE step-doubling driver could not cover the frame within 512 attempts. Showing the last accepted state.',
        nodeIds: [],
      });
    }
  }
  for (const j of junctionList) memory.diodeVoltages[j.id] = diodeGuess.get(j.id) ?? 0;
  // Collector and emitter swapped: in the s-directed frame the emitter pin sits above the collector pin by 0.5 V or more while the
  // base-collector junction conducts (inverted-active). The model then runs on the assumed reverse beta (BR = 1), so say so.
  for (const b of bjtList) {
    if (unmodelled.has(b.id)) continue;
    const vce = b.sign * (nodeV[b.nC] - nodeV[b.nE]);
    const vbc = b.sign * (nodeV[b.nB] - nodeV[b.nC]);
    if (vce < -0.5 && vbc > 0.4) {
      faults.push({
        id: `bjt-reversed-${b.id}`,
        severity: 'warning',
        title: `${b.id}: collector and emitter look swapped`,
        detail: `The collector pin is ${(-vce).toFixed(2)} V on the wrong side of the emitter pin and the base-collector junction conducts, so the transistor runs backwards (inverted mode, low gain). Check the C and E wiring. The reverse gain used here is an assumption (BR = 1), not a datasheet value.`,
        nodeIds: [b.id],
      });
    }
  }
  // A bare enable pin leaves the bridge outputs off with no hint. Only channels in use (an IN pin wired) are checked. (A real L298N module has a jumper that ties ENA/ENB high; this part has no jumper.)
  for (const { comp, def } of compMap.values()) {
    if (def.behavior !== 'h-bridge') continue;
    const isWired = (pin: string) => project.wires.some((w) => (w.from.nodeId === comp.id && w.from.pinId === pin) || (w.to.nodeId === comp.id && w.to.pinId === pin));
    const l293 = comp.kind === 'l293d';
    for (const [en, ins] of l293 ? [['EN1', ['IN1', 'IN2']], ['EN2', ['IN3', 'IN4']]] as const : [['ENA', ['IN1', 'IN2']], ['ENB', ['IN3', 'IN4']]] as const) {
      if (isWired(en) || !ins.some(isWired)) continue;
      faults.push({
        id: `enable-unwired-${comp.id}-${en}`,
        severity: 'warning',
        title: `${comp.label ?? comp.id}: ${en} is not connected`,
        detail: `The ${en} enable pin is floating, so the outputs it controls stay off. Wire it to a logic high (or a PWM pin) to run the motor.${l293 ? '' : ' A real L298N module has a jumper that holds ENA/ENB high; this part does not.'}`,
        nodeIds: [comp.id],
      });
    }
    if (l293 && !isWired('VCC1')) {
      faults.push({
        id: `logic-supply-unwired-${comp.id}`,
        severity: 'warning',
        title: `${comp.label ?? comp.id}: VCC1 is not connected`,
        detail: 'VCC1 is the 5 V logic supply (TI SLRS008D pin 16). With it unwired the outputs stay off. Connect it to 5 V in addition to VCC2.',
        nodeIds: [comp.id],
      });
    }
  }

  // ULN2003A: COM is the common cathode of the output clamp diodes (TI SLRS027T pin 9). With a load on any output and COM unwired there is no clamp path.
  for (const { comp } of compMap.values()) {
    if (comp.kind !== 'uln2003a') continue;
    const isWired = (pin: string) => project.wires.some((w) => (w.from.nodeId === comp.id && w.from.pinId === pin) || (w.to.nodeId === comp.id && w.to.pinId === pin));
    const outs = ['OUT1', 'OUT2', 'OUT3', 'OUT4', 'OUT5', 'OUT6', 'OUT7'];
    // Per channel sink current (both collectors) against the sheet peak collector current 500 mA, and the output against the 50 V collector-emitter maximum.
    const bjtIc = (b: Bjt) => {
      const vbe = b.sign * (nodeV[b.nB] - nodeV[b.nE]);
      const vbc = b.sign * (nodeV[b.nB] - nodeV[b.nC]);
      return b.isSat * (Math.exp(Math.min(vbe / VT, 80)) - 1) - b.isSat * (Math.exp(Math.min(vbc / VT, 80)) - 1) * 2;
    };
    const channels: { currentMa: number; on: boolean }[] = [];
    for (const k of ULN_CH) {
      const q1 = bjtById.get(`${comp.id}$q1_${k}`);
      const q2 = bjtById.get(`${comp.id}$q2_${k}`);
      const iMa = q1 && q2 ? Math.max(0, (bjtIc(q1) + bjtIc(q2)) * 1000) : 0;
      const vOut = nodeV[getNetIdx(pinEndpointKey(comp.id, `OUT${k}`))] - nodeV[getNetIdx(pinEndpointKey(comp.id, 'GND'))];
      channels.push({ currentMa: Number(iMa.toFixed(2)), on: iMa > 1 });
      if (iMa > 500) {
        faults.push({
          id: `uln-overcurrent-${comp.id}-${k}`,
          severity: 'warning',
          title: `${comp.label ?? comp.id}: channel ${k} sinks ${iMa.toFixed(0)} mA`,
          detail: `The TI sheet gives 500 mA as the peak collector current maximum per channel. The model has no current limit, so a real part would be past its rating (and its VCE(sat) would rise) here.`,
          nodeIds: [comp.id],
        });
      }
      if (vOut > 50) {
        faults.push({
          id: `uln-vce-high-${comp.id}-${k}`,
          severity: 'warning',
          title: `${comp.label ?? comp.id}: output ${k} is ${vOut.toFixed(0)} V above the emitter pin`,
          detail: 'The TI sheet gives 50 V as the collector-emitter maximum. The model does not break down, so the voltage shown is not what a real part would survive.',
          nodeIds: [comp.id],
        });
      }
    }
    componentStates[comp.id].channels = channels;
    if (isWired('COM') || !outs.some(isWired)) continue;
    faults.push({
      id: `uln-com-unwired-${comp.id}`,
      severity: 'warning',
      title: `${comp.label ?? comp.id}: COM is not connected`,
      detail: 'COM (pin 9) is the common cathode of the flyback diodes inside the ULN2003A, and TI marks it required for inductive loads. If you drive an inductive load (relay, motor, solenoid), leaving COM unwired loses the internal clamp path; connect it to the load supply or add an external clamp. A purely resistive load does not need it.',
      nodeIds: [comp.id],
    });
  }
  // Static flyback check: an inductive load (motor, solenoid, vibration motor) with a BJT collector, MOSFET drain or board pin on one end
  // and no diode across it (cathode on the other end) spikes when switched off. Wiring only, no transient model.
  {
    const mcuNets = new Set<number>();
    for (const { board, def: bDef } of boardMap.values()) {
      for (const p of bDef.pins) {
        if (p.type === 'vcc' || p.type === 'gnd') continue; // a supply or ground pin is not a switch
        const idx = rootToIdx.get(uf.find(pinEndpointKey(board.id, p.id)));
        if (idx !== undefined && idx > 0) mcuNets.add(idx);
      }
    }
    for (const { comp, def } of compMap.values()) {
      if (def.behavior !== 'dc-motor' && def.behavior !== 'vibration-motor') continue;
      const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
      if (nA === nB) continue;
      // Which way the switch pulls that end decides which diode direction clamps it. NPN collector and N-channel drain pull the end down (low side:
      // clamp diode anode on the switched end). PNP collector and P-channel drain pull it up (high side: anode on the other end). A board pin can do
      // either, so for a pin both directions count (never a false warning).
      const pullsDown = (n: number) => mcuNets.has(n) || bjtList.some((q) => q.nC === n && q.sign === 1) || mosfetList.some((m) => m.nD === n && !m.p);
      const pullsUp = (n: number) => mcuNets.has(n) || bjtList.some((q) => q.nC === n && q.sign === -1) || mosfetList.some((m) => m.nD === n && m.p === true);
      const diodeAcross = (anode: number, cathode: number) => junctionList.some((j) => !j.isLed && !j.isZener && !j.id.endsWith(':body') && j.nA === anode && j.nK === cathode);
      for (const [sw, sup] of [[nA, nB], [nB, nA]]) {
        if (sw <= 0 || !(pullsDown(sw) || pullsUp(sw))) continue;
        const clamped = (pullsDown(sw) && diodeAcross(sw, sup)) || (pullsUp(sw) && diodeAcross(sup, sw));
        if (!clamped) {
          faults.push({
            id: `no-flyback-${comp.id}`,
            severity: 'warning',
            title: `${comp.label ?? comp.id}: no flyback diode`,
            detail: 'This coil is switched by a transistor or a microcontroller pin and no diode sits across it in the clamping direction (anode on the switched end for a low-side switch, cathode on it for a high-side switch). A real circuit makes a damaging voltage transient when it switches off and can destroy the switch. This simulator does not model that transient. Add a diode such as a 1N4007 across the load.',
            nodeIds: [comp.id],
          });
          break;
        }
      }
    }
  }
  const overBridge = new Set<string>();
  for (const b of bridgeList) {
    if (!bridgeOn(b)) continue;
    const iA = nodeV[b.nIn] - nodeV[b.nGnd] > L298_VTH ? Math.abs(nodeV[b.nVs] - nodeV[b.nOut]) / BRIDGE_SPEC[b.chip].rSrc : Math.abs(nodeV[b.nOut] - nodeV[b.nGnd]) / BRIDGE_SPEC[b.chip].rSink;
    if (iA > BRIDGE_SPEC[b.chip].iMax && !overBridge.has(b.id)) {
      overBridge.add(b.id);
      faults.push({
        id: b.chip === 'L298' ? `l298-overcurrent-${b.id}` : `l293d-overcurrent-${b.id}`,
        severity: 'warning',
        title: `${b.id}: an ${b.chip} output carries ${iA.toFixed(2)} A`,
        detail: b.chip === 'L298'
          ? 'The L298 allows 2 A DC per output (ST DS0218 Table 1). Use a motor that draws less, or parallel the outputs as in the datasheet. A real chip would overheat or shut down.'
          : 'The L293D allows 600 mA continuous per output (TI SLRS008D absolute maximum ratings). Use a motor that draws less or a stronger driver. A real chip would overheat or shut down.',
        nodeIds: [b.id],
      });
    }
  }
  for (const r of regulatorList) {
    const target = r.isAdj ? nodeV[r.nAdj] + ADJ_REF_V : r.vSet;
    if (r.grounded && r.dropout > 0 && nodeV[r.nIn] - nodeV[r.nGnd] < target + r.dropout - 0.01) {
      faults.push({
        id: `regulator-dropout-${r.id}`,
        severity: 'warning',
        title: `${r.id}: input too low for ${r.vSet} V out`,
        detail: `The input is ${(nodeV[r.nIn] - nodeV[r.nGnd]).toFixed(2)} V. This regulator needs about ${(r.vSet + r.dropout).toFixed(2)} V in (set voltage plus ${r.dropout} V dropout), so the output follows the input minus the dropout.`,
        nodeIds: [r.id],
      });
    }
  }
  // Open-collector output that is high (transistor off) with nothing pulling it up: it floats and reads about 0 V. Tell the user why.
  for (const o of opampList) {
    if (o.openCollector && o.nOut > 0 && opampState.get(o.id) === 'high' && Math.abs(nodeV[o.nOut]) < 0.05) {
      const owner = o.compId;
      faults.push({
        id: `open-collector-floating-${owner}${o.id === owner ? '' : '-2'}`,
        severity: 'warning',
        title: `${owner}: released output still near 0 V`,
        detail: 'Output released but still near 0 V: the comparator wants the output high, so the output transistor is off. Check that a pull-up resistor goes from the output to the supply and that its supply is on.',
        nodeIds: [owner],
      });
    }
  }
  if (opampList.length > 0) { memory.opampRails = {}; for (const o of opampList) memory.opampRails[o.id] = opampState.get(o.id) ?? 'linear'; }
  if (muxList.length > 0) { memory.gateOut = { ...(memory.gateOut ?? {}) }; for (const m of muxList) for (const k of muxKeys(m.id)) memory.gateOut[k] = gateState.get(k) === true; }
  if (gateList.length > 0) { memory.gateOut = { ...(memory.gateOut ?? {}) }; for (const g of gateList) memory.gateOut[g.key] = gateState.get(g.key) === true; }
  if (timerList.length > 0) { memory.timerOut = {}; for (const t of timerList) memory.timerOut[t.id] = timerState.get(t.id) === true; }
  for (const b of bjtList) {
    memory.diodeVoltages[`${b.id}:be`] = diodeGuess.get(`${b.id}:be`) ?? 0;
    memory.diodeVoltages[`${b.id}:bc`] = diodeGuess.get(`${b.id}:bc`) ?? 0;
  }
  if (!converged) {
    faults.push({
      id: 'non-convergence',
      severity: 'warning',
      title: 'Simulation did not converge',
      detail: `Node voltages did not settle within ${maxIterations} Newton iterations (RELTOL ${SPICE_TOLERANCES.reltol}). Showing the last iterate.`,
      nodeIds: [],
    });
  }

  // A 555 with an unwired RESET, TRIG or THRES cannot run (old saved projects wired only VCC, GND and OUT).
  for (const t of timerList) {
    const unwired = ['RESET', 'TRIG', 'THRES'].filter(
      (pin) => !project.wires.some((w) => (w.from.nodeId === t.id && w.from.pinId === pin) || (w.to.nodeId === t.id && w.to.pinId === pin))
    );
    if (unwired.length > 0) {
      faults.push({
        id: `ne555-unwired-${t.id}`,
        severity: 'warning',
        title: '555 timer inputs not wired',
        detail: `${t.id}: ${unwired.join(', ')} not connected, so the timer will not oscillate. Wire RESET to VCC and build the RA, RB, C timing network on TRIG, THRES and DISCH.`,
        nodeIds: [t.id],
      });
    }
  }

  // Update transient capacitor memory
  for (const { comp, def } of compMap.values()) {
    if (isCapLike(comp, def)) {
      const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
      const vc = nodeV[nA] - nodeV[nB];
      memory.capacitorVoltages[comp.id] = vc;
      componentStates[comp.id].voltage = vc;
      // polarized comes from the catalog defaultProps unless the part overrides it (a placed part carries no props of its own)
      if ({ ...def.defaultProps, ...(comp.props ?? {}) }.polarized && vc < -0.5) {
        faults.push({
          id: `rev-cap-${comp.id}`,
          severity: 'warning',
          title: `Reverse Polarity on ${comp.label ?? comp.id}`,
          detail: `Electrolytic capacitor sees ${vc.toFixed(2)}V reverse bias.`,
          nodeIds: [comp.id],
        });
      }
    }
  }

  // Compute component output telemetry (LED brightness/current, RGB LED, DC motor, buzzer, etc.)
  let totalCurrentMa = 0;
  for (const { board, def } of boardMap.values()) {
    totalCurrentMa += def.hasWifi ? 65 : 22;
  }

  const noStamp = () => {
    throw new Error('SDK models may only stamp during the solve');
  };
  for (const { comp, def } of compMap.values()) {
    const props = { ...def.defaultProps, ...(comp.props ?? {}) };
    const sdkSpec = sdkModels.get(comp.id);
    if (sdkSpec) {
      const env: HostEnv = {
        compId: comp.id,
        kind: comp.kind,
        props,
        iter: 0,
        dt: Math.max(0.001, dtSec),
        simTime: memory.simTimeSec,
        nodeV,
        pinNode: (p) => getNetIdx(pinEndpointKey(comp.id, p)),
        internalNode: (name) => getNetIdx(`${comp.id}$${name}`),
        stampConductance: noStamp,
        stampCurrentSource: noStamp,
        state: memory.capacitorVoltages,
        capCurrents: memory.capacitorCurrents,
        indCurrents: memory.inductorCurrents,
        indVoltages: memory.inductorVoltages,
        dcOp: !!options.dcOp,
        behaviors: memory.behaviors,
      };
      Object.assign(componentStates[comp.id], sdkTelemetry(sdkSpec, env));
      if (sdkSpec.type === 'behavioral' && sdkSpec.supply) {
        totalCurrentMa += resolveParam(sdkSpec.supply.currentMa, props, 0);
      }
      continue;
    }
    if (def.behavior === 'led' && comp.kind !== 'traffic-light' && comp.kind !== 'led-bar-graph') {
      const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const nK = getNetIdx(pinEndpointKey(comp.id, 'K'));
      const va = nodeV[nA];
      const vk = nodeV[nK];
      const j = junctionById.get(comp.id);
      const vak = va - vk;
      const solvedMa = j ? Math.max(0, j.isSat * (Math.exp(Math.min(vak / j.nVt, j.expMax ?? 80)) - 1) * 1000) : 0;
      const { avg: currentMa, peak: peakMa } = ledCurrent(comp.id, solvedMa);
      const brightness = Math.max(0, Math.min(1, currentMa / 15));
      componentStates[comp.id].currentMa = Number(currentMa.toFixed(2));
      componentStates[comp.id].brightness = Number(brightness.toFixed(3));
      componentStates[comp.id].lit = brightness > 0.05;
      totalCurrentMa += currentMa;

      if (peakMa > Number(props.maxCurrentMa ?? 40)) {
        faults.push({
          id: `led-overcurrent-${comp.id}`,
          severity: 'warning',
          title: `LED Overcurrent (${comp.label ?? comp.id}: ${peakMa.toFixed(0)} mA${peakMa !== currentMa ? ' at its peak' : ''})`,
          detail: `Forward current exceeds the ${Number(props.maxCurrentMa ?? 40)} mA limit! Add a 220Ω–330Ω series resistor to protect this LED.`,
          nodeIds: [comp.id],
        });
      }
    } else if (comp.kind === 'led-bar-graph') {
      // Ten independent segments, each with its own junction and the sheet DC limit (maxCurrentMa 30 mA per LED).
      const limit = Number(props.maxCurrentMa ?? 30);
      const segments: { currentMa: number; brightness: number; lit: boolean }[] = [];
      for (let n = 1; n <= 10; n++) {
        const j = junctionById.get(`${comp.id}:s${n}`);
        const vak = nodeV[getNetIdx(pinEndpointKey(comp.id, `A${n}`))] - nodeV[getNetIdx(pinEndpointKey(comp.id, `K${n}`))];
        const solvedMa = j ? Math.max(0, j.isSat * (Math.exp(Math.min(vak / j.nVt, j.expMax ?? 80)) - 1) * 1000) : 0;
        const { avg: currentMa, peak: peakMa } = ledCurrent(`${comp.id}:s${n}`, solvedMa);
        const brightness = Math.max(0, Math.min(1, currentMa / 15));
        segments.push({ currentMa: Number(currentMa.toFixed(2)), brightness: Number(brightness.toFixed(3)), lit: brightness > 0.05 });
        totalCurrentMa += currentMa;
        if (peakMa > limit) {
          faults.push({
            id: `led-overcurrent-${comp.id}-${n}`,
            severity: 'warning',
            title: `LED Overcurrent (${comp.label ?? comp.id} segment ${n}: ${peakMa.toFixed(0)} mA)`,
            detail: `Segment ${n} forward current exceeds the ${limit} mA limit! Add a series resistor for each segment.`,
            nodeIds: [comp.id],
          });
        }
      }
      componentStates[comp.id].segments = segments;
      if (allEndpoints.has(pinEndpointKey(comp.id, 'GND'))) {
        // Saved before the pinout fix: the old shared GND pin does not exist on the HDSP-4830 (ten separate cathodes K1..K10).
        faults.push({
          id: `led-bar-old-gnd-${comp.id}`,
          severity: 'warning',
          title: `LED bar graph ${comp.label ?? comp.id}: GND pin no longer exists`,
          detail: 'This bar graph is wired to a GND pin from an older version. The real HDSP-4830 has ten separate cathodes K1 to K10, so no segment can light through that wire. Move it to the cathode of each segment you light.',
          nodeIds: [comp.id],
        });
      }
    } else if (comp.kind === 'traffic-light') {
      // Current of each channel from its junction (internal node to GND); a channel reports on above 5% of the 15 mA LED reference point (the same display rule as a plain LED).
      for (const [ch, key] of [['R', 'redOn'], ['Y', 'yellowOn'], ['G', 'greenOn']] as const) {
        const j = junctionById.get(`${comp.id}:${ch}`);
        const vak = nodeV[j?.nA ?? 0] - nodeV[getNetIdx(pinEndpointKey(comp.id, 'GND'))];
        const currentMa = j ? Math.max(0, j.isSat * (Math.exp(Math.min(vak / j.nVt, j.expMax ?? 80)) - 1) * 1000) : 0;
        componentStates[comp.id][`${ch}Ma`] = Number(currentMa.toFixed(2));
        componentStates[comp.id][key] = currentMa / 15 > 0.05;
        totalCurrentMa += currentMa;
      }
    } else if (def.behavior === 'rgb-led') {
      // Three junctions; each channel's brightness is its solved current over the 20 mA test current (sheet VF test point and the sheet's "keep the input current below 20 mA" note).
      const limit = Number(props.maxCurrentMa ?? 20);
      const out: Record<string, number> = {};
      for (const ch of ['R', 'G', 'B']) {
        const j = junctionById.get(`${comp.id}:${ch}`);
        const pinV = nodeV[getNetIdx(pinEndpointKey(comp.id, ch))];
        const comV = nodeV[getNetIdx(pinEndpointKey(comp.id, Boolean(props.commonAnode) ? 'VCC' : 'GND'))];
        const vak = Boolean(props.commonAnode) ? comV - pinV : pinV - comV;
        const solvedMa = j ? Math.max(0, j.isSat * (Math.exp(Math.min(vak / j.nVt, j.expMax ?? 80)) - 1) * 1000) : 0;
        const { avg: currentMa, peak: peakMa } = ledCurrent(`${comp.id}:${ch}`, solvedMa);
        out[ch] = Math.round(Math.max(0, Math.min(1, currentMa / Number(props.vfCurrentMa ?? 20))) * 255);
        totalCurrentMa += currentMa;
        if (peakMa > limit) {
          faults.push({
            id: `led-overcurrent-${comp.id}-${ch}`,
            severity: 'warning',
            title: `LED Overcurrent (${comp.label ?? comp.id} ${ch}: ${peakMa.toFixed(0)} mA)`,
            detail: `The ${ch} channel forward current is above ${limit} mA (the sheet says to keep the input current below 20 mA). Add a series resistor for each channel.`,
            nodeIds: [comp.id],
          });
        }
      }
      componentStates[comp.id].r = out.R;
      componentStates[comp.id].g = out.G;
      componentStates[comp.id].b = out.B;
    } else if (comp.kind === 'fuse-500ma') {
      // Littelfuse 60R050 PTC: a fixed resistance in this model (it does not trip or heat). Report the solved current and warn above the sheet hold and trip currents.
      const iMa = Math.abs(nodeV[getNetIdx(pinEndpointKey(comp.id, '1'))] - nodeV[getNetIdx(pinEndpointKey(comp.id, '2'))]) / getEffectiveResistance(comp, def) * 1000;
      const holdMa = Number(props.ptcHoldMa ?? 500);
      const tripMa = Number(props.ptcTripMa ?? 1000);
      componentStates[comp.id].currentMa = Number(iMa.toFixed(2));
      // Not added to totalCurrentMa: the fuse is in series with the load, which already counts its own draw.
      if (iMa >= holdMa) {
        const above = iMa >= tripMa;
        faults.push({
          id: `${above ? 'fuse-above-trip' : 'fuse-above-hold'}-${comp.id}`,
          severity: 'warning',
          title: `${comp.label ?? comp.id}: ${(iMa / 1000).toFixed(2)} A through a ${(holdMa / 1000).toFixed(2)} A PTC fuse`,
          detail: above
            ? `The current is at or above the trip current ${(tripMa / 1000).toFixed(2)} A (Littelfuse 60R050 sheet: it trips at this current in 20 C still air, within 4 s at 2.5 A). A real resettable fuse would open and cut the current; this simulator does not trip, so the current shown keeps flowing.`
            : `The current is above the hold current ${(holdMa / 1000).toFixed(2)} A (the most the part passes without tripping in 20 C still air; the sheet derates it at higher temperature) and below the trip current ${(tripMa / 1000).toFixed(2)} A. A real PTC may trip here depending on temperature; this simulator does not trip.`,
          nodeIds: [comp.id],
        });
      }
    } else if (def.behavior === 'dc-motor') {
      const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
      const vDiff = nodeV[nA] - nodeV[nB];
      componentStates[comp.id].voltage = vDiff;
      // Same fixed resistance the matrix stamps, so the reported current is the solved one (not a separate guess).
      // rpmIllustrative is a straight 1500 rpm per volt for the animation only. It is not a motor model (no load, no back-EMF) and the solenoid gets none.
      if (comp.kind !== 'solenoid-5v') componentStates[comp.id].rpmIllustrative = Math.round(vDiff * 1500);
      totalCurrentMa += Math.abs(vDiff) / motorOhms(comp.kind) * 1000;
      if (comp.kind === 'solenoid-5v' && Math.abs(vDiff) > SOLENOID_WARN_V) {
        faults.push({
          id: `solenoid-overvoltage-${comp.id}`,
          severity: 'warning',
          title: `${comp.label ?? comp.id}: ${Math.abs(vDiff).toFixed(1)} V on a 5 V solenoid`,
          detail: `The solenoid is rated 5 V (Adafruit product 2776) and draws ${(Math.abs(vDiff) / SOLENOID_R_OHM).toFixed(1)} A here, about ${(Math.abs(vDiff) / SOLENOID_R_OHM / 1.1).toFixed(1)} times its 1.1 A rated current. A real coil risks overheating (this simulator does not model heating or duty cycle). Use the 5 V rail, or a series resistor or PWM.`,
          nodeIds: [comp.id],
        });
      }
    } else if (def.behavior === 'vibration-motor') {
      // RCD1027 coin ERM: 3 V rated, 1.5–3.7 V operating, 11000 rpm at rated voltage.
      const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
      const vDiff = nodeV[nA] - nodeV[nB];
      const rated = Number(props.ratedVoltage ?? 3);
      const ratedMa = Number(props.ratedCurrentMa ?? 50);
      const running = vDiff >= 1.5;
      const currentMa = Math.abs(vDiff) / (rated / ratedMa);
      componentStates[comp.id].voltage = vDiff;
      componentStates[comp.id].currentMa = Number(currentMa.toFixed(2));
      componentStates[comp.id].rpm = running ? Math.round(11000 * Math.min(vDiff, 3.7) / rated) : 0;
      componentStates[comp.id].vibrating = running;
      totalCurrentMa += currentMa;
      if (vDiff > 3.7) {
        faults.push({
          id: `vib-overvoltage-${comp.id}`,
          severity: 'warning',
          title: `Vibration motor over-voltage (${comp.label ?? comp.id}: ${vDiff.toFixed(1)} V)`,
          detail: 'RCD1027 operates at 1.5–3.7 V (3 V rated). Use a series resistor or the 3.3 V rail.',
          nodeIds: [comp.id],
        });
      } else if (vDiff < -0.5) {
        faults.push({
          id: `vib-reversed-${comp.id}`,
          severity: 'info',
          title: `Vibration motor polarity reversed (${comp.label ?? comp.id})`,
          detail: 'Red lead is +, black lead is −. Reversed polarity makes the motor spin backwards.',
          nodeIds: [comp.id],
        });
      }
    } else if (def.behavior === 'buzzer') {
      const nA = getNetIdx(pinEndpointKey(comp.id, 'A'));
      const nB = getNetIdx(pinEndpointKey(comp.id, 'B'));
      const vDiff = Math.abs(nodeV[nA] - nodeV[nB]);
      if (comp.kind === 'buzzer-passive') {
        // A piezo sounds only from a changing voltage. Two sources of one: (1) a PWM pin on its net, or reached through resistors (the node solve holds only the mean, so the pin's peak is the swing);
        // (2) a node voltage that reverses direction between frames by more than 0.5 V (a bit-banged tone, an oscillator), held for 0.1 s of sim time. 1.5 V o-p is the sheet's SPL test level.
        // Differential swing at the two terminals, by superposition: for each PWM pin net p, set p to 1 V and every other fixed net (ground, supplies, other pins) to 0 V, solve the resistor network
        // between them, and take |gain(A) - gain(B)| x pin peak. A DC bias from a rail is a fixed net, so it adds nothing to the swing; a divider to a rail or to ground attenuates it.
        // Limits: only resistors are in the network (other parts on those nets are ignored), the 5.5 nF load is left out (a swing through very large resistors is overstated), the largest pin counts,
        // and a network of more than 48 unknown nets is not solved (the swing reads 0 and the rule-(2) reversal check still applies).
        let swing = 0;
        let unsolved = false;
        let adjG: Map<number, Array<[number, number]>> | undefined;
        const isFixed = (n: number) => n <= 0 || netSourceMap.has(n);
        const resistorGraph = () => {
          if (adjG) return adjG;
          adjG = new Map<number, Array<[number, number]>>();
          for (const { comp: rc, def: rd } of compMap.values()) {
            if (rd.behavior !== 'resistor') continue;
            const ra = getNetIdx(pinEndpointKey(rc.id, 'A')); const rb = getNetIdx(pinEndpointKey(rc.id, 'B'));
            if (ra === rb) continue;
            const g = 1 / Math.max(0.01, getEffectiveResistance(rc, rd));
            (adjG.get(ra) ?? adjG.set(ra, []).get(ra)!).push([rb, g]); (adjG.get(rb) ?? adjG.set(rb, []).get(rb)!).push([ra, g]);
          }
          return adjG;
        };
        /** Largest PWM pin peak x |gain(a) - gain(b)| over the resistor network around nets a and b (see the comment above). Sets `unsolved` above the 48-net cap. */
        const swingBetween = (a: number, b: number): number => {
          if (pwmPeak.size === 0 || a === b) return 0;
          const adj = resistorGraph();
          const unknown: number[] = [];
          const pins = new Set<number>();
          const seen = new Set<number>();
          const queue: number[] = [];
          for (const t of [a, b]) { if (isFixed(t)) { if (pwmPeak.has(t)) pins.add(t); } else if (!seen.has(t)) { seen.add(t); queue.push(t); } }
          while (queue.length && unknown.length <= 48) {
            const n = queue.pop()!;
            unknown.push(n);
            for (const [m] of adj.get(n) ?? []) {
              if (isFixed(m)) { if (pwmPeak.has(m)) pins.add(m); } else if (!seen.has(m)) { seen.add(m); queue.push(m); }
            }
          }
          if (unknown.length > 48) { unsolved = true; return 0; }
          let best = 0;
          const idx = new Map(unknown.map((n, k) => [n, k] as const));
          for (const p of pins) {
            const N = unknown.length;
            const M = Array.from({ length: N }, () => new Array<number>(N + 1).fill(0));
            unknown.forEach((n, r) => {
              for (const [m, g] of adj.get(n) ?? []) {
                M[r][r] += g;
                const c = idx.get(m);
                if (c !== undefined) M[r][c] -= g; else if (m === p) M[r][N] += g;
              }
            });
            for (let c = 0; c < N; c++) {
              let piv = c;
              for (let r = c + 1; r < N; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
              if (Math.abs(M[piv][c]) < 1e-18) continue;
              [M[c], M[piv]] = [M[piv], M[c]];
              for (let r = 0; r < N; r++) {
                if (r === c) continue;
                const k = M[r][c] / M[c][c];
                if (k !== 0) for (let q = c; q <= N; q++) M[r][q] -= k * M[c][q];
              }
            }
            const gain = (t: number) => { const r = idx.get(t); return r === undefined ? (t === p ? 1 : 0) : (Math.abs(M[r][r]) < 1e-18 ? 0 : M[r][N] / M[r][r]); };
            best = Math.max(best, (pwmPeak.get(p) ?? 0) * Math.abs(gain(a) - gain(b)));
          }
          return best;
        };
        swing = swingBetween(nA, nB);
        // Transistor-switched piezo (the usual way to drive one): a PWM net that reaches the control pin (base / gate) with enough swing to turn the transistor on, with a switched pin on a piezo net,
        // makes the piezo's own terminals toggle between about the supply and ground. The on-state differential from the mean solve stands in for that swing: an estimate, reported as an info fault.
        let switchedBy = '';
        if (swing < 1.5 && pwmPeak.size > 0) {
          for (const { comp: tc, def: td } of compMap.values()) {
            const bipolar = td.behavior === 'transistor-npn' || td.behavior === 'transistor-pnp';
            if (!bipolar && td.behavior !== 'mosfet-n' && td.behavior !== 'mosfet-p') continue;
            const sw = bipolar ? ['C', 'E'] : ['D', 'S'];
            const swNets = sw.map((pn) => getNetIdx(pinEndpointKey(tc.id, pn)));
            // The transistor must switch one of the piezo's own signal terminals: a piezo net that is ground or a fixed source (a shared rail) does not count, or any grounded transistor would match.
            const own = swNets.findIndex((n) => (n === nA || n === nB) && !isFixed(n));
            if (own < 0) continue;
            const ref = swNets[1 - own];
            const ctl = getNetIdx(pinEndpointKey(tc.id, bipolar ? 'B' : 'G'));
            const need = bipolar ? 0.7 : Math.max(0.2, Number(tc.props?.vth ?? td.defaultProps?.vth ?? 1.5));
            // On-state voltage across the piezo: the span from the transistor's far switched pin to the piezo's other terminal (the mean solve can show the device half on, e.g. a PMOS with a 2.5 V mean gate).
            const pzOther = swNets[own] === nA ? nB : nA;
            const onV = Math.max(vDiff, Math.abs(nodeV[ref] - nodeV[pzOther]));
            if (swingBetween(ctl, ref) >= need && onV >= 1.5) { swing = Math.max(swing, onV); switchedBy = tc.id; break; }
          }
        }
        if (switchedBy) {
          faults.push({ id: `buzzer-switched-estimate-${comp.id}`, severity: 'info', title: `${comp.label ?? comp.id}: switched by ${switchedBy}, sound state is an estimate`, detail: `A PWM net reaches the control pin of ${switchedBy}, which switches this piezo. The solve holds only the mean, so the piezo swing is taken as its on-state voltage (${swing.toFixed(1)} V).`, nodeIds: [comp.id] });
        }
        if (unsolved) {
          faults.push({ id: `buzzer-swing-unsolved-${comp.id}`, severity: 'warning', title: `${comp.label ?? comp.id}: sound state not decided`, detail: 'A PWM pin reaches this piezo through more than 48 resistor nets. The swing is not computed, so it reads silent even if a tone is playing.', nodeIds: [comp.id] });
        }
        const lastV = (memory.buzzerLastV ??= {});
        const lastStep = (memory.buzzerLastStep ??= {});
        const until = (memory.buzzerSoundUntil ??= {});
        const step = comp.id in lastV ? nodeV[nA] - nodeV[nB] - lastV[comp.id] : 0;
        if (Math.abs(step) > 0.5) {
          if (lastStep[comp.id] !== undefined && Math.sign(step) !== Math.sign(lastStep[comp.id])) until[comp.id] = memory.simTimeSec + 0.1;
          lastStep[comp.id] = step;
        }
        lastV[comp.id] = nodeV[nA] - nodeV[nB];
        componentStates[comp.id].active = swing >= 1.5 || memory.simTimeSec < (until[comp.id] ?? -1);
      } else {
        componentStates[comp.id].active = vDiff > (comp.kind === 'buzzer-active' ? Number(props.minVoltage ?? 3) : 1.5);
      }
      componentStates[comp.id].voltage = vDiff;
      if (comp.kind === 'speaker-8ohm') {
        // CMS-15118D-SP: 8 ohm at 2 kHz (props.impedanceOhm, same value the matrix stamps); the coil draws V / Z, not a flat 12 mA.
        const zOhm = Math.max(0.1, Number(props.impedanceOhm ?? 8));
        const watts = (vDiff * vDiff) / zOhm;
        const maxW = Number(props.maxPowerW ?? 1);
        componentStates[comp.id].currentMa = Number(((vDiff / zOhm) * 1000).toFixed(2));
        totalCurrentMa += (vDiff / zOhm) * 1000;
        if (watts > maxW) {
          faults.push({
            id: `speaker-over-power-${comp.id}`,
            severity: 'warning',
            title: `${comp.label ?? comp.id}: ${watts.toFixed(1)} W into a ${zOhm} ohm speaker`,
            detail: `${vDiff.toFixed(1)} V across ${zOhm} ohm is ${watts.toFixed(1)} W. The sheet (CMS-15118D-SP) gives input power 0.7 W typ and ${maxW.toFixed(1)} W max, measured with filtered noise (60 s on, 120 s off), so a steady level this high would overheat the coil. This simulator does not model heating. A PWM pin is replaced by its duty-averaged voltage, so power from a PWM drive is under-reported: a 5 V square wave at 50 percent duty into 8 ohm really averages 1.6 W, but this check sees only the 2.5 V average (0.8 W) and stays quiet. Use a series resistor or an amplifier stage.`,
            nodeIds: [comp.id],
          });
        }
      } else if (comp.kind === 'buzzer-active') {
        // Net4web 5 V active buzzer: the sheet gives only a 30 mA maximum, so the draw is V / loadOhm with loadOhm 180 as an assumption (27.8 mA at 5 V).
        const loadOhm = Math.max(1, Number(props.loadOhm ?? 180));
        const onV = Number(props.minVoltage ?? 3);
        const maxV = Number(props.maxVoltage ?? 7);
        componentStates[comp.id].currentMa = Number(((vDiff / loadOhm) * 1000).toFixed(2));
        totalCurrentMa += (vDiff / loadOhm) * 1000;
        if (vDiff > maxV) {
          faults.push({
            id: `buzzer-over-voltage-${comp.id}`,
            severity: 'warning',
            title: `${comp.label ?? comp.id}: ${vDiff.toFixed(1)} V on a 5 V active buzzer`,
            detail: `The sheet gives an operating range of about 3 to ${maxV} V (5 V optimum) and a 30 mA maximum current. ${vDiff.toFixed(1)} V is above the ${maxV} V upper end of that range, so a real buzzer may be damaged. The sheet gives no absolute maximum rating.`,
            nodeIds: [comp.id],
          });
        }
      } else if (comp.kind === 'buzzer-passive') {
        // Murata PKM13EPYH4000-A0: a 5.5 nF disc, so no steady current (the stamp is a capacitor); nothing is added to the supply total, since only the small charge/discharge current of a drive signal flows.
        const maxIn = Number(props.maxInputV ?? 15);
        if (vDiff > maxIn) {
          faults.push({
            id: `buzzer-over-voltage-${comp.id}`,
            severity: 'warning',
            title: `${comp.label ?? comp.id}: ${vDiff.toFixed(1)} V on a piezo sounder`,
            detail: `The Murata PKM13EPYH4000-A0 sheet gives a maximum input of ${maxIn} V o-p (peak to peak). ${vDiff.toFixed(1)} V is above it, so a real disc may be damaged.`,
            nodeIds: [comp.id],
          });
        }
      } else if (vDiff > 1.5) totalCurrentMa += 12;
    } else if (def.behavior === 'logic-gate' && comp.kind !== 'uln2003a') {
      // 74HC00/04/08/32/86: the real outputs are solved above; this reports the levels. The CD4017 outputs come from the engine (counter state), the CD74HC4067 has no model.
      const gndV = nodeV[getNetIdx(pinEndpointKey(comp.id, 'GND'))];
      const vccV = nodeV[getNetIdx(pinEndpointKey(comp.id, 'VCC'))];
      if (GATE_FN[String(props.gateType ?? '')] && vccV - gndV >= HC_VCC_MIN) {
        // The solved (held) gate state per channel; the dead band holds, so there is no second threshold test here.
        const mine = gateList.filter((g) => g.id === comp.id);
        const gateOut: Record<number, boolean> = {};
        const gateOutMa: Record<number, number> = {};
        for (const g of mine) {
          const k = Number(g.key.slice(comp.id.length + 1));
          gateOut[k] = gateState.get(g.key) === true;
          // Output stage current: the internal source node to the pin through R_out. The sheet allows +/-25 mA continuous (SN74HC04 absolute maximum IO).
          const iMa = ((nodeV[g.nInt] - nodeV[g.nOut]) / R_OUT_74HC) * 1000;
          gateOutMa[k] = iMa; // signed: positive sources into the pin. Not added to totalCurrentMa: loads on the net count their own draw, and adding this branch would count the same current twice.
          if (Math.abs(iMa) > HC_IO_MAX_MA) {
            const hard = Math.abs(iMa) >= (0.7 * (vccV - gndV) / R_OUT_74HC) * 1000;
            const sourcing = iMa > 0;
            faults.push({
              id: `gate-output-${comp.id}-${k}`,
              severity: hard ? 'critical' : 'warning',
              title: `${comp.label ?? comp.id} output ${k}Y ${hard ? (sourcing ? 'shorted low or fighting another driver' : 'shorted high or fighting another driver') : 'overloaded'} (${Math.abs(iMa).toFixed(0)} mA)`,
              detail: `The ${sourcing ? 'high' : 'low'} output ${k}Y ${sourcing ? 'sources' : 'sinks'} ${Math.abs(iMa).toFixed(0)} mA through its modelled 47 ohm output stage. The TI sheet allows +/-25 mA continuous per output. ${hard ? 'This looks like a short to the opposite rail or two drivers fighting on one wire.' : 'The load is heavier than the sheet allows.'}`,
              nodeIds: [comp.id],
            });
          }
        }
        componentStates[comp.id].gateOut = gateOut;
        componentStates[comp.id].gateOutMa = gateOutMa;
        componentStates[comp.id].gate1Out = gateOut[1];
      }
    } else if (def.behavior === 'neopixel') {
      // WS2812B datasheet: each pixel draws ~1 mA quiescent plus up to 20 mA per lit channel
      // (60 mA full white). Live pixel colors come from the runtime via options; before the
      // first frame all pixels are off, so the part draws quiescent current only.
      const count = Math.max(1, Number(props.count ?? 1));
      let ma = count * 1;
      for (const [r, g, b] of (options.powerProbe ? undefined : options.neopixelPixels?.(comp.id)) ?? []) ma += ((r + g + b) / 255) * 20;
      totalCurrentMa += ma;
    } else {
      totalCurrentMa += def.typicalCurrentMa ?? 0;
    }
  }

  // Check 5V-to-3.3V logic mismatch warning on non-5V-tolerant pins
  for (const { board, def } of boardMap.values()) {
    if (def.operatingVoltage <= 3.6 && !def.fiveVoltTolerantDefault) {
      for (const pin of def.pins) {
        if (pin.type === 'vcc' || pin.type === 'gnd' || pin.fiveVoltTolerant) continue;
        const nIdx = getNetIdx(pinEndpointKey(board.id, pin.id));
        const v = nodeV[nIdx] ?? 0;
        if (v > 3.9) {
          faults.push({
            id: `overvolt-${board.id}-${pin.id}`,
            severity: 'warning',
            title: `5V Logic on 3.3V Pin (${board.id}:${pin.id})`,
            detail: `Pin ${pin.label} on ${def.shortName} is seeing ${v.toFixed(1)}V (>3.6V max). Add a 3.3V Level Shifter or divider.`,
            nodeIds: [board.id],
          });
        }
      }
    }
  }

  // Export final nodal voltages and pinStates
  const nodeVoltages: Record<string, number> = {};
  const pinStates: Record<string, PinRuntimeState> = {};

  for (const ep of allEndpoints) {
    const nIdx = getNetIdx(ep);
    if (floatingNodes.has(nIdx)) continue; // no DC path to ground: do not report made-up voltages
    // Node voltages are reported to 1 mV; with noise on they keep nanovolt precision, since thermal noise is far below 1 mV.
    const v = Number((nodeV[nIdx] ?? 0).toFixed(noiseOn ? 9 : 3));
    nodeVoltages[ep] = v;

    const [nodeId, pinId] = ep.split(':');
    const bEntry = boardMap.get(nodeId);
    let direction: PinRuntimeState['direction'] = 'passive';
    let pwmDuty = 0;
    if (bEntry) {
      const pDef = bEntry.def.pins.find((p) => p.id === pinId);
      const drv = lookupPinDrive(mcuPinDrives, nodeId, pinId, pDef?.gpioNumber);
      if (drv) {
        direction = drv.mode === 'pwm' ? 'pwm' : drv.mode === 'output' ? 'output' : 'input';
        pwmDuty = drv.pwmDuty;
      }
    }
    pinStates[ep] = {
      voltage: v,
      digitalHigh: v >= 1.65,
      direction,
      pwmDuty,
      currentMa: 0,
    };
  }

  const sourceCurrentsMa: Record<string, number> = {};
  sourceList.forEach((src, k) => {
    // Branch unknown = current leaving the + node through the source; delivered current is its negative.
    sourceCurrentsMa[src.label] = Number((-branchCurrents[k] * 1000).toFixed(2));
  });

  const totalPowerMw = totalCurrentMa * 3.8;
  return {
    nodeVoltages,
    pinStates,
    componentStates,
    faults,
    totalCurrentMa: Number(totalCurrentMa.toFixed(1)),
    totalPowerMw: Number(totalPowerMw.toFixed(1)),
    sourceCurrentsMa,
    ...(options.powerProbe ? { junctionMa: Object.fromEntries(junctionList.filter((j) => j.isLed).map((j) => [j.id, Math.max(0, j.isSat * (Math.exp(Math.min((nodeV[j.nA] - nodeV[j.nK]) / j.nVt, j.expMax ?? 80)) - 1) * 1000)])) } : {}),
  };
}

function lookupPinDrive(
  map: McuRuntimePinMap,
  boardId: string,
  pinId: string,
  gpioNumber?: number
): McuPinDriveState | undefined {
  if (map[`${boardId}:${pinId}`]) return map[`${boardId}:${pinId}`];
  if (gpioNumber !== undefined && map[`${boardId}:GPIO${gpioNumber}`]) {
    return map[`${boardId}:GPIO${gpioNumber}`];
  }
  return undefined;
}
