// Types for xtensa-toolchain-lib.mjs, which the tests import directly (same shape as desktop-smoke-lib.d.mts).
export interface XtensaPin {
  name: string; version: string; url: string; sha256: string; licence: string; fetched: string;
}
export interface TarMember { path: string; type: string; link: string; size: number; data: Uint8Array }
export declare function validatePin(pin: XtensaPin): XtensaPin;
export declare function checkSha256(bytes: Uint8Array, expected: string): true;
export declare function readTarBounded(bytes: Uint8Array, opts?: { maxExpandedBytes?: number }): TarMember[];
export declare function cacheRoot(cacheDir: string, repoRoot: string): string;
