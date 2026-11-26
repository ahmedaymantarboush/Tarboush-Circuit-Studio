// CSP probe, worker side. Served ONLY by the probe server at the canonical worker path so it gets the real worker response
// headers. It is not the production worker and is never packaged. It accepts one message: engine bytes plus a denied URL.
const events = [];
self.addEventListener('securitypolicyviolation', (e) => events.push({ directive: e.effectiveDirective, blocked: String(e.blockedURI).slice(0, 80) }));
const sync = (f) => { try { f(); return 'allowed'; } catch (e) { return 'blocked:' + (e && e.name); } };
const asyncProbe = (p) => Promise.race([Promise.resolve().then(p), new Promise((_r, rej) => setTimeout(() => rej(Object.assign(new Error('no result in 4s'), { name: 'HungNoResult' })), 4000))]).then(() => 'allowed', (e) => 'rejected:' + (e && e.name) + ':' + String((e && e.message) || '').slice(0, 60));
self.postMessage({ hello: true });
self.onmessage = async (m) => { try {
  const { wasm, denied } = m.data;
  const r = {};
  r.control_wasm_tiny = sync(() => new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])));
  try {
    const mod = await WebAssembly.compile(wasm);
    const imports = {};
    for (const i of WebAssembly.Module.imports(mod)) (imports[i.module] ||= {})[i.name] = () => 0;
    const inst = await WebAssembly.instantiate(mod, imports);
    r.engine_compile_instantiate = inst.exports.memory instanceof WebAssembly.Memory ? 'allowed' : 'no memory export';
  } catch (e) { r.engine_compile_instantiate = 'failed:' + e.name + ':' + String(e.message).slice(0, 80); }
  r.eval = sync(() => (0, eval)('1'));
  r.new_function = sync(() => new Function('return 1')());
  r.fetch_same_origin = await asyncProbe(() => fetch('/probe.html'));
  r.fetch_external = await asyncProbe(() => fetch(denied + '/x'));
  r.xhr_external = await asyncProbe(() => new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', denied + '/x'); x.onload = () => res(); x.onerror = () => rej(new TypeError('xhr error')); x.send(); }));
  r.websocket = await asyncProbe(() => new Promise((res, rej) => { try { const s = new WebSocket(denied.replace('http', 'ws') + '/s'); s.onopen = () => res(); s.onerror = () => rej(new TypeError('ws error')); } catch (e) { rej(e); } }));
  r.nested_worker = await asyncProbe(() => new Promise((res, rej) => { try { const n = new Worker('/assets/esp32simWorker.js', { type: 'module' }); n.onerror = () => rej(new TypeError('nested worker error')); setTimeout(res, 800); } catch (e) { rej(e); } }));
  // API restriction of module workers, not a CSP result: importScripts always throws TypeError there.
  r.import_scripts_module_worker_api = sync(() => importScripts('/probe.html'));
  await new Promise((x) => setTimeout(x, 300)); // let violation events arrive
  self.postMessage({ results: r, violations: events });
} catch (e) { self.postMessage({ crashed: String(e && e.stack || e).slice(0, 300) }); } };
