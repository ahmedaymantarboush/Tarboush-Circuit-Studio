// Every sample project must run without "Could not parse" or "internal error" notices (they would be false alarms on working code).
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

describe('sample projects raise no parser or internal-error notices', () => {
  it.each(DEMO_PROJECTS.map((d) => [d.id, d] as const))('%s', (_id, d) => {
    const { project } = normalizeTcsProject(JSON.parse(JSON.stringify(d.project)));
    const e = new SimulationEngine(project);
    for (let i = 0; i < 150; i++) e.step(20);
    const bad = e.getProtocolEvents().filter((x: any) => x.bus === 'Sim' && /Could not parse|internal error/.test(String(x.summary))).map((x: any) => x.summary);
    expect(bad).toEqual([]);
  });
});
