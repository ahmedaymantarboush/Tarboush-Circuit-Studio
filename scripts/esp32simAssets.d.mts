export declare const ASSET_SUBDIR: string;
export interface ServedEntry { file: string; sha256: string; bytes: number }
export interface ServedManifest { pin?: string; engine: ServedEntry; roms: Record<string, ServedEntry> }
export declare function buildManifest(input: {
  pin: { commit: string };
  policy: { release: string; license: string; files: Record<string, { chip: string; size: number; sha256: string }> };
  engine: { bytes: Uint8Array };
  roms: Map<string, Uint8Array>;
}): ServedManifest;
export declare function publishEsp32simAssets(opts?: { root?: string; fetchRoms?: boolean; log?: (line: string) => void }):
  Promise<{ published: true; dir: string; manifest: ServedManifest } | { published: false; reason: string }>;
