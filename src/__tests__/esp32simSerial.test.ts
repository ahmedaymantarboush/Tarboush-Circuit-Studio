// @vitest-environment node
// S4 console: drain the engine outbox every slice (it has no cap of its own), keep only serial text, bound what is kept, and send input safely.
import { describe, expect, it, vi } from 'vitest';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { EngineTrap } from '../simulation/esp32sim/engineGuard';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { checkMessage } from '../simulation/esp32sim/workerEntry';
import { SERIAL_MAX_MESSAGE_BYTES, SERIAL_MAX_PROCESS, SERIAL_MAX_MESSAGES, SERIAL_MAX_CHUNK, SERIAL_MAX_TOTAL, SERIAL_MAX_INPUT } from '../simulation/esp32sim/engineKinds';

type Msg = [number, Uint8Array];
const te = new TextEncoder();
const json = (o: unknown): Msg => [1, te.encode(typeof o === 'string' ? o : JSON.stringify(o))];
const ser = (src: string, data: string) => json({ t: 'serial', src, data });

function fake(batches: Msg[][], failOn?: string, pages = 64, lie?: number) {
  const calls: string[] = []; const inputs: string[] = [];
  const memory = new WebAssembly.Memory({ initial: pages }); let bump = 1024; let cyc = 0; let cur: Msg[] = []; const ptrs: number[] = [];
  const wrap = (name: string, f: (...a: number[]) => unknown) => (...a: number[]) => { calls.push(name); if (name === failOn) throw new WebAssembly.RuntimeError('unreachable'); return f(...a); };
  const x = {
    memory,
    esp32sim_alloc: wrap('esp32sim_alloc', (n) => { const p = bump; bump += n + 8; return p; }),
    esp32sim_free: wrap('esp32sim_free', () => undefined),
    esp32sim_new: wrap('esp32sim_new', () => 7), esp32sim_delete: wrap('esp32sim_delete', () => undefined), esp32sim_set_jit: wrap('esp32sim_set_jit', () => undefined),
    esp32sim_cpu_hz: wrap('esp32sim_cpu_hz', () => 160_000_000), esp32sim_cycles: wrap('esp32sim_cycles', () => cyc),
    esp32sim_load: wrap('esp32sim_load', () => 0), esp32sim_boot: wrap('esp32sim_boot', () => 0),
    esp32sim_run: wrap('esp32sim_run', (_e, n) => { cyc += n; return 0; }),
    esp32sim_gpio_observe: wrap('esp32sim_gpio_observe', () => 0), esp32sim_gpio_events_take: wrap('esp32sim_gpio_events_take', () => 0), esp32sim_gpio_events_ptr: wrap('esp32sim_gpio_events_ptr', () => 64),
    esp32sim_gpio_set_input: wrap('esp32sim_gpio_set_input', () => 0), esp32sim_gpio_state: wrap('esp32sim_gpio_state', () => 19),
    esp32sim_gpio_pwm_duty: wrap('esp32sim_gpio_pwm_duty', () => -1), esp32sim_gpio_pwm_hz: wrap('esp32sim_gpio_pwm_hz', () => 0), esp32sim_insns: wrap('esp32sim_insns', () => 3),
    esp32sim_out_take: wrap('esp32sim_out_take', () => { cur = batches.shift() ?? []; ptrs.length = 0; for (const m of cur) { const p = bump; bump += m[1].length + 8; new Uint8Array(memory.buffer).set(m[1], p); ptrs.push(p); } return cur.length; }),
    esp32sim_out_kind: wrap('esp32sim_out_kind', (_e, i) => cur[i]?.[0] ?? 0),
    esp32sim_out_ptr: wrap('esp32sim_out_ptr', (_e, i) => ptrs[i] ?? 0),
    esp32sim_out_len: wrap('esp32sim_out_len', (_e, i) => (lie !== undefined && cur[i] ? lie : cur[i]?.[1].length ?? 0)),
    esp32sim_in_text: wrap('esp32sim_in_text', (_e, p, n) => { inputs.push(new TextDecoder().decode(new Uint8Array(memory.buffer).slice(p, p + n))); }),
  } as unknown as Exports;
  return { x, calls, inputs };
}
const emu = (batches: Msg[][], failOn?: string) => { const f = fake(batches, failOn); return { ...f, e: buildWasmEmulator(f.x, { board: 'none' }) }; };

