// A minimal baseline-JPEG reader for the camera's synthetic frames.
//
// It reads the file the way a decoder does: segments in order, then the entropy-coded scan using the tables the file declares.
// It is our own reader, so it proves the stream is self-consistent and that a decoder following the same rules reconstructs the
// picture we meant; it is not an independent decoder. An independent one (Pillow) was run against the same bytes and is
// recorded in the pack.

export interface ProbeBlock {
  component: number;
  dc: number;
  /** The level this flat block reconstructs to, before level shift, for a quantiser of 1. */
  level: number;
}

export interface ProbeResult {
  width: number;
  height: number;
  components: number;
  sampling: number[];
  quantTables: number[];
  quantValue: number;
  huffmanTables: string[];
  scanComponents: number[];
  /** Blocks in MCU order. */
  blocks: ProbeBlock[];
  endsWithEoi: boolean;
  stuffedBytes: number;
}

const readSegments = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: { marker: number; start: number; end: number }[] = [];
  let i = 0;
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('missing SOI');
  i = 2;
  while (i < bytes.length - 1) {
    if (bytes[i] !== 0xff) throw new Error(`expected a marker at ${i}, found 0x${bytes[i].toString(16)}`);
    const marker = bytes[i + 1];
    if (marker === 0xd9) { out.push({ marker, start: i, end: i + 2 }); return out; }
    const len = view.getUint16(i + 2);
    out.push({ marker, start: i, end: i + 2 + len });
    i += 2 + len;
    if (marker === 0xda) return out; // the scan follows the SOS header
  }
  throw new Error('no EOI');
};

export function probeBaselineJpeg(bytes: Uint8Array): ProbeResult {
  const segments = readSegments(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let components = 0;
  const sampling: number[] = [];
  const quantTables: number[] = [];
  let quantValue = 1;
  const huffmanTables: string[] = [];
  const scanComponents: number[] = [];
  let scanStart = -1;

  for (const seg of segments) {
    const body = seg.start + 4;
    if (seg.marker === 0xdb) {
      let p = body;
      while (p < seg.end) {
        const id = bytes[p] & 0x0f;
        quantValue = bytes[p + 1];
        quantTables.push(id);
        p += 1 + 64;
      }
    } else if (seg.marker === 0xc0) {
      height = view.getUint16(body + 1);
      width = view.getUint16(body + 3);
      components = bytes[body + 5];
      for (let c = 0; c < components; c++) {
        const at = body + 6 + c * 3;
        sampling.push(bytes[at + 1]);
        quantTables.push(bytes[at + 2]);
      }
    } else if (seg.marker === 0xc4) {
      let p = body;
      while (p < seg.end) {
        const tc = bytes[p] >> 4;
        const th = bytes[p] & 0x0f;
        let count = 0;
        for (let k = 0; k < 16; k++) count += bytes[p + 1 + k];
        huffmanTables.push(`${tc === 0 ? 'DC' : 'AC'}${th}:${count}`);
        p += 17 + count;
      }
    } else if (seg.marker === 0xda) {
      const count = bytes[body];
      for (let c = 0; c < count; c++) scanComponents.push(bytes[body + 1 + c * 2 + 1]);
      scanStart = seg.end;
    }
  }
  if (scanStart < 0) throw new Error('no SOS');
  if (quantTables.length === 0) throw new Error('no quantisation table');

  // Destuff the scan and walk its bits with the two tables this encoder writes.
  const bitstr: string[] = [];
  let stuffed = 0;
  for (let i = scanStart; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0xff && bytes[i + 1] === 0xd9) break;
    if (b === 0xff && bytes[i + 1] === 0x00) { stuffed++; i++; }
    bitstr.push(b.toString(2).padStart(8, '0'));
  }
  const bits = bitstr.join('');
  let pos = 0;
  const take = (n: number) => { const s = bits.slice(pos, pos + n); pos += n; return s; };
  const blocks: ProbeBlock[] = [];
  const prev = [0, 0, 0];
  const mcus = Math.ceil(width / 8) * Math.ceil(height / 8);
  for (let m = 0; m < mcus; m++) {
    for (let c = 0; c < components; c++) {
      const code = take(4);
      const s = parseInt(code, 2);
      if (s > 11) throw new Error(`DC category ${s} is outside the table`);
      let diff = 0;
      if (s > 0) {
        diff = parseInt(take(s), 2);
        if (diff < 1 << (s - 1)) diff -= (1 << s) - 1;
      }
      const eob = take(1);
      if (eob !== '0') throw new Error('expected the end-of-block symbol');
      const dc = prev[c] + diff;
      prev[c] = dc;
      blocks.push({ component: c, dc, level: Math.round((dc * quantValue) / 8) + 128 });
    }
  }
  const endsWithEoi = bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  return { width, height, components, sampling, quantTables, quantValue, huffmanTables, scanComponents, blocks, endsWithEoi, stuffedBytes: stuffed };
}
