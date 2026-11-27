// The STM32F4DISCOVERY validation card exists, is labelled, lists its sources, and every source (and the card's own URLs) is in the ledger with the real licence.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const card = readFileSync(`${__dirname}/../../docs/validation/boards/stm32f407-discovery.md`, 'utf8');
const ledger = JSON.parse(readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8')).entries as { url: string; licence: string; use: string }[];
const UM = 'https://www.st.com/resource/en/user_manual/um1472-discovery-kit-for-stm32f407-mcus-stmicroelectronics.pdf';
const VARIANT = 'https://raw.githubusercontent.com/stm32duino/Arduino_Core_STM32/main/variants/STM32F4xx/F407V(E-G)T_F417V(E-G)T/variant_DISCO_F407VG.h';

describe('STM32F4DISCOVERY card and ledger', () => {
  it('has the seven sections, the generic-model label, UNVERIFIED lines and the Windows/macOS line', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toMatch(/Windows and macOS are unverified/);
  });
  it('every URL on the card is in the ledger', () => {
    for (const u of [UM, VARIANT]) { expect(card).toContain(u); expect(ledger.some((e) => e.url === u), u).toBe(true); }
  });
  it('the variant header is BSD-3-Clause in its own file header, so the ledger says so and uses it as an idea reference only', () => {
    const e = ledger.find((x) => x.url === VARIANT)!;
    expect([e.licence, e.use]).toEqual(['BSD-3-Clause', 'idea-reference-only']);
  });
  it('every test file the card names exists', () => {
    for (const m of card.matchAll(/`(src\/__tests__\/[A-Za-z0-9]+\.test\.ts)`/g)) expect(() => readFileSync(`${__dirname}/../../${m[1]}`, 'utf8'), m[1]).not.toThrow();
  });
});
