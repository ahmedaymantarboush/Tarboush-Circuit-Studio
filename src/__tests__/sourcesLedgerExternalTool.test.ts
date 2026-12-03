import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { copiedRoot, removeRoot, runScript } from './helpers/repoFixture';

let root: string; let ledgerPath: string;
beforeAll(() => { root = copiedRoot(); ledgerPath = path.join(root, 'docs/ledgers/sources.json'); });
afterAll(() => removeRoot(root));
const run = () => runScript(root, 'check-ledgers.mjs');
const load = () => JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
const save = (j: unknown) => fs.writeFileSync(ledgerPath, JSON.stringify(j, null, 2) + '\n');
const ourEntry = (j: { entries: Array<Record<string, unknown>> }) => j.entries.find((e) => String(e.name).startsWith('xtensa-esp-elf toolchain'))!;

describe('sources ledger: the external-tool class', () => {
  it('the committed ledger passes, and the toolchain is recorded as an external tool, never vendored', () => {
    expect(run().status).toBe(0);
    const e = ourEntry(load());
    expect(e.use).toBe('external-tool');
    expect(e.allowedInRepo).toBe(false);
    expect(String(e.notes)).toContain('ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9');
  });

  it('an external tool that claims to live in the repo is refused', () => {
    const j = load(); ourEntry(j).allowedInRepo = true; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/external-tool must have allowedInRepo=false/);
  });

  it('an external tool with no pinned sha256 in its notes is refused', () => {
    const j = load(); ourEntry(j).notes = 'a GPL compiler we download'; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/must carry the pinned sha256/);
  });

  it('a GPL tool still may not be recorded as a dependency or copied code', () => {
    const j = load(); ourEntry(j).use = 'dependency'; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/idea-reference-only or external-tool/);
  });
});
