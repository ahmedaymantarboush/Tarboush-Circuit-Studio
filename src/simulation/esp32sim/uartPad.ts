// UART framing on a pad: bytes -> pad edges, and back. Ported from the spike spikes/esp32sim/pins/uartPad.mjs.
// Why: the esp32sim console UART is modelled per byte (known gap mcu-uart-no-pad-edges), so a UART wired to another
// part gets no waveform. These two functions are the two ways to close that: synthesize the edges a real UART would
// put on the pad from the byte stream (uartFrameEdges), or hand the bytes straight to a UART-connected part
// (decodeUartEdges is its inverse and the test oracle). Label: generic-model. The edges are SYNTHESIZED from bytes
// at the configured baud, not captured from silicon, and the idle gap between bytes is zero (back-to-back frames)
// unless the caller spaces them.
//
// Framing: idle high, start bit low, data bits LSB first, optional parity, 1 or 2 stop bits high. 8N1 by default.

export interface UartFrameOptions { hz?: number; startCycle?: number; dataBits?: number; parity?: 'none' | 'even' | 'odd'; stopBits?: number }
export interface UartPadEdge { cycle: number; level: number }

function frameSlots(byte: number, { dataBits = 8, parity = 'none', stopBits = 1 }: UartFrameOptions = {}): number[] {
  const slots: number[] = [0];
  let ones = 0;
  for (let i = 0; i < dataBits; i++) { const b = (byte >> i) & 1; ones += b; slots.push(b); }
  if (parity === 'even') slots.push(ones & 1); // makes the count of ones (data + parity) even
  else if (parity === 'odd') slots.push((ones & 1) ^ 1); // makes it odd
  for (let i = 0; i < stopBits; i++) slots.push(1);
  return slots;
}

/** Edges a UART TX pad shows for `bytes`. Starts from idle high at `startCycle`. */
export function uartFrameEdges(bytes: ArrayLike<number>, baud: number, { hz, startCycle = 0, dataBits = 8, parity = 'none', stopBits = 1 }: UartFrameOptions = {}): UartPadEdge[] {
  if (!hz || !baud) throw new Error('uartFrameEdges needs hz and baud');
  const bit = Math.round(hz / baud);
  const edges: UartPadEdge[] = [];
  let level = 1, t = startCycle;
  for (let i = 0; i < bytes.length; i++) {
    for (const s of frameSlots(bytes[i] & 0xff, { dataBits, parity, stopBits })) {
      if (s !== level) { edges.push({ cycle: t, level: s }); level = s; }
      t += bit;
    }
  }
  return edges;
}

/** Decode edges back to bytes. Frames that fail the stop-bit or parity check are counted and dropped. */
export function decodeUartEdges(edges: UartPadEdge[], baud: number, { hz, dataBits = 8, parity = 'none', stopBits = 1 }: UartFrameOptions = {}): { bytes: number[]; framingErrors: number; parityErrors: number } {
  if (!hz || !baud) throw new Error('decodeUartEdges needs hz and baud');
  const bit = Math.round(hz / baud);
  const frameBits = 1 + dataBits + (parity === 'none' ? 0 : 1) + stopBits;
  // Sample points increase strictly across the whole decode (every sample inside a frame is below the
  // frame's cursor, and the next frame starts at or past that cursor), so one forward pointer over the
  // sorted edge list answers every sample. The old scan-from-index-0 was O(n^2): about two minutes for
  // a 400k-edge full-rate frame on a slow box.
  let ei = 0, level = 1;
  const levelAt = (c: number): number => {
    while (ei < edges.length && edges[ei].cycle <= c) { level = edges[ei].level; ei++; }
    return level;
  };
  const bytes: number[] = []; let framingErrors = 0, parityErrors = 0, cursor = -Infinity;
  for (const e of edges) {
    if (e.level !== 0 || e.cycle < cursor) continue;
    const start = e.cycle;
    cursor = start + frameBits * bit;
    let byte = 0, ones = 0;
    for (let i = 0; i < dataBits; i++) { const b = levelAt(start + (1 + i + 0.5) * bit); byte |= b << i; ones += b; }
    let slot = 1 + dataBits, parityBad = false;
    if (parity !== 'none') {
      const p = levelAt(start + (slot + 0.5) * bit); slot++;
      parityBad = parity === 'even' ? ((ones + p) & 1) !== 0 : ((ones + p) & 1) !== 1;
    }
    let stopBad = false;
    for (let i = 0; i < stopBits; i++) if (levelAt(start + (slot + i + 0.5) * bit) !== 1) stopBad = true;
    if (stopBad) framingErrors++;
    else if (parityBad) parityErrors++;
    else bytes.push(byte);
  }
  return { bytes, framingErrors, parityErrors };
}
