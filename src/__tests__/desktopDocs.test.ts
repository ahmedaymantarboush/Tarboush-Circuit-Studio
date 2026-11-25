import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const doc = fs.readFileSync(path.resolve(__dirname, '../../docs/DESKTOP-TESTING.md'), 'utf8');
const row = (os: string) => doc.split('\n').find((l) => l.startsWith(`| ${os} `)) ?? '';

describe('desktop testing doc', () => {
  it('marks Windows and macOS UNVERIFIED and Linux with its limits', () => {
    expect(row('Windows')).toMatch(/UNVERIFIED/);
    expect(row('macOS')).toMatch(/UNVERIFIED/);
    expect(row('Linux')).toMatch(/xvfb/i);
    expect(row('Linux')).not.toMatch(/UNVERIFIED/);
  });
  it('never claims Windows or macOS works', () => {
    expect(doc).not.toMatch(/(Windows|macOS)[^\n]*\b(works|verified on|passes)\b(?!.*UNVERIFIED)/i);
  });
  it('has a checklist for both systems', () => {
    expect(doc).toMatch(/## Windows manual test checklist/);
    expect(doc).toMatch(/## macOS manual test checklist/);
    expect((doc.match(/^- \[ \]/gm) ?? []).length).toBeGreaterThanOrEqual(12);
  });
});
