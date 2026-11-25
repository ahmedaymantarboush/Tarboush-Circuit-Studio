// Self-test for scripts/known-gaps.mjs. Run: node scripts/known-gaps.check.mjs (named without .test. so vitest ignores it).
import assert from 'node:assert/strict';
import { validateKnownGaps } from './known-gaps.mjs';

const good = { id: 'mcu-uart-no-pad-edges', area: 'mcu', summary: 'UART is byte-level, no pad edges', severity: 'medium', status: 'open', owner: 'mcu-emulation', evidence: 'docs/notes/mcu-esp32-docs-study.md', nextStep: 'ask upstream or model the UART pad', added: '2026-11-25' };
const run = (entries, exists = () => true) => validateKnownGaps({ schema: 1, entries }, { exists });
assert.deepEqual(run([good]), []);
assert.ok(run([{ ...good, owner: '' }]).some((e) => /owner/.test(e)), 'owner is required');
assert.ok(run([{ ...good, owner: undefined }]).some((e) => /owner/.test(e)));
assert.ok(run([{ ...good, severity: 'meh' }]).some((e) => /severity/.test(e)));
assert.ok(run([{ ...good, status: 'someday' }]).some((e) => /status/.test(e)));
assert.ok(run([good, good]).some((e) => /duplicate/.test(e)));
assert.ok(run([{ ...good, evidence: 'docs/nope.md' }], () => false).some((e) => /evidence/.test(e)), 'a path evidence must exist');
assert.deepEqual(run([{ ...good, evidence: 'https://example.com/x' }], () => false), [], 'URL evidence is not checked on disk');
assert.ok(run([{ ...good, added: 'yesterday' }]).some((e) => /added/.test(e)));
assert.ok(run([{ ...good, status: 'closed' }]).some((e) => /closedReason/.test(e)), 'closing a gap needs a reason');
assert.ok(validateKnownGaps({ schema: 1 }, { exists: () => true }).some((e) => /entries/.test(e)));
console.log('known-gaps self-test: 10 checks passed');
