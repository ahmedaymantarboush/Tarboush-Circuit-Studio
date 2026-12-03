// Types for xtensa-toolchain.mjs (the CLI and its pin), which the tests import directly.
import type { XtensaPin } from './xtensa-toolchain-lib.mjs';
export declare const PINS: Record<string, XtensaPin & { bytes: number }>;
export declare const DEFAULT_CACHE_DIR: string;
export declare const CHECKSUM_ASSET: string;
export declare function checksumUrl(pin: XtensaPin): string;
export declare function fetchPublisherSha256(pin: XtensaPin, fetchImpl?: (url: string, init?: unknown) => Promise<any>): Promise<{ text: string; sha256: string; bytes: number | null }>;
export declare function install(pinId?: string, opts?: { cacheDir?: string; repoRoot?: string; fetchImpl?: (url: string, init?: unknown) => Promise<any> }): Promise<{ counts: { files: number; dirs: number; symlinks: number; hardlinks: number }; entries: number; expandedBytes: number; sha256: string }>;
