import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const ledgerPath = path.join(root, 'docs/ledgers/images.json');
const run = () => spawnSync(process.execPath, [path.join(root, 'scripts/check-ledgers.mjs')], { cwd: root, encoding: 'utf8' });

describe('image ledger: brand assets of unknown origin', () => {
  it('no image of unknown origin is cleared; any unknown image is marked for replacement', () => {
    const { entries } = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    for (const e of entries as Array<{ path: string; kind: string; licence: string; status: string }>) {
      if (e.kind === 'unknown' || e.licence === 'unknown') expect(e.status, e.path).toBe('replace');
      else expect(['cleared', 'needs-review'], e.path).toContain(e.status);
    }
  });
  it('the checker passes the committed ledger and rejects a cleared image of unknown origin', () => {
    expect(run().status).toBe(0);
    const original = fs.readFileSync(ledgerPath, 'utf8');
    try {
      const j = JSON.parse(original);
      j.entries[0].kind = 'unknown';
      j.entries[0].licence = 'unknown';
      j.entries[0].status = 'cleared';
      fs.writeFileSync(ledgerPath, JSON.stringify(j, null, 2) + '\n');
      const r = run();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/unknown (origin|licence).*cleared|cannot be cleared/i);
    } finally { fs.writeFileSync(ledgerPath, original); }
  });
});
