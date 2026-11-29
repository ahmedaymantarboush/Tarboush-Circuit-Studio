// @vitest-environment node
// Real Wi-Fi mode, slice 4: the bridge's OWN terminal is the consent surface (plan rev 3 section 3.4-3.5).
// TTY-only (piped/redirected stdin denies everything), EOF denies pending and future prompts, every
// printed field escaped with the safeReason property class (C0/C1, bidi, zero-width), prompts serialized
// one at a time, 'revoke' reaches the revoke callback, and a line typed with no prompt pending is
// DISCARDED (never buffered): a stray y can never answer a later prompt (QA1).
import { describe, expect, it } from 'vitest';
import { Readable, Writable } from 'node:stream';
import { createTerminalPrompter, escapeTerminal } from '../bridge/terminalConsent';
import { safeReasonPattern } from '../bridge/transport';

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
const tick = () => new Promise<void>((r) => setImmediate(r));
const promptCount = (out: { text: () => string }) => out.text().split('Allow?').length - 1;
/** Answer LIVE: wait until the n-th prompt is printed, then type the line. */
const answerLive = async (stdin: Readable, out: { text: () => string }, n: number, line: string) => {
  while (promptCount(out) < n) await tick;
  stdin.push(line + '\n');
};

describe('escapeTerminal', () => {
  it('backslash-escapes ESC and control characters, keeps plain text', () => {
    const ESC = String.fromCharCode(27);
    expect(escapeTerminal('plain text 123')).toBe('plain text 123');
    expect(escapeTerminal('a' + ESC + 'b')).toBe('a\\eb');
    expect(escapeTerminal('x\ny\rz')).toBe('x\\ny\\rz');
    expect(escapeTerminal('del' + String.fromCharCode(127))).toBe('del\\x7f');
    expect(escapeTerminal('a' + String.fromCharCode(0) + 'b')).toBe('a\\x00b'); // NUL end of C0
    expect(escapeTerminal('a' + String.fromCharCode(30) + 'b')).toBe('a\\x1eb'); // RS end of C0
    expect(escapeTerminal('n' + String.fromCharCode(0x85) + 'l')).toBe('n\\x85l'); // C1 NEL
    expect(escapeTerminal('r' + String.fromCharCode(0x202e) + 'lo')).toBe('r\\u202elo'); // bidi RLO
    expect(escapeTerminal('z' + String.fromCharCode(0x200b) + 'w')).toBe('z\\u200bw'); // zero-width space
    expect(escapeTerminal('x' + String.fromCharCode(0x2028) + 'y')).toBe('x\\u2028y'); // line separator
  });
  it('the pattern is a factory: no shared /g regex carries lastIndex between callers (v2)', () => {
    const p1 = safeReasonPattern();
    p1.lastIndex = 7; // a caller dirties its own copy
    const p2 = safeReasonPattern();
    expect(p2).not.toBe(p1);
    expect(p2.lastIndex).toBe(0);
    const dirty = 'a' + String.fromCharCode(27) + String.fromCharCode(0x202e) + 'b';
    expect(escapeTerminal(dirty)).toBe('a\\e\\u202eb');
    expect(escapeTerminal(dirty)).toBe('a\\e\\u202eb'); // identical on every call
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
  it('y allows, n denies, garbage and an empty line (Enter) deny', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const a = p.ask(spec);
    await answerLive(stdin, out, 1, 'y');
    expect(await a).toBe('allow');
    const b = p.ask(spec);
    await answerLive(stdin, out, 2, 'n');
    expect(await b).toBe('deny');
    const c = p.ask(spec);
    await answerLive(stdin, out, 3, 'maybe');
    expect(await c).toBe('deny');
    const d = p.ask(spec);
    await answerLive(stdin, out, 4, ''); // bare Enter
    expect(await d).toBe('deny');
    p.close();
  });
  it('a line typed with no prompt pending is discarded: a stray y never answers a later prompt (QA1)', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    stdin.push('y\n'); // typed while nothing is asking - must NOT be buffered
    await new Promise((r) => setTimeout(r, 50));
    const a = p.ask(spec);
    await answerLive(stdin, out, 1, 'n'); // the prompt is still waiting; only this live n counts
    expect(await a).toBe('deny'); // had the stray y been kept, this would be 'allow'
    p.close();
  });
  it('an already-aborted ask never prints: the queued prompt is denied before it draws (v2)', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const slow = new AbortController();
    const a = p.ask(spec, slow.signal); // occupies the terminal
    while (promptCount(out) < 1) await tick;
    const ctl = new AbortController();
    const b = p.ask(spec, ctl.signal); // queued behind a
    ctl.abort(); // settled by the bridge before its turn to print
    await answerLive(stdin, out, 1, 'y');
    await a;
    expect(await b).toBe('deny');
    expect(promptCount(out)).toBe(1); // the aborted prompt never printed a second prompt
    p.close();
  });
  it('aborting an ask cancels the pending prompt: it resolves deny and a later line answers nothing', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const ctl = new AbortController();
    const a = p.ask(spec, ctl.signal);
    while (promptCount(out) < 1) await tick;
    ctl.abort(); // the bridge timed the prompt out
    expect(await a).toBe('deny');
    stdin.push('y\n'); // typed after the cancel: no prompt pending, discarded
    await new Promise((r) => setTimeout(r, 50));
    const b = p.ask(spec);
    await answerLive(stdin, out, 2, 'n');
    expect(await b).toBe('deny'); // the post-abort y answered nothing
    p.close();
  });
  it('the prompt shows run id, project identity, canonical origin, method and the effects sentence', async () => {
    const stdin = fakeStdin(true);
    const out = fakeStdout();
    const p = createTerminalPrompter({ stdin, stdout: out.w });
    const a = p.ask({ ...spec, method: 'POST' });
    await answerLive(stdin, out, 1, 'n');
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
    const a = p.ask({ origin: 'https://evil.example.com:443', method: 'GET', runId: 'run-' + String.fromCharCode(27) + '[2J', projectId: 'p' + String.fromCharCode(7) });
    await answerLive(stdin, out, 1, 'n');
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
    await answerLive(stdin, out, 1, 'y');
    await a;
    await new Promise((r) => setTimeout(r, 50));
    expect(out.text()).toContain('two.example.com');
    await answerLive(stdin, out, 2, 'n');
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
