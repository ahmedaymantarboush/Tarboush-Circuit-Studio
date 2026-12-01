// Exact rational arithmetic on bigints, for cycle-exact edge placement with integer carry.
// Every value is normalized (d > 0, gcd(|n|, d) = 1) so repeated adds cannot grow unboundedly.

export interface Rational { n: bigint; d: bigint }

export function bgcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) { const t = a % b; a = b; b = t; }
  return a || 1n;
}

export function ratNorm(r: Rational): Rational {
  if (r.d < 0n) return ratNorm({ n: -r.n, d: -r.d });
  if (r.n === 0n) return { n: 0n, d: 1n };
  const g = bgcd(r.n, r.d);
  return { n: r.n / g, d: r.d / g };
}

export function ratFromInt(n: number | bigint): Rational {
  if (typeof n === 'number' && !Number.isSafeInteger(n)) throw new Error('ratFromInt: not a safe integer');
  return { n: BigInt(n), d: 1n };
}

/** Exact dyadic value of an f64 (every finite f64 is an exact binary fraction). */
export function ratFromF64(x: number): Rational {
  if (!Number.isFinite(x)) throw new Error('ratFromF64: not finite');
  if (x === 0) return { n: 0n, d: 1n };
  if (Number.isSafeInteger(x)) return { n: BigInt(x), d: 1n };
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, x);
  const bits = buf.getBigUint64(0);
  const sign = (bits >> 63n) !== 0n ? -1n : 1n;
  const exp = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  let mant: bigint;
  let e: number;
  if (exp === 0) { mant = frac; e = -1074; } // subnormal
  else { mant = frac | (1n << 52n); e = exp - 1075; } // exp - 1023 - 52
  const m = sign * mant;
  return ratNorm(e >= 0 ? { n: m << BigInt(e), d: 1n } : { n: m, d: 1n << BigInt(-e) });
}

export function ratAdd(a: Rational, b: Rational): Rational {
  return ratNorm({ n: a.n * b.d + b.n * a.d, d: a.d * b.d });
}

export function ratMul(a: Rational, b: Rational): Rational {
  return ratNorm({ n: a.n * b.n, d: a.d * b.d });
}

/** -1, 0 or 1. */
export function ratCmp(a: Rational, b: Rational): number {
  const l = a.n * b.d;
  const r = b.n * a.d;
  return l < r ? -1 : l > r ? 1 : 0;
}

/** floor(n / d) for d > 0 (true floor, not truncation). */
export function ratFloorDiv(r: Rational): bigint {
  const q = r.n / r.d;
  return r.n < 0n && r.n % r.d !== 0n ? q - 1n : q;
}

/** floor(r) clamped into the safe-integer range. */
export function ratFloorToNumber(r: Rational): number {
  const v = ratFloorDiv(r);
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) return Number.MAX_SAFE_INTEGER;
  if (v < BigInt(-Number.MAX_SAFE_INTEGER)) return -Number.MAX_SAFE_INTEGER;
  return Number(v);
}
