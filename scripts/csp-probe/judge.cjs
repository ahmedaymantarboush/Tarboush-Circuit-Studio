// Turns the two probe runs into PASS/FAIL lines. Anything not clearly blocked (or not clearly allowed in the control) is FAIL.
// Fixture only, not packaged. Used by the vitest test and by electron-main.cjs.
const REST = ['eval', 'new_function', 'fetch_same_origin', 'fetch_external', 'xhr_external', 'websocket', 'nested_worker'];
function judge(restricted, control, counts) {
  const L = [];
  const ok = (name, cond, detail) => L.push((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' (' + detail + ')' : ''));
  const rw = (restricted && restricted.worker && restricted.worker.results) || {};
  const cw = (control && control.worker && control.worker.results) || {};
  const st = (o) => (o && o.status) || 'missing';
  for (const k of ['wasm_compile', 'eval', 'new_function']) ok('page ' + k + ' blocked, with a matching violation', st(restricted.page[k]) === 'blocked', st(restricted.page[k]));
  for (const k of ['wasm_compile', 'eval', 'new_function']) ok('control page ' + k + ' allowed', st(control.page[k]) === 'allowed', st(control.page[k]));
  ok('worker compiles and instantiates the real engine (restricted)', st(rw.engine_compile_instantiate) === 'allowed', st(rw.engine_compile_instantiate));
  for (const k of REST) ok('worker ' + k + ' blocked, with a matching violation', st(rw[k]) === 'blocked', st(rw[k]) + (rw[k] && rw[k].error ? ' ' + rw[k].error : ''));
  for (const k of REST) ok('control worker ' + k + ' allowed', st(cw[k]) === 'allowed', st(cw[k]));
  ok('importScripts throws TypeError in a module worker (API restriction, not CSP)', st(rw.import_scripts_module_worker_api) === 'api-restricted');
  const c = counts || {};
  const get = (k) => c[k] || 0;
  for (const [label, key] of [['same-origin fetch', 'same:/restricted/counted'], ['external fetch', 'denied:/restricted/ext-fetch'], ['XHR', 'denied:/restricted/xhr'], ['WebSocket upgrade', 'denied-upgrade:/restricted/ws']]) ok('nothing reached the endpoint for ' + label + ' (restricted)', get(key) === 0, 'count ' + get(key));
  for (const [label, key] of [['same-origin fetch', 'same:/control/counted'], ['external fetch', 'denied:/control/ext-fetch'], ['XHR', 'denied:/control/xhr'], ['WebSocket upgrade', 'denied-upgrade:/control/ws']]) ok('control reached the endpoint for ' + label, get(key) >= 1, 'count ' + get(key));
  return L;
}
module.exports = { judge };
