// NMEA 0183 helpers for the GPS part model. Pure functions. Accuracy label of the part that uses them: generic-model.

/** XOR of every character between '$' and '*', as two upper-case hex digits. */
export function nmeaChecksum(body: string): string {
  let x = 0;
  for (let i = 0; i < body.length; i++) x ^= body.charCodeAt(i) & 0xff;
  return x.toString(16).toUpperCase().padStart(2, '0');
}

export function nmeaSentence(body: string): string { return `$${body}*${nmeaChecksum(body)}\r\n`; }

/** True for `$body*CS\r\n` whose checksum matches its body. What a receiving program does before it trusts a sentence. */
export function nmeaValid(line: string): boolean {
  const m = /^\$([^*$\r\n]*)\*([0-9A-Fa-f]{2})\r?\n?$/.exec(line);
  return !!m && nmeaChecksum(m[1]) === m[2].toUpperCase();
}

function dm(deg: number, degDigits: number): string {
  const a = Math.abs(deg);
  let d = Math.floor(a);
  let min = Math.round((a - d) * 60 * 10000) / 10000;
  if (min >= 60) { d += 1; min = 0; } // 59.99995 minutes rounds to 60.0000: carry, never print an invalid minute field
  return `${String(d).padStart(degDigits, '0')}${min.toFixed(4).padStart(7, '0')}`;
}

export function nmeaLatLon(lat: number, lon: number): { lat: string; ns: 'N' | 'S'; lon: string; ew: 'E' | 'W' } {
  const la = Math.max(-90, Math.min(90, Number.isFinite(lat) ? lat : 0));
  const lo = Math.max(-180, Math.min(180, Number.isFinite(lon) ? lon : 0));
  return { lat: dm(la, 2), ns: la < 0 ? 'S' : 'N', lon: dm(lo, 3), ew: lo < 0 ? 'W' : 'E' };
}

/** hhmmss.ss of a simulated clock that starts at 12:00:00 when the part is powered. */
function utc(secondsSincePower: number): string {
  const s = (12 * 3600 + Math.max(0, Math.floor(secondsSincePower))) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}${String(s % 60).padStart(2, '0')}.00`;
}

export interface Position { lat: number; lon: number }

/** A position with a real latitude in [-90, 90] and longitude in [-180, 180]; a number or a plain numeric string. Anything else
    (missing, null, empty, text, NaN, out of range) is null: the part reports no fix instead of clamping it into one. */
export function validPosition(lat: unknown, lon: unknown): Position | null {
  const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN);
  const la = num(lat), lo = num(lon);
  return Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 ? { lat: la, lon: lo } : null;
}

/** GGA with fix quality 1, 8 satellites, HDOP 0.9, altitude 0.0: simulated constants, not a model of a receiver.
    With no position (null): quality 0, no position fields, 0 satellites, HDOP 99.99, the shape a receiver without a fix sends. */
export function buildGga(p: Position | null, secondsSincePower: number): string {
  if (!p) return nmeaSentence(`GPGGA,${utc(secondsSincePower)},,,,,0,00,99.99,,,,,,`);
  const l = nmeaLatLon(p.lat, p.lon);
  return nmeaSentence(`GPGGA,${utc(secondsSincePower)},${l.lat},${l.ns},${l.lon},${l.ew},1,08,0.9,0.0,M,0.0,M,,`);
}

/** RMC, status A (valid), speed and course 0.0, a fixed simulated date. With no position (null): status V, no position fields. */
export function buildRmc(p: Position | null, secondsSincePower: number): string {
  if (!p) return nmeaSentence(`GPRMC,${utc(secondsSincePower)},V,,,,,,,010125,,,N`);
  const l = nmeaLatLon(p.lat, p.lon);
  return nmeaSentence(`GPRMC,${utc(secondsSincePower)},A,${l.lat},${l.ns},${l.lon},${l.ew},0.0,0.0,010125,,,A`);
}
