import type { BoardDefinition, ComponentDefinition, TcsComponent, TcsProject } from '../../types/circuit';
import { getComponentDefinition } from '../../catalog/componentCatalog';
import { buildNets } from './factory';
import { getHostSpeakerSink, SPEAKER_RATE_HZ, type HostSpeakerSink } from '../../services/hostSpeaker';
import { getHostAudioSource, INMP441_RATE_HZ, type HostAudioSource } from '../../services/hostAudio';

/** What the firmware configured on an I2S port (legacy `i2s_*`, ESP-IDF 5 std channel, ...). */
export interface I2sFormat {
  sampleRate: number;
  /** slot width on the wire: 16, 24 or 32 */
  bits: number;
  /** which slot(s) the frame carries */
  slots: 'left' | 'right' | 'stereo';
}

export interface I2sPins {
  bclk?: number;
  ws?: number;
  din?: number;
  dout?: number;
}

/** Live numbers a part publishes (shown in the properties dialog and on the part artwork). */
export type AudioState = Record<string, number | boolean>;

const FULL_SCALE_24 = 2 ** 23;

/** Deterministic pseudo-noise so tests and replays are repeatable. */
class Noise {
  private x = 0x2545f491;
  next(): number {
    // xorshift32 → uniform [-1, 1)
    this.x ^= this.x << 13; this.x >>>= 0;
    this.x ^= this.x >>> 17;
    this.x ^= this.x << 5; this.x >>>= 0;
    return (this.x / 0xffffffff) * 2 - 1;
  }
}

/**
 * INMP441 (TDK InvenSense): 24-bit I2S MEMS microphone. Datasheet: sensitivity −26 dBFS @ 94 dB SPL, SNR 61 dBA,
 * AOP 120 dB SPL (= 0 dBFS), data MSB-first in the slot chosen by L/R (GND = left / WS low, VDD = right / WS high);
 * the unselected slot is tri-stated, so the receiver reads zeros there.
 */
/** INMP441 startup: zero output for the first 2^18 SCK cycles after power-up; a WS frame is 64 SCK cycles, so 4096 frames at any rate (datasheet, Startup). */
export const INMP441_STARTUP_FRAMES = 2 ** 18 / 64;

export class Inmp441 {
  private phase = 0;
  /** Frames delivered since power-up (the router drops the mic when VDD is lost, which restarts this). */
  private frames = 0;
  private noise = new Noise();
  lastLevelDbfs = -120;
  /** True while the last read came from the host microphone instead of the simulated tone. */
  hostActive = false;
  private lp = new LowPass4();

  constructor(
    private props: () => { toneHz: number; soundLevelDbSpl: number },
    readonly channel: 'left' | 'right',
    /** The host microphone for this part, when one is live. Samples are limited to what the real chip does. */
    private host?: () => { source: HostAudioSource; gainDb: number } | undefined,
  ) {}

  /** One frame delivered. True once startup is over. The counter stops one past readiness, so it stays small. */
  private tick(): boolean {
    const warm = this.frames >= INMP441_STARTUP_FRAMES;
    if (this.frames <= INMP441_STARTUP_FRAMES) this.frames++;
    return warm;
  }

  /** Linear amplitude (fraction of full scale) of the acoustic input. */
  amplitude(): number {
    const { soundLevelDbSpl } = this.props();
    return Math.min(1, 10 ** ((soundLevelDbSpl - 94) / 20) * 10 ** (-26 / 20));
  }

