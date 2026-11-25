import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const ledgerPath = path.join(root, 'docs/ledgers/images.json');
const run = () => spawnSync(process.execPath, [path.join(root, 'scripts/check-ledgers.mjs')], { cwd: root, encoding: 'utf8' });

describe('image ledger: brand assets of unknown origin', () => {
  it('marks every baseline brand image as unknown provenance, to be replaced', () => {
    const { entries } = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    const baseline = entries.filter((e: { addedBy: string }) => e.addedBy === 'baseline import at 192e9ea');
    expect(baseline).toHaveLength(17);
    for (const e of baseline) {
      expect(e.kind, e.path).toBe('unknown');
      expect(e.licence, e.path).toBe('unknown');
      expect(e.status, e.path).toBe('replace');
    }
  });
  it('the checker accepts status "replace" and rejects a cleared image of unknown origin', () => {
    expect(run().status).toBe(0);
    const original = fs.readFileSync(ledgerPath, 'utf8');
    try {
      const j = JSON.parse(original);
      j.entries[0].status = 'cleared';
      fs.writeFileSync(ledgerPath, JSON.stringify(j, null, 2) + '\n');
      const r = run();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/unknown (origin|licence).*cleared|cannot be cleared/i);
    } finally { fs.writeFileSync(ledgerPath, original); }
  });
});
