// @vitest-environment node
// Real Wi-Fi mode, slice 4: the bridge's OWN terminal is the consent surface (plan rev 3 section 3.4-3.5).
// TTY-only (piped/redirected stdin denies everything), EOF denies pending and future prompts, every
// printed field ANSI-escaped, prompts serialized one at a time, 'revoke' reaches the revoke callback.
import { describe, expect, it } from 'vitest';
import { Readable, Writable } from 'node:stream';
import { createTerminalPrompter, escapeTerminal } from '../bridge/terminalConsent';

function fakeStdin(isTTY: boolean) {
  const r = new Readable({ read() { /* pushed by the test */ } }) as Readable & { isTTY: boolean };
  r.isTTY = isTTY;
  return r;
}
function fakeStdout() {
  const chunks: string[] = [];
  const w = new Writable({ write(c, _e, cb) { chunks.push(c.toString('latin1')); cb(); } });
  return { w, text: () => chunks.join('') };
}
const spec = { origin: 'https://a.example.com:443', method: 'GET', runId: 'run-7', projectId: 'proj-42' };

describe('escapeTerminal', () => {
  it('backslash-escapes ESC and control characters, keeps plain text', () => {
    const ESC = String.fromCharCode(27);
    expect(escapeTerminal('plain text 123')).toBe('plain text 123');
    expect(escapeTerminal('a' + ESC + 'b')).toBe('a\\eb');
    expect(escapeTerminal('x\ny\rz')).toBe('x\\ny\\rz');
    expect(escapeTerminal('del' + String.fromCharCode(127))).toBe('del\\x7f');
  });
});

describe('terminal prompter', () => {
  it('a non-TTY stdin prints consent unavailable once and denies everything', async () => {
    const stdin = fakeStdin(false);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    expect(await p.ask(spec)).toBe('deny');
    expect(await p.ask(spec)).toBe('deny');
    const t = out.text();
    expect(t).toContain('consent unavailable');
    expect(t.indexOf('consent unavailable')).toBe(t.lastIndexOf('consent unavailable')); // printed once
  });
  it('y allows, n denies, garbage denies (live answers and type-ahead)', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const tick = () => new Promise<void>((r) => setImmediate(r));
    const prompts = () => out.text().split('Allow?').length - 1;
    // live answers: typed after the prompt printed, pinned against an always-allow mutation
    const a = p.ask(spec);
    while (prompts() === 0) await tick;
    stdin.push('y\n');
    expect(await a).toBe('allow');
    const b = p.ask(spec);
    while (prompts() === 1) await tick;
    stdin.push('n\n');
    expect(await b).toBe('deny');
    // type-ahead: typed before the prompt printed (real terminals queue it), garbage denies
    const c = p.ask(spec);
    stdin.push('maybe\n');
    expect(await c).toBe('deny');
    p.close();
  });
  it('the prompt shows run id, project identity, canonical origin, method and the effects sentence', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const a = p.ask({ ...spec, method: 'POST' });
    stdin.push('n\n');
    await a;
    const t = out.text();
    expect(t).toContain('run-7');
    expect(t).toContain('proj-42');
    expect(t).toContain('https://a.example.com:443');
    expect(t).toContain('POST');
    expect(t.toLowerCase()).toContain('leaves this computer'); // the real-world effects sentence
    p.close();
  });
  it('no raw ESC byte ever reaches the terminal, even from hostile fields', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const a = p.ask({ origin: 'https://evil.example.com:443', method: 'GET', runId: 'run-[2J', projectId: 'p' });
    stdin.push('n\n');
    await a;
    expect(out.text()).not.toContain(''); // escaped as \\e
    p.close();
  });
  it('concurrent asks are serialized: one prompt on the terminal at a time', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const a = p.ask({ ...spec, origin: 'https://one.example.com:443' });
    const b = p.ask({ ...spec, origin: 'https://two.example.com:443' });
    await new Promise((r) => setTimeout(r, 50));
    expect(out.text()).toContain('one.example.com');
    expect(out.text()).not.toContain('two.example.com'); // second prompt waits
    stdin.push('y\n');
    await a;
    await new Promise((r) => setTimeout(r, 50));
    expect(out.text()).toContain('two.example.com');
    stdin.push('n\n');
    await b;
    p.close();
  });
  it('stdin EOF denies the pending prompt and every later one', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const a = p.ask(spec);
    stdin.push(null); // EOF
    expect(await a).toBe('deny');
    expect(await p.ask(spec)).toBe('deny');
    p.close();
  });
  it("a 'revoke' line outside a prompt reaches the revoke callback and is not an answer", async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    let revoked = 0;
    const p = createTerminalPrompter({ stdin, stdout: out.w, onRevoke: () => { revoked++; } });
    stdin.push('revoke\n');
    await new Promise((r) => setTimeout(r, 50));
    expect(revoked).toBe(1);
    p.close();
  });
});
