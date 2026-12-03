// Types for xtensa-toolchain-lib.mjs, which the tests import directly (same shape as desktop-smoke-lib.d.mts).
export interface XtensaPin {
  name: string; version: string; url: string; sha256: string; licence: string; fetched: string;
}
export interface TarMember { path: string; type: string; link: string; size: number; mode: string; data: Uint8Array; copyFrom?: string; copyBytes?: number }
export declare const ALLOWED_HOSTS: string[];
export declare const MAX_REDIRECT_HOPS: number;
export declare const FETCH_STALL_MS: number;
export declare const FETCH_TIMEOUT_MS: number;
export declare const MAX_CHECKSUM_BYTES: number;
export declare function checkUrlAllowed(rawUrl: string, allowedHosts?: string[]): URL;
export declare const MAX_COMPRESSED_BYTES: number;
export declare const FETCH_TIMEOUT_MS: number;
export declare const MAX_EXPANDED_BYTES: number;
export declare const RATIO_CHECK_MIN_BYTES: number;
export declare const MAX_EXPANSION_RATIO: number;
export declare const MAX_LONG_NAME_BYTES: number;
export declare const MAX_PAX_RECORD_BYTES: number;
export declare const MAX_GZIP_HEADER_BYTES: number;
export declare const MAX_MEMBERS: number;
export declare function validatePin(pin: XtensaPin, allowedHosts?: string[]): XtensaPin;
export declare function checkRedirect(fromHost: string, toHost: string, hops: number, allowedHosts?: string[]): string;
export declare function checkSha256(bytes: Uint8Array, expected: string): true;
export declare function checkSymlinkTarget(name: string, target: string): string;
export declare function readTarBounded(bytes: Uint8Array, opts?: { maxExpandedBytes?: number; maxMembers?: number }): TarMember[];
export declare function checkExpansion(compressedBytes: number, expandedBytes: number, opts?: { maxExpandedBytes?: number; ratioMinBytes?: number; maxRatio?: number }): number;
export declare function parseGzipHeader(head: Uint8Array): number;
export declare function gunzipToTempFile(compressedPath: string, opts?: { cacheDir: string; maxExpandedBytes?: number; ratioMinBytes?: number; maxRatio?: number }): Promise<{ path: string; expandedBytes: number }>;
export declare function fetchText(url: string, opts?: { allowedHosts?: string[]; fetchImpl?: (url: string, init?: unknown) => Promise<any>; maxBytes?: number; stallMs?: number; timeoutMs?: number }): Promise<{ url: string; text: string; bytes: number }>;
export declare function fetchToolchain(pin: XtensaPin, opts: { cacheDir: string; repoRoot?: string; allowedHosts?: string[]; maxCompressedBytes?: number; timeoutMs?: number; stallMs?: number; fetchImpl?: (url: string, init?: unknown) => Promise<any> }): Promise<{ path: string; bytes: number; sha256: string; url: string }>;
export declare function resolveThroughExisting(p: string): string;
export declare function parseChecksumFile(text: string, assetName: string): { sha256: string; bytes: number };
export declare function parseSha256File(text: string): string;
export declare function checkPublisherChecksum(pin: XtensaPin & { bytes?: number }, checksumText: string): { sha256: string; bytes: number };
export declare function checkPublisherSha256(pinSha256: string, publisherText: string): true;
export declare function installToolchain(pin: XtensaPin, opts: { destDir?: string; cacheDir: string; repoRoot?: string; publisherChecksumText?: string; checksumUrl?: string; timeoutMs?: number; stallMs?: number; fetchImpl?: (url: string, init?: unknown) => Promise<any>; maxExpandedBytes?: number; ratioMinBytes?: number; maxRatio?: number }): Promise<{ counts: { files: number; dirs: number; symlinks: number; hardlinks: number }; entries: number; expandedBytes: number; sha256: string }>;
export declare function extractTar(entries: TarMember[], destDir: string, opts?: { repoRoot?: string; pinSha256: string }): { files: number; dirs: number; symlinks: number; hardlinks: number };
export declare function cacheRoot(cacheDir: string, repoRoot: string): string;
