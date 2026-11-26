/**
 * Seeded measurement noise (project.simulation.noise). Counter-based: every sample is a pure function of
 * (seed, key, index), so the same seed gives the same numbers whatever order parts are solved in, and a frame
 * replayed twice sees the same noise. Off means the callers never call this, so results are exactly clean.
 */
export interface NoiseSetting { enabled?: boolean; seed?: number }

export const BOLTZMANN = 1.380649e-23; // J/K, exact (SI 2019)
export const NOISE_TEMPERATURE_K = 300; // fixed room temperature assumption for thermal noise

function hash32(seed: number, key: string, index: number): number {
  let h = 2166136261 ^ (seed | 0);
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (index | 0), 2654435761);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform in (0, 1), never exactly 0 or 1. */
export function seededUniform(seed: number, key: string, index: number, stream = 0): number {
  return (hash32(seed, `${key}#${stream}`, index) + 0.5) / 4294967296;
}

/** Standard normal sample (Box-Muller), deterministic in (seed, key, index). */
export function seededNormal(seed: number, key: string, index: number): number {
  const u1 = seededUniform(seed, key, index, 0);
  const u2 = seededUniform(seed, key, index, 1);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** RMS Johnson-Nyquist noise voltage of a resistor over a bandwidth: sqrt(4 k T R B). */
export function thermalNoiseVoltageRms(resistanceOhm: number, bandwidthHz: number): number {
  return Math.sqrt(4 * BOLTZMANN * NOISE_TEMPERATURE_K * Math.max(0, resistanceOhm) * Math.max(0, bandwidthHz));
}