describe('takeSerial: the outbox is always drained and only serial text is kept', () => {
  it('returns serial chunks in order with their source, and drops stat and binary messages', () => {
    const { e } = emu([[json({ t: 'board', name: 'none', chip: 'esp32s3' }), ser('usb', 'hello\r\n'), [2, new Uint8Array(1500)], json({ t: 'stat', time: 0.02 }), ser('uart0', 'hello\r\n'), ser('uart1', 'x')]]);
    expect(e.takeSerial!()).toEqual({ chunks: [{ src: 'usb', data: 'hello\r\n' }, { src: 'uart0', data: 'hello\r\n' }, { src: 'uart1', data: 'x' }], dropped: 0 });
  });
  it('drains every time even with nothing to keep (the engine queue has no cap of its own)', () => {
    const { e, calls } = emu([[[2, new Uint8Array(1500)]], [json({ t: 'stat' })]]);
    expect(e.takeSerial!()).toEqual({ chunks: [], dropped: 0 }); expect(e.takeSerial!()).toEqual({ chunks: [], dropped: 0 });
    expect(calls.filter((c) => c === 'esp32sim_out_take')).toHaveLength(2);
  });
  it('malformed JSON, a wrong shape, a non-string data field and an unknown source are ignored, never thrown', () => {
    const { e } = emu([[json('{not json'), json('[1,2]'), json('null'), json({ t: 'serial', src: 'usb', data: 5 }), json({ t: 'serial', src: 'evil', data: 'x' }), json({ t: 'serial', data: 'x' }), json({ t: 'serialx', src: 'usb', data: 'x' }), ser('usb', 'ok')]]);
    expect(e.takeSerial!().chunks).toEqual([{ src: 'usb', data: 'ok' }]);
  });
  it('a message longer than the chunk bound is cut and counted as dropped', () => {
    const { e } = emu([[ser('usb', 'a'.repeat(SERIAL_MAX_CHUNK + 1))]]);
    const r = e.takeSerial!(); expect(r.chunks[0].data.length).toBe(SERIAL_MAX_CHUNK); expect(r.dropped).toBe(1);
  });
  it('a message of exactly the chunk bound is kept whole and not counted as dropped', () => {
    const r = emu([[ser('usb', 'a'.repeat(SERIAL_MAX_CHUNK))]]).e.takeSerial!(); expect(r.chunks[0].data.length).toBe(SERIAL_MAX_CHUNK); expect(r.dropped).toBe(0);
  });
  it('more messages than the per-call bound: the rest are skipped and counted', () => {
    const many: Msg[] = Array.from({ length: SERIAL_MAX_MESSAGES + 5 }, (_, i) => ser('usb', String(i % 10)));
    const r = emu([many]).e.takeSerial!(); expect(r.chunks).toHaveLength(SERIAL_MAX_MESSAGES); expect(r.dropped).toBe(5);
  });
  const padded = (src: string, data: string, total: number): Msg => { const b = JSON.stringify({ t: 'serial', src, data }); return [1, te.encode(b + ' '.repeat(Math.max(0, total - b.length)))]; };
  it('a message above the raw byte limit is dropped without being decoded or parsed (it would otherwise be a valid serial message)', () => {
    const f = fake([[padded('usb', 'big', SERIAL_MAX_MESSAGE_BYTES + 1), padded('usb', 'ok', SERIAL_MAX_MESSAGE_BYTES)]]);
    const r = buildWasmEmulator(f.x, { board: 'none' }).takeSerial!();
    expect(r).toEqual({ chunks: [{ src: 'usb', data: 'ok' }], dropped: 1 });
  });
  it('the per-drain raw byte budget: messages past it are dropped unread, counted, and the earlier ones are kept', () => {
    const each = SERIAL_MAX_MESSAGE_BYTES; const fit = Math.floor(SERIAL_MAX_PROCESS / each);
    const r = emu([Array.from({ length: fit + 3 }, (_, i) => padded('usb', String(i), each))]).e.takeSerial!();
    expect(r.chunks.map((c) => c.data)).toEqual(Array.from({ length: fit }, (_, i) => String(i))); expect(r.dropped).toBe(3);
  });
  it('the budget is exact: a message that would take the drain one byte past it is dropped, one that fits exactly is kept', () => {
    const a = SERIAL_MAX_MESSAGE_BYTES, rest = SERIAL_MAX_PROCESS - a;
    expect(emu([[padded('usb', 'a', a), padded('usb', 'b', rest)]]).e.takeSerial!()).toEqual({ chunks: [{ src: 'usb', data: 'a' }, { src: 'usb', data: 'b' }], dropped: 0 });
    expect(emu([[padded('usb', 'a', a), padded('usb', 'b', rest + 1)]]).e.takeSerial!()).toEqual({ chunks: [{ src: 'usb', data: 'a' }], dropped: 1 });
  });
  it('decoded bytes are bounded: 32 messages that each expose a 16 MiB view hand nothing to the text decoder (no 512 MiB decode)', () => {
    const huge = 16 * 1024 * 1024; const f = fake([Array.from({ length: 32 }, () => ser('usb', 'x'))], undefined, 300, huge);
    const spy = vi.spyOn(TextDecoder.prototype, 'decode'); spy.mockClear();
    try {
      const r = buildWasmEmulator(f.x, { board: 'none' }).takeSerial!();
      const decoded = spy.mock.calls.reduce((a, c) => a + ((c[0] as ArrayBufferView | undefined)?.byteLength ?? 0), 0);
      expect(decoded).toBe(0); expect(r).toEqual({ chunks: [], dropped: 32 });
    } finally { spy.mockRestore(); }
  });
  it('decoded bytes never exceed the per-drain budget even when every message is just under the per-message limit', () => {
    const each = SERIAL_MAX_MESSAGE_BYTES; const spy = vi.spyOn(TextDecoder.prototype, 'decode'); spy.mockClear();
    try {
      { const f = fake([Array.from({ length: 40 }, () => padded('usb', 'z', each))], undefined, 400); buildWasmEmulator(f.x, { board: 'none' }).takeSerial!(); }
      const decoded = spy.mock.calls.reduce((a, c) => a + ((c[0] as ArrayBufferView | undefined)?.byteLength ?? 0), 0);
      expect(decoded).toBeLessThanOrEqual(SERIAL_MAX_PROCESS); expect(decoded).toBeGreaterThan(0);
    } finally { spy.mockRestore(); }
  });
  it('the skipped remainder is computed, not walked: with 5000 messages no per-message export is called past the bound', () => {
    const { e, calls } = emu([Array.from({ length: 5000 }, () => ser('usb', 'x'))]); const r = e.takeSerial!();
    for (const n of ['esp32sim_out_kind', 'esp32sim_out_ptr', 'esp32sim_out_len']) expect(calls.filter((c) => c === n).length, n).toBeLessThanOrEqual(SERIAL_MAX_MESSAGES);
    expect(r.dropped).toBe(5000 - SERIAL_MAX_MESSAGES);
  });
  it('the byte budget counts only messages that are read: binary frames of any size do not use it', () => {
    const r = emu([[[2, new Uint8Array(SERIAL_MAX_PROCESS * 2)], ser('usb', 'after')]]).e.takeSerial!();
    expect(r).toEqual({ chunks: [{ src: 'usb', data: 'after' }], dropped: 0 });
  });
  it('an outbox of thousands of messages is walked only up to the message bound; the rest is counted once, never visited', () => {
    const many: Msg[] = Array.from({ length: 5000 }, () => [2, new Uint8Array(1)] as Msg);
    const { e, calls } = emu([many]); const r = e.takeSerial!();
    expect(r.dropped).toBe(5000 - SERIAL_MAX_MESSAGES); expect(calls.filter((c) => c === 'esp32sim_out_kind')).toHaveLength(SERIAL_MAX_MESSAGES);
  });
  it('the total bytes kept per call are bounded; chunks past the bound are counted as dropped', () => {
    const per = SERIAL_MAX_CHUNK; const n = Math.floor(SERIAL_MAX_TOTAL / per) + 2;
    const r = emu([Array.from({ length: n }, () => ser('usb', 'b'.repeat(per)))]).e.takeSerial!();
    expect(r.chunks.reduce((a, c) => a + c.data.length, 0)).toBeLessThanOrEqual(SERIAL_MAX_TOTAL); expect(r.dropped).toBeGreaterThanOrEqual(1);
  });
  it('a trap in out_take poisons the engine like any other export', () => {
    const { e, calls } = emu([[]], 'esp32sim_out_take');
    expect(() => e.takeSerial!()).toThrow(EngineTrap); const k = calls.length;
    expect(() => e.takeSerial!()).toThrow(); expect(calls.length).toBe(k);
  });
  it('an engine without the console exports fails loudly, not with an empty console', () => {
    const f = fake([[]]); delete (f.x as unknown as Record<string, unknown>).esp32sim_out_take;
    expect(() => buildWasmEmulator(f.x, { board: 'none' }).takeSerial!()).toThrow(/console/);
  });
});

