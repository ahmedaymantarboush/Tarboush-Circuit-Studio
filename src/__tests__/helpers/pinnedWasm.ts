// The ONE reader for a kept engine module in tests: it hashes the bytes and throws on a mismatch BEFORE the bytes reach
// WebAssembly.Module or instantiate. A wrong or newer module can never stand in for the pinned one.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

export function readPinnedWasm(path: string, sha256: string): Uint8Array<ArrayBuffer> {
  const b = fs.readFileSync(path);
  const got = createHash('sha256').update(b).digest('hex');
  if (got !== sha256) throw new Error(`pinned wasm sha-256 mismatch: ${path} is ${got}, expected ${sha256}`);
  const out = new Uint8Array(new ArrayBuffer(b.length)); out.set(b); return out;
}
