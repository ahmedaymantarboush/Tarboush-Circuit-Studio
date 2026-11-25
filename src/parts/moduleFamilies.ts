import type { TcsProject } from '../types/circuit';

export interface FamilyMember { kind: string; label: string }
export interface ModuleFamily { id: string; label: string; members: FamilyMember[] }

/** Real module models of the same chip. The first member is the original catalog part. */
export const MODULE_FAMILIES: ModuleFamily[] = [
  { id: 'mpu6050', label: 'MPU6050', members: [{ kind: 'mpu6050', label: 'Basic MPU6050 breakout' }, { kind: 'mpu6050-gy521', label: 'GY-521 module' }] },
  { id: 'ds3231', label: 'DS3231 clock', members: [{ kind: 'ds3231-rtc', label: 'Basic DS3231 module' }, { kind: 'ds3231-zs042', label: 'ZS-042 module (with memory chip)' }] },
  { id: 'pn532', label: 'PN532 NFC', members: [{ kind: 'pn532-nfc', label: 'Basic PN532 module' }, { kind: 'pn532-elechouse', label: 'Elechouse PN532 V3' }] },
];

export const familyOf = (kind: string): ModuleFamily | undefined => MODULE_FAMILIES.find((f) => f.members.some((m) => m.kind === kind));

export interface SwitchResult {
  project: TcsProject;
  dropped: { wireId: string; pinId: string }[];
  /** Text for the user. Empty when nothing was lost. */
  message: string;
}

/**
 * Change a placed module to another version in its family. Wires stay only where the new version has a pin with the same id;
 * the rest are removed and reported. Part settings are kept. Anything outside the family is refused (project returned unchanged).
 */
export function switchModule(project: TcsProject, compId: string, toKind: string, pinIdsOf: (kind: string) => string[]): SwitchResult {
  const comp = project.components.find((c) => c.id === compId);
  const fam = comp ? familyOf(comp.kind) : undefined;
  const target = fam?.members.find((m) => m.kind === toKind);
  if (!comp || !fam || !target) return { project, dropped: [], message: '' };
  const keep = new Set(pinIdsOf(toKind));
  const dropped: { wireId: string; pinId: string }[] = [];
  const wires = project.wires.filter((w) => {
    const bad = [w.from, w.to].find((e) => e.nodeId === compId && !keep.has(e.pinId));
    if (bad) dropped.push({ wireId: w.id, pinId: bad.pinId });
    return !bad;
  });
  const next: TcsProject = { ...project, components: project.components.map((c) => (c.id === compId ? { ...c, kind: toKind } : c)), wires };
  const message = dropped.length
    ? `Switched to ${target.label}. ${dropped.length} ${dropped.length === 1 ? 'wire was' : 'wires were'} removed because this version has no pin ${[...new Set(dropped.map((d) => d.pinId))].join(', ')}.`
    : '';
  return { project: next, dropped, message };
}
