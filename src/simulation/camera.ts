import type { BoardDefinition, CameraSpec, TcsProject } from '../types/circuit';
import { buildNets } from './devices/factory';
import { convertFrame, type HostFrameSource } from '../services/hostFrames';
import { maxFpsFor } from '../services/hostCamera';
import { encodeBaselineJpeg } from './jpegEncode';

/** The synthetic frame is the same picture for a given size, so encode it once per size. */
const syntheticJpegCache = new Map<string, Uint8Array>();
const syntheticJpeg = (width: number, height: number, quality: number): Uint8Array => {
  const key = `${width}x${height}@q${quality}`;
  let cached = syntheticJpegCache.get(key);
  if (!cached) {
    cached = encodeBaselineJpeg(width, height, { quality });
    if (syntheticJpegCache.size < 8) syntheticJpegCache.set(key, cached);
  }
  return cached;
};

/** esp32-camera `framesize_t` → pixels (components/esp32-camera/driver/include/sensor.h). */
export const FRAME_SIZES: ReadonlyArray<readonly [string, number, number]> = [
  ['96X96', 96, 96], ['QQVGA', 160, 120], ['QCIF', 176, 144], ['HQVGA', 240, 176], ['240X240', 240, 240],
  ['QVGA', 320, 240], ['CIF', 400, 296], ['HVGA', 480, 320], ['VGA', 640, 480], ['SVGA', 800, 600],
  ['XGA', 1024, 768], ['HD', 1280, 720], ['SXGA', 1280, 1024], ['UXGA', 1600, 1200],
];
/** `pixformat_t` */
export const PIXEL_FORMATS = ['RGB565', 'YUV422', 'YUV420', 'GRAYSCALE', 'JPEG', 'RGB888', 'RAW', 'RGB444', 'RGB555'] as const;

/**
 * The pixel formats the esp32-camera OV2640 driver accepts. Its `set_pixformat` returns -1 for anything else, and RGB888 is
 * accepted on the RGB565 register set (so the sensor still outputs 16-bit data; the conversion is the driver's job).
 * Source: espressif/esp32-camera, sensors/ov2640.c, set_pixformat.
 */
export const OV2640_PIXEL_FORMATS: ReadonlySet<number> = new Set([0, 1, 3, 4, 5]); // RGB565, YUV422, GRAYSCALE, JPEG, RGB888

export const ESP_ERR_NOT_FOUND = 0x105;
export const ESP_ERR_INVALID_STATE = 0x103;
export const ESP_ERR_NO_MEM = 0x101;

export interface CameraVisualState {
  sensor: string;
  initialized: boolean;
  width: number;
  height: number;
  format: string;
  quality: number;
  frames: number;
  lastFrameBytes: number;
  lastCaptureMs: number;
  outstanding: number;
  /** Frame buffers in the pool (camera_config_t.fb_count), set at init. */
  buffers?: number;
  /** The GPIOs the sensor owns while the camera is initialized, from the board's camera wiring. Empty when it is off. */
  ownedPins?: number[];
  /** Owned pins the sketch tried to drive this run: filled by the engine when it drops such a drive. */
  conflictPins?: number[];
  error?: string;
}

export interface FrameBuffer {
  __fb: true;
  width: number;
  height: number;
  len: number;
  format: number;
  buf: Uint8Array;
  timestamp: { tv_sec: number; tv_usec: number };
}

type Log = (level: 'I' | 'W' | 'E', tag: string, msg: string) => void;

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/**
 * Model of an ESP32 DVP camera behind the esp32-camera driver API (esp_camera_init / fb_get / fb_return / sensor).
 * Failure modes follow the real driver: wrong SCCB / XCLK / power-down pins → probe fails with ESP_ERR_NOT_FOUND;
 * wrong data / sync pins → init works but no frame ever arrives; forgetting fb_return starves the buffer pool.
 */
