import React, { useEffect, useRef } from 'react';

/** Draws a 128×64 1-bit frame (row-major, 1 = lit) crisply scaled into its container. */
export const OledScreen: React.FC<{ pixels: Uint8Array; version: number; tint?: string }> = ({ pixels, version, tint = '#e0f2fe' }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const img = ctx.createImageData(128, 64);
    const r = parseInt(tint.slice(1, 3), 16), g = parseInt(tint.slice(3, 5), 16), b = parseInt(tint.slice(5, 7), 16);
    for (let i = 0; i < 128 * 64; i++) {
      const on = pixels[i] ? 1 : 0;
      img.data[i * 4] = on ? r : 2;
      img.data[i * 4 + 1] = on ? g : 6;
      img.data[i * 4 + 2] = on ? b : 23;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [pixels, version, tint]);
  return <canvas ref={ref} width={128} height={64} style={{ width: '100%', height: '100%', imageRendering: 'pixelated', display: 'block', borderRadius: 3 }} />;
};
