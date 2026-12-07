// The uploader's words. Beyond "the Arabic is there", two things matter: every language carries the same keys
// with the same placeholders, and the technical text a person matches against a file or a datasheet stays Latin.
import { describe, expect, it } from 'vitest';

import { HEX_AR, HEX_EN, HEX_MSA, makeHexUpload, hexSampleDescription, type HexKey } from '../services/hexUploadStrings';

const KEYS = Object.keys(HEX_EN) as HexKey[];
// positional {0} and named {got}: both are placeholders a translation must keep
const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

// Extensions, arch hints and tool names the user types or reads elsewhere; a translated one would be wrong.
const MUST_STAY_LATIN = ['.HEX', '.BIN', '.UF2', '.ELF', 'avr8js', 'ARM Thumb', 'ESP-IDF', 'ESP32/C3/S3', 'Intel HEX'];

describe('a sample with no Arabic entry still describes itself', () => {
  // The fallback is the whole reason a sample added later shows a true sentence instead of an empty line. Nothing else in
  // the tree fails if it is changed to an empty string, so it is pinned here, in both Arabic tables.
  const english = 'A sample added after the tables were written, described in English only.';
  it('prints the sample own English description in Egyptian Arabic', () => {
    expect(hexSampleDescription('AR', 'sample-that-has-no-entry', english)).toBe(english);
  });
  it('prints the sample own English description in Modern Standard Arabic', () => {
    expect(hexSampleDescription('MSA', 'sample-that-has-no-entry', english)).toBe(english);
  });
  it('still words a sample that does have an entry', () => {
    expect(hexSampleDescription('AR', 'esp-c3-gpio2-blink', english)).not.toBe(english);
    expect(hexSampleDescription('EN', 'esp-c3-gpio2-blink', english)).toBe(english);
  });
});

describe('uploader strings', () => {
  it('carries every key in English, Egyptian and Modern Standard Arabic', () => {
    expect(Object.keys(HEX_AR).sort()).toEqual([...KEYS].sort());
    expect(Object.keys(HEX_MSA).sort()).toEqual([...KEYS].sort());
  });

  it('keeps the same placeholders in every language', () => {
    const drift = KEYS.filter((k) => tokens(HEX_AR[k]) !== tokens(HEX_EN[k]) || tokens(HEX_MSA[k]) !== tokens(HEX_EN[k]));
    expect(drift).toEqual([]);
  });

  it('leaves the file extensions and arch names in Latin script in both Arabic variants', () => {
    const broken: string[] = [];
    for (const k of KEYS) {
      for (const id of MUST_STAY_LATIN) {
        if (!HEX_EN[k].includes(id)) continue;
        if (!HEX_AR[k].includes(id)) broken.push(`AR ${k}: ${id}`);
        if (!HEX_MSA[k].includes(id)) broken.push(`MSA ${k}: ${id}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('fills a board name and a byte count without leaving a placeholder behind', () => {
    const ar = makeHexUpload('AR');
    expect(ar('flashBtn', 'Uno R3')).toContain('Uno R3');
    expect(ar('flashBtn', 'Uno R3')).not.toContain('{0}');
    expect(ar('sizeValue', 30)).toContain('30');
    expect(makeHexUpload('MSA')('validImage', 'HEX')).toContain('HEX');
    // ES / FR / DE read English here, as the rest of the studio does until their tables exist
    expect(makeHexUpload('FR')('close')).toBe(HEX_EN.close);
  });
});
