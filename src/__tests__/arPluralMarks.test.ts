import { describe, it, expect } from 'vitest';
import { arForm } from '../services/arPlural';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

describe('arForm keeps the number isolated', () => {
  it('3-10 and 11+ and 0 wrap the number in U+2068 U+2069; 1 and 2 have no number', () => {
    expect(arForm(3, 'a', 'b', 'c', 'd')).toBe('\u20683\u2069 c');
    expect(arForm(10, 'a', 'b', 'c', 'd')).toBe('\u206810\u2069 c');
    expect(arForm(11, 'a', 'b', 'c', 'd')).toBe('\u206811\u2069 d');
    expect(arForm(0, 'a', 'b', 'c', 'd')).toBe('\u20680\u2069 d');
    expect(arForm(1, 'a', 'b', 'c', 'd')).toBe('a');
    expect(arForm(2, 'a', 'b', 'c', 'd')).toBe('b');
  });
});
describe('Egyptian-only list covers more future-tense verbs', () => {
  it('catches them', () => { for (const w of ['هيشتغل', 'هتشتغل', 'بتشتغل', 'دلوقتي']) expect(` ${w} `).toMatch(EGYPTIAN_ONLY); });
});
