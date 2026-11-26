// Build-time step for the esp32sim engine: declare a linear-memory MAXIMUM in the module itself.
//
// The pinned engine is built without one, so a runaway guest could grow its memory until the browser or OS gives up. A WebAssembly
// module that declares a maximum cannot grow past it, in any runtime, and the same limit applies to the JIT modules that share
// the memory. This rewrites only the memory section's limits (one memory, flag byte plus an added maximum), keeps every other
// byte, and the result is checked again by readMemoryLimits. It is not a download and adds no code. Pure node, no dependencies.

const MAGIC = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];

function readLeb(b, p) {
  let v = 0, s = 0, c;
  do { if (p >= b.length || s > 28) throw new Error('bad LEB128'); c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128);
  return [v, p];
}
const lebBytes = (n) => { const o = []; do { let x = n & 127; n = Math.floor(n / 128); if (n) x |= 128; o.push(x); } while (n); return o; };

/** Locates the memory section. Returns { start, end, min, max, flags } for the module's single defined memory. */
export function readMemoryLimits(bytes) {
  const b = bytes;
  if (b.length < 8 || MAGIC.some((x, i) => b[i] !== x)) throw new Error('not a WebAssembly binary');
  let p = 8;
  while (p < b.length) {
    const secStart = p;
    const id = b[p++];
    let size; [size, p] = readLeb(b, p);
    const end = p + size;
    if (end > b.length) throw new Error('truncated section');
    if (id === 5) {
      let r = p, n; [n, r] = readLeb(b, r);
      if (n !== 1) throw new Error(`expected exactly one memory, found ${n}`);
      const flags = b[r++];
      if (flags !== 0 && flags !== 1) throw new Error(`unsupported memory limits flags ${flags} (shared or 64-bit memory)`);
      let min; [min, r] = readLeb(b, r);
      let max = null;
      if (flags === 1) [max, r] = readLeb(b, r);
      if (r !== end) throw new Error('memory section has trailing bytes');
      return { secStart, start: p, end, min, max, flags };
    }
    p = end;
  }
  throw new Error('module defines no memory');
}

/** Returns a copy of the module whose memory declares `maxPages` as its maximum. Refuses a smaller existing maximum to be raised. */
export function setMemoryMax(bytes, maxPages) {
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 65536) throw new Error('maxPages must be an integer 1..65536');
  const m = readMemoryLimits(bytes);
  if (m.min > maxPages) throw new Error(`initial memory ${m.min} pages is already above the ${maxPages} page maximum`);
  if (m.max !== null) {
    if (m.max > maxPages) throw new Error(`module already declares a maximum of ${m.max} pages, above ${maxPages}`);
    return new Uint8Array(bytes); // already declared and within the limit
  }
  const payload = [1, 1, ...lebBytes(m.min), ...lebBytes(maxPages)];
  const out = [...bytes.subarray(0, m.secStart), 5, ...lebBytes(payload.length), ...payload];
  const head = Uint8Array.from(out);
  const tail = bytes.subarray(m.end);
  const res = new Uint8Array(head.length + tail.length);
  res.set(head, 0); res.set(tail, head.length);
  const check = readMemoryLimits(res);
  if (check.max !== maxPages || check.min !== m.min) throw new Error('memory limits rewrite did not verify');
  return res;
}
