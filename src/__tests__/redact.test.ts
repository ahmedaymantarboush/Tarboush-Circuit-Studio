// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const { redact, redactError } = createRequire(import.meta.url)('../../desktop/redact.cjs');

const T = ['github', 'pat_11ABCDEFG0canaryTOKENvalue_9z8y7x'].join('_');
const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('redact', () => {
  it('removes the exact token wherever it appears, including url-encoded', () => {
    const t = 'tok en+/=';
    expect(redact(`x ${T} y`, [T])).not.toContain(T);
    expect(redact(`q=${encodeURIComponent(t)}`, [t])).not.toContain(encodeURIComponent(t));
  });
  it('removes the Basic and Bearer credentials a git client sends, even for a token it was not told about', () => {
    const basic = b64(`x-access-token:${T}`);
    expect(redact(`Authorization: Basic ${basic}`, [])).not.toContain(basic);
    expect(redact(`Authorization: Basic ${basic}`, [T])).not.toContain(basic);
    expect(redact(`authorization: bearer abc.def-123`, [])).not.toMatch(/abc\.def/);
  });
  it('removes the base64 of user:token for the registered token', () => {
    const basic = b64(`x-access-token:${T}`);
    expect(redact(`header ${basic} end`, [T])).not.toContain(basic);
  });
  it('removes GitHub token shapes without knowing the token', () => {
    for (const s of ['ghp_' + 'a'.repeat(36), 'gho_' + 'b'.repeat(36), 'ghs_' + 'c'.repeat(36), 'github_pat_' + 'd'.repeat(40)]) {
      expect(redact(`oops ${s} oops`, [])).not.toContain(s);
    }
  });
  it('removes userinfo from URLs', () => {
    const r = redact('fetch https://alice:hunter2@github.com/a/b.git failed', []);
    expect(r).not.toContain('hunter2');
    expect(r).toContain('github.com/a/b.git');
  });
  it('ignores empty or too-short secrets instead of blanking the whole message', () => {
    expect(redact('hello world', ['', 'a'])).toBe('hello world');
  });
  it('redactError returns a plain object with no stack and no cause, and the token is gone', () => {
    const e: any = new Error(`HTTP 403 for password ${T}`); e.code = 'HttpError'; e.data = { headers: { authorization: `Basic ${b64(`u:${T}`)}` } }; e.response = T;
    const r = redactError(e, [T]);
    expect(Object.keys(r).sort()).toEqual(['code', 'message']);
    expect(JSON.stringify(r)).not.toContain(T);
    expect(JSON.stringify(r)).not.toContain(b64(`u:${T}`));
    expect(redactError('plain ' + T, [T]).message).not.toContain(T);
    expect(redactError(undefined, [T]).message).toBe('unknown error');
  });
});
