// SIM800L AT-command model. Accuracy label: generic-model. A small subset of V.250 AT behaviour: AT, ATE0/ATE1, AT+CSQ, AT+CPIN?,
// AT+CREG?, AT+CMGF, AT+CMGS (prompt, text, Ctrl-Z). Everything else answers ERROR. Baud: the catalog lists the 8 autobauding rates (SIM800 Hardware Design V1.09 section 2.1); the model does not require the host to send A/a first and does not check 8N1. Every value is a fixed SIMULATED constant, not a
// datasheet number. No network, no real SMS (the text is kept as a log and goes nowhere), no GPRS, no timing beyond one fixed simulated
// reply delay, replies use the baud the board uses, and a command ends only at a carriage return (a line feed alone never ends one). Bytes reach the board only through the engine's rx_push hook; without it the
// router never calls take() and the part is receive-only. Windows, macOS and real hardware: UNVERIFIED.
import { registerUartPart, type UartPartContext, type UartPartModel } from '../uartPartRegistry';

export const SIM800L_KIND = 'sim800l-gsm';
export const SIM800L_ACCURACY = 'generic-model';
/** Simulated delay between the last byte of a command and the start of its reply. A model choice, not a measured modem time. */
export const SIM800L_REPLY_DELAY_S = 0.01;
const LINE_MAX = 512;
const QUEUE_MAX_BYTES = 8192;
const SMS_TEXT_MAX = 1024;
const SMS_LOG_MAX = 64; // the log of sent messages keeps the first 64; later ones are counted in smsDropped()
const CR = 13, LF = 10, CTRL_Z = 0x1a, ESC = 0x1b;

type Out = { due: number; bytes: number[] };
const enc = (s: string) => Array.from(s, (c) => c.charCodeAt(0) & 0xff);

export class Sim800lModel implements UartPartModel {
  private line: number[] = []; private overflow = false;
  private echo = true; private textMode = false;
  private sms: { to: string; text: number[] } | null = null;
  private sent: { to: string; text: string }[] = [];
  private queue: Out[] = []; private qBytes = 0; // qBytes is kept in step with queue: a running sum, not a re-sum per byte
  private loss = 0; private inDrop = 0; private smsTotal = 0; private smsLost = 0;
  constructor(private readonly ctx: UartPartContext) {}

  /** Reply bytes dropped because the 8192-byte queue was full. One unit; discarded input is inputDropped(). */
  lost(): number { return this.loss; }
  inputDropped(): number { return this.inDrop; }
  smsDropped(): number { return this.smsLost; }
  queued(): number { return this.queuedBytes(); }
  sentSms(): { to: string; text: string }[] { return this.sent.map((s) => ({ ...s })); }
  queuedBytes(): number { return this.qBytes; }

  private push(due: number, text: string): void {
    const bytes = enc(text);
    if (this.queuedBytes() + bytes.length > QUEUE_MAX_BYTES) { this.loss += bytes.length; return; } // newest drops, counted
    this.queue.push({ due, bytes }); this.qBytes += bytes.length;
  }

  receive(bytes: Uint8Array, lastByteCycle: number, _ctx?: UartPartContext): void {
    const due = lastByteCycle + Math.ceil(SIM800L_REPLY_DELAY_S * this.ctx.refHz);
    for (const c of bytes) {
      if (this.sms) {
        if (this.echo) this.push(lastByteCycle, String.fromCharCode(c));
        if (c === CTRL_Z) {
          this.smsTotal++;
          if (this.sent.length < SMS_LOG_MAX) this.sent.push({ to: this.sms.to, text: String.fromCharCode(...this.sms.text) }); else this.smsLost++;
          this.sms = null;
          this.push(due, `\r\n+CMGS: ${this.smsTotal}\r\n\r\nOK\r\n`);
        } else if (c === ESC) { this.sms = null; } // cancelled: no log, no +CMGS claimed
        else if (this.sms.text.length < SMS_TEXT_MAX) this.sms.text.push(c); else this.inDrop++;
        continue;
      }
      if (this.echo) this.push(lastByteCycle, String.fromCharCode(c));
      if (c === LF) continue;
      if (c !== CR) {
        if (this.line.length < LINE_MAX) this.line.push(c); else { this.overflow = true; this.inDrop++; }
        continue;
      }
      const text = String.fromCharCode(...this.line).trim(); const over = this.overflow;
      this.line = []; this.overflow = false;
      if (over) { this.push(due, '\r\nERROR\r\n'); continue; }
      if (text === '') continue;
      this.command(text, due);
    }
  }

  private command(text: string, due: number): void {
    const u = text.toUpperCase();
    const ok = (info?: string) => this.push(due, `\r\n${info ? `${info}\r\n\r\n` : ''}OK\r\n`);
    const err = () => this.push(due, '\r\nERROR\r\n');
    if (u === 'AT') return ok();
    if (u === 'ATE0') { this.echo = false; return ok(); }
    if (u === 'ATE1') { this.echo = true; return ok(); }
    if (u === 'AT+CSQ') return ok('+CSQ: 20,0');
    if (u === 'AT+CPIN?') return ok('+CPIN: READY');
    if (u === 'AT+CREG?') return ok('+CREG: 0,1');
    if (u === 'AT+CMGF=1') { this.textMode = true; return ok(); }
    if (u === 'AT+CMGF=0') { this.textMode = false; return ok(); }
    const m = /^AT\+CMGS="([^"]{1,32})"$/.exec(text.replace(/^at/i, 'AT'));
    if (m && this.textMode) { this.sms = { to: m[1], text: [] }; this.push(due, '\r\n> '); return; }
    err();
  }

  take(nowCycle: number, maxBytes: number): { bytes: Uint8Array; baud: number } | null {
    const out: number[] = [];
    this.queue.sort((x, y) => x.due - y.due); // stable: an echo typed after a command's reply was queued still goes out in time order
    // whole replies only, in order, those that are due; one that does not fit waits (and blocks later ones: order is kept)
    while (this.queue.length && this.queue[0].due <= nowCycle && out.length + this.queue[0].bytes.length <= maxBytes) { const o = this.queue.shift()!; this.qBytes -= o.bytes.length; for (const x of o.bytes) out.push(x); }
    return out.length ? { bytes: Uint8Array.from(out), baud: this.ctx.baud } : null;
  }
}

registerUartPart(SIM800L_KIND, (ctx) => new Sim800lModel(ctx));
