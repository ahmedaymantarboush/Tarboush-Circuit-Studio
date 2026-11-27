// Validation cards for the Black Pill and Pro Mini boards: each card exists, carries one accuracy label and an UNVERIFIED line where it claims less than a source,
// cites its source URLs (which are in the ledger) and names a test file that exists. Sources opened 2026-11-27 (see the cards).
import { existsSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const root = `${__dirname}/../..`;
const ledger = readFileSync(`${root}/docs/ledgers/sources.json`, 'utf8');
const CARDS: Record<string, { urls: string[]; test: string }> = {
  'stm32f401-blackpill': { urls: ['https://stm32-base.org/boards/STM32F401CCU6-WeAct-Black-Pill-V1.2.html'], test: 'blackpillPins.test.ts' },
  'stm32f411-blackpill': { urls: ['https://stm32-base.org/boards/STM32F411CEU6-WeAct-Black-Pill-V2.0.html'], test: 'blackpillPins.test.ts' },
  'arduino-pro-mini-5v': { urls: ['https://cdn.sparkfun.com/assets/d/5/2/f/0/ProMini16MHzv2.pdf'], test: 'proMiniPins.test.ts' },
  'arduino-pro-mini-3v3': { urls: ['https://cdn.sparkfun.com/assets/c/6/2/2/1/ProMini8MHzv2.pdf'], test: 'proMiniPins.test.ts' },
};
describe.each(Object.entries(CARDS))('%s card', (kind, { urls, test }) => {
  const card = readFileSync(`${root}/docs/validation/boards/${kind}.md`, 'utf8');
  it('is for a catalog kind, labelled generic-model, with the sources in the ledger', () => {
    expect(MCU_CATALOG.some((b) => b.kind === kind)).toBe(true);
    expect(card).toContain(`\`${kind}\``);
    expect(card).toContain('`generic-model`');
    for (const u of urls) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
  it('names a test file that exists and is honest about what the sources do not show', () => {
    expect(card).toContain(test);
    expect(existsSync(`${root}/src/__tests__/${test}`)).toBe(true);
    if (kind.includes('blackpill')) expect(card).toMatch(/UNVERIFIED/);
  });
});
