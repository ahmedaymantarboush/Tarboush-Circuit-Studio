// @vitest-environment node
// Slice 5 stage B: GrantBook.snapshot(now) is a read-only view of the live grants for the transport
// (single source of truth; no mirrored list). Frozen, empty once revoked, never aliases book state.
import { describe, expect, it } from 'vitest';
import { GrantBook } from '../simulation/realmode/netPolicy';

const O = { scheme: 'https' as const, host: 'a.example.com', port: 443 };
describe('GrantBook.snapshot', () => {
  it('lists granted origins with their methods; empty when nothing is granted', () => {
    const b = new GrantBook();
    expect(b.snapshot(0)).toEqual([]);
    b.grant(O, new Set(['GET', 'HEAD'] as const));
    const s = b.snapshot(0);
    expect(s.length).toBe(1);
    expect(s[0].origin.host).toBe('a.example.com');
    expect([...s[0].methods].sort()).toEqual(['GET', 'HEAD']);
  });
  it('is empty after revokeAll and after the hidden-revoke limit', () => {
    const b = new GrantBook();
    b.grant(O, new Set(['GET'] as const));
    b.revokeAll();
    expect(b.snapshot(0)).toEqual([]);
    const c = new GrantBook();
    c.grant(O, new Set(['GET'] as const));
    c.noteHidden(1000);
    expect(c.snapshot(1000 + 299_999).length).toBe(1);
    expect(c.snapshot(1000 + 300_000)).toEqual([]);
  });
  it('the method sets in a snapshot are copies: tampering with one never changes what the book allows', () => {
    const b = new GrantBook();
    b.grant(O, new Set(['GET'] as const));
    (b.snapshot(0)[0].methods as Set<string>).add('DELETE');
    expect(b.isAllowed(O, 'DELETE', 0)).toBe('blocked');
    expect([...b.snapshot(0)[0].methods]).toEqual(['GET']);
  });
  it('is frozen and a later grant does not mutate an earlier snapshot', () => {
    const b = new GrantBook();
    b.grant(O, new Set(['GET'] as const));
    const s = b.snapshot(0);
    expect(Object.isFrozen(s)).toBe(true);
    b.grant({ ...O, host: 'b.example.com' }, new Set(['GET'] as const));
    expect(s.length).toBe(1);
    expect(b.snapshot(0).length).toBe(2);
  });
});