  /** Samples as the receiver sees them: `count` slot words (stereo frames count both slots). */
  read(count: number, fmt: I2sFormat): number[] {
    const h = this.host?.();
    this.hostActive = !!h;
    if (h) return this.readHost(count, fmt, h);
    const { toneHz } = this.props();
    const amp = this.amplitude();
    const noiseAmp = 10 ** (-87 / 20); // −26 dBFS − 61 dB SNR
    const out: number[] = [];
    const wantLeft = fmt.slots !== 'right';
    const wantRight = fmt.slots !== 'left';
    const perFrame = fmt.slots === 'stereo' ? 2 : 1;
    const frames = Math.ceil(count / perFrame);
    for (let f = 0; f < frames && out.length < count; f++) {
      const warm = this.tick();
      const s = warm ? amp * Math.sin(2 * Math.PI * toneHz * (this.phase++ / fmt.sampleRate)) + noiseAmp * this.noise.next() : 0;
      const clipped = Math.max(-1, Math.min(1, s));
      const word = this.word(clipped, fmt.bits);
      for (const slot of ['left', 'right'] as const) {
        if (slot === 'left' && !wantLeft) continue;
        if (slot === 'right' && !wantRight) continue;
        if (out.length >= count) break;
        out.push(slot === this.channel ? word : 0);
      }
    }
    this.lastLevelDbfs = amp > 0 && this.frames > INMP441_STARTUP_FRAMES ? 20 * Math.log10(amp) : -120;
    return out;
  }

  /**
   * Host audio, shaped like the chip: only 7.8-50 kHz word select (else no output), 15 kHz passband (0.423 x fS at low
   * rates), user-set gain (generic-model: no calibrated SPL on a host mic), -87 dBFS noise floor, clipping at full
   * scale, 24-bit words in the chosen slot, mono.
   */
  private readHost(count: number, fmt: I2sFormat, h: { source: HostAudioSource; gainDb: number }): number[] {
    const perFrame = fmt.slots === 'stereo' ? 2 : 1;
    const frames = Math.ceil(count / perFrame);
    const inRange = fmt.sampleRate >= INMP441_RATE_HZ.min && fmt.sampleRate <= INMP441_RATE_HZ.max;
    // The startup frames output zero and do not drain the host ring (it is a real-time buffer; the source is read only for the frames after startup).
    const skip = Math.min(frames, Math.max(0, INMP441_STARTUP_FRAMES - this.frames));
    const x = new Float32Array(frames);
    if (inRange && frames > skip) x.set(h.source.read(frames - skip, fmt.sampleRate), skip);
    this.lp.setCutoff(Math.min(15000, 0.423 * fmt.sampleRate), fmt.sampleRate);
    const gain = 10 ** (h.gainDb / 20);
    const noiseAmp = 10 ** (-87 / 20);
    const out: number[] = [];
    let sumSq = 0;
    for (let f = 0; f < frames && out.length < count; f++) {
      let word = 0;
      if (!this.tick()) {
        // still starting up: zero output
      } else if (inRange) {
        const s = Math.max(-1, Math.min(1, this.lp.process(x[f]) * gain + noiseAmp * this.noise.next()));
        sumSq += s * s;
        word = this.word(s, fmt.bits);
      }
      for (const slot of ['left', 'right'] as const) {
        if ((slot === 'left' && fmt.slots === 'right') || (slot === 'right' && fmt.slots === 'left')) continue;
        if (out.length >= count) break;
        out.push(slot === this.channel ? word : 0);
      }
    }
    const rms = Math.sqrt(sumSq / Math.max(1, frames));
    this.lastLevelDbfs = rms > 0 ? 20 * Math.log10(rms) : -120;
    return out;
  }

  /** 24-bit two's-complement sample placed MSB-first in a `bits`-wide slot (as ESP32 captures it). */
  private word(v: number, bits: number): number {
    const s24 = Math.round(v * (FULL_SCALE_24 - 1));
    if (bits >= 32) return (s24 << 8) | 0; // 24 data bits + 8 zero bits, signed 32
    if (bits === 24) return s24;
    return s24 >> 8; // 16-bit slot keeps the top 16 bits
  }
}

