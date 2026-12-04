// DFPlayer Mini serial-frame model. Accuracy label: generic-model. 10-byte frames 7E FF 06 CMD FB P1 P2 CKH CKL EF at 9600 baud.
// Modelled: play track, play, pause, stop, next, previous, volume (0..30), reset, status and volume queries, 0x41 acknowledgement when
// feedback is requested. NOT modelled: any audio, an SD card or its files, folders, the equalizer, the busy pin, the power-up 0x3F
// frame. Play (0x0D) with no track selected is acknowledged when feedback is asked for and changes nothing. DFR0299 V1.0 section 3.3.3 says the ACK shows the module 'has been successfully received data sent by the MCU and process immediately'; the datasheet does not define the no-track state, so no behavior is claimed beyond the acknowledgement and no 0x40 error frame is sent. Section 3.3.4 in the V1.0 text shows the busy (00) and incomplete-frame (01) error frames; the DFPlayer Mini Manual's 3.3.4 table also lists verification error (02). Real-module behavior: UNVERIFIED. Play track 0 is rejected: no state change and no acknowledgement (counted). Replies are always sent at a fixed 9600 baud, whatever baud the board uses. A command it does not know gets no reply (real error frames are not claimed). Bytes reach the board only through the engine's
// rx_push hook; without it the router never calls take() and the part is receive-only. Windows, macOS and real hardware: UNVERIFIED.
import { registerUartPart, type UartPartContext, type UartPartModel } from '../uartPartRegistry';

export const DFPLAYER_KIND = 'dfplayer-mp3';
export const DFPLAYER_ACCURACY = 'generic-model';
export const DF_BAUD = 9600;
/** Simulated delay between the last byte of a frame and the start of its reply. A model choice, not a measured time. */
export const DFPLAYER_REPLY_DELAY_S = 0.01;
const QUEUE_MAX_BYTES = 8192;
const VOLUME_MAX = 30;

/** 16-bit two's complement of the sum of bytes 1..6 (version, length, command, feedback, parameter high and low). */
export function dfChecksum(b: ArrayLike<number>): number {
  let s = 0; for (let i = 0; i < b.length; i++) s += b[i];
  return (0x10000 - (s & 0xffff)) & 0xffff;
}

export function dfFrame(cmd: number, param: number, fb: number): Uint8Array {
  const body = [0xff, 0x06, cmd & 0xff, fb & 0xff, (param >> 8) & 0xff, param & 0xff];
  const ck = dfChecksum(body);
  return Uint8Array.from([0x7e, ...body, ck >> 8, ck & 0xff, 0xef]);
}

/** A complete valid frame, or null: wrong length, start, version, length byte, end byte or checksum. */
export function dfParse(b: ArrayLike<number>): { cmd: number; fb: number; param: number } | null {
  if (b.length !== 10 || b[0] !== 0x7e || b[1] !== 0xff || b[2] !== 0x06 || b[9] !== 0xef) return null;
  const body = Array.from({ length: 6 }, (_, i) => b[1 + i]);
  if (dfChecksum(body) !== ((b[7] << 8) | b[8])) return null;
  return { cmd: b[3], fb: b[4], param: (b[5] << 8) | b[6] };
}

type Out = { due: number; bytes: Uint8Array };

export class DfplayerModel implements UartPartModel {
  private buf: number[] = []; private queue: Out[] = []; private qBytes = 0; private loss = 0; private bad = 0; private unknown = 0; private rejected = 0;
  private vol = VOLUME_MAX; private track = 0; private playing = false; private paused = false;
  constructor(private readonly ctx: UartPartContext) {}

  lost(): number { return this.loss; }
  badFrames(): number { return this.bad; }
  unknownCommands(): number { return this.unknown; }
  rejectedCommands(): number { return this.rejected; }
  queued(): number { return this.queuedBytes(); }
  queuedBytes(): number { return this.qBytes; }
  state(): { volume: number; track: number; playing: boolean; paused: boolean } { return { volume: this.vol, track: this.track, playing: this.playing, paused: this.paused }; }

  private send(due: number, f: Uint8Array): void {
    if (this.queuedBytes() + f.length > QUEUE_MAX_BYTES) { this.loss += f.length; return; }
    this.queue.push({ due, bytes: f }); this.qBytes += f.length;
  }

  receive(bytes: Uint8Array, lastByteCycle: number, _ctx?: UartPartContext): void {
    const due = lastByteCycle + Math.ceil(DFPLAYER_REPLY_DELAY_S * this.ctx.refHz);
    for (const c of bytes) {
      if (!this.buf.length && c !== 0x7e) continue; // bytes between frames are skipped
      this.buf.push(c);
      if (this.buf.length < 10) continue;
      const f = dfParse(this.buf);
      if (f) { this.buf = []; this.command(f, due); continue; }
      this.bad++;
      // resync: drop the start byte and keep whatever follows from the next 0x7E on, so one bad frame never eats the next good one
      const rest = this.buf.slice(1); const k = rest.indexOf(0x7e);
      this.buf = k < 0 ? [] : rest.slice(k);
    }
  }

  private command(f: { cmd: number; fb: number; param: number }, due: number): void {
    const ack = () => { if (f.fb === 1) this.send(due, dfFrame(0x41, 0, 0)); };
    switch (f.cmd) {
      case 0x01: this.track += 1; this.playing = true; this.paused = false; return ack();
      case 0x02: this.track = Math.max(1, this.track - 1); this.playing = true; this.paused = false; return ack();
      case 0x03: if (f.param === 0) { this.rejected++; return; } /* track 0 does not exist: no state change, no ACK */ this.track = f.param; this.playing = true; this.paused = false; return ack();
      case 0x06: this.vol = Math.min(VOLUME_MAX, f.param); return ack();
      case 0x0c: this.vol = VOLUME_MAX; this.track = 0; this.playing = false; this.paused = false; return ack();
      case 0x0d: if (this.track > 0 || this.paused) { this.playing = true; this.paused = false; } return ack();
      case 0x0e: if (this.playing) { this.playing = false; this.paused = true; } return ack();
      case 0x16: this.playing = false; this.paused = false; return ack();
      case 0x42: this.send(due, dfFrame(0x42, this.playing ? 1 : this.paused ? 2 : 0, 0)); return;
      case 0x43: this.send(due, dfFrame(0x43, this.vol, 0)); return;
      default: this.unknown++; // no reply: an error frame would be invented
    }
  }

  take(nowCycle: number, maxBytes: number): { bytes: Uint8Array; baud: number } | null {
    this.queue.sort((a, b) => a.due - b.due);
    const out: number[] = [];
    while (this.queue.length && this.queue[0].due <= nowCycle && out.length + this.queue[0].bytes.length <= maxBytes) { const o = this.queue.shift()!; this.qBytes -= o.bytes.length; for (const x of o.bytes) out.push(x); }
    return out.length ? { bytes: Uint8Array.from(out), baud: DF_BAUD } : null;
  }
}

registerUartPart(DFPLAYER_KIND, (ctx) => new DfplayerModel(ctx));
