/** What a probe or multimeter shows: the solved voltage, or null when a lead is on no net (the canvas shows "open", not 0.00 V). */
export function probeReading(kind: 'voltage-probe' | 'multimeter-node', id: string, nodeVoltages: Record<string, number>): number | null {
  if (kind === 'multimeter-node') {
    const p = nodeVoltages[`${id}:VPLUS`];
    const c = nodeVoltages[`${id}:COM`];
    return p === undefined || c === undefined ? null : p - c;
  }
  const v = nodeVoltages[`${id}:IN`];
  return v === undefined ? null : v;
}
