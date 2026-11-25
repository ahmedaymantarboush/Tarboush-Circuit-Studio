// Local gate for the spike (not picked up by vitest: name has no .test.). Fails on panic, missing console line, or zero insns.
// usage: ESP32SIM_DIR=... node smoke-check.mjs
import { runCase } from './bench-core.mjs';
const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('FAIL: ESP32SIM_DIR not set (a gate must not skip silently)'); process.exit(1); }
let bad = 0;
for (const manifest of ['hello', 'esp32-classic-hello', 'c3-hello']) for (const jit of [false, true]) {
  const r = await runCase({ simDir, manifest, jit, seconds: 1 });
  const ok = r.helloOk && r.panics === 0 && r.insns > 1e6;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${manifest} jit=${jit} insns=${(r.insns / 1e6).toFixed(1)}M ${r.minsnPerS.toFixed(1)} Minsn/s`);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
