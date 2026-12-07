import type { IncomingMessage, ServerResponse } from 'node:http';
export const WEB_PREFIX: string;
export function isLoopbackRequest(req: IncomingMessage): boolean;
export function createEsp32simWebApi(opts: { engineDir: string; romDir?: string; romPolicy?: unknown; romFetch?: { state(name: string): unknown; start(name: string): unknown } }): (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
export function isEngineStoragePath(rawUrl: string): boolean;
export function denyEngineStorage(req: IncomingMessage, res: ServerResponse, next: () => void): void;
