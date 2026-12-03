export declare const BLINK_CHIPS: Record<'esp32s3' | 'esp32', { prefix: string; chipId: number; defines: string[]; linker: string; loadKind: string }>;
export declare function toolchainBin(cacheDir: string): string;
export declare function elfSegments(buf: Buffer | Uint8Array): { entry: number; segments: Array<{ addr: number; data: Buffer }> };
export declare function appImage(opts: { entry: number; segments: Array<{ addr: number; data: Buffer | Uint8Array }>; chipId: number; spiSize?: number }): Buffer;
export declare function buildBlink(chip: 'esp32s3' | 'esp32', opts?: { bin?: string; cacheDir?: string; outDir?: string; halfCycles?: number; pin?: number; opt?: string }): {
  chip: 'esp32s3' | 'esp32'; elfPath: string; image: Buffer; entry: number;
  segments: Array<{ addr: number; bytes: number }>; sha256: string; toolchain: string;
};
