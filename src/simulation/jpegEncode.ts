// A real baseline JPEG for the camera model's synthetic frames.
//
// The synthetic frame used to be zeros between an SOI and an EOI: the byte count moved with the quality setting, but no decoder
// could open it, so a sketch that streamed it (HTTP MJPEG) showed a broken image outside the simulator while looking fine inside.
// This writes a genuine baseline JPEG: DQT, SOF0, DHT, SOS, an entropy-coded stream and EOI, all of which a decoder accepts.
//
// The picture is deliberately not a photo. Every 8x8 block is flat (its AC coefficients are zero), so the encoder is a DC-only
// baseline encoder, and the blocks are coloured as vertical bars. That gives a small, decodable frame that is visibly a test
// pattern rather than something that looks real and is not.
//
// Tables: the quantisation tables are all ones and the Huffman tables are the minimum this encoder needs (12 DC categories of
// four bits, one AC symbol, EOB). Any decoder accepts them because they are complete, prefix-free and carried in the file itself;
// they are not the Annex K tables and this file does not claim to be a general-purpose encoder.

const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];

const u16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
const segment = (marker: number, body: number[]) => [0xff, marker, ...u16(body.length + 2), ...body];

/** Bits needed for a coefficient's magnitude, i.e. the JPEG DC category (0 for zero). */
const category = (v: number): number => {
  let a = Math.abs(v);
  let n = 0;
  while (a > 0) { a >>= 1; n++; }
  return n;
};

/** The extra bits that follow a category code: the value itself for positives, value-1 for negatives (two's complement offset). */
const magnitudeBits = (v: number, s: number): number[] => {
  const bits: number[] = [];
  const raw = v >= 0 ? v : v + (1 << s) - 1;
  for (let i = s - 1; i >= 0; i--) bits.push((raw >> i) & 1);
  return bits;
};

class BitWriter {
  private bits: number[] = [];
  push(code: number, length: number) {
    for (let i = length - 1; i >= 0; i--) this.bits.push((code >> i) & 1);
  }
  pushBits(bits: number[]) {
    for (const b of bits) this.bits.push(b);
  }
  /** Bytes, MSB first, padded with 1s, with 0xFF stuffed as 0xFF 0x00. */
  finish(): number[] {
    while (this.bits.length % 8 !== 0) this.bits.push(1);
    const out: number[] = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | this.bits[i + j];
      out.push(byte);
      if (byte === 0xff) out.push(0x00);
    }
    return out;
  }
}

/** DC Huffman table this encoder uses: symbols 0..11, four bits each, canonical codes 0000..1011. */
const DC_CODE = (s: number) => s;
const DC_LEN = 4;
/** The one AC symbol, end-of-block, one bit. */
const AC_EOB_CODE = 0;
const AC_EOB_LEN = 1;

const dcTable = () => segment(0xc4, [0x00, ...Array.from({ length: 16 }, (_, i) => (i === 3 ? 12 : 0)), ...Array.from({ length: 12 }, (_, i) => i)]);
const acTable = () => segment(0xc4, [0x10, 1, ...Array(15).fill(0), 0x00]);
const dqt = (id: number, scale: number) => segment(0xdb, [id, ...Array(64).fill(scale)]);

/**
 * The quantiser this encoder uses for an ESP32 `jpeg_quality` (0-63, lower is better). One flat value for the whole table keeps
 * the DC-only block model exact, and scaling it with the quality number is what makes a better quality a bigger file: the DC
 * coefficients divide by a smaller number, so their categories carry more bits.
 */
const quantScale = (quality: number): number => Math.max(1, Math.min(255, Math.round((quality + 1) / 2)));

/**
 * A baseline JPEG of `width` x `height` pixels: vertical colour bars, each 8-pixel block a flat colour, 4:4:4 sampling.
 * Width and height are rounded up to whole blocks.
 */
export function encodeBaselineJpeg(width: number, height: number, options: { bars?: number; quality?: number } = {}): Uint8Array {
  const bars = options.bars ?? 8;
  const scale = quantScale(options.quality ?? 12);
  const w = Math.max(8, Math.ceil(width / 8) * 8);
  const h = Math.max(8, Math.ceil(height / 8) * 8);
  const cols = w / 8;
  const rows = h / 8;
  // Bar colours as Y/Cb/Cr, the three components the file declares.
  const barColours = Array.from({ length: Math.max(1, bars) }, (_, i) => {
    const y = 40 + Math.round((175 * i) / Math.max(1, bars - 1));
    return { y, cb: 128, cr: 128 };
  });

  const out: number[] = [...SOI];
  out.push(...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 1, 0, 0])); // JFIF APP0
  out.push(...dqt(0x00, scale), ...dqt(0x01, scale));
  out.push(...segment(0xc0, [8, ...u16(h), ...u16(w), 3, 1, 0x11, 0x00, 2, 0x11, 0x01, 3, 0x11, 0x01]));
  out.push(...dcTable(), ...acTable());
  // Every component uses Huffman table 0: only one DC and one AC table are defined, so a selector of 0x11 would name tables
  // that are not in the file and a decoder would drift.
  out.push(...segment(0xda, [3, 1, 0x00, 2, 0x00, 3, 0x00, 0, 63, 0x00]));

  const bw = new BitWriter();
  const dcPrev = [0, 0, 0];
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      const bar = barColours[Math.min(barColours.length - 1, Math.floor((bx * barColours.length) / cols))];
      const values = [bar.y, bar.cb, bar.cr];
      for (let c = 0; c < 3; c++) {
        // A flat block: the DC coefficient is 8 * (level - 128) before quantisation, divided by the flat quantiser.
        const dc = Math.round((8 * (values[c] - 128)) / scale);
        const diff = dc - dcPrev[c];
        const s = category(diff);
        bw.push(DC_CODE(s), DC_LEN);
        if (s > 0) bw.pushBits(magnitudeBits(diff, s));
        bw.push(AC_EOB_CODE, AC_EOB_LEN);
        dcPrev[c] = dc;
      }
    }
  }
  out.push(...bw.finish(), ...EOI);
  return Uint8Array.from(out);
}
