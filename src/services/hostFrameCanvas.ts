// Canvas glue for the host frame grabber: draws the live <video> at the sensor size and reads the pixels back into
// memory. The only encoder here is the canvas JPEG encoder for JPEG mode, and its result stays in memory too.
import { createFrameGrabber, type HostFrameSource } from './hostFrames';

export function createVideoGrabber(video: HTMLVideoElement, maxFps: number): HostFrameSource & { tick(): boolean; stop(): void } {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const drawTo = (w: number, h: number) => {
    if (!ctx || video.readyState < 2) return false;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    return true;
  };
  return createFrameGrabber({
    maxFps,
    now: () => performance.now(),
    draw: (w, h) => (drawTo(w, h) ? ctx!.getImageData(0, 0, w, h).data : null),
    encodeJpeg: (w, h) =>
      new Promise((resolve) => {
        if (!drawTo(w, h)) return resolve(null);
        canvas.toBlob((b) => { if (!b) return resolve(null); void b.arrayBuffer().then((a) => resolve(new Uint8Array(a))); }, 'image/jpeg', 0.8);
      }),
  });
}
