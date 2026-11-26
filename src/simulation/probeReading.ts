/**
 * What a probe or multimeter shows: the solved voltage, or null ("open") when a lead has no value.
 * The solver leaves a pin out of nodeVoltages when its net has no DC path to ground, and instrument pins are not exempt from that check,
 * so an unwired lead, a lead on a floating net and an unwired COM all come back as missing. A real 0 V is a present key and reads 0.
 */
export function probeReading(kind: 'voltage-probe' | 'multimeter-node', id: string, nodeVoltages: Record<string, number>): number | null {
  if (kind === 'multimeter-node') {
    const p = nodeVoltages[`${id}:VPLUS`];
    const c = nodeVoltages[`${id}:COM`];
    return p === undefined || c === undefined ? null : p - c;
  }
  const x = nodeVoltages[`${id}:IN`];
  return x === undefined ? null : x;
}
