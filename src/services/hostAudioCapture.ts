// Connects a consented microphone MediaStream to the in-memory audio ring. Only the first channel is used (the INMP441
// is mono). The processor's output is never written, so nothing is played back. No recording, network or storage.
import type { AudioRing } from './hostAudio';

export function captureToRing(stream: MediaStream, ring: AudioRing, ctx: AudioContext): () => void {
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  proc.onaudioprocess = (e) => {
    ring.push(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate);
  };
  src.connect(proc);
  proc.connect(ctx.destination);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    proc.onaudioprocess = null;
    try { src.disconnect(); proc.disconnect(); } catch { /* already disconnected */ }
    ring.stop();
    void ctx.close();
  };
}
