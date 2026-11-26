// Optional engine add-on: builds the pinned esp32sim (MIT) to WebAssembly into desktop/vendor/esp32sim (git-ignored).
//   node scripts/fetch-esp32sim.mjs            install (needs git, rustup with wasm32-unknown-unknown, sh)
//   node scripts/fetch-esp32sim.mjs --roms      only (re)install the verified mask ROMs
//   node scripts/fetch-esp32sim.mjs --status   print whether a matching build is installed (exit 0 either way)
// The app runs without it: S3/ESP32 then use the built-in interpreter and say so.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { validatePin, checkPatches, installStatus, sha256File } from './esp32sim-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = path.join(root, 'engines', 'esp32sim');
const dest = process.env.ESP32SIM_DEST || path.join(root, 'desktop', 'vendor', 'esp32sim');
const pin = validatePin(JSON.parse(fs.readFileSync(path.join(engineDir, 'pin.json'), 'utf8')));

const rom = createRequire(import.meta.url)('../desktop/esp32simRom.cjs');
// Mask ROMs: pinned release, archive hash and per-ELF hashes from pin.json (never from the download); bounded size, strict
// tar reader, atomic install into <dest>/roms. The upstream fetch script is not used: it has no size or link limits.
async function acquireRoms() {
  const policy = rom.validatePolicy(pin.romElfs);
  const romDir = path.join(dest, 'roms');
  try { for (const n of Object.keys(policy.files)) rom.loadRom(romDir, n, policy); console.log(`mask ROMs already installed and verified in ${romDir}`); return; } catch { /* fetch below */ }
  const files = rom.extractRoms(await rom.downloadArchive(policy), policy);
  rom.installRoms(romDir, files, policy);
  console.log(`mask ROMs (esp-rom-elfs ${policy.release}) verified and installed to ${romDir}`);
}
if (process.argv.includes('--roms')) {
  try { await acquireRoms(); process.exit(0); } catch (e) { console.error(`ROM install refused: ${e.message}`); process.exit(1); }
}

if (process.argv.includes('--status')) {
  const s = installStatus(pin, dest);
  console.log(s.installed ? `esp32sim engine: installed (commit ${pin.commit.slice(0, 12)})` : `esp32sim engine: NOT installed (${s.reason})`);
  process.exit(0);
}

const run = (cmd, args, cwd) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) { console.error(`failed: ${cmd} ${args.join(' ')}`); process.exit(r.status ?? 1); }
};
const out = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8' }).stdout?.trim() ?? '';

const problems = checkPatches(pin, engineDir);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
for (const tool of ['git', 'cargo']) {
  if (spawnSync(tool, ['--version']).status !== 0) { console.error(`${tool} is required to build the engine (not found).`); process.exit(2); }
}

const src = path.join(root, '.cache', 'esp32sim-src');
fs.mkdirSync(path.dirname(src), { recursive: true });
if (!fs.existsSync(path.join(src, '.git'))) run('git', ['clone', '--quiet', pin.repo, src]);
run('git', ['fetch', '--quiet', 'origin', pin.commit], src);
run('git', ['checkout', '--quiet', '--force', pin.commit], src);
run('git', ['reset', '--quiet', '--hard', pin.commit], src);
run('git', ['clean', '-fdq'], src);
if (out('git', ['rev-parse', 'HEAD'], src) !== pin.commit) { console.error('checked-out commit does not match the pin'); process.exit(1); }
for (const p of pin.patches) run('git', ['apply', '--whitespace=nowarn', path.join(engineDir, p.file)], src);
run('sh', ['tools/wasm-build.sh'], src);

fs.mkdirSync(dest, { recursive: true });
const files = {};
for (const o of pin.outputs) {
  const from = path.join(src, o);
  if (!fs.existsSync(from)) { console.error(`build did not produce ${o}`); process.exit(1); }
  const to = path.join(dest, path.basename(o));
  fs.copyFileSync(from, to);
  files[path.basename(o)] = sha256File(to);
}
fs.writeFileSync(path.join(dest, 'install.json'), JSON.stringify({ name: pin.name, commit: pin.commit, license: pin.license, patchSha256: pin.patches.map((p) => p.sha256), files, accuracyLabel: pin.accuracyLabel, builtAt: new Date().toISOString() }, null, 2) + '\n');
console.log(`installed esp32sim to ${dest}`);
try { await acquireRoms(); } catch (e) { console.error(`ROM install refused (engine installed without ROMs): ${e.message}`); process.exit(1); }
