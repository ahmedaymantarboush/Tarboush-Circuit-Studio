// Whole-catalog honesty audit. Every catalog part whose simulation level is visual-only (or I2C ACK only) must carry a validation card
// labelled visual-only; every firmware-API part's card must not claim visual-only; a visual-only part must not have a card claiming a model.
// The parts that do not meet this yet are written down in docs/ledgers/part-label-gaps.json. The ledger must match exactly: a new gap
// fails the test (add the card or fix the label), and a closed gap fails it too (remove the entry), so it can only shrink.
// Regenerate after fixing: UPDATE_PART_LABEL_GAPS=1 npx vitest run src/__tests__/catalogAudit.test.ts
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { partCoverage, type Level } from '../catalog/partCoverage';

const root = path.resolve(__dirname, '../..');
const LEDGER = path.join(root, 'docs/ledgers/part-label-gaps.json');
const LABELS = ['ideal', 'generic-model', 'vendor-model', 'visual-only', 'measured'];

const cards = new Map<string, string>();
for (const f of fs.readdirSync(path.join(root, 'docs/validation'))) {
  if (!f.endsWith('.md') || ['README.md', 'TEMPLATE.md'].includes(f)) continue;
  const m = /^## Accuracy label\s*\n+\s*`?([a-z-]+)`?/m.exec(fs.readFileSync(path.join(root, 'docs/validation', f), 'utf8'));
  cards.set(f.slice(0, -3), m?.[1] ?? '');
}

function audit(extra: Parameters<typeof partCoverage>[0][] = []) {
  const noCard: Record<string, Level> = {};
  const wrongLabel: Record<string, string> = {};
  for (const c of [...COMPONENT_CATALOG, ...extra]) {
    const { level } = partCoverage(c);
    const label = cards.get(c.kind);
    const needsVisualLabel = level === 'visual' || level === 'ack-only';
    if (label === undefined) {
      if (needsVisualLabel || level === 'firmware-api' || level === 'bus-model') noCard[c.kind] = level;
      continue;
    }
    if (needsVisualLabel && label !== 'visual-only') wrongLabel[c.kind] = `${level} part, card says ${label}`;
    if (level === 'firmware-api' && label === 'visual-only') wrongLabel[c.kind] = `firmware-api part, card says visual-only`;
  }
  return { noCard, wrongLabel };
}
const sorted = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

describe('catalog audit: every part with no real model says so on a card', () => {
  const found = audit();
  if (process.env.UPDATE_PART_LABEL_GAPS) {
    fs.writeFileSync(LEDGER, JSON.stringify({ about: 'Parts that do not yet meet the honest-label rule in src/__tests__/catalogAudit.test.ts. Must match the audit exactly.', noCard: sorted(found.noCard), wrongLabel: sorted(found.wrongLabel) }, null, 2) + '\n');
  }
  const ledger = JSON.parse(fs.readFileSync(LEDGER, 'utf8')) as { noCard: Record<string, string>; wrongLabel: Record<string, string> };

  it('every card has an accepted accuracy label and a real catalog kind', () => {
    const kinds = new Set(COMPONENT_CATALOG.map((c) => c.kind));
    for (const [kind, label] of cards) {
      expect(kinds.has(kind), `card ${kind}.md has no catalog part of that kind`).toBe(true);
      expect(LABELS.includes(label), `${kind}: label "${label}"`).toBe(true);
    }
  });

  it('no part outside the ledger lacks a card, and the ledger lists nothing that has since got one', () => {
    expect(sorted(found.noCard)).toEqual(sorted(ledger.noCard as Record<string, Level>));
  });

  it('no card contradicts what the part really does (visual-only part with a model label, firmware part labelled visual-only)', () => {
    expect(sorted(found.wrongLabel)).toEqual(sorted(ledger.wrongLabel));
  });

  it('every visual-only or ACK-only part is either carded as visual-only or on the ledger (nothing silent)', () => {
    for (const c of COMPONENT_CATALOG) {
      const { level } = partCoverage(c);
      if (level !== 'visual' && level !== 'ack-only') continue;
      const ok = cards.get(c.kind) === 'visual-only' || c.kind in ledger.noCard || c.kind in ledger.wrongLabel;
      expect(ok, `${c.kind} is ${level} with no honest label and is not on the ledger`).toBe(true);
    }
  });

  it('the checks bite: a visual-only part with a model label and a missing card are both detected', () => {
    // a synthetic ack-only part (no catalog part needs to be ack-only any more): an I2C device with no model
    const ack = 'zz-ack-probe', probe = [{ kind: ack, behavior: 'i2c-device', i2cAddress: 0x7f } as never];
    expect(partCoverage(probe[0]).level).toBe('ack-only');
    expect(partCoverage({ kind: 'tft-ili9341', behavior: 'display' } as never).level).toBe('visual');
    expect(cards.get('tft-ili9341')).toBe('visual-only');
    // no card: the audit must list it as missing
    expect(audit(probe).noCard[ack]).toBe('ack-only');
    // a model label: the audit must call it wrong
    cards.set(ack, 'generic-model');
    try {
      expect(audit(probe).wrongLabel[ack]).toBe('ack-only part, card says generic-model');
      cards.set(ack, 'visual-only');
      expect(audit(probe).noCard[ack]).toBeUndefined(); expect(audit(probe).wrongLabel[ack]).toBeUndefined();
    } finally { cards.delete(ack); }
    // every part with a bus model has a card now
    expect(Object.values(found.noCard)).not.toContain('bus-model');
  });
});
