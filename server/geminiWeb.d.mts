export class WebRpcError extends Error {}
export interface Capture {
  url: string;
  headers: Record<string, string>;
  referrer?: string;
  form: Array<[string, string]>;
  frame: any;
  inner: any[];
  payload: { contents: Array<{ role: string; parts: Array<{ text: string }> }>; [k: string]: any };
}
export function parseCapture(text: string): Capture;
export function buildRequest(cap: Capture, contents: unknown[], systemInstruction: string, seq?: number): { url: string; init: any };
export function extractReply(raw: string): string;
export class GeminiWebSession {
  constructor(opts: { dataDir: string; fetchImpl?: typeof fetch; retries?: number; timeoutMs?: number });
  configured(): boolean;
  save(text: string | null): void;
  generate(contents: unknown[], systemInstruction: string): Promise<string>;
}
