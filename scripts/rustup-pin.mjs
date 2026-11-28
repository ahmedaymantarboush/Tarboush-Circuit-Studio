// Prints "<release> <base> <sha256>" for one rustup target from engines/esp32sim/rustup-pins.json, after strict checks.
// Fixed code: the pin path and target arrive as arguments, never inside JavaScript source.
//   node scripts/rustup-pin.mjs <pins.json> <target>
import fs from 'node:fs';
const [file, target] = process.argv.slice(2);
const bad = (m) => { console.error(`rustup pin: ${m}`); process.exit(1); };
if (!file || !target) bad('usage: rustup-pin.mjs <pins.json> <target>');
if (!/^(aarch64|x86_64)-apple-darwin$/.test(target)) bad('unsupported target');
let pin; try { pin = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { bad('cannot read the pin file'); }
if (!/^\d+\.\d+\.\d+$/.test(pin.release || '')) bad('release must look like 1.29.3');
if (pin.base !== 'https://static.rust-lang.org/rustup/archive') bad('base must be the official https archive');
const sha = pin.targets && Object.hasOwn(pin.targets, target) ? pin.targets[target].sha256 : undefined;
if (!/^[0-9a-f]{64}$/.test(sha || '')) bad(`no valid sha256 for ${target}`);
console.log(`${pin.release} ${pin.base} ${sha}`);
