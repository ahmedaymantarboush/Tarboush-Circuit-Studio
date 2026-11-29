// Real Wi-Fi mode, slice 4: the bridge's OWN terminal is the only consent surface (plan rev 3
// section 3.4-3.5). Rules: stdin must be a TTY or every grant request is denied (piped or
// pre-recorded approval is never accepted); stdin EOF denies the pending prompt and every later
// one; every printed field is escaped with the safeReason property class so a hostile string
// cannot draw on the terminal; prompts are serialized one at a time; a 'revoke' line outside a
// prompt goes to onRevoke; a line typed with no prompt pending is DISCARDED, never buffered (QA1);
// the bridge can cancel a prompt it timed out via the AbortSignal.
import type * as readline from 'node:readline';
import type { ConsentPrompter } from './bridge';
import { safeReasonPattern } from './transport';

/** Backslash-escape everything the safeReason property class marks unsafe (transport.ts): C0 and C1
 * controls, bidi and zero-width format characters, line/paragraph separators, surrogates, private-use
 * and unassigned code points. ESC/newline/CR get readable escapes; plain text passes through unchanged. */
export function escapeTerminal(s: string): string {
  return s.replace(safeReasonPattern(), (c) => {
    const cp = c.codePointAt(0)!;
    if (c === '\x1b') return '\\e';
    if (c === '\n') return '\\n';
    if (c === '\r') return '\\r';
    return cp <= 0xff ? `\\x${cp.toString(16).padStart(2, '0')}` : `\\u${cp.toString(16).padStart(4, '0')}`;
  });
}

export interface TerminalPrompterOptions {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  stdout: NodeJS.WritableStream;
  onRevoke?: () => void;
}

const EFFECTS = 'This request really leaves this computer; even a GET can have effects on the service (logging, counters, actions triggered by a URL).';

export function createTerminalPrompter(opts: TerminalPrompterOptions): ConsentPrompter & { close(): void } {
  const tty = opts.stdin.isTTY === true;
  let eof = false;
  let closed = false;
  let announcedUnavailable = false;
  let chain: Promise<void> = Promise.resolve(); // one prompt on the terminal at a time
  let current: { resolve: (d: 'allow' | 'deny') => void } | null = null;

  // Lazy require keeps the module importable where readline is unwanted.
  const rl: readline.Interface = require('node:readline').createInterface({ input: opts.stdin, terminal: false });
  rl.on('line', (line) => {
    const t = line.trim().toLowerCase();
    if (current) current.resolve(t === 'y' || t === 'yes' ? 'allow' : 'deny');
    else if (t === 'revoke') opts.onRevoke?.();
    // Anything else with no prompt pending is DISCARDED (QA1): no type-ahead buffer, so a stray y
    // typed earlier can never answer a later prompt.
  });
  rl.on('close', () => { // stdin EOF: deny the pending prompt and every later one
    eof = true;
    current?.resolve('deny');
  });

  const print = (s: string) => opts.stdout.write(s + '\n');

  function askOnce(spec: { origin: string; method: string; runId: string; projectId: string }, signal?: AbortSignal): Promise<'allow' | 'deny'> {
    if (!tty) {
      if (!announcedUnavailable) { announcedUnavailable = true; print('consent unavailable: stdin is not a TTY; every grant request is denied.'); }
      return Promise.resolve('deny');
    }
    if (eof || closed) return Promise.resolve('deny');
    if (signal?.aborted) return Promise.resolve('deny'); // settled before its turn: never prints (v2)
    print('Real network consent requested');
    print(`  run:     ${escapeTerminal(spec.runId)}`);
    print(`  project: ${escapeTerminal(spec.projectId)}`);
    print(`  origin:  ${escapeTerminal(spec.origin)}`);
    print(`  method:  ${escapeTerminal(spec.method)}`);
    print(`  ${EFFECTS}`);
    print('Allow? [y/n]');
    return new Promise<'allow' | 'deny'>((resolve) => {
      const finish = (d: 'allow' | 'deny') => { if (current) { current = null; resolve(d); } };
      current = { resolve: finish };
      // The bridge cancels a prompt it has timed out: resolve deny and stop listening for its answer.
      if (signal?.aborted) finish('deny');
      else signal?.addEventListener('abort', () => finish('deny'), { once: true });
    });
  }

  return {
    ask(spec, signal?: AbortSignal) { // serialize: a prompt prints only after the previous one settled
      const r = chain.then(() => askOnce(spec, signal));
      chain = r.then(() => undefined, () => undefined);
      return r;
    },
    close() { closed = true; current?.resolve('deny'); rl.close(); },
  };
}