export class VirtualCamera {
  readonly state: CameraVisualState;
  private fbCount = 1;
  private pixelFormat = 4; // JPEG
  private frameIndex = 5; // QVGA default in many examples is overwritten by config
  private dataPinsOk = true;
  private clock = () => 0;

  private nextHostFrameAt = -Infinity;
  /** When the sensor can produce its next frame without a host camera; -Infinity means the next call captures at once. */
  private nextSyntheticFrameAt = -Infinity;
  private currentFrame: Uint8Array | null = null;
  private lastHostSeq = -1;

  /** hostSource: when it returns a source, esp_camera_fb_get serves real host frames within the sensor's limits. */
  constructor(private spec: CameraSpec, private log: Log, private onChange: (s: CameraVisualState) => void, now?: () => number, private hostSource?: () => HostFrameSource | undefined) {
    if (now) this.clock = now;
    this.state = {
      sensor: spec.sensor, initialized: false, width: 0, height: 0, format: 'JPEG', quality: 12,
      frames: 0, lastFrameBytes: 0, lastCaptureMs: 0, outstanding: 0,
    };
  }

  private publish() {
    this.onChange({ ...this.state });
  }

  /**
   * The GPIOs the sensor owns while it is initialized: the board's camera wiring, from the sensor map the probe checks
   * against. A sketch that drives one of these after esp_camera_init succeeds is driving a pad the sensor holds, which on the
   * board does nothing; the engine drops the drive and says so. PWDN is -1 on boards without one, so it is filtered out.
   */
  sensorPins(): number[] {
    const p = this.spec.pins;
    return [p.d0, p.d1, p.d2, p.d3, p.d4, p.d5, p.d6, p.d7, p.xclk, p.pclk, p.vsync, p.href, p.siod, p.sioc, p.pwdn]
      .filter((n) => typeof n === 'number' && n >= 0);
  }

  /** config: camera_config_t fields as set by the sketch. Returns esp_err_t. */
  init(config: Record<string, unknown>): number {
    if (this.state.initialized) {
      this.log('E', 'camera', 'Camera already initialized');
      return ESP_ERR_INVALID_STATE;
    }
    const sda = config.pin_sccb_sda ?? config.pin_sscb_sda;
    const scl = config.pin_sccb_scl ?? config.pin_sscb_scl;
    const p = this.spec.pins;
    const problems: string[] = [];
    if (p.pwdn >= 0 && num(config.pin_pwdn, -1) !== p.pwdn) problems.push(`PWDN must be GPIO${p.pwdn} (sensor stays powered down)`);
    if (num(config.pin_xclk, -1) !== p.xclk) problems.push(`XCLK is wired to GPIO${p.xclk}`);
    if (num(sda, -1) !== p.siod || num(scl, -1) !== p.sioc) problems.push(`SCCB is SIOD=GPIO${p.siod} SIOC=GPIO${p.sioc}`);
    if (problems.length) {
      this.log('E', 'camera', `Camera probe failed with error 0x105(ESP_ERR_NOT_FOUND)`);
      this.log('E', 'camera', `Camera init failed with error 0x105`);
      this.state.error = `Probe failed: ${problems.join('; ')}`;
      this.publish();
      return ESP_ERR_NOT_FOUND;
    }
    const dataPins = [p.d0, p.d1, p.d2, p.d3, p.d4, p.d5, p.d6, p.d7];
    const cfgData = [config.pin_d0, config.pin_d1, config.pin_d2, config.pin_d3, config.pin_d4, config.pin_d5, config.pin_d6, config.pin_d7].map((v) => num(v, -1));
    this.dataPinsOk =
      dataPins.every((pin, i) => pin === cfgData[i]) &&
      num(config.pin_vsync, -1) === p.vsync && num(config.pin_href, -1) === p.href && num(config.pin_pclk, -1) === p.pclk;

    // esp32-camera allocates its frame buffers in PSRAM unless the sketch asks for DRAM (camera_config_t.fb_location, which
    // defaults to CAMERA_FB_IN_PSRAM). A module with no PSRAM cannot satisfy that, and the real driver fails init rather than
    // falling back to DRAM. The exact code and log text the driver emits are UNVERIFIED (docs/notes/s3cam-camera-audit.md);
    // what is modelled is the refusal, and ESP_ERR_NO_MEM is the code a failed allocation returns.
    // CAMERA_FB_IN_PSRAM is 0 and is the default, CAMERA_FB_IN_DRAM is 1 (sensor.h).
    const fbLocation = num(config.fb_location, 0);
    if (fbLocation === 0 && !this.spec.psramKb) {
      this.log('E', 'camera', 'Camera init failed with error 0x101(ESP_ERR_NO_MEM)');
      this.log('E', 'cam_hal', 'Failed to alloc frame buffer: the PSRAM frame buffer this config asks for needs PSRAM, and this board has none (set camera_config_t.fb_location = CAMERA_FB_IN_DRAM)');
      this.state.error = 'No PSRAM for the frame buffer: set fb_location = CAMERA_FB_IN_DRAM, or use a module with PSRAM';
      this.publish();
      return ESP_ERR_NO_MEM;
    }
    this.pixelFormat = num(config.pixel_format, 4);
    this.frameIndex = Math.max(0, Math.min(FRAME_SIZES.length - 1, num(config.frame_size, 5)));
    this.fbCount = Math.max(1, num(config.fb_count, 1));
    const q = num(config.jpeg_quality, 12);
    this.state.quality = Math.max(0, Math.min(63, q));
    this.state.initialized = true;
    this.state.ownedPins = this.sensorPins();
    this.state.error = undefined;
    this.state.outstanding = 0;
    this.state.buffers = this.fbCount;
    this.applyGeometry();
    this.log('I', 'camera', `Detected camera at address=0x30`);
    this.log('I', 'camera', `Detected ${this.spec.sensor} camera`);
    this.log('I', 'camera', `Camera PID=0x${this.spec.pid.toString(16)} VER=0x${this.spec.ver.toString(16)} MIDL=0x7f MIDH=0xa2`);
    this.log('I', 'cam_hal', 'cam init ok');
    this.publish();
    return 0;
  }

