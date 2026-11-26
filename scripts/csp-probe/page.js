// CSP probe, page side. Test fixture only: it is not part of the app or the packaged files.
const res = { page: {}, worker: null, violations: [] };
document.addEventListener('securitypolicyviolation', (e) => res.violations.push({ where: 'page', directive: e.effectiveDirective, blocked: String(e.blockedURI).slice(0, 80) }));
const tryIt = (f) => { try { f(); return 'allowed'; } catch (e) { return 'blocked:' + (e && e.name); } };
// A control that must succeed, so a "blocked" result can be told apart from a broken probe.
res.page.control_fetch_same_origin = await fetch('/probe.html').then((r) => (r.ok ? 'allowed' : 'status ' + r.status), (e) => 'failed:' + e.name);
res.page.wasm_compile = tryIt(() => new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])));
res.page.eval = tryIt(() => (0, eval)('1'));
res.page.new_function = tryIt(() => new Function('return 1')());
const wasm = await (await fetch('/engine.wasm')).arrayBuffer();
const w = new Worker('/assets/esp32simWorker.js', { type: 'module', name: 'esp32sim' });
const done = new Promise((resolve) => { w.onmessage = (m) => { if (!m.data.hello) resolve(m.data); else res.workerHello = true; }; w.onerror = (e) => resolve({ workerLoadError: String(e.message || 'error') }); });
w.postMessage({ wasm, denied: location.origin.replace(/:\d+$/, ':' + (new URLSearchParams(location.search).get('denied') || '1')) }, [wasm]);
res.worker = await Promise.race([done, new Promise((r) => setTimeout(() => r({ timeout: true }), 60000))]);
res.deniedHits = await fetch('/denied-hits').then((r) => r.json()).catch(() => null);
document.body.setAttribute('data-result', JSON.stringify(res));
document.getElementById('out').textContent = JSON.stringify(res, null, 2);
await fetch('/result', { method: 'POST', body: JSON.stringify(res) }).catch(() => {});
console.log('CSP_PROBE_RESULT ' + JSON.stringify(res));
