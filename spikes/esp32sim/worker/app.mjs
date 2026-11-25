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

// Pin layer hook for the UI-free test: AsyncPinRunner in the page, Esp32PinRunner in a module Worker.
import { AsyncPinRunner } from './pins/asyncPinRunner.mjs';
import { blinkApp, mirrorApp } from './pins/rv32.mjs';
const mkPort = () => {
  const w = new Worker('pin-worker.mjs', { type: 'module' });
  const info = { inWorker: false };
  return { info, port: { postMessage: (m) => w.postMessage(m), set onmessage(f) { w.onmessage = (e) => { if (e.data.t === 'ready') info.inWorker = e.data.inWorker === true; f(e.data); }; }, set onerror(f) { w.onerror = (e) => f(new Error('worker error: ' + (e.message || 'unknown'))); }, terminate: () => w.terminate() } };
};
window.runPinsInWorker = async () => {
  let lastTick = performance.now(), maxLagMs = 0;
  const timer = setInterval(() => { const n = performance.now(); maxLagMs = Math.max(maxLagMs, n - lastTick - 20); lastTick = n; }, 20);
  try {
    const pa = mkPort(); const a = new AsyncPinRunner({ port: pa.port, boardId: 'c3', board: 'esp32c3', app: blinkApp(2, 1000), outputPins: [2], readPinVoltage: () => 0 });
    await a.ready();
    for (let i = 0; i < 20; i++) a.step(5);               // 100 ms emulated of a fast blink, queued while the Worker is busy
    const emptyBeforeFlush = Object.keys(a.getPinDrives()).length === 0;
    await a.flush();
    const d = a.getPinDrives()['c3:GPIO2'], st = a.stats();
    await a.dispose();
    let v3 = 0;
    const b = new AsyncPinRunner({ ...mkPort(), boardId: 'c3', board: 'esp32c3', app: mirrorApp(3, 4), outputPins: [4], inputPins: [3], readPinVoltage: (p) => (p === 3 ? v3 : 0) });
    await b.ready();
    b.step(1); await b.flush();
    v3 = 3.3; b.step(1); await b.flush(); const mirrorHigh = b.getPinDrives()['c3:GPIO4'].digitalHigh === true;
    v3 = 0; b.step(1); await b.flush(); const mirrorLow = b.getPinDrives()['c3:GPIO4'].digitalHigh === false;
    await b.dispose();
    return { inWorker: pa.info.inWorker, emptyBeforeFlush, mode: d.mode, duty: d.pwmDuty, emulatedMs: st.emulatedMs, droppedMs: st.droppedMs, mirrorHigh, mirrorLow, maxLagMs };
  } finally { clearInterval(timer); }
};
