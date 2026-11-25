// Minsn/s harness for esp32sim (MIT, github.com/mikroverk/esp32sim) built to WebAssembly.
// Same C ABI calls as esp32sim's own tools/wasm-test.mjs, but it times only the run loop
// (module instantiate + firmware load are excluded) and repeats each case.
// Usable from Node, from Electron-as-Node, and from an Electron renderer (nodeIntegration).
// No static node: imports, so the file also loads as a browser ESM module inside an Electron renderer.
// Callers there pass `host = { readFileSync, join }` taken from require().
let H = null;
async function host() {
  if (H) return H;
  const [fs, path, url] = await Promise.all([import('node:fs'), import('node:path'), import('node:url')]);
  H = { readFileSync: fs.readFileSync, join: path.join, pathToFileURL: url.pathToFileURL };
  return H;
}
export function setHost(h) { H = h; }

export async function runCase({ simDir, manifest, jit, seconds, wasmPath }) {
  const { readFileSync, join, pathToFileURL } = await host();
  const fwDir = join(simDir, 'web', 'wasm', 'fw');
  const { createJitHost } = await import(pathToFileURL(join(simDir, 'web', 'wasm', 'jit.mjs')).href);
  const ownDir = new URL('./worker/manifests/', import.meta.url);
  let m;
  try { m = JSON.parse(readFileSync(new URL(`${manifest}.json`, ownDir), 'utf8')); } catch { m = JSON.parse(readFileSync(join(fwDir, `${manifest}.json`), 'utf8')); }
  const enc = new TextEncoder(), dec = new TextDecoder();
  const logs = [];
  let w;
  const blockJit = createJitHost(() => w);
  const bytes = readFileSync(wasmPath || join(simDir, 'web', 'wasm', 'esp32sim.wasm'));
  const { instance } = await WebAssembly.instantiate(bytes, { env: { ...blockJit.imports, host_profile_now: () => performance.now(), host_log: (p, n) => logs.push(dec.decode(mem().subarray(p, p + n))) } });
  w = instance.exports;
  const mem = () => new Uint8Array(w.memory.buffer);
  const withBytes = (b, f) => { const p = w.esp32sim_alloc(b.length); mem().set(b, p); try { return f(p, b.length); } finally { w.esp32sim_free(p, b.length); } };
  const emu = withBytes(enc.encode(m.board), (p, n) => w.esp32sim_new(p, n, m.flash_mb | 0, m.psram_mb | 0));
  if (!emu) throw new Error('esp32sim_new failed: ' + logs.join(' | '));
  const kinds = { rom: 0, bootloader: 1, ptable: 2, app: 3, flash: 5 };
  for (const [k, v] of Object.entries(m.files || {})) for (const rel of [].concat(v)) {
    const rc = withBytes(new Uint8Array(readFileSync(join(fwDir, rel))), (p, n) => w.esp32sim_load(emu, k === 'elf' ? 4 : kinds[k], p, n));
    if (rc !== 0) throw new Error(`load ${k} ${rel} failed: ${logs.join(' | ')}`);
  }
  w.esp32sim_set_jit(emu, jit ? 1 : 0);
  if (w.esp32sim_boot(emu, 0) !== 0) throw new Error('boot failed: ' + logs.join(' | '));
  const hz = w.esp32sim_cpu_hz(emu);
  let text = '', firstHelloWall = null;
  const drain = () => {
    const n = w.esp32sim_out_take(emu);
    for (let i = 0; i < n; i++) {
      if (w.esp32sim_out_kind(emu, i) !== 1) continue;
      const p = w.esp32sim_out_ptr(emu, i), len = w.esp32sim_out_len(emu, i);
      const msg = JSON.parse(dec.decode(mem().subarray(p, p + len)));
      if (msg.t === 'serial') text += msg.data;
    }
  };
  const target = hz * seconds;
  const t0 = performance.now();
  while (w.esp32sim_cycles(emu) < target) {
    const rc = w.esp32sim_run(emu, 2_000_000, Date.now());
    if (rc !== 0) throw new Error(`run stopped rc=${rc}: ${logs.slice(-3).join(' | ')}`);
    drain();
    if (firstHelloWall === null && text.includes('Hello world!')) firstHelloWall = { wallMs: performance.now() - t0, insns: Number(w.esp32sim_insns(emu)), emuMs: w.esp32sim_cycles(emu) / hz * 1000 };
  }
  const wallMs = performance.now() - t0;
  const insns = Number(w.esp32sim_insns(emu));
  const out = { manifest, jit, board: m.board, cpuHz: hz, emuSeconds: w.esp32sim_cycles(emu) / hz, wallMs, insns, minsnPerS: insns / 1e6 / (wallMs / 1000), xRealTime: (w.esp32sim_cycles(emu) / hz) / (wallMs / 1000), helloOk: text.includes('Hello world!'), firstHello: firstHelloWall, panics: logs.filter(l => l.includes('panic')).length };
  w.esp32sim_delete(emu);
  return out;
}

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
export async function runAll({ simDir, manifests = ['hello', 'esp32-classic-hello', 'c3-hello'], seconds = 3, repeats = 5, wasmPath }) {
  const rows = [];
  for (const manifest of manifests) for (const jit of [true, false]) {
    const rs = [];
    for (let i = 0; i < repeats; i++) rs.push(await runCase({ simDir, manifest, jit, seconds, wasmPath }));
    rows.push({ manifest, jit, board: rs[0].board, helloOk: rs.every(r => r.helloOk), panics: rs.reduce((a, r) => a + r.panics, 0), repeats,
      insnsM: +(median(rs.map(r => r.insns)) / 1e6).toFixed(2), wallMs: +median(rs.map(r => r.wallMs)).toFixed(0), minsnPerS: +median(rs.map(r => r.minsnPerS)).toFixed(1),
      minsnPerS_min: +Math.min(...rs.map(r => r.minsnPerS)).toFixed(1), minsnPerS_max: +Math.max(...rs.map(r => r.minsnPerS)).toFixed(1), xRealTime: +median(rs.map(r => r.xRealTime)).toFixed(2),
      firstHello: rs[0].firstHello });
  }
  return rows;
}
