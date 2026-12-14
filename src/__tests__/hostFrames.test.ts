import { describe, expect, it, vi } from 'vitest';
import { VirtualCamera } from '../simulation/camera';
import { convertFrame, createFrameGrabber, setHostFrameSource, getHostFrameSource, type HostFrame, type HostFrameSource } from '../services/hostFrames';
import { getBoardDefinition } from '../catalog/mcuCatalog';

/** 4x2 test image: left half red, right half blue, opaque. */
function rgba(w: number, h: number, px: (x: number, y: number) => [number, number, number]) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = px(x, y); const i = (y * w + x) * 4; a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; }
  return a;
}
const RB = (x: number) => (x < 2 ? [255, 0, 0] : [0, 0, 255]) as [number, number, number];
const frame4x2: HostFrame = { width: 4, height: 2, rgba: rgba(4, 2, (x) => RB(x)), seq: 1 };

describe('convertFrame (host RGBA -> sensor pixel format, resized to the sensor geometry)', () => {
  it('GRAYSCALE is 1 byte per pixel (BT.601 luma)', () => {
    const out = convertFrame(frame4x2, { pixelFormat: 3, width: 4, height: 2 })!;
    expect(out).toHaveLength(8);
    expect(out[0]).toBe(76); // pure red luma
    expect(out[3]).toBe(29); // pure blue luma
  });
  it('RGB888 is 3 bytes per pixel', () => {
    const out = convertFrame(frame4x2, { pixelFormat: 5, width: 4, height: 2 })!;
    expect(out).toHaveLength(24);
    expect([...out.slice(0, 3)]).toEqual([255, 0, 0]);
    expect([...out.slice(9, 12)]).toEqual([0, 0, 255]);
  });
  it('RGB565 is 2 bytes per pixel', () => {
    const out = convertFrame(frame4x2, { pixelFormat: 0, width: 4, height: 2 })!;
    expect(out).toHaveLength(16);
    expect(((out[0] << 8) | out[1]) >> 11).toBe(31); // red 5 bits
  });
  it('YUV422 is 2 bytes per pixel', () => {
    expect(convertFrame(frame4x2, { pixelFormat: 1, width: 4, height: 2 })).toHaveLength(16);
  });
  it('resizes to the sensor frame size (nearest neighbour), never reading outside the source', () => {
    const out = convertFrame(frame4x2, { pixelFormat: 5, width: 8, height: 4 })!;
    expect(out).toHaveLength(8 * 4 * 3);
    expect([...out.slice(0, 3)]).toEqual([255, 0, 0]);
    expect([...out.slice((8 * 4 - 1) * 3)]).toEqual([0, 0, 255]);
  });
  it('JPEG returns the pre-encoded JPEG bytes as they are, or null when none exists yet', () => {
    expect(convertFrame(frame4x2, { pixelFormat: 4, width: 4, height: 2 })).toBeNull();
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    expect(convertFrame({ ...frame4x2, jpeg }, { pixelFormat: 4, width: 4, height: 2 })).toEqual(jpeg);
  });
});

function camera(src?: HostFrameSource, boardId = 'b', fs = 5 /* QVGA 320x240 */) {
  const def = getBoardDefinition('esp32-cam');
  const spec = def.camera!;
  const logs: string[] = [];
  const cam = new VirtualCamera(spec, (_l, _t, m) => logs.push(m), () => {}, undefined, () => src ?? getHostFrameSource(boardId));
  const p = spec.pins;
  const cfg: Record<string, number> = {
    pin_pwdn: p.pwdn, pin_reset: p.reset, pin_xclk: p.xclk, pin_sccb_sda: p.siod, pin_sccb_scl: p.sioc,
    pin_d0: p.d0, pin_d1: p.d1, pin_d2: p.d2, pin_d3: p.d3, pin_d4: p.d4, pin_d5: p.d5, pin_d6: p.d6, pin_d7: p.d7,
    pin_vsync: p.vsync, pin_href: p.href, pin_pclk: p.pclk, pixel_format: 5, frame_size: fs, jpeg_quality: 12, fb_count: 2,
    // this board is the AI-Thinker ESP32-CAM, which has no PSRAM, and the driver's default frame buffer is PSRAM
    fb_location: 1,
  };
  expect(cam.init(cfg)).toBe(0);
  return { cam, logs };
}
const source = (f: HostFrame | null): HostFrameSource & { target: ReturnType<typeof vi.fn> } => ({ latest: () => f, target: vi.fn() });

