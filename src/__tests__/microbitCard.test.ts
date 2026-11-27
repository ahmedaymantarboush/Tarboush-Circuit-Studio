// micro:bit V1/V2 card: the table order is read from the page's own V2 / V1 tabs, the PWM limit is stated, and the ledger licences match what the pages and repos say.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const root = `${__dirname}/../../`;
const card = readFileSync(`${root}docs/validation/boards/microbit-v2.md`, 'utf8');
const ledger = JSON.parse(readFileSync(`${root}docs/ledgers/sources.json`, 'utf8')).entries as { url: string; licence: string; use: string }[];
const get = (u: string) => { const e = ledger.find((x) => x.url === u)!; return [e.licence, e.use]; };

describe('micro:bit card and ledger', () => {
  it('the table order is no longer an inferred UNVERIFIED line and names the V2 / V1 tabs', () => {
    expect(card).not.toMatch(/table order[^.]*inferred/i);
    expect(card).toMatch(/V2 and V1 tabs/);
  });
  it('states that PWM can be active on only 3 pins at once and that this is not modelled', () => {
    expect(card).toMatch(/PWM[^.]*only[^.]*3 pins/i);
    expect(card).toMatch(/not modelled/i);
  });
  it('tech.microbit.org pages are CC-BY-NC-SA-4.0 (stricter reading of the dev-docs licence), reference only', () => {
    expect(get('https://tech.microbit.org/hardware/edgeconnector/')).toEqual(['CC-BY-NC-SA-4.0', 'idea-reference-only']);
    expect(get('https://tech.microbit.org/hardware/1-5-revision/')).toEqual(['CC-BY-NC-SA-4.0', 'idea-reference-only']);
  });
  it('the MicroPython docs come from the MIT-licensed bbcmicrobit/micropython repo', () => {
    expect(get('https://microbit-micropython.readthedocs.io/en/latest/pin.html')).toEqual(['MIT', 'idea-reference-only']);
  });
  it('every test file the card names exists', () => {
    for (const m of card.matchAll(/`(src\/__tests__\/[A-Za-z0-9]+\.test\.ts)`/g)) expect(() => readFileSync(`${root}${m[1]}`, 'utf8'), m[1]).not.toThrow();
  });
});
