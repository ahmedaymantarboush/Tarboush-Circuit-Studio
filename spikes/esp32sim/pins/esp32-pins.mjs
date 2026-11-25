// Thin JS wrapper over the patched esp32sim WASM (patches/0001-*.patch): load an app image, run cycles,
// drive/observe pads. Works in Node (reads the files from simDir) and in a Worker (pass wasmBytes + jitFactory).
const dec = new TextDecoder(), enc = new TextEncoder();

export async function createPinEmu({ simDir, board = 'esp32c3', wasmBytes, createJitHost, flashMb = 4, psramMb = 0, useJit = true }) {
  if (!wasmBytes || !createJitHost) {
    const [{ readFileSync }, { join }, { pathToFileURL }] = await Promise.all([import('node:fs'), import('node:path'), import('node:url')]);
    wasmBytes ||= readFileSync(join(simDir, 'web', 'wasm', 'esp32sim.wasm'));
    createJitHost ||= (await import(pathToFileURL(join(simDir, 'web', 'wasm', 'jit.mjs')).href)).createJitHost;
  }
  const logs = [];
  let w;
  const jit = createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(wasmBytes, { env: { ...jit.imports, host_profile_now: () => performance.now(), host_log: (p, n) => logs.push(dec.decode(mem().subarray(p, p + n))) } });
  w = instance.exports;
  if (typeof w.esp32sim_gpio_events_take !== 'function') throw new Error('esp32sim.wasm lacks the pin ABI: build it with patches/0001-wasm-gpio-pin-bridge-abi.patch applied');
  const mem = () => new Uint8Array(w.memory.buffer);
  const withBytes = (b, f) => { const p = w.esp32sim_alloc(b.length); mem().set(b, p); try { return f(p, b.length); } finally { w.esp32sim_free(p, b.length); } };
  const emu = withBytes(enc.encode(board), (p, n) => w.esp32sim_new(p, n, flashMb, psramMb));
  if (!emu) throw new Error('esp32sim_new failed: ' + logs.join(' | '));
  w.esp32sim_set_jit(emu, useJit ? 1 : 0);
  const hz = w.esp32sim_cpu_hz(emu);
  const cycles = () => Number(w.esp32sim_cycles(emu));
  return {
    hz, logs, cycles,
    /** Load an app image and boot it directly (no ROM/bootloader): a firmware-less fixture path. */
    loadApp(img) { if (withBytes(img, (p, n) => w.esp32sim_load(emu, 3, p, n)) !== 0) throw new Error('load failed: ' + logs.join(' | ')); },
    /** Load a manifest's files (esp32sim fw/*.json form: {files:{kind:path}}) with `file(rel)` returning bytes. Boots through the ROM. */
    bootManifest(m, file) {
      const kinds = { rom: 0, bootloader: 1, ptable: 2, app: 3, flash: 5 };
      for (const [k, v] of Object.entries(m.files || {})) for (const rel of [].concat(v)) {
        if (withBytes(new Uint8Array(file(rel)), (p, n) => w.esp32sim_load(emu, k === 'elf' ? 4 : kinds[k], p, n)) !== 0) throw new Error(`load ${k} ${rel} failed: ${logs.join(' | ')}`);
      }
      if (w.esp32sim_boot(emu, 0) !== 0) throw new Error('boot failed: ' + logs.join(' | '));
    },
    /** Pad input level mask (pads 0..63) as a BigInt. */
    inputMask() { return (BigInt(w.esp32sim_gpio_input_hi(emu) >>> 0) << 32n) | BigInt(w.esp32sim_gpio_input_lo(emu) >>> 0); },
    boot() { if (w.esp32sim_boot(emu, 1) !== 0) throw new Error('boot failed: ' + logs.join(' | ')); },
    /** Run at least `n` more cycles (the core runs in slices). */
    run(n) {
      const target = cycles() + n;
      while (cycles() < target) {
        const rc = w.esp32sim_run(emu, Math.min(target - cycles(), 2_000_000), Date.now());
        if (rc !== 0) throw new Error(`run stopped rc=${rc}: ${logs.slice(-3).join(' | ')}`);
      }
    },
    /**
     * V8 compiles the WASM with a fast baseline tier first and optimises hot code later: the first ~50 ms of
     * emulation ran ~4x slower than steady state. Spin a scratch emulator (same instance, no shared state) so the
     * real one starts on optimised code. Costs ~100 ms once, in the worker, before 'ready'.
     */
    warmUp(board = 'esp32c3', withJit = useJit, slice = 2_000_000, rounds = 40) {
      const scratch = withBytes(enc.encode(board), (p, n) => w.esp32sim_new(p, n, flashMb, 0));
      if (!scratch) return;
      w.esp32sim_set_jit(scratch, withJit ? 1 : 0);
      const img = new Uint8Array(24 + 8 + 8), dv = new DataView(img.buffer);   // addi t2,t2,-1 ; j .-4 : a spin loop
      img[0] = 0xe9; img[1] = 1; dv.setUint32(4, 0x40380000, true); dv.setUint32(24, 0x40380000, true); dv.setUint32(28, 8, true);
      dv.setUint32(32, 0xfff38393, true); dv.setUint32(36, 0xffdff06f, true);
      if (withBytes(img, (p, n) => w.esp32sim_load(scratch, 3, p, n)) === 0 && w.esp32sim_boot(scratch, 1) === 0) {
        for (let i = 0; i < rounds; i++) w.esp32sim_run(scratch, slice, Date.now());
      }
      w.esp32sim_delete(scratch);
    },
    /** esp32sim approximate timing (uniform cycles-per-instruction, deadline-bounded batches). Call before the first instruction. 0 = accepted. */
    approxTiming(cpi, quantum) { return w.esp32sim_set_approximate_jit_timing(emu, cpi, quantum); },
    insns() { return Number(w.esp32sim_insns(emu)); },
    jitInsns() { return Number(w.esp32sim_block_jit_insns(emu)); },
    observe(on) { w.esp32sim_gpio_observe(emu, on ? 1 : 0); },
    takeEvents() {
      const k = w.esp32sim_gpio_events_take(emu);
      if (!k) return [];
      const p = w.esp32sim_gpio_events_ptr(emu), dv = new DataView(w.memory.buffer, p, k * 16), out = [];
      for (let i = 0; i < k; i++) out.push({ cycle: Number(dv.getBigUint64(i * 16, true)), pin: dv.getUint32(i * 16 + 8, true), level: dv.getUint32(i * 16 + 12, true) });
      return out;
    },
    setInput(pin, level) { w.esp32sim_gpio_set_input(emu, pin, level ? 1 : 0); },
    releaseInput(pin) { w.esp32sim_gpio_release_input(emu, pin); },
    gpioState(pin) { const s = w.esp32sim_gpio_state(emu, pin); return { valid: !!(s & 16), out: !!(s & 1), oe: !!(s & 2), pu: !!(s & 4), pd: !!(s & 8) }; },
    pwm(pin) { const d = w.esp32sim_gpio_pwm_duty(emu, pin); return d < 0 ? null : { hz: w.esp32sim_gpio_pwm_hz(emu, pin), duty: d }; },
    setAdcRaw(pin, raw) { return w.esp32sim_adc_set_raw(emu, pin, raw) === 1; },
    dispose() { w.esp32sim_delete(emu); },
  };
}
