// The CH32V003 validation card exists, is labelled, lists its sources, and every source (and the card's own URLs) is in the ledger with the real licence.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const card = readFileSync(`${__dirname}/../../docs/validation/boards/ch32v003-dev.md`, 'utf8');
const ledger = JSON.parse(readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8')).entries as { url: string; licence: string; use: string }[];
const DS = 'https://ch32-riscv-ug.github.io/CH32V003/datasheet_en/CH32V003DS0.PDF';
const B = 'https://raw.githubusercontent.com/openwch/arduino_core_ch32';
const CPP = `${B}/main/variants/CH32V00x/CH32V003F4/variant_CH32V003F4.cpp`;
const H = `${B}/main/variants/CH32V00x/CH32V003F4/variant_CH32V003F4.h`;
const WA = `${B}/main/cores/arduino/wiring_analog.h`;

describe('CH32V003 card and ledger', () => {
  it('has the seven sections, the generic-model label, UNVERIFIED lines and the Windows/macOS line', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toMatch(/Windows and macOS are unverified/);
  });
  it('every URL on the card is in the ledger', () => {
    for (const u of [DS, CPP, H, WA]) { expect(card).toContain(u); expect(ledger.some((e) => e.url === u), u).toBe(true); }
  });
  it('the datasheet has no open grant; the core files carry BSD-3-Clause (variant files) and LGPL-2.1-or-later (wiring_analog) in their own headers', () => {
    const get = (u: string) => { const e = ledger.find((x) => x.url === u)!; return [e.licence, e.use]; };
    expect(get(DS)).toEqual(['proprietary-own', 'datasheet']);
    expect(get(CPP)).toEqual(['BSD-3-Clause', 'idea-reference-only']);
    expect(get(H)).toEqual(['BSD-3-Clause', 'idea-reference-only']);
    expect(get(WA)).toEqual(['LGPL-2.1-or-later', 'idea-reference-only']);
  });
  it('every test file the card names exists', () => {
    for (const m of card.matchAll(/`(src\/__tests__\/[A-Za-z0-9]+\.test\.ts)`/g)) expect(() => readFileSync(`${__dirname}/../../${m[1]}`, 'utf8'), m[1]).not.toThrow();
  });
});
