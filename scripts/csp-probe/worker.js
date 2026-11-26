// CSP probe, worker side. Test fixture only, never packaged. Served by the probe server either at the canonical worker path
// (real worker CSP, "restricted" run) or at /control/worker.js with no CSP ("control" run). It accepts one message.
// Each probe ends in one of: allowed | blocked | inconclusive. "blocked" needs BOTH an API failure of the expected type AND a
// matching securitypolicyviolation event for that exact attempt. Anything else (timeout, ReferenceError, wrong error) is inconclusive.
let cur = [];
self.addEventListener('securitypolicyviolation', (e) => cur.push({ directive: e.effectiveDirective, blocked: String(e.blockedURI) }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hung = (ms) => new Promise((_r, rej) => setTimeout(() => rej(Object.assign(new Error('no result'), { name: 'HungNoResult' })), ms));
async function violated(match) { for (let i = 0; i < 20; i++) { if (cur.some(match)) return true; await sleep(50); } return false; }
// run one probe. expectErr: names that count as a policy-style failure. match: the violation that must correlate.
async function probe(fn, expectErr, match) {
  cur = [];
  let outcome;
  try { await Promise.race([fn(), hung(5000)]); outcome = { status: 'allowed' }; }
  catch (e) {
    const name = (e && e.name) || 'unknown';
    if (!expectErr.includes(name)) outcome = { status: 'inconclusive', error: name, why: 'unexpected error type' };
    else if (await violated(match)) outcome = { status: 'blocked', error: name };
    else outcome = { status: 'inconclusive', error: name, why: 'failure without a matching violation event' };
  }
  outcome.violations = cur.slice();
  return outcome;
}
const connect = (frag) => (v) => v.directive === 'connect-src' && v.blocked.includes(frag);
self.postMessage({ hello: true });
self.onmessage = async (m) => {
  try {
    const { wasm, denied, prefix, nested } = m.data;
    const r = {};
    r.engine_compile_instantiate = await (async () => {
      try {
        const mod = await WebAssembly.compile(wasm);
        const imports = {};
        for (const i of WebAssembly.Module.imports(mod)) (imports[i.module] ||= {})[i.name] = () => 0;
        const inst = await WebAssembly.instantiate(mod, imports);
        return { status: inst.exports.memory instanceof WebAssembly.Memory ? 'allowed' : 'inconclusive' };
      } catch (e) { return { status: 'inconclusive', error: e.name, why: String(e.message).slice(0, 80) }; }
    })();
    r.eval = await probe(() => (0, eval)('1'), ['EvalError'], (v) => v.blocked === 'eval');
    r.new_function = await probe(() => new Function('return 1')(), ['EvalError'], (v) => v.blocked === 'eval');
    r.fetch_same_origin = await probe(async () => { const x = await fetch(`/${prefix}/counted`); if (!x.ok) throw Object.assign(new Error('status'), { name: 'HttpStatus' }); }, ['TypeError'], connect(`/${prefix}/counted`));
    r.fetch_external = await probe(async () => { await fetch(`${denied}/${prefix}/ext-fetch`); }, ['TypeError'], connect(`/${prefix}/ext-fetch`));
    r.xhr_external = await probe(() => new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', `${denied}/${prefix}/xhr`); x.onload = () => res(); x.onerror = () => rej(new TypeError('xhr error')); x.send(); }), ['TypeError'], connect(`/${prefix}/xhr`));
    r.websocket = await probe(() => new Promise((res, rej) => { try { const s = new WebSocket(`${denied.replace('http', 'ws')}/${prefix}/ws`); s.onopen = () => { s.close(); res(); }; s.onerror = () => rej(new TypeError('ws error')); } catch (e) { rej(e); } }), ['TypeError', 'SecurityError'], (v) => v.directive === 'connect-src' && v.blocked.startsWith('ws:') && v.blocked.includes(`/${prefix}/ws`));
    r.nested_worker = await probe(() => new Promise((res, rej) => { try { const n = new Worker(nested, { type: 'module' }); n.onmessage = () => { n.terminate(); res(); }; n.onerror = () => rej(new TypeError('nested worker error')); } catch (e) { rej(e); } }), ['TypeError', 'SecurityError'], (v) => v.directive === 'worker-src');
    // API restriction of module workers, not a CSP result: importScripts always throws TypeError there. Never counted as CSP.
    r.import_scripts_module_worker_api = (() => { try { importScripts('/probe.html'); return { status: 'allowed' }; } catch (e) { return { status: e.name === 'TypeError' ? 'api-restricted' : 'inconclusive', error: e.name }; } })();
    self.postMessage({ results: r });
  } catch (e) { self.postMessage({ crashed: String((e && e.stack) || e).slice(0, 300) }); }
};
