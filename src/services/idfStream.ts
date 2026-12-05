/**
 * The client side of the streaming build: what to do with each progress slice, and the words for each end state.
 *
 * The server addresses the log by offset (buildProgress returns `next`, the length of the log so far). A poll must ask for
 * `from = next` and never restart at zero: re-reading the whole log on every tick looks fine on a short build and loses the
 * middle of a long one. If a slice does not line up with where we are, the stream fetches the whole log once instead of
 * guessing, so a gap is repaired rather than skipped.
 */
import type { IdfBuildState, IdfProgress } from './idfClient';

export const POLL_MS = 400;

export interface StreamState {
  text: string;
  /** Byte-for-byte offset into the server's log: the `next` of the last slice we applied. */
  offset: number;
  state: IdfBuildState;
  elapsedMs: number;
  error: string | null;
  bin: string | null;
  truncated: boolean;
  /** True when a slice did not line up, so the caller should read the whole log once. */
  needsFullLog: boolean;
}

export const initialStream = (): StreamState => ({
  text: '',
  offset: 0,
  state: 'running',
  elapsedMs: 0,
  error: null,
  bin: null,
  truncated: false,
  needsFullLog: false,
});

/** Folds one progress slice into the stream. Never rewinds the offset, and flags a gap instead of silently skipping it. */
export function applyProgress(prev: StreamState, p: IdfProgress): StreamState {
  const next = Number.isFinite(p?.next) ? Number(p.next) : prev.offset;
  const chunk = typeof p?.chunk === 'string' ? p.chunk : '';
  const base = {
    state: (p?.state ?? prev.state) as IdfBuildState,
    elapsedMs: Number.isFinite(p?.elapsedMs) ? Number(p.elapsedMs) : prev.elapsedMs,
    error: p?.error ?? null,
    bin: p?.bin ?? prev.bin,
    truncated: Boolean(p?.truncated ?? prev.truncated),
    needsFullLog: false,
  };
  if (next < prev.offset) return { ...prev, ...base, needsFullLog: false };
  if (prev.offset + chunk.length === next) return { ...prev, ...base, text: prev.text + chunk, offset: next };
  if (chunk.length === 0 && next === prev.offset) return { ...prev, ...base };
  // The slice does not start where we are: ask for the whole log rather than restarting the count and losing the middle.
  return { ...prev, ...base, needsFullLog: true };
}

/** Replaces the stream with a whole log read (after a gap, or when the panel is opened on an old session). */
export function withFullLog(prev: StreamState, log: { log: string; state?: IdfBuildState; error?: string | null; truncated?: boolean }): StreamState {
  const text = typeof log?.log === 'string' ? log.log : prev.text;
  return {
    ...prev,
    text,
    offset: text.length,
    state: (log?.state ?? prev.state) as IdfBuildState,
    error: log?.error ?? prev.error,
    truncated: Boolean(log?.truncated ?? prev.truncated),
    needsFullLog: false,
  };
}

export const isTerminal = (state: IdfBuildState): boolean => state !== 'running';

const secs = (ms: number): string => {
  const s = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${s % 60} s`;
};

/**
 * The sentence the panel shows when a build ends. Killed is not failed: a build the system ended (usually for memory) says so,
 * because the next thing to do about it is different from what a compiler error asks for.
 */
export function stateLine(state: IdfBuildState, error?: string | null, elapsedMs = 0): string {
  switch (state) {
    case 'ok':
      return `Build finished in ${secs(elapsedMs)}.`;
    case 'failed':
      return error && error.trim() ? error.trim() : 'The build failed.';
    case 'canceled':
      return 'Build canceled. The log below is what it printed before it stopped.';
    case 'timeout':
      return error && error.trim() ? error.trim() : 'The build timed out and was stopped.';
    case 'killed':
      return 'The build was killed before it finished. The system ended the process, which usually means it ran out of memory; this is not a compiler error, and the log below stops where it was cut off.';
    case 'lost':
      return 'The build process disappeared before it reported an exit code, so the end is unknown. The log below is everything it printed.';
    case 'stalled':
      return 'The build stopped producing output and did not finish, so it was stopped.';
    default:
      return 'That build is not on the server any more. The log below is the last copy this window had.';
  }
}

/** The short label next to the log while the build runs. No percentage: the server gives slices and a state, not a fraction. */
export function runningLine(elapsedMs: number, bytes: number): string {
  return `Building… ${secs(elapsedMs)} elapsed, ${bytes} bytes of output`;
}