  private applyGeometry() {
    const [, w, h] = FRAME_SIZES[this.frameIndex];
    this.state.width = w;
    this.state.height = h;
    this.state.format = PIXEL_FORMATS[this.pixelFormat] ?? `UNKNOWN(${this.pixelFormat})`;
  }

  deinit(): number {
    if (!this.state.initialized) return ESP_ERR_INVALID_STATE;
    this.state.initialized = false;
    this.state.ownedPins = [];
    this.state.outstanding = 0;
    this.publish();
    return 0;
  }

  /** Bytes a frame occupies: raw formats are exact, JPEG follows quality (lower q = bigger file). */
  frameBytes(frame: number): number {
    const { width: w, height: h, quality: q } = this.state;
    switch (this.pixelFormat) {
      case 3: return w * h; // GRAYSCALE
      case 5: return w * h * 3; // RGB888
      case 4: {
        const bpp = 0.02 + 0.2 * Math.exp(-q / 18);
        const jitter = 1 + 0.04 * Math.sin(frame * 1.7); // scene noise between frames
        return Math.max(1200, Math.round(w * h * bpp * jitter));
      }
      default: return w * h * 2; // RGB565 / YUV422 / ...
    }
  }

  fbGet(nowMs: number): FrameBuffer | 0 {
    if (!this.state.initialized) {
      this.log('E', 'cam_hal', 'cam_take: camera not initialized');
      return 0;
    }
    if (!this.dataPinsOk) {
      this.log('E', 'cam_hal', 'Failed to get the frame on time!');
      this.state.error = 'No frame: data / VSYNC / HREF / PCLK pins do not match the board wiring';
      this.publish();
      return 0;
    }
    if (this.state.outstanding >= this.fbCount) {
      this.log('E', 'cam_hal', 'Failed to get the frame on time!');
      this.state.error = `All ${this.fbCount} frame buffer(s) are still held — call esp_camera_fb_return()`;
      this.publish();
      return 0;
    }
    const host = this.hostSource?.();
    let len: number;
    let buf: Uint8Array;
    if (host) {
      const { width: w, height: h } = this.state;
      host.target(w, h, this.pixelFormat);
      const frame = host.latest();
      if (!frame) return this.hostWait('waiting for the first camera frame from the host camera');
      const fps = maxFpsFor(this.spec.sensor, w, h);
      if (nowMs + 1e-6 < this.nextHostFrameAt) return this.hostWait(`next frame not ready: ${this.spec.sensor} outputs at most ${fps} fps at ${w}x${h}`);
      const out = convertFrame(frame, { pixelFormat: this.pixelFormat, width: w, height: h });
      if (!out) {
        return this.hostWait(this.pixelFormat === 4 ? 'waiting for a JPEG frame from the host camera' : `pixel format ${PIXEL_FORMATS[this.pixelFormat] ?? this.pixelFormat} is not available from the host camera (use JPEG, RGB565, RGB888, YUV422 or GRAYSCALE)`);
      }
      this.nextHostFrameAt = (this.nextHostFrameAt === -Infinity ? nowMs : Math.max(this.nextHostFrameAt, nowMs - 1000 / fps)) + 1000 / fps;
      this.lastHostSeq = frame.seq;
      buf = out;
      len = out.length;
    } else {
      const { width: w, height: h } = this.state;
      const fps = maxFpsFor(this.spec.sensor, w, h);
      if (this.currentFrame && nowMs + 1e-6 < this.nextSyntheticFrameAt) {
        // The sensor cannot have produced a new frame yet, so the driver's queue still holds the last one and that is what
        // esp_camera_fb_get hands back. The frame counter and the bytes only move when a frame is really captured, so a tight
        // loop no longer reports more frames per second than the OV2640 can output.
        buf = this.currentFrame;
        len = buf.length;
        this.state.outstanding++;
        this.state.lastFrameBytes = len;
        this.state.lastCaptureMs = nowMs;
        this.state.error = undefined;
        this.publish();
        return {
          __fb: true, width: this.state.width, height: this.state.height, len, format: this.pixelFormat, buf,
          timestamp: { tv_sec: Math.floor(nowMs / 1000), tv_usec: Math.round((nowMs % 1000) * 1000) },
        };
      }
      this.nextSyntheticFrameAt = (this.nextSyntheticFrameAt === -Infinity ? nowMs : Math.max(this.nextSyntheticFrameAt, nowMs - 1000 / fps)) + 1000 / fps;
      if (this.pixelFormat === 4) {
        // A real baseline JPEG, not zero bytes between an SOI and an EOI: a sketch that streams this over HTTP gets a frame a
        // browser can decode. The picture is colour bars, so the frame is visibly a test pattern rather than something that
        // looks like a camera image and is not.
        buf = syntheticJpeg(w, h, this.state.quality);
        len = buf.length;
      } else {
        len = this.frameBytes(this.state.frames);
        buf = new Uint8Array(len);
      }
      this.currentFrame = buf;
    }
    this.state.frames++;
    this.state.outstanding++;
    this.state.lastFrameBytes = len;
    this.state.lastCaptureMs = nowMs;
    this.state.error = undefined;
    this.publish();
    return {
      __fb: true, width: this.state.width, height: this.state.height, len, format: this.pixelFormat, buf,
      timestamp: { tv_sec: Math.floor(nowMs / 1000), tv_usec: Math.round((nowMs % 1000) * 1000) },
    };
  }

