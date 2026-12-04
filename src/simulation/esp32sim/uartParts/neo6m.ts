// NEO-6M GPS: transmit-only NMEA model. Accuracy label: generic-model. One GGA + RMC pair per second of ENGINE time (ref cycles), 9600
// baud, from the part's lat/lon props; without valid props (missing, non-numeric or out of range) it sends no-fix sentences (GGA quality 0, RMC status V). NOT modelled and not claimed: acquisition time, fix loss, UBX/NMEA configuration (what the
// board sends is counted and ignored), altitude, speed, course, real satellite data. Satellite count, HDOP and the clock are fixed
// simulated values. Its bytes reach the board only through the engine's rx_push hook (uartRoute.collectReplies): without the hook
// the router never calls take() and the part is receive-only. Windows, macOS and real hardware: UNVERIFIED.
import { registerUartPart, type UartPartContext, type UartPartModel } from '../uartPartRegistry';
import { buildGga, buildRmc, validPosition } from './nmea';

export const NEO6M_KIND = 'neo6m-gps';
export const NEO6M_ACCURACY = 'generic-model';
export const NEO6M_BAUD = 9600;

export class Neo6mModel implements UartPartModel {
  private next = 0; // engine cycle of the next pair; set on the first take() so power-on is time zero
  private started = false; private startCycle = 0;
  private loss = 0; private ignored = 0;
  constructor(private readonly ctx: UartPartContext) {}

  receive(bytes: Uint8Array): void { this.ignored += bytes.length; }
  ignoredBytes(): number { return this.ignored; }
  lost(): number { return this.loss; }

  take(nowCycle: number, maxBytes: number): { bytes: Uint8Array; baud: number } | null {
    if (!this.started) { this.started = true; this.startCycle = nowCycle; this.next = nowCycle + this.ctx.refHz; }
    if (nowCycle < this.next) return null;
    // one pair per second of engine time; a late step sends ONE pair (no burst of stale positions) and moves the schedule forward
    const behind = Math.floor((nowCycle - this.next) / this.ctx.refHz);
    this.next += (behind + 1) * this.ctx.refHz;
    const p = this.ctx.props?.() ?? {};
    const pos = validPosition(p.lat, p.lon); // null: no fix is reported (quality 0, status V), a bad or out-of-range position is never clamped into a fix
    const t = (nowCycle - this.startCycle) / this.ctx.refHz;
    const text = buildGga(pos, t) + buildRmc(pos, t);
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    if (bytes.length > maxBytes) { this.loss += bytes.length; return null; } // never a sentence cut in half by the part itself
    return { bytes, baud: NEO6M_BAUD };
  }
}

registerUartPart(NEO6M_KIND, (ctx) => new Neo6mModel(ctx));
