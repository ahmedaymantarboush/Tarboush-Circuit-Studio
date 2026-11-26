import type { TcsProject } from '../types/circuit';
import { seededNormal } from './noise';

/** AM2302 datasheet repeatability. Treated as the 3-sigma bound of a Gaussian: an assumption, the datasheet gives only the bound. */
export const DHT22_REPEATABILITY_C = 0.2;
export const DHT22_REPEATABILITY_RH = 1;
/** AM2302 collecting period: a new sample at most every 2 seconds. */
export const DHT22_SAMPLE_PERIOD_MS = 2000;

/**
 * What the DHT library reads from the given (or first) sensor: the part's set values, plus seeded repeatability noise on a dht22 (AM2302) only when
 * project.simulation.noise.enabled. Every other sensor kind and the noise-off case return the set values untouched.
 */
export function dhtReading(
  project: TcsProject,
  simTimeMs: number,
  found?: TcsProject['components'][number]
): { tempC: number; humidity: number } {
  // `found` is the sensor the sketch actually reached (wired, powered); without it the first dht22/dht11 stands in.
  const dht = found ?? project.components.find((c) => c.kind === 'dht22' || c.kind === 'dht11');
  const tempC = Number(dht?.props?.temperatureC ?? 24.5);
  const humidity = Number(dht?.props?.humidity ?? 52);
  const noise = project.simulation?.noise;
  // DHT11 (Aosong sheet, page 1): resolution 1 degree C and 1 %RH, so the library gets whole units. Rounding to nearest is an assumption, the sheet gives only the resolution.
  if (dht?.kind === 'dht11') return { tempC: Math.round(tempC), humidity: Math.round(humidity) };
  if (!dht || dht.kind !== 'dht22' || !noise?.enabled) return { tempC, humidity };
  const frame = Math.floor(simTimeMs / DHT22_SAMPLE_PERIOD_MS);
  const seed = noise.seed ?? 1;
  const q = (x: number) => Math.round(x * 10) / 10; // 0.1 resolution
  return {
    tempC: q(tempC + (DHT22_REPEATABILITY_C / 3) * seededNormal(seed, `${dht.id}:t`, frame)),
    humidity: Math.max(0, Math.min(100, q(humidity + (DHT22_REPEATABILITY_RH / 3) * seededNormal(seed, `${dht.id}:h`, frame)))),
  };
}