  private hostWait(msg: string): 0 {
    this.log('E', 'cam_hal', 'Failed to get the frame on time!');
    this.state.error = `No frame: ${msg}`;
    this.publish();
    return 0;
  }

  fbReturn(): void {
    if (this.state.outstanding > 0) {
      this.state.outstanding--;
      this.publish();
    }
  }

  /** `sensor_t *` object: status mirror, id registers and the set_* control functions. */
  sensorGet(): Record<string, unknown> | 0 {
    if (!this.state.initialized) return 0;
    return {
      __sensor: true,
      id: { PID: this.spec.pid, VER: this.spec.ver, MIDL: 0x7f, MIDH: 0xa2 },
      status: { framesize: this.frameIndex, quality: this.state.quality, brightness: 0, contrast: 0, saturation: 0, vflip: 0, hmirror: 0 },
    };
  }

  /** `s->set_xxx(s, value)`. Returns 0 on success, -1 for unsupported controls, like the driver. */
  sensorSet(sensor: Record<string, any>, method: string, value: number): number {
    const st = sensor.status as Record<string, number>;
    switch (method) {
      case 'set_framesize':
        // No per-format size refusal here: the driver's set_framesize picks a sensor mode by size and returns 0 for every
        // framesize_t, including UXGA on a raw format. A raw frame too big for the frame buffer is a buffer problem, not a
        // framesize one, and this model does not enforce a DRAM budget yet.
        if (value < 0 || value >= FRAME_SIZES.length) return -1;
        this.frameIndex = value;
        st.framesize = value;
        this.applyGeometry();
        break;
      case 'set_quality':
        this.state.quality = Math.max(0, Math.min(63, value));
        st.quality = this.state.quality;
        break;
      case 'set_pixformat':
        // The driver's own support list, not "any value in range": YUV420, RAW, RGB444 and RGB555 come back -1.
        if (!Number.isInteger(value) || !OV2640_PIXEL_FORMATS.has(value)) return -1;
        this.pixelFormat = value;
        this.applyGeometry();
        break;
      case 'set_brightness': case 'set_contrast': case 'set_saturation': {
        if (value < -2 || value > 2) return -1;
        st[method.replace('set_', '')] = value;
        break;
      }
      case 'set_vflip': case 'set_hmirror':
        st[method.replace('set_', '')] = value ? 1 : 0;
        break;
      default:
        // whitebal, gain_ctrl, exposure_ctrl, awb_gain, special_effect, aec2, ... are accepted no-ops
        if (!method.startsWith('set_')) return -1;
    }
    this.publish();
    return 0;
  }
}

