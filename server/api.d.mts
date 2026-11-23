import type { IncomingMessage, ServerResponse } from 'node:http';
export interface StudioApiOptions {
  root: string;
  projectsDir: string;
  dataDir?: string;
  allowLocalRemotes?: boolean;
  webFetchImpl?: typeof fetch;
  webRetries?: number;
}
export function createStudioApi(
  opts: StudioApiOptions,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;