describe('sendSerial: bytes as typed, JSON-escaped, bounded', () => {
  it('sends a key message with the source and the exact text, escaped so quotes and newlines cannot break the message', () => {
    const { e, inputs } = emu([]);
    e.sendSerial!('uart0', 'a"b\\c\n\u0001');
    expect(JSON.parse(inputs[0])).toEqual({ t: 'key', src: 'uart0', data: 'a"b\\c\n\u0001' });
  });
  it('refuses an unknown source, a non-string, an empty string and a too long one before any engine call', () => {
    const { e, calls } = emu([]); const k = calls.length;
    for (const [s, d] of [['evil', 'x'], ['usb', 5], ['usb', ''], ['usb', 'x'.repeat(SERIAL_MAX_INPUT + 1)], ['__proto__', 'x'], [undefined, 'x']] as const) expect(() => e.sendSerial!(s as never, d as never)).toThrow();
    expect(calls.length).toBe(k);
    expect(() => e.sendSerial!('usb', 'x'.repeat(SERIAL_MAX_INPUT))).not.toThrow();
  });
});

describe('worker: console output and input', () => {
  function rig(batches: Msg[][]) {
    const f = fake(batches); const em = buildWasmEmulator(f.x, { board: 'none' }); const posted: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => em as never });
    const post = (m: WorkerMsgOut) => posted.push(m);
    const init = { cmd: 'init', board: 'none', boardId: 'b', app: new Uint8Array(4), outputPins: [], inputPins: [], image: 'merged', rom: new Uint8Array([0x7f, 0x45, 0x4c, 0x46]) } as never;
    return { f, posted, send: (m: unknown) => h(m as never, post), init };
  }
  it('every advance drains the console and posts one serial message after the drives message; nothing is posted when there is nothing', async () => {
    const r = rig([[ser('uart0', 'hi')], []]); await r.send(r.init);
    await r.send({ cmd: 'advance', seq: 1, dtMs: 1, volts: {} }); await r.send({ cmd: 'advance', seq: 2, dtMs: 1, volts: {} });
    expect(JSON.stringify(r.posted.filter((m) => m.t === 'error'))).toBe('[]'); expect(r.posted.map((m) => m.t)).toEqual(['ready', 'drives', 'serial', 'drives']);
    expect(r.posted[2]).toEqual({ t: 'serial', seq: 1, chunks: [{ src: 'uart0', data: 'hi' }], dropped: 0 });
    expect(r.f.calls.filter((c) => c === 'esp32sim_out_take')).toHaveLength(2);
  });
  it('a drain with nothing kept but messages skipped still posts, so dropped output is never silent', async () => {
    const r = rig([Array.from({ length: SERIAL_MAX_MESSAGES + 3 }, () => [2, new Uint8Array(4)] as Msg)]); await r.send(r.init);
    await r.send({ cmd: 'advance', seq: 1, dtMs: 1, volts: {} });
    expect(r.posted.find((m) => m.t === 'serial')).toEqual({ t: 'serial', seq: 1, chunks: [], dropped: 3 });
  });
  it('serial-in is forwarded to the engine; a bad source or text is a loud error, not a silent drop', async () => {
    const r = rig([]); await r.send(r.init);
    await r.send({ cmd: 'serial-in', src: 'usb', data: 'go\n' }); expect(r.f.inputs).toHaveLength(1);
    await r.send({ cmd: 'serial-in', src: 'nope', data: 'go' }); expect(r.posted.some((m) => m.t === 'error')).toBe(true); expect(r.f.inputs).toHaveLength(1);
  });
  it('serial-in before init is a loud error', async () => {
    const r = rig([]); await r.send({ cmd: 'serial-in', src: 'usb', data: 'x' }); expect(r.posted).toEqual([{ t: 'error', message: expect.stringMatching(/before init/) }]);
  });
});

describe('worker entry schema for serial-in', () => {
  it('accepts exactly {cmd, src, data} and rebuilds it from the checked fields (extra fields do not pass)', () => {
    expect(checkMessage({ cmd: 'serial-in', src: 'usb', data: 'x', extra: { a: 1 }, wasm: new Uint8Array(3) }).msg).toEqual({ cmd: 'serial-in', src: 'usb', data: 'x' });
  });
  it('refuses with a reason: unknown or missing source, non-string, empty or too long text', () => {
    for (const m of [{ src: 'evil', data: 'x' }, { data: 'x' }, { src: 'usb', data: 5 }, { src: 'usb', data: '' }, { src: 'usb', data: 'x'.repeat(SERIAL_MAX_INPUT + 1) }, { src: '__proto__', data: 'x' }]) {
      const r = checkMessage({ cmd: 'serial-in', ...m }); expect(r.msg).toBeNull(); expect(r.refuse).toMatch(/^serial-in/);
    }
  });
});