/**
 * CameraSpec for a STANDALONE ov2640-camera part wired to this board: each spec pin is the GPIO of the
 * board pin sharing a net with the part pin (-1 when unwired, which the driver model treats as not
 * connected). 8-bit DVP reads D9..D2 on the sensor, so spec d0..d7 come from the breakout's D2..D9
 * (OV2640 hardware application notes); D0/D1 stay unused. SCCB is SDATA/SCL.
 */
export function deriveCameraSpec(project: TcsProject, boardId: string, boardDef: BoardDefinition): CameraSpec | undefined {
  const comp = project.components.find((c) => c.kind === 'ov2640-camera');
  if (!comp) return undefined;
  const net = buildNets(project);
  const gpioOf = (pinId: string): number => {
    const key = net(comp.id, pinId);
    const p = boardDef.pins.find((bp) => net(boardId, bp.id) === key);
    return p?.gpioNumber ?? -1;
  };
  return {
    sensor: 'OV2640',
    pid: 0x26,
    ver: 0x42,
    psramKb: boardDef.psramKb,
    pins: {
      pwdn: gpioOf('PWDN'),
      reset: gpioOf('RST'),
      xclk: gpioOf('XCLK'),
      siod: gpioOf('SDATA'),
      sioc: gpioOf('SCL'),
      d0: gpioOf('D2'),
      d1: gpioOf('D3'),
      d2: gpioOf('D4'),
      d3: gpioOf('D5'),
      d4: gpioOf('D6'),
      d5: gpioOf('D7'),
      d6: gpioOf('D8'),
      d7: gpioOf('D9'),
      vsync: gpioOf('VSYNC'),
      href: gpioOf('HREF'),
      pclk: gpioOf('PCLK'),
    },
  };
}
