// Main-thread proxy with the BoardRunner shape (step(dtMs), getPinDrives()) over a Worker running Esp32PinRunner.
// simulationEngine.step() is synchronous, so this NEVER waits:
//  - step(dt) samples solver voltages, and sends one advance if the worker is idle, else adds dt to a queue (back-pressure coalescing).
//  - getPinDrives() returns the last drives the worker produced: ONE FRAME OLD at best. Firmware reacts to the solver one frame late,
//    and the solver sees firmware pins one frame late. Sub-frame timing is lost; bit-banged waveforms arrive as window averages.
//  - if the worker is slower than real time the queue is bounded (maxQueuedMs); the excess is DROPPED and counted, so simulated
//    time lags wall time visibly (stats().droppedMs) rather than blocking the UI or growing memory.
// Port: { postMessage(msg), set onmessage(fn), set onerror(fn), terminate() }.
export class AsyncPinRunner {
  constructor({ port, boardId, board, app, outputPins = [], inputPins = [], vdd = 3.3, readPinVoltage = () => 0, maxQueuedMs = 100 }) {
    Object.assign(this, { port, boardId, inputPins, readPinVoltage, maxQueuedMs });
    this.drives = {}; this.pendingMs = 0; this.inFlight = false; this.seq = 0;
    this.s = { messagesSent: 0, framesApplied: 0, emulatedMs: 0, droppedMs: 0, workerWallMs: 0 };
    this._idle = []; this._error = null; this._isReady = false;
    this._ready = new Promise((res, rej) => { this._res = res; this._rej = rej; });
    this._ready.catch(() => {});
    port.onmessage = (m) => this._onMessage(m && m.data !== undefined && m.t === undefined ? m.data : m);
    port.onerror = (e) => this._fail(e);
    port.postMessage({ cmd: 'init', board, boardId, app, outputPins, inputPins, vdd });
  }
  ready() { return this._ready; }
  step(dtMs) {
    const total = this.pendingMs + dtMs;
    this.pendingMs = Math.min(this.maxQueuedMs, total);
    this.s.droppedMs += total - this.pendingMs;
    this._pump();
  }
  _pump() {
    if (this.inFlight || this.pendingMs <= 0 || !this._isReady) return;
    const volts = {}; for (const p of this.inputPins) volts[p] = this.readPinVoltage(p);
    const dtMs = this.pendingMs; this.pendingMs = 0;
    this.inFlight = true; this.s.messagesSent++;
    this.port.postMessage({ cmd: 'advance', seq: ++this.seq, dtMs, volts });
  }
  _onMessage(m) {
    if (m.t === 'ready') { this._isReady = true; this._res(); this._pump(); }
    else if (m.t === 'drives') {
      this.drives = m.drives; this.inFlight = false; this.s.framesApplied++; this.s.emulatedMs += m.emuMs; this.s.workerWallMs += m.wallMs;
      this._pump(); this._notifyIdle();
    } else if (m.t === 'error') this._fail(new Error(m.message));
  }
  _fail(e) { this._error = e; this._rej(e); this.inFlight = false; this._notifyIdle(); }
  _notifyIdle() { if (!this.inFlight && this.pendingMs <= 0) { const w = this._idle; this._idle = []; w.forEach((f) => f()); } }
  /** Resolves when nothing is queued or in flight. For tests and shutdown; the engine never calls it. */
  flush() { return new Promise((res, rej) => { if (this._error) return rej(this._error); if (!this.inFlight && this.pendingMs <= 0) return res(); this._idle.push(res); }); }
  getPinDrives() { return this.drives; }
  stats() { return { ...this.s, pendingMs: this.pendingMs, inFlight: this.inFlight, rtf: this.s.workerWallMs > 0 ? this.s.emulatedMs / this.s.workerWallMs : 0 }; }
  async dispose() { try { this.port.postMessage({ cmd: 'dispose' }); } catch {} if (this.port.terminate) await this.port.terminate(); }
}
