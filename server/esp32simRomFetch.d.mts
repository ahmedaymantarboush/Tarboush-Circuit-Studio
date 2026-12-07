export type RomFetchPhase = 'absent' | 'partial' | 'downloading' | 'present' | 'failed' | 'unknown';
export interface RomFetchState { ok: boolean; name: string; phase: RomFetchPhase; bytes: number; total: number | null; message?: string }
export const ROM_FILES: Readonly<Record<'rom-esp32s3' | 'rom-esp32', string>>;
export interface RomFetchGet {
  (url: string, o: { headers?: Record<string, string>; maxBytes: number; hosts: string[] }): Promise<{
    status: number; headers: Record<string, string | string[] | undefined>; body: AsyncIterable<Uint8Array>;
  }>;
}
export function createRomFetcher(o: { romDir: string; romPolicy: unknown; get?: RomFetchGet }): {
  state(name: string): RomFetchState;
  start(name: string): RomFetchState;
  whenSettled(name: string): Promise<void>;
  archiveUrl(): string;
};
