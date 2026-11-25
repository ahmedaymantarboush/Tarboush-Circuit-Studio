// Host camera frames as the sensor's frame source. Frames live in memory only: one latest frame per board, replaced on
// every capture, never queued, never written anywhere. No network, storage or encoder APIs are used in this file; the
// optional JPEG encoder is injected by the caller.
import { maxFpsFor, clampSize } from './hostCamera';

export interface HostFrame {
  width: number;
  height: number;
  /** RGBA, row-major, width*height*4. */
  rgba: Uint8ClampedArray;
  seq: number;
  /** Pre-encoded JPEG of this frame, when an encoder is available. */
  jpeg?: Uint8Array;
}

export interface HostFrameSource {
  latest(): HostFrame | null;
  /** The sensor tells the source what it is currently set to, so the source never captures more than the sensor outputs. */
  target(width: number, height: number, pixelFormat: number): void;
}

const sources = new Map<string, HostFrameSource>();
export function setHostFrameSource(boardId: string, source: HostFrameSource | null): void {
  if (source) sources.set(boardId, source);
  else sources.delete(boardId);
}
export function getHostFrameSource(boardId: string): HostFrameSource | undefined {
  return sources.get(boardId);
}

export interface SensorOutput { pixelFormat: number; width: number; height: number }

const luma = (r: number, g: number, b: number) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);

/** Resize (nearest neighbour) to the sensor size and convert to its pixel format. null = format not supported for host frames. */
export function convertFrame(frame: HostFrame, out: SensorOutput): Uint8Array | null {
  const { width: w, height: h, pixelFormat: fmt } = out;
  if (fmt === 4) return frame.jpeg ?? null;
  const bpp = fmt === 3 ? 1 : fmt === 5 ? 3 : fmt === 0 || fmt === 1 ? 2 : 0;
  if (!bpp) return null;
  const buf = new Uint8Array(w * h * bpp);
  const src = frame.rgba;
  let o = 0;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(frame.height - 1, Math.floor((y * frame.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(frame.width - 1, Math.floor((x * frame.width) / w));
      const i = (sy * frame.width + sx) * 4;
      const r = src[i], g = src[i + 1], b = src[i + 2];
      if (fmt === 3) buf[o++] = luma(r, g, b);
      // UNVERIFIED: RGB888 byte order. This writes R,G,B. Some OmniVision / esp32-camera paths may deliver B,G,R. Not checked
      // against the driver source or hardware; confirm before relying on channel order in a sketch.
      else if (fmt === 5) { buf[o++] = r; buf[o++] = g; buf[o++] = b; }
      else if (fmt === 0) { const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3); buf[o++] = v >> 8; buf[o++] = v & 0xff; }
      else { // YUV422 (YUYV): chroma taken per pixel, shared by the pair
        const yy = luma(r, g, b);
        buf[o++] = yy;
        buf[o++] = x % 2 === 0 ? Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b))) : Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b)));
      }
    }
  }
  return buf;
}

export interface GrabberOptions {
  /** Upper bound; the effective rate is also limited by the sensor's rate for the chosen frame size. */
  maxFps: number;
  now: () => number;
  /** Draws the current video frame at w x h and returns RGBA. */
  draw: (width: number, height: number) => Uint8ClampedArray | null;
  /** Optional async JPEG encoder, injected by the canvas wrapper. */
  encodeJpeg?: (width: number, height: number) => Promise<Uint8Array | null>;
}

/** Renderer-side capture: call tick() on animation frames. Drops frames above the rate limit, keeps only the latest. */
export function createFrameGrabber(opts: GrabberOptions): HostFrameSource & { tick(): boolean; stop(): void } {
  let target: { w: number; h: number; fmt: number } | null = null;
  let latest: HostFrame | null = null;
  let seq = 0;
  let nextAt = -Infinity;
  let stopped = false;
  return {
    latest: () => (stopped ? null : latest),
    target(w, h, fmt) {
      const c = clampSize('OV2640', w, h);
      target = { w: c.width, h: c.height, fmt };
    },
    tick() {
      if (stopped || !target) return false;
      const t = opts.now();
      if (t + 1e-6 < nextAt) return false;
      const fps = Math.min(opts.maxFps, maxFpsFor('OV2640', target.w, target.h));
      const rgba = opts.draw(target.w, target.h);
      if (!rgba) return false;
      nextAt = t + 1000 / fps;
      const frame: HostFrame = { width: target.w, height: target.h, rgba, seq: ++seq };
      latest = frame;
      if (target.fmt === 4 && opts.encodeJpeg) {
        const mine = frame;
        void opts.encodeJpeg(target.w, target.h).then((j) => { if (j && latest === mine && !stopped) latest = { ...mine, jpeg: j }; }).catch(() => {});
      }
      return true;
    },
    stop() { stopped = true; latest = null; },
  };
}
