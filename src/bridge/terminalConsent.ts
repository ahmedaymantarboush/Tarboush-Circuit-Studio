// Real Wi-Fi mode, slice 4: the bridge's OWN terminal is the only consent surface (plan rev 3
// section 3.4-3.5). Rules: stdin must be a TTY or every grant request is denied (piped or
// pre-recorded approval is never accepted); stdin EOF denies the pending prompt and every later
// one; every printed field is ANSI-escaped so a hostile string cannot draw on the terminal;
// prompts are serialized one at a time; a 'revoke' line outside a prompt goes to onRevoke.
import type * as readline from 'node:readline';
import type { ConsentPrompter } from './bridge';

/** Backslash-escape ESC and every control character; plain text passes through unchanged. */
export function escapeTerminal(s: string): string {
  return s.replace(/[\x00-\x1f\x7f]/g, (c) =>
    c === '\x1b' ? '\\e' : c === '\n' ? '\\n' : c === '\r' ? '\\r' : `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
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
  const typeAhead: string[] = []; // real terminals queue type-ahead; an early answer still counts (bounded)

  // Lazy require keeps the module importable where readline is unwanted.
  const rl: readline.Interface = require('node:readline').createInterface({ input: opts.stdin, terminal: false });
  rl.on('line', (line) => {
    const t = line.trim().toLowerCase();
    if (current) current.resolve(t === 'y' || t === 'yes' ? 'allow' : 'deny');
    else if (t === 'revoke') opts.onRevoke?.();
    else if (t !== '' && typeAhead.length < 8) typeAhead.push(t);
  });
  rl.on('close', () => { // stdin EOF: deny the pending prompt and every later one
    eof = true;
    current?.resolve('deny');
  });

  const print = (s: string) => opts.stdout.write(s + '\n');

  function askOnce(spec: { origin: string; method: string; runId: string; projectId: string }): Promise<'allow' | 'deny'> {
    if (!tty) {
      if (!announcedUnavailable) { announcedUnavailable = true; print('consent unavailable: stdin is not a TTY; every grant request is denied.'); }
      return Promise.resolve('deny');
    }
    if (eof || closed) return Promise.resolve('deny');
    print('Real network consent requested');
    print(`  run:     ${escapeTerminal(spec.runId)}`);
    print(`  project: ${escapeTerminal(spec.projectId)}`);
    print(`  origin:  ${escapeTerminal(spec.origin)}`);
    print(`  method:  ${escapeTerminal(spec.method)}`);
    print(`  ${EFFECTS}`);
    print('Allow? [y/n]');
    return new Promise<'allow' | 'deny'>((resolve) => {
      current = { resolve: (d) => { current = null; resolve(d); } };
      const ahead = typeAhead.shift(); // a line typed before this prompt printed answers it
      if (ahead !== undefined) current.resolve(ahead === 'y' || ahead === 'yes' ? 'allow' : 'deny');
    });
  }

  return {
    ask(spec) { // serialize: a prompt prints only after the previous one settled
      const r = chain.then(() => askOnce(spec));
      chain = r.then(() => undefined, () => undefined);
      return r;
    },
    close() { closed = true; current?.resolve('deny'); rl.close(); },
  };
}
