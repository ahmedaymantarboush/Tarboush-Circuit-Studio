// CSP probe, page side. Test fixture only, never packaged. Same statuses as worker.js: allowed | blocked | inconclusive.
const mode = location.pathname.startsWith('/control') ? 'control' : 'restricted';
const res = { mode, page: {}, worker: null };
let cur = [];
document.addEventListener('securitypolicyviolation', (e) => cur.push({ directive: e.effectiveDirective, blocked: String(e.blockedURI) }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function probe(fn, expectErr, match) {
  cur = [];
  try { await fn(); return { status: 'allowed' }; }
  catch (e) {
    const name = (e && e.name) || 'unknown';
    if (!expectErr.includes(name)) return { status: 'inconclusive', error: name };
    for (let i = 0; i < 20 && !cur.some(match); i++) await sleep(50);
    return cur.some(match) ? { status: 'blocked', error: name } : { status: 'inconclusive', error: name, why: 'no matching violation' };
  }
}
res.page.wasm_compile = await probe(() => new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])), ['CompileError'], (v) => v.blocked === 'wasm-eval');
res.page.eval = await probe(() => (0, eval)('1'), ['EvalError'], (v) => v.blocked === 'eval');
res.page.new_function = await probe(() => new Function('return 1')(), ['EvalError'], (v) => v.blocked === 'eval');
const wasm = await (await fetch('/engine.wasm')).arrayBuffer();
const q = new URLSearchParams(location.search);
const base = mode === 'control' ? '/control/worker.js' : '/assets/esp32simWorker.js';
const w = new Worker(base, { type: 'module', name: 'esp32sim' });
const done = new Promise((resolve) => { w.onmessage = (m) => { if (!m.data.hello) resolve(m.data); }; w.onerror = (e) => resolve({ workerLoadError: String(e.message || 'error') }); });
w.postMessage({ wasm, denied: `http://127.0.0.1:${q.get('denied')}`, prefix: mode, nested: base }, [wasm]);
res.worker = await Promise.race([done, sleep(60000).then(() => ({ timeout: true }))]);
res.counts = await fetch('/counts').then((r) => r.json()).catch(() => null);
await fetch('/result', { method: 'POST', body: JSON.stringify(res) }).catch(() => {});
console.log('CSP_PROBE_RESULT ' + JSON.stringify(res));
