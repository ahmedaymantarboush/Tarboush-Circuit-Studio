// Dedicated Worker: instantiates esp32sim.wasm and runs it in slices, streaming serial text to the page.
const enc = new TextEncoder(), dec = new TextDecoder();
const KINDS = { rom: 0, bootloader: 1, ptable: 2, app: 3, flash: 5 };

self.onmessage = async (ev) => {
  if (ev.data.cmd !== 'boot') return;
  try { await run(ev.data); } catch (e) { self.postMessage({ t: 'error', message: String(e && e.message || e) }); }
};

async function run({ fw, seconds, jit }) {
  const { createJitHost } = await import('./sim/jit.mjs');
  const logs = [];
  let w;
  const blockJit = createJitHost(() => w);
  const bytes = await (await fetch('sim/esp32sim.wasm')).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, { env: { ...blockJit.imports, host_profile_now: () => performance.now(), host_log: (p, n) => logs.push(dec.decode(mem().subarray(p, p + n))) } });
  w = instance.exports;
  const mem = () => new Uint8Array(w.memory.buffer);
  const withBytes = (b, f) => { const p = w.esp32sim_alloc(b.length); mem().set(b, p); try { return f(p, b.length); } finally { w.esp32sim_free(p, b.length); } };
  const emu = withBytes(enc.encode(fw.board), (p, n) => w.esp32sim_new(p, n, fw.flash_mb, fw.psram_mb));
  if (!emu) throw new Error('esp32sim_new failed: ' + logs.join(' | '));
  for (const f of fw.files) {
    if (withBytes(f.bytes, (p, n) => w.esp32sim_load(emu, KINDS[f.kind], p, n)) !== 0) throw new Error(`load ${f.kind} ${f.name} failed: ${logs.join(' | ')}`);
  }
  w.esp32sim_set_jit(emu, jit ? 1 : 0);
  if (w.esp32sim_boot(emu, 0) !== 0) throw new Error('boot failed: ' + logs.join(' | '));
  const hz = w.esp32sim_cpu_hz(emu);
  const drain = () => {
    const n = w.esp32sim_out_take(emu);
    for (let i = 0; i < n; i++) {
      if (w.esp32sim_out_kind(emu, i) !== 1) continue;
      const p = w.esp32sim_out_ptr(emu, i), len = w.esp32sim_out_len(emu, i);
      const msg = JSON.parse(dec.decode(mem().subarray(p, p + len)));
      if (msg.t === 'serial') self.postMessage({ t: 'serial', data: msg.data });
    }
  };
  const t0 = performance.now();
  while (w.esp32sim_cycles(emu) < hz * seconds) {
    const rc = w.esp32sim_run(emu, 2_000_000, Date.now());
    if (rc !== 0) throw new Error(`run stopped rc=${rc}: ${logs.slice(-3).join(' | ')}`);
    drain();
    await new Promise((r) => setTimeout(r, 0)); // yield so the worker stays interruptible
  }
  const insns = Number(w.esp32sim_insns(emu));
  const emuSeconds = w.esp32sim_cycles(emu) / hz;
  w.esp32sim_delete(emu);
  self.postMessage({ t: 'done', insns, emuSeconds, wallMs: performance.now() - t0, panics: logs.filter((l) => l.includes('panic')).length, inWorker: typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope });
}