/** 4th-order Butterworth low-pass (two biquads), state kept across reads. */
class LowPass4 {
  private fc = 0;
  private fs = 0;
  private c: Array<[number, number, number, number, number]> = [];
  private z: Array<[number, number]> = [[0, 0], [0, 0]];
  setCutoff(fc: number, fs: number) {
    if (fc === this.fc && fs === this.fs) return;
    this.fc = fc; this.fs = fs;
    const k = Math.tan((Math.PI * Math.min(fc, fs * 0.49)) / fs);
    this.c = [0.5412, 1.3066].map((q) => {
      const norm = 1 / (1 + k / q + k * k);
      const b0 = k * k * norm;
      return [b0, 2 * b0, b0, 2 * (k * k - 1) * norm, (1 - k / q + k * k) * norm] as [number, number, number, number, number];
    });
  }
  process(x: number): number {
    let v = x;
    for (let i = 0; i < 2; i++) {
      const [b0, b1, b2, a1, a2] = this.c[i];
      const z = this.z[i];
      const y = b0 * v + z[0];
      z[0] = b1 * v - a1 * y + z[1];
      z[1] = b2 * v - a2 * y;
      v = y;
    }
    return v;
  }
}

/** MAX98357A turn-on time, typical (datasheet: 7 ms typ, 7.5 ms max). */
const AMP_TURN_ON_S = 0.007;

export type AmpMode = 'shutdown' | 'mix' | 'left' | 'right';

/**
 * MAX98357A: I2S class-D amplifier. SD_MODE: <0.16 V shutdown, 0.16–0.77 V (L+R)/2, 0.77–1.4 V right, >1.4 V left.
 * GAIN pin: 15 dB (100k to GND), 12 dB (GND), 9 dB (open), 6 dB (VDD), 3 dB (100k to VDD).
 */
export class Max98357a {
  state: AudioState = { active: false, shutdown: false, gainDb: 9, rmsDbfs: -120, peakDbfs: -120, freqHz: 0, clipping: false, buffers: 0 };

  /** Seconds of audio since the amp last left shutdown or power loss, capped at the turn-on time. Time, not frames, so a sample-rate change keeps what already passed. */
  private onSeconds = 0;

  constructor(private env: { mode: () => AmpMode; gainDb: () => number; vdd: () => number }, private sink?: () => HostSpeakerSink | undefined) {}

  /**
   * Hand the amp output to the host speaker, when one is live. Generic-model gain: relative to the 3 dB setting (the
   * real output level depends on supply and speaker, which a host speaker does not have). Clipped at full scale here;
   * the host-side limiter (hostSpeaker.ts) then caps what the user hears.
   */
  private toHost(out: number[], sampleRate: number, gainDb: number): void {
    const sink = this.sink?.();
    const inRange = sampleRate >= SPEAKER_RATE_HZ.min && sampleRate <= SPEAKER_RATE_HZ.max;
    this.state.rateOutOfRange = !inRange;
    if (!sink || !sink.live() || !inRange) return;
    const g = 10 ** ((gainDb - 3) / 20);
    sink.play(Float32Array.from(out, (v) => Math.max(-1, Math.min(1, v * g))), sampleRate);
  }

