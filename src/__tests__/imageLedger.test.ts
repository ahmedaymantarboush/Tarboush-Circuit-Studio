import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { copiedRoot, realRoot, removeRoot, runScript } from './helpers/repoFixture';

let root: string; let ledgerPath: string;
beforeAll(() => { root = copiedRoot(); ledgerPath = path.join(root, 'docs/ledgers/images.json'); });
afterAll(() => removeRoot(root));
const run = () => runScript(root, 'check-ledgers.mjs');

describe('image ledger: brand assets of unknown origin', () => {
  it('no image of unknown origin is cleared; any unknown image is marked for replacement', () => {
    const { entries } = JSON.parse(fs.readFileSync(path.join(realRoot, 'docs/ledgers/images.json'), 'utf8'));
    for (const e of entries as Array<{ path: string; kind: string; licence: string; status: string }>) {
      if (e.kind === 'unknown' || e.licence === 'unknown') expect(e.status, e.path).toBe('replace');
      else expect(['cleared', 'needs-review'], e.path).toContain(e.status);
    }
  });
  it('the checker passes the committed ledger and rejects a cleared image of unknown origin (on a copy, never the real ledger)', () => {
    const realBefore = fs.readFileSync(path.join(realRoot, 'docs/ledgers/images.json'), 'utf8');
    expect(run().status).toBe(0);
    const j = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    j.entries[0].kind = 'unknown'; j.entries[0].licence = 'unknown'; j.entries[0].status = 'cleared';
    fs.writeFileSync(ledgerPath, JSON.stringify(j, null, 2) + '\n');
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/unknown (origin|licence).*cleared|cannot be cleared/i);
    expect(fs.readFileSync(path.join(realRoot, 'docs/ledgers/images.json'), 'utf8')).toBe(realBefore);
  });
});

describe('ledger JSON: no object repeats a key', () => {
  it('the committed ledgers have no duplicate keys, and a lost entry separator is caught (on a copy)', () => {
    const fresh = copiedRoot();
    try {
    const run = () => runScript(fresh, 'check-ledgers.mjs');
    expect(run().status).toBe(0);
    const gp = path.join(fresh, 'docs/ledgers/known-gaps.json');
    const text = fs.readFileSync(gp, 'utf8');
    const broken = text.replace(/\n      "added": "[^"]*"\n    \},\n    \{\n/, '\n');
    expect(broken).not.toBe(text);
    expect(() => JSON.parse(broken)).not.toThrow();
    fs.writeFileSync(gp, broken);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/known-gaps\.json: duplicate key "id" in \.entries\[\d+\]/);
    } finally { removeRoot(fresh); }
  });
});
