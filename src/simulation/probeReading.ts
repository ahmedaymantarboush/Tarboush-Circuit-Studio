/** Endpoint keys (`part:pin`) that have at least one wire. */
export function wiredPinKeys(wires: ReadonlyArray<{ from: { nodeId: string; pinId: string }; to: { nodeId: string; pinId: string } }>): Set<string> {
  const s = new Set<string>();
  for (const w of wires) { s.add(`${w.from.nodeId}:${w.from.pinId}`); s.add(`${w.to.nodeId}:${w.to.pinId}`); }
  return s;
}

/**
 * What a probe or multimeter shows: the solved voltage, or null ("open") when a lead has no wire on it.
 * Decided from the wiring, not from the solver: the solver grounds an unwired COM pin (its type is gnd) and reports 0 for an unwired probe pin.
 * A lead on a floating net (no DC path to ground) still reads 0 V: the solver does not report that for instrument pins (known gap probe-floating-net-reads-zero).
 */
export function probeReading(kind: 'voltage-probe' | 'multimeter-node', id: string, nodeVoltages: Record<string, number>, wired: ReadonlySet<string>): number | null {
  const v = (pin: string) => (wired.has(`${id}:${pin}`) ? nodeVoltages[`${id}:${pin}`] : undefined);
  if (kind === 'multimeter-node') {
    const p = v('VPLUS');
    const c = v('COM');
    return p === undefined || c === undefined ? null : p - c;
  }
  const x = v('IN');
  return x === undefined ? null : x;
}