  consume(samples: number[], fmt: I2sFormat): void {
    const mode = this.env.mode();
    const vdd = this.env.vdd();
    const gainDb = this.env.gainDb();
    const powered = vdd >= 2.5 && vdd <= 5.5;
    this.state = { ...this.state, gainDb, shutdown: mode === 'shutdown', active: false };
    if (!powered || mode === 'shutdown') this.onSeconds = 0;
    if (!powered || mode === 'shutdown' || samples.length === 0) {
      this.state.rmsDbfs = -120; this.state.peakDbfs = -120; this.state.freqHz = 0; this.state.clipping = false;
      return;
    }
    const scale = fmt.bits >= 32 ? 2 ** 31 : fmt.bits === 24 ? 2 ** 23 : 2 ** 15;
    const left: number[] = [];
    const right: number[] = [];
    if (fmt.slots === 'stereo') for (let i = 0; i + 1 < samples.length; i += 2) { left.push(samples[i] / scale); right.push(samples[i + 1] / scale); }
    else for (const s of samples) (fmt.slots === 'left' ? left : right).push(s / scale);
    const l = left.length ? left : right.map(() => 0);
    const r = right.length ? right : left.map(() => 0);
    const n = Math.min(l.length, r.length) || l.length;
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(mode === 'left' ? l[i] : mode === 'right' ? r[i] : (l[i] + r[i]) / 2);

    // Turn-on time 7 ms typ (datasheet, Electrical Characteristics): the first ceil(0.007 x fs) frames after leaving shutdown are not output.
    const mute = Math.min(out.length, Math.max(0, Math.ceil((AMP_TURN_ON_S - this.onSeconds) * fmt.sampleRate - 1e-9)));
    this.onSeconds = Math.min(AMP_TURN_ON_S, this.onSeconds + out.length / fmt.sampleRate);
    for (let i = 0; i < mute; i++) out[i] = 0;
    this.toHost(out, fmt.sampleRate, gainDb);
    if (mute >= out.length) {
      this.state.rmsDbfs = -120; this.state.peakDbfs = -120; this.state.freqHz = 0; this.state.clipping = false;
      return;
    }
    out.splice(0, mute);

    const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const rms = Math.sqrt(out.reduce((a, v) => a + v * v, 0) / Math.max(1, out.length));
    let crossings = 0;
    for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 !== out[i] < 0) crossings++;
    const seconds = out.length / fmt.sampleRate;
    this.state = {
      ...this.state,
      active: true,
      rmsDbfs: rms > 0 ? 20 * Math.log10(rms) : -120,
      peakDbfs: peak > 0 ? 20 * Math.log10(peak) : -120,
      freqHz: seconds > 0 ? Math.round(crossings / 2 / seconds) : 0,
      clipping: peak >= 0.999,
      buffers: (this.state.buffers as number) + 1,
    };
  }
}

interface Ctx {
  project: () => TcsProject;
  voltage: (compId: string, pinId: string) => number;
  customComponents: ComponentDefinition[];
}

/** Routes a board's I2S port to the INMP441 / MAX98357A parts whose pins are actually wired to it (and powered). */
export class I2sRouter {
  private mics = new Map<string, Inmp441>();
  private amps = new Map<string, Max98357a>();

  constructor(private ctx: Ctx, private boardId: string, private boardDef: BoardDefinition) {}

  private pinId(gpio: number | undefined): string | undefined {
    return gpio === undefined || gpio < 0 ? undefined : this.boardDef.pins.find((p) => p.gpioNumber === gpio)?.id;
  }

  private prop(c: TcsComponent, def: ComponentDefinition, key: string, d: number) {
    const v = c.props?.[key] ?? def.defaultProps[key];
    return typeof v === 'number' ? v : d;
  }

  private find(kind: string) {
    const project = this.ctx.project();
    return { project, net: buildNets(project), comps: project.components.filter((c) => c.kind === kind) };
  }

  /** Microphone data for the port's RX pins, or null when no powered mic is wired to BCLK/WS/DIN. */
  read(pins: I2sPins, count: number, fmt: I2sFormat): number[] | null {
    const b = this.pinId(pins.bclk), w = this.pinId(pins.ws), d = this.pinId(pins.din);
    if (!b || !w || !d) return null;
    const { project, net, comps } = this.find('inmp441');
    for (const c of comps) {
      const same = (pin: string, boardPin: string) => net(c.id, pin) === net(this.boardId, boardPin);
      if (!same('SCK', b) || !same('WS', w) || !same('SD', d)) continue;
      const vdd = this.ctx.voltage(c.id, 'VDD');
      if (vdd < 1.6) { this.mics.delete(c.id); continue; } // unpowered: no clock-synchronised output, and the next power-up starts again
      const def = getComponentDefinition(c.kind, this.ctx.customComponents);
      // L/R strapped to the supply net → right slot; to ground (or floating, internal low) → left.
      const lr = net(c.id, 'L/R');
      const right = lr === net(c.id, 'VDD') && project.wires.some((x) => [x.from, x.to].some((e) => e.nodeId === c.id && e.pinId === 'L/R'));
      const channel: 'left' | 'right' = right ? 'right' : 'left';
      let mic = this.mics.get(c.id);
      if (!mic || mic.channel !== channel) {
        const partId = c.id;
        mic = new Inmp441(() => ({
          toneHz: this.prop(this.ctx.project().components.find((x) => x.id === c.id) ?? c, def, 'toneHz', 440),
          soundLevelDbSpl: this.prop(this.ctx.project().components.find((x) => x.id === c.id) ?? c, def, 'soundLevelDbSpl', 70),
        }), channel, () => {
          const h = getHostAudioSource(partId);
          return h && h.source.live() ? { source: h.source, gainDb: h.gainDb() } : undefined;
        });
        this.mics.set(c.id, mic);
      }
      return mic.read(count, fmt);
    }
    return null;
  }

