// Page side: gets firmware bytes from the preload bridge, hands them to a dedicated Worker that
// runs the WASM emulator, and shows the serial stream. `window.runInWorker` is the hook the UI-free test calls.
const serialEl = document.getElementById('serial');

window.runInWorker = async (manifest, { seconds = 3, jit = false } = {}) => {
  const fw = await window.esp32sim.loadFirmware(manifest);
  const worker = new Worker('worker.mjs', { type: 'module' });
  let serial = '', serialMessages = 0, lastTick = performance.now(), maxLagMs = 0;
  const timer = setInterval(() => { const n = performance.now(); maxLagMs = Math.max(maxLagMs, n - lastTick - 20); lastTick = n; }, 20);
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(new Error('worker error: ' + (e.message || 'unknown')));
      worker.onmessage = (ev) => {
        const m = ev.data;
        if (m.t === 'serial') { serial += m.data; serialMessages++; serialEl.textContent = serial.slice(-4000); }
        else if (m.t === 'done') resolve({ ok: true, serial, serialMessages, maxLagMs, ...m });
        else if (m.t === 'error') reject(new Error(m.message));
      };
      worker.postMessage({ cmd: 'boot', fw, seconds, jit });
    });
  } finally { clearInterval(timer); worker.terminate(); }
};
