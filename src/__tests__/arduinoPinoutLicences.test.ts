// Arduino pinout PDFs and the Mega schematic carry a CC BY-SA 4.0 notice in their own footer (read 2026-11-27); the A000005 and A000067 datasheets carry no grant.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const root = `${__dirname}/../../`;
const ledger = JSON.parse(readFileSync(`${root}docs/ledgers/sources.json`, 'utf8')).entries as { url: string; licence: string; use: string }[];
const R = 'https://docs.arduino.cc/resources';
const SA = [`${R}/pinouts/A000057-full-pinout.pdf`, `${R}/pinouts/A000005-full-pinout.pdf`, `${R}/pinouts/A000067-full-pinout.pdf`, `${R}/schematics/A000067-schematics.pdf`];
const NONE = [`${R}/datasheets/A000005-datasheet.pdf`, `${R}/datasheets/A000067-datasheet.pdf`];
const cardOf = (f: string) => readFileSync(`${root}docs/validation/boards/${f}.md`, 'utf8');

describe('Arduino pinout and schematic licences', () => {
  it('footers grant CC BY-SA 4.0: ledger says so and uses them as idea references only', () => {
    for (const u of SA) { const e = ledger.find((x) => x.url === u)!; expect([e.licence, e.use], u).toEqual(['CC-BY-SA-4.0', 'idea-reference-only']); }
  });
  it('datasheets with no grant stay proprietary-own', () => {
    for (const u of NONE) { const e = ledger.find((x) => x.url === u)!; expect([e.licence, e.use], u).toEqual(['proprietary-own', 'datasheet']); }
  });
  it('the cards name the same licence as the ledger on each Source line', () => {
    for (const [f, urls] of [['arduino-leonardo', [SA[0]]], ['arduino-nano', [SA[1]]], ['arduino-mega', [SA[2], SA[3]]]] as const) {
      const lines = cardOf(f).split('\n');
      for (const u of urls) expect(lines.find((l) => l.includes(u)), u).toContain('CC-BY-SA-4.0');
    }
  });
});