  /** Deliver samples written by the firmware to every powered MAX98357A wired to BCLK/WS/DOUT. */
  write(pins: I2sPins, samples: number[], fmt: I2sFormat): void {
    const b = this.pinId(pins.bclk), w = this.pinId(pins.ws), d = this.pinId(pins.dout);
    if (!b || !w || !d) return;
    const { project, net, comps } = this.find('max98357a');
    for (const c of comps) {
      const same = (pin: string, boardPin: string) => net(c.id, pin) === net(this.boardId, boardPin);
      if (!same('BCLK', b) || !same('LRC', w) || !same('DIN', d)) continue;
      let amp = this.amps.get(c.id);
      if (!amp) {
        const ampId = c.id;
        amp = new Max98357a({
          mode: () => this.ampMode(c.id),
          gainDb: () => this.ampGain(c.id),
          vdd: () => this.ctx.voltage(c.id, 'VIN'),
        }, () => getHostSpeakerSink(ampId));
        this.amps.set(c.id, amp);
      }
      amp.consume(samples, fmt);
    }
    void project;
  }

  private wired(compId: string, pinId: string): boolean {
    return this.ctx.project().wires.some((x) => [x.from, x.to].some((e) => e.nodeId === compId && e.pinId === pinId));
  }

  /** Is there a resistor between `pin`'s net and the net of `other`? (the 100 kΩ gain / mode straps) */
  private resistorTo(compId: string, pin: string, other: string): boolean {
    const project = this.ctx.project();
    const net = buildNets(project);
    const a = net(compId, pin), o = net(compId, other);
    return project.components.some((r) => r.kind === 'resistor' && ((net(r.id, 'A') === a && net(r.id, 'B') === o) || (net(r.id, 'B') === a && net(r.id, 'A') === o)));
  }

  private ampGain(id: string): number {
    if (!this.wired(id, 'GAIN')) return 9;
    const net = buildNets(this.ctx.project());
    const g = net(id, 'GAIN');
    if (g === net(id, 'GND')) return 12;
    if (g === net(id, 'VIN')) return 6;
    if (this.resistorTo(id, 'GAIN', 'GND')) return 15;
    if (this.resistorTo(id, 'GAIN', 'VIN')) return 3;
    return 9;
  }

  private ampMode(id: string): AmpMode {
    // The breakout board pulls SD up through 1 MΩ: floating = (L+R)/2.
    if (!this.wired(id, 'SD')) return 'mix';
    const net = buildNets(this.ctx.project());
    const sd = net(id, 'SD');
    if (this.resistorTo(id, 'SD', 'VIN')) return 'right'; // 100 kΩ to VIN → 0.77–1.4 V window
    if (sd === net(id, 'GND')) return 'shutdown';
    const v = this.ctx.voltage(id, 'SD');
    return v < 0.16 ? 'shutdown' : v < 0.77 ? 'mix' : v < 1.4 ? 'right' : 'left';
  }

  /** Everything the parts want shown, keyed by component id. */
  snapshot(): Record<string, AudioState> {
    const out: Record<string, AudioState> = {};
    for (const [id, m] of this.mics) out[id] = { active: true, levelDbfs: Math.round(m.lastLevelDbfs * 10) / 10, rightSlot: m.channel === 'right', hostMic: m.hostActive };
    for (const [id, a] of this.amps) out[id] = { ...a.state };
    return out;
  }
}