describe('VirtualCamera with a host frame source', () => {
  it('esp_camera_fb_get returns the real camera pixels, at the sensor frame size and format', () => {
    const big: HostFrame = { width: 640, height: 480, rgba: rgba(640, 480, (x) => (x < 320 ? [255, 0, 0] : [0, 0, 255])), seq: 1 };
    const { cam } = camera(source(big));
    const fb = cam.fbGet(1000);
    expect(fb).not.toBe(0);
    if (fb === 0) return;
    expect(fb.width).toBe(320);
    expect(fb.height).toBe(240);
    expect(fb.len).toBe(320 * 240 * 3);
    expect([...fb.buf.slice(0, 3)]).toEqual([255, 0, 0]);
    expect([...fb.buf.slice((320 * 240 - 1) * 3)]).toEqual([0, 0, 255]);
  });
  it('tells the source which size and format the sensor is set to, so it never delivers more than the sensor can', () => {
    const s = source(frame4x2);
    const { cam } = camera(s);
    cam.fbGet(1000);
    expect(s.target).toHaveBeenCalledWith(320, 240, 5);
  });
  it('enforces the sensor frame rate: VGA (<= SVGA) is 30 fps, so a second frame 10 ms later is not ready', () => {
    const { cam } = camera(source(frame4x2), 'b', 8 /* VGA */);
    expect(cam.fbGet(1000)).not.toBe(0);
    cam.fbReturn();
    expect(cam.fbGet(1010)).toBe(0);
    expect(cam.state.error).toMatch(/30 fps/);
    expect(cam.fbGet(1000 + 34)).not.toBe(0);
  });
  it('UXGA is limited to 15 fps', () => {
    const { cam } = camera(source({ ...frame4x2, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }));
    const sensor = cam.sensorGet() as Record<string, unknown>;
    cam.sensorSet(sensor, 'set_pixformat', 4);
    cam.sensorSet(sensor, 'set_framesize', 13); // UXGA
    expect(cam.fbGet(1000)).not.toBe(0);
    cam.fbReturn();
    expect(cam.fbGet(1050)).toBe(0);
    expect(cam.fbGet(1070)).not.toBe(0);
  });
  it('with a source selected but no frame yet, fb_get fails honestly instead of faking a picture', () => {
    const { cam } = camera(source(null));
    expect(cam.fbGet(1000)).toBe(0);
    expect(cam.state.error).toMatch(/waiting for the first camera frame/i);
  });
  it('JPEG mode with no pre-encoded JPEG yet also waits', () => {
    const { cam } = camera(source(frame4x2));
    cam.sensorSet(cam.sensorGet() as Record<string, unknown>, 'set_pixformat', 4);
    expect(cam.fbGet(1000)).toBe(0);
  });
  it('without a source the simulated frame is used, as before', () => {
    const { cam } = camera(undefined, 'no-such-board');
    const fb = cam.fbGet(1000);
    expect(fb).not.toBe(0);
  });
  it('the registry hands the source to the camera of the matching board only', () => {
    setHostFrameSource('b1', source(frame4x2));
    expect(getHostFrameSource('b1')).toBeDefined();
    expect(getHostFrameSource('b2')).toBeUndefined();
    setHostFrameSource('b1', null);
    expect(getHostFrameSource('b1')).toBeUndefined();
  });
});

describe('frame grabber (renderer side)', () => {
  const mk = () => {
    let t = 0;
    const draw = vi.fn((_w: number, _h: number) => new Uint8ClampedArray(4 * 4 * 4).fill(9));
    const g = createFrameGrabber({ maxFps: 15, now: () => t, draw, encodeJpeg: undefined });
    return { g, draw, advance: (ms: number) => { t += ms; } };
  };
  it('captures at most maxFps and keeps only the latest frame (no queue)', () => {
    const { g, draw, advance } = mk();
    g.target(4, 4, 12);
    let n = 0;
    for (let i = 0; i < 200; i++) { advance(5); if (g.tick()) n++; } // 1 second of offers
    expect(n).toBeLessThanOrEqual(15);
    expect(n).toBeGreaterThanOrEqual(14);
    expect(draw).toHaveBeenCalledTimes(n);
    expect(g.latest()?.seq).toBe(n);
  });
  it('before any target is set nothing is captured', () => {
    const { g } = mk();
    expect(g.tick()).toBe(false);
    expect(g.latest()).toBeNull();
  });
  it('a new target size is used for the next capture', () => {
    const { g, draw, advance } = mk();
    g.target(4, 4, 12); advance(100); g.tick();
    g.target(80, 60, 12); advance(100); g.tick();
    expect(draw.mock.calls.at(-1)).toEqual([80, 60]);
  });
  it('stop() drops the frame so nothing stale is served', () => {
    const { g, advance } = mk();
    g.target(4, 4, 12); advance(100); g.tick();
    g.stop();
    expect(g.latest()).toBeNull();
    advance(100);
    expect(g.tick()).toBe(false);
  });
});
