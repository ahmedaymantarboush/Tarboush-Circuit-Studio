import { describe, expect, it } from 'vitest';
import { friendlyError } from '../services/githubBridge';
import { EN, AR } from '../services/githubStrings';

describe('GitHub generic fallback gives a next step', () => {
  for (const [name, tbl] of [['EN', EN], ['AR', AR]] as const) {
    it(`${name}: an error with no message tells the user what to do`, () => {
      const m = friendlyError(new Error(''), name);
      expect(m).toBe(tbl.fallback);
      expect(m.length).toBeGreaterThan(25);
      expect(m).toMatch(name === 'EN' ? /try again/i : /حاول/);
    });
  }
});
