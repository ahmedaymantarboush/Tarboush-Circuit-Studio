import type { TcsProject } from '../types/circuit';

export type NoiseSetting = { enabled: boolean; seed: number };
export type SimulationSettings = NonNullable<TcsProject['simulation']>;
export const DEFAULT_NOISE: NoiseSetting = { enabled: false, seed: 1 };
const MAX_SEED = 2 ** 31 - 1;

/** Makes a loaded noise setting safe: a real boolean and a whole seed from 1 to 2^31-1. */
export function cleanNoise(raw: unknown): NoiseSetting {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_NOISE };
  const r = raw as Record<string, unknown>;
  const enabled = typeof r.enabled === 'boolean' ? r.enabled : false;
  const n = typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.floor(r.seed) : NaN;
  return { enabled, seed: n >= 1 && n <= MAX_SEED ? n : DEFAULT_NOISE.seed };
}

/** Loaded simulation options. Only known fields are kept. Absent stays absent so older projects save the same as before. */
export function cleanSimulation(raw: unknown): SimulationSettings | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: SimulationSettings = {};
  if (typeof r.startFromDcOperatingPoint === 'boolean') out.startFromDcOperatingPoint = r.startFromDcOperatingPoint;
  if (r.noise !== undefined) out.noise = cleanNoise(r.noise);
  return Object.keys(out).length ? out : undefined;
}

export const getNoise = (p: Pick<TcsProject, 'simulation'>): NoiseSetting => cleanNoise(p.simulation?.noise);

/** A copy of the project with the noise setting changed. Other simulation options stay. */
export function withNoise<P extends Pick<TcsProject, 'simulation'>>(p: P, patch: Partial<NoiseSetting>): P {
  return { ...p, simulation: { ...p.simulation, noise: cleanNoise({ ...getNoise(p), ...patch }) } };
}
