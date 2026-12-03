// Types for xtensa-toolchain-lib.mjs, which the tests import directly (same shape as desktop-smoke-lib.d.mts).
export interface XtensaPin {
  name: string; version: string; url: string; sha256: string; licence: string; fetched: string;
}
export interface TarMember { path: string; type: string; link: string; size: number; mode: string; data: Uint8Array }
export declare const ALLOWED_HOSTS: string[];
export declare const MAX_REDIRECT_HOPS: number;
export declare const MAX_COMPRESSED_BYTES: number;
export declare const FETCH_TIMEOUT_MS: number;
export declare const MAX_EXPANDED_BYTES: number;
export declare const RATIO_CHECK_MIN_BYTES: number;
export declare const MAX_EXPANSION_RATIO: number;
export declare const MAX_LONG_NAME_BYTES: number;
export declare const MAX_PAX_RECORD_BYTES: number;
export declare function validatePin(pin: XtensaPin, allowedHosts?: string[]): XtensaPin;
export declare function checkRedirect(fromHost: string, toHost: string, hops: number, allowedHosts?: string[]): string;
export declare function checkSha256(bytes: Uint8Array, expected: string): true;
export declare function readTarBounded(bytes: Uint8Array, opts?: { maxExpandedBytes?: number }): TarMember[];
export declare function checkExpansion(compressedBytes: number, expandedBytes: number): true;
export declare function cacheRoot(cacheDir: string, repoRoot: string): string;
